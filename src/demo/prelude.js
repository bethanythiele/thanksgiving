/* ============ DEMO: a portfolio copy of Sous Crew that runs entirely in the browser ============
   Built by build.py into demo/index.html: this file goes after data.js and before the app, ui.js just before the app
   starts. Nothing here reaches Firebase or Gemini:
   - a pretend database (the same shape as Firestore, kept in this browser tab) seeded with Bethany's Thanksgiving,
     timed so dinner is always two days from today, with progress that matches the moment being shown
   - a pretend Assistant with prepared answers (ui.js)
   - everything the app keeps in localStorage is kept in this tab instead, under its own names, so the demo never
     touches the real app's data on the same site
   A tab's demo starts over after 12 hours, or when the data below changes (DEMO_V). */
const DEMO_V = 1;
const DEMO_TZ = (() => { try{ return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Los_Angeles'; }catch(e){ return 'America/Los_Angeles'; } })();
const demoStorage = (real, pre) => ({
  getItem: k => real.getItem(pre + k), setItem: (k, v) => real.setItem(pre + k, String(v)), removeItem: k => real.removeItem(pre + k),
  key: i => { const ks = Object.keys(real).filter(k => k.startsWith(pre)); return ks[i] ? ks[i].slice(pre.length) : null; },
  get length(){ return Object.keys(real).filter(k => k.startsWith(pre)).length; },
  clear(){ for(const k of Object.keys(real)) if(k.startsWith(pre)) real.removeItem(k); }
});
// These two names shadow the browser's own for the whole app (it's one script)
const localStorage = demoStorage(window.sessionStorage, 'demo:ls:');
const sessionStorage = demoStorage(window.sessionStorage, 'demo:ss:');

/* Who you're viewing as, and when */
const DEMO_WHO = {
  host: {label: 'Host', uid: 'demo-host', me: {key: 'demo-host-bethany', name: 'Bethany', role: 'host'}, user: {uid: 'demo-host', isAnonymous: false, displayName: 'Bethany Thiele', email: 'host@sous-crew.demo'}},
  helper: {label: 'Helper', uid: 'demo-sam', me: {key: 'demo-sam-sam', name: 'Sam', role: 'h'}, user: {uid: 'demo-sam', isAnonymous: true}},
  owner: {label: 'Dish owner', uid: 'demo-jordan', me: {key: 'demo-jordan-jordan', name: 'Jordan', role: 'owner'}, user: {uid: 'demo-jordan', isAnonymous: true}}
};
const DEMO_WHEN = {d2: {label: '2 days before', day: -2, t: null}, d1: {label: 'The day before', day: -1, t: '14:00'}, d0: {label: 'Dinner day', day: 0, t: '15:00'}};
const DEMO_EVENT = 'demo', DEMO_BRUNCH = 'demo-brunch', DEMO_INVITE = 'tok-sous-crew-demo';
const demoYMD = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const DEMO = (() => {
  const SS = window.sessionStorage;
  let st = null; try{ st = JSON.parse(SS.getItem('demo:state')); }catch(e){}
  if(!st || st.v !== DEMO_V || !(Date.now() - st.created < 12 * 3600e3) || !DEMO_WHO[st.who] || !DEMO_WHEN[st.moment]){
    for(const k of Object.keys(SS)) if(k.startsWith('demo:')) SS.removeItem(k);
    const d = new Date(); d.setDate(d.getDate() + 2);
    st = {v: DEMO_V, created: Date.now(), date: demoYMD(d), who: 'host', moment: 'd2'};
    SS.setItem('demo:state', JSON.stringify(st));
    if(location.hash && !location.hash.startsWith('#/e/')) history.replaceState(null, '', location.pathname + location.search);
  }
  return st;
})();
function demoSave(){ window.sessionStorage.setItem('demo:state', JSON.stringify(DEMO)); }
/* A moment on the plan, in this browser's time zone: day 0 is dinner day */
function demoAt(day, hm){ const [y, m, d] = DEMO.date.split('-').map(Number), [h, mi] = String(hm).split(':').map(Number); return new Date(y, m - 1, d + day, h, mi).getTime(); }
function demoMoment(){ const w = DEMO_WHEN[DEMO.moment]; return demoAt(w.day, w.t || DEFAULT_PLAN.dinner); }
function demoBrunchDate(){ const [y, m, d] = DEMO.date.split('-').map(Number); return demoYMD(new Date(y, m - 1, d + 7)); }
// The clock the app reads (frozen at that moment; see now() in ui.js), the person, the events this browser
// "knows" (for the switcher), and where to open
const DEMO_KNOWN = {[DEMO_EVENT]: {name: 'Thanksgiving', date: DEMO.date, host: DEMO.who === 'host', uid: DEMO_WHO[DEMO.who].uid}};
if(DEMO.who === 'host') DEMO_KNOWN[DEMO_BRUNCH] = {name: 'Holiday brunch', date: demoBrunchDate(), host: true, uid: DEMO_WHO.host.uid};
localStorage.setItem('sc-events', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('sc-events') || '{}'), DEMO_KNOWN)));
localStorage.setItem('tg-pretend', JSON.stringify({at: demoMoment(), setAt: Date.now()}));
localStorage.setItem('sc-me:' + DEMO_EVENT, JSON.stringify(DEMO_WHO[DEMO.who].me));
if(!location.hash || location.hash === '#') history.replaceState(null, '', '#/e/' + DEMO_EVENT);
document.documentElement.classList.add('demo');

