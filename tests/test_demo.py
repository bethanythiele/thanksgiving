"""The portfolio demo (demo/index.html): it runs entirely in the browser, always looks like a meal in progress,
and never reaches Firebase, Gemini or the real app's saved data.
"""
import datetime
import pathlib
import unittest
from urllib.parse import urlparse

from harness import ROOT, WEB, PHONE, browser, shutdown

PAGE = (ROOT / 'demo' / 'index.html').read_text()
URL = 'https://sous.test/thanksgiving/demo/'
READY = 'typeof S !== "undefined" && S.ready'
ALLOWED_HOSTS = {'sous.test', 'fonts.googleapis.com', 'fonts.gstatic.com'}


class DemoPage:
    def __init__(self, size=WEB):
        self.context = browser().new_context(viewport={'width': size['width'], 'height': size['height']}, is_mobile=size['mobile'])
        self.context.route('https://sous.test/**', lambda r: r.fulfill(status=200, content_type='text/html', body=PAGE)
                           if r.request.resource_type == 'document' else r.fulfill(status=404, body=''))
        self.page = self.context.new_page()
        self.errors, self.hosts = [], set()
        self.page.on('pageerror', lambda e: self.errors.append(str(e)))
        self.page.on('request', lambda r: self.hosts.add(urlparse(r.url).hostname))
        self.page.goto(URL)
        self.ready()

    def ready(self):
        self.page.wait_for_function(READY, timeout=15000)
        self.page.wait_for_timeout(300)

    def js(self, expr, arg=None):
        return self.page.evaluate(expr, arg) if arg is not None else self.page.evaluate(expr)

    def choose(self, select, value):
        with self.page.expect_navigation():
            self.page.select_option(select, value)
        self.ready()

    def close(self):
        self.context.close()


