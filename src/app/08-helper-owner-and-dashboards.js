/* ============ HELPER VIEW ============ */
function startBadge(plan, t, mode){
  const from = fromOf(plan, t);
  if(from > now() && !prog(t.id).done) return `<div class="startbadge later">${I_CLOCK}<b>Can start ${esc(fmtRel(from))}</b></div>`;
  if(mode && mode !== 'open') return '';
  const q = helperQueue(plan)[t.id]; if(!q) return '';
  if(startsNow(q.start)) return `<div class="startbadge go">${I_CLOCK}<b>Start now</b>${q.tight ? '<span> · it\'s getting tight</span>' : ''}</div>`;
  if(fromOf(plan, t) <= now()) return `<div class="startbadge">${I_CLOCK}<b>Ready now</b><span> · suggested start ${esc(fmtTime(q.start))}</span></div>`;
  return '';
}
/* A helper doesn't need to know which dish a prep job is for; someone making dishes does */
const jobDish = t => effRole() === 'h' ? '' : `<span class="chip" style="--h:${hueOf(S.plan,t.r)}">${esc(recipeOf(S.plan,t.r).short)}</span>`;
/* Card order: what it is, when to start, when it's needed, then the instructions toggle with the steps right under it */
function jobCard(t, mode){
  const plan = S.plan, s = prog(t.id), due = dueOf(plan,t), from = fromOf(plan,t), nowMs = now();
  const open = mode === 'mine' ? !S.collapsed.has(t.id) : S.expanded.has(t.id);
  let btns = '';
  if(mode === 'mine') btns = `<button class="btn primary" data-act="toggle" data-id="${t.id}">Mark done</button>`;
  else if(mode === 'done') btns = `<button class="btn small ghost" data-act="toggle" data-id="${t.id}">Undo</button>`;
  else btns = `<button class="btn primary" data-act="claim" data-id="${t.id}">I'll do it</button>`;
  return `<div class="job${mode==='mine'?' mine':''}${mode==='done'?' done':''}">
    <div class="trow"><div class="tmeta">${jobDish(t)}<span class="chip">about ${t.dur} min</span></div>${mode === 'mine' ? moreMenu([['ghost', 'release', 'Give it back', IC.giveBack]], t.id) : ''}</div>
    <h3>${esc(t.title)}</h3>
    ${mode==='done' ? '' : startBadge(plan, t, mode)}
    ${mode==='done' ? `<div class="sub">Done ${s.doneAt ? esc(fmtRel(s.doneAt)) : ''}</div>` : neededBy(due, false)}
    ${mode==='done' ? '' : viLink(t.id, open, mode==='mine')}
    ${open && mode!=='done' ? `${prepBlock(plan, t)}<ol>${t.steps.map(x=>`<li>${esc(x)}</li>`).join('')}</ol>${prepForNote(plan, t)}${t.notes&&t.notes.length?`<div class="note"><ul>${t.notes.map(n=>`<li>${esc(n)}</li>`).join('')}</ul></div>`:''}` : ''}
    <div class="btns">${btns}</div>
  </div>`;
}
function renderHelper(){
  const plan = S.plan, me = S.key, nowMs = now();
  const hj = plan.tasks.filter(t => t.who==='h');
  const mine = hj.filter(t => prog(t.id).assignee === me);
  const doing = mine.filter(t => !isDone(t)).sort((a,b)=>dueOf(plan,a)-dueOf(plan,b));
  const did = hj.filter(t => isDone(t) && (prog(t.id).assignee === me || prog(t.id).doneBy === me));
  const open = hj.filter(t => !isDone(t) && !prog(t.id).assignee && !offerOf(t));
  const ready = open.filter(t => fromOf(plan,t) <= nowMs + 30*60000).sort((a,b)=>listTime(plan,a)-listTime(plan,b) || dueOf(plan,a)-dueOf(plan,b));
  const later = open.filter(t => fromOf(plan,t) > nowMs + 30*60000).sort((a,b)=>fromOf(plan,a)-fromOf(plan,b));
  const taken = hj.filter(t => !isDone(t) && ((prog(t.id).assignee && prog(t.id).assignee !== me) || ((offerOf(t) || {}).to && offerOf(t).to !== me))).sort((a,b)=>dueOf(plan,a)-dueOf(plan,b));
  const who = k => { const p = S.people[k]; return esc(personName(k)) + (p && roleOf(p) === 'host' ? ' (host)' : ''); };
  const takenHtml = taken.length ? `<section class="card" aria-labelledby="tk-h"><div class="card-h"><h2 id="tk-h">Already taken</h2><span class="sub">${taken.length}</span></div>
      <p class="sub" style="margin:0">Someone's already on these, so you don't need to pick them up.</p>
      <ul class="taken">${taken.map(t => { const k = prog(t.id).assignee || offerOf(t).to; return `<li><span class="avatar sm" style="background:${colorFor(k)}" aria-hidden="true">${esc((personName(k)||'?').slice(0,1).toUpperCase())}</span><div><b>${esc(t.title)}</b><div class="sub">${prog(t.id).assignee ? who(prog(t.id).assignee) + ' is doing this' : esc(personName(offerOf(t).by)) + ' asked ' + who(offerOf(t).to) + ' · waiting'} · ${esc(dueLabel(plan,t))}</div></div></li>`; }).join('')}</ul></section>` : '';
  return `<div class="wrap">
    ${jobsCard()}${offersCard()}
    <section class="card" aria-labelledby="mine-h"><div class="card-h"><h2 id="mine-h">Your jobs</h2><span class="sub">${doing.length} to do · ${did.length} done</span></div>
      <p class="sub" style="margin:0">Pick a prep job, follow the steps, and tap Mark done when you finish. ${esc(hostFirst())} handles the oven and the seasoning.</p>
      ${doing.length ? doing.map(t=>jobCard(t,'mine')).join('') : '<p class="empty">You haven\'t picked a job yet. Choose one below.</p>'}</section>
    <section class="card" aria-labelledby="open-h"><div class="card-h"><h2 id="open-h">Open jobs</h2><span class="sub">${open.length} open</span></div>
      <div class="group-h">Ready now</div>
      ${ready.length ? `<div class="joblist">${ready.map(t=>jobCard(t,'open')).join('')}</div>` : `<p class="empty">${later.length ? 'Nothing needs doing right this minute. You can claim a job that opens later.' : S.plan.tasks.some(t => t.who === 'h') ? 'Every job is claimed or done. Thank you!' : `No jobs yet. They show up here when ${esc(hostFirst())} adds them.`}</p>`}
      ${later.length ? `<div class="group-h">Coming up</div><div class="joblist">${later.map(t=>jobCard(t,'open')).join('')}</div>` : ''}
    </section>
    ${takenHtml}
    ${did.length ? `<section class="card"><h2>Finished</h2>${did.map(t=>jobCard(t,'done')).join('')}</section>` : ''}
  </div>`;
}

