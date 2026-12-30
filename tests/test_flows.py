"""The things people actually do, clicked through like a person would."""
import unittest

from harness import HOST, HELPER, OWNER, WEB, PHONE, AppTest, shutdown

# Rewrites the seeded plan into the format saved before Dec 10 (burners, pots and tools in one list).
OLD_FORMAT_PLAN = """(() => { const make = window.__mkSeed; window.__mkSeed = () => { const s = make(); const p = s['plan/current'].plan;
  p.kitchen = {ovenSpots: 4, tools: [{id: 'burnerGood', name: 'Big burner', count: 2}, {id: 'burnerTiny', name: 'Small burner', count: 2}, ...p.kitchen.pots, ...p.kitchen.tools]};
  p.tasks.forEach(t => { if (t.uses && t.uses.burner) { t.uses.burnerGood = t.uses.burner; delete t.uses.burner; } });
  return s; }; })();"""


class HelperFlows(AppTest):
    def test_helper_claims_a_job_then_marks_it_done(self):
        app = self.open(HELPER, PHONE)
        job = app.js("document.querySelector('[data-act=claim]').dataset.id")
        app.page.click(f'[data-act=claim][data-id="{job}"]')
        app.page.wait_for_timeout(150)
        self.assertEqual(app.js(f"prog('{job}').assignee"), 'h1-alex')
        app.page.click(f'[data-act=toggle][data-id="{job}"]')
        app.page.wait_for_timeout(150)
        self.assertTrue(app.js(f"prog('{job}').done"))
        self.assertIn('Nice work!', app.js("document.getElementById('toast').textContent"))
        self.assertTrue(app.stored(f'tasks/{job}')['done'])


    def test_a_helpers_job_card_reads_top_to_bottom_without_the_dish(self):
        app = self.open(HELPER, PHONE)
        card = "document.querySelector('.joblist .job')"
        order = lambda: app.js(f"[...{card}.children].map(c => c.classList.contains('needby') ? 'needed' : c.classList.contains('startbadge') ? 'start' : c.classList.contains('vi') ? 'toggle' : c.tagName === 'OL' ? 'steps' : c.classList.contains('btns') ? 'button' : null).filter(Boolean)")
        # a helper doesn't see which dish it's for, just how long it takes
        self.assertEqual(app.js(f"[...{card}.querySelectorAll('.tmeta .chip')].map(c => c.textContent)")[-1:], [app.js(f"'about ' + findTask(S.plan, {card}.querySelector('[data-act=claim]').dataset.id).dur + ' min'")])
        self.assertEqual(app.js(f"{card}.querySelectorAll('.tmeta .chip').length"), 1)
        # when to start, when it's needed, then the instructions; open, the steps sit right under the toggle
        self.assertEqual([x for x in order() if x != 'start'], ['needed', 'toggle', 'button'])
        app.page.click('.joblist .job .vi')
        self.assertEqual([x for x in order() if x != 'start'], ['needed', 'toggle', 'steps', 'button'])
        # late isn't the button's orange
        app.run("const t = findTask(S.plan, document.querySelector('.joblist [data-act=claim]').dataset.id); S.pretend = {at: dueOf(S.plan, t) + 3600000, setAt: Date.now()}; render();")
        self.assertEqual(app.js("getComputedStyle(document.querySelector('.needby.late')).backgroundColor"), 'rgb(253, 224, 216)')
        # someone making dishes still sees the dish
        owner = self.open(OWNER, PHONE)
        owner.run("go('help');")
        self.assertEqual(owner.js("document.querySelector('.joblist .job').querySelectorAll('.tmeta .chip').length"), 2)