/* ---- the pretend database: Firestore's shape, kept in this tab (the same stand-in the tests use) */
(function(){
  const SS = window.sessionStorage, clone = d => JSON.parse(JSON.stringify(d));
  let store = null;
  const S0 = () => {
    if(!store){
      let saved = null; try{ saved = JSON.parse(SS.getItem('demo:store')); }catch(e){}
      store = new Map(saved || Object.entries(demoBuildStore()));
      if(!saved) save();
    }
    return store;
  };
  const save = () => { try{ SS.setItem('demo:store', JSON.stringify([...S0()])); }catch(e){} };
  const subs = [], meta = {fromCache: false, hasPendingWrites: false};
  const depth = p => p.split('/').length;
  const match = (d, f) => { const v = d && d[f.field]; return f.op === 'array-contains' ? Array.isArray(v) && v.includes(f.value) : f.op === '==' ? v === f.value : false; };
  const snapDoc = p => ({id: p.split('/').pop(), exists: () => S0().has(p), data: () => S0().has(p) ? clone(S0().get(p)) : undefined, metadata: meta});
  const snapCol = (c, filters) => {
    const docs = [...S0().keys()].filter(k => k.startsWith(c + '/') && depth(k) === depth(c) + 1 && (filters || []).every(f => match(S0().get(k), f))).map(snapDoc);
    return {docs, size: docs.length, empty: !docs.length, metadata: meta};
  };
  const fire = () => subs.forEach(s => setTimeout(() => s.cb(s.kind === 'doc' ? snapDoc(s.path) : snapCol(s.path, s.filters)), 0));
  const stamp = d => { for(const k of Object.keys(d)) if(d[k] && d[k].__serverTime) d[k] = typeof now === 'function' ? now() : Date.now(); return d; };
  const F = {
    initializeFirestore: () => ({}), getFirestore: () => ({}),
    doc: (db, p) => ({kind: 'doc', path: p}), collection: (db, p) => ({kind: 'col', path: p}),
    query: (c, ...filters) => ({kind: 'col', path: c.path, filters}), where: (field, op, value) => ({field, op, value}),
    serverTimestamp: () => ({__serverTime: true}),
    setDoc: async (r, d) => { S0().set(r.path, stamp(clone(d))); save(); fire(); },
    updateDoc: async (r, d) => { if(!S0().has(r.path)){ const e = new Error('No document to update'); e.code = 'not-found'; throw e; } S0().set(r.path, Object.assign(clone(S0().get(r.path)), stamp(clone(d)))); save(); fire(); },
    deleteDoc: async r => { S0().delete(r.path); save(); fire(); },
    getDoc: async r => snapDoc(r.path), getDocFromServer: async r => snapDoc(r.path),
    getDocs: async q => snapCol(q.path, q.filters),
    onSnapshot: (r, cb, err) => {
      const s = {kind: r.kind, path: r.path, filters: r.filters, cb, err}; subs.push(s);
      setTimeout(() => cb(r.kind === 'doc' ? snapDoc(r.path) : snapCol(r.path, r.filters)), 0);
      return () => { const i = subs.indexOf(s); if(i >= 0) subs.splice(i, 1); };
    },
    disableNetwork: async () => {}, enableNetwork: async () => {}
  };
  // Signed in as whoever you're viewing as
  const user = () => Object.assign({}, DEMO_WHO[DEMO.who].user, {delete: async () => {}});
  function GoogleAuthProvider(){}
  GoogleAuthProvider.prototype.setCustomParameters = function(){};
  GoogleAuthProvider.credentialFromError = () => null;
  const Au = {
    getAuth: () => ({}),
    onAuthStateChanged: (a, cb) => { setTimeout(() => cb(user()), 0); return () => {}; },
    signInAnonymously: async () => ({user: user()}),
    GoogleAuthProvider,
    signInWithPopup: async () => ({user: user()}), linkWithPopup: async () => ({user: user()}), signInWithCredential: async () => ({user: user()}),
    signOut: async () => {}
  };
  window.__testFirebase = [{initializeApp: () => ({})}, F, Au, null];
  window.__testGeminiM = {getAI: () => ({}), getGenerativeModel: () => ({}), GoogleAIBackend: function(){}};
})();