/* ============ ASKING SOMEONE TO DO A JOB ============
   The host can ask a particular person to do a helper job. It isn't theirs until they accept:
   the request sits on the job (offer: {to, by, at}) and shows at the top of their screen with Accept / No thanks. */
function canBeAsked(){ return Object.entries(S.people).filter(([k,p]) => roleOf(p) !== 'host' && k !== S.key); }
function offerOf(t){ const s = prog(t.id); return !isDone(t) && !s.assignee && s.offer && s.offer.to ? s.offer : null; }
function busyText(k){
  const n = S.plan.tasks.filter(t => t.who === 'h' && !isDone(t) && prog(t.id).assignee === k).length;
  return n ? `On ${n} job${n > 1 ? 's' : ''}` : 'Free right now';
}
function offersCard(){
  const plan = S.plan, mine = plan.tasks.filter(t => t.who === 'h' && (offerOf(t) || {}).to === S.key);
  if(!mine.length) return '';
  return `<section class="card asked" aria-labelledby="ask-h"><div class="card-h"><h2 id="ask-h">${mine.length > 1 ? 'You\'ve been asked to help' : 'You\'ve been asked to help'}</h2><span class="sub">${mine.length}</span></div>
    ${mine.map(t => { const o = offerOf(t), open = S.expanded.has(t.id); return `<div class="job ask">
      <div class="trow"><div class="tmeta">${jobDish(t)}<span class="chip">about ${t.dur||5} min</span></div></div>
      <p class="ask-who"><b>${esc(personName(o.by))}</b> asked you to do this</p>
      <h3>${esc(t.title)}</h3>
      ${neededBy(dueOf(plan, t), false)}
      ${t.steps && t.steps.length ? viLink(t.id, open) : ''}
      ${open ? `${prepBlock(plan, t)}<ol>${t.steps.map(x => `<li>${esc(x)}</li>`).join('')}</ol>${prepForNote(plan, t)}` : ''}
      <div class="btns"><button class="btn primary" data-act="acceptOffer" data-id="${t.id}">Accept</button><button class="btn ghost" data-act="declineOffer" data-id="${t.id}">No thanks</button></div>
    </div>`; }).join('')}
  </section>`;
}
function askModalHtml(id){
  const t = findTask(S.plan, id); if(!t) return '';
  const people = canBeAsked(), o = offerOf(t);
  return `<div class="card-h dlg-h"><h2 id="dlg-h">Ask someone</h2>${xClose()}</div>
    <p class="sub" style="margin:0"><b>${esc(t.title)}</b> · needed by ${esc(fmtDT(dueOf(S.plan, t)))}. It becomes theirs once they accept.</p>
    ${people.length ? `<div class="pick-people">${people.map(([k,p]) => `<button class="pperson${o && o.to === k ? ' on' : ''}" data-act="doAsk" data-id="${t.id}" data-v="${esc(k)}"><span class="avatar sm" style="background:${colorFor(k)}" aria-hidden="true">${esc((p.name||'?').slice(0,1).toUpperCase())}</span><span><b>${esc(p.name||'Someone')}</b><span class="sub">${o && o.to === k ? 'Already asked · waiting' : busyText(k)}</span></span></button>`).join('')}</div>`
      : '<p class="empty">Nobody else has joined yet.</p>'}`;
}
function askPersonModalHtml(k){
  const plan = S.plan, p = S.people[k]; if(!p) return '';
  const open = plan.tasks.filter(t => t.who === 'h' && !isDone(t) && !prog(t.id).assignee).sort(byListTime(plan));
  return `<div class="card-h dlg-h"><h2 id="dlg-h">Ask ${esc(p.name)} to…</h2>${xClose()}</div>
    <p class="sub" style="margin:0">Pick a job. It becomes ${esc(p.name)}'s once they accept. Jobs at the top should start soonest.</p>
    <div class="pick-jobs">${open.length ? open.map(t => { const o = offerOf(t), q = helperQueue(plan)[t.id]; return `<button class="pjob" data-act="doAsk" data-id="${t.id}" data-v="${esc(k)}"><b>${esc(t.title)}</b><span class="sub">${q && startsNow(q.start) ? '<span class="go">Start now</span> · ' : ''}${esc(recipeOf(plan,t.r).short)} · about ${t.dur||5} min · due ${esc(fmtDT(dueOf(plan,t)))}${o ? ' · asked ' + esc(personName(o.to)) : ''}</span></button>`; }).join('') : '<p class="empty">No open jobs right now. You can make a new one.</p>'}</div>
    <div class="btns"><button class="btn" data-act="newJob" data-v="${esc(k)}">New job for ${esc(p.name)}</button></div>`;
}
/* Brand-new jobs that aren't part of a recipe: bring the host a coffee, a grocery run, etc. */
function newJobModalHtml(toKey){
  const nowMs = now(), round = ms => Math.ceil(ms / 300000) * 300000;
  const people = canBeAsked();
  return `<div class="card-h dlg-h"><h2 id="dlg-h">New helper job</h2>${xClose()}</div>
    <div class="fgrid nj">
      <label class="field wide">What needs doing<input id="nj-title" type="text" maxlength="90" placeholder="e.g. Grocery run: heavy cream and chives"></label>
      <label class="field wide">Details <span class="sub" style="font-weight:400">optional, one per line</span><textarea id="nj-steps" rows="3" placeholder="Where to go, what to get, how much…"></textarea></label>
      <label class="field">Takes about (min)<input id="nj-dur" type="number" min="1" max="240" value="15"></label>
      <label class="field">Needed by<input id="nj-due" type="time" value="${hm(round(nowMs + 30*60000))}"></label>
      <div class="field wide nj-quick"><span class="sub">Quick pick</span><div class="btns"><button class="btn small" data-act="njQuick" data-v="15">ASAP</button><button class="btn small" data-act="njQuick" data-v="30">In 30 min</button><button class="btn small" data-act="njQuick" data-v="60">In 1 hour</button></div></div>
      <label class="field">Dish <span class="sub" style="font-weight:400">optional</span><select id="nj-r"><option value="">Not part of a dish</option>${S.plan.recipeOrder.filter(k => S.plan.recipes[k]).map(k => `<option value="${k}">${esc(S.plan.recipes[k].short || S.plan.recipes[k].name)}</option>`).join('')}</select></label>
      <label class="field">For a step <span class="sub" style="font-weight:400">optional</span><select id="nj-for"><option value="">None</option>${S.plan.recipeOrder.filter(k => S.plan.recipes[k]).map(k => { const steps = S.plan.tasks.filter(t => t.r === k && t.who === 'mm' && !t.final && !isDone(t)).sort((a,b) => sched(S.plan,a,true) - sched(S.plan,b,true)); return steps.length ? `<optgroup label="${esc(S.plan.recipes[k].short || S.plan.recipes[k].name)}">${steps.map(t => `<option value="${t.id}">${esc(fmtTime(sched(S.plan,t,true)) + ' · ' + t.title)}</option>`).join('')}</optgroup>` : ''; }).join('')}</select></label>
      <p class="sub wide" style="margin:-4px 0 0">Pick a step if this job gets something ready for it. It then shows in that step's "Prep for this step" box and moves if the step moves.</p>
      <label class="field wide">Who<select id="nj-to"><option value="">Anyone can claim it</option>${people.map(([k,p]) => `<option value="${esc(k)}" ${k === toKey ? 'selected' : ''}>Ask ${esc(p.name)} (${esc(busyText(k).toLowerCase())})</option>`).join('')}</select></label>
    </div>
    <p class="formerr" id="nj-err" role="alert"></p>
    <div class="btns"><button class="btn primary" data-act="saveNewJob">Add job</button><button class="btn ghost" data-act="close">Cancel</button></div>`;
}
function saveNewJob(){
  const v = id => (document.getElementById(id) || {}).value || '';
  const title = str(v('nj-title')), err = document.getElementById('nj-err');
  if(!title){ if(err) err.textContent = 'Say what needs doing.'; document.getElementById('nj-title').focus(); return; }
  const nowMs = now(), day = dayOf(nowMs), dur = clampInt(v('nj-dur'), 1, 240, 15);
  let dueT = validHM(v('nj-due')) || hm(nowMs + 30*60000);
  if(at(day, dueT) < nowMs + dur*60000) dueT = hm(Math.ceil((nowMs + dur*60000) / 300000) * 300000);
  const forId = v('nj-for'), target = forId ? findTask(S.plan, forId) : null, rk = v('nj-r') || (target ? target.r : '');
  const t = {id: rid('j-'), r: S.plan.recipes[rk] ? rk : 'general', who:'h', day, t: hm(Math.floor(nowMs / 300000) * 300000), dur, title,
    steps: v('nj-steps').split('\n').map(str).filter(Boolean), from:[day, hm(Math.floor(nowMs / 300000) * 300000)], due:[day, dueT], adhoc:true};
  // Linked to a step: keep the time picked, but let it move with that step
  if(target){ t.for = {id: target.id, before: Math.round((sched(S.plan, target, true) - at(day, dueT)) / 60000)}; delete t.due; }
  const p = clone(S.plan); p.tasks.push(t); savePlan(p);
  const to = v('nj-to');
  if(to){ saveTask(t.id, {offer:{to, by:S.key, at:Date.now()}}); toast(`Added. ${personName(to)} will see your request.`); }
  else toast('Added to the open helper jobs.');
  closeModal();
}

