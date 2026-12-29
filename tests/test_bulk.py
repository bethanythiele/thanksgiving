"""Adding several dishes at once: listing them, reading them in the background, the card on the dashboard,
and the two-step review (host or helper, then the schedule).

The Assistant is stubbed: green beans come back as a hot side, anything with "cobbler" as a dessert served
after dinner, and a link with "nothing-here" as a page with no recipe on it.
"""
import base64
import struct
import unittest
import zlib

from harness import HELPER, HOST, OWNER, WEB, PHONE, AppTest, shutdown

FAKE_READ = r"""
window.__fakeRead = (whole) => {
  const prompt = whole.split('RECIPE:').pop();   // just the recipe, not the rest of the plan
  if(/nothing.here/i.test(prompt)) return {error: 'There is no recipe on this page'};
  if(/cobbler/i.test(prompt)) return {name: 'Peach cobbler', short: 'Cobbler', serve: {when: 'after', why: 'Best warm, soon after dinner'},
    meta: [], notes: [], ingredients: [{g: 'Filling', items: ['6 peaches']}], steps: [{h: 'Bake', x: 'Bake until bubbling.'}],
    tasks: [
      {title: 'Slice peaches', who: 'h', day: 0, t: '15:00', dur: 15, for: 'Bake cobbler', before: 10, steps: ['Slice 6 peaches.']},
      {title: 'Mix topping', who: 'mm', day: 0, t: '15:30', dur: 10, after: [], active: true, steps: ['Mix 1 cup flour, 1/2 cup sugar and 1 stick butter.']},
      {title: 'Bake cobbler', who: 'mm', day: 0, t: '16:00', dur: 40, after: ['Mix topping'], steps: ['Bake at 375°F until bubbling.'],
       oven: {temp: 375, min: 40, max: 45, slots: 1, check: 'bubbling and golden'}}]};
  return {name: 'Garlic green beans', short: 'Beans', serve: {when: 'hot', why: 'Best straight from the pan'},
    meta: [], notes: [], ingredients: [{g: 'Beans', items: ['2 lb green beans']}], steps: [{h: 'Cook', x: 'Blanch, then sauté.'}],
    tasks: [
      {title: 'Trim beans', who: 'h', day: 0, t: '15:00', dur: 15, for: 'Blanch beans', before: 10, steps: ['Trim 2 lb green beans.']},
      {title: 'Salt and chill', who: 'mm', day: 0, t: '14:00', dur: 5, after: [], rest: 30, wait: true, active: true, steps: ['Toss with 1 tsp salt and chill.']},
      {title: 'Blanch beans', who: 'mm', day: 0, t: '16:00', dur: 8, after: ['Salt and chill'], uses: {burner: 1}, active: false, steps: ['Boil 4 minutes.']},
      {title: 'Sauté with garlic', who: 'mm', day: 0, t: '16:30', dur: 10, after: ['Blanch beans'], uses: {burner: 1}, active: true, steps: ['Sauté with 3 cloves garlic.']}]};
};
"""
STUB = """gemini.M.getGenerativeModel = () => ({generateContent: async parts => {
  (window.__calls = window.__calls || []).push({prompt: parts[0].text, images: parts.length - 1});
  return {response: {text: () => JSON.stringify(window.__fakeRead(parts[0].text))}}; }});"""
COBBLER = 'Peach cobbler\n6 peaches, 1 cup flour, 1/2 cup sugar, 1 stick butter.\nSlice the peaches, top with the mix and bake at 375°F.'
APP_TEXT = "document.getElementById('app').innerText"


def png():
    """A small, real PNG: 40 x 30 pixels of orange."""
    raw = b''.join(b'\x00' + b'\xe9\x53\x22' * 40 for _ in range(30))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 40, 30, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b'')


