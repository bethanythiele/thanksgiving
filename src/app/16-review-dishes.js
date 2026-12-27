/* ============ REVIEW NEW DISHES ============
   After a job is read, its dishes are added to a copy of the plan and timed together (fitDishes). Two steps:
   1. Designate steps as host or helper: every step of each dish, grouped by dish, with who does it filled in. Tap a step for its
      details. Skipped when the host said nobody is helping (plan.helpers === false).
   2. Check the schedule: each dish once, grouped by when it's served, with every step it has for the cook and when
      each one starts. When a dish is ready (hot at dinner, the Assistant's pick, or a time of the cook's own) and
      any step's start time can be changed right there; what waits for a step moves with it. */
async function openJobReview(jid){
  const j = S.jobs && S.jobs[jid]; if(!j || S.loadingReview) return;
  S.loadingReview = jid; render();
  const results = [];
  let libs = [];
  try{
    for(let i = 0; i < j.n; i++){
      if((j['d' + i] || {}).s !== 'done' || j.reviewed) continue;
      const s = await db.doc(`jobs/${jid}/results/${i}`).get();
      if(s.exists){ try{ results.push(JSON.parse(s.data().json)); }catch(e){} }
    }
    if(!j.reviewed) libs = await libSources(jobLib(j));
  }catch(e){ S.loadingReview = null; render(); toast('Couldn\'t open the dishes. Check your connection and try again.'); return; }
  S.loadingReview = null;
  if(!results.length && !libs.length){ render(); toast('Those dishes couldn\'t be opened. Try reading them again.'); return; }
  startBulkReview(results, libs, jid, !!j.own);
}
/* Dishes from the host's other events, with the plans they're in: from what Add dishes loaded, or fetched again */
async function libSources(list){
  const out = [];
  for(const x of list){
    const have = ((S.lib && S.lib.items) || []).find(y => y.eid === (x.e || x.eid) && y.key === (x.k || x.key));
    if(have){ out.push(have); continue; }
    try{
      const s = await rootDb.doc(`events/${x.e}/plan/current`).get(), p = s.exists && s.data().plan;
      if(p && validPlan(p) && p.recipes[x.k]) out.push({eid: x.e, key: x.k, name: p.recipes[x.k].name, plan: upgradeFormat(p) || p});
    }catch(e){}
  }
  return out;
}
// Every dish this time is one made before: straight to the review
function openLibReview(libs){ S.bulk = null; startBulkReview([], libs.filter(Boolean), null, false); }
function startBulkReview(results, libs, jid, own){
  let p = clone(S.plan);
  const keys = [], tight = [];
  for(const x of libs){ const c = copyRecipe(p, x.plan, x.key); p = c.plan; keys.push(c.recipeId); tight.push(...c.tight); }
  const read = results.map(r => addDishFromAI(p, r));
  fitDishes(p, read); keys.push(...read);
  S.draft = {kind: 'bulk', mode: 'new', plan: p, base: clone(S.plan), recipeIds: keys, jid, own, step: p.helpers === false ? 'when' : 'who', moved: {}, undo: null};
  S.rv = null; closeModal(); S.view = 'bulkReview'; render(); window.scrollTo(0, 0);
  if(tight.length) toast(tightText(tight));
}
const rvKeys = d => d.recipeIds.filter(k => d.plan.recipes[k]);
const andList = a => a.length < 3 ? a.join(' and ') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
const fmtWhen = ms => dayOf(ms) === 0 ? fmtTime(ms) : fmtDT(ms);
const myWord = () => isHost() ? 'Host' : 'You';
function renderBulkReview(){
  const d = S.draft, keys = rvKeys(d), two = d.plan.helpers !== false;
  if(!keys.length) return `<div class="wrap"><section class="card"><h1 class="ed-h">No dishes left</h1><p class="sub" style="margin:0">You deleted every dish from this review.</p>
    <div class="btns"><button class="btn primary" data-act="rvDiscard">Done</button></div></section></div>`;
  const who = d.step === 'who' && two;
  const title = who ? (isHost() ? 'Designate steps as host or helper' : 'Designate steps as yours or a helper\'s') : 'Check the schedule';
  const sub = who ? (isHost() ? 'Helper jobs show up for your helpers to pick up, and you can still do them yourself. Host steps stay on your list only.'
      : 'Helper jobs show up for helpers to pick up, and you can still do them yourself. Your steps stay on your list only.')
    : `Each dish, with when it's ready and when ${isHost() ? 'each host step' : 'each of your steps'} starts. Tap a start time to change it, or tap when a dish is ready.`;
  const body = who ? keys.map(k => whoCard(d, k)).join('') : whenGroups(d, keys);
  return `<div class="wrap review">${backLink('bulkReview')}
    <section class="card"><div class="card-h pg-h"><div class="pg-t"><h1 class="ed-h">${esc(title)}</h1>${two ? `<span class="pill neutral">Step ${who ? 1 : 2} of 2</span>` : ''}</div></div>
      <p class="sub" style="margin:0">${esc(sub)}</p></section>
    ${body}
  </div>${rvBar(d, keys, who, two)}`;
}
function rvBar(d, keys, who, two){
  const n = keys.length, mine = d.plan.tasks.filter(t => keys.includes(t.r) && !t.final), hj = mine.filter(t => t.who === 'h').length;
  const label = who ? `${dishCount(n)} · ${plural(mine.length - hj, isHost() ? 'host step' : 'step for you', isHost() ? 'host steps' : 'steps for you')}, ${plural(hj, 'helper job')}` : (isHost() ? 'Ready to add them?' : 'The host reviews new dishes before they join the plan.');
  const go = who ? `<button class="btn primary" data-act="rvNext">Next: check the schedule</button>`
    : `${two ? '<button class="btn ghost" data-act="rvBack">Back</button>' : ''}<button class="btn primary" data-act="rvAdd">${isHost() ? `Add ${dishCount(n)} to the plan` : `Send ${dishCount(n)} to the host`}</button>`;
  return `<div class="savebar"><div class="savebar-in"><span>${esc(label)}</span><div class="btns">${go}</div></div></div>`;
}