class HostFlows(AppTest):
    def test_back_links_name_and_return_to_where_you_came_from(self):
        app = self.open(HOST, WEB)
        label = lambda: app.js("(() => { const b = document.querySelector('.backlink'); return b && b.textContent.trim(); })()")
        app.run("go('recipes')")
        app.page.click('.rrow [data-act=editRecipe]')
        self.assertEqual(label(), 'Back to Recipes')
        # a dish's page goes back to the list; its editor goes back to the dish
        app.run("go('recipes')")
        app.page.click('.r-open[data-v=mash]')
        self.assertEqual(label(), 'Back to Recipes')
        app.page.click('.rhead [data-act=editRecipe]')
        self.assertEqual(label(), 'Back to ' + app.js("S.plan.recipes.mash.short"))
        app.page.click('.backlink')
        self.assertEqual([app.js('S.view'), label()], ['recipe', 'Back to Recipes'])
        app.page.click('.backlink')
        self.assertEqual([app.js('S.view'), label()], ['recipes', None])

    def test_a_tab_is_lit_only_on_its_own_pages(self):
        app = self.open(HOST, WEB)
        lit = lambda: app.js("(() => { const b = document.querySelector('.tnav [aria-current=page]'); return b ? b.dataset.v : null; })()")
        for v in ['schedule', 'dinner', 'kitchen']:
            app.run(f"go('dashboard'); go('{v}');")
            self.assertIsNone(lit(), v)
        app.run("go('dashboard'); go('recipes');")
        app.page.click('.r-open[data-v=mash]')
        self.assertEqual(lit(), 'recipes')
        app.page.click('.rhead [data-act=editRecipe]')
        self.assertEqual(lit(), 'recipes')

    def test_claiming_a_helper_job_leaves_it_where_it_was(self):
        app = self.open(HOST, WEB)
        app.run("go('dashboard');")
        order = lambda: app.js("[...document.querySelectorAll('#nx-h ~ .tasks .task, [aria-labelledby=nx-h] .task')].map(r => (r.querySelector('[data-id]') || {}).dataset.id)")
        before = order()
        job = app.js("(() => { const b = document.querySelector('[aria-labelledby=nx-h] [data-act=claim]'); return b && b.dataset.id; })()")
        self.assertTrue(job, 'a helper job to claim in Up next')
        app.page.click(f'[aria-labelledby=nx-h] [data-act=claim][data-id="{job}"]')
        app.page.wait_for_timeout(150)
        self.assertEqual(app.js(f"prog('{job}').assignee"), 'local-fig-bethany')
        # yours reads all green, with no initial
        self.assertEqual(app.js("(() => { const b = document.querySelector('[aria-labelledby=nx-h] .claimbar.mine'); return [b.querySelectorAll('.avatar').length, getComputedStyle(b).backgroundColor, b.innerText.split('\\n')[0].trim()]; })()"), [0, 'rgb(225, 241, 230)', "You're doing this"])
        # still in Up next, in the same place, showing the same start (other open jobs can move up: one fewer is waiting)
        self.assertEqual(order().index(job), before.index(job))
        app.run(f"document.body.insertAdjacentHTML('beforeend', '<button id=rel data-act=release data-id={job}></button>');")   # Give it back
        app.page.click('#rel')
        app.page.wait_for_timeout(150)
        self.assertIsNone(app.js(f"prog('{job}').assignee"))
        self.assertIn(job, order())

    def test_recipes_is_one_page_from_the_nav_or_the_menu(self):
        app = self.open(HOST, WEB)
        app.page.click('.tnav [data-act=go][data-v=recipes]')
        nav = app.js("document.querySelector('.sheet-main').innerHTML")
        app.run("go('dashboard'); openModal('menu');")
        app.page.click('.menu-item[data-v=recipes]')
        self.assertEqual(app.js("S.view"), 'recipes')
        self.assertEqual(app.js("document.querySelector('.sheet-main').innerHTML"), nav)
        # a list: nothing opens by itself, waiting dishes first, Add a dish inside the list's card
        self.assertEqual(app.js("[document.querySelectorAll('.subtab, .rhead').length, document.querySelector('h1').textContent]"), [0, 'Recipes'])
        self.assertTrue(app.js("!!document.querySelector('.card .team-btns [data-v=addDish]') && document.querySelector('.team-btns').closest('.card').querySelector('.rlist') !== null"))
        rows = app.js("[...document.querySelectorAll('.r-open')].map(b => b.dataset.v)")
        self.assertEqual(rows, app.js("S.plan.recipeOrder") + ['general'])
        self.assertEqual(app.js("document.querySelectorAll('.rrow [data-act=askRemoveRecipe]').length"), len(rows) - 1)
        # tapping a dish opens its read-only page, with a strip to hop to the others
        app.page.click('.r-open[data-v=mash]')
        self.assertEqual(app.js("[S.view, document.querySelector('.rhead h1').textContent, document.querySelector('.subtab[aria-current]').dataset.v]"),
                         ['recipe', app.js("S.plan.recipes.mash.name"), 'mash'])
        self.assertIn('Ingredients', app.js("document.getElementById('app').innerText"))
        self.assertEqual(app.js("document.querySelector('[aria-current=page][data-v=recipes]') !== null"), True)   # still under Recipes
        app.page.click('.subtab[data-v=general]')
        self.assertEqual(app.js("document.querySelector('.rhead h1').textContent"), 'Kitchen jobs')

    def test_one_save_button_brings_in_the_assistant_only_for_ingredient_or_method_edits(self):
        app = self.open(HOST, WEB)
        # the Assistant, standing in: it makes the potatoes take 35 minutes
        app.run("""sampleFn = {json: async () => { window.__asked = (window.__asked || 0) + 1; return {summary: 'More potatoes, so they cook longer.', changes: [{op: 'update', id: 't-potatoes', why: 'More potatoes', set: {dur: 35}}]}; }};""")
        bar = lambda: app.js("[...document.querySelectorAll('.savebar .btn')].map(b => b.textContent.trim())")
        dur = lambda: app.js("findTask(S.plan, 't-potatoes').dur")
        saved_dur = dur()
        # a new name doesn't need new steps: plain save, no Assistant
        app.run("openRecipeEditor('mash');")
        app.page.fill('[data-b="r.name"]', 'Buttermilk mash')
        self.assertEqual(bar(), ['Discard', 'Save changes'])
        app.page.click('.savebar [data-act=saveDraft]')
        app.page.wait_for_timeout(150)
        self.assertEqual([app.js("S.view"), app.js("window.__asked || 0"), app.js("S.plan.recipes.mash.name")], ['editRecipe', 0, 'Buttermilk mash'])
        # an ingredient edit: still just two buttons, and Save opens the Assistant's review
        app.page.fill('[data-b="ing.0.items"]', '7 lb russet potatoes')
        self.assertEqual(bar(), ['Discard', 'Save changes'])
        self.assertIn("you'll check the step updates first", app.js("document.querySelector('.savebar').innerText"))
        app.page.click('.savebar [data-act=saveDraft]')
        app.page.wait_for_function("S.view === 'aiReview' && S.draft.ai && !S.draft.ai.busy")
        self.assertEqual(bar(), ['Save without the step updates', 'Approve and save'])
        # what that means, on hover and for screen readers
        tip = app.js("document.querySelector('[data-act=aiKeep]').dataset.tip")
        self.assertIn('including any steps you changed yourself', tip)
        self.assertEqual(app.js("document.getElementById(document.querySelector('[data-act=aiKeep]').getAttribute('aria-describedby')).textContent"), tip)
        self.assertIn('1 step change from the Assistant', app.js("document.querySelector('.savebar').innerText"))
        self.assertEqual(dur(), saved_dur)    # nothing saved yet
        # back to the editor: the Assistant's change is gone, the edit is still there
        app.page.click('[data-act=aiBack]')
        self.assertEqual([app.js("S.view"), app.js("findTask(S.draft.plan, 't-potatoes').dur"), app.js("S.draft.plan.recipes.mash.ingredients[0].items[0]")], ['editRecipe', saved_dur, '7 lb russet potatoes'])
        # keep my steps: the recipe saves, the steps don't change
        app.page.click('.savebar [data-act=saveDraft]')
        app.page.wait_for_function("S.view === 'aiReview' && S.draft.ai && !S.draft.ai.busy")
        app.page.click('[data-act=aiKeep]')
        app.page.wait_for_timeout(150)
        self.assertEqual([app.js("S.view"), dur(), app.js("S.plan.recipes.mash.ingredients[0].items[0]")], ['editRecipe', saved_dur, '7 lb russet potatoes'])
        self.assertIn('Saved without the step updates', app.js("document.getElementById('toast').textContent"))
        # approve: both save
        app.page.fill('[data-b="ing.0.items"]', '8 lb russet potatoes')
        app.page.click('.savebar [data-act=saveDraft]')
        app.page.wait_for_function("S.view === 'aiReview' && S.draft.ai && !S.draft.ai.busy")
        app.page.click('[data-act=aiApprove]')
        app.page.wait_for_timeout(150)
        self.assertEqual([app.js("S.view"), dur(), app.js("S.plan.recipes.mash.ingredients[0].items[0]")], ['editRecipe', 35, '8 lb russet potatoes'])
        self.assertEqual(next(t for t in app.stored('plan/current')['plan']['tasks'] if t['id'] == 't-potatoes')['dur'], 35)
        # leaving with an ingredient edit: Save and continue goes through the same review, then on
        app.page.fill('[data-b="ing.0.items"]', '9 lb russet potatoes')
        app.run("go('dashboard');")
        app.page.click('.dialog [data-act=saveAndGo]')
        app.page.wait_for_function("S.view === 'aiReview' && S.draft.ai && !S.draft.ai.busy")
        self.assertEqual(bar(), ['Save'])    # the steps already match: nothing to keep or approve
        self.assertIn('No step changes needed', app.js("document.querySelector('.savebar').innerText"))
        app.page.click('[data-act=aiApprove]')
        app.page.wait_for_timeout(150)
        self.assertEqual([app.js("S.view"), app.js("S.plan.recipes.mash.ingredients[0].items[0]")], ['dashboard', '9 lb russet potatoes'])

    def test_editing_a_step_and_saving_updates_the_shared_plan(self):
        app = self.open(HOST, WEB)
        app.run("openRecipeEditor('mash'); S.openTask = 't-potatoes'; render();")
        app.page.fill('[data-b="t.t-potatoes.dur"]', '45')
        app.page.click('.savebar [data-act=saveDraft]')
        app.page.wait_for_timeout(200)
        self.assertEqual(app.js("findTask(S.plan, 't-potatoes').dur"), 45)
        saved = app.stored('plan/current')['plan']
        self.assertEqual(next(t for t in saved['tasks'] if t['id'] == 't-potatoes')['dur'], 45)

    def test_dialogs_close_with_the_x_and_with_escape(self):
        app = self.open(HOST, WEB)
        app.run("openModal('task', 't-slice')")
        app.page.click('.dialog .x-close')
        self.assertFalse(app.js("!!document.querySelector('.dialog')"))
        app.run("openModal('task', 't-slice')")
        app.page.keyboard.press('Escape')
        app.page.wait_for_timeout(100)
        self.assertFalse(app.js("!!document.querySelector('.dialog')"))

    def test_rehearse_turns_off_from_the_menu(self):
        app = self.open(HOST, PHONE)
        self.assertTrue(app.js("!!document.querySelector('.rh-bar')"))
        app.run("openModal('menu')")
        app.page.click('.rh-row [data-act=realtime]')
        app.page.wait_for_timeout(300)
        self.assertIsNone(app.js('S.pretend'))
        self.assertFalse(app.js("!!document.querySelector('.rh-bar')"))

    def test_desktop_dropdown_opens_a_white_list_and_picks_a_value(self):
        app = self.open(HOST, WEB)
        app.run("openModal('taskTime', 't-potatoes')")
        app.page.click('.dialog select')
        style = app.js("(() => { const s = getComputedStyle(document.querySelector('.dd')); return [s.backgroundColor, s.borderTopWidth]; })()")
        self.assertEqual(style, ['rgb(255, 255, 255)', '1px'])
        app.page.click('.dd .dd-o >> nth=0')
        self.assertFalse(app.js("!!document.querySelector('.dd')"))

    def test_owner_sees_their_dish_and_can_edit_its_recipe(self):
        app = self.open(OWNER, PHONE)
        app.run("go('recipes'); S.recipeTab = 'cornbread'; render();")
        app.page.click('[data-act=editRecipe]')
        self.assertEqual(app.js('S.view'), 'editRecipe')
        self.assertEqual(app.js("document.querySelector('.backlink').textContent.trim()"), 'Back to Recipes')


