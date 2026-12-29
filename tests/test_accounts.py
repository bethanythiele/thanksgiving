"""Accounts and events: signing in, your events, starting an event, invite links,
co-hosts, and moving the Thanksgiving plan from before accounts into an event.

The fake database doesn't enforce the access rules (rules/ tests the real ones), so
tests that depend on who may see what add RULES_LITE, a small imitation of them.
"""
import json
import unittest

from harness import HOST, HELPER, NOONE, WEB, PHONE, RULES_LITE, INVITE, AppTest, AppPage, shutdown


class AppPageNoWait(AppPage):
    """Opens the app without waiting for it to be ready (for tests of a load that never finishes)."""
    def ready(self):
        pass

SIGNED_OUT = "window.__testUser = null;"
def google(uid, name, email):
    return "window.__testGoogle = %s;" % json.dumps({'uid': uid, 'isAnonymous': False, 'displayName': name, 'email': email})
def as_google(uid, name, email):
    """Start already signed in with this Google account."""
    return "window.__testUser = %s;" % json.dumps({'uid': uid, 'isAnonymous': False, 'displayName': name, 'email': email})
NEW_GUEST = "window.__testUser = null;"   # the app signs them in as a guest when they open a link
APP_TEXT = "document.getElementById('app').innerText"


class Accounts(AppTest):
    # ---- home
    def test_signed_out_home_invites_hosts_to_sign_in_and_explains_links(self):
        app = self.open(NOONE, PHONE, SIGNED_OUT, hash='#/')
        text = app.js(APP_TEXT)
        self.assertIn('Sign in with Google to host', text)
        self.assertIn('Open the invite link', text)
        self.assertEqual(app.js("document.documentElement.scrollWidth - document.documentElement.clientWidth"), 0)

    def test_signing_in_shows_your_events(self):
        app = self.open(NOONE, WEB, SIGNED_OUT + google('local-fig', 'Bethany Thiele', 'bethany@example.com'), hash='#/')
        app.reloading(lambda: app.page.click('[data-act=signIn]'))
        text = app.js(APP_TEXT)
        self.assertIn('Hi, Bethany', text)
        self.assertIn('Thanksgiving', text)
        self.assertIn('Signed in as bethany@example.com', text)
        self.assertNotIn('Delete account', text)

    def test_a_new_host_starts_an_event_and_lands_in_it(self):
        app = self.open(NOONE, WEB, as_google('zoe', 'Zoe Park', 'zoe@example.com'), hash='#/')
        self.assertIn('No events yet', app.js(APP_TEXT))
        app.page.click('[data-act=newEvent]')
        app.page.fill('#ne-name', 'Christmas dinner')
        app.page.fill('#ne-date', '2026-12-25')
        app.page.fill('#ne-time', '17:30')
        app.reloading(lambda: app.page.click('[data-act=createEvent]'))
        eid = app.js("S.eid")
        self.assertRegex(app.js("location.hash"), r'^#/e/[A-Za-z0-9_-]{20}$')
        self.assertEqual(app.js("[S.me.role, S.me.name, S.view]"), ['host', 'Zoe', 'dashboard'])
        ev = app.js("window.__fakeGet('events/' + S.eid)")
        self.assertEqual((ev['name'], ev['owner'], ev['hostIds'], ev['date']), ('Christmas dinner', 'zoe', ['zoe'], '2026-12-25'))
        plan = app.stored('plan/current')['plan']
        self.assertEqual((plan['recipeOrder'], plan['dinner'], plan['date']), ([], '17:30', '2026-12-25'))
        app.page.wait_for_timeout(200)
        self.assertEqual(app.stored('people/zoe-zoe')['role'], 'host')
        # every host screen works on an empty plan
        for view in ['dashboard', 'recipes', 'helpers', 'chat', 'recipesAdmin', 'kitchen', 'dinner', 'schedule']:
            app.run(f"go('{view}');")
            self.assertNotIn('This page hit a problem', app.js(APP_TEXT), view)
        # and it's listed at home
        app.reloading(lambda: app.run("goRoute('#/');"))
        self.assertIn('Christmas dinner', app.js(APP_TEXT))

    def test_creating_an_event_needs_a_name(self):
        app = self.open(NOONE, WEB, as_google('zoe', 'Zoe Park', 'zoe@example.com'), hash='#/')
        app.page.click('[data-act=newEvent]')
        app.page.click('[data-act=createEvent]')
        self.assertIn('Give the event a name', app.js("document.getElementById('ne-err').textContent"))

    def test_renaming_the_event_or_moving_its_date_updates_the_event_list(self):
        app = self.open(HOST, WEB)
        app.run("go('dinner');")
        app.page.fill('#dinner-name', 'Friendsgiving')
        app.page.fill('#dinner-date', '2026-11-28')
        app.page.dispatch_event('#dinner-date', 'change')
        app.page.click('.savebar [data-act=saveDraft]')
        app.page.wait_for_timeout(200)
        ev = app.js("window.__fakeGet('events/ev1')")
        self.assertEqual((ev['name'], ev['date'], ev['hostIds']), ('Friendsgiving', '2026-11-28', ['local-fig']))
        self.assertEqual(app.stored('plan/current')['plan']['name'], 'Friendsgiving')

    def test_a_new_event_shows_a_checklist_that_ticks_off_and_folds_away(self):
        app = self.open(NOONE, PHONE, as_google('zoe', 'Zoe Park', 'zoe@example.com'), hash='#/')
        app.page.click('[data-act=newEvent]')
        app.page.fill('#ne-name', 'Christmas dinner')
        app.reloading(lambda: app.page.click('[data-act=createEvent]'))
        steps = lambda: app.js("[...document.querySelectorAll('.setup-list li')].map(li => li.classList.contains('done'))")
        self.assertEqual(steps(), [False, False, False])
        # hiding it before any step is done leaves its heading, to show it again
        app.page.click('[data-act=setupFold]')
        self.assertEqual(app.js("document.querySelector('.setup').innerText.replace(/\\s+/g, ' ').trim()"), 'Get your meal ready Show 0 of 3 done')
        app.page.reload(); app.ready()
        self.assertEqual(app.js("document.querySelectorAll('.setup-list').length"), 0)
        app.page.click('[data-act=setupFold]')
        self.assertEqual(app.js("[...document.querySelectorAll('.setup-list .btn.primary')].map(b => b.textContent)"), ['Add dishes'])
        app.run("go('kitchen');")
        app.page.wait_for_timeout(100)
        app.run("go('dashboard');")
        self.assertEqual(steps(), [False, True, False])
        app.run("savePerson(S.uid + '-riley', {name: 'Riley', role: 'h'});")    # someone joined through the link
        self.assertEqual(steps(), [False, True, True])
        # Hide folds it to its heading, and Show brings it back, even before any step is done
        app.page.click('[data-act=setupFold]')
        self.assertEqual(app.js("[document.querySelectorAll('.setup').length, document.querySelectorAll('.setup-list').length]"), [1, 0])
        self.assertEqual(app.js("document.querySelector('.setup').innerText.replace(/\\s+/g, ' ').trim()"), 'Get your meal ready Show 2 of 3 done')
        app.page.click('[data-act=setupFold]')
        self.assertEqual(steps(), [False, True, True])

    def test_events_from_before_the_checklist_dont_show_it(self):
        app = self.open(HOST, WEB)
        self.assertEqual(app.js("document.querySelectorAll('.setup').length"), 0)

    # ---- invite links
    def test_a_guest_opens_the_invite_link_picks_a_name_and_is_in(self):
        app = self.open(NOONE, PHONE, NEW_GUEST + RULES_LITE, hash=f'#/join/ev1/{INVITE}')
        app.page.wait_for_function("location.hash === '#/e/ev1' && typeof S !== 'undefined' && S.ready && S.view === 'landing'")
        app.ready()
        uid = app.js("AUTH.user.uid")
        self.assertTrue(uid.startswith('anon-'))
        self.assertEqual(app.js("[location.hash, S.view]"), ['#/e/ev1', 'landing'])
        self.assertNotIn("I'm the host", app.js(APP_TEXT))
        self.assertEqual(app.js(f"window.__fakeGet('events/ev1/members/{uid}').invite"), INVITE)
        app.page.fill('#land-name', 'Riley')
        app.page.click('input[name=role][value=h]')
        app.page.click('[data-act=landContinue]')
        app.page.wait_for_timeout(150)
        self.assertEqual(app.js("[S.view, S.me.key]"), ['helper', uid + '-riley'])
        self.assertEqual(app.stored(f'people/{uid}-riley')['role'], 'h')

    def test_an_invited_co_host_who_opens_the_guest_link_joins_as_a_guest(self):
        invited = "(() => { const mk = window.__mkStore; window.__mkStore = () => { const s = mk(); s['events/ev1'].cohostEmails = ['alex@example.com']; return s; }; })();"
        app = self.open(NOONE, PHONE, as_google('alex-g', 'Alex Kim', 'alex@example.com') + invited + RULES_LITE, hash=f'#/join/ev1/{INVITE}')
        app.page.wait_for_function("location.hash === '#/e/ev1' && typeof S !== 'undefined' && S.ready && S.view === 'landing'")
        app.ready()
        self.assertEqual(app.js("[location.hash, S.view, S.conn]"), ['#/e/ev1', 'landing', 'live'])
        self.assertIsNotNone(app.js("window.__fakeGet('events/ev1/members/alex-g')"))

    def test_a_load_that_hangs_retries_once_then_offers_reload(self):
        hang = "window.__stuckMs = 800; window.__fakeHang = p => p === 'events/ev1';"
        app = AppPageNoWait(NOONE, PHONE, NEW_GUEST + RULES_LITE + hang, hash='#/e/ev1')
        self._pages.append(app)
        app.page.wait_for_function("sessionStorage.getItem('sc-retried') === '1' && typeof S !== 'undefined' && S.stuck === true", timeout=8000)
        self.assertIn('taking longer than usual', app.js(APP_TEXT))
        self.assertEqual(app.js("performance.getEntriesByType('navigation')[0].type"), 'reload')

    def test_a_link_that_was_turned_off_says_so(self):
        app = self.open(NOONE, PHONE, NEW_GUEST + RULES_LITE, hash='#/join/ev1/tok-old-link')
        self.assertIn("This invite link doesn't work", app.js(APP_TEXT))
        self.assertIsNone(app.js("window.__fakeGet('events/ev1/members/' + AUTH.user.uid)"))

    def test_someone_without_the_link_cannot_open_the_event(self):
        app = self.open(NOONE, PHONE, NEW_GUEST + RULES_LITE, hash='#/e/ev1')
        text = app.js(APP_TEXT)
        self.assertIn("You're not in this event", text)
        self.assertNotIn('Brisket', text)

    def test_the_host_copies_the_invite_link(self):
        app = self.open(HOST, WEB)
        app.run("go('helpers');")
        app.page.click('.team-btns [data-act=openInvite]')
        app.page.wait_for_selector('#inv-link')
        self.assertTrue(app.js("document.getElementById('inv-link').value").endswith(f'#/join/ev1/{INVITE}'))
        buttons = app.js("[...document.querySelectorAll('.dialog .inv-sec:first-of-type button')].map(b => b.textContent.trim()).filter(Boolean)")
        self.assertEqual(buttons, ['Copy link'])
        dlg = app.js("document.querySelector('.dialog').innerText")
        self.assertIn('Send them this link and they can join ' + app.js("inviteEvent()") + ', no account needed.', dlg)   # this event's link
        self.assertNotIn('Owner', dlg)    # no read-only row for yourself
        self.assertEqual(app.js("document.querySelectorAll('.dialog .evlist').length"), 0)
        self.assertIn('Co-hosts', app.js("document.querySelector('.dialog').innerText"))   # co-hosts are in the same popup
        app.run("closeModal(); openInviteModal();")
        app.page.wait_for_selector('#inv-link')
        self.assertTrue(app.js("document.getElementById('inv-link').value").endswith(f'#/join/ev1/{INVITE}'))   # same link every time

    def test_the_menu_has_this_events_tools_then_all_events(self):
        app = self.open(HOST, WEB)
        app.run("openModal('menu');")
        items = app.js("[...document.querySelectorAll('.menu-item b')].map(b => b.textContent)")
        self.assertEqual(items, ['Recipes', 'Invite people', 'Schedule', 'Dinner time', 'Kitchen setup', 'Helpers', 'Clear all progress', 'All events'])
        self.assertEqual(app.js("document.querySelector('.menu-lbl').textContent"), 'Thanksgiving')
        self.assertEqual(app.js("document.querySelectorAll('.drawer-panel [data-act=switch], .drawer-panel [data-act=signOut]').length"), 2)
        self.assertEqual(app.js("document.querySelectorAll('.drawer-panel [data-act=privacy]').length"), 0)
        app.run("closeModal();")
        self.assertEqual(app.js("document.querySelector('.pagefoot [data-act=privacy]').textContent"), 'Privacy')   # small print on the page instead

    def test_the_top_bar_names_the_event_and_switches_to_another(self):
        app = self.open(HOST, PHONE, "localStorage.setItem('sc-events', JSON.stringify({ev1: {name: 'Thanksgiving', date: '2026-11-26', host: true, uid: 'local-fig'}, ev7: {name: 'Christmas dinner', date: '2026-12-25', host: true, uid: 'local-fig'}, evX: {name: 'Someone else', uid: 'other'}}));")
        self.assertEqual(app.js("document.querySelector('.evsw-name').textContent"), 'Thanksgiving')
        self.assertEqual(app.js("getComputedStyle(document.querySelector('.top-acts [data-act=switch]')).display"), 'none')   # in the menu on phones
        app.page.click('.evsw-btn')
        items = app.js("[...document.querySelectorAll('.evpop [role=menuitem]')].map(b => b.textContent.trim())")
        self.assertEqual(items, ['Manage events', 'Christmas dinner', 'Thanksgiving'])
        self.assertEqual(app.js("document.querySelector('.evpop .cur').textContent.trim()"), 'Thanksgiving')
        self.assertEqual(app.js("document.documentElement.scrollWidth - document.documentElement.clientWidth"), 0)

    def test_guests_dont_get_host_tools_in_the_menu(self):
        app = self.open(HELPER, PHONE)
        app.run("openModal('menu');")
        items = app.js("[...document.querySelectorAll('.menu-item b')].map(b => b.textContent)")
        self.assertNotIn('Invite people', items)
        self.assertNotIn('Co-hosts', items)
        self.assertNotIn('Sign out', items)
        self.assertIn('All events', items)

    # ---- co-hosts
    def test_the_owner_invites_a_co_host_by_email(self):
        app = self.open(HOST, WEB)
        app.run("openModal('menu');")
        app.page.click('[data-act=openInvite]')
        app.page.wait_for_selector('#inv-link')
        app.page.fill('#ch-email', 'Alex@Example.com ')
        app.page.click('[data-act=addCohost]')
        app.page.wait_for_function("window.__fakeGet('events/ev1').cohostEmails.length === 1")
        self.assertEqual(app.js("window.__fakeGet('events/ev1').cohostEmails"), ['alex@example.com'])
        dlg = app.js("document.querySelector('.dialog').innerText")
        self.assertIn('waiting for them to sign in', dlg)
        # adding an email doesn't send anything: the popup says so, and gives the link to send, ready to copy
        self.assertIn("It doesn't email them anything.", dlg)
        self.assertIn('Send them this link yourself', dlg)
        self.assertEqual(app.js("[document.getElementById('ch-link').value, document.querySelector('[data-act=addCohost]').textContent]"), [app.js("siteUrl()"), 'Add co-host'])
        self.assertTrue(app.js("!!document.querySelector('.ch-step [data-act=copyCohostLink]')"))
        app.page.fill('#ch-email', 'not an email')
        app.page.click('[data-act=addCohost]')
        self.assertIn('Enter the email', app.js("document.getElementById('ch-err').textContent"))

    def test_an_invited_co_host_accepts_and_becomes_a_host(self):
        invited = "(() => { const mk = window.__mkStore; window.__mkStore = () => { const s = mk(); s['events/ev1'].cohostEmails = ['alex@example.com']; return s; }; })();"
        app = self.open(NOONE, WEB, as_google('alex-g', 'Alex Kim', 'alex@example.com') + invited + RULES_LITE, hash='#/')
        self.assertIn('Co-host invitations', app.js(APP_TEXT))
        app.reloading(lambda: app.page.click('[data-act=acceptCohost]'))
        ev = app.js("window.__fakeGet('events/ev1')")
        self.assertEqual((ev['hostIds'], ev['cohostEmails'], ev['owner']), (['local-fig', 'alex-g'], [], 'local-fig'))
        self.assertEqual(app.js("[S.hostUser, S.me.role, S.view]"), [True, 'host', 'dashboard'])
        app.page.wait_for_timeout(200)
        self.assertEqual(app.stored('people/alex-g-alex')['role'], 'host')
        # a co-host can see who hosts but not change it
        app.run("openModal('menu');")
        app.page.click('[data-act=openInvite]')
        app.page.wait_for_selector('#inv-link')
        self.assertEqual(app.js("document.querySelectorAll('#ch-email, [data-act=removeCohost]').length"), 0)
        self.assertIn('Stop co-hosting', app.js("document.querySelector('.dialog').innerText"))

    def test_a_guest_cannot_pick_host_on_the_landing_page(self):
        app = self.open(NOONE, PHONE)
        self.assertEqual(app.js("document.querySelectorAll('input[name=role][value=host]').length"), 0)
        app.run("S.landingRole = 'host'; render();")
        self.assertEqual(app.js("document.querySelectorAll('input[name=role]:checked').length"), 0)

    # ---- the Assistant's daily cap
    def ask(self, app):
        return app.page.evaluate("""async () => { try { await geminiSample().json('hi'); return 'ok'; } catch (e) { return {code: e.code, text: aiErrText(e)}; } }""")

    def test_each_assistant_request_is_counted_for_the_person_asking(self):
        app = self.open(HELPER, PHONE)
        app.stub_ai({'ok': True})
        self.assertEqual(self.ask(app), 'ok')
        self.assertEqual(self.ask(app), 'ok')
        self.assertEqual(app.stored('ai/h1')['n'], 2)
        self.assertIsNone(app.stored('ai/local-fig'))

    def test_a_new_day_starts_the_count_again(self):
        yesterday = "(() => { const mk = window.__mkStore; window.__mkStore = () => { const s = mk(); s['events/ev1/ai/h1'] = {at: Date.now() - 864e5, n: 30}; return s; }; })();"
        app = self.open(HELPER, PHONE, yesterday)
        app.stub_ai({'ok': True})
        self.assertEqual(self.ask(app), 'ok')
        self.assertEqual(app.stored('ai/h1')['n'], 1)

    def test_when_the_days_requests_are_used_up_the_assistant_says_so(self):
        capped = "window.__fakeDeny = p => p.startsWith('events/ev1/ai/');"   # the rules refuse the count
        app = self.open(HOST, WEB, capped)
        app.stub_ai({'ok': True})
        r = self.ask(app)
        self.assertEqual(r['code'], 'daily_limit')
        self.assertTrue(r['text'].startswith("You've used today's 200 Assistant requests"), r['text'])
        self.assertIsNone(app.js("window.__lastPrompt || null"))    # nothing was sent

    # ---- your dishes, and making an event again
    SECOND_EVENT = """(() => { const mk = window.__mkStore; window.__mkStore = () => { const s = mk();
      s['events/ev3'] = {name:'Christmas dinner', owner:'local-fig', hostIds:['local-fig'], cohostEmails:[], date:'2026-12-25'};
      s['events/ev3/plan/current'] = {plan: blankPlan('2026-12-25', '17:30'), at: 1, by: 'local-fig'};
      return s; }; })();"""

    LIB = '[data-lp]'
    def lib_pick(self, app, n, query, key):
        """Search for a dish made before in dish n (from 1) and tap it"""
        box = f'.dq:nth-child({n}) [data-lp]'
        app.page.click(box)
        app.page.fill(box, query)
        app.page.click(f'.dq:nth-child({n}) .lp-o[data-v$=":{key}"]')

    def test_a_host_adds_dishes_from_another_event_as_a_batch_timed_for_this_dinner(self):
        app = self.open(HOST, WEB, self.SECOND_EVENT + "localStorage.setItem('sc-me:ev3', JSON.stringify({key:'local-fig-bethany', name:'Bethany', role:'host'}));", hash='#/e/ev3')
        app.run("ACTS.addDishes();")
        # a dish made before is one of the ways to add each dish: inside it, after "or"
        app.page.wait_for_selector(self.LIB)
        self.assertEqual(app.js("[...document.querySelector('.dq').children].map(c => c.className || c.tagName).filter(c => /seg|dq-or|field/.test(c))"), ['seg small', 'field', 'dq-or', 'field libpick'])
        # it's searchable: typing narrows the list, by dish or event
        app.page.click(self.LIB)
        total = app.js("[...document.querySelectorAll('.dq .lp-o')].filter(o => o.offsetParent).length")
        app.page.fill(self.LIB, 'MASH')
        self.assertEqual(app.js("[...document.querySelectorAll('.dq .lp-o')].filter(o => o.offsetParent).map(o => o.dataset.v.split(':')[1])"), ['mash'])
        self.assertGreater(total, 1)
        app.page.fill(self.LIB, 'zzz')
        self.assertEqual(app.js("[document.querySelector('.dq .lp-none').offsetParent !== null, [...document.querySelectorAll('.dq .lp-o, .dq .lp-g')].filter(o => o.offsetParent).length]"), [True, 0])
        # arrows and Enter pick one
        app.page.fill(self.LIB, 'mash')
        app.page.keyboard.press('ArrowDown')
        app.page.keyboard.press('Enter')
        # picking one doesn't open anything: more dishes can be added first
        self.assertEqual(app.js("[S.view, S.bulk.items[0].mode, document.querySelectorAll('.dq [data-bq=url]').length]"), ['addDish', 'lib', 0])
        self.assertEqual(app.js("document.querySelector('[data-act=bulkRead]').textContent"), 'Review 1 dish')
        app.page.click('[data-act=bulkAdd]')
        self.assertEqual(app.js("document.querySelectorAll('.dq')[1].querySelector('.lp-o[data-v$=\":mash\"]').getAttribute('aria-disabled')"), 'true')   # not twice
        self.lib_pick(app, 2, 'bean', 'beans')
        self.assertEqual(app.js("document.querySelectorAll('[data-lp]')[1].value"), app.js("DEFAULT_PLAN.recipes.beans.name"))
        app.page.click('[data-act=bulkAdd]')    # a third dish, left empty: skipped
        self.assertEqual(app.js("document.querySelector('[data-act=bulkRead]').textContent"), 'Review 2 dishes')
        app.page.click('[data-act=bulkRead]')
        self.assertEqual(app.js("[S.view, S.draft.recipeIds]"), ['bulkReview', ['mash', 'beans']])
        # their pots and pans aren't in this kitchen, and nothing says to add them
        self.assertNotIn('Kitchen setup', app.js("(document.getElementById('toast') || {}).textContent || ''"))
        app.page.click('[data-act=rvNext]')
        app.page.click('[data-act=rvAdd]')
        app.page.wait_for_timeout(200)
        plan = app.stored('plan/current')['plan']
        self.assertEqual(plan['recipeOrder'], ['mash', 'beans'])
        mine = [t for t in plan['tasks'] if t['r'] == 'mash']
        src = app.js("DEFAULT_PLAN.tasks.filter(t => t.r === 'mash')")
        self.assertEqual(len(mine), len(src))
        ids = {t['id'] for t in plan['tasks']}
        for t in mine:
            self.assertTrue(all(n in ids for n in t.get('needs', [])), t['id'])
            self.assertEqual(t.get('uses', {}).keys() - {'burner'}, set(), t['id'])   # no pots here, so none booked
        # dinner here is 5:30 PM: the dish is fitted to finish then
        ends = [h * 60 + m + t['dur'] for t in mine if t['day'] == 0 for h, m in [map(int, t['t'].split(':'))]]
        self.assertTrue(17 * 60 + 20 <= max(ends) <= 17 * 60 + 30, max(ends))
        self.assertEqual(app.js("planIssues(S.plan).filter(i => i.ids.some(id => findTask(S.plan, id) && findTask(S.plan, id).r === 'mash')).length"), 0)

    def test_add_a_dish_from_recipes_is_one_dish_with_the_same_choices(self):
        app = self.open(HOST, WEB, self.SECOND_EVENT + "localStorage.setItem('sc-me:ev3', JSON.stringify({key:'local-fig-bethany', name:'Bethany', role:'host'}));", hash='#/e/ev3')
        app.run("go('recipes');")
        app.page.click('.team-btns [data-act=go][data-v=addDish]')
        app.page.wait_for_selector(self.LIB)
        self.assertEqual(app.js("document.querySelector('.add-card h1').textContent"), 'Add a dish')
        self.assertEqual(app.js("document.querySelectorAll('[data-act=bulkAdd], .dq-h, .dishq').length"), 0)
        self.assertEqual(app.js("[...document.querySelector('.dq').children].map(c => c.className || c.tagName).filter(c => /seg|dq-or|field/.test(c))"), ['seg small', 'field', 'dq-or', 'field libpick'])
        self.assertEqual(app.js("document.querySelector('[data-act=bulkRead]').textContent"), 'Add dish')
        app.page.click(self.LIB)
        app.page.fill(self.LIB, 'mash')
        app.page.keyboard.press('ArrowDown')
        app.page.keyboard.press('Enter')
        self.assertEqual(app.js("document.querySelector('[data-act=bulkRead]').textContent"), 'Review dish')
        # with no dishes from other events yet, the choice still shows, and says where they'll come from
        app.run("go('addDish'); S.lib = {items: []}; render();")
        self.assertEqual(app.js("[!!document.querySelector('.dq-or'), document.querySelector('.libpick input').disabled]"), [True, True])
        self.assertIn('Dishes from your other events show up here', app.js(APP_TEXT))

    def test_dishes_made_before_ride_along_with_ones_being_read(self):
        from test_bulk import FAKE_READ, STUB
        app = self.open(HOST, WEB, self.SECOND_EVENT + FAKE_READ + "localStorage.setItem('sc-me:ev3', JSON.stringify({key:'local-fig-bethany', name:'Bethany', role:'host'}));", hash='#/e/ev3')
        app.run(STUB)
        app.run("ACTS.addDishes();")
        app.page.wait_for_selector(self.LIB)
        app.page.fill('.dq [data-bq=url]', 'https://cooking.test/garlic-green-beans')
        app.page.click('[data-act=bulkAdd]')
        self.lib_pick(app, 2, 'potato', 'mash')
        self.assertEqual(app.js("document.querySelector('[data-act=bulkRead]').textContent"), 'Add 2 dishes')
        app.page.click('[data-act=bulkRead]')
        app.page.wait_for_function("S.view === 'reading'")
        # the job reads one dish; the one made before rides along by name
        stored = app.js("window.__fakeGet('events/ev3/jobs/' + S.readingJob)")
        self.assertEqual((stored['n'], stored['lib']), (1, [{'e': 'ev1', 'k': 'mash', 'name': 'Garlic-buttermilk mashed potatoes'}]))
        app.page.wait_for_function("document.getElementById('app').innerText.includes('Made before, already has its steps')")
        app.page.wait_for_selector('[data-act=jobReview]', timeout=10000)
        self.assertIn('Review 2 dishes', app.js(APP_TEXT))
        app.page.click('[data-act=jobReview]')
        app.page.wait_for_function("S.view === 'bulkReview'")
        self.assertEqual(app.js("S.draft.recipeIds.map(k => S.draft.plan.recipes[k].short)"), ['Mashed potatoes', 'Beans'])
        app.page.click('[data-act=rvNext]')
        app.page.click('[data-act=rvAdd]')
        app.page.wait_for_timeout(200)
        self.assertEqual(len(app.stored('plan/current')['plan']['recipeOrder']), 2)

    def test_the_day_switch_shows_only_when_there_is_more_than_one_day(self):
        app = self.open(HOST, WEB)
        self.assertGreater(app.js("document.querySelectorAll('.daypick button').length"), 1)
        app.run("S.plan = blankPlan(S.plan.date, S.plan.dinner); S.view = 'dashboard'; render();")
        self.assertEqual(app.js("[document.querySelectorAll('.daypick').length, document.getElementById('pl-h').closest('.card').querySelector('.card-h .sub').textContent.length > 0]"), [0, True])

    def test_cloning_an_event_starts_a_new_one_with_the_same_dishes_and_no_progress(self):
        app = self.open(NOONE, WEB, as_google('local-fig', 'Bethany Thiele', 'bethany@example.com'), hash='#/')
        app.page.click('.evrow-wrap .kebab')
        app.page.click('.menu-pop:not([hidden]) [data-act=cloneEvent]')
        app.page.wait_for_selector('#ne-from', state='attached')
        self.assertIn('Clone Thanksgiving', app.js("document.querySelector('.dialog').innerText"))
        self.assertEqual(app.js("[document.getElementById('ne-name').value, document.getElementById('ne-from').value, document.getElementById('ne-time').value]"), ['Thanksgiving (again)', 'ev1', '17:00'])
        app.page.fill('#ne-date', '2027-11-25')
        app.reloading(lambda: app.page.click('[data-act=createEvent]'))
        self.assertNotEqual(app.js("S.eid"), 'ev1')
        plan = app.stored('plan/current')['plan']
        src = app.js("DEFAULT_PLAN")
        self.assertEqual((plan['recipeOrder'], plan['date'], plan['dinner']), (src['recipeOrder'], '2027-11-25', '17:00'))
        self.assertEqual(len(plan['tasks']), len(src['tasks']))
        self.assertEqual(app.js("Object.keys(S.tasks).length"), 0)          # nobody's progress came along
        self.assertEqual(app.js("Object.keys(S.people)"), ['local-fig-bethany'])
        self.assertEqual(app.js("[...document.querySelectorAll('.setup-list li')].map(li => li.classList.contains('done'))"), [True, False, False])
        self.assertEqual(app.js("window.__fakeGet('events/' + S.eid).copiedFrom"), 'ev1')

    def test_new_event_explains_the_date_and_has_no_start_from_choice(self):
        app = self.open(NOONE, PHONE, as_google('local-fig', 'Bethany Thiele', 'bethany@example.com'), hash='#/')
        app.page.click('[data-act=newEvent]')
        text = app.js("document.querySelector('.dialog').innerText")
        self.assertNotIn('Start from', text)
        self.assertEqual(app.js("document.querySelectorAll('#ne-from').length"), 0)
        self.assertIn('not the day you start cooking', text)
        self.assertIn('change the date and time any time', text)
        self.assertEqual(app.js("document.getElementById('ne-date').getAttribute('aria-describedby')"), 'ne-when')

    # ---- deleting and leaving
    def test_the_owner_deletes_an_event_for_everyone_from_the_events_page(self):
        app = self.open(NOONE, WEB, as_google('local-fig', 'Bethany Thiele', 'bethany@example.com'), hash='#/')
        app.page.click('.evrow-wrap .kebab')
        app.page.click('.menu-pop:not([hidden]) [data-act=askDeleteEvent]')
        self.assertIn("Delete Thanksgiving?", app.js("document.querySelector('.dialog').innerText"))
        self.assertIn("can't be undone", app.js("document.querySelector('.dialog').innerText"))
        app.page.click('[data-act=deleteEvent]')
        app.page.wait_for_function("!window.__fakeHas('events/ev1')")
        self.assertEqual(app.js("location.hash"), '#/')
        self.assertEqual(app.js("Object.keys(JSON.parse(sessionStorage.getItem('__fakeStore')).reduce((m, [k]) => (m[k] = 1, m), {})).filter(k => k.startsWith('events/ev1'))"), [])

    def test_a_guest_leaves_and_their_name_comes_off(self):
        app = self.open(HELPER, PHONE)
        app.run("openModal('menu');")
        items = app.js("[...document.querySelectorAll('.menu-item b')].map(b => b.textContent)")
        self.assertIn('Leave this event', items)
        self.assertNotIn('Delete this event', items)
        app.page.click('[data-act=askLeave]')
        app.reloading(lambda: app.page.click('[data-act=leaveEvent]'))
        has = lambda p: app.js(f"window.__fakeHas('{p}')")
        self.assertFalse(has('events/ev1/members/h1'))
        self.assertFalse(has('events/ev1/people/h1-alex'))
        self.assertTrue(has('events/ev1/people/h2-sam'))
        self.assertTrue(has('events/ev1/plan/current'))
        self.assertNotIn('Thanksgiving', app.js(APP_TEXT))

    def test_the_privacy_page_says_what_is_kept_and_who_sees_it(self):
        app = self.open(NOONE, PHONE, SIGNED_OUT, hash='#/')
        app.reloading(lambda: app.page.click('[data-act=privacy]'))
        text = app.js(APP_TEXT)
        for words in ['What Sous Crew keeps', 'Who can see it', 'The Assistant', 'Deleting it']:
            self.assertIn(words, text)
        self.assertNotIn('@', text)                 # no contact email on it
        self.assertNotIn('Delete account', app.js("document.body.innerText"))
        self.assertEqual(app.js("document.documentElement.scrollWidth - document.documentElement.clientWidth"), 0)
        app.reloading(lambda: app.page.click('[data-act=goHome]'))
        self.assertIn('Sign in with Google to host', app.js(APP_TEXT))

    # ---- moving Thanksgiving 2026 into an account
    def test_moving_the_old_thanksgiving_plan_into_an_event(self):
        legacy = "window.__extraStore = () => window.__mkSeed();"   # the seeded dinner, at the top level like before events
        app = self.open(NOONE, WEB, as_google('beth-g', 'Bethany Thiele', 'bethany@example.com') + legacy, hash='#/')
        self.assertIn('Your Thanksgiving plan', app.js(APP_TEXT))
        app.reloading(lambda: app.page.click('[data-act=migrateLegacy]'))
        ev = app.js("window.__fakeGet('events/' + S.eid)")
        self.assertEqual((ev['name'], ev['owner'], ev['from']), ('Thanksgiving 2026', 'beth-g', 'thanksgiving-2026'))
        self.assertEqual(app.js("[S.me.key, S.me.role, S.view]"), ['beth-g-bethany', 'host', 'dashboard'])
        self.assertEqual(app.stored('tasks/w-season')['doneBy'], 'beth-g-bethany')    # done by the host before the move
        self.assertEqual(app.stored('tasks/w-rub')['doneBy'], 'h1-alex')              # others keep their names
        self.assertIsNone(app.stored('people/local-fig-bethany'))
        self.assertEqual(app.stored('people/beth-g-bethany')['role'], 'host')
        self.assertEqual(len(app.stored('chats/host')['msgs']), 4)
        self.assertIn('Done by you', app.js(APP_TEXT))
        # home doesn't offer the move again
        app.reloading(lambda: app.run("goRoute('#/');"))
        text = app.js(APP_TEXT)
        self.assertNotIn('Your Thanksgiving plan', text)
        self.assertIn('Thanksgiving 2026', text)

    def test_signing_out_goes_back_to_the_welcome_page(self):
        app = self.open(HOST, WEB)
        app.run("openModal('menu');")
        app.reloading(lambda: app.page.click('[data-act=signOut]'))
        self.assertIn('Sign in with Google to host', app.js(APP_TEXT))


def tearDownModule():
    shutdown()


if __name__ == '__main__':
    unittest.main()