/* ---- step 1: host or helper */
function whoToggle(t, small){
  const name = esc(t.title);
  return `<div class="seg${small ? ' small' : ''} rv-who" role="group" aria-label="Who does ${name}"><button data-act="rvWho" data-id="${t.id}" data-v="mm" aria-pressed="${t.who === 'mm'}">${myWord()}</button><button data-act="rvWho" data-id="${t.id}" data-v="h" aria-pressed="${t.who === 'h'}">Helper</button></div>`;
}
function stepWhen(p, t){ return t.who === 'h' ? 'Needed by ' + fmtWhen(dueOf(p, t)) : fmtWhen(sched(p, t)); }
function whoCard(d, k){
  const p = d.plan, r = p.recipes[k], steps = p.tasks.filter(t => t.r === k && !t.final).sort(byListTime(p));
  return `<section class="card rv-dish" aria-labelledby="rvd-${k}">
    <div class="card-h"><h2 id="rvd-${k}">${esc(r.name)}</h2>${moreMenu([['ghost', 'rvDelDish', 'Delete this dish', IC.trash]], k)}</div>
    <ul class="rv-steps">${steps.map(t => `<li class="rv-step">
      <button class="rv-open" data-act="rvStep" data-id="${t.id}"><b>${esc(t.title)}</b><span class="sub">${esc(stepWhen(p, t))} · ${esc(dur(len(t) || t.dur || 0))}</span></button>
      ${whoToggle(t, true)}
    </li>`).join('') || '<li class="empty">No steps.</li>'}</ul>
  </section>`;
}
/* Switch a step between the host and helpers, keeping it tied to the step it's for */
function setWho(p, t, who){
  if(!t || who === t.who || t.final) return;
  if(who === 'h'){
    const next = p.tasks.filter(x => x.who === 'mm' && (x.needs || []).includes(t.id)).sort((a, b) => sched(p, a) - sched(p, b))[0];
    makeHelperJob(p, t);
    if(next && !t.for){ t.for = {id: next.id, before: Math.max(0, Math.round((sched(p, next) - dueOf(p, t)) / 60000))}; delete t.due; }
  } else {
    const tg = t.for && findTask(p, t.for.id), before = t.for ? t.for.before : 0;
    makeHostTask(p, t);
    if(tg && tg.who === 'mm' && tg.id !== t.id){ tg.needs = [...new Set([...(tg.needs || []), t.id])]; if(before > 0 && t.rest == null) t.rest = before; }
  }
}
function stepSheet(id){
  const d = S.draft, p = d.plan, t = findTask(p, id); if(!t) return '';
  const editing = S.rv && S.rv.editing === id;
  return `<div class="card-h dlg-h"><h2 id="dlg-h">${esc(t.title)}</h2>${xClose()}</div>
    <p class="sub" style="margin:0">${esc(recipeOf(p, t.r).short)} · ${esc(stepWhen(p, t))} · ${esc(dur(len(t) || t.dur || 0))}</p>
    ${d.plan.helpers === false ? '' : `<div class="rv-sheet-who"><span class="sub">Who does it</span>${whoToggle(t)}</div>`}
    ${editing ? `<label class="field" for="rv-lines">How to do it (one step per line)<textarea id="rv-lines" rows="8" data-autofocus>${lines(t.steps)}</textarea></label>`
      : (t.steps || []).length ? `<ol class="rv-lines">${t.steps.map(x => `<li>${esc(x)}</li>`).join('')}</ol>` : '<p class="empty">No instructions.</p>'}
    <div class="btns">${editing ? `<button class="btn primary" data-act="rvEditSave" data-id="${id}">Save</button><button class="btn ghost" data-act="rvEditCancel" data-id="${id}">Cancel</button>`
      : `<button class="btn" data-act="rvEdit" data-id="${id}">Edit the instructions</button><button class="btn ghost" data-act="rvDelStep" data-id="${id}">Delete this step</button>`}</div>`;
}
function openSheet(kind, html){
  const m = document.getElementById('modal');
  m.innerHTML = `<div class="scrim" data-act="scrim"><div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-h" data-kind="${kind}">${html}</div></div>`;
  const f = m.querySelector('[data-autofocus]') || m.querySelector('input,select,textarea,button'); if(f) f.focus();
}
function refreshSheet(kind, html){ const dlg = document.querySelector(`.dialog[data-kind="${kind}"]`); if(dlg){ dlg.innerHTML = html; const f = dlg.querySelector('[data-autofocus]'); if(f) f.focus(); } }
const sheetOpen = kind => !!document.querySelector(`.dialog[data-kind="${kind}"]`);
ACTS.rvStep = (el, id) => { S.rv = {sheet: 'step', id}; openSheet('rvStep', stepSheet(id)); };
ACTS.rvWho = (el, id, v) => { const d = S.draft; setWho(d.plan, findTask(d.plan, id), v); render(); if(sheetOpen('rvStep')) refreshSheet('rvStep', stepSheet(id)); };
ACTS.rvEdit = (el, id) => { S.rv = {sheet: 'step', id, editing: id}; refreshSheet('rvStep', stepSheet(id)); };
ACTS.rvEditCancel = (el, id) => { S.rv = {sheet: 'step', id}; refreshSheet('rvStep', stepSheet(id)); };
ACTS.rvEditSave = (el, id) => {
  const t = findTask(S.draft.plan, id), ta = document.getElementById('rv-lines');
  if(t && ta) t.steps = ta.value.split('\n').map(x => x.trim()).filter(Boolean);
  S.rv = {sheet: 'step', id}; refreshSheet('rvStep', stepSheet(id)); render();
};
ACTS.rvDelStep = (el, id) => {
  const p = S.draft.plan, t = findTask(p, id); if(!t) return;
  p.tasks = p.tasks.filter(x => x.id !== id);
  for(const x of p.tasks){
    if(x.needs) x.needs = x.needs.filter(n => n !== id);
    if(x.for && x.for.id === id){ const due = sched(p, t) - (x.for.before || 0) * 60000; x.due = [dayOf(due), hm(due)]; delete x.for; }
  }
  closeModal(); render(); toast('Step deleted.');
};
ACTS.rvDelDish = (el, id) => {
  const p = S.draft.plan, name = (p.recipes[id] || {}).name;
  delete p.recipes[id]; p.recipeOrder = p.recipeOrder.filter(k => k !== id); p.tasks = p.tasks.filter(t => t.r !== id);
  render(); toast(`${name || 'Dish'} deleted from this review.`);
};
ACTS.rvNext = () => { S.draft.step = 'when'; render(); window.scrollTo(0, 0); };
ACTS.rvBack = () => { S.draft.step = 'who'; render(); window.scrollTo(0, 0); };
ACTS.rvDiscard = () => { const d = S.draft; if(d && d.jid) dropJob(d.jid); S.draft = null; go(homeView(), true); };
ACTS.rvAdd = () => commitBulk();

