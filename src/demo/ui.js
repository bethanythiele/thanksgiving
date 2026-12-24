/* ============ DEMO: controls, a frozen clock, and a pretend Assistant ============
   (see prelude.js for the pretend database and the sample data) */

// The clock stays at the moment being shown, so nothing ever runs late while someone looks around
now = function(){ return S.pretend ? S.pretend.at : Date.now(); };
// The demo's own bar takes the place of the Rehearse banner and the Rehearse card in Dinner time
rehearseBar = function(){
  return `<div class="demobar" role="region" aria-label="Demo">
    <span class="db-tag">Demo</span><button class="db-reset" data-act="demoReset">Reset demo</button>
  </div>`;
};
rehearseCard = function(){ return ''; };
// The demo's clock reads as the real "now", not as a rehearsal
nowText = function(){ return 'Now ' + fmtTime(now()); };
// Anyone can pick "I'm the host" on the page where people say who they are
S.demoHost = true;
const appLandContinue = landContinue;
landContinue = function(){
  const role = (document.querySelector('input[name="role"]:checked') || {}).value, name = ((document.getElementById('land-name') || {}).value || '').trim().slice(0, 30);
  if(role !== 'host' || !name) return appLandContinue();
  // the host's seat: rename it to them, then come back signed in as the host
  const k = DEMO_HOST_KEY, me = {key: k, name, role: 'host'};
  db.doc('people/' + k).set(Object.assign({}, S.people[k] || {}, {name, role: 'host'})).then(() => {
    localStorage.setItem('sc-me:' + DEMO_EVENT, JSON.stringify(me));
    DEMO.who = 'host'; demoSave();
    location.hash = '#/e/' + DEMO_EVENT; location.reload();
  });
};
// Switch user: back to the who-are-you page, as a guest again (the plan and everyone's progress stay)
ACTS.switch = () => {
  localStorage.removeItem('sc-me:' + DEMO_EVENT);
  DEMO.who = 'guest'; demoSave();
  location.hash = '#/e/' + DEMO_EVENT; location.reload();
};
// Reset demo: everything back to the start, on the who-are-you page
ACTS.demoReset = () => {
  for(const k of Object.keys(window.sessionStorage)) if(k.startsWith('demo:')) window.sessionStorage.removeItem(k);
  location.hash = '#/e/' + DEMO_EVENT; location.reload();
};

