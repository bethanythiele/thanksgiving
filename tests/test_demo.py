"""The portfolio demo (demo/index.html): it runs entirely in the browser, opens on the Welcome page two days before
dinner, and never reaches Firebase, Gemini or the real app's saved data.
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

    def land(self, name, role, dish=None):
        """Say who you are on the Welcome page. Picking the host reloads the page signed in as the host."""
        self.page.fill('#land-name', name)
        self.page.check(f'input[name=role][value={role}]')
        if dish:
            self.page.check(f'input[name=dish][value={dish}]')
        if role == 'host':
            with self.page.expect_navigation():
                self.page.click('[data-act=landContinue]')
            self.ready()
        else:
            self.page.click('[data-act=landContinue]')
            self.page.wait_for_function('S.view !== "landing"')

    def reload_via(self, act):
        with self.page.expect_navigation():
            self.js(f"ACTS.{act}()")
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

    def test_both_pages_use_the_app_icon(self):
        root = pathlib.Path(__file__).resolve().parent.parent
        for page, up in (('index.html', ''), ('demo/index.html', '../')):
            head = (root / page).read_text().split('</head>')[0]
            self.assertIn(f'<link rel="icon" href="{up}favicon.svg" type="image/svg+xml" sizes="any">', head, page)
            self.assertIn(f'<link rel="icon" href="{up}favicon-32.png" type="image/png" sizes="32x32">', head, page)
            self.assertIn(f'<link rel="apple-touch-icon" href="{up}apple-touch-icon.png">', head, page)
        # the SVG has a size of its own: without one, Chrome drew it at about 10 of the tab's 16 points
        self.assertTrue((root / 'favicon.svg').read_text().startswith('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"'))
        png = (root / 'favicon-32.png').read_bytes()
        self.assertEqual(png[:8], b'\x89PNG\r\n\x1a\n')
        self.assertEqual(int.from_bytes(png[16:20], 'big'), 32)
        self.assertEqual((root / 'apple-touch-icon.png').read_bytes()[:8], b'\x89PNG\r\n\x1a\n')

    def test_it_opens_on_the_welcome_page_two_days_before_dinner(self):
        d = self.open()
        self.assertEqual(d.js("[S.eid, S.view, !!S.me]"), ['demo', 'landing', False])
        self.assertEqual(d.js("[...document.querySelectorAll('input[name=role]')].map(x => x.value)"), ['host', 'h', 'owner'])
        today = datetime.date.today()
        self.assertEqual(d.js("S.plan.date"), (today + datetime.timedelta(days=2)).isoformat())
        self.assertEqual(d.js("Math.round((dinnerAt(S.plan) - now()) / 3600000)"), 48)
        self.assertEqual(d.js("document.querySelector('meta[name=robots]').content"), 'noindex, nofollow')
        # the bar is just the Demo tag: nothing to configure or reset
        self.assertEqual(d.js("document.querySelector('.demobar').innerText.trim().toLowerCase()"), 'demo')
        self.assertEqual(d.js("document.querySelectorAll('.demobar button, .demobar select, .demobar input').length"), 0)
        self.assertNotIn('Pretend', d.js("document.getElementById('app').innerText"))

    def test_the_host_sees_a_meal_on_track(self):
        d = self.open()
        d.land('Morgan', 'host')
        self.assertEqual(d.js("[S.view, S.me.name, S.me.role, S.hostUser]"), ['dashboard', 'Morgan', 'host', True])
        self.assertEqual(d.js("S.people['demo-host-bethany'].name"), 'Morgan')
        self.assertEqual(d.js("window.scrollY"), 0)
        text = d.js("document.getElementById('app').innerText")
        self.assertIn('2 dishes are ready to review', text)
        self.assertIn('Jordan added "Spiced apple crumble"', text)
        self.assertIn('On track', text)
        self.assertNotIn('behind', text.lower())
        self.assertNotIn('Pretend', text)
        late = d.js("""S.plan.tasks.filter(t => !t.final && !isDone(t) && (t.who === 'mm' ? endOf(S.plan, t) <= now() : dueOf(S.plan, t) <= now())).map(t => t.title)""")
        self.assertEqual(late, [])
        self.assertEqual([i for i in d.js("planIssues(S.plan).map(i => i.lv)") if i != 'info'], [])
        # the clock stays put while someone looks around
        first = d.js("now()")
        d.page.wait_for_timeout(1100)
        self.assertEqual(d.js("now()"), first)
        # Switch user goes back to the Welcome page
        d.reload_via('switch')
        self.assertEqual(d.js("[S.view, !!S.me, S.hostUser]"), ['landing', False, False])
        self.assertIn('host', d.js("[...document.querySelectorAll('input[name=role]')].map(x => x.value)"))

    def test_helpers_and_dish_owners_join_as_themselves(self):
        d = self.open()
        d.land('Casey', 'h')
        self.assertEqual(d.js("[S.view, S.me.name, S.me.role, S.hostUser]"), ['helper', 'Casey', 'h', False])
        self.assertTrue(d.js("!!S.people[S.me.key]"))
        # nothing here leads out of the demo
        d.js("openModal('menu')")
        self.assertFalse(d.js("[...document.querySelectorAll('[data-act=signOut], [data-act=askLeave]')].some(b => b.offsetParent)"))
        d.js("closeModal()")
        d.reload_via('switch')
        d.page.check('input[name=role][value=owner]')
        # Jordan's cornbread is taken, and its row keeps the same spacing as the others
        self.assertTrue(d.js("document.querySelector('input[name=dish][value=cornbread]').disabled"))
        self.assertEqual(d.js("getComputedStyle(document.querySelector('.dish.taken')).paddingLeft"), '12px')
        d.land('Avery', 'owner', dish='brisket')
        self.assertEqual(d.js("[S.view, S.me.name, S.people[S.me.key].dishes]"), ['mine', 'Avery', ['brisket']])
        # Add dishes has no way out to Claude in the demo
        d.js("go('addDish')")
        self.assertEqual(d.js("[S.view, !!document.querySelector('[data-act=bulkRead]'), [...document.querySelectorAll('.dq-alt, [data-v=importDish]')].some(b => b.offsetParent)]"), ['addDish', True, False])

    def test_the_pretend_assistant_answers_and_reads_dishes(self):
        d = self.open()
        d.land('Morgan', 'host')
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
        d.land('Morgan', 'host')
        d.reload_via('switch')
        d.land('Casey', 'h')
        self.assertTrue(d.hosts <= ALLOWED_HOSTS, d.hosts - ALLOWED_HOSTS)
        self.assertEqual(d.js("Object.keys(window.localStorage)"), [])
        self.assertTrue(all(k.startswith('demo:') for k in d.js("Object.keys(window.sessionStorage)")))

    def test_on_a_phone_the_demo_bar_is_one_row_and_nothing_overflows(self):
        d = self.open(PHONE)
        self.assertLess(d.js("document.querySelector('.demobar').getBoundingClientRect().height"), 56)
        self.assertEqual(d.js("document.documentElement.scrollWidth - document.documentElement.clientWidth"), 0, 'landing')
        d.land('Morgan', 'host')
        for view in ('dashboard', 'recipes', 'helpers', 'chat'):
            d.js(f"go('{view}')")
            self.assertEqual(d.js("document.documentElement.scrollWidth - document.documentElement.clientWidth"), 0, view)


def tearDownModule():
    shutdown()


if __name__ == '__main__':
    unittest.main()