/* ============ ROLES ============ */
function keyFor(name){ const sl = String(name||'').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'').slice(0,24) || 'me'; return (S.baseKey || 'local') + '-' + sl; }
/* The host's name for helper-facing text (the first host on the plan), or 'The host' */
function hostFirst(){ const k = hostKey(); return (k && S.people[k] && S.people[k].name) || 'The host'; }
function roleOf(me){ return me ? (me.role === 'mm' ? 'host' : me.role) : null; }
const isHost = () => roleOf(S.me) === 'host';
function dishesOf(key){ const p = S.people[key]; return (p && Array.isArray(p.dishes)) ? p.dishes : []; }
function myDishes(){ return S.key ? dishesOf(S.key).filter(r => S.plan.recipes[r]) : []; }
function ownerOf(r){ for(const [k,p] of Object.entries(S.people)) if(Array.isArray(p.dishes) && p.dishes.includes(r)) return k; return null; }
function canEditRecipe(r){ return isHost() || myDishes().includes(r); }
function myTask(t){ return myDishes().includes(t.r) || prog(t.id).assignee === S.key; }
function mySubs(){ return Object.entries(S.subs).filter(([,x]) => x.by === S.key); }
/* host · owner (owns at least one dish, or picked "dish owner") · helper */
// Someone who joined to help, now making a dish too: from here on they get the dish maker's view (My tasks, Recipes, Help out)
function becomeOwner(){
  if(!S.me || roleOf(S.me) !== 'h') return;
  S.me = Object.assign({}, S.me, {role: 'owner'}); lsSet(meStore(), S.me);
  if(S.key) savePerson(S.key, {role: 'owner'});
}
function effRole(){
  const r = roleOf(S.me);
  if(r === 'host') return 'host';
  if(r === 'owner' || myDishes().length || mySubs().some(([,x]) => x.own)) return 'owner';
  return 'h';
}
const SUBVIEWS = ['recipe','editRecipe','addDish','kitchen','dinner','schedule','aiReview'];
const BACK_LABEL = {dashboard:'Dashboard', recipes:'Recipes', helpers:'Helpers', chat:'Assistant', mine:'My tasks', help:'Help out', helper:'your jobs'};
const ROLE_VIEWS = {host:['dashboard','recipes','helpers','chat','recipe'], owner:['mine','recipes','help','recipe']};
function noteBack(from, to){
  if(!from || from === to || !SUBVIEWS.includes(to) || to === 'aiReview' || from === 'aiReview') return;
  const t = SUBVIEWS.includes(from) && from !== 'recipe' ? S.backOf[from] : from;
  if(t && t !== to) S.backOf[to] = t;
}
function backTarget(view){ const t = S.backOf[view], ok = ROLE_VIEWS[effRole()] || ['helper']; return t && ok.includes(t) ? t : homeView(); }
const backRow = (act, label, v) => `<div class="backrow"><button class="btn link backlink" data-act="${act}"${v ? ` data-v="${v}"` : ''}>${IC.back}<span>${esc(label)}</span></button></div>`;
// back to one dish's page says the dish's name
const backName = t => t === 'recipe' ? (S.recipeTab === 'general' ? 'Kitchen jobs' : ((S.plan.recipes[S.recipeTab] || {}).short || 'the recipe')) : BACK_LABEL[t];
const backLink = view => { const t = backTarget(view); return backRow('go', 'Back to ' + backName(t), t); };
const xClose = () => `<button class="x-close" data-act="close" aria-label="Close">${IC.x}</button>`;
/* Every popup's heading, with the X in its top right corner: the X is how you back out, so no popup needs a third button for it */
// Where focus starts when a popup opens: a field to fill in, or else its first action. The X is only a fallback.
const dlgFocus = root => { const f = root.querySelector('[data-autofocus]') || root.querySelector('input:not([type=hidden]):not([readonly]),select,textarea,.menu-item') || root.querySelector('button:not(.x-close)') || root.querySelector('button'); if(f) f.focus(); };
const dlgHead = h => `<div class="card-h dlg-h"><h2 id="dlg-h">${h}</h2>${xClose()}</div>`;
function homeView(){ const r = effRole(); return r === 'host' ? 'dashboard' : r === 'owner' ? 'mine' : 'helper'; }

