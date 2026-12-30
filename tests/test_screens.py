"""Every screen and dialog, as each kind of person, on a laptop and a phone.

Each one must render without a JavaScript error, show content, and not scroll
sideways on the page itself (wide content scrolls inside its own box instead).
On a laptop, no button stretches across the page: each keeps its own size.
"""
import unittest

from harness import HOST, HELPER, OWNER, NOONE, WEB, PHONE, AppTest, shutdown

AI_REVIEW = """
openRecipeEditor('mash');
const d = S.draft; const p = d.plan;
const t = findTask(p,'t-potatoes'); t.title = 'Pressure-cook the potatoes'; t.t = '15:35'; t.dur = 30; t.uses = {ip:1};
t.steps = ['Pour 1½ cups water and ½ tsp kosher salt into the Instant Pot and add the quartered potatoes in the steamer basket.', 'Pressure Cook on High 10 minutes, natural release 5 minutes, then quick-release.'];
const m = findTask(p,'t-mash'); m.title = 'Drain and mash in the Instant Pot'; m.t = '16:05'; m.uses = {ip:1};
const c = findTask(p,'t-ciderstep'); c.t = '14:45';
d.ai = {kind:'edit', busy:false, msgs:[{role:'ai', text:'I moved the potatoes into the Instant Pot. They pressure-cook for 10 minutes instead of boiling, which frees the large stock pot and a big burner. To keep the Instant Pot free, the cider steeps 5 minutes earlier.'}], why:{'t-potatoes':'Pressure-cooking frees the stock pot and a big burner.','t-ciderstep':'The Instant Pot is busy with the potatoes after 3:35.'}, input:''};
S.view = 'aiReview';
"""

DISH = "{name:'Garlic green beans with a very long name for wrapping', short:'Beans', serve:{when:'hot', why:'Best straight from the pan'}, ingredients:[], steps:[], tasks:[{title:'Trim beans', who:'h', day:0, t:'15:00', dur:15, for:'Blanch beans', before:10, steps:['Trim 2 lb green beans.']}, {title:'Blanch beans', who:'mm', day:0, t:'16:00', dur:8, after:[], uses:{burner:1}, steps:['Boil 4 minutes.']}, {title:'Sauté with garlic and a long description', who:'mm', day:0, t:'16:30', dur:10, after:['Blanch beans'], uses:{burner:1}, active:true, steps:['Sauté.']}]}"
REVIEW = "const p = clone(S.plan), k = addDishFromAI(p, %s); fitDishes(p, [k]); S.draft = {kind:'bulk', mode:'new', plan:p, base:clone(S.plan), recipeIds:[k], jid:'j1', own:false, step:'who', moved:{}}; S.view = 'bulkReview';" % DISH
JOB = "S.jobs = {j1: {by: S.uid, at: Date.now(), n: 3, own: false, status: '%s', runner: 'page', labels: ['Garlic green beans · cooking.test', 'Peach cobbler', 'A pasted recipe <img src=x onerror=window.__xss=1> with a long first line'], d0: {s: 'done', name: 'Garlic green beans'}, d1: {s: 'failed', err: 'no_recipe', msg: 'There is no recipe on this page'}%s}}; S.readingJob = 'j1';"

# A new event with no dishes yet
EMPTY = "S.plan = blankPlan(S.plan.date, S.plan.dinner); "