class KitchenFlows(AppTest):
    def test_add_a_pot_and_save_checks_which_steps_use_it_first(self):
        app = self.open(HOST, WEB)
        app.run("go('kitchen')")
        app.page.click('[data-act=addEquip][data-v=pot]')
        self.assertEqual(app.js('document.activeElement.dataset.b'), 'pot.4.name')
        app.page.keyboard.type('Roasting pan')
        app.page.keyboard.press('Tab')
        bar = lambda: app.js("[...document.querySelectorAll('.savebar .btn')].map(b => b.textContent.trim())")
        # one Save, like the recipe editor, and the bar says what Save will do
        self.assertEqual(bar(), ['Discard', 'Save changes'])
        self.assertIn("you'll check which steps use it first", app.js("document.querySelector('.savebar').innerText"))
        pot = app.js('S.draft.plan.kitchen.pots.slice(-1)[0].id')
        app.stub_ai({'matches': [{'item': pot, 'steps': [{'id': 'w-braise', 'n': 1}, {'id': 't-reheat', 'n': 1}]}]})
        app.page.click('.savebar [data-act=saveDraft]')
        app.page.wait_for_function('!S.draft.matching && S.draft.matchReview')
        self.assertIn('Roasting pan', app.js('window.__lastPrompt'))
        # the steps it found show on the page; nothing is saved yet
        pills = app.js("[...document.querySelectorAll('.toolrow')].find(r => r.querySelector('input').value === 'Roasting pan').querySelector('.tr-steps').innerText")
        self.assertIn('Braise the brisket', pills)
        self.assertNotIn('Roasting pan', [p['name'] for p in app.stored('plan/current')['plan']['kitchen']['pots']])
        self.assertEqual(bar(), ['Save without the step updates', 'Approve and save'])
        self.assertIn('matched your new equipment to 2 steps', app.js("document.querySelector('.savebar').innerText"))
        self.assertIn("doesn't link the new equipment to any steps", app.js("document.querySelector('[data-act=kitSkip]').dataset.tip"))
        app.page.click('.savebar [data-act=kitApprove]')
        app.page.wait_for_timeout(200)
        saved = app.stored('plan/current')['plan']
        self.assertIn('Roasting pan', [p['name'] for p in saved['kitchen']['pots']])
        self.assertEqual(sorted(t['id'] for t in saved['tasks'] if (t.get('uses') or {}).get(pot)), ['t-reheat', 'w-braise'])
        self.assertEqual(bar(), ['Discard', 'Save changes'])    # saved, nothing left to save

    def test_kitchen_save_without_the_step_updates_keeps_the_pot_but_links_no_steps(self):
        app = self.open(HOST, WEB)
        app.run("go('kitchen')")
        app.page.click('[data-act=addEquip][data-v=tool]')
        app.page.keyboard.type('Air fryer')
        app.page.keyboard.press('Tab')
        tool = app.js('S.draft.plan.kitchen.tools.slice(-1)[0].id')
        app.stub_ai({'matches': [{'item': tool, 'steps': [{'id': 'w-braise', 'n': 1}]}]})
        app.page.click('.savebar [data-act=saveDraft]')
        app.page.wait_for_function('!S.draft.matching && S.draft.matchReview')
        app.page.click('.savebar [data-act=kitSkip]')
        app.page.wait_for_timeout(200)
        saved = app.stored('plan/current')['plan']
        self.assertIn('Air fryer', [p['name'] for p in saved['kitchen']['tools']])
        self.assertEqual([t['id'] for t in saved['tasks'] if (t.get('uses') or {}).get(tool)], [])
        self.assertIn('Saved without the step updates', app.js("document.getElementById('toast').textContent"))

    def test_removing_a_pot_removes_it_from_every_step(self):
        app = self.open(HOST, WEB)
        app.run("go('kitchen')")
        app.run("document.querySelectorAll('[data-act=delEquip][data-v=pot]')[0].click()")
        app.page.click('.savebar [data-act=saveDraft]')
        app.page.wait_for_timeout(200)
        saved = app.stored('plan/current')['plan']
        self.assertNotIn('bigPot', [p['id'] for p in saved['kitchen']['pots']])
        self.assertEqual([t['id'] for t in saved['tasks'] if 'bigPot' in (t.get('uses') or {})], [])

    def test_blank_new_rows_are_dropped_on_save(self):
        app = self.open(HOST, WEB)
        app.run("go('kitchen')")
        app.page.click('[data-act=addEquip][data-v=tool]')
        app.page.click('.savebar [data-act=saveDraft]')
        app.page.wait_for_timeout(200)
        self.assertEqual([t['name'] for t in app.stored('plan/current')['plan']['kitchen']['tools']], ['Instant Pot', 'Air fryer'])

    def test_a_plan_saved_in_the_old_format_is_converted_and_saved_once(self):
        app = self.open(HOST, WEB, extra_init=OLD_FORMAT_PLAN)
        app.page.wait_for_timeout(300)
        k = app.stored('plan/current')['plan']['kitchen']
        self.assertEqual((k['burners'], len(k['pots']), len(k['tools'])), (4, 4, 2))
        self.assertEqual(app.js('planIssues(S.plan).length'), 0)