class Bulk(AppTest):
    def start(self, who=HOST, size=WEB, extra=''):
        app = self.open(who, size, FAKE_READ + extra)
        app.run(STUB)
        return app

    def add_two(self, app, link='https://cooking.test/garlic-green-beans'):
        app.run("ACTS.addDishes();")    # several at once: the new-event checklist's Add dishes
        app.page.fill('.dq:nth-child(1) input[type=url]', link)
        app.page.click('[data-act=bulkAdd]')
        app.page.click('.dq:nth-child(2) [data-act=bulkMode][data-v=text]')
        app.page.fill('.dq:nth-child(2) textarea', COBBLER)

    def read_all(self, app):
        app.page.click('[data-act=bulkRead]')
        app.page.wait_for_function("S.view === 'reading'")
        app.page.wait_for_function("Object.values(S.jobs || {}).some(j => j.status === 'ready' || j.status === 'failed')", timeout=10000)
        return app.js("Object.keys(S.jobs)[0]")

    def ids(self, app, title):
        return app.js("(t) => S.draft.plan.tasks.find(x => x.title === t).id", title)

    def test_a_host_reads_two_dishes_reviews_them_and_adds_them(self):
        app = self.start()
        self.add_two(app)
        self.assertIn('Add 2 dishes', app.js(APP_TEXT))
        self.assertNotIn('by hand', app.js(APP_TEXT))
        self.assertIn('use Claude instead', app.js(APP_TEXT))
        jid = self.read_all(app)
        # both read, each with its own request; the stored job has what was given
        self.assertEqual(len(app.js("window.__calls")), 2)
        inp = app.stored(f'jobs/{jid}/inputs/1')
        self.assertEqual((inp['kind'], inp['text'][:13], inp['link']), ('text', 'Peach cobbler', None))
        self.assertEqual(app.stored(f'jobs/{jid}/inputs/0')['link'], 'https://cooking.test/garlic-green-beans')
        self.assertIn('Ready to review', app.js(APP_TEXT))
        # the dashboard card
        app.run("go('dashboard');")
        self.assertIn('2 dishes are ready to review', app.js(APP_TEXT))
        app.page.click('.jobcard [data-act=jobReview]')
        app.page.wait_for_function("S.view === 'bulkReview'")
        # step 1: host or helper, filled in
        self.assertEqual(app.js("S.draft.step"), 'who')
        text = app.js(APP_TEXT)
        self.assertIn('Designate steps as host or helper', text)
        self.assertIn('Step 1 of 2', text)
        trim = self.ids(app, 'Trim beans')
        self.assertEqual(app.js(f"document.querySelector('[data-act=rvWho][data-id=\"{trim}\"][data-v=h]').getAttribute('aria-pressed')"), 'true')
        salt = self.ids(app, 'Salt and chill')
        app.page.click(f'[data-act=rvWho][data-id="{salt}"][data-v=h]')
        st = app.js(f"(() => {{ const t = findTask(S.draft.plan, '{salt}'); return [t.who, t.for && findTask(S.draft.plan, t.for.id).title]; }})()")
        self.assertEqual(st, ['h', 'Blanch beans'])
        # a step's details, and editing its instructions
        saute = self.ids(app, 'Sauté with garlic')
        app.page.click(f'[data-act=rvStep][data-id="{saute}"]')
        self.assertIn('Sauté with 3 cloves garlic.', app.js("document.querySelector('.dialog[data-kind=rvStep]').innerText"))
        app.page.click('.dialog [data-act=rvEdit]')
        app.page.fill('#rv-lines', 'Heat 2 tbsp oil.\nSauté with 3 cloves garlic.')
        app.page.click('.dialog [data-act=rvEditSave]')
        self.assertEqual(app.js(f"findTask(S.draft.plan, '{saute}').steps"), ['Heat 2 tbsp oil.', 'Sauté with 3 cloves garlic.'])
        app.run("closeModal();")
        # step 2: the schedule, by when each dish is served
        app.page.click('[data-act=rvNext]')
        text = app.js(APP_TEXT)
        self.assertIn('Check the schedule', text)
        self.assertIn('when each host step starts', text)
        self.assertIn('Hot at dinner', text)
        self.assertIn('After dinner', text)
        self.assertIn('Best warm, soon after dinner', text)
        ends = app.js("""(() => { const p = S.draft.plan, out = {};
            for(const k of S.draft.recipeIds) out[p.recipes[k].short] = [Math.max(...p.tasks.filter(t => t.r === k && t.who === 'mm').map(t => endOf(p, t))) - serveTarget(p, k), serveOf(p, k).when];
            return out; })()""")
        # ready when they're served (the beans a little early: the host's hands are busy right before dinner)
        self.assertEqual((ends['Beans'][1], ends['Cobbler']), ('hot', [0, 'after']))
        self.assertTrue(-30 * 60000 <= ends['Beans'][0] <= 0, ends)
        # every dish shows all of its host steps, each with its start time (none hidden, no way to hide them)
        self.assertTrue(app.js("""S.draft.recipeIds.every(k => document.querySelector('#rvw-' + k).closest('.rv-dish').querySelectorAll('.rv-time').length
            === S.draft.plan.tasks.filter(t => t.r === k && t.who === 'mm' && !t.final).length)"""))
        self.assertEqual(app.js("document.querySelectorAll('[data-act=rvSeeAll]').length"), 0)
        self.assertIn('Starts', app.js("document.querySelector('.rv-time').innerText"))
        # the beans: the Assistant said hot at dinner, so the choices are hot or a time of your own
        beans, cobbler = app.js("S.draft.recipeIds")
        app.page.click(f'[data-act=rvServe][data-id="{beans}"]')
        self.assertEqual(app.js("[...document.querySelectorAll('input[name=rv-pick]')].map(x => x.value)"), ['hot', 'at'])
        app.page.check('input[name=rv-pick][value=at]')
        app.page.select_option('#rvs-day', '0')
        app.page.fill('#rvs-time', '12:00')
        app.page.click('.dialog [data-act=rvServeSave]')
        self.assertEqual(app.js(f"[serveOf(S.draft.plan, '{beans}').when, serveOf(S.draft.plan, '{beans}').at]"), ['at', [0, '12:00']])
        self.assertEqual(app.js(f"serveTarget(S.draft.plan, '{beans}') - at(0, '12:00')"), 0)
        self.assertIn('Ready by 12:00 PM', app.js(APP_TEXT))
        app.page.click('#toast [data-act=rvUndo]')
        self.assertEqual(app.js(f"serveOf(S.draft.plan, '{beans}').when"), 'hot')
        # the cobbler: hot, the Assistant's pick (after dinner), or a time of your own; its pick can be chosen again
        app.page.click(f'[data-act=rvServe][data-id="{cobbler}"]')
        self.assertEqual(app.js("[...document.querySelectorAll('input[name=rv-pick]')].map(x => x.value)"), ['hot', 'sug', 'at'])
        self.assertIn("The Assistant's pick", app.js("document.querySelector('.dialog').innerText"))
        app.page.check('input[name=rv-pick][value=hot]')
        app.page.click('.dialog [data-act=rvServeSave]')
        self.assertEqual(app.js(f"serveOf(S.draft.plan, '{cobbler}').when"), 'hot')
        app.page.click(f'[data-act=rvServe][data-id="{cobbler}"]')
        app.page.check('input[name=rv-pick][value=sug]')
        app.page.click('.dialog [data-act=rvServeSave]')
        self.assertEqual(app.js(f"[serveOf(S.draft.plan, '{cobbler}').when, serveOf(S.draft.plan, '{cobbler}').why]"), ['after', 'Best warm, soon after dinner'])
        # put the cobbler in the oven half an hour earlier: the topping moves with it
        bake = self.ids(app, 'Bake cobbler')
        was = app.js(f"(() => {{ const p = S.draft.plan; return [sched(p, findTask(p, '{bake}')), hm(sched(p, findTask(p, '{bake}')) - 30 * 60000)]; }})()")
        app.page.click(f'[data-act=rvTime][data-id="{bake}"]')
        app.page.fill('#rvt-time', was[1])
        pv = app.js("document.getElementById('rvt-preview').innerText")
        self.assertIn('Still ready by', pv)
        app.page.click('.dialog [data-act=rvTimeSave]')
        self.assertEqual(app.js(f"sched(S.draft.plan, findTask(S.draft.plan, '{bake}'))"), was[0] - 30 * 60000)
        self.assertIn('Moved', app.js(APP_TEXT))
        # add them
        app.page.click('[data-act=rvAdd]')
        app.page.wait_for_timeout(150)
        plan = app.stored('plan/current')['plan']
        names = [plan['recipes'][k]['name'] for k in plan['recipeOrder']]
        self.assertIn('Garlic green beans', names)
        self.assertIn('Peach cobbler', names)
        self.assertEqual([t['who'] for t in plan['tasks'] if t['title'] == 'Salt and chill'], ['h'])
        self.assertEqual(app.js("S.view"), 'dashboard')
        self.assertIn('Added 2 dishes', app.js("document.getElementById('toast').textContent"))
        self.assertFalse(app.js(f"window.__fakeHas('events/ev1/jobs/{jid}') || window.__fakeHas('events/ev1/jobs/{jid}/results/0')"))
        self.assertNotIn('ready to review', app.js(APP_TEXT))

    def test_a_dish_that_cant_be_read_stays_on_the_dashboard_to_fix(self):
        app = self.start()
        self.add_two(app, link='https://cooking.test/nothing-here')
        jid = self.read_all(app)
        app.run("go('dashboard');")
        text = app.js(APP_TEXT)
        self.assertIn('1 dish is ready to review', text)
        self.assertIn("1 dish couldn't be read", text)
        app.page.click('.jobcard [data-act=jobReview]')
        app.page.wait_for_function("S.view === 'bulkReview'")
        app.page.click('[data-act=rvNext]')
        app.page.click('[data-act=rvAdd]')
        app.page.wait_for_timeout(150)
        text = app.js(APP_TEXT)
        self.assertIn("A dish couldn't be read", text)
        self.assertIn('There is no recipe on this page', text)
        app.page.click('.jobcard [data-act=jobFix]')
        app.page.wait_for_function("S.view === 'addDish' && document.querySelector('.dq')")
        self.assertEqual(app.js("document.querySelector('.dq input[type=url]').value"), 'https://cooking.test/nothing-here')
        self.assertIn('There is no recipe on this page', app.js("document.querySelector('.dq-err').textContent"))
        # reading it again replaces the old job
        app.page.fill('.dq input[type=url]', 'https://cooking.test/garlic-green-beans')
        app.page.click('[data-act=bulkRead]')
        app.page.wait_for_function(f"!window.__fakeHas('events/ev1/jobs/{jid}')")

    def test_with_no_helpers_the_review_goes_straight_to_the_schedule(self):
        app = self.start()
        app.run("const p = clone(S.plan); p.helpers = false; savePlan(p);")
        self.add_two(app)
        self.read_all(app)
        app.run("go('dashboard');")
        app.page.click('.jobcard [data-act=jobReview]')
        app.page.wait_for_function("S.view === 'bulkReview'")
        text = app.js(APP_TEXT)
        self.assertIn('Check the schedule', text)
        self.assertNotIn('Step 1 of 2', text)
        self.assertNotIn('Designate steps', text)

    def test_each_dish_needs_something_to_read(self):
        app = self.start()
        app.run("ACTS.addDishes();")
        app.page.click('[data-act=bulkAdd]')
        app.page.click('.dq:nth-child(2) [data-act=bulkMode][data-v=text]')
        app.page.fill('.dq:nth-child(2) textarea', 'too short')
        app.page.click('[data-act=bulkRead]')
        # dish 1 was left empty, so it's skipped; dish 2 needs the whole recipe
        errs = app.js("[...document.querySelectorAll('.dq-err')].map(e => e.textContent)")
        self.assertEqual(errs, ['', 'Paste the whole recipe, with its ingredients and instructions.'])
        # with nothing at all, the first dish says what it needs
        app.page.fill('.dq:nth-child(2) textarea', '')
        app.page.click('[data-act=bulkRead]')
        errs = app.js("[...document.querySelectorAll('.dq-err')].map(e => e.textContent)")
        self.assertEqual(errs, ['Paste a link to the recipe, or remove this dish.', 'Paste the recipe, or remove this dish.'])
        self.assertEqual(app.js("S.view"), 'addDish')
        self.assertIsNone(app.js("window.__calls || null"))

    def test_photos_are_shrunk_stored_and_sent_with_the_prompt(self):
        app = self.start(size=PHONE)
        app.run("go('addDish');")
        app.page.click('.dq [data-act=bulkMode][data-v=photo]')
        app.page.set_input_files('.dq input[type=file]', files=[{'name': 'card.png', 'mimeType': 'image/png', 'buffer': png()}])
        self.assertIn('1 photo ready: card.png', app.js(APP_TEXT))
        jid = self.read_all(app)
        img = app.stored(f'jobs/{jid}/images/0-0')
        self.assertEqual(img['mime'], 'image/jpeg')
        self.assertEqual(base64.b64decode(img['data'])[:3], b'\xff\xd8\xff')
        call = app.js("window.__calls[0]")
        self.assertEqual(call['images'], 1)
        self.assertIn('in the attached photo', call['prompt'])
        self.assertEqual(app.js("document.documentElement.scrollWidth - document.documentElement.clientWidth"), 0)

    def test_a_dish_owner_sends_what_they_read_to_the_host(self):
        app = self.start(OWNER, PHONE)
        app.run("go('addDish');")
        app.page.fill('.dq input[type=url]', 'https://cooking.test/garlic-green-beans')
        self.assertTrue(app.js("document.getElementById('bulk-own').checked"))
        jid = self.read_all(app)
        app.run("go('mine');")
        app.page.click('.jobcard [data-act=jobReview]')
        app.page.wait_for_function("S.view === 'bulkReview'")
        self.assertIn("Designate steps as yours or a helper's", app.js(APP_TEXT))
        app.page.click('[data-act=rvNext]')
        app.page.click('[data-act=rvAdd]')
        app.page.wait_for_timeout(150)
        subs = app.js("Object.values(S.subs).filter(s => s.by === S.key)")
        self.assertEqual([(s['recipe']['name'], s['own']) for s in subs], [('Garlic green beans', True)])
        self.assertNotIn('Garlic green beans', [r['name'] for r in app.stored('plan/current')['plan']['recipes'].values()])
        self.assertFalse(app.js(f"window.__fakeHas('events/ev1/jobs/{jid}')"))

    def test_a_helper_who_adds_a_dish_theyre_making_gets_the_dish_makers_view(self):
        app = self.start(HELPER, PHONE)
        self.assertEqual(app.js("[effRole(), S.view, !!document.querySelector('.tabbar, nav.tabs')]")[:2], ['h', 'helper'])
        app.run("go('addDish');")
        app.page.fill('.dq input[type=url]', 'https://cooking.test/garlic-green-beans')
        self.assertTrue(app.js("document.getElementById('bulk-own').checked"))
        self.read_all(app)
        # they're making a dish now: My tasks, Recipes and Help out, kept for next time
        self.assertEqual(app.js("[effRole(), S.me.role, JSON.parse(localStorage.getItem('sc-me:ev1')).role]"), ['owner', 'owner', 'owner'])
        self.assertEqual(app.stored('people/h1-alex')['role'], 'owner')
        app.run("go(homeView());")
        self.assertEqual(app.js("S.view"), 'mine')
        self.assertTrue(app.js("[...document.querySelectorAll('[data-act=go][data-v=recipes]')].some(b => b.offsetParent)"))
        app.page.click('.jobcard [data-act=jobReview]')
        app.page.wait_for_function("S.view === 'bulkReview'")
        app.page.click('[data-act=rvNext]')
        app.page.click('[data-act=rvAdd]')
        app.page.wait_for_timeout(150)
        # their Recipes tab: only their own dish, waiting for the host; nobody else's recipes
        app.run("go('recipes');")
        text = app.js(APP_TEXT)
        self.assertIn('Waiting for the host', text)
        self.assertIn('Garlic green beans', text)
        self.assertEqual(app.js("document.querySelectorAll('.subtab').length"), 0)

    def test_someone_making_dishes_sees_only_their_own_recipes(self):
        app = self.start(OWNER, WEB)
        mine = app.js("myDishes()")
        self.assertTrue(mine)
        app.run("go('recipes');")
        self.assertEqual(app.js("[...document.querySelectorAll('.r-open')].map(b => b.dataset.v)"), mine)
        self.assertEqual(app.js("document.querySelectorAll('[data-act=askRemoveRecipe]').length"), 0)
        app.page.click('.r-open')
        self.assertEqual(app.js("[...document.querySelectorAll('.subtab')].map(b => b.dataset.v)"), mine)
        # even if something points at another dish, it isn't shown
        other = app.js("S.plan.recipeOrder.find(k => !myDishes().includes(k))")
        app.run(f"S.recipeTab = '{other}'; render();")
        self.assertNotIn(app.js(f"S.plan.recipes['{other}'].name"), app.js(APP_TEXT))
        host = self.start(HOST, WEB)
        host.run("go('recipes');")
        self.assertEqual(host.js("document.querySelectorAll('.r-open').length"), host.js("S.plan.recipeOrder.length") + 1)   # and the kitchen jobs

    def test_a_helper_adding_a_dish_for_someone_else_stays_a_helper_and_can_still_review_it(self):
        app = self.start(HELPER, PHONE)
        app.run("go('addDish');")
        app.page.fill('.dq input[type=url]', 'https://cooking.test/garlic-green-beans')
        app.page.uncheck('#bulk-own')
        self.read_all(app)
        self.assertEqual(app.js("effRole()"), 'h')
        app.run("go(homeView());")
        self.assertEqual(app.js("S.view"), 'helper')
        self.assertTrue(app.js("!!document.querySelector('.jobcard [data-act=jobReview]')"))

    def test_when_the_server_reads_dishes_the_app_waits_then_steps_in_if_it_doesnt(self):
        app = self.start()
        app.run("S.features = {serverReading: true};")
        app.run("go('addDish');")
        app.page.fill('.dq input[type=url]', 'https://cooking.test/garlic-green-beans')
        app.page.click('[data-act=bulkRead]')
        app.page.wait_for_function("S.view === 'reading' && Object.values(S.jobs || {}).length")
        app.page.wait_for_timeout(500)
        jid = app.js("Object.keys(S.jobs)[0]")
        self.assertEqual(app.js("Object.values(S.jobs)[0].status"), 'queued')
        self.assertIn('You can close Sous Crew', app.js(APP_TEXT))
        self.assertIsNone(app.js("window.__calls || null"))
        # nobody picked it up for a while: this app reads it after all
        app.run(f"db.doc('jobs/{jid}').update({{queuedAt: Date.now() - 60000}}).then(() => setTimeout(pumpJobs, 50));")
        app.page.wait_for_function("Object.values(S.jobs).some(j => j.status === 'ready')", timeout=10000)
        self.assertEqual(app.js(f"window.__fakeGet('events/ev1/jobs/{jid}').runner"), 'page')

    def test_a_reading_left_unfinished_on_another_device_is_picked_up(self):
        app = self.start()
        app.run("""db.doc('jobs/old1').set({by: S.uid, at: Date.now() - 600000, n: 1, own: false, status: 'reading', runner: 'page', dev: 'other-phone',
            claimedAt: Date.now() - 600000, labels: ['Beans']}).then(() => db.doc('jobs/old1/inputs/0').set({kind: 'link', url: 'https://cooking.test/beans', text: '',
            link: 'https://cooking.test/beans', images: 0, prompt: 'Read https://cooking.test/beans'})).then(() => setTimeout(pumpJobs, 50));""")
        app.page.wait_for_function("S.jobs && S.jobs.old1 && S.jobs.old1.status === 'ready'", timeout=10000)
        self.assertEqual(app.js("[S.jobs.old1.dev === DEV_ID, S.jobs.old1.d0.s, S.jobs.old1.d0.name]"), [True, 'done', 'Garlic green beans'])


if __name__ == '__main__':
    unittest.main()
