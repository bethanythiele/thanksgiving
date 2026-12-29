/* ============ PLAN MODEL ============ */
function recipeOf(plan, r){ return plan.recipes[r] || {name:'Kitchen', short:'Kitchen'}; }
function hueOf(plan, r){ const i = plan.recipeOrder.indexOf(r); return i < 0 ? 0 : HUES[i % HUES.length]; }
function findTask(plan, id){ return plan.tasks.find(t => t.id === id); }
function prog(id){ return S.tasks[id] || {}; }
function dinnerAt(plan){ return at(0, plan.dinner); }
function len(t){ return t.oven ? t.oven.min : (t.dur || 0); }
function sched(plan, t, live){
  if(t.final) return dinnerAt(plan);
  if(t.after && live){ const p = prog(t.after.id); if(p.outAt) return p.outAt + t.after.offset*60000; }
  return at(t.day, t.t);
}
function endOf(plan, t){ return sched(plan, t) + len(t)*60000; }
function dueOf(plan, t){
  if(t.for){ const target = findTask(plan, t.for.id); if(target) return sched(plan, target, true) - (t.for.before||0)*60000; }
  if(t.due) return at(...t.due);
  return at(t.day, t.t) + 60*60000;
}
function fromOf(plan, t){
  const f = t.from ? at(...t.from) : at(t.day, t.t);
  return Math.min(f, dueOf(plan, t) - (t.dur||5)*60000);
}
/* ============ KEY STEPS ============
   A key step is one where running late pushes back the oven schedule or dinner itself:
   - it goes in the oven, or an oven step can't start until it's done (slicing, assembling, changing the oven temperature);
   - it's long stovetop / Instant Pot / air fryer cooking (15+ min) that the meal depends on, with an hour or less to spare;
   - it has 10 minutes or less to spare before dinner.
   Chopping, measuring and setting things out are secondary. A step's own "key": true/false (from the Assistant or the
   editor) overrides this. Shown to the host only. */
let KEYC = null;
const KEY_TIP = 'Key steps keep each dish on time. If this one runs late, the dish or the oven schedule gets pushed back.';
/* Key steps: the few steps per dish that keep it on time. Checked against when each dish should be ready
   (serveTarget), not just dinner. A step is a candidate when:
   - it's oven or long (15+ min) stovetop or appliance cooking with little to spare: 15 min, or a quarter of its length
   - it's the first step of the dish's last stretch, with 10 minutes or less to spare
   - another dish needs the oven within 20 minutes after it comes out (dinner day)
   - it starts a wait that can't be rushed (wait: true) and what follows has 30 minutes or less to spare
   Each dish shows its tightest candidates, up to 3; a dish with none shows its single tightest step, so every dish
   appears once. The host's own choice (t.key true or false) always wins. */
