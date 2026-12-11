"""Every screen and dialog, as each kind of person, on a laptop and a phone.

Each one must render without a JavaScript error, show content, and not scroll
sideways on the page itself (wide content scrolls inside its own box instead).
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

SCREENS = [
  # (name, who, setup run inside the app)
  ('landing', NOONE, "S.landingRole='h'; S.landingName='Sam';"),
  ('dashboard', HOST, "S.view='dashboard';"),
  ('recipes', HOST, "S.view='recipes'; S.recipeTab='mash';"),
  ('helpers', HOST, "S.view='helpers';"),
  ('chat', HOST, "S.view='chat';"),
  ('editRecipe', HOST, "openRecipeEditor('mash'); S.openTask='t-potatoes';"),
  ('aiReview', HOST, AI_REVIEW),
  ('recipesAdmin', HOST, "S.view='recipesAdmin';"),
  ('addDish', HOST, "S.view='addDish';"),
  ('kitchen', HOST, "go('kitchen');"),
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
  ('ownerAddDish', OWNER, "S.view='addDish';"),
  ('landingOwner', NOONE, "S.landingRole='owner'; S.landingName='Pat';"),
  ('m-menuHelper', HELPER, "render(); openModal('menu');"),
  ('m-menuOwner', OWNER, "S.view='mine'; render(); openModal('menu');"),
  ('m-removeRecipe', HOST, "S.view='recipesAdmin'; render(); openModal('removeRecipe','cider');"),
  ('m-leave', HOST, "go('kitchen'); render(); S.draft.plan.kitchen.ovenSpots = 3; openModal('leave','dashboard');"),
  ('m-reset', HOST, "S.view='dashboard'; render(); openModal('reset');"),
  ('m-askPerson', HOST, "S.view='helpers'; render(); openModal('askPerson','h1-alex');"),
  ('m-pretend', HOST, "S.view='dashboard'; render(); openModal('pretend');"),
  ('rehearsing', HOST, "S.view='dashboard';"),
  ('helperDone', HELPER, "S.view='helper';"),
  ('fourDays', HOST, "const p = clone(S.plan); findTask(p,'w-rub').day = -3; findTask(p,'w-aromatics').day = -2; S.plan = p; S.view='dashboard';"),
  ('fourDaysSchedule', HOST, "const p = clone(S.plan); findTask(p,'w-rub').day = -3; findTask(p,'w-aromatics').day = -2; S.plan = p; go('schedule');"),
]


class Screens(AppTest):
    def check(self, who, setup, size):
        app = self.open(who, size)
        app.run(setup + "; if(!document.querySelector('.dialog')) render();")
        app.page.wait_for_timeout(150)
        shown = app.js("(document.querySelector('.dialog') || document.getElementById('app')).innerText.trim().length")
        self.assertGreater(shown, 40, 'screen is empty')
        sideways = app.js("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        self.assertLessEqual(sideways, 1, f'page scrolls sideways by {sideways}px')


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
