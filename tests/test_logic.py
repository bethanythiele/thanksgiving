"""Plan logic: conflict checks, equipment, upgrades of old saved plans, dates.

These call the app's own functions inside a loaded page, so they test exactly
what ships. One page is shared by the whole class to keep the run fast.
"""
import json
import unittest

from harness import HOST, AppPage, shutdown

# Two cook steps from the default plan, moved to the same slot so they overlap.
OVERLAP = """
const p = JSON.parse(JSON.stringify(DEFAULT_PLAN));
const cook = p.tasks.filter(t => t.who === 'mm' && !t.final && !t.oven);
const [a, b] = [cook[0], cook[1]];
for (const t of [a, b]) { t.day = 'thu'; t.t = '12:00'; t.dur = 30; t.uses = {}; t.after = []; }
"""


class PlanLogic(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.app = AppPage(HOST)

    @classmethod
    def tearDownClass(cls):
        errors = cls.app.errors
        cls.app.close()
        shutdown()
        assert not errors, errors

    def js(self, code):
        return self.app.js('() => {' + code + '}')

    def issues(self, setup):
        return self.js(setup + "; return planIssues(p).map(i => i.lv + ': ' + i.text);")

    # --- baseline
    def test_default_plan_has_no_conflicts(self):
        self.assertEqual(self.js("return planIssues(JSON.parse(JSON.stringify(DEFAULT_PLAN))).map(i => i.text);"), [])

    # --- equipment
    def test_burners_overlapping_beyond_the_stove_is_a_conflict(self):
        found = self.issues(OVERLAP + "a.uses = {burner: 3}; b.uses = {burner: 2}; p.kitchen.burners = 4;")
        self.assertTrue(any(i.startswith('crit: Not enough burners') for i in found), found)

    def test_burners_within_the_stove_is_fine(self):
        found = self.issues(OVERLAP + "a.uses = {burner: 2}; b.uses = {burner: 2}; p.kitchen.burners = 4;")
        self.assertFalse(any('burner' in i for i in found), found)

    def test_a_step_needing_more_burners_than_exist(self):
        found = self.issues(OVERLAP + "a.uses = {burner: 1}; p.kitchen.burners = 0;")
        self.assertTrue(any('needs a burner, but your stove has 0' in i for i in found), found)

    def test_listed_pot_used_twice_at_once_is_a_conflict(self):
        found = self.issues(OVERLAP + "a.uses = {bigPot: 1}; b.uses = {bigPot: 1};")
        self.assertTrue(any(i.startswith('crit: Large stock pot:') and 'overlap' in i for i in found), found)

    def test_unlisted_equipment_is_not_a_constraint(self):
        found = self.issues(OVERLAP + "a.uses = {ghostPan: 1}; b.uses = {ghostPan: 1}; p.kitchen.pots = []; a.uses.bigPot = 1; b.uses.bigPot = 1;")
        self.assertEqual([i for i in found if 'pot' in i.lower() or 'pan' in i.lower()], [])

    def test_oven_capacity_and_temperature(self):
        found = self.issues("""const p = JSON.parse(JSON.stringify(DEFAULT_PLAN));
            const ov = p.tasks.filter(t => t.who === 'mm' && t.oven).slice(0, 2);
            ov.forEach((t, i) => { t.day = 'thu'; t.t = '12:00'; t.oven = Object.assign({}, t.oven, {temp: i ? 425 : 350, slots: 3, min: 30, max: 40}); t.after = []; });""")
        self.assertTrue(any(i.startswith('crit: Oven over capacity') for i in found), found)
        self.assertTrue(any(i.startswith('crit: Oven temperature clash') for i in found), found)

    def test_norm_uses(self):
        out = self.js("""const p = JSON.parse(JSON.stringify(DEFAULT_PLAN));
            return normUses(p, {burnerGood: 1, burnerTiny: 2, bigPot: 1, ghost: 3, ip: 0, airfryer: 40});""")
        self.assertEqual(out, {'burner': 3, 'bigPot': 1, 'airfryer': 9})

    # --- plans saved in the old format still load
    OLD_KITCHEN = """const p = JSON.parse(JSON.stringify(DEFAULT_PLAN));
        const before = p.tasks.reduce((n, t) => n + ((t.uses || {}).burner || 0), 0);
        p.kitchen = {ovenSpots: 4, tools: [{id: 'burnerGood', name: 'Big burner', count: 2}, {id: 'burnerTiny', name: 'Small burner', count: 2},
          ...p.kitchen.pots, ...p.kitchen.tools, {id: 'dutch', name: 'Dutch oven', count: 1}, {id: 'mixer', name: 'Stand mixer', count: 1}]};
        p.tasks.forEach((t, i) => { if (t.uses && t.uses.burner) { t.uses[i % 2 ? 'burnerGood' : 'burnerTiny'] = t.uses.burner; delete t.uses.burner; } });
        const u = upgradeKitchen(p);"""

    def test_old_kitchen_is_split_into_burners_pots_and_tools(self):
        k = self.js(self.OLD_KITCHEN + "return {burners: u.kitchen.burners, ovenSpots: u.kitchen.ovenSpots, pots: u.kitchen.pots.map(x => x.name), tools: u.kitchen.tools.map(x => x.name)};")
        self.assertEqual(k['burners'], 4)
        self.assertEqual(k['ovenSpots'], 4)
        self.assertEqual(k['pots'], ['Large stock pot', 'Small stock pot', 'Large skillet', 'Small skillet', 'Dutch oven'])
        self.assertEqual(k['tools'], ['Instant Pot', 'Air fryer', 'Stand mixer'])

    def test_old_burner_uses_become_burner_counts(self):
        r = self.js(self.OLD_KITCHEN + """return {before, after: u.tasks.reduce((n, t) => n + ((t.uses || {}).burner || 0), 0),
            legacy: u.tasks.filter(t => Object.keys(t.uses || {}).some(k => /^burner./.test(k))).length, issues: planIssues(u).length};""")
        self.assertEqual(r['after'], r['before'])
        self.assertEqual(r['legacy'], 0)
        self.assertEqual(r['issues'], 0)

    def test_new_kitchen_is_left_alone(self):
        self.assertIsNone(self.js("return upgradeKitchen(JSON.parse(JSON.stringify(DEFAULT_PLAN)));"))

    # --- AI output is checked before it touches the plan
    def test_equipment_matches_ignore_bad_ids_and_clamp(self):
        r = self.js("""const p = JSON.parse(JSON.stringify(DEFAULT_PLAN));
            const fin = p.tasks.find(t => t.final), helper = p.tasks.find(t => t.who !== 'mm');
            const n = applyEquipMatches(p, [{id: 'pan1', name: 'Roasting pan', count: 1}], {matches: [
              {item: 'pan1', steps: [{id: 'w-braise', n: 50}, {id: 'nope'}, {id: fin.id}, {id: helper.id}, 't-reheat']},
              {item: 'notListed', steps: [{id: 't-potatoes'}]}]});
            return {n, braise: p.tasks.find(t => t.id === 'w-braise').uses.pan1, reheat: p.tasks.find(t => t.id === 't-reheat').uses.pan1,
              stray: p.tasks.filter(t => (t.uses || {}).notListed).length};""")
        self.assertEqual(r, {'n': 2, 'braise': 9, 'reheat': 1, 'stray': 0})

    # --- dates follow the plan's dinner date
    def test_day_labels_follow_the_dinner_date(self):
        r = self.js("""const keep = S.plan.date; S.plan.date = '2026-12-25';
            const out = [DAY_LABEL[-1], DAY_LABEL[0], DAY_NAME[-2], DAY_LABEL.wed, dayOf(at(-1, '09:00')), dayOf(at(-3, '23:59')), dayOf(at(0, '23:59'))];
            S.plan.date = keep; return out;""")
        self.assertEqual(r, ['Thursday, Dec 24', 'Friday, Dec 25', 'Wednesday', 'Thursday, Dec 24', -1, -3, 0])

    # --- text from people and the AI is escaped before it reaches the page
    def test_old_day_names_become_day_numbers(self):
        r = self.js("""
            const old = JSON.parse(JSON.stringify(DEFAULT_PLAN)), back = d => d === 0 ? 'thu' : 'wed';
            for (const t of old.tasks) { t.day = back(t.day); if (t.from) t.from[0] = back(t.from[0]); if (t.due) t.due[0] = back(t.due[0]); }
            const up = upgradeFormat(old);
            return [JSON.stringify(up.tasks) === JSON.stringify(DEFAULT_PLAN.tasks), upgradeDays(DEFAULT_PLAN), old.tasks[0].day];""")
        self.assertEqual(r, [True, None, 'wed'])

    def test_a_meal_can_have_any_number_of_prep_days(self):
        r = self.js("""
            const p = JSON.parse(JSON.stringify(DEFAULT_PLAN)); p.tasks[0].day = -3;
            const opts = [...new DOMParser().parseFromString(daySelect('id="x"', -1, p), 'text/html').querySelectorAll('option')].map(o => o.textContent);
            return [planDays(p), opts, dayNum(-9), dayNum('x'), dayNum('-2'), dayNum(3)];""")
        self.assertEqual(r, [[-3, -1, 0], ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'], -6, 0, -2, 0])

    def test_times_are_the_clock_where_the_meal_is_not_the_phone(self):
        r = self.js("""
            const keep = S.plan, out = [];
            S.plan = Object.assign(clone(keep), {tz: 'America/New_York'});
            out.push(new Date(at(0, '17:00')).toISOString(), fmtTime(at(0, '17:00')), dayOf(at(-1, '23:30')), hm(at(-2, '06:15')));
            // the day clocks change: each side of it still reads 9:00 AM
            S.plan = Object.assign(clone(keep), {tz: 'America/Los_Angeles', date: '2026-03-08'});
            out.push(new Date(at(-1, '09:00')).toISOString(), new Date(at(0, '09:00')).toISOString(), hm(at(0, '09:00')));
            S.plan = Object.assign(clone(keep), {tz: 'Not/AZone'});
            out.push(planTZ() === DEVICE_TZ);
            S.plan = keep; return out;""")
        self.assertEqual(r, ['2026-11-26T22:00:00.000Z', '5:00 PM', -1, '06:15',
                             '2026-03-07T17:00:00.000Z', '2026-03-08T16:00:00.000Z', '09:00', True])

    def test_steps_the_assistant_timed_side_by_side_dont_wait_for_each_other(self):
        r = self.js("""
            const steps = [
              {title: 'Cook jasmine rice', who: 'mm', day: 0, t: '17:00', dur: 45},
              {title: 'Saute aromatics and simmer broth', who: 'mm', day: 0, t: '17:20', dur: 20},
              {title: 'Poach cod', who: 'mm', day: 0, t: '17:40', dur: 10},
              {title: 'Plate and serve', who: 'mm', day: 0, t: '17:50', dur: 5},
              {title: 'Make the chili oil', who: 'mm', day: -1, t: '15:00', dur: 20}];
            const ts = aiTasks(steps, 'r-cod', S.plan), by = {}; ts.forEach(t => by[t.id] = t.title);
            return ts.map(t => [t.title, t.needs.map(id => by[id]).sort()]);""")
        self.assertEqual(r, [['Cook jasmine rice', []],
                             ['Saute aromatics and simmer broth', []],
                             ['Poach cod', ['Saute aromatics and simmer broth']],
                             ['Plate and serve', ['Cook jasmine rice', 'Poach cod']],
                             ['Make the chili oil', []]])

    # ---- the Assistant's dish, fitted into the plan by the app (fitDish)
    FIT = """
        window.__dish = (tasks) => {
          const d = draftFromAI({name: 'Test dish', short: 'Test', tasks});
          const mine = d.plan.tasks.filter(t => t.r === d.recipeId), by = {};
          mine.forEach(t => by[t.id] = t.title);
          const issues = planIssues(d.plan).filter(i => i.ids.some(id => mine.some(t => t.id === id))).map(i => i.text);
          return {steps: mine.map(t => [t.title, t.day, t.t, (t.needs || []).map(id => by[id]).sort()]), issues};
        };"""

    def dish(self, tasks):
        return self.js(self.FIT + "return __dish(%s);" % json.dumps(tasks))

    def test_a_dish_timed_right_keeps_the_assistants_times_and_waits(self):
        r = self.dish([
            {'title': 'Cook rice', 'who': 'mm', 'day': 0, 't': '16:00', 'dur': 45, 'after': []},
            {'title': 'Simmer broth', 'who': 'mm', 'day': 0, 't': '16:15', 'dur': 20, 'after': []},
            {'title': 'Poach cod', 'who': 'mm', 'day': 0, 't': '16:35', 'dur': 10, 'after': ['Simmer broth']},
            {'title': 'Plate', 'who': 'mm', 'day': 0, 't': '16:45', 'dur': 5, 'after': ['Poach cod', 'Cook rice']}])
        self.assertEqual(r['steps'], [['Cook rice', 0, '16:00', []], ['Simmer broth', 0, '16:15', []],
                                      ['Poach cod', 0, '16:35', ['Simmer broth']], ['Plate', 0, '16:45', ['Cook rice', 'Poach cod']]])
        self.assertEqual(r['issues'], [])

    def test_steps_timed_before_what_they_wait_for_are_fixed_by_the_app(self):
        r = self.dish([
            {'title': 'Simmer broth', 'who': 'mm', 'day': 0, 't': '16:20', 'dur': 20, 'after': []},
            {'title': 'Poach cod', 'who': 'mm', 'day': 0, 't': '16:30', 'dur': 10, 'after': ['Simmer broth']},
            {'title': 'Plate', 'who': 'mm', 'day': 0, 't': '16:45', 'dur': 5, 'after': ['Poach cod']}])
        self.assertEqual(r['steps'], [['Simmer broth', 0, '16:10', []], ['Poach cod', 0, '16:30', ['Simmer broth']], ['Plate', 0, '16:45', ['Poach cod']]])
        self.assertEqual(r['issues'], [])

    def test_a_dish_that_would_finish_after_dinner_is_moved_earlier(self):
        dinner = self.js("return S.plan.dinner;")
        r = self.dish([{'title': 'Sear scallops', 'who': 'mm', 'day': 0, 't': dinner, 'dur': 15, 'after': []}])
        h, m = map(int, dinner.split(':')); m = h * 60 + m - 15
        self.assertEqual(r['steps'][0][2], f'{m // 60:02d}:{m % 60:02d}')
        self.assertEqual(r['issues'], [])

    def test_an_oven_step_at_another_temperature_moves_to_when_the_oven_is_free(self):
        x = self.js("const o = S.plan.tasks.filter(t => t.oven && t.day === 0 && !t.optional).sort((a, b) => sched(S.plan, b) - sched(S.plan, a))[0]; return [o.t, o.oven.temp];")
        r = self.dish([{'title': 'Bake rolls', 'who': 'mm', 'day': 0, 't': x[0], 'dur': 20, 'after': [],
                        'oven': {'temp': x[1] + 25, 'min': 20, 'max': 25, 'slots': 1, 'check': 'golden'}}])
        self.assertEqual(r['issues'], [])
        self.assertLess(r['steps'][0][2], x[0])

    def test_burners_already_in_use_push_a_stovetop_step_to_a_free_time(self):
        n = self.js("return S.plan.kitchen.burners;")
        busy = self.js("const b = S.plan.tasks.filter(t => t.day === 0 && (t.uses || {}).burner && !t.final).sort((a, b) => sched(S.plan, a) - sched(S.plan, b)).pop(); return [b.t, b.dur];")
        r = self.dish([{'title': 'Big boil', 'who': 'mm', 'day': 0, 't': busy[0], 'dur': 20, 'after': [], 'uses': {'burner': n}}])
        self.assertEqual(r['issues'], [])
        self.assertNotEqual(r['steps'][0][2], busy[0])

    def test_waits_that_loop_are_broken_instead_of_hanging(self):
        r = self.dish([
            {'title': 'A', 'who': 'mm', 'day': 0, 't': '15:00', 'dur': 10, 'after': ['B']},
            {'title': 'B', 'who': 'mm', 'day': 0, 't': '15:10', 'dur': 10, 'after': ['A']}])
        self.assertEqual(sorted(len(s[3]) for s in r['steps']), [0, 1])
        self.assertEqual(r['issues'], [])

    def test_a_step_that_needs_more_burners_than_the_stove_has_stays_put_and_is_flagged(self):
        n = self.js("return S.plan.kitchen.burners;")
        r = self.dish([{'title': 'Huge boil', 'who': 'mm', 'day': 0, 't': '10:00', 'dur': 20, 'after': [], 'uses': {'burner': n + 1}}])
        self.assertEqual(r['steps'][0][2], '10:00')
        self.assertEqual(len(r['issues']), 1)

    def test_esc(self):
        self.assertEqual(self.js("return esc(`<img src=x onerror=\"alert(1)\">&'`);"), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&amp;&#39;')

    # --- saving a draft never wipes out changes someone else saved meanwhile
    REBASE = """const base = JSON.parse(JSON.stringify(DEFAULT_PLAN));
        const mine = JSON.parse(JSON.stringify(base)), theirs = JSON.parse(JSON.stringify(base));
        const T = (p, id) => p.tasks.find(t => t.id === id);"""

    def test_rebase_returns_the_draft_when_nobody_else_changed_anything(self):
        r = self.js(self.REBASE + "T(mine, 't-potatoes').dur = 41; const x = rebaseDraft(base, mine, theirs); return [x.plan === mine, x.clashes];")
        self.assertEqual(r, [True, []])

    def test_rebase_keeps_both_sides_when_they_touched_different_things(self):
        r = self.js(self.REBASE + """T(mine, 't-potatoes').dur = 41; T(theirs, 't-blanch').dur = 7; theirs.kitchen.burners = 6;
            theirs.recipes.extra = {name: 'Extra dish', short: 'Extra'}; mine.tasks = mine.tasks.filter(t => t.id !== 't-slice');
            const x = rebaseDraft(base, mine, theirs);
            return [T(x.plan, 't-potatoes').dur, T(x.plan, 't-blanch').dur, x.plan.kitchen.burners, !!x.plan.recipes.extra, !!T(x.plan, 't-slice'), x.clashes];""")
        self.assertEqual(r, [41, 7, 6, True, False, []])

    def test_rebase_lets_the_draft_win_a_real_clash_and_reports_it(self):
        r = self.js(self.REBASE + """T(mine, 't-potatoes').dur = 41; T(theirs, 't-potatoes').dur = 50; mine.kitchen.burners = 5; theirs.kitchen.burners = 6;
            const x = rebaseDraft(base, mine, theirs); return [T(x.plan, 't-potatoes').dur, x.plan.kitchen.burners, x.clashes];""")
        self.assertEqual(r, [41, 5, ['Kitchen setup', 'Boil the potatoes']])

    def test_rebase_keeps_new_steps_from_both_sides(self):
        r = self.js(self.REBASE + """const a = Object.assign({}, T(base, 't-potatoes'), {id: 't-new-mine'}), b = Object.assign({}, T(base, 't-potatoes'), {id: 't-new-theirs'});
            mine.tasks.push(a); theirs.tasks.push(b); theirs.tasks = theirs.tasks.filter(t => t.id !== 't-blanch');
            const x = rebaseDraft(base, mine, theirs); return [!!T(x.plan, 't-new-mine'), !!T(x.plan, 't-new-theirs'), !!T(x.plan, 't-blanch'), x.clashes];""")
        self.assertEqual(r, [True, True, False, []])

    # --- when the AI budget runs out, people get a plain message, not an error dump
    def test_ai_budget_used_up_reads_as_paused(self):
        r = self.app.page.evaluate("""async () => {
            const keep = gemini.M.getGenerativeModel; let tries = 0;
            gemini.M.getGenerativeModel = () => ({generateContent: async () => { tries++; throw new Error('[402 Payment Required] Your prepayment credits are depleted.'); }});
            try { await geminiSample().json('hi'); return 'no error'; }
            catch (e) { return {code: e.code, tries, text: aiErrText(e)}; }
            finally { gemini.M.getGenerativeModel = keep; }
        }""")
        self.assertEqual(r['code'], 'paused')
        self.assertEqual(r['tries'], 1)
        self.assertTrue(r['text'].startswith('The Assistant is paused'), r['text'])
        self.assertNotIn('Details', r['text'])

    def test_ai_rate_limit_still_reads_as_busy(self):
        r = self.app.page.evaluate("""async () => {
            const keep = gemini.M.getGenerativeModel;
            gemini.M.getGenerativeModel = () => ({generateContent: async () => { throw new Error('[429 Too Many Requests] RESOURCE_EXHAUSTED'); }});
            try { await geminiSample().json('hi'); return 'no error'; }
            catch (e) { return e.code; }
            finally { gemini.M.getGenerativeModel = keep; }
        }""")
        self.assertEqual(r, 'rate_limited')


if __name__ == '__main__':
    unittest.main()