const KEY_MAX = 3;
function keyMap(plan){
  if(KEYC && KEYC.plan === plan) return KEYC.map;
  const M = 60000, live = plan.tasks.filter(t => !t.final && t.who === 'mm'), by = Object.fromEntries(live.map(t => [t.id, t])), deps = {}, memo = {};
  for(const y of live) for(const id of [...(y.needs || []), ...(y.after ? [y.after.id] : [])]) if(by[id]) (deps[id] = deps[id] || []).push(y);
  const toolHeat = new Set([BURNER, ...(plan.kitchen.tools || []).filter(x => /instant|pressure|air ?fryer|griddle|slow cook|grill|fryer|rice cooker|toaster/i.test(x.name) || /^(ip|airfryer)$/i.test(x.id)).map(x => x.id)]);
  const target = rk => plan.recipes[rk] ? serveTarget(plan, rk) : dinnerAt(plan);
  const latestEnd = t => { if(memo[t.id] != null) return memo[t.id]; memo[t.id] = target(t.r); let v = target(t.r); for(const y of deps[t.id] || []) if(!y.optional) v = Math.min(v, latestEnd(y) - len(y)*M); return memo[t.id] = v; };
  const slack = t => latestEnd(t) - (sched(plan, t) + len(t)*M);
  const oven = live.filter(t => t.oven && !t.optional).map(t => ({t, s: sched(plan, t), e: endOf(plan, t)})).sort((a, b) => a.s - b.s);
  const noSpare = t => !t.optional && slack(t) <= 10*M;
  const candidate = t => {
    if(t.optional) return false;
    const L = len(t)*M, sl = slack(t);
    const heat = t.oven || (Object.entries(t.uses || {}).some(([k, q]) => q > 0 && toolHeat.has(k)) && L >= 15*M);
    if(heat && sl <= Math.max(15*M, L / 4)) return true;
    if(noSpare(t) && !(t.needs || []).some(n => by[n] && noSpare(by[n]))) return true;
    const i = oven.findIndex(o => o.t === t), next = i >= 0 ? oven[i + 1] : null;
    if(next && next.t.r !== t.r && dayNum(t.day) === 0 && next.s - oven[i].e <= 20*M) return true;
    return !!t.wait && (deps[t.id] || []).length > 0 && sl <= 30*M;
  };
  const map = {}, recipes = [...new Set(live.map(t => t.r))];
  for(const rk of recipes){
    const steps = live.filter(t => t.r === rk && !t.optional), auto = steps.filter(t => t.key !== true && t.key !== false);
    const rank = (a, b) => slack(a) - slack(b) || len(b) - len(a);
    let pick = auto.filter(candidate).sort(rank).slice(0, KEY_MAX);
    if(!pick.length && !steps.some(t => t.key === true)) pick = auto.slice().sort(rank).slice(0, 1);
    for(const t of steps) map[t.id] = t.key === true ? true : t.key === false ? false : pick.includes(t);
  }
  for(const t of live) if(map[t.id] == null) map[t.id] = t.key === true;
  KEYC = {plan, map};
  return map;
}
const isKey = (plan, t) => !!keyMap(plan)[t.id];
/* ============ HELPER QUEUE ============
   Prep jobs should get done as early as they sensibly can, not left until just before their deadline.
   This plays the open helper jobs forward from now across the helpers who've joined: whenever a helper frees up,
   they take the job with the nearest deadline among the ones allowed to start (its "can start" time has come).
   Every open job gets a suggested start: "Start now" for the first few, a time for the rest. */
let HQ = null;
function helperQueue(plan){
  const nowMs = now(), sig = Math.floor(nowMs / 30000) + '|' + JSON.stringify(S.tasks).length + '|' + Object.keys(S.people).length;
  if(HQ && HQ.plan === plan && HQ.sig === sig) return HQ.map;
  const M = 60000, hj = plan.tasks.filter(t => t.who === 'h' && !isDone(t));
  const helpers = Object.values(S.people).filter(p => roleOf(p) === 'h').length;
  const slots = Array(Math.max(2, helpers)).fill(nowMs), map = {};
  // Jobs a helper has claimed keep that helper busy until they're likely done
  for(const t of hj.filter(t => prog(t.id).assignee)){
    const a = prog(t.id).assignee, p = S.people[a];
    if(p && roleOf(p) === 'h' && fromOf(plan, t) <= nowMs){ slots.sort((x,y) => x-y); slots[0] = Math.max(slots[0], (prog(t.id).claimedAt || nowMs) + (t.dur||5)*M); }
  }
  let pool = hj.filter(t => !prog(t.id).assignee);
  while(pool.length){
    slots.sort((x,y) => x-y);
    const tNow = slots[0], ready = pool.filter(t => fromOf(plan, t) <= tNow);
    if(!ready.length){ slots[0] = Math.min(...pool.map(t => fromOf(plan, t))); continue; }
    const pick = ready.reduce((a,b) => dueOf(plan,a) <= dueOf(plan,b) ? a : b);
    const end = tNow + (pick.dur||5)*M;
    map[pick.id] = {start: tNow, end, tight: end > dueOf(plan, pick)};
    slots[0] = end; pool = pool.filter(t => t !== pick);
  }
  HQ = {plan, sig, map};
  return map;
}
const startsNow = ms => ms <= now() + 2*60000;
// Sort by the time each row shows; at the same time, the nearer deadline first
const byListTime = plan => (a,b) => listTime(plan,a) - listTime(plan,b) || (a.who==='h' ? dueOf(plan,a) : sched(plan,a,true)) - (b.who==='h' ? dueOf(plan,b) : sched(plan,b,true));
/* Where a step sits in every list, and the time it shows: start time for cook steps; for open helper jobs, their
   suggested start. Claiming a job only says who's doing it, so it keeps the start it had when it was claimed
   (startAt, kept between when it can start and its deadline). Done ones, and ones claimed before startAt was kept,
   sit at their deadline. */
