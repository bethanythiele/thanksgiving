/* ============ LIVE ANALYSIS ============ */
function progress(filter){
  let total = 0, done = 0, n = 0, nd = 0;
  for(const t of S.plan.tasks){
    if(t.optional || (filter && !filter(t))) continue;
    total += weight(t); n++;
    if(isDone(t)){ done += weight(t); nd++; }
  }
  return {pct: total ? Math.round(done/total*100) : 0, n, nd};
}
function projection(){
  const plan = S.plan, nowMs = now(), dz = dinnerAt(plan);
  let slip = 0;
  for(const t of plan.tasks){
    if(dayNum(t.day) !== 0 || t.who !== 'mm' || t.optional || t.final || isDone(t)) continue;
    const sc = sched(plan, t, true); if(sc < dz - 150*60000) continue;
    const s = prog(t.id); let late = 0;
    if(t.oven && s.inOvenAt) late = s.inOvenAt - sc;
    else if(s.startedAt) late = s.startedAt - sc;
    else if(sc < nowMs) late = nowMs - sc;
    slip = Math.max(slip, late);
  }
  const slipMin = Math.max(0, mins(slip));
  const eta = Math.max(plannedFinish(plan), dz + slipMin*60000);
  return {slipMin: mins(eta - dz), eta, allDone: plan.tasks.every(t => t.optional || isDone(t))};
}
function ovenState(){
  const items = S.plan.tasks.filter(inOven);
  return {items, temps:[...new Set(items.map(t => t.oven.temp))], slots: items.reduce((a,t) => a + (t.oven.slots||1), 0)};
}
function nextOvenTask(){ return S.plan.tasks.filter(t => t.oven && t.who==='mm' && !isDone(t) && !inOven(t)).sort((a,b) => sched(S.plan,a,true) - sched(S.plan,b,true))[0]; }
function liveAlerts(f){
  const plan = S.plan, out = [], nowMs = now(), ov = ovenState(), spots = plan.kitchen.ovenSpots;
  const mine = f || (() => true);
  const short = t => recipeOf(plan, t.r).short;
  if(ov.temps.length > 1) out.push({lv:'crit', text:`The oven has food needing different temperatures: ${ov.items.map(t => `${short(t)} at ${t.oven.temp}°F`).join(', ')}.`});
  if(ov.slots > spots) out.push({lv:'crit', text:`The oven is over capacity: ${ov.slots} spaces in use, room for ${spots}.`});
  for(const t of ov.items.filter(mine)){
    const s = prog(t.id), el = mins(nowMs - s.inOvenAt);
    if(t.oven.mid && el >= t.oven.mid.at && !s.midDone) out.push({lv:'warn', text:`${t.oven.mid.label} (${el} min in).`, act:'mid', id:t.id, btn:'Done'});
    if(el >= t.oven.max) out.push({lv:'crit', text:`Check the ${short(t).toLowerCase()} now: ${dur(el)} in the oven, recipe max is ${dur(t.oven.max)}.`, act:'out', id:t.id, btn:'It\'s out'});
    else if(el >= t.oven.min) out.push({lv:'warn', text:`${t.title} could be ready (${dur(el)} in). ${t.oven.check || ''}`, act:'out', id:t.id, btn:'It\'s out'});
  }
  const nx = nextOvenTask();
  if(nx && mine(nx) && sched(plan,nx,true) - nowMs <= 10*60000){
    if(ov.items.length && !ov.temps.includes(nx.oven.temp)) out.push({lv:'warn', text:`"${nx.title}" needs ${nx.oven.temp}°F at ${fmtTime(sched(plan,nx,true))}, but the oven still has ${ov.items.map(t=>short(t).toLowerCase()).join(' and ')} at ${ov.temps.join('/')}°F.`});
    const free = Math.max(0, spots - ov.slots);
    if(ov.slots + (nx.oven.slots||1) > spots) out.push({lv:'warn', text:`"${nx.title}" needs ${nx.oven.slots} oven space${nx.oven.slots>1?'s':''} at ${fmtTime(sched(plan,nx,true))}. ${free===0 ? 'None are free yet' : 'Only '+free+' '+(free===1?'is':'are')+' free'}, so something has to come out first.`});
  }
  const tm = toolMap(plan), seen = new Set();
  for(const p of plan.tasks){
    if(p.who !== 'mm' || isDone(p) || active(p) || !p.uses || !mine(p)) continue;
    const ps = sched(plan, p, true);
    if(ps - nowMs > 10*60000 || nowMs - ps > 3*3600000) continue;
    for(const [k, need] of Object.entries(p.uses)){
      if(!need || !tm[k]) continue;
      const holders = plan.tasks.filter(o => o !== p && (o.uses||{})[k] && started(o));
      const used = holders.reduce((n,o) => n + o.uses[k], 0);
      if(holders.length && used + need > tm[k].count && !seen.has(k)){
        seen.add(k);
        out.push({lv:'warn', text: k === BURNER ? `Every burner is in use (${holders.slice(0,2).map(o => `"${o.title}"`).join(', ')}${holders.length > 2 ? ' and more' : ''}). "${p.title}" needs ${need === 1 ? 'one' : need} at ${fmtTime(ps)}.` : `${tm[k].name} is still in use for "${holders[0].title}" (started ${fmtTime(prog(holders[0].id).startedAt)}). "${p.title}" needs it at ${fmtTime(ps)}.`});
      }
    }
  }
  const late = plan.tasks.filter(t => t.who==='mm' && mine(t) && !t.optional && !t.final && !isDone(t) && !active(t) && nowMs - sched(plan,t,true) > 10*60000).sort((a,b)=>sched(plan,a,true)-sched(plan,b,true));
  if(late.length) out.push({lv:'warn', text:`Running behind: "${late[0].title}" was planned for ${fmtRel(sched(plan,late[0],true))}${late.length>1 ? ` (+${late.length-1} more late)` : ''}.`});
  const risky = plan.tasks.filter(t => t.who==='h' && mine(t) && !isDone(t) && dueOf(plan,t) - nowMs <= 20*60000 && nowMs - dueOf(plan,t) < 2*3600000).sort((a,b)=>dueOf(plan,a)-dueOf(plan,b));
  for(const t of risky.slice(0,3)){
    const a = prog(t.id).assignee, d = dueOf(plan,t);
    const when = d < nowMs ? `was needed by ${fmtTime(d)}` : `is needed by ${fmtTime(d)}`;
    out.push({lv: d < nowMs ? 'warn' : 'info', text: a ? `"${t.title}" (${personName(a)}) ${when}.` : `Nobody has claimed "${t.title}". It ${when}.`});
  }
  if(risky.length > 3) out.push({lv:'info', text:`${risky.length-3} more helper jobs are due soon.`});
  const subsN = f ? 0 : Object.keys(S.subs).length;
  if(subsN){ const [sid, sx] = Object.entries(S.subs)[0]; out.push({lv:'info', text: subsN > 1 ? `${subsN} new dishes are waiting for your review.` : `${personName(sx.by)} added "${sx.recipe.name}". It's waiting for your review.`, act:'reviewSub', id:sid, btn:'Review'}); }
  const issues = f ? [] : planIssues(plan);
  if(issues.length) out.push({lv:'info', text:`Your schedule has ${issues.length} conflict${issues.length>1?'s':''} to sort out.`, act:'go', v:'schedule', btn:'Review'});
  const order = {crit:0, warn:1, info:2};
  return out.sort((a,b) => order[a.lv]-order[b.lv]);
}

