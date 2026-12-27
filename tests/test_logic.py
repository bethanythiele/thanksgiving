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
        window.__dish = (tasks, serve) => {
          // steps say whether they're hands-on; these tests leave that out unless they're about it
          tasks = tasks.map(t => Object.assign({active: false}, t));
          const d = draftFromAI(Object.assign({name: 'Test dish', short: 'Test', tasks}, serve ? {serve} : {}));
          window.__last = d;
          const mine = d.plan.tasks.filter(t => t.r === d.recipeId), by = {};
          mine.forEach(t => by[t.id] = t.title);
          const issues = planIssues(d.plan).filter(i => i.ids.some(id => mine.some(t => t.id === id))).map(i => i.text);
          return {steps: mine.map(t => [t.title, t.day, t.t, (t.needs || []).map(id => by[id]).sort()]), issues};
        };"""

    def dish(self, tasks, serve=None):
        return self.js(self.FIT + "return __dish(%s, %s);" % (json.dumps(tasks), json.dumps(serve)))

    def ends(self):
        # when each of the last test dish's steps ends, in minutes from midnight on its own day, with its day
        return self.js("const p = __last.plan; return p.tasks.filter(t => t.r === __last.recipeId).map(t => [t.title, dayOf(endOf(p, t)), hm(endOf(p, t))]);")

    def test_a_hot_dish_is_timed_to_finish_at_dinner_keeping_its_waits(self):
        r = self.dish([
            {'title': 'Cook rice', 'who': 'mm', 'day': 0, 't': '16:00', 'dur': 45, 'after': []},
            {'title': 'Simmer broth', 'who': 'mm', 'day': 0, 't': '16:15', 'dur': 20, 'after': []},
            {'title': 'Poach cod', 'who': 'mm', 'day': 0, 't': '16:35', 'dur': 10, 'after': ['Simmer broth']},
            {'title': 'Plate', 'who': 'mm', 'day': 0, 't': '16:45', 'dur': 5, 'after': ['Poach cod', 'Cook rice']}])
        # dinner is 17:00: plating ends then, and everything before it ends as each next step starts
        self.assertEqual(r['steps'], [['Cook rice', 0, '16:10', []], ['Simmer broth', 0, '16:25', []],
                                      ['Poach cod', 0, '16:45', ['Simmer broth']], ['Plate', 0, '16:55', ['Cook rice', 'Poach cod']]])
        self.assertEqual(r['issues'], [])

    def test_steps_timed_before_what_they_wait_for_are_fixed_by_the_app(self):
        r = self.dish([
            {'title': 'Simmer broth', 'who': 'mm', 'day': 0, 't': '16:20', 'dur': 20, 'after': []},
            {'title': 'Poach cod', 'who': 'mm', 'day': 0, 't': '16:30', 'dur': 10, 'after': ['Simmer broth']},
            {'title': 'Plate', 'who': 'mm', 'day': 0, 't': '16:45', 'dur': 5, 'after': ['Poach cod']}])
        self.assertEqual(r['steps'], [['Simmer broth', 0, '16:25', []], ['Poach cod', 0, '16:45', ['Simmer broth']], ['Plate', 0, '16:55', ['Poach cod']]])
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

    def test_a_step_that_needs_more_burners_than_the_stove_has_is_flagged(self):
        n = self.js("return S.plan.kitchen.burners;")
        r = self.dish([{'title': 'Huge boil', 'who': 'mm', 'day': 0, 't': '10:00', 'dur': 20, 'after': [], 'uses': {'burner': n + 1}}])
        self.assertEqual(len(r['issues']), 1)
        self.assertIn('burner', r['issues'][0].lower())

    def test_a_dessert_served_after_dinner_is_ready_then_and_isnt_late(self):
        r = self.dish([{'title': 'Bake cobbler', 'who': 'mm', 'day': 0, 't': '15:00', 'dur': 15, 'after': []}],
                      {'when': 'after', 'why': 'Best warm'})
        dz = self.js("const p = __last.plan; return [hm(dinnerAt(p) + serveTimes(p).after * 60000), plannedFinish(p) === dinnerAt(p)];")
        self.assertEqual(self.ends()[0][2], dz[0])
        self.assertTrue(dz[1])
        self.assertEqual(r['issues'], [])

    def test_drinks_served_before_dinner_are_ready_when_people_arrive(self):
        self.dish([{'title': 'Mix punch', 'who': 'mm', 'day': 0, 't': '12:00', 'dur': 10, 'after': []}], {'when': 'before'})
        want = self.js("const p = __last.plan; return hm(dinnerAt(p) - serveTimes(p).before * 60000);")
        self.assertEqual(self.ends()[0][2], want)

    def test_a_dish_made_the_day_before_is_done_that_evening(self):
        self.dish([{'title': 'Make pie', 'who': 'mm', 'day': 0, 't': '12:00', 'dur': 30, 'after': []}], {'when': 'ahead', 'ahead': 'day'})
        self.assertEqual(self.ends()[0][1:], [-1, '20:00'])

    def test_a_dish_made_that_morning_is_done_by_noon(self):
        self.dish([{'title': 'Make slaw', 'who': 'mm', 'day': 0, 't': '15:00', 'dur': 20, 'after': []}], {'when': 'ahead', 'ahead': 'morning'})
        self.assertEqual(self.ends()[0][1:], [0, '12:00'])

    def test_a_step_that_has_to_chill_leaves_that_time_before_the_next(self):
        self.dish([
            {'title': 'Make dough', 'who': 'mm', 'day': 0, 't': '12:00', 'dur': 15, 'after': [], 'rest': 60, 'wait': True},
            {'title': 'Roll and bake', 'who': 'mm', 'day': 0, 't': '13:00', 'dur': 20, 'after': ['Make dough']}])
        gap = self.js("const p = __last.plan, [a, b] = p.tasks.filter(t => t.r === __last.recipeId); return (sched(p, b) - endOf(p, a)) / 60000;")
        self.assertEqual(gap, 60)

    def test_make_ahead_prep_stays_on_the_day_the_assistant_chose(self):
        r = self.dish([
            {'title': 'Make stock', 'who': 'mm', 'day': -1, 't': '14:00', 'dur': 60, 'after': []},
            {'title': 'Make gravy', 'who': 'mm', 'day': 0, 't': '16:00', 'dur': 15, 'after': ['Make stock']}])
        self.assertEqual(r['steps'][0][1:3], [-1, '14:00'])
        self.assertEqual(r['steps'][1][1], 0)

    def test_nothing_is_timed_for_the_middle_of_the_night(self):
        # a long chain that would start before 7 AM carries on from the evening before
        r = self.dish([
            {'title': 'Brine', 'who': 'mm', 'day': 0, 't': '06:00', 'dur': 20, 'after': [], 'rest': 600},
            {'title': 'Roast', 'who': 'mm', 'day': 0, 't': '16:00', 'dur': 30, 'after': ['Brine']}])
        brine = self.js("const p = __last.plan, t = p.tasks.find(t => t.r === __last.recipeId && t.title === 'Brine'); return [dayNum(t.day), t.t];")
        self.assertTrue(brine[0] == -1 and '07:00' <= brine[1] <= '21:40', brine)

    def test_one_cook_doesnt_get_two_hands_on_steps_at_once(self):
        busy = self.js("""const t = {id: 'zz-hands', r: S.plan.recipeOrder[0], who: 'mm', day: 0, t: hm(dinnerAt(S.plan) - 20 * 60000), dur: 20, active: true, title: 'Carve'};
            S.plan.tasks.push(t); return t.t;""")
        r = self.dish([{'title': 'Fry shallots', 'who': 'mm', 'day': 0, 't': busy, 'dur': 10, 'after': [], 'active': True}])
        self.assertLess(r['steps'][0][2], busy)
        r = self.dish([{'title': 'Simmer sauce', 'who': 'mm', 'day': 0, 't': busy, 'dur': 10, 'after': [], 'active': False}])
        self.assertGreaterEqual(r['steps'][0][2], busy)

    def test_changing_when_a_dish_is_served_moves_its_steps(self):
        self.dish([
            {'title': 'Make filling', 'who': 'mm', 'day': 0, 't': '13:00', 'dur': 20, 'after': []},
            {'title': 'Bake pie', 'who': 'mm', 'day': 0, 't': '14:00', 'dur': 30, 'after': ['Make filling']}])
        r = self.js("""const p = __last.plan, k = __last.recipeId; setServe(p, k, {when: 'ahead', ahead: 'day'});
            return [p.recipes[k].serve, p.tasks.filter(t => t.r === k).map(t => [dayNum(t.day), hm(endOf(p, t))])];""")
        self.assertEqual(r[0], {'when': 'ahead', 'ahead': 'day'})
        self.assertEqual(r[1][1], [-1, '20:00'])
        self.assertEqual(r[1][0][0], -1)

    def test_what_the_assistant_says_about_serving_is_kept(self):
        self.dish([{'title': 'Whisk', 'who': 'mm', 'day': 0, 't': '12:00', 'dur': 5, 'after': []}], {'when': 'ahead', 'ahead': 'days2', 'why': 'Flavors deepen'})
        # the Assistant's pick is also kept on its own, so it can be offered again after the host picks something else
        self.assertEqual(self.js("return __last.plan.recipes[__last.recipeId].serve;"), {'when': 'ahead', 'ahead': 'days2', 'why': 'Flavors deepen',
                                                                                     'ai': {'when': 'ahead', 'ahead': 'days2', 'why': 'Flavors deepen'}})
        self.dish([{'title': 'Whisk', 'who': 'mm', 'day': 0, 't': '12:00', 'dur': 5, 'after': []}], {'when': 'whenever'})
        self.assertIsNone(self.js("return __last.plan.recipes[__last.recipeId].serve || null;"))

    def test_a_dish_can_be_ready_at_a_time_the_cook_picks(self):
        self.dish([
            {'title': 'Make filling', 'who': 'mm', 'day': 0, 't': '13:00', 'dur': 20, 'after': []},
            {'title': 'Bake pie', 'who': 'mm', 'day': 0, 't': '14:00', 'dur': 30, 'after': ['Make filling']}], {'when': 'after', 'why': 'Dessert'})
        r = self.js("""const p = __last.plan, k = __last.recipeId; setServe(p, k, {when: 'at', at: [-1, '15:30']});
            return [p.recipes[k].serve, serveTarget(p, k) === at(-1, '15:30'), Math.max(...p.tasks.filter(t => t.r === k).map(t => endOf(p, t))) <= at(-1, '15:30'),
              serveOf(p, k).ai];""")
        # the picked time replaces the Assistant's reason, but its pick stays on file
        self.assertEqual(r[0], {'when': 'at', 'at': [-1, '15:30'], 'ai': {'when': 'after', 'why': 'Dessert'}})
        self.assertEqual(r[1:3], [True, True])
        self.assertEqual(r[3], {'when': 'after', 'ahead': 'morning', 'why': 'Dessert'})
        # a time that isn't one is ignored
        self.assertEqual(self.js("const p = __last.plan, k = __last.recipeId; setServe(p, k, {when: 'at', at: [0, '25:99']}); return serveOf(p, k).at;"), [-1, '15:30'])

    def test_copying_a_dish_names_only_tools_its_steps_lean_on(self):
        r = self.js("""const src = clone(DEFAULT_PLAN), here = () => blankPlan('2026-12-25', '17:30');
            const ms = src.tasks.filter(t => t.r === 'mash' && t.who === 'mm' && !t.final);
            for(const t of ms.slice(0, 2)) t.uses = Object.assign({}, t.uses, {airfryer: 1, bigPot: 1});    // two steps use the air fryer and the big pot
            const twice = copyRecipe(here(), src, 'mash').tight;
            const orig = clone(DEFAULT_PLAN), af = orig.tasks.find(t => (t.uses || {}).airfryer), once = copyRecipe(here(), orig, af.r).tight;    // the air fryer, once
            src.kitchen.tools.find(x => x.id === 'airfryer').name = 'Sheet pan';                    // cookware listed as a tool
            const pan = copyRecipe(here(), src, 'mash').tight;
            return [twice, once, pan, tightText(twice)];""")
        self.assertEqual(r[0], [{'dish': 'Mashed potatoes', 'name': 'Air fryer', 'n': 2}])   # not the big pot: pots and pans never
        self.assertEqual(r[1:3], [[], []])
        self.assertEqual(r[3], "Mashed potatoes uses an air fryer in 2 steps. If you have just one, add it in Kitchen setup so those steps don't overlap.")

    # --- key steps: the few per dish that keep it on time
    KEYS = """const p = S.plan, km = keyMap(p), per = {};
        for(const t of p.tasks.filter(t => t.who === 'mm' && !t.final && !t.optional)) (per[t.r] = per[t.r] || []).push(km[t.id]);"""

    def test_every_dish_shows_between_one_and_three_key_steps(self):
        counts = self.js(self.KEYS + "return Object.values(per).map(a => a.filter(Boolean).length);")
        self.assertTrue(counts and all(1 <= c <= 3 for c in counts), counts)
        share = self.js(self.KEYS + "const all = Object.values(per).flat(); return all.filter(Boolean).length / all.length;")
        self.assertLess(share, 0.5)

    def test_the_hosts_own_choice_of_key_step_wins(self):
        r = self.js("""const p = S.plan, t = p.tasks.find(t => t.who === 'mm' && !t.final && !t.optional && keyMap(p)[t.id]);
            t.key = false; KEYC = null; const off = keyMap(p)[t.id]; t.key = true; KEYC = null; const on = keyMap(p)[t.id]; delete t.key; KEYC = null; return [off, on];""")
        self.assertEqual(r, [False, True])

    def test_the_assistant_no_longer_marks_key_steps(self):
        self.dish([{'title': 'Sear', 'who': 'mm', 'day': 0, 't': '16:00', 'dur': 10, 'after': [], 'key': True}])
        self.assertFalse(self.js("return __last.plan.tasks.some(t => t.r === __last.recipeId && 'key' in t);"))
        self.assertNotIn('"key"', self.js("return recipePrompt('x', false);"))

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