SCREENS = [
  # (name, who, setup run inside the app)
  ('landing', NOONE, "S.landingRole='h'; S.landingName='Sam';"),
  ('dashboard', HOST, "S.view='dashboard';"),
  ('recipes', HOST, "S.view='recipes';"),
  ('recipe', HOST, "S.view='recipe'; S.recipeTab='mash';"),
  ('kitchenJobs', HOST, "S.view='recipe'; S.recipeTab='general';"),
  ('helpers', HOST, "S.view='helpers';"),
  ('chat', HOST, "S.view='chat';"),
  ('editRecipe', HOST, "openRecipeEditor('mash'); S.openTask='t-potatoes';"),
  ('aiReview', HOST, AI_REVIEW),
  ('aiReviewSave', HOST, AI_REVIEW + " S.draft.ai.save = true; S.draft.ai.pre = clone(S.draft.base);"),
  ('aiReviewSaveBusy', HOST, AI_REVIEW + " S.draft.ai.save = true; S.draft.ai.pre = clone(S.draft.base); S.draft.ai.busy = true; S.draft.ai.msgs = [];"),
  ('aiReviewSaveError', HOST, AI_REVIEW + " S.draft.ai.save = true; S.draft.ai.pre = clone(S.draft.base); S.draft.ai.error = 'The Assistant is busy right now. Try again in a minute.'; S.draft.ai.msgs = [];"),
  ('editRecipeChanged', HOST, "openRecipeEditor('mash'); S.draft.plan.recipes.mash.ingredients[0].items[0] = '7 lb potatoes';"),
  ('addDish', HOST, "S.view='addDish';"),
  ('kitchen', HOST, "go('kitchen');"),
  ('kitchenNewEquip', HOST, "go('kitchen'); S.draft.plan.kitchen.tools.push({id:'tl-x', name:'Air fryer', count:1});"),
  ('kitchenMatching', HOST, "go('kitchen'); S.draft.plan.kitchen.tools.push({id:'tl-x', name:'Air fryer', count:1}); S.draft.matching = {ctl: new AbortController()};"),
  ('kitchenMatched', HOST, "go('kitchen'); S.draft.plan.kitchen.tools.push({id:'tl-x', name:'Air fryer', count:1}); S.draft.matched = {'tl-x':'Air fryer'}; S.draft.matchReview = {ids:['tl-x'], n:2};"),
  ('dinner', HOST, "go('dinner');"),
  ('schedule', HOST, "go('schedule');"),
  ('m-task', HOST, "S.view='dashboard'; render(); openModal('task','t-slice');"),
  ('m-menu', HOST, "S.view='dashboard'; render(); openModal('menu');"),
  ('m-ask', HOST, "S.view='dashboard'; render(); openModal('ask','t-station');"),
  ('m-newJob', HOST, "S.view='helpers'; render(); openModal('newJob','');"),
  ('m-taskTime', HOST, "S.view='dashboard'; render(); openModal('taskTime','t-potatoes');"),
  ('helper', HELPER, ""),
  ('owner', OWNER, "S.view='mine';"),
  ('ownerHelp', OWNER, "S.view='help';"),
  ('ownerRecipes', OWNER, "S.view='recipes';"),
  ('ownerRecipe', OWNER, "S.view='recipe'; S.recipeTab=myDishes()[0];"),
  ('ownerAddDish', OWNER, "S.view='addDish';"),
  ('landingOwner', NOONE, "S.landingRole='owner'; S.landingName='Pat';"),
  ('m-menuHelper', HELPER, "render(); openModal('menu');"),
  ('m-menuOwner', OWNER, "S.view='mine'; render(); openModal('menu');"),
  ('m-removeRecipe', HOST, "S.view='recipes'; render(); openModal('removeRecipe','cider');"),
  ('m-leave', HOST, "go('kitchen'); render(); S.draft.plan.kitchen.ovenSpots = 3; openModal('leave','dashboard');"),
  ('m-reset', HOST, "S.view='dashboard'; render(); openModal('reset');"),
  ('m-askPerson', HOST, "S.view='helpers'; render(); openModal('askPerson','h1-alex');"),
  ('m-pretend', HOST, "S.view='dashboard'; render(); openModal('pretend');"),
  ('rehearsing', HOST, "S.view='dashboard';"),
  ('helperDone', HELPER, "S.view='helper';"),
  ('addDishes', HOST, "ACTS.addDishes(); S.bulk.items.push(newItem('photo'), newItem('text')); S.bulk.items[0].err = 'Paste the full link, starting with https://';"),
  ('reading', HOST, JOB % ('reading', '') + " S.view = 'reading';"),
  ('jobCardReading', HOST, JOB % ('reading', '') + " S.view = 'dashboard';"),
  ('jobCardReady', HOST, JOB % ('ready', ", d2: {s: 'done', name: 'Rolls'}") + " S.view = 'dashboard';"),
  ('jobCardFailed', HOST, JOB % ('ready', ", d2: {s: 'done', name: 'Rolls'}, reviewed: true") + " S.view = 'dashboard';"),
  ('ownerJobCard', OWNER, JOB % ('ready', '') + " S.view = 'mine';"),
  ('bulkReviewWho', HOST, REVIEW),
  ('bulkReviewWhen', HOST, REVIEW + " S.draft.step = 'when';"),
  ('m-rvStep', HOST, REVIEW + " render(); ACTS.rvStep(null, S.draft.plan.tasks.find(t => t.r === k && t.who === 'mm').id);"),
  ('m-rvServe', HOST, REVIEW + " S.draft.step = 'when'; render(); ACTS.rvServe(null, k); S.rv.pick = 'at'; refreshSheet('rvServe', serveSheet(k));"),
  ('m-rvTime', HOST, REVIEW + " S.draft.step = 'when'; render(); const t = S.draft.plan.tasks.find(t => t.r === k && t.who === 'mm'); ACTS.rvTime(null, t.id); S.rv.t = '16:55'; refreshSheet('rvTime', timeSheet(t.id));"),
  ('editRecipeServe', HOST, "openRecipeEditor('mash');"),
  ('m-newEvent', HOST, "S.view='dashboard'; render(); openModal('newEvent');"),
  ('m-ovenTime', HOST, "S.view='dashboard'; render(); openModal('ovenTime', S.plan.tasks.find(t => t.oven).id);"),
  ('m-invite', HOST, "S.view='helpers'; render(); openInviteModal();"),
  ('m-deleteEvent', HOST, "S.view='dashboard'; render(); openModal('deleteEvent','ev1');"),
  ('m-leaveEvent', HELPER, "render(); openModal('leaveEvent');"),
  ('m-chatNew', HOST, "go('chat'); openModal('chatNew');"),
  ('m-editTime', HOST, "openRecipeEditor('mash'); openModal('editTime','t-potatoes');"),
  ('fourDays', HOST, "const p = clone(S.plan); findTask(p,'w-rub').day = -3; findTask(p,'w-aromatics').day = -2; S.plan = p; S.view='dashboard';"),
  ('emptyDashboard', HOST, EMPTY + "S.view='dashboard';"),
  ('emptyRecipes', HOST, EMPTY + "S.view='recipes';"),
  ('emptyHelpers', HOST, EMPTY + "S.view='helpers';"),
  ('emptyChat', HOST, EMPTY + "S.chat = {msgs: [], at: 0, busy: false, input: ''}; S.view='chat';"),
  ('emptyOwnerRecipes', OWNER, EMPTY + "S.view='recipes';"),
  ('emptyHelper', HELPER, EMPTY),
  ('fourDaysSchedule', HOST, "const p = clone(S.plan); findTask(p,'w-rub').day = -3; findTask(p,'w-aromatics').day = -2; S.plan = p; go('schedule');"),
]


