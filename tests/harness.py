"""Shared test setup: loads the built index.html with an in-memory stand-in for Firebase
and a seeded Thanksgiving in progress (Thursday 3:10 PM, pretend time).

The seed: Bethany hosts, Alex and Sam help, Jordan owns the cornbread.
Each test gets a fresh browser context, so nothing leaks between tests.
"""
import json
import os
import pathlib
import unittest

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
APP = (ROOT / 'index.html').as_uri()
FAKE_FIREBASE = (pathlib.Path(__file__).resolve().parent / 'fake_firebase.js').read_text()

HOST = ('local-fig-bethany', 'Bethany', 'host', 'local-fig')
HELPER = ('h1-alex', 'Alex', 'h', 'h1')
OWNER = ('h3-jordan', 'Jordan', 'owner', 'h3')
NOONE = (None, None, None, 'local-fig')

WEB = dict(width=1440, height=900, mobile=False)
PHONE = dict(width=390, height=844, mobile=True)

def seed_js(me_key, me_name, me_role, base):
    return """
(function(){
  const D = (h,m) => new Date(2026,10,26,h,m).getTime(), W = (h,m) => new Date(2026,10,25,h,m).getTime();
  const B = 'local-fig-bethany', AL = 'h1-alex', SA = 'h2-sam', JO = 'h3-jordan';
  const people = {}; people[B] = {name:'Bethany', role:'host', at:W(9,0)}; people[AL] = {name:'Alex', role:'h', at:W(9,5)};
  people[SA] = {name:'Sam', role:'h', at:D(8,10)}; people[JO] = {name:'Jordan', role:'owner', dishes:['cornbread'], at:D(8,0)};
  const tasks = {};
  const done = (id, by, at) => tasks[id] = {done:true, doneBy:by, doneAt:at};
  // Wednesday: everything done
  [['w-rub',AL],['w-aromatics',AL],['w-season',B],['w-sear',B],['w-peelgarlic',SA],['w-confit',B],['w-squash',AL],['w-onionpancetta',AL],['w-sprouts',SA],['w-beans',SA],['w-ciderkit',AL],['w-scrub',AL],['w-wrap',B],['w-pastry',B]].forEach(([id,by],i) => done(id, by, W(10+i%8, 5)));
  tasks['w-braise'] = {done:true, doneBy:B, doneAt:W(15,20), inOvenAt:W(10,50), outAt:W(15,20)};
  // Thursday morning
  [['t-cbmix',JO],['t-soften',SA],['t-icebath',SA],['t-leekprep',AL],['t-blanch',B],['t-artichokes',AL],['t-pinmise',SA],['t-parchment',AL],['t-leeks',B],['t-logs',B],['t-amclean',AL],['t-quarter',SA],['t-thyme',SA],['t-ciderbrew',B]].forEach(([id,by],i) => done(id, by, D(9+Math.floor(i/3), (i*7)%60)));
  tasks['t-cbbake'] = {done:true, doneBy:JO, doneAt:D(9,35), inOvenAt:D(8,48), outAt:D(9,35)};
  tasks['t-ciderstep'] = {startedAt:D(15,0)};
  tasks['t-maple'] = {assignee:SA, claimedAt:D(15,2)};
  tasks['t-chives'] = {assignee:AL, claimedAt:D(14,55)};
  tasks['t-lemongarlic'] = {offer:{to:AL, by:B, at:D(15,6)}};
  tasks['t-pmclean'] = {assignee:B, claimedAt:D(15,5)};
  window.__mkSeed = function(){ const seed = {'plan/current': {plan: (function(){ const p = JSON.parse(JSON.stringify(DEFAULT_PLAN)); p.tz = Intl.DateTimeFormat().resolvedOptions().timeZone; return p; })(), at:D(14,0), by:B}, 'meta/rev': {at:D(15,6), by:B}};
  for(const [k,v] of Object.entries(tasks)) seed['tasks/'+k] = v;
  for(const [k,v] of Object.entries(people)) seed['people/'+k] = v;
  seed['chats/host'] = {at:D(15,4), by:B, msgs:[
    {role:'user', text:'Can we push dinner to 5:30 instead of 5?', at:D(14,40)},
    {role:'ai', text:'Done. I moved the Thursday afternoon steps 30 minutes later so everything lands at 5:30. Wednesday prep and the morning bakes stay where they are.', at:D(14,40), changes:['Dinner time 5:00 PM → 5:30 PM','Reheat the brisket 3:20 → 3:50 PM','Roast Pan 1 4:15 → 4:45 PM','Bake the pinwheels 4:33 → 5:03 PM'], status:'undone'},
    {role:'user', text:'Actually keep it at 5. Can Sam take the cider station instead of me?', at:D(15,3)},
    {role:'ai', text:'Sure. I turned "Set up the cider station" into a helper job and asked Sam. It shows up on Sam\\'s list as soon as they accept.', at:D(15,3), changes:['Set up the cider station → helper job'], status:'applied'}
  ]};
  return seed; };
  localStorage.setItem('tg-helper-key', JSON.stringify('__BASE__'));
  localStorage.setItem('tg-me', __ME__);
  localStorage.setItem('tg-pretend', JSON.stringify({at: D(15,10), setAt: Date.now()}));
  localStorage.setItem('tg-planmode', JSON.stringify('list'));
})();
""".replace('__BASE__', base).replace('__ME__', json.dumps(json.dumps({'key':me_key,'name':me_name,'role':me_role})) if me_key else 'null')