/* ============ PERSISTENCE ============ */
const queues = {};
function saveTask(id, patch){
  const next = Object.assign({}, prog(id), patch, {by: S.key || null, at: Date.now()});
  S.tasks[id] = next; persist('tasks/' + id, next); render();
}
function savePerson(key, data){ S.people[key] = Object.assign({}, S.people[key], data); persist('people/' + key, S.people[key]); }
/* The event list shows each event's name and date, so a host's change to them is copied to the event */
function syncEvent(plan){
  if(!S.eid || !S.hostUser || !S.event || !rootDb || !plan) return;
  const name = plan.name || S.event.name, date = plan.date || S.event.date;
  if(name === S.event.name && date === S.event.date) return;
  S.event = Object.assign({}, S.event, {name, date});
  rootDb.doc('events/' + S.eid).set(S.event).catch(() => {});
}
function savePlan(plan){ if(S.tooNew) return; const ud = upgradeDays(plan); if(ud) plan = ud; if(plan) plan.fmt = PLAN_FMT; if(plan && !plan.tz && isHost()) plan.tz = DEVICE_TZ; if(plan && plan.kitchen && plan.kitchen.burners != null) for(const t of plan.tasks || []) if(t.uses) t.uses = normUses(plan, t.uses); S.plan = plan; persist('plan/current', {plan, at: Date.now(), by: S.key}); syncEvent(plan); render(); }
function persist(path, data){
  if(S.tooNew && path === 'plan/current') return;
  if(!db){ lsSet('tg-local2', {tasks:S.tasks, people:S.people, plan:S.plan}); lsSet('tg-subs', S.subs); return; }
  const q = queues[path] || (queues[path] = {busy:false, next:null});
  q.next = JSON.parse(JSON.stringify(data)); if(!q.busy) drain(path);
}
async function drain(path){
  const q = queues[path]; q.busy = true;
  while(q.next){
    const data = q.next; q.next = null;
    try{ await db.doc(path).set(data); if(path !== 'meta/rev') bumpRev(); }
    catch(e){
      const code = e && e.code;
      if(path === 'meta/rev'){ if(code === 'permission-denied') LIVE.off = true; }
      else if(code === 'invalid_argument' || code === 'permission-denied'){ S.conn = 'readonly'; render(); }
      else if(code === 'unavailable'){ await new Promise(r => setTimeout(r, 600 + Math.random()*900)); try{ await db.doc(path).set(data); }catch(e2){ toast('That change didn\'t save. Check your connection and try again.'); } }
      else if(code === 'quota_exceeded'){ toast('The shared plan is full and couldn\'t save that change.'); }
      else toast('That change didn\'t save. Try again.');
    }
  }
  q.busy = false;
}