class Demo(unittest.TestCase):
    def setUp(self):
        self.pages = []

    def open(self, size=WEB):
        p = DemoPage(size)
        self.pages.append(p)
        return p

    def tearDown(self):
        for p in self.pages:
            self.assertEqual(p.errors, [])
            p.close()

    def test_it_opens_on_thanksgiving_two_days_before_dinner(self):
        d = self.open()
        self.assertEqual(d.js("[S.eid, S.view, S.me.name, S.hostUser]"), ['demo', 'dashboard', 'Bethany', True])
        today = datetime.date.today()
        self.assertEqual(d.js("S.plan.date"), (today + datetime.timedelta(days=2)).isoformat())
        self.assertEqual(d.js("Math.round((dinnerAt(S.plan) - now()) / 3600000)"), 48)
        text = d.js("document.getElementById('app').innerText")
        self.assertIn('2 dishes are ready to review', text)
        self.assertIn('Jordan added "Spiced apple crumble"', text)
        self.assertIn('On track', text)
        self.assertEqual(d.js("document.querySelector('meta[name=robots]').content"), 'noindex, nofollow')

    def test_every_moment_is_on_track_with_the_right_progress(self):
        d = self.open()
        for moment in ('d1', 'd0', 'd2'):
            d.choose('#demo-when', moment)
            late = d.js("""S.plan.tasks.filter(t => !t.final && !isDone(t) && (t.who === 'mm' ? endOf(S.plan, t) <= now() : dueOf(S.plan, t) <= now())).map(t => t.title)""")
            self.assertEqual(late, [], moment)
            self.assertEqual([i for i in d.js("planIssues(S.plan).map(i => i.lv)") if i != 'info'], [], moment)
            text = d.js("document.getElementById('app').innerText")
            self.assertNotIn('behind', text.lower(), moment)
            self.assertIn('On track', text, moment)
            done = d.js("S.plan.tasks.filter(t => isDone(t)).length")
            self.assertEqual(done > 0, moment != 'd2', moment)
        # the clock stays put while someone looks around
        first = d.js("now()")
        d.page.wait_for_timeout(1100)
        self.assertEqual(d.js("now()"), first)

    def test_viewing_as_a_helper_or_dish_owner_keeps_the_same_plan(self):
        d = self.open()
        d.js("(() => { const t = S.plan.tasks.find(t => t.who === 'h' && !t.final && !prog(t.id).assignee); saveTask(t.id, {assignee: S.me.key, claimedAt: now()}); window.__claimed = t.id; })()")
        claimed = d.js("window.__claimed")
        d.choose('#demo-who', 'helper')
        self.assertEqual(d.js("[S.view, S.me.name, S.hostUser]"), ['helper', 'Sam', False])
        self.assertEqual(d.js(f"prog('{claimed}').assignee"), 'demo-host-bethany')
        d.choose('#demo-who', 'owner')
        self.assertEqual(d.js("[S.view, S.me.name]"), ['mine', 'Jordan'])
        self.assertIn('Cornbread', d.js("document.getElementById('app').innerText"))
        # nothing here leads out of the demo
        d.js("openModal('menu')")
        self.assertFalse(d.js("[...document.querySelectorAll('[data-act=signOut], [data-act=askLeave]')].some(b => b.offsetParent)"))

    def test_reset_puts_the_sample_data_back(self):
        d = self.open()
        d.js("(() => { const p = clone(S.plan); delete p.recipes.brisket; p.recipeOrder = p.recipeOrder.filter(k => k !== 'brisket'); p.tasks = p.tasks.filter(t => t.r !== 'brisket'); savePlan(p); })()")
        self.assertNotIn('brisket', d.js("S.plan.recipeOrder"))
        with d.page.expect_navigation():
            d.page.click('[data-act=demoReset]')
        d.ready()
        self.assertIn('brisket', d.js("S.plan.recipeOrder"))

    def test_the_pretend_assistant_answers_and_reads_dishes(self):
        d = self.open()
        d.js("go('chat')")
        d.page.fill('#chat-input', 'What should I do next?')
        d.page.keyboard.press('Enter')
        d.page.wait_for_function('!S.chat.busy', timeout=8000)
        self.assertTrue(d.js("S.chat.msgs[S.chat.msgs.length - 1].text").startswith('Next up:'))
        d.page.fill('#chat-input', 'Move the pinwheels 15 minutes earlier')
        d.page.keyboard.press('Enter')
        d.page.wait_for_function('!S.chat.busy', timeout=8000)
        self.assertEqual(d.js("S.chat.msgs[S.chat.msgs.length - 1].status"), 'pending')
        d.js("S.draft = null; go('addDish')")
        d.page.fill('.dq input[type=url]', 'https://recipes.example/dinner-rolls')
        d.page.click('[data-act=bulkRead]')
        d.page.wait_for_function("Object.values(S.jobs).some(j => j.d0 && j.d0.name === 'Garlic butter dinner rolls')", timeout=15000)
        # the two dishes already read go into the plan from the dashboard card
        d.js("go('dashboard')")
        d.page.click('.jobcard [data-act=jobReview] >> nth=-1')
        d.page.wait_for_function('S.view === "bulkReview"')

    def test_it_never_reaches_firebase_gemini_or_the_real_apps_saved_data(self):
        d = self.open()
        d.choose('#demo-who', 'helper')
        d.choose('#demo-when', 'd0')
        self.assertTrue(d.hosts <= ALLOWED_HOSTS, d.hosts - ALLOWED_HOSTS)
        self.assertEqual(d.js("Object.keys(window.localStorage)"), [])
        self.assertTrue(all(k.startswith('demo:') for k in d.js("Object.keys(window.sessionStorage)")))

    def test_on_a_phone_the_demo_bar_is_one_row_and_nothing_overflows(self):
        d = self.open(PHONE)
        self.assertLess(d.js("document.querySelector('.demobar').getBoundingClientRect().height"), 56)
        for view in ('dashboard', 'recipes', 'helpers', 'chat'):
            d.js(f"go('{view}')")
            self.assertEqual(d.js("document.documentElement.scrollWidth - document.documentElement.clientWidth"), 0, view)


def tearDownModule():
    shutdown()


if __name__ == '__main__':
    unittest.main()