function listTime(plan, t){
  if(t.who !== 'h') return sched(plan, t, true);
  const s = prog(t.id);
  if(!isDone(t) && s.assignee) return s.startAt ? Math.min(Math.max(s.startAt, fromOf(plan, t)), dueOf(plan, t) - 1) : dueOf(plan, t) - 1;
  const q = !isDone(t) ? helperQueue(plan)[t.id] : null;
  return q ? q.start : dueOf(plan, t) - 1;
}
// What to keep on a job when someone takes it: where it sits now
const claimFields = (plan, id) => { const t = findTask(plan, id); return {assignee: S.key, claimedAt: Date.now(), offer: null, startAt: t ? listTime(plan, t) : null}; };
function displayTime(plan, t){ return listTime(plan, t); }
function dueLabel(plan, t){ const d = dueOf(plan, t); return 'by ' + (dayOf(d) !== dayNum(t.day) ? fmtDT(d) : fmtTime(d)); }
const isDone = t => !!prog(t.id).done;
const inOven = t => { const s = prog(t.id); return !!(t.oven && s.inOvenAt && !s.done); };
const started = t => { const s = prog(t.id); return !!(s.startedAt && !s.done); };
const active = t => inOven(t) || started(t);
const weight = t => Math.max(2, Math.min(30, t.dur || 3));
/* Kitchen equipment. Burners are one count, like oven spaces; a stovetop step uses {burner: n}.
   Pots and pans, and tools, are optional lists of the things the cook could run short of. Anything not listed
   isn't tracked, so the plan assumes there's enough of it. */
const BURNER = 'burner';
const isLegacyBurner = k => k !== BURNER && /^burner/i.test(k);
function equip(plan){
  const k = plan.kitchen || {};
  return [{id:BURNER, name:'Burners', count: Number(k.burners) || 0, kind:'burner'}, ...(k.pots || []).map(x => Object.assign({kind:'pot'}, x)), ...(k.tools || []).map(x => Object.assign({kind:'tool'}, x))];
}
function toolMap(plan){ return Object.fromEntries(equip(plan).map(x => [x.id, x])); }
const equipLabel = (x, q) => x.id === BURNER ? `${q} burner${q === 1 ? '' : 's'}` : (q > 1 ? q + ' × ' : '') + x.name;
function usesList(plan, t){
  const tm = toolMap(plan);
  return Object.entries(t.uses || {}).filter(([k,q]) => q > 0 && tm[k]).map(([k,q]) => equipLabel(tm[k], q));
}
/* Keep only equipment the kitchen lists; old big/small burner ids fold into the burner count. */
function normUses(plan, u){
  const ids = new Set(equip(plan).map(x => x.id)), o = {};
  for(const [k, q] of Object.entries(u || {})){ const kk = isLegacyBurner(k) ? BURNER : k, n = Math.round(Number(q)); if(ids.has(kk) && n > 0) o[kk] = Math.min(9, (o[kk] || 0) + n); }
  return o;
}
/* Plans saved before Dec 11 named days 'wed' and 'thu'. Store day numbers instead (see dayNum).
   Covers every place a day is kept: a step's day, and the day in from/due/at pairs, including copies kept for undo. */