/* ---- dishes the pretend Assistant "reads": two waiting for review, one a guest sent, and more for anything new */
const DEMO_DISHES = {
  pie: {name: 'Classic pumpkin pie', short: 'Pumpkin pie', serve: {when: 'ahead', ahead: 'day', why: 'The filling sets and slices cleanly when it chills overnight'},
    meta: ['9-inch pie', 'Blind-bake 400°F, 20 min', 'Bake 350°F, 50–60 min'], notes: ['Cool completely before it goes in the fridge, or it weeps.'],
    ingredients: [{g: 'Crust', items: ['1 refrigerated pie crust, fitted into a 9-inch pie plate']}, {g: 'Filling', items: ['1 can (15 oz) pumpkin purée', '1 can (12 oz) evaporated milk', '2 large eggs', '¾ cup packed brown sugar', '1½ tsp ground cinnamon', '½ tsp ground ginger', '¼ tsp ground cloves', '½ tsp kosher salt']}],
    steps: [{h: 'Blind-bake', x: 'Line the crust with parchment, fill with pie weights and bake at 400°F until the edges are light golden.'}, {h: 'Fill and bake', x: 'Whisk the filling until smooth, pour it into the warm crust and bake at 350°F until the center barely jiggles.'}, {h: 'Chill', x: 'Cool on a rack for 2 hours, then cover and refrigerate overnight.'}],
    tasks: [
      {title: 'Blind-bake the crust', who: 'mm', day: -1, t: '10:00', dur: 20, after: [], rest: 10, steps: ['Line the chilled crust with parchment and fill it with pie weights.', 'Bake at 400°F for 15 minutes, lift out the weights, then 5 minutes more.'], oven: {temp: 400, min: 20, max: 25, slots: 1, check: 'edges light golden'}},
      {title: 'Mix the pumpkin filling', who: 'h', day: -1, t: '10:00', dur: 10, for: 'Bake the pie', before: 5, steps: ['Whisk the pumpkin, evaporated milk, eggs, brown sugar, spices and salt until smooth.']},
      {title: 'Bake the pie', who: 'mm', day: -1, t: '10:40', dur: 55, after: ['Blind-bake the crust'], rest: 120, wait: true, steps: ['Pour the filling into the crust.', 'Bake at 350°F until the center barely jiggles.'], oven: {temp: 350, min: 50, max: 60, slots: 1, check: 'center barely jiggles'}},
      {title: 'Cover and refrigerate the pie', who: 'mm', day: -1, t: '13:40', dur: 5, after: ['Bake the pie'], active: true, steps: ['Cover loosely with foil and refrigerate overnight.']}]},
  cran: {name: 'Cranberry-orange sauce', short: 'Cranberry', serve: {when: 'ahead', ahead: 'days2', why: 'It thickens and tastes better after a day or two in the fridge'},
    meta: ['About 2 cups', 'Simmer 10–12 min'], notes: ['It looks loose when hot and sets as it cools.'],
    ingredients: [{g: 'Sauce', items: ['12 oz fresh cranberries', '¾ cup sugar', '1 orange (zest and ½ cup juice)', '¼ cup water', 'Pinch of salt']}],
    steps: [{h: 'Simmer', x: 'Bring everything to a boil, then simmer until most of the berries pop.'}, {h: 'Chill', x: 'Cool, cover and refrigerate.'}],
    tasks: [
      {title: 'Zest and juice the orange', who: 'h', day: -2, t: '17:00', dur: 5, for: 'Simmer the cranberries', before: 5, steps: ['Zest the orange, then juice it to get ½ cup.']},
      {title: 'Simmer the cranberries', who: 'mm', day: -2, t: '17:30', dur: 15, after: [], rest: 60, wait: true, active: false, uses: {burner: 1}, steps: ['Small pot, medium-high: cranberries, sugar, zest, juice, water and salt.', 'Boil, then simmer 10–12 minutes until most of the berries pop.']},
      {title: 'Cool and refrigerate the sauce', who: 'mm', day: -2, t: '18:45', dur: 5, after: ['Simmer the cranberries'], active: true, steps: ['Spoon into a container, cool, cover and refrigerate.']}]},
  crumble: {name: 'Spiced apple crumble', short: 'Crumble', serve: {when: 'after', why: 'Best warm, soon after dinner'},
    meta: ['8×8 dish', 'Bake 375°F, 40 min'], notes: ['Serve warm with vanilla ice cream.'],
    ingredients: [{g: 'Filling', items: ['5 apples, peeled and sliced', '¼ cup brown sugar', '1 tbsp lemon juice', '1 tsp cinnamon']}, {g: 'Topping', items: ['¾ cup flour', '½ cup oats', '½ cup brown sugar', '6 tbsp cold butter, cubed']}],
    steps: [{h: 'Fill', x: 'Toss the apples with the sugar, lemon and cinnamon and spread them in the dish.'}, {h: 'Top and bake', x: 'Rub the topping together, scatter it over and bake until bubbling and golden.'}],
    tasks: [
      {title: 'Peel and slice the apples', who: 'h', day: 0, t: '16:00', dur: 15, for: 'Bake the crumble', before: 10, steps: ['Peel, core and thinly slice 5 apples.', 'Toss with the brown sugar, lemon juice and cinnamon.']},
      {title: 'Make the topping', who: 'h', day: 0, t: '16:15', dur: 10, for: 'Bake the crumble', before: 5, steps: ['Rub the flour, oats, sugar and cold butter together until clumpy.']},
      {title: 'Bake the crumble', who: 'mm', day: 0, t: '17:20', dur: 40, after: [], steps: ['Apples into the dish, topping over them.', 'Bake at 375°F until bubbling and golden.'], oven: {temp: 375, min: 35, max: 40, slots: 1, check: 'bubbling and golden'}}]},
  rolls: {name: 'Garlic butter dinner rolls', short: 'Rolls', serve: {when: 'hot', why: 'Best warm from the oven'},
    meta: ['12 rolls', 'Bake 375°F, 15 min'], notes: ['Brush with garlic butter as soon as they come out.'],
    ingredients: [{g: 'Rolls', items: ['12 frozen dinner rolls, thawed and risen', '3 tbsp butter', '2 cloves garlic, grated', '1 tbsp chopped parsley', 'Flaky salt']}],
    steps: [{h: 'Bake', x: 'Bake the risen rolls until golden.'}, {h: 'Finish', x: 'Brush with melted garlic butter, sprinkle with parsley and flaky salt.'}],
    tasks: [
      {title: 'Melt the garlic butter', who: 'h', day: 0, t: '16:30', dur: 5, for: 'Bake the rolls', before: 0, steps: ['Melt the butter with the grated garlic and parsley.']},
      {title: 'Bake the rolls', who: 'mm', day: 0, t: '16:40', dur: 15, after: [], steps: ['Bake at 375°F until golden.', 'Brush with the garlic butter and sprinkle with flaky salt.'], oven: {temp: 375, min: 13, max: 16, slots: 1, check: 'deep golden'}}]}
};