class Hardening(AppTest):
    def test_saving_keeps_a_change_someone_else_made_meanwhile(self):
        app = self.open(HOST, WEB)
        app.run("openRecipeEditor('mash'); S.openTask = 't-potatoes'; render();")
        app.page.fill('[data-b="t.t-potatoes.dur"]', '44')
        # another device saves a different change while this editor is open
        app.run("const p = clone(S.plan); findTask(p, 't-blanch').dur = 9; S.plan = p;")
        app.page.click('.savebar [data-act=saveDraft]')
        app.page.wait_for_timeout(200)
        saved = {t['id']: t for t in app.stored('plan/current')['plan']['tasks']}
        self.assertEqual((saved['t-potatoes']['dur'], saved['t-blanch']['dur']), (44, 9))
        self.assertNotIn('also changed', app.js("document.getElementById('toast').textContent"))

    def test_a_screen_that_breaks_shows_a_way_out_instead_of_a_blank_page(self):
        app = self.open(HOST, PHONE)
        app.run("window.__realKitchen = renderKitchen; renderKitchen = () => { throw new Error('boom'); }; go('kitchen');")
        self.assertIn('This page hit a problem', app.js("document.getElementById('app').innerText"))
        app.run("renderKitchen = window.__realKitchen;")
        app.page.click('[data-act=crashHome]')
        self.assertEqual(app.js('S.view'), 'dashboard')
        self.assertIn('Render failed', ' '.join(app.errors))
        app.errors.clear()