function upgradeDays(plan){
  if(!plan) return null;
  const old = v => v === 'wed' || v === 'thu'; let changed = false;
  const fix = o => {
    if(!o || typeof o !== 'object') return;
    for(const [k, v] of Object.entries(o)){
      if(k === 'day' && old(v)){ o[k] = dayNum(v); changed = true; }
      else if((k === 'from' || k === 'due' || k === 'at') && Array.isArray(v) && old(v[0])){ v[0] = dayNum(v[0]); changed = true; }
      else if(v && typeof v === 'object') fix(v);
    }
  };
  const p = clone(plan); for(const t of p.tasks || []) fix(t);
  return changed ? p : null;
}
/* The saved-plan format this version writes. A plan saved by a newer version (higher fmt) isn't read or overwritten:
   the page asks to be reloaded instead, so an old open tab can't misread or undo a newer format. */
const PLAN_FMT = 3;
const planTooNew = p => !!(p && Number(p.fmt) > PLAN_FMT);
/* Every format upgrade a saved plan may need, or null if it's current */
function upgradeFormat(raw){
  let p = upgradeKitchen(raw) || raw; p = upgradeDays(p) || p;
  if(p.fmt !== PLAN_FMT){ if(p === raw) p = clone(raw); p.fmt = PLAN_FMT; }
  return p === raw ? null : p;
}
/* Plans saved before Dec 10 kept burners, pots, pans and tools in one list. Split them up. */
function upgradeKitchen(plan){
  if(!plan || !plan.kitchen || plan.kitchen.burners != null) return null;
  const p = clone(plan), burnerIds = new Set(), pots = [], tools = [];
  let burners = 0;
  for(const x of p.kitchen.tools || []){
    const n = (x.name || '') + ' ' + x.id;
    if(/burner|stove ?top/i.test(n)){ burnerIds.add(x.id); burners += Number(x.count) || 0; }
    else if(!/instant|pressure|slow cook|crock|rice cooker|air ?fryer|mixer|processor|blender|griddle|grill|toaster|microwave|kettle/i.test(n) && /pot|pan|skillet|dutch|wok|saut|casserole|roaster/i.test(n)) pots.push(x);
    else tools.push(x);
  }
  p.kitchen = {ovenSpots: p.kitchen.ovenSpots || 4, burners: burners || 4, pots, tools};
  const fix = u => { const o = {}; let b = 0; for(const [k, q] of Object.entries(u || {})){ if(burnerIds.has(k) || isLegacyBurner(k)) b += Number(q) || 0; else o[k] = q; } if(b) o[BURNER] = b; return o; };
  for(const t of p.tasks){ if(t.uses) t.uses = fix(t.uses); if(t.wasCook && t.wasCook.uses) t.wasCook.uses = fix(t.wasCook.uses); }
  return p;
}
function personName(key){ const p = S.people[key]; return (p && p.name) || 'A helper'; }
function colorFor(key){ let h = 0; for(const c of String(key)) h = (h*31 + c.charCodeAt(0)) >>> 0; return `hsl(${HUES[h % HUES.length]} 55% 42%)`; }