_pw = None
_browser = None


def browser():
    """One Chromium for the whole run (started on first use)."""
    global _pw, _browser
    if _browser is None:
        _pw = sync_playwright().start()
        _browser = _pw.chromium.launch()
    return _browser


def shutdown():
    global _pw, _browser
    if _browser is not None:
        _browser.close()
        _pw.stop()
        _browser = _pw = None


class AppPage:
    """A page with the app loaded as one person. page.errors collects uncaught JS errors."""

    def __init__(self, who=HOST, size=WEB, extra_init=None, tz=None):
        opts = {'timezone_id': tz} if tz else {}
        self.context = browser().new_context(
            viewport={'width': size['width'], 'height': size['height']},
            is_mobile=size['mobile'], has_touch=size['mobile'], **opts)
        self.context.add_init_script(seed_js(*who) if who[0] else seed_js(None, None, None, who[3]))
        if extra_init:
            self.context.add_init_script(extra_init)
        self.context.add_init_script(FAKE_FIREBASE)
        self.page = self.context.new_page()
        self.errors = []
        self.page.on('pageerror', lambda e: self.errors.append(str(e)))
        self.page.on('console', lambda m: self.errors.append('console.error: ' + m.text) if m.type == 'error' and 'favicon' not in m.text else None)
        self.page.goto(APP)
        self.page.wait_for_function('typeof S !== "undefined" && S.ready', timeout=15000)
        self.page.evaluate("S.noAI = false; S.conn = 'live'; S.live = 'live';")

    def js(self, code, arg=None):
        return self.page.evaluate(code, arg) if arg is not None else self.page.evaluate(code)

    def run(self, code):
        """Run statements in the app (no return value)."""
        self.page.evaluate('() => { ' + code + ' }')
        self.page.wait_for_timeout(60)

    def stub_ai(self, answer):
        """Make the Assistant answer with this JSON. The last prompt is kept in window.__lastPrompt."""
        self.page.evaluate("""(answer) => { gemini.M.getGenerativeModel = () => ({generateContent: async (parts) => {
            window.__lastPrompt = parts[0].text; return {response: {text: () => JSON.stringify(answer)}}; }}); }""", answer)

    def stored(self, path):
        """Read a document from the fake database."""
        return self.page.evaluate("(p) => db.doc(p).get().then(d => d.exists ? d.data() : null)", path)

    def close(self):
        self.context.close()


class AppTest(unittest.TestCase):
    """Base class: self.open(...) returns an AppPage that is closed after the test,
    and the test fails if the app threw any JS error."""

    def setUp(self):
        self._pages = []

    def open(self, who=HOST, size=WEB, extra_init=None, tz=None):
        p = AppPage(who, size, extra_init, tz)
        self._pages.append(p)
        return p

    def tearDown(self):
        for p in self._pages:
            errors = [e for e in p.errors if 'Failed to load resource' not in e]
            p.close()
            self.assertEqual(errors, [], 'JavaScript errors')


def tearDownModule():
    shutdown()