/* ============ SHARED CARDS ============ */
function alertsCard(al){
  return al.length ? `<section class="card" aria-labelledby="al-h"><div class="card-h"><h2 id="al-h">Heads up</h2><span class="sub">${al.length} flag${al.length>1?'s':''}</span></div>
    <div class="alerts">${al.slice(0,8).map(a=>`<div class="alert ${a.lv}"><p>${esc(a.text)}</p>${a.act?`<button class="btn small" data-act="${a.act}" data-id="${a.id||''}" data-v="${a.v||''}">${esc(a.btn)}</button>`:''}</div>`).join('')}</div></section>` : '';
}
function ovenCard(){
  const plan = S.plan, nowMs = now(), ov = ovenState(), spots = plan.kitchen.ovenSpots;
  const slotsHtml = [];
  for(const t of ov.items) for(let i=0;i<(t.oven.slots||1);i++) slotsHtml.push(`<div class="slot full${ov.slots>spots?' over':''}"><b>${esc(recipeOf(plan,t.r).short)}</b><span>${t.oven.temp}°F</span></div>`);
  while(slotsHtml.length < spots) slotsHtml.push('<div class="slot">Empty</div>');
  const nx = nextOvenTask();
  const ovenItems = ov.items.map(t => {
    const s = prog(t.id), el = (nowMs - s.inOvenAt)/60000, pct = Math.min(100, el/t.oven.max*100), left = t.oven.min - el;
    return `<div class="ovenitem">
      <div class="card-h"><b>${esc(t.title)}</b><span class="timer">${left > 0 ? dur(Math.ceil(left))+' left' : (el>=t.oven.max?'Check now':'Check it')}</span></div>
      <div class="meter"><i class="${el>=t.oven.max?'over':''}" style="width:${pct}%"></i></div>
      <div class="sub tnum">In oven since ${fmtTime(s.inOvenAt)} · ready ${fmtTime(s.inOvenAt+t.oven.min*60000)}${t.oven.max!==t.oven.min?'–'+fmtTime(s.inOvenAt+t.oven.max*60000):''}${t.oven.mid && !s.midDone ? ' · '+esc(t.oven.mid.label.toLowerCase())+' at '+fmtTime(s.inOvenAt+t.oven.mid.at*60000) : ''}</div>
      <div class="btns"><button class="btn heat small" data-act="out" data-id="${t.id}">Take out of oven</button>${t.oven.mid && !s.midDone ? `<button class="btn small" data-act="mid" data-id="${t.id}">${esc(t.oven.mid.label.split(' the ')[0])}: done</button>`:''}<button class="btn small ghost" data-act="ovenTime" data-id="${t.id}">Fix time it went in</button></div>
    </div>`;
  }).join('');
  return `<section class="card" aria-labelledby="ov-h">
    <div class="card-h"><h2 id="ov-h">Oven</h2><span class="pill ${ov.items.length?'heat':'neutral'}">${ov.temps.length ? ov.temps.map(x=>x+'°F').join(' + ') : 'Empty'} · ${ov.slots}/${spots} spaces</span></div>
    <div class="slots" style="grid-template-columns:repeat(${Math.min(spots,2)},1fr)">${slotsHtml.join('')}</div>
    ${ovenItems}
    ${nx ? `<div class="sub">Next in: <b>${esc(nx.title)}</b> · ${esc(fmtRel(sched(plan,nx,true)))}, ${nx.oven.temp}°F</div>` : ''}
  </section>`;
}
function carriedOver(tasks, day){
  return now() >= at(day, '00:00') ? tasks.filter(t => t.who === 'mm' && dayNum(t.day) < day && !isDone(t) && !t.final) : [];
}
function planCard(tasks, title){
  const plan = S.plan, nowMs = now();
  const days = planDays(plan), day = S.planDay != null && days.includes(dayNum(S.planDay)) ? dayNum(S.planDay) : startDay(plan);
  // Rows run in the order of the time they show: start time for steps, deadline for helper jobs.
  // Helper jobs that can be done today but aren't due until tomorrow get their own group at the end.
  // Leftovers from Wednesday: what matters is when they're due, not when they could have been done.
  // Ones whose time has already passed (Wednesday cook steps, helper jobs due Wednesday) are behind and go first;
  // helper jobs that just weren't done early slot into today's list at their deadline.
  // Helper jobs sit on the day of the time they show (open ones: their suggested start), so prep that could have
  // been done earlier comes up as "Start now" instead of waiting by its deadline. Unfinished Wednesday cook steps are behind.
  const onDay = t => t.who === 'h' ? dayOf(listTime(plan, t)) === day : dayNum(t.day) === day;
  const behind = carriedOver(tasks, day).filter(t => t.who !== 'h').sort(byListTime(plan));
  const dayTasks = tasks.filter(onDay).sort(byListTime(plan));
  const hr = t => zoneParts(listTime(plan,t)).h;
  const groups = [['Morning', t=>hr(t)<12], ['Afternoon', t=>hr(t)>=12&&hr(t)<17], ['Evening', t=>hr(t)>=17]];
  const carryHtml = behind.length ? `<div class="group-h carry-h">Behind from ${new Set(behind.map(t => dayNum(t.day))).size === 1 ? DAY_NAME[dayNum(behind[0].day)] : 'earlier days'} <span class="sub">${behind.length} still to do</span></div><div class="tasks">${behind.map(t=>taskRow(t,{carry:true, withDay:true})).join('')}</div>` : '';
  const listHtml = carryHtml + (groups.map(([label,f]) => { const g = dayTasks.filter(f); return g.length ? `<div class="group-h">${label}</div><div class="tasks">${g.map(t=>taskRow(t, {viewDay: day})).join('')}</div>` : ''; }).join('') || '<p class="empty">Nothing planned this day.</p>');
  return `<section class="card" aria-labelledby="pl-h">
    <div class="card-h"><h2 id="pl-h">${esc(title)}</h2><span class="sub">${DAY_LABEL[day]}</span></div>
    ${dayPick('planDay', days, day)}
    ${listHtml}
  </section>`;
}