/* Static check of a plan: equipment, oven, order, dinner time, helper windows */
function planIssues(plan){
  const out = [], seen = new Set();
  const add = (lv, text, ids) => { if(seen.has(text)) return; seen.add(text); out.push({lv, text, ids}); };
  const iv = plan.tasks.filter(t => t.who === 'mm' && !t.final).map(t => ({t, s: sched(plan, t), e: endOf(plan, t)}));
  const tm = toolMap(plan);
  for(const {t} of iv) for(const [k, q] of Object.entries(t.uses || {})){
    const tool = tm[k];
    if(!q || !tool || tool.count >= q) continue;
    add('crit', k === BURNER ? `"${t.title}" needs ${q === 1 ? 'a burner' : q + ' burners'}, but your stove has ${tool.count}.` : `"${t.title}" needs ${q} × ${tool.name.toLowerCase()}, but your kitchen has ${tool.count}.`, [t.id]);
  }
  for(const tool of equip(plan)){
    const users = iv.filter(x => (x.t.uses || {})[tool.id]);
    for(const a of users){
      const act = users.filter(b => b.s <= a.s && a.s < b.e);
      const q = act.reduce((n, b) => n + (b.t.uses[tool.id] || 0), 0);
      if(q > tool.count && act.length > 1) add('crit', tool.id === BURNER ? `Not enough burners at ${fmtDT(a.s)}: ${act.map(b => `"${b.t.title}"`).join(' and ')} need ${q}. Your stove has ${tool.count}.` : `${tool.name}: ${act.map(b => `"${b.t.title}"`).join(' and ')} overlap at ${fmtDT(a.s)}. You have ${tool.count}.`, act.map(b => b.t.id));
    }
  }
  const ov = iv.filter(x => x.t.oven);
  for(const a of ov){
    const act = ov.filter(b => b.s <= a.s && a.s < b.e);
    const slots = act.reduce((n, b) => n + (b.t.oven.slots || 1), 0);
    if(slots > plan.kitchen.ovenSpots) add('crit', `Oven over capacity at ${fmtDT(a.s)}: ${slots} oven spaces needed (${act.map(b => recipeOf(plan, b.t.r).short).join(', ')}), room for ${plan.kitchen.ovenSpots}.`, act.map(b => b.t.id));
    const temps = [...new Set(act.map(b => b.t.oven.temp))];
    if(temps.length > 1) add('crit', `Oven temperature clash at ${fmtDT(a.s)}: ${act.map(b => `${recipeOf(plan, b.t.r).short} ${b.t.oven.temp}°F`).join(' vs ')}.`, act.map(b => b.t.id));
  }
  for(const x of iv) for(const nid of (x.t.needs || [])){
    const n = iv.find(y => y.t.id === nid);
    if(n && n.e > x.s) add('warn', `"${x.t.title}" starts at ${fmtDT(x.s)}, before "${n.t.title}" is done at ${fmtTime(n.e)}.`, [x.t.id, n.t.id]);
  }
  const dz = dinnerAt(plan);
  for(const x of iv){
    if(x.t.optional || !plan.recipes[x.t.r]) continue;
    const sv = serveOf(plan, x.t.r).when, goal = sv === 'ahead' ? dz : serveTarget(plan, x.t.r);
    if(x.e > goal) add('warn', sv === 'hot' || sv === 'ahead' ? `"${x.t.title}" finishes at ${fmtDT(x.e)}, after dinner at ${fmtTime(dz)}.`
      : `"${x.t.title}" finishes at ${fmtDT(x.e)}, after ${recipeOf(plan, x.t.r).short} is meant to be ${sv === 'at' ? 'ready' : 'served'} at ${dayOf(goal) === 0 ? fmtTime(goal) : fmtDT(goal)}.`, [x.t.id]);
  }
  for(const t of plan.tasks.filter(t => t.who === 'h')){
    const d = dueOf(plan, t), f = t.from ? at(...t.from) : null;
    if(f && f + (t.dur||0)*60000 > d) add('warn', `Helper job "${t.title}" can't start until ${fmtDT(f)} but is needed by ${fmtDT(d)}.`, [t.id]);
  }
  return out;
}
/* ============ WHEN EACH DISH IS SERVED ============
   Each dish says when it should be ready (plan.recipes[k].serve):
     hot     at dinner
     ahead   made ahead: a couple of hours before, that morning, the day before, or 2 days before
     before  before dinner, for drinks and snacks while people arrive (plan.serveTimes.before minutes ahead)
     after   after dinner, for dessert (plan.serveTimes.after minutes later)
     at      a time the cook picked: at: [day, 'HH:MM']
   The Assistant guesses it when it reads a dish (kept in serve.ai, so its pick can be offered again); the host can
   change it. */