/* Everything in the pretend database at the start: Thanksgiving with dinner two days from today, and the
   progress that would be true at the moment you're viewing (finished steps checked off, ones underway started,
   helpers' next jobs claimed) */
function demoBuildStore(){
  const M = demoMoment(), at = (d, h) => demoAt(d, h), host = DEMO_WHO.host, B = host.me.key, SA = DEMO_WHO.helper.me.key, JO = DEMO_WHO.owner.me.key, RI = 'demo-riley-riley';
  const plan = clone(DEFAULT_PLAN);
  Object.assign(plan, {date: DEMO.date, tz: DEMO_TZ, name: 'Thanksgiving'});
  const keep = S.plan, st = {};
  S.plan = plan;   // the app's own clock math, pointed at this plan
  try{
    const ev = (eid, doc) => { st['events/' + eid] = doc; };
    const put = (p, doc) => { st['events/' + DEMO_EVENT + '/' + p] = doc; };
    ev(DEMO_EVENT, {name: 'Thanksgiving', owner: host.uid, hostIds: [host.uid], cohostEmails: [], date: DEMO.date, createdAt: at(-9, '09:00')});
    put('invites/' + DEMO_INVITE, {by: host.uid, at: at(-9, '09:00'), eventName: 'Thanksgiving', hostName: 'Bethany'});
    for(const w of ['helper', 'owner']) put('members/' + DEMO_WHO[w].uid, {invite: DEMO_INVITE, at: at(-8, '19:00')});
    put('members/demo-riley', {invite: DEMO_INVITE, at: at(-7, '12:00')});
    put('people/' + B, {name: 'Bethany', role: 'host', at: at(-9, '09:00')});
    put('people/' + SA, {name: 'Sam', role: 'h', at: at(-8, '19:00')});
    put('people/' + RI, {name: 'Riley', role: 'h', at: at(-7, '12:00')});
    put('people/' + JO, {name: 'Jordan', role: 'owner', dishes: ['cornbread'], at: at(-8, '19:05')});
    // progress up to now
    let n = 0;
    for(const t of plan.tasks){
      if(t.final) continue;
      if(t.who === 'mm'){
        const s = sched(plan, t), e = endOf(plan, t), by = t.r === 'cornbread' ? JO : B;
        if(e <= M) put('tasks/' + t.id, Object.assign({done: true, doneBy: by, doneAt: e}, t.oven ? {inOvenAt: s, outAt: e} : {}));
        else if(s <= M) put('tasks/' + t.id, t.oven ? {inOvenAt: s} : {startedAt: s});
      } else {
        const due = dueOf(plan, t), helper = n++ % 2 ? RI : SA;
        if(due <= M) put('tasks/' + t.id, {done: true, doneBy: helper, doneAt: Math.min(due, M) - 5 * 60000});
        else if(due - M <= 4 * 3600e3) put('tasks/' + t.id, {assignee: helper, claimedAt: M - 10 * 60000});
      }
    }
    put('plan/current', {plan, at: M - 3600e3, by: B});
    put('meta/rev', {at: M - 3600e3, by: B});
    // the Assistant chat so far
    put('chats/host', {at: M - 20 * 60000, by: B, msgs: [
      {role: 'user', text: 'Can we push dinner to 5:30 instead of 5?', at: M - 50 * 60000},
      {role: 'ai', text: 'Done. I moved the dinner-day afternoon steps 30 minutes later so everything lands at 5:30. The make-ahead prep and the morning bakes stay where they are.', at: M - 50 * 60000, changes: ['Dinner time 5:00 PM → 5:30 PM', 'Reheat the brisket 3:20 → 3:50 PM', 'Roast Pan 1 4:15 → 4:45 PM', 'Bake the pinwheels 4:33 → 5:03 PM'], status: 'undone'},
      {role: 'user', text: 'Actually keep it at 5. Can Sam take the cider station instead of me?', at: M - 22 * 60000},
      {role: 'ai', text: 'Sure. I turned "Set up the cider station" into a helper job and asked Sam. It shows up on Sam\'s list as soon as they accept.', at: M - 22 * 60000, changes: ['Set up the cider station → helper job'], status: 'applied'}]});
    // two dishes the Assistant finished reading, waiting on the dashboard for Bethany to review
    const job = 'jobs/demo-read', picks = ['pie', 'cran'];
    put(job, {by: host.uid, at: M - 15 * 60000, n: 2, own: false, status: 'ready', runner: 'page', dev: 'demo', claimedAt: M - 14 * 60000, doneAt: M - 13 * 60000,
      labels: ['Classic pumpkin pie · recipes.example', 'Cranberry-orange sauce · recipes.example'],
      d0: {s: 'done', name: DEMO_DISHES.pie.name}, d1: {s: 'done', name: DEMO_DISHES.cran.name}});
    picks.forEach((k, i) => {
      put(`${job}/inputs/${i}`, {kind: 'link', url: `https://recipes.example/${k}`, text: '', link: `https://recipes.example/${k}`, images: 0, prompt: ''});
      put(`${job}/results/${i}`, {json: JSON.stringify(DEMO_DISHES[k])});
    });
    // a dish Jordan sent, waiting for the host to accept
    const p2 = clone(plan), rk = addDishFromAI(p2, DEMO_DISHES.crumble); fitDishes(p2, [rk]);
    put('submissions/s-demo-crumble', {recipeId: rk, recipe: p2.recipes[rk], tasks: p2.tasks.filter(t => t.r === rk), by: JO, own: true, at: M - 40 * 60000});
    // a second event, just started, for the event switcher and the setup checklist
    ev(DEMO_BRUNCH, {name: 'Holiday brunch', owner: host.uid, hostIds: [host.uid], cohostEmails: [], date: demoBrunchDate(), createdAt: M - 2 * 864e5});
    st['events/' + DEMO_BRUNCH + '/plan/current'] = {plan: Object.assign(blankPlan(demoBrunchDate(), '11:00'), {tz: DEMO_TZ, name: 'Holiday brunch'}), at: M - 2 * 864e5, by: B};
    st['events/' + DEMO_BRUNCH + '/people/' + B] = {name: 'Bethany', role: 'host', at: M - 2 * 864e5};
  }finally{ S.plan = keep; }
  return st;
}