class Screens(AppTest):
    def check(self, who, setup, size):
        app = self.open(who, size)
        app.run(setup + "; if(!document.querySelector('.dialog')) render();")
        app.page.wait_for_timeout(150)
        shown = app.js("(document.querySelector('.dialog') || document.getElementById('app')).innerText.trim().length")
        if app.js("!!document.querySelector('[role=dialog]')"):
            # every popup closes with one X in its top corner, so no button row needs a third button just to close
            self.assertEqual(app.js("document.querySelectorAll('[role=dialog] .x-close, [role=dialog] .drawer-close').length"), 1, 'popup needs one X')
            self.assertEqual(app.js("[...document.querySelectorAll('[role=dialog] .btns')].filter(r => r.querySelectorAll(':scope > .btn').length > 2 && r.querySelector(':scope > [data-act=close]')).length"), 0, 'a third button only closes')
            top = app.js("(() => { const d = document.querySelector('[role=dialog]'), x = d.querySelector('.x-close, .drawer-close'); return x.getBoundingClientRect().top - d.getBoundingClientRect().top; })()")
            self.assertLess(top, 60, 'the X sits at the top')
        self.assertGreater(shown, 40, 'screen is empty')
        sideways = app.js("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        self.assertLessEqual(sideways, 1, f'page scrolls sideways by {sideways}px')
        if not size['mobile']:
            wide = app.js("""[...document.querySelectorAll('.btn')].filter(b => b.offsetParent && b.getBoundingClientRect().width > 400)
              .map(b => b.innerText.trim() + ' (' + Math.round(b.getBoundingClientRect().width) + 'px)')""")
            self.assertEqual(wide, [], 'buttons stretched across the page')


def _make(who, setup, size):
    return lambda self: self.check(who, setup, size)


for _name, _who, _setup in SCREENS:
    for _label, _size in (('web', WEB), ('phone', PHONE)):
        setattr(Screens, f'test_{_label}_{_name.replace("-", "_")}', _make(_who, _setup, _size))


# Names, dish names, step text and chat messages come from people and the AI, so the
# app must show them as text. This rewrites the seeded data with markup that would
# run script if it ever reached the page as HTML.
HOSTILE = """(() => { const make = window.__mkSeed; window.__mkSeed = () => { const s = make();
  const X = `"'><img src=x onerror="window.__xss=1"><svg onload="window.__xss=1"></svg>`;
  for (const k of Object.keys(s)) if (k.startsWith('people/')) s[k].name += X;
  const p = s['plan/current'].plan;
  for (const r of Object.values(p.recipes)) { r.name += X; r.short += X; if (Array.isArray(r.notes)) r.notes = r.notes.map(n => n + X); }
  p.tasks.forEach(t => { t.title += X; if (Array.isArray(t.steps)) t.steps = t.steps.map(x => x + X); if (Array.isArray(t.notes)) t.notes = t.notes.map(x => x + X); });
  (p.kitchen.pots || []).forEach(x => x.name += X); (p.kitchen.tools || []).forEach(x => x.name += X);
  if (s['chats/host']) s['chats/host'].msgs.forEach(m => { m.text += X; if (m.changes) m.changes = m.changes.map(c => c + X); });
  return s; }; })();"""


class HostileText(AppTest):
    def check(self, who, setup):
        app = self.open(who, WEB, extra_init=HOSTILE)
        app.run(setup + "; if(!document.querySelector('.dialog')) render();")
        app.page.wait_for_timeout(150)
        self.assertIsNone(app.js('window.__xss'), 'markup from data ran as HTML')
        self.assertEqual(app.js("document.querySelectorAll('img[src=x], svg[onload]').length"), 0, 'markup from data became elements')


def _make_hostile(who, setup):
    return lambda self: self.check(who, setup)


for _name, _who, _setup in SCREENS:
    setattr(HostileText, f'test_{_name.replace("-", "_")}', _make_hostile(_who, _setup))


def tearDownModule():
    shutdown()


if __name__ == '__main__':
    unittest.main()