/* ---- the pretend Assistant: prepared answers after a short pause, in the shapes the real one returns */
const demoWait = ms => new Promise(r => setTimeout(r, ms));
getSample = async function(){ return DEMO_SAMPLE; };
const DEMO_SAMPLE = {json: async (prompt, opts) => {
  const p = String(prompt || '');
  if(p.includes('Split the recipe into cook steps') || p.includes('turn it into structured data plus a cooking schedule')){ await demoWait(2200 + Math.random() * 1800); return demoRead(p, opts); }
  if(p.includes('pots, pans and tools they could run short of')){ await demoWait(1200); return demoEquip(p); }
  await demoWait(1100 + Math.random() * 700);
  if(S.view === 'aiReview'){
    const msg = 'In this demo the Assistant is simulated, so it left the steps as they were. In the real app it rewrites the steps your recipe change affects and re-times the plan, for you to approve.';
    return {summary: msg, reply: msg, changes: []};
  }
  return demoChat();
}};
/* Reading a recipe: a dish the words point to, otherwise the next one not on the menu yet */
const demoReadCount = {n: 0};
function demoRead(prompt, opts){
  const recipe = (prompt.split('RECIPE:').pop() || '').toLowerCase();
  const by = [['pie', /pumpkin|pie/], ['cran', /cranberr/], ['crumble', /crumble|apple/], ['rolls', /roll|bread/]].find(([, re]) => re.test(recipe));
  const onMenu = new Set(Object.values(S.plan.recipes).map(r => r.name));
  const order = ['rolls', 'pie', 'cran', 'crumble'], next = order.find(k => !onMenu.has(DEMO_DISHES[k].name)) || order[demoReadCount.n++ % order.length];
  return JSON.parse(JSON.stringify(DEMO_DISHES[by ? by[0] : next]));
}
/* Which steps tie up a pot or tool: the steps that name it */
function demoEquip(prompt){
  const sect = (a, b) => { const i = prompt.indexOf(a), j = b ? prompt.indexOf(b, i + 1) : -1; return i < 0 ? '' : prompt.slice(i, j > i ? j : undefined); };
  const rows = s => s.split('\n').filter(l => l.startsWith('- ')).map(l => l.slice(2).split(' | '));
  const items = rows(sect('ITEMS', 'COOK STEPS')), steps = rows(sect('COOK STEPS', 'RULES'));
  return {matches: items.map(([id, name]) => {
    const full = String(name || '').toLowerCase().trim(), words = full.split(/\s+/).filter(w => w.length > 3 && !/^(large|small|medium|extra)$/.test(w));
    const hits = steps.filter(([, , title, text]) => { const t = `${title} ${text}`.toLowerCase(); return t.includes(full) || (words.length && words.every(w => t.includes(w))); });
    return {item: id, steps: hits.map(([sid]) => ({id: sid, n: 1}))};
  })};
}
/* The Assistant chat: a few questions it can answer from the plan, and moving a dish's next step */
function demoChat(){
  const C = chatState(), q = String(((C.msgs || []).filter(m => m.role === 'user').pop() || {}).text || '').toLowerCase();
  const plan = S.draft && S.draft.kind === 'chat' ? S.draft.plan : S.plan, t0 = now();
  const when = ms => dayOf(ms) === dayOf(t0) ? fmtTime(ms) : fmtDT(ms), byTime = (a, b) => sched(plan, a) - sched(plan, b);
  const open = plan.tasks.filter(t => t.who === 'mm' && !t.final && !isDone(t)).sort(byTime);
  const dish = Object.entries(plan.recipes).find(([k, r]) => [r.short, r.name, k].some(n => n && q.includes(String(n).toLowerCase())));
  const mins = (() => { const m = q.match(/(\d+)\s*(h|hr|hour)/); if(m) return +m[1] * 60; const n = q.match(/(\d+)\s*(m|min)/); return n ? +n[1] : 15; })();
  if(dish && /(earlier|later|move|push|sooner)/.test(q)){
    // the dish's next key step (the one that decides when it's ready), or else its next step
    const km = keyMap(plan), mine = open.filter(x => x.r === dish[0]);
    const t = mine.find(x => km[x.id] && sched(plan, x) >= t0) || mine.find(x => sched(plan, x) >= t0) || mine[0];
    if(!t) return {reply: `Every ${dish[1].short} step is already done.`, changes: []};
    const ms = sched(plan, t) + (/(earlier|sooner)/.test(q) ? -mins : mins) * 60000;
    return {reply: `I moved "${t.title}" to ${when(ms)}. Check the change below, then keep it or undo it.`,
      changes: [{op: 'update', id: t.id, why: 'You asked to move it', set: {day: dayOf(ms), t: hm(ms)}}]};
  }
  if(/(oven)/.test(q)){
    const ov = open.filter(t => t.oven).slice(0, 4);
    return {reply: ov.length ? 'Coming up in the oven: ' + ov.map(t => `${when(sched(plan, t))}, ${recipeOf(plan, t.r).short} at ${t.oven.temp}°F (${t.title.toLowerCase()})`).join('; ') + '.' : 'Nothing else goes in the oven.', changes: []};
  }
  if(dish && /(when|ready|done|finish)/.test(q)){
    const steps = plan.tasks.filter(t => t.r === dish[0] && t.who === 'mm' && !t.final);
    return {reply: steps.length ? `${dish[1].name} is ready at ${when(Math.max(...steps.map(t => endOf(plan, t))))}.` : `${dish[1].name} has no steps yet.`, changes: []};
  }
  if(/(next|now|what should|todo|to do|first)/.test(q)){
    const up = open.filter(t => endOf(plan, t) > t0).slice(0, 3);
    return {reply: up.length ? 'Next up: ' + up.map(t => `${when(sched(plan, t))}, ${t.title} (${recipeOf(plan, t.r).short})`).join('; ') + '.' : 'You\'re all done. Enjoy dinner!', changes: []};
  }
  if(/(helper|help)/.test(q)){
    const jobs = plan.tasks.filter(t => t.who === 'h' && !isDone(t)), free = jobs.filter(t => !prog(t.id).assignee);
    return {reply: `There are ${jobs.length} helper jobs left, and ${free.length} of them still need someone. They're on the Helpers tab.`, changes: []};
  }
  return {reply: 'In this demo I\'m simulated, so I only know a few things. Try "What should I do next?", "What\'s going in the oven?", "When is the brisket ready?" or "Move the pinwheels 15 minutes earlier." In the real app, Gemini answers anything about the plan and suggests changes for you to approve.', changes: []};
}
