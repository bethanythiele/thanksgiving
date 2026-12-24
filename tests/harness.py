"""Shared test setup: loads the built index.html with an in-memory stand-in for Firebase
and a seeded Thanksgiving in progress (Thursday 3:10 PM, pretend time).

The seed is one event, ev1 (window.__mkSeed() gives its documents, relative to the event):
Bethany hosts (signed in with Google), Alex and Sam help, Jordan owns the cornbread
(guests who joined through the invite link). Each person's tuple is
(name key on the plan, name, role, account id).
Each test gets a fresh browser context, so nothing leaks between tests.
"""
import json
import os
import pathlib
import unittest

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
# Served from a made-up https address (not file://), so the page has a stable origin: sessionStorage then
# survives the reloads the app does when it moves between events, as it does on the real site.
APP = 'https://sous.test/thanksgiving/'
FAKE_FIREBASE = (pathlib.Path(__file__).resolve().parent / 'fake_firebase.js').read_text()

HOST = ('local-fig-bethany', 'Bethany', 'host', 'local-fig')
HELPER = ('h1-alex', 'Alex', 'h', 'h1')
OWNER = ('h3-jordan', 'Jordan', 'owner', 'h3')
NOONE = (None, None, None, 'g9')   # a guest who joined but hasn't said who they are yet
EVENT = 'ev1'
# A small imitation of firestore.rules for event data: hosts and members get in, the invite doc is readable by anyone
# signed in, and a person may create their own member doc. (The real rules are tested in rules/.)
RULES_LITE = """window.__fakeDeny = p => {
  const m = /^events\\/([^/]+)(\\/.*)?$/.exec(p); if(!m) return false;
  const uid = window.__fakeUid(), ev = window.__fakeGet('events/' + m[1]), rest = m[2] || '';
  if(!uid) return true;
  if(ev && (ev.hostIds || []).includes(uid)) return false;
  if(ev && (ev.cohostEmails || []).length && rest === '') return false;
  if(rest.startsWith('/invites/') || rest === '/members/' + uid) return false;
  return !window.__fakeHas('events/' + m[1] + '/members/' + uid);
};"""
INVITE = 'tok-test-invite-1'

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
  // The whole database: the event, its members and invite link, then the event's documents
  window.__mkStore = function(){
    const st = {'events/ev1': {name:'Thanksgiving', owner:'local-fig', hostIds:['local-fig'], cohostEmails:[], date:'2026-11-26', createdAt:W(8,0)},
      'events/ev1/invites/tok-test-invite-1': {by:'local-fig', at:W(8,0), eventName:'Thanksgiving', hostName:'Bethany'}};
    for(const g of ['h1','h2','h3','g9']) st['events/ev1/members/' + g] = {invite:'tok-test-invite-1', at:W(8,0)};
    const s = window.__mkSeed(); for(const [k,v] of Object.entries(s)) st['events/ev1/' + k] = v;
    return Object.assign(st, window.__extraStore ? window.__extraStore() : {});
  };
  window.__testUser = '__BASE__' === 'local-fig' ? {uid:'local-fig', isAnonymous:false, displayName:'Bethany Thiele', email:'bethany@example.com'} : {uid:'__BASE__', isAnonymous:true};
  if(!location.hash) history.replaceState(null, '', '#/e/ev1');
  localStorage.setItem('sc-me:ev1', __ME__);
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
        try:
            _browser = _pw.chromium.launch()
        except Exception:   # no bundled Chromium here: use the installed Chrome
            import shutil
            _browser = _pw.chromium.launch(executable_path=shutil.which('google-chrome') or shutil.which('chromium'))
    return _browser


def shutdown():
    global _pw, _browser
    if _browser is not None:
        _browser.close()
        _pw.stop()
        _browser = _pw = None


class AppPage:
    """A page with the app loaded as one person. page.errors collects uncaught JS errors."""

    def __init__(self, who=HOST, size=WEB, extra_init=None, tz=None, hash=None):
        opts = {'timezone_id': tz} if tz else {}
        self.context = browser().new_context(
            viewport={'width': size['width'], 'height': size['height']},
            is_mobile=size['mobile'], has_touch=size['mobile'], **opts)
        if hash:   # the address to open first (later reloads keep whatever address the app moved to)
            self.context.add_init_script("if(!sessionStorage.getItem('__opened')){ sessionStorage.setItem('__opened', '1'); history.replaceState(null, '', %s); }" % json.dumps(hash))
        self.context.add_init_script(seed_js(*who) if who[0] else seed_js(None, None, None, who[3]))
        if extra_init:
            self.context.add_init_script(extra_init)
        self.context.add_init_script(FAKE_FIREBASE)
        self.context.route('https://sous.test/**', lambda r: r.fulfill(path=str(ROOT / 'index.html'), content_type='text/html; charset=utf-8'))
        self.page = self.context.new_page()
        self.errors = []
        self.page.on('pageerror', lambda e: self.errors.append(str(e)))
        self.page.on('console', lambda m: self.errors.append('console.error: ' + m.text) if m.type == 'error' and 'favicon' not in m.text else None)
        self.page.goto(APP)
        self.ready()

    def reloading(self, action):
        """Do something that makes the app reload itself, then wait until the new page is ready."""
        self.page.evaluate("window.__oldPage = true")
        action()
        for _ in range(150):
            try:
                if self.page.evaluate('!window.__oldPage && typeof S !== "undefined" && S.ready'):
                    break
            except Exception:
                pass   # the page is mid-reload
            self.page.wait_for_timeout(100)
        else:
            raise AssertionError('the app did not reload')
        self.ready()

    def ready(self):
        """Wait for the app to finish loading (after the first load, or after it reloads itself)."""
        self.page.wait_for_function('typeof S !== "undefined" && S.ready', timeout=15000)
        self.page.evaluate("S.noAI = false; if(!S.page){ S.conn = 'live'; S.live = 'live'; }")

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

    def open(self, who=HOST, size=WEB, extra_init=None, tz=None, hash=None):
        p = AppPage(who, size, extra_init, tz, hash)
        self._pages.append(p)
        return p

    def tearDown(self):
        for p in self._pages:
            errors = [e for e in p.errors if 'Failed to load resource' not in e]
            p.close()
            self.assertEqual(errors, [], 'JavaScript errors')


def tearDownModule():
    shutdown()