const SERVE_WHEN = ['hot', 'ahead', 'before', 'after'];
const serveAhead = a => SERVE_AHEAD[a] ? a : 'morning';
function serveAt(v){
  if(!Array.isArray(v) || !/^\d{1,2}:\d{2}$/.test(String(v[1])) || !isFinite(Number(v[0]))) return null;
  const [h, m] = String(v[1]).split(':').map(Number); if(h > 23 || m > 59) return null;
  return [Math.max(-MAX_PREP_DAYS, Math.min(0, Math.round(Number(v[0])))), pad2(h) + ':' + pad2(m)];
}
const SERVE_AHEAD = {hours: 'A couple of hours', morning: 'That morning', day: 'The day before', days2: '2 days before'};
function serveOf(plan, rk){
  const s = (plan.recipes[rk] && plan.recipes[rk].serve) || {}, atv = s.when === 'at' ? serveAt(s.at) : null;
  const ai = s.ai && SERVE_WHEN.includes(s.ai.when) ? {when: s.ai.when, ahead: serveAhead(s.ai.ahead), why: str(s.ai.why)} : null;
  return {when: atv ? 'at' : SERVE_WHEN.includes(s.when) ? s.when : 'hot', ahead: serveAhead(s.ahead), why: str(s.why), at: atv, ai};
}
function serveTimes(plan){
  const st = plan.serveTimes || {}, n = (v, d, hi) => { const x = Math.round(Number(v)); return isFinite(x) && x >= 0 ? Math.min(x, hi) : d; };
  return {before: n(st.before, 30, 240), after: n(st.after, 60, 300)};
}
function serveTarget(plan, rk){
  const s = serveOf(plan, rk), dz = dinnerAt(plan), st = serveTimes(plan);
  if(s.when === 'before') return dz - st.before * 60000;
  if(s.when === 'after') return dz + st.after * 60000;
  if(s.when === 'at') return at(s.at[0], s.at[1]);
  if(s.when === 'ahead') return Math.min(dz, s.ahead === 'hours' ? dz - 2 * 3600000 : s.ahead === 'morning' ? at(0, '12:00') : s.ahead === 'day' ? at(-1, '20:00') : at(-2, '20:00'));
  return dz;
}

/* ============ FITTING NEW DISHES IN ============
   The Assistant decides each dish's steps, how long they take, what waits for what, and how long a result must
   rest, chill or rise before the next step (rest, in minutes). The clock math happens here, for all the new dishes
   together: each one is placed from its last step back so it's ready when it should be served (serveTarget), each
   step as late as it can go without a clash with the rest of the plan (burners, pots and tools, oven space and
   temperature, and one cook doing two hands-on steps at once) and without starting before what it waits for has
   finished and rested. Steps start between 7 AM and 10 PM. Make-ahead prep the Assistant put on an earlier day
   stays on that day. Hot dishes are placed first, so they get the times closest to dinner. Only the new dishes move;
   the rest of the plan stays put. A step with no clash-free time keeps the latest time that fits what waits for it,
   so the review shows that clash. Returns how many steps ended up somewhere other than the Assistant's time. */