# A plan saved before Dec 11: days named 'wed'/'thu' and no time zone
OLD_PLAN = """(() => { const make = window.__mkSeed; window.__mkSeed = () => { const s = make(), p = s['plan/current'].plan;
  delete p.tz; delete p.fmt; const back = d => d === 0 ? 'thu' : 'wed';
  for (const t of p.tasks) { t.day = back(t.day); if (t.from) t.from[0] = back(t.from[0]); if (t.due) t.due[0] = back(t.due[0]); }
  return s; }; })();"""


class Days(AppTest):
    def days_stored(self, app):
        plan = app.stored('plan/current')['plan']
        return sorted({t['day'] for t in plan['tasks']}), plan.get('tz')

    def test_the_host_opening_an_old_plan_upgrades_it_and_records_the_time_zone(self):
        app = self.open(HOST, WEB, OLD_PLAN, tz='America/Chicago')
        app.page.wait_for_timeout(300)
        self.assertEqual(self.days_stored(app), ([-1, 0], 'America/Chicago'))
        self.assertIn('Thursday', app.js("document.getElementById('app').innerText"))

    def test_a_helper_opening_an_old_plan_upgrades_it_but_leaves_the_time_zone_to_the_host(self):
        app = self.open(HELPER, PHONE, OLD_PLAN)
        app.page.wait_for_timeout(300)
        self.assertEqual(self.days_stored(app), ([-1, 0], None))

    def test_a_phone_in_another_time_zone_sees_the_meal_clock(self):
        far = "(() => { const make = window.__mkSeed; window.__mkSeed = () => { const s = make(); s['plan/current'].plan.tz = 'America/Los_Angeles'; return s; }; })();"
        app = self.open(HELPER, PHONE, far, tz='America/New_York')
        self.assertEqual(app.js("[fmtTime(dinnerAt(S.plan)), new Date(dinnerAt(S.plan)).toISOString()]"), ['5:00 PM', '2026-11-27T01:00:00.000Z'])

    def test_a_plan_saved_by_a_newer_version_asks_for_a_reload_and_is_not_overwritten(self):
        newer = "(() => { const make = window.__mkSeed; window.__mkSeed = () => { const s = make(); s['plan/current'].plan.fmt = 99; return s; }; })();"
        app = self.open(HOST, PHONE, newer)
        self.assertIn('Reload to see the latest plan', app.js("document.getElementById('app').innerText"))
        app.run("savePlan(Object.assign(clone(DEFAULT_PLAN), {dinner: '18:00'}));")
        app.page.wait_for_timeout(200)
        plan = app.stored('plan/current')['plan']
        self.assertEqual((plan['fmt'], plan['dinner']), (99, '17:00'))

    def test_a_three_day_plan_shows_each_day_and_carries_unfinished_steps_forward(self):
        app = self.open(HOST, WEB)
        app.run("const p = clone(S.plan); findTask(p, 't-potatoes').day = -2; savePlan(p); S.view = 'dashboard'; render();")
        names = app.js("[...document.querySelectorAll('.daypick button')].map(b => b.textContent)")
        self.assertEqual(names, ['Tuesday', 'Wednesday', 'Thursday'])
        self.assertIn('From Tuesday', app.js("document.getElementById('app').innerText"))
        app.run("go('schedule');")
        self.assertEqual(app.js("[...document.querySelectorAll('.daypick button')].map(b => b.textContent)"), names)
        app.run("const p = clone(S.plan); findTask(p, 'w-aromatics').day = -4; savePlan(p); S.view = 'dashboard'; render();")
        self.assertEqual(app.js("[...document.querySelectorAll('.daypick button')].map(b => b.textContent)"), ['Sun', 'Tue', 'Wed', 'Thu'])


def tearDownModule():
    shutdown()


if __name__ == '__main__':
    unittest.main()