/* ---- step 2: check the schedule */
function serveText(p, sv){
  return sv.when === 'hot' ? 'Hot at dinner' : sv.when === 'before' ? 'Before dinner' : sv.when === 'after' ? 'After dinner'
    : sv.when === 'at' ? 'Ready by ' + fmtWhen(at(sv.at[0], sv.at[1])) : 'Made ahead: ' + SERVE_AHEAD[sv.ahead].toLowerCase();
}
function serveLabel(p, k){ return serveText(p, serveOf(p, k)); }
// The Assistant's pick for a dish, when it's something other than hot at dinner
function serveSug(p, k){
  const s = serveOf(p, k), a = s.ai || (s.why && s.when !== 'at' ? {when: s.when, ahead: s.ahead, why: s.why} : null);
  return a && a.when !== 'hot' ? a : null;
}
const sameServe = (a, b) => a.when === b.when && (a.when !== 'ahead' || a.ahead === b.ahead);
// When a dish would be ready with another serving choice
function targetWith(p, k, sv){ return serveTarget(Object.assign({}, p, {recipes: Object.assign({}, p.recipes, {[k]: Object.assign({}, p.recipes[k], {serve: sv})})}), k); }
function whenGroups(d, keys){
  const p = d.plan, dz = dinnerAt(p), st = serveTimes(p);
  // a dish ready at a time the cook picked sits with the dishes made ahead, served at dinner, or after it
  const group = k => { const s = serveOf(p, k); if(s.when !== 'at') return s.when; const t = serveTarget(p, k); return t < dz ? 'ahead' : t > dz ? 'after' : 'hot'; };
  const groups = [['before', `Before dinner · ${fmtTime(dz - st.before * 60000)}`], ['hot', `Hot at dinner · ${fmtTime(dz)}`], ['ahead', 'Made ahead'], ['after', 'After dinner']];
  return groups.map(([w, label]) => { const ks = keys.filter(k => group(k) === w); return ks.length ? `<h2 class="rv-group">${esc(label)}</h2>${ks.map(k => whenCard(d, k)).join('')}` : ''; }).join('');
}
function whenCard(d, k){
  const p = d.plan, r = p.recipes[k], km = keyMap(p), s = serveOf(p, k);
  const host = p.tasks.filter(t => t.r === k && t.who === 'mm' && !t.final).sort((a, b) => sched(p, a) - sched(p, b));
  const ids = new Set(p.tasks.filter(t => t.r === k).map(t => t.id)), base = new Set(planIssues(d.base).map(i => i.text));
  const iss = planIssues(p).filter(i => !base.has(i.text) && i.ids.some(id => ids.has(id))).slice(0, 3);
  const goal = serveTarget(p, k), hj = p.tasks.filter(t => t.r === k && t.who === 'h').length;
  const row = t => { const when = fmtWhen(sched(p, t));
    return `<li class="rv-row"><div class="rv-st"><span class="rv-t">${esc(t.title)}</span>${km[t.id] ? `<span class="chip keychip" data-tip="${esc(KEY_TIP)}">${I_KEY}Key step<span class="sr">: ${esc(KEY_TIP)}</span></span>` : ''}${d.moved[t.id] ? '<span class="chip moved">Moved</span>' : ''}</div>
      <button class="rv-time" data-act="rvTime" data-id="${t.id}" aria-label="${esc(t.title)} starts ${esc(when)}. Change the start time">${I_CLOCK}<span>Starts <b class="tnum">${esc(when)}</b><span class="rv-dur"> · ${esc(dur(len(t)))}</span></span></button></li>`; };
  return `<section class="card rv-dish" aria-labelledby="rvw-${k}">
    <div class="card-h"><h3 id="rvw-${k}">${esc(r.name)}</h3><button class="chip rv-serve" data-act="rvServe" data-id="${k}" aria-label="When ${esc(r.name)} is ready: ${esc(serveLabel(p, k))}. Change">${esc(serveLabel(p, k))}<span aria-hidden="true"> ▾</span></button></div>
    ${s.why ? `<p class="sub rv-why">${esc(s.why)}</p>` : ''}
    ${iss.map(i => `<div class="alert ${i.lv}"><p>${esc(i.text)}</p></div>`).join('')}
    ${host.length ? `<h4 class="rv-sh">${isHost() ? 'Host steps' : 'Your steps'}</h4><ol class="rv-times">${host.map(row).join('')}</ol>`
      : `<p class="sub" style="margin:0">Every step of this dish is a helper job.</p>`}
    <div class="rv-foot"><span class="sub">${host.length ? `Ready ${esc(fmtWhen(Math.max(...host.map(t => endOf(p, t)))))}` : `Ready ${esc(fmtWhen(goal))}`}${hj ? ` · plus ${plural(hj, 'helper job')}` : ''}</span></div>
  </section>`;
}