/* ============ TIMELINE (strategy view: one row per dish) ============ */
const KINDS = {
  prep:{label:'Prep', color:'#B98A5E'},
  stove:{label:'Stovetop', color:'#D9A21B'},
  oven:{label:'Oven', color:'#E95322'}
};
function fmtShort(ms){ const p = zoneParts(ms), h = p.h, m = p.mi; return (h%12||12) + (m ? ':' + String(m).padStart(2,'0') : '') + (h < 12 ? 'am' : 'pm'); }
function kindOf(t){ return t.oven ? 'oven' : (t.who !== 'h' && Object.values(t.uses||{}).some(q=>q>0)) ? 'stove' : 'prep'; }
/* ============ HOST DASHBOARD ============ */
/* Up next: never hides a step until it's checked off. Everything that should already have started (or is under way or in the oven) always shows, however many there are; then the next few after that. */
function upNextKey(plan, t){ return t.who === 'h' && (isDone(t) || (prog(t.id).assignee && !prog(t.id).startAt)) ? dueOf(plan, t) - (t.dur||5)*60000 : listTime(plan, t); }
function upNextList(tasks, more){
  const plan = S.plan, nowMs = now(), key = t => upNextKey(plan, t);
  const open = tasks.filter(t => !isDone(t) && !t.final).sort((a,b) => key(a) - key(b));
  const due = open.filter(t => inOven(t) || started(t) || key(t) <= nowMs + 2*60000);
  return due.concat(open.filter(t => !due.includes(t)).slice(0, more)).sort(byListTime(plan));
}
function upNextCard(list, emptyText){
  const plan = S.plan, nowMs = now();
  const behind = list.filter(t => !inOven(t) && !started(t) && (t.who === 'h' ? dueOf(plan,t) : sched(plan,t,true) + 10*60000) < nowMs).length;
  const nextUp = list.find(t => !inOven(t) && !started(t) && upNextKey(plan,t) > nowMs + 2*60000);
  const sub = behind ? `<span class="pill crit">${behind} behind</span>` : nextUp ? `<span class="sub">${esc(relTo(upNextKey(plan,nextUp)))}</span>` : '';
  if(!list.length && !emptyText) return '';
  return `<section class="card" aria-labelledby="nx-h"><div class="card-h"><h2 id="nx-h">Up next</h2>${sub}</div>
    <div class="tasks">${list.length ? list.map((t,i)=>taskRow(t,{withDay:true, open:i===0})).join('') : `<p class="empty">${esc(emptyText)}</p>`}</div></section>`;
}

