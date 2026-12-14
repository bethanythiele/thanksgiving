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
const KEY_TIP = 'Key steps keep dinner on time. If this one runs late, the oven schedule or dinner gets pushed back.';
const KEY_RULE = `A "key" step is one where running late would push back dinner or the oven schedule: anything that goes in the oven; a step an oven step can't start without (preheating or changing the oven temperature, slicing or assembling what goes in); long stovetop or Instant Pot cooking the meal depends on, like getting the potatoes boiling; and the last steps right before serving. Chopping, peeling, measuring, setting out and other prep are never key. Mark key steps with "key": true.`;
function keyMap(plan){
  if(KEYC && KEYC.plan === plan) return KEYC.map;
  const M = 60000, live = plan.tasks.filter(t => !t.final), deps = {}, dz = dinnerAt(plan), memo = {};
  for(const y of live) for(const id of [...(y.needs || []), ...(y.after ? [y.after.id] : [])]) (deps[id] = deps[id] || []).push(y);
  const toolHeat = new Set([BURNER, ...(plan.kitchen.tools || []).filter(x => /instant|pressure|air ?fryer|griddle|slow cook|grill|fryer|rice cooker|toaster/i.test(x.name) || /^(ip|airfryer)$/i.test(x.id)).map(x => x.id)]);
  const latestEnd = t => { if(memo[t.id] != null) return memo[t.id]; memo[t.id] = dz; let v = dz; for(const y of deps[t.id] || []) if(y.who === 'mm' && !y.optional) v = Math.min(v, latestEnd(y) - len(y)*M); return memo[t.id] = v; };
  const map = {};
  for(const t of live){
    if(t.key === true || t.key === false){ map[t.id] = t.key; continue; }
    if(t.optional){ map[t.id] = false; continue; }
    const end = at(t.day, t.t) + len(t)*M, slack = latestEnd(t) - end;
    const gatesOven = (deps[t.id] || []).some(y => y.oven);
    const heat = Object.entries(t.uses || {}).some(([k,q]) => q > 0 && toolHeat.has(k));
    map[t.id] = !!(t.oven || gatesOven || (t.who === 'mm' && dayNum(t.day) === 0 && slack <= 10*M) || (t.who === 'mm' && heat && len(t) >= 15 && slack <= 60*M));
  }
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
   suggested start; for helper jobs that are claimed or done, their deadline */
function listTime(plan, t){
  if(t.who !== 'h') return sched(plan, t, true);
  const q = !isDone(t) && !prog(t.id).assignee ? helperQueue(plan)[t.id] : null;
  return q ? q.start : dueOf(plan, t) - 1;
}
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
  for(const x of iv) if(!x.t.optional && x.e > dz) add('warn', `"${x.t.title}" finishes at ${fmtDT(x.e)}, after dinner at ${fmtTime(dz)}.`, [x.t.id]);
  for(const t of plan.tasks.filter(t => t.who === 'h')){
    const d = dueOf(plan, t), f = t.from ? at(...t.from) : null;
    if(f && f + (t.dur||0)*60000 > d) add('warn', `Helper job "${t.title}" can't start until ${fmtDT(f)} but is needed by ${fmtDT(d)}.`, [t.id]);
  }
  return out;
}
/* ============ FITTING A NEW DISH IN ============
   The Assistant decides a dish's steps, how long they take and what waits for what. The clock math happens here:
   the dish's cook steps are placed one at a time, from the last one back, each as close to the Assistant's time as
   it can be without a clash with the rest of the plan (burners, pots and tools, oven space and temperature),
   finished before anything that waits for it starts, and done by dinner. Only the new dish moves; the rest of the
   plan stays put. A step with no clash-free time left on its day keeps the latest time that still fits what waits
   for it, so the review shows that clash (and offers the Assistant's help). Returns how many steps moved. */
const FIT_EARLIEST = '06:00', FIT_GRID = 5 * 60000;
function fitClash(plan, t, set){
  const s = sched(plan, t), e = s + len(t) * 60000;
  const over = set.filter(x => x.s < e && s < x.e);
  if(!over.length) return false;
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
function fitDish(plan, rk){
  const mine = plan.tasks.filter(t => t.r === rk && t.who === 'mm' && !t.final);
  if(!mine.length) return 0;
  const ids = new Set(mine.map(t => t.id)), by = Object.fromEntries(mine.map(t => [t.id, t]));
  const kids = {};
  for(const t of mine) for(const n of t.needs || []) if(by[n]) (kids[n] = kids[n] || []).push(t);
  const order = [], seen = new Set();   // every step after all the steps that wait for it
  const visit = t => { if(seen.has(t.id)) return; seen.add(t.id); for(const k of kids[t.id] || []) visit(k); order.push(t); };
  for(const t of mine) visit(t);
  const set = plan.tasks.filter(t => !ids.has(t.id) && t.who === 'mm' && !t.final).map(t => ({t, s: sched(plan, t), e: endOf(plan, t)}));
  const dz = dinnerAt(plan), place = (t, ms) => { t.day = dayOf(ms); t.t = hm(ms); };
  let moved = 0;
  for(const t of order){
    const want = sched(plan, t), dur = len(t) * 60000;
    let latestEnd = Infinity;
    for(const k of kids[t.id] || []) latestEnd = Math.min(latestEnd, sched(plan, k));
    if(dayNum(t.day) === 0 && !t.optional) latestEnd = Math.min(latestEnd, dz);
    let start = Math.min(want, Math.floor((latestEnd - dur) / FIT_GRID) * FIT_GRID);
    place(t, start);
    const floor = at(dayNum(t.day), FIT_EARLIEST);
    for(let m = start; m >= floor; m -= FIT_GRID){ place(t, m); if(!fitClash(plan, t, set)){ start = m; break; } }
    place(t, start);
    if(sched(plan, t) !== want) moved++;
    set.push({t, s: sched(plan, t), e: endOf(plan, t)});
  }
  return moved;
}
function plannedFinish(plan){
  let m = dinnerAt(plan);
  for(const t of plan.tasks) if(t.who === 'mm' && dayNum(t.day) === 0 && !t.optional && !t.final) m = Math.max(m, endOf(plan, t));
  return m;
}