const FIT_GRID = 5 * 60000, AWAKE = ['07:00', '22:00'];
/* A step the cook has to stay with: what the Assistant said, or else one that uses no oven, burner or tool (plating, carving) */
const handsOn = t => !t.oven && (t.active != null ? !!t.active : !Object.values(t.uses || {}).some(q => q > 0));
function fitClash(plan, t, set){
  const s = sched(plan, t), e = s + len(t) * 60000;
  const over = set.filter(x => x.s < e && s < x.e);
  if(!over.length) return false;
  if(handsOn(t) && over.some(x => handsOn(x.t) && ownerOf(x.t.r) === ownerOf(t.r))) return true;   // one cook can't do two hands-on steps at once
  const tm = toolMap(plan);
  for(const p of [s, ...over.map(x => x.s).filter(p => p > s && p < e)]){
    const act = over.filter(x => x.s <= p && p < x.e);
    for(const [k, q] of Object.entries(t.uses || {})){
      const tool = tm[k]; if(!tool || !q) continue;
      const used = act.reduce((n, x) => n + ((x.t.uses || {})[k] || 0), q);
      if(used > tool.count && used > q) return true;   // more than the kitchen has, and not just this step on its own
    }
    if(t.oven){
      const ov = act.filter(x => x.t.oven), mine = t.oven.slots || 1;
      if(ov.some(x => x.t.oven.temp !== t.oven.temp)) return true;
      const slots = ov.reduce((n, x) => n + (x.t.oven.slots || 1), mine);
      if(slots > plan.kitchen.ovenSpots && slots > mine) return true;
    }
  }
  return false;
}
/* The latest start at or before `ms` when someone is up to do it: a short step fits between 7 AM and 10 PM; a long
   one (a roast, a slow simmer) only needs its first half hour in that window */
function awakeStart(ms, dur){
  const hands = Math.min(dur, 30) * 60000;
  for(let i = 0; i < 4; i++){
    const day = dayOf(ms), lo = at(day, AWAKE[0]), hi = at(day, AWAKE[1]) - hands;
    if(ms > hi) ms = Math.floor(hi / FIT_GRID) * FIT_GRID;
    else if(ms < lo){ if(day - 1 < -MAX_PREP_DAYS) return ms; ms = Math.floor((at(day - 1, AWAKE[1]) - hands) / FIT_GRID) * FIT_GRID; }
    else return ms;
  }
  return ms;
}
function fitDishes(plan, rks){
  const want = new Set(rks);
  const mine = plan.tasks.filter(t => want.has(t.r) && t.who === 'mm' && !t.final);
  if(!mine.length) return 0;
  const ids = new Set(mine.map(t => t.id)), by = Object.fromEntries(mine.map(t => [t.id, t]));
  const first = {}; for(const t of mine) first[t.id] = sched(plan, t);
  const kids = {};
  for(const t of mine) for(const n of t.needs || []) if(by[n]) (kids[n] = kids[n] || []).push(t);
  // how long a step's result must sit before what waits for it: what the Assistant said, or for a wait step, the gap it left
  const gap = (p, k) => p.rest != null ? p.rest * 60000 : p.wait ? Math.max(0, Math.min(36 * 3600000, first[k.id] - (first[p.id] + len(p) * 60000))) : 0;
  const set = plan.tasks.filter(t => !ids.has(t.id) && t.who === 'mm' && !t.final).map(t => ({t, s: sched(plan, t), e: endOf(plan, t)}));
  const place = (t, ms) => { t.day = dayOf(ms); t.t = hm(ms); };
  const rank = {hot: 0, at: 1, before: 1, after: 2, ahead: 3};
  const dishes = [...want].filter(rk => mine.some(t => t.r === rk))
    .sort((a, b) => rank[serveOf(plan, a).when] - rank[serveOf(plan, b).when] || mine.filter(t => t.r === b).length - mine.filter(t => t.r === a).length);
  for(const rk of dishes){
    const steps = mine.filter(t => t.r === rk), target = serveTarget(plan, rk), order = [], seen = new Set();
    const visit = t => { if(seen.has(t.id)) return; seen.add(t.id); for(const k of kids[t.id] || []) visit(k); order.push(t); };
    for(const t of steps) visit(t);   // every step comes after the steps that wait for it
    for(const t of order){
      const dur = len(t) * 60000;
      let latestEnd = t.optional ? Math.max(target, first[t.id] + dur) : target;
      // a step the Assistant put on an earlier day than the dish is ready is make-ahead prep: it stays that early
      if(dayNum(t.day) < dayOf(target)) latestEnd = Math.min(latestEnd, first[t.id] + dur);
      for(const k of kids[t.id] || []) latestEnd = Math.min(latestEnd, sched(plan, k) - gap(t, k));
      const latest = awakeStart(Math.floor((latestEnd - dur) / FIT_GRID) * FIT_GRID, len(t)), floor = latest - 24 * 3600000;
      let start = latest;
      for(let m = latest; m >= floor; m -= FIT_GRID){
        const a = awakeStart(m, len(t));
        if(a < m){ m = a + FIT_GRID; continue; }   // overnight: carry on from the evening before
        place(t, m);
        if(!fitClash(plan, t, set)){ start = m; break; }
      }
      place(t, start);
      set.push({t, s: sched(plan, t), e: endOf(plan, t)});
    }
  }
  // their helper jobs that now couldn't start in time can start earlier, up to an hour before they're needed
  for(const t of plan.tasks) if(want.has(t.r) && t.who === 'h' && t.from){
    const latest = dueOf(plan, t) - (t.dur || 5) * 60000;
    if(at(...t.from) > latest){ const day = dayOf(latest), s = Math.max(at(day, '07:00'), latest - 3600000); t.from = [day, hm(Math.floor(s / 300000) * 300000)]; t.day = t.from[0]; t.t = t.from[1]; }
  }
  return mine.filter(t => sched(plan, t) !== first[t.id]).length;
}
const fitDish = (plan, rk) => fitDishes(plan, [rk]);
/* When the food will be ready, as a time against dinner: dinner itself, or later by however late the latest dish is
   against its own serving time (dessert after dinner isn't late; a made-ahead dish only matters once it runs into dinner) */