/* Getting a new event ready: shown to hosts on events started in the app (plan.setup), until done or hidden */
function setupSteps(plan){
  const n = plan.recipeOrder.filter(k => plan.recipes[k]).length, st = plan.setup || {};
  const guests = Object.values(S.people).some(p => roleOf(p) !== 'host');
  return [
    {done: n > 0, act: 'addDishes', v: '', btn: 'Add dishes', h: 'Add your dishes',
      p: n ? `${n} dish${n > 1 ? 'es' : ''} so far. Add more any time.` : 'Paste a recipe, a link or a photo. The Assistant turns it into timed steps and prep jobs.'},
    {done: !!st.kitchen, act: 'go', v: 'kitchen', btn: 'Check the kitchen', h: 'Check your kitchen',
      p: 'Oven space, burners, and the pots and tools you have, so steps don\'t clash.'},
    {done: !!st.invite || guests, act: 'openInvite', v: '', btn: 'Get the invite link', h: 'Invite your crew',
      p: 'Send helpers and dish owners a link. They don\'t need an account.'}
  ];
}
// Hide folds it down to its heading on this device; Show opens it again. It goes away once every step is done.
const setupKey = () => 'setup:' + (S.eid || 'local');
function setupCard(plan){
  if(!plan.setup || !isHost()) return '';
  const steps = setupSteps(plan), left = steps.filter(s => !s.done).length, next = steps.findIndex(s => !s.done);
  if(!left) return '';
  const closed = S.closedCards.has(setupKey()), done = steps.length - left;
  return `<section class="card setup${closed ? ' folded' : ''}" aria-labelledby="su-h"><div class="card-h"><h2 id="su-h">Get your meal ready</h2><button class="btn link" data-act="setupFold" aria-expanded="${!closed}" aria-controls="su-list">${closed ? 'Show' : 'Hide'}</button></div>
    <p class="sub su-count">${done} of ${steps.length} done</p>
    ${closed ? '' : `    <ol class="setup-list" id="su-list">${steps.map((s, i) => `<li class="${s.done ? 'done' : ''}"><span class="su-n" aria-hidden="true">${s.done ? I_CHECK : i + 1}</span><div><b>${esc(s.h)}${s.done ? '<span class="sr-only"> (done)</span>' : ''}</b><p>${esc(s.p)}</p>${s.done && i ? '' : `<button class="btn small ${i === next ? 'primary' : 'secondary'}" data-act="${s.act}"${s.v ? ` data-v="${s.v}"` : ''}>${esc(s.btn)}</button>`}</div></li>`).join('')}</ol>`}
  </section>`;
}
function renderDashboard(){
  const plan = S.plan, nowMs = now();
  const pr = progress(), perDay = planDays(plan).map(d => [d, progress(t => dayNum(t.day) === d)]);
  const pj = projection(), al = liveAlerts(), dz = dinnerAt(plan);
  const status = pj.allDone ? '<span class="pill good">Everything\'s done. Enjoy!</span>'
    : pj.slipMin > 0 ? `<span class="pill ${pj.slipMin>=15?'crit':'warn'}">${dur(pj.slipMin)} behind your ${esc(fmtTime(dz))} goal</span>` : `<span class="pill good">On track for ${esc(fmtTime(dz))}</span>`;
  const until = dz - nowMs; let countdown = '';
  if(until > 0){ const d = Math.floor(until/86400000), h = Math.floor(until%86400000/3600000), m = Math.floor(until%3600000/60000); countdown = `Dinner is ${d? d+' day'+(d>1?'s':'')+' ':''}${h? h+' hr ':''}${d?'':m+' min '}away`; }
  const hero = `<section class="card hero" aria-labelledby="eta-h">
    <div class="hero-top"><div><div class="eta-label" id="eta-h">Dinner on the table</div><div class="eta tnum">${pj.allDone ? 'Done' : esc(fmtTime(pj.eta))}</div></div><div>${status}</div></div>
    <div class="prog" role="progressbar" aria-valuenow="${pr.pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Overall progress"><i style="width:${pr.pct}%"></i></div>
    <div class="prog-row"><span><b>${pr.pct}%</b> of the cooking done · ${pr.nd} of ${pr.n} steps</span><span>${esc(countdown)}</span></div>
    <div class="daysplit">
      ${perDay.map(([d, p]) => `<div class="mini"><span>${DAY_NAME[d]}</span><b class="tnum">${p.nd}/${p.n}</b><div class="prog"><i style="width:${p.pct}%"></i></div></div>`).join('')}
    </div>
  </section>`;
  const nextHtml = upNextCard(upNextList(plan.tasks, 4), 'Nothing left on the list.');
  const people = Object.entries(S.people).filter(([k,p]) => roleOf(p) !== 'host');
  const hj = plan.tasks.filter(t => t.who==='h');
  const hDone = hj.filter(isDone).length, hClaimed = hj.filter(t => !isDone(t) && prog(t.id).assignee).length;
  const hp = hj.length ? Math.round(hDone/hj.length*100) : 0;
  const helpersHtml = `<section class="card" aria-labelledby="hp-h"><div class="card-h"><h2 id="hp-h">Helpers & dish owners</h2><button class="btn link" data-act="go" data-v="helpers">See all</button></div>
    <div class="prog" aria-label="Helper jobs done"><i style="width:${hp}%"></i></div>
    <div class="sub">${hDone} of ${hj.length} helper jobs done · ${hClaimed} in progress · ${hj.length-hDone-hClaimed} open</div>
    ${people.length ? `<div class="hlist">${people.map(([k,p]) => personRow(k,p)).join('')}</div>` : `<p class="empty">Nobody has joined yet.${S.eid ? ' Share the invite link from Helpers.' : ''}</p>`}
  </section>`;
  return `<div class="wrap split"><div class="col">${jobsCard()}${setupCard(plan)}${hero}${alertsCard(al)}${nextHtml}${planCard(plan.tasks, 'Full plan')}</div><aside class="rail">${ovenCard()}${helpersHtml}</aside></div>`;
}
function personRow(k, p){
  const plan = S.plan, hj = plan.tasks.filter(t => t.who==='h');
  const doing = hj.filter(t => prog(t.id).assignee===k && !isDone(t));
  const dishes = dishesOf(k).filter(r => plan.recipes[r]).map(r => plan.recipes[r].short);
  const did = plan.tasks.filter(t => isDone(t) && (prog(t.id).doneBy===k)).length;
  return `<div class="hrow"><div class="avatar" style="background:${colorFor(k)}" aria-hidden="true">${esc((p.name||'?').slice(0,1).toUpperCase())}</div>
    <div><b>${esc(p.name)}</b> <span class="sub">· ${did} done</span>${dishes.length ? `<p>Owns: ${dishes.map(esc).join(', ')}</p>` : ''}<p>${doing.length ? 'On: '+doing.map(t=>esc(t.title)).join('; ') : 'Not on a helper job right now'}</p></div></div>`;
}