/* When a dish is ready: hot at dinner, the Assistant's pick (when it picked something else), or a time of your own */
function serveSheet(k){
  const d = S.draft, p = d.plan, r = p.recipes[k], dz = dinnerAt(p), s = serveOf(p, k), sug = serveSug(p, k), cur = S.rv || {};
  const now = s.when === 'hot' ? 'hot' : sug && sameServe(s, sug) ? 'sug' : 'at', pick = cur.pick || now;
  const t0 = serveTarget(p, k), day = cur.day != null ? cur.day : s.at ? s.at[0] : Math.min(0, dayOf(t0)), tm = cur.t != null ? cur.t : s.at ? s.at[1] : hm(t0);
  const opt = (v, b, sub, more) => `<label class="rv-opt${pick === v ? ' on' : ''}"><input type="radio" name="rv-pick" value="${v}" ${pick === v ? 'checked' : ''}><span><b>${b}</b>${sub ? `<span>${sub}</span>` : ''}${more || ''}</span></label>`;
  return `<div class="card-h dlg-h"><h2 id="dlg-h">When ${esc(r.name)} is ready</h2>${xClose()}</div>
    <fieldset class="rv-opts"><legend class="sr-only">When it's ready</legend>
      ${opt('hot', 'Hot at dinner', esc(fmtTime(dz)))}
      ${sug ? opt('sug', esc(serveText(p, sug)), `The Assistant's pick · ready by ${esc(fmtWhen(targetWith(p, k, sug)))}${sug.why ? `. ${esc(sug.why)}` : ''}`) : ''}
      ${opt('at', 'A different time', pick === 'at' ? '' : 'Pick the day and time it should be ready')}
      ${pick === 'at' ? `<div class="fgrid rv-at"><label class="field">Day${daySelect('id="rvs-day"', day, p)}</label><label class="field">Ready by<input id="rvs-time" type="time" step="300" value="${esc(tm)}"></label></div>` : ''}
    </fieldset>
    <p class="sub" style="margin:0">Its steps move so it's ready then.</p>
    <div class="btns"><button class="btn primary" data-act="rvServeSave" data-id="${k}">Save</button><button class="btn ghost" data-act="close">Cancel</button></div>`;
}
ACTS.rvServe = (el, id) => { S.rv = {sheet: 'serve', id}; openSheet('rvServe', serveSheet(id)); };
ACTS.rvServeSave = (el, id) => {
  const d = S.draft, p = d.plan, s = serveOf(p, id), sug = serveSug(p, id), cur = S.rv || {};
  const dayEl = document.getElementById('rvs-day'), tEl = document.getElementById('rvs-time');
  const pick = cur.pick || (s.when === 'hot' ? 'hot' : sug && sameServe(s, sug) ? 'sug' : 'at');
  let next;
  if(pick === 'hot') next = {when: 'hot'};
  else if(pick === 'sug' && sug) next = Object.assign({when: sug.when}, sug.when === 'ahead' ? {ahead: sug.ahead} : {}, sug.why ? {why: sug.why} : {});
  else {
    const tm = validHM(tEl ? tEl.value : cur.t);
    if(!tm){ toast('Pick a time it should be ready.'); if(tEl) tEl.focus(); return; }
    next = {when: 'at', at: [Number(dayEl ? dayEl.value : cur.day), tm]};
  }
  const changed = next.when !== s.when || (next.when === 'ahead' && next.ahead !== s.ahead) || (next.when === 'at' && String(serveAt(next.at)) !== String(s.at));
  if(changed){
    keepUndo(d);
    const before = Object.fromEntries(p.tasks.map(t => [t.id, t.who === 'mm' ? sched(p, t) : 0]));
    setServe(p, id, next);
    for(const t of p.tasks) if(t.r === id && t.who === 'mm' && sched(p, t) !== before[t.id]) delete d.moved[t.id];
    closeModal(); render();
    const lb = serveLabel(p, id);
    toastUndo(`${p.recipes[id].short || 'Dish'} is now ${lb.charAt(0).toLowerCase() + lb.slice(1)}. Its steps moved to fit.`);
  } else closeModal();
  S.rv = null;
};
document.addEventListener('change', e => {
  const el = e.target;
  if(!S.rv || S.rv.sheet !== 'serve') return;
  if(el.name === 'rv-pick'){
    S.rv.pick = el.value;
    refreshSheet('rvServe', serveSheet(S.rv.id));
    const f = document.querySelector(el.value === 'at' ? '#rvs-time' : `input[name="rv-pick"][value="${el.value}"]`); if(f) f.focus();
  } else if(el.id === 'rvs-day' || el.id === 'rvs-time') S.rv[el.id === 'rvs-day' ? 'day' : 't'] = el.value;
});

/* Changing when a step starts. What waits for it moves with it; steps it waits for move earlier only if they must. */
function moveStep(p, id, ms){
  const t = findTask(p, id), delta = ms - sched(p, t); if(!t || !delta) return [];
  const mine = p.tasks.filter(x => x.r === t.r && x.who === 'mm' && !x.final), by = Object.fromEntries(mine.map(x => [x.id, x])), kids = {};
  for(const x of mine) for(const n of x.needs || []) if(by[n]) (kids[n] = kids[n] || []).push(x);
  const moved = new Set(), shift = (x, dl) => { const s = sched(p, x) + dl; x.day = dayOf(s); x.t = hm(s); moved.add(x.id); };
  const after = new Set(), walk = x => { if(after.has(x.id)) return; after.add(x.id); for(const k of kids[x.id] || []) walk(k); };
  walk(t);
  for(const x of mine) if(after.has(x.id)) shift(x, delta);
  const back = x => {
    for(const n of x.needs || []){
      const pr = by[n]; if(!pr || after.has(pr.id)) continue;
      const late = endOf(p, pr) + (pr.rest || 0) * 60000 - sched(p, x);
      if(late > 0){ shift(pr, -Math.ceil(late / 300000) * 300000); back(pr); }
    }
  };
  if(delta < 0) for(const x of mine) if(after.has(x.id)) back(x);
  relaxHelpers(p);
  return [...moved];
}
function tryTime(d, id){
  const cur = S.rv || {}, p = clone(d.plan), t = findTask(p, id), tm = validHM(cur.t);
  if(!t || !tm) return null;
  const before = Object.fromEntries(p.tasks.map(x => [x.id, x.who === 'mm' ? sched(p, x) : 0]));
  const moved = moveStep(p, id, at(dayNum(cur.day), tm));
  const rk = t.r, steps = p.tasks.filter(x => x.r === rk && x.who === 'mm' && !x.final && !x.optional);
  const end = Math.max(...steps.map(x => endOf(p, x))), goal = serveTarget(p, rk);
  const others = p.tasks.filter(x => x.who === 'mm' && !x.final && x.r !== rk).map(x => ({t: x, s: sched(p, x), e: endOf(p, x)}));
  const clash = new Set();
  for(const mid of moved){
    const x = findTask(p, mid), s = sched(p, x), e = endOf(p, x);
    if(!fitClash(p, x, others)) continue;
    const over = others.filter(o => o.s < e && s < o.e), hit = over.filter(o => fitClash(p, x, [o]));
    (hit.length ? hit : over).forEach(o => clash.add(o.t.r));
  }
  return {p, moved, before, end, goal, clash: [...clash]};
}
function timeSheet(id){
  const d = S.draft, p = d.plan, t = findTask(p, id); if(!t) return '';
  const cur = S.rv, r = tryTime(d, id);
  let pv = '<p class="empty">Pick a time.</p>';
  if(r){
    const others = r.moved.filter(x => x !== id).map(x => findTask(r.p, x));
    const late = r.end - r.goal, s = serveOf(p, t.r).when;
    const word = s === 'hot' ? `dinner at ${fmtTime(r.goal)}` : `${recipeOf(p, t.r).short} is meant to be ready (${fmtWhen(r.goal)})`;
    pv = `${others.length ? `<p class="rv-pv-h">These move with it</p><ul class="rv-pv">${others.map(x => `<li><span>${esc(x.title)}</span><span class="tnum">${esc(fmtWhen(r.before[x.id]))} → ${esc(fmtWhen(sched(r.p, x)))}</span></li>`).join('')}</ul>` : ''}
      ${late > 0 ? `<div class="alert warn"><p>Ready ${esc(fmtWhen(r.end))}, ${esc(dur(late / 60000))} after ${esc(word)}.</p></div>` : `<p class="rv-ok"><span class="pill good">Still ready by ${esc(fmtWhen(r.goal))}</span></p>`}
      ${r.clash.length ? `<div class="alert crit"><p>That clashes with ${esc(andList(r.clash.map(k => recipeOf(p, k).short)))}: they need the same oven, burners, tools or hands then.</p></div>
        <div class="btns rv-clash">${r.clash.slice(0, 2).map(k => `<button class="btn small" data-act="rvMakeRoom" data-id="${id}" data-v="${k}">Move ${esc(recipeOf(p, k).short)} instead</button>`).join('')}<button class="btn small ghost" data-act="rvPickAgain">Pick another time</button></div>` : ''}`;
  }
  return `<div class="card-h dlg-h"><h2 id="dlg-h">Change the time</h2>${xClose()}</div>
    <p class="sub" style="margin:0"><b>${esc(t.title)}</b> · ${esc(recipeOf(p, t.r).short)}</p>
    <div class="fgrid"><label class="field">Day${daySelect('id="rvt-day"', cur.day, p)}</label><label class="field">Starts at<input id="rvt-time" type="time" step="300" value="${esc(cur.t)}"></label></div>
    <div id="rvt-preview" aria-live="polite">${pv}</div>
    <div class="btns"><button class="btn primary" data-act="rvTimeSave" data-id="${id}" ${r ? '' : 'disabled'}>Save</button><button class="btn ghost" data-act="close">Cancel</button></div>`;
}
ACTS.rvTime = (el, id) => { const t = findTask(S.draft.plan, id); S.rv = {sheet: 'time', id, day: dayNum(t.day), t: t.t}; openSheet('rvTime', timeSheet(id)); };
ACTS.rvPickAgain = () => { const f = document.getElementById('rvt-time'); if(f) f.focus(); };
function previewTime(){ const pv = document.getElementById('rvt-preview'); if(!pv || !S.rv) return; const tmp = document.createElement('div'); tmp.innerHTML = timeSheet(S.rv.id); const n = tmp.querySelector('#rvt-preview'); if(n) pv.innerHTML = n.innerHTML; const sv = document.querySelector('.dialog[data-kind="rvTime"] [data-act="rvTimeSave"]'), ns = tmp.querySelector('[data-act="rvTimeSave"]'); if(sv && ns) sv.disabled = ns.disabled; }
document.addEventListener('input', e => {
  const el = e.target;
  if((el.id === 'rvt-time' || el.id === 'rvt-day') && S.rv && S.rv.sheet === 'time'){ S.rv[el.id === 'rvt-time' ? 't' : 'day'] = el.value; previewTime(); }
});
document.addEventListener('change', e => {
  const el = e.target;
  if(el.id === 'rvt-day' && S.rv && S.rv.sheet === 'time'){ S.rv.day = el.value; previewTime(); }
});
function keepUndo(d){ d.undo = {plan: clone(d.plan), moved: Object.assign({}, d.moved)}; }
function applyTry(d, r, extra){
  keepUndo(d);
  d.plan = r.p;
  for(const id of [...r.moved, ...(extra || [])]) d.moved[id] = true;
}
ACTS.rvTimeSave = (el, id) => {
  const d = S.draft, r = tryTime(d, id); if(!r) return;
  applyTry(d, r); S.rv = null; closeModal(); render();
  toastUndo(r.moved.length > 1 ? `Moved ${plural(r.moved.length, 'step')}.` : 'Moved.');
};
ACTS.rvMakeRoom = (el, id, v) => {
  const d = S.draft, r = tryTime(d, id); if(!r) return;
  const before = Object.fromEntries(r.p.tasks.map(x => [x.id, x.who === 'mm' ? sched(r.p, x) : 0]));
  fitDishes(r.p, [v]);
  const also = r.p.tasks.filter(x => x.r === v && x.who === 'mm' && sched(r.p, x) !== before[x.id]).map(x => x.id);
  applyTry(d, r, also); S.rv = null; closeModal(); render();
  toastUndo(`Moved. ${recipeOf(d.plan, v).short} moved to make room.`);
};
function toastUndo(msg){
  const el = document.getElementById('toast');
  el.innerHTML = `<div class="toast" role="status">${esc(msg)} <button class="toast-act" data-act="rvUndo">Undo</button></div>`;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.innerHTML = ''; }, 8000);
}
ACTS.rvUndo = () => {
  const d = S.draft; if(!d || d.kind !== 'bulk' || !d.undo) return;
  d.plan = d.undo.plan; d.moved = d.undo.moved; d.undo = null;
  document.getElementById('toast').innerHTML = ''; render(); toast('Undone.');
};

/* ---- adding them: hosts put them in the plan; guests send each one to the host */
function commitBulk(){
  const d = S.draft; if(!d || d.kind !== 'bulk') return;
  const keys = rvKeys(d), n = keys.length;
  if(!n){ ACTS.rvDiscard(); return; }
  if(!isHost()){
    for(const k of keys){
      const id = rid('s-'), sub = {recipeId: k, recipe: d.plan.recipes[k], tasks: d.plan.tasks.filter(t => t.r === k), by: S.key, own: !!d.own, at: Date.now()};
      S.subs[id] = sub; persist('submissions/' + id, sub);
    }
    if(d.own) becomeOwner();
    finishJob(d.jid); S.draft = null;
    toast(n === 1 ? 'Sent to the host. It joins the plan once they accept it.' : `Sent ${n} dishes to the host. They join the plan once the host accepts them.`);
    go(homeView(), true); return;
  }
  const merged = rebaseDraft(d.base, d.plan, S.plan);
  savePlan(clone(merged.plan));
  finishJob(d.jid); S.draft = null;
  toast(`Added ${dishCount(n)} to the plan.` + (merged.clashes.length ? ' Someone else changed the plan meanwhile; both changes were kept.' : ''));
  go('dashboard', true);
}
/* Done with a job: gone, unless some of its dishes couldn't be read (those stay on the dashboard to fix) */
function finishJob(jid){
  const j = S.jobs && S.jobs[jid]; if(!jid) return;
  if(j && jobCounts(j).failed){ db.doc('jobs/' + jid).update({reviewed: true}).catch(() => {}); j.reviewed = true; }
  else dropJob(jid);
}

/* ---- the event switcher in the top bar */
ACTS.evMenu = (el, id, v, e) => {
  const pop = el.nextElementSibling, opening = pop.hidden;
  closeMenus();
  if(opening){ pop.innerHTML = evMenuItems(); pop.hidden = false; el.setAttribute('aria-expanded', 'true'); if(e && e.detail === 0){ const f = pop.querySelector('[role=menuitem]'); if(f) f.focus(); } loadMyEvents(); }
};
ACTS.evMenuClose = () => closeMenus();