function plannedFinish(plan){
  const dz = dinnerAt(plan); let late = 0;
  for(const t of plan.tasks){
    if(t.who !== 'mm' || t.optional || t.final || !plan.recipes[t.r]) continue;
    const goal = serveOf(plan, t.r).when === 'ahead' ? dz : serveTarget(plan, t.r);
    late = Math.max(late, endOf(plan, t) - goal);
  }
  return dz + late;
}
/* Change when a dish is served: its steps move with it (make-ahead prep included), then fit around the rest again */
function setServe(plan, rk, serve){
  const r = plan.recipes[rk]; if(!r) return;
  const before = serveTarget(plan, rk);
  const was = serveOf(plan, rk), next = Object.assign({}, was, serve);
  if(next.when === 'at' && !(next.at = serveAt(next.at))) return;
  const same = next.when === was.when && (next.when !== 'ahead' || next.ahead === was.ahead) && (next.when !== 'at' || String(next.at) === String(was.at));
  // the Assistant's pick stays on file; its reason shows only while it's the pick
  const ai = was.ai || (was.why && was.when !== 'at' ? {when: was.when, ahead: was.ahead, why: was.why} : null);
  r.serve = Object.assign({when: next.when}, next.when === 'ahead' ? {ahead: next.ahead} : {}, next.when === 'at' ? {at: next.at} : {},
    serve.why ? {why: serve.why} : same && was.why ? {why: was.why} : {},
    ai ? {ai: Object.assign({when: ai.when}, ai.when === 'ahead' ? {ahead: ai.ahead} : {}, ai.why ? {why: ai.why} : {})} : {});
  shiftDish(plan, rk, serveTarget(plan, rk) - before);
  fitDishes(plan, [rk]);
}
/* Move every step of a dish (and its helper jobs' windows) by `ms` */
function shiftDish(plan, rk, ms){
  if(ms) for(const t of plan.tasks) if(t.r === rk && !t.final){
    if(t.who === 'mm'){ const s = sched(plan, t) + ms; t.day = dayOf(s); t.t = hm(s); }
    else if(t.from){ const f = at(...t.from) + ms; t.from = [dayOf(f), hm(f)]; t.day = t.from[0]; t.t = t.from[1]; }
    if(t.due){ const d = at(...t.due) + ms; t.due = [dayOf(d), hm(d)]; }
  }
}