/* ============ DISH OWNER DASHBOARD ============ */
function renderOwner(){
  const plan = S.plan, nowMs = now(), mine = myDishes();
  const tasks = plan.tasks.filter(myTask);
  const cook = tasks.filter(t => t.who==='mm' && mine.includes(t.r) && !t.optional && !t.final);
  const p = (() => { let n=0, nd=0, tot=0, dn=0; for(const t of tasks){ if(t.optional) continue; n++; tot+=weight(t); if(isDone(t)){ nd++; dn+=weight(t); } } return {n, nd, pct: tot ? Math.round(dn/tot*100) : 0}; })();
  let finish = 0, slip = 0;
  const dz0 = dinnerAt(plan);
  for(const t of cook){ if(dayNum(t.day) !== 0) continue; finish = Math.max(finish, endOf(plan, t)); if(!isDone(t) && sched(plan,t,true) >= dz0 - 150*60000){ const s = prog(t.id), sc = sched(plan,t,true); const late = t.oven && s.inOvenAt ? s.inOvenAt - sc : s.startedAt ? s.startedAt - sc : (sc < nowMs ? nowMs - sc : 0); slip = Math.max(slip, late); } }
  const dz = dinnerAt(plan), eta = (finish || dz) + Math.max(0, slip);
  const pend = mySubs();
  const names = mine.map(r => plan.recipes[r].short);
  const hero = mine.length ? `<section class="card hero" aria-labelledby="eta-h">
    <div class="hero-top"><div><div class="eta-label" id="eta-h">${esc(names.join(', '))} ${cook.length && cook.every(isDone) ? (names.length > 1 ? 'are ready' : 'is ready') : 'ready by'}</div><div class="eta tnum">${cook.length && cook.every(isDone) ? 'Done' : esc(fmtTime(eta))}</div></div><div>${eta > dz ? `<span class="pill crit">${dur(mins(eta-dz))} after dinner</span>` : `<span class="pill good">In time for dinner at ${esc(fmtTime(dz))}</span>`}</div></div>
    <div class="prog" aria-label="Your progress"><i style="width:${p.pct}%"></i></div>
    <div class="prog-row"><span><b>${p.pct}%</b> done · ${p.nd} of ${p.n} steps</span></div>
  </section>` : '';
  const pendHtml = pend.length ? `<section class="card"><h2>Waiting for the host</h2>${pend.map(([id,x]) => `<div class="ritem"><span class="tile" aria-hidden="true">${esc((x.recipe.short||'?').slice(0,1).toUpperCase())}</span><div><b>${esc(x.recipe.name)}</b><div class="sub">Sent ${esc(fmtRel(x.at))}. It joins the plan once the host accepts it.</div></div><span></span></div>`).join('')}</section>` : '';
  const empty = !mine.length && !pend.length ? `<section class="card"><h2>No dishes yet</h2><p class="sub" style="margin:0">Pick a dish you're making from the sign-in screen, or add a new one.</p><div class="btns"><button class="btn primary" data-act="go" data-v="addDish">Add a dish</button><button class="btn" data-act="switch">Pick a dish</button></div></section>` : '';
  const al = liveAlerts(myTask);
  const nextHtml = upNextCard(upNextList(tasks, 3), '');
  return `<div class="wrap split"><div class="col">${jobsCard()}${offersCard()}${empty}${hero}${pendHtml}${alertsCard(al)}${nextHtml}${tasks.length ? planCard(tasks, 'Your plan') : ''}</div><aside class="rail">${ovenCard()}</aside></div>`;
}

