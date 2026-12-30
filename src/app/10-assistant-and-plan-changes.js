/* ============ PLAN CHANGES (shared by the assistant and time editing) ============ */
function canEditTask(t){ return isHost() || myDishes().includes(t.r); }
function applyOps(plan, ops, why){
  const W = (op, t) => { if(why && t && op.why) why[t.id] = str(op.why).slice(0, 200); };
  const lines = [];
  const find = ref => { if(!ref) return null; const r = str(typeof ref === 'object' ? ref.id : ref); return plan.tasks.find(t => t.id === r) || plan.tasks.find(t => t.title.toLowerCase() === r.toLowerCase()) || null; };
  const setFields = (t, f) => {
    if(f.title != null && str(f.title)) t.title = str(f.title);
    if(f.who === 'h' && t.who !== 'h') makeHelperJob(plan, t);
    else if(f.who === 'mm' && t.who !== 'mm') makeHostTask(plan, t);
    if(f.day !== undefined && f.day !== null && f.day !== '') t.day = dayNum(f.day);
    if(f.t && validHM(f.t) && !t.final) t.t = validHM(f.t);
    if(f.dur != null) t.dur = clampInt(f.dur, 0, 720, t.dur || 0);
    if(Array.isArray(f.steps)) t.steps = arr(f.steps);
    if(Array.isArray(f.notes)) t.notes = arr(f.notes);
    if(f.uses && typeof f.uses === 'object') t.uses = normUses(plan, f.uses);
    if('oven' in f){
      if(f.oven && Number(f.oven.temp)){ const p0 = t.oven || {}; const o = {temp: clampInt(f.oven.temp,150,550,350), slots: clampInt(f.oven.slots,1,8,p0.slots||1), min: clampInt(f.oven.min,1,720,p0.min||30), check: str(f.oven.check) || p0.check || ''}; o.max = Math.max(o.min, clampInt(f.oven.max,1,720,p0.max||o.min)); if(p0.mid) o.mid = p0.mid; t.oven = o; t.dur = o.min; }
      else delete t.oven;
    }
    if(t.who === 'h'){
      if(Array.isArray(f.from) && validHM(f.from[1])) t.from = [dayNum(f.from[0]), validHM(f.from[1])];
      else if((f.day != null || f.t) && !f.from) t.from = [t.day, t.t];
      if(f.for && find(f.for)){ t.for = {id: find(f.for).id, before: clampInt(f.for.before, -120, 900, 0)}; delete t.due; }
      else if(f.for === null && t.for){ const d = dueOf(plan, t); t.due = [dayOf(d), hm(d)]; delete t.for; }
      if(Array.isArray(f.due) && validHM(f.due[1])){ t.due = [dayNum(f.due[0]), validHM(f.due[1])]; delete t.for; }
      if(t.from){ t.day = t.from[0]; t.t = t.from[1]; }
      if(!t.for && !t.due) t.due = [t.day, fromMin(toMin(t.t) + (t.dur||10))];
    }
    if(Array.isArray(f.needs)) t.needs = f.needs.map(find).filter(Boolean).map(x => x.id).filter(x => x !== t.id);
    if(t.who === 'mm'){
      if(f.rest != null && isFinite(Number(f.rest))) t.rest = clampInt(f.rest, 0, 4320, 0);
      if(typeof f.active === 'boolean' && !t.oven) t.active = f.active;
    }
  };
  const when = t => t.who === 'h' ? 'needed by ' + fmtDT(dueOf(plan, t)) : fmtDT(sched(plan, t));
  for(const op of (Array.isArray(ops) ? ops : []).slice(0, 80)){
    if(!op || typeof op !== 'object') continue;
    if(op.op === 'update'){
      const t = find(op.id); if(!t) continue;
      const before = when(t), title0 = t.title;
      setFields(t, op.set || {}); W(op, t);
      const after = when(t);
      lines.push(before !== after ? `Moved "${t.title}": ${before} → ${after}` : `Updated "${title0}"`);
    } else if(op.op === 'add'){
      const x = op.task || {};
      const t = {id: rid('x-'), r: plan.recipes[x.r] ? x.r : 'general', who: x.who === 'h' ? 'h' : 'mm', day:0, t:'12:00', dur:15, title:'New step', steps:[], uses:{}};
      if(t.who === 'h') t.from = [dayNum(x.day), validHM(x.t) || '08:00'];
      setFields(t, x); W(op, t);
      plan.tasks.push(t);
      lines.push(`Added "${t.title}" (${when(t)})`);
    } else if(op.op === 'delete'){
      const t = find(op.id); if(!t || t.final) continue; W(op, t);
      const at0 = sched(plan, t);
      plan.tasks = plan.tasks.filter(o => o !== t);
      for(const o of plan.tasks){
        if(o.needs) o.needs = o.needs.filter(n => n !== t.id);
        if(o.for && o.for.id === t.id){ const d = at0 - (o.for.before||0)*60000; o.due = [dayOf(d), hm(d)]; delete o.for; }
        if(o.after && o.after.id === t.id) delete o.after;
      }
      lines.push(`Removed "${t.title}"`);
    }
  }
  return lines.concat(relaxHelpers(plan));
}

function relaxHelpers(plan){
  const lines = [];
  for(const t of plan.tasks){
    if(t.who !== 'h' || !t.from) continue;
    const due = dueOf(plan, t), latest = due - (t.dur||5)*60000, f = at(...t.from);
    if(f > latest){
      const day = dayOf(latest), floor = at(day, '07:00');
      const start = Math.max(floor, latest - 60*60000);
      t.from = [day, hm(Math.floor(start/300000)*300000)]; t.day = t.from[0]; t.t = t.from[1];
      lines.push(`"${t.title}" can now start ${fmtDT(at(...t.from))} so it's ready in time`);
    }
  }
  return lines;
}

/* ============ CHANGE ONE STEP'S TIME ============ */
function taskTimeHtml(id){
  const t = findTask(S.plan, id); if(!t) return '';
  const ds = (idx, v) => daySelect(`id="${idx}"`, v, S.plan);
  let fields;
  if(t.who === 'h'){
    const target = t.for ? findTask(S.plan, t.for.id) : null;
    const due = dueOf(S.plan, t), from = t.from || [t.day, t.t];
    fields = `<div class="fgrid tt">
      <label class="field">Can start<span class="sub" style="font-weight:400">Day</span>${ds('tt-fday', from[0])}</label>
      <label class="field">&nbsp;<span class="sub" style="font-weight:400">Time</span><input id="tt-ftime" type="time" value="${esc(from[1])}"></label>
      <label class="field wide">Takes about (min)<input id="tt-dur" type="number" min="1" max="240" value="${t.dur||5}"></label>
      <label class="field">Needed by<span class="sub" style="font-weight:400">Day</span>${ds('tt-dday', dayOf(due))}</label>
      <label class="field">&nbsp;<span class="sub" style="font-weight:400">Time</span><input id="tt-dtime" type="time" value="${esc(hm(due))}"></label>
      ${target ? `<label class="field check-field wide tt-link"><input type="checkbox" id="tt-link" checked><span>Move with "${esc(target.title)}"<span class="sub">It's for that step (${esc(fmtDT(sched(S.plan,target,true)))}). Leave this on and the deadline shifts if that step moves. Turn it off to keep exactly the time you picked.</span></span></label>` : ''}
    </div>`;
  } else {
    fields = `<div class="fgrid tt">
      <label class="field">Day${ds('tt-day', t.day)}</label>
      <label class="field">Starts at<input id="tt-time" type="time" value="${esc(t.t)}" ${t.final?'disabled':''}></label>
      ${t.oven ? `<label class="field">Bake, min<input id="tt-omin" type="number" min="1" max="720" value="${t.oven.min}"></label><label class="field">Bake, max<input id="tt-omax" type="number" min="1" max="720" value="${t.oven.max}"></label>`
        : `<label class="field">Minutes<input id="tt-dur" type="number" min="0" max="720" value="${t.dur||0}"></label>`}
    </div>`;
  }
  return `<div class="card-h dlg-h"><h2 id="dlg-h">Change time</h2>${xClose()}</div>
    <p class="sub" style="margin:0"><b>${esc(t.title)}</b> · ${esc(recipeOf(S.plan, t.r).short)}</p>
    ${fields}
    <div id="tt-preview" aria-live="polite">${ttPreview(id)}</div>
    <div class="btns"><button class="btn primary" data-act="saveTT" data-id="${id}">Save</button><button class="btn ghost" data-act="close">Cancel</button></div>`;
}
function ttPlan(id){
  const p = clone(S.plan), t = findTask(p, id); if(!t) return p;
  const v = x => { const el = document.getElementById(x); return el ? el.value : null; };
  if(t.who === 'h'){
    const fd = v('tt-fday') != null && v('tt-fday') !== '' ? dayNum(v('tt-fday')) : null, ft = validHM(v('tt-ftime'));
    if(fd !== null && ft){ t.from = [fd, ft]; t.day = fd; t.t = ft; }
    if(v('tt-dur') != null) t.dur = clampInt(v('tt-dur'), 1, 240, t.dur);
    // Needed by is a clock time. If the job stays tied to its step, keep the link and store the gap that gives this time.
    const dd = v('tt-dday') != null && v('tt-dday') !== '' ? dayNum(v('tt-dday')) : null, dt = validHM(v('tt-dtime')), link = document.getElementById('tt-link');
    if(dd !== null && dt){
      const due = at(dd, dt), target = t.for ? findTask(p, t.for.id) : null;
      if(target && link && link.checked){ t.for.before = Math.round((sched(p, target, true) - due) / 60000); delete t.due; }
      else { t.due = [dd, dt]; delete t.for; }
    }
  } else {
    if(v('tt-day')) t.day = dayNum(v('tt-day'));
    const tm = validHM(v('tt-time')); if(tm && !t.final) t.t = tm;
    if(t.oven){ const a = clampInt(v('tt-omin'), 1, 720, t.oven.min), b = clampInt(v('tt-omax'), 1, 720, t.oven.max); t.oven.min = a; t.oven.max = Math.max(a, b); t.dur = a; }
    else if(v('tt-dur') != null) t.dur = clampInt(v('tt-dur'), 0, 720, t.dur);
    relaxHelpers(p);
  }
  return p;
}
function ttPreview(id){
  const p = document.getElementById('tt-day') || document.getElementById('tt-fday') ? ttPlan(id) : S.plan;
  const old = new Set(planIssues(S.plan).map(i => i.text));
  const fresh = planIssues(p).filter(i => !old.has(i.text));
  const t = findTask(p, id), t0 = findTask(S.plan, id);
  const moved = p.tasks.filter(x => x.who === 'h' && x.id !== id && dueOf(p, x) !== dueOf(S.plan, findTask(S.plan, x.id) || x));
  const warn = [];
  if(t && t.who === 'h'){
    const due = dueOf(p, t), from = fromOf(p, t), tg0 = t0 && t0.for ? findTask(p, t0.for.id) : null;
    if(due - (t.dur||5)*60000 < from) warn.push(`That leaves less than ${t.dur||5} min between when it can start (${fmtDT(from)}) and when it's needed.`);
    if(tg0 && due > sched(p, tg0, true)) warn.push(`"${tg0.title}" uses this and starts at ${fmtDT(sched(p, tg0, true))}, before the time you picked.`);
  }
  return `${warn.map(w => `<div class="alert warn"><p>${esc(w)}</p></div>`).join('')}${fresh.length ? `<div class="alerts">${fresh.map(i => `<div class="alert ${i.lv}"><p><b class="newtag">New</b> ${esc(i.text)}</p></div>`).join('')}</div>` : warn.length ? '' : '<p class="empty">No new conflicts.</p>'}
    ${moved.length ? `<p class="sub" style="margin:6px 0 0">Helper deadlines that move with it: ${moved.map(x => esc(`"${x.title}" by ${fmtDT(dueOf(p,x))}`)).join('; ')}</p>` : ''}`;
}

/* ============ PLAN ASSISTANT ============ */
function planForAI(plan){
  const pick = a => (a || []).map(x => ({id:x.id, name:x.name, count:x.count}));
  return JSON.stringify({
    dinner: 'thu ' + plan.dinner,
    kitchen: {ovenSpaces: plan.kitchen.ovenSpots, burners: plan.kitchen.burners, pots: pick(plan.kitchen.pots), tools: pick(plan.kitchen.tools)},
    recipes: Object.fromEntries(plan.recipeOrder.filter(k => plan.recipes[k]).map(k => { const w = serveTarget(plan, k); return [k, {name: plan.recipes[k].name, readyBy: dayOf(w) + ' ' + hm(w)}]; })),
    tasks: plan.tasks.map(t => {
      const o = {id:t.id, r:t.r, who:t.who, title:t.title};
      if(t.who === 'mm'){ o.day = t.day; o.t = t.final ? plan.dinner : t.t; o.dur = len(t); }
      else { o.from = t.from || [t.day, t.t]; o.dur = t.dur; if(t.for) o.for = t.for; else o.due = t.due; o.neededBy = dayOf(dueOf(plan,t)) + ' ' + hm(dueOf(plan,t)); }
      if(t.oven) o.oven = {temp:t.oven.temp, min:t.oven.min, max:t.oven.max, slots:t.oven.slots||1};
      const u = Object.entries(t.uses||{}).filter(([,q]) => q > 0); if(u.length) o.uses = Object.fromEntries(u);
      if(t.needs && t.needs.length) o.needs = t.needs;
      if(t.rest) o.rest = t.rest; if(t.active != null) o.active = t.active;
      if(t.final) o.final = true; if(t.optional) o.optional = true; if(isKey(plan, t)) o.key = true;
      if(S.tasks[t.id] && S.tasks[t.id].done) o.done = true;
      o.steps = t.steps;
      return o;
    })
  });
}
function chatPrompt(plan, msgs){
  const hist = msgs.slice(0, -1).slice(-12).map(m => (m.role === 'user' ? 'HOST: ' : 'ASSISTANT: ') + m.text + (m.changes && m.changes.length ? ' [changes ' + (m.status === 'applied' ? 'the host applied' : m.status === 'pending' ? 'waiting to be applied, already in the PLAN below' : 'the host did NOT apply') + ': ' + m.changes.join('; ') + ']' : '')).join('\n');
  const issues = planIssues(plan).map(i => '- ' + i.text).join('\n') || '(none)';
  return `You are the planning assistant inside a cooking planner for a big home-cooked meal. The host tells you in plain language how they want the plan to change, or asks a question about it. You change the plan by returning operations on its steps.

Think through knock-on effects before you answer, and fix them in the same reply:
${planRules(plan)}
- Keep all other steps as they are.

PLAN (JSON; times are 24h; "who":"mm" = cook step with day, start "t" and "dur" minutes; "who":"h" = helper job with earliest start "from" and a deadline from "for" or "due"):
${planForAI(plan)}

CURRENT CONFLICTS:
${issues}
${hist ? `\nCONVERSATION SO FAR:\n${hist}\n` : ''}
HOST: ${msgs[msgs.length - 1].text}

Reply with only JSON:
{"reply":"1-3 short, plain sentences: what you changed and why, or the answer to the question","changes":[
  {"op":"update","id":"step id","set":{"day":0,"t":"12:30","dur":40,"title":"...","steps":["..."],"uses":{"toolId":1},"oven":{"temp":350,"min":30,"max":35,"slots":1,"check":"..."},"from":[-1,"09:00"],"for":{"id":"cook step id","before":10},"needs":["step id"]}},
  {"op":"add","task":{"r":"recipe id","who":"mm","day":0,"t":"13:00","dur":20,"title":"...","steps":["..."],"uses":{},"oven":null,"needs":["step id"]}},
  {"op":"delete","id":"step id"}
]}
In "set", include only the fields you change. Use "oven": null to stop a step using the oven. Times are "HH:MM" in multiples of 5. Use existing step ids and tool ids. If nothing should change, return "changes": [].`;
}
/* ============ ASSISTANT PAGE: the conversation is saved (chats/host), so it survives leaving, reloading and other devices ============ */
const CHAT_MAX = 80;
function chatState(){
  if(!S.chat){ const l = !db ? (lsGet('tg-chat') || {}) : {}; S.chat = {msgs: l.msgs || [], at: l.at || 0, busy:false, input:''}; }
  if(db && !LIVE.makers.chat) listen('chat', () => db.doc('chats/host').onSnapshot(snap => {
    const C = S.chat, d = snap.exists ? (snap.data() || {}) : null;
    if(d && Array.isArray(d.msgs) && !C.busy && (d.at || 0) > (C.at || 0)){ C.msgs = d.msgs; C.at = d.at; if(S.view === 'chat'){ S.chatScroll = true; render(); } }
  }, e => listenFailed('chat', e)));
  return S.chat;
}
function saveChat(){
  const C = chatState(); C.msgs = C.msgs.slice(-CHAT_MAX); C.at = Date.now();
  const data = {at: C.at, by: S.key || null, msgs: C.msgs.map(m => {
    const x = {role: m.role, text: str(m.text).slice(0, 4000), at: m.at || C.at};
    if(m.changes && m.changes.length) x.changes = m.changes.slice(0, 40).map(c => str(c).slice(0, 300));
    if(m.status) x.status = m.status;
    return x; })};
  if(db) persist('chats/host', data); else lsSet('tg-chat', data);
}
function chatPush(m){ const C = chatState(); m.at = Date.now(); C.msgs.push(m); }
/* Mark the proposals still waiting as applied or not, once the host decides (or leaves) */
function chatSettle(status){ const C = chatState(); let n = 0; for(const m of C.msgs) if(m.status === 'pending'){ m.status = status; n++; } if(n) saveChat(); }
function chatWhen(ms){ const d = new Date(ms); return d.toLocaleDateString([], {weekday:'short'}) + ' ' + d.toLocaleTimeString([], {hour:'numeric', minute:'2-digit'}); }
function renderChat(){
  const C = chatState();
  const d = S.draft && S.draft.kind === 'chat' ? S.draft : null, pending = d && dirty();
  const TAG = {applied:'<span class="ctag ok">Applied</span>', undone:'<span class="ctag">Not applied</span>', pending: pending ? '<span class="ctag wait">Waiting for you to apply</span>' : '<span class="ctag">Not applied</span>'};
  let last = 0;
  const msgs = C.msgs.map(m => {
    const gap = m.at && (!last || m.at - last > 30*60000) ? `<div class="chat-when">${esc(chatWhen(m.at))}</div>` : '';
    if(m.at) last = m.at;
    return gap + (m.role === 'user'
      ? `<div class="bubble me">${esc(m.text)}</div>`
      : `<div class="bubble ai">${esc(m.text)}${m.changes && m.changes.length ? `<ul class="chlist">${m.changes.map(x => `<li>${esc(x)}</li>`).join('')}</ul>${TAG[m.status] || ''}` : ''}</div>`);
  }).join('');
  const off = S.noAI ? '<div class="note">The Assistant needs Firebase AI Logic switched on. Once it is, refresh this page.</div>' : '';
  const chat = `<section class="card chat-card" aria-labelledby="chat-h">
    <div class="card-h"><h1 class="ed-h" id="chat-h">Assistant</h1>${C.msgs.length && !C.busy ? '<button class="btn link" data-act="chatNew">New chat</button>' : ''}</div>
    <p class="sub" style="margin:0">Ask for changes in plain words. Nothing is saved until you tap Apply.</p>
    ${off}
    ${msgs || C.busy ? `<div class="chat-log" id="chat-log" aria-live="polite">${msgs}${C.busy ? '<div class="bubble ai thinking"><span class="spinner" aria-hidden="true"></span>Working on it…</div>' : ''}</div>` : ''}
    <div class="actionbar">
    ${pending ? `<div class="pending"><div class="pend-row"><b>Ready to apply</b><div class="btns"><button class="btn ghost" data-act="chatUndo">Undo</button><button class="btn primary" data-act="chatApply">Apply</button></div></div>
      <details class="pend-impact"${S.chatImpactOpen ? ' open' : ''}><summary data-act="chatImpact">What this changes</summary><div class="pend-body">${impactHtml()}</div></details></div>` : ''}
    <div class="composer"><label class="sr" for="chat-input">Message the Assistant</label>
      <textarea id="chat-input" rows="2" placeholder="Ask for a change…" ${S.noAI?'disabled':''}>${esc(C.input||'')}</textarea>
      ${C.busy ? '<button class="btn" data-act="chatStop">Stop</button>' : `<button class="btn primary" data-act="chatSend" ${S.noAI?'disabled':''}>Send</button>`}</div>
    </div>
  </section>`;
  return d ? `<div class="wrap split"><div class="col">${chat}</div><aside class="rail chat-rail"><section class="card" id="impact" aria-live="polite">${impactHtml()}</section></aside></div>` : `<div class="wrap chat-solo">${chat}</div>`;
}
function scrollChat(){ if(S.view === 'chat') window.scrollTo(0, document.documentElement.scrollHeight); }
async function chatSend(textArg){
  const C = chatState();
  const el = document.getElementById('chat-input');
  const text = str(textArg != null ? textArg : (el ? el.value : C.input));
  if(!text || C.busy) return;
  const sample = await getSample();
  if(!sample){ chatPush({role:'user', text}); chatPush({role:'ai', text:'The Assistant isn\'t available right now. Make sure Firebase AI Logic is switched on, then refresh.'}); C.input = ''; saveChat(); render(); return; }
  chatPush({role:'user', text}); C.input = ''; C.busy = true; C.ctl = new AbortController(); saveChat(); render(); scrollChat();
  const base = S.draft && S.draft.kind === 'chat' ? S.draft.plan : S.plan;
  try{
    const j = await sample.json(chatPrompt(base, C.msgs), {signal: C.ctl.signal, modelTier:'default'});
    const ops = j && Array.isArray(j.changes) ? j.changes : [];
    let lines = [];
    if(ops.length){
      if(!S.draft || S.draft.kind !== 'chat') startDraft('chat');
      lines = applyOps(S.draft.plan, ops);
    }
    const m = {role:'ai', text: str(j && j.reply) || (lines.length ? 'Here\'s what I changed.' : 'Nothing needed to change.'), changes: lines};
    if(lines.length) m.status = 'pending';
    chatPush(m);
  }catch(e){
    const c = e && e.code;
    if(c === 'daily_limit') chatPush({role:'ai', text: dailyLimitText()});
    else if(c !== 'cancelled') chatPush({role:'ai', text: (c === 'appcheck' ? 'Firebase App Check rejected the Assistant\'s request.' : c === 'ai_off' ? 'The Assistant isn\'t switched on in Firebase yet. Try again in a few minutes.' : c === 'paused' ? 'The Assistant is paused because its budget is used up. Everything else works as usual, and you can still make changes by hand.' : c === 'rate_limited' ? 'The Assistant is busy right now. Try again in a minute.' : c === 'invalid_json' ? 'My answer came back garbled. Try asking again, maybe in a shorter way.' : 'Something went wrong. Try again.') + (S.aiErr ? '\n\nDetails: ' + S.aiErr : '')});
  }finally{ C.busy = false; saveChat(); render(); scrollChat(); const i = document.getElementById('chat-input'); if(i) i.focus(); }
}

/* ============ AI REVIEW: propose recipe-driven plan changes, then approve ============ */
function planRules(plan){
  return `- Equipment: the stove has ${plan.kitchen.burners} burners (\"uses\": {\"burner\": n}), and each listed pot, pan and tool has a count. Steps running at the same time can't use more than that. Pots and pans that aren't listed aren't tracked. If a change keeps a burner, pot or tool busy longer, move or change the steps that needed it.
- Oven: one temperature at a time, at most ${plan.kitchen.ovenSpots} oven spaces (a sheet pan, casserole dish or pie each take one).
- Order: a step can't start before the steps it "needs" are done. Helper jobs ("who":"h") are prep for the cook step they are "for" and must be done "before" minutes ahead of it. When you move a cook step earlier, move its helper jobs' "from" earlier too, and delete helper jobs that no longer make sense.
- Food: if something is made ahead, add the steps it now needs (cool, cover and refrigerate; reheat, with the tool or oven it uses, before serving) and remove steps that no longer make sense.
- ${daysForAI()} Each dish must be ready by its "readyBy" time: most are served hot at dinner (${plan.dinner} on day 0), some are made ahead, served before dinner or after it. Don't change steps marked done unless asked.
- Helpers never do oven work, stovetop cooking, tasting or seasoning.
- Key steps ("key": true in the PLAN) are the ones that make a dish late or hold up the oven if they run late. Protect their times first; move secondary prep around them. The app works out which steps are key, so don't set "key".
- "rest" is how many minutes a cook step's result must sit (chill, rise, rest, marinate) before the next step can start. "active" is true when the cook has to stay with the step, false when it mostly cooks on its own. One cook can't do two active steps at once.
- Step text: ${STEP_RULE} Any step you add or rewrite must follow this.`;
}
const OPS_SCHEMA = `{"op":"update","id":"step id","why":"short reason","set":{"day":0,"t":"12:30","dur":40,"rest":0,"title":"...","steps":["..."],"uses":{"toolId":1},"oven":{"temp":350,"min":30,"max":35,"slots":1,"check":"..."},"from":[-1,"09:00"],"for":{"id":"cook step id","before":10},"needs":["step id"]}},
  {"op":"add","why":"short reason","task":{"r":"recipe id","who":"mm","day":0,"t":"13:00","dur":20,"rest":0,"active":true,"title":"...","steps":["..."],"uses":{},"oven":null,"needs":["step id"]}},
  {"op":"delete","id":"step id","why":"short reason"}`;
function recipeText(r){
  if(!r) return '(this dish is new)';
  return `${r.name}\nQUICK FACTS: ${(r.meta||[]).join('; ') || '-'}\nNOTES: ${(r.notes||[]).join('; ') || '-'}\nINGREDIENTS\n${(r.ingredients||[]).map(g => g.g + ':\n' + g.items.map(i => '- ' + i).join('\n')).join('\n')}\nMETHOD\n${(r.steps||[]).map((st,i) => `${i+1}. ${st.h}: ${st.x}`).join('\n')}`;
}
/* One Save button: when the ingredients or method changed, Save first has the Assistant update this dish's plan
   steps to match, and opens its review: approve to save everything, or keep your steps as they are. A new name,
   notes or quick facts don't need new steps. */
function recipeTextChanged(d){
  if(!d || d.kind !== 'recipe' || d.recipeId === 'general' || (d.mode || 'edit') !== 'edit') return false;
  const a = d.plan.recipes[d.recipeId], b = d.base.recipes[d.recipeId];
  return !!a && !!b && JSON.stringify([a.ingredients || [], a.steps || []]) !== JSON.stringify([b.ingredients || [], b.steps || []]);
}
const saveNeedsReview = () => !S.noAI && recipeTextChanged(S.draft);
// Finish a Save that went through the review: with the Assistant's step updates, or without them (everything you
// edited yourself still saves, your own step edits included)
function saveReviewed(keep){
  const d = S.draft, A = d && d.ai; if(!A) return;
  const after = A.after;
  if(keep) d.plan = A.pre;
  d.ai = null;
  if(A.busy && A.ctl) A.ctl.abort();
  commitDraft();
  toast(keep ? 'Saved without the step updates.' : 'Saved. The steps now match the recipe.');
  if(after){ S.draft = null; afterLeave(after); return; }
  S.view = 'editRecipe'; render(); window.scrollTo(0,0);
}
function recipeChanged(d){ if(!d || d.kind !== 'recipe' || d.recipeId === 'general') return false; return JSON.stringify(d.plan.recipes[d.recipeId]) !== JSON.stringify(d.base.recipes[d.recipeId]); }
function proposePrompt(d, kind){
  const plan = d.plan, k = d.recipeId, r = plan.recipes[k], before = recipeText(d.base.recipes[k]), now = recipeText(r), same = before === now;
  const issues = planIssues(plan).map(i => '- ' + i.text).join('\n') || '(none)';
  const task = kind === 'fix'
    ? `The steps for "${r.name}" (recipe id "${k}") clash with the rest of the plan. Reschedule so there are no conflicts: prefer moving this dish's steps, keep its own order, keep make-ahead steps on the days before dinner where possible. Move other dishes' steps only if there's no other way.`
    : same
    ? `The host asked you to check the plan steps for "${r.name}" (recipe id "${k}") against its recipe and fix anything that doesn't match it or doesn't fit the day. Rewrite any step that makes the cook look at the recipe (for example "whisk the sauce ingredients" without listing them) so it names every ingredient with its amount.\n\nRECIPE:\n"""\n${now}\n"""`
    : `The host edited the recipe for "${r.name}" (recipe id "${k}"). Update that dish's plan steps so they match the new version, and fix any knock-on effects on the rest of the plan.\n\nRECIPE BEFORE THE EDIT:\n"""\n${before}\n"""\n\nRECIPE NOW:\n"""\n${now}\n"""\n\nCompare the two versions and change only what the edit affects: step instructions and quantities, durations, oven temperature and times, equipment, helper prep jobs. Add steps the new recipe needs and delete ones it no longer has.`;
  return `You are the planning assistant inside a cooking planner for a big home-cooked meal. ${task}

- Keep existing step ids for steps that still exist (update them; don't delete and re-add), so progress carries over.
- Prefer changing this dish's steps. Only move another dish's steps if a conflict leaves no other choice.
${planRules(plan)}

PLAN (JSON; times are 24h; "who":"mm" = cook step with day, start "t" and "dur" minutes; "who":"h" = helper job with earliest start "from" and a deadline from "for" or "due"):
${planForAI(plan)}

CURRENT CONFLICTS:
${issues}

Reply with only JSON:
{"summary":"2-4 short, plain sentences for the host: what you changed and why","changes":[
  ${OPS_SCHEMA}
]}
In "set", include only the fields you change. Use "oven": null to stop a step using the oven. Times are "HH:MM" in multiples of 5. Use existing step ids and tool ids. If nothing should change, return "changes": [].`;
}
function reviewChatPrompt(d, msgs){
  const plan = d.plan, k = d.recipeId, r = plan.recipes[k];
  const hist = msgs.slice(0, -1).slice(-8).map(m => (m.role === 'user' ? 'HOST: ' : 'ASSISTANT: ') + m.text + (m.changes && m.changes.length ? ' [changes: ' + m.changes.join('; ') + ']' : '')).join('\n');
  const issues = planIssues(plan).map(i => '- ' + i.text).join('\n') || '(none)';
  return `You are the planning assistant inside a cooking planner for a big home-cooked meal. The host edited the recipe for "${r.name}" (recipe id "${k}") and you proposed changes to the plan to match. Your proposal is already applied in the PLAN below. The host is reviewing it and is now telling you what to do differently. Make exactly what they ask, plus any knock-on fixes it needs.

RECIPE NOW:
"""
${recipeText(r)}
"""

${planRules(plan)}

PLAN (JSON; times are 24h; "who":"mm" = cook step with day, start "t" and "dur" minutes; "who":"h" = helper job with earliest start "from" and a deadline from "for" or "due"):
${planForAI(plan)}

CURRENT CONFLICTS:
${issues}

CONVERSATION SO FAR:
${hist}
HOST: ${msgs[msgs.length - 1].text}

Reply with only JSON:
{"reply":"1-3 short, plain sentences: what you changed, or the answer to the question","changes":[
  ${OPS_SCHEMA}
]}
In "set", include only the fields you change. Use "oven": null to stop a step using the oven. Times are "HH:MM" in multiples of 5. Use existing step ids and tool ids. If nothing should change, return "changes": [].`;
}
function aiErrText(e){
  const c = e && e.code;
  if(c === 'daily_limit') return dailyLimitText();
  return (c === 'appcheck' ? 'Firebase App Check rejected the Assistant\'s request.' : c === 'ai_off' ? 'The Assistant isn\'t switched on in Firebase yet. Try again in a few minutes.' : c === 'paused' ? 'The Assistant is paused because its budget is used up. Everything else works as usual, and you can still make changes by hand.' : c === 'rate_limited' ? 'The Assistant is busy right now. Try again in a minute.' : c === 'invalid_json' ? 'The answer came back garbled. Try again.' : 'Something went wrong. Try again.') + (c && c !== 'paused' && S.aiErr ? ' Details: ' + S.aiErr : '');
}
async function aiPropose(kind, o = {}){
  const d = S.draft; if(!d || d.kind !== 'recipe') return;
  syncInputs();
  const sample = await getSample();
  if(!sample){
    if(o.save){ d.ai = {pre: clone(d.plan), after: o.after}; saveReviewed(true); toast('Saved. The Assistant isn\'t available right now, so the steps weren\'t updated.'); return; }
    toast('The Assistant isn\'t available right now. You can still edit the steps by hand.'); return;
  }
  const pre = d.ai ? d.ai.pre : clone(d.plan);
  d.ai = {kind, pre, why:{}, msgs:[], busy:true, error:'', input:'', ctl:new AbortController(), save: !!o.save, after: o.after || null};
  S.view = 'aiReview'; S.openTask = null; render(); window.scrollTo(0,0);
  const A = d.ai;
  try{
    const j = await sample.json(proposePrompt(d, kind), {signal: A.ctl.signal, modelTier:'default'});
    if(S.draft !== d || d.ai !== A) return;
    const ops = j && Array.isArray(j.changes) ? j.changes : [];
    const lines = ops.length ? applyOps(d.plan, ops, A.why) : [];
    A.msgs.push({role:'ai', text: str(j && j.summary) || (lines.length ? 'Here\'s what I changed.' : 'Nothing in the plan needed to change.'), changes: []});
  }catch(e){
    if(S.draft !== d || d.ai !== A) return;
    if(e && e.code === 'cancelled'){ d.plan = A.pre; d.ai = null; S.view = 'editRecipe'; }
    else A.error = aiErrText(e);
  }finally{ if(d.ai === A) A.busy = false; if(S.draft === d) render(); }
}
async function reviewSend(textArg){
  const d = S.draft, A = d && d.ai; if(!A || A.busy) return;
  const el = document.getElementById('rv-input');
  const text = str(textArg != null ? textArg : (el ? el.value : A.input));
  if(!text) return;
  const sample = await getSample();
  if(!sample){ toast('The Assistant isn\'t available right now.'); return; }
  A.msgs.push({role:'user', text}); A.input = ''; A.busy = true; A.ctl = new AbortController(); render(); scrollReview();
  try{
    const j = await sample.json(reviewChatPrompt(d, A.msgs), {signal: A.ctl.signal, modelTier:'default'});
    const ops = j && Array.isArray(j.changes) ? j.changes : [];
    const lines = ops.length ? applyOps(d.plan, ops, A.why) : [];
    A.msgs.push({role:'ai', text: str(j && j.reply) || (lines.length ? 'Done.' : 'Nothing needed to change.'), changes: lines});
  }catch(e){ if(!(e && e.code === 'cancelled')) A.msgs.push({role:'ai', text: aiErrText(e), changes: []}); }
  finally{ A.busy = false; render(); scrollReview(); const i = document.getElementById('rv-input'); if(i) i.focus(); }
}
function scrollReview(){ const el = document.getElementById('rv-log'); if(el) el.scrollIntoView({block:'end', behavior:'smooth'}); }
function syncInputs(){ /* commit any half-typed field before leaving the editor */ const a = document.activeElement; if(a && a.dataset && a.dataset.b) applyBind(a); }

/* What changed, step by step: base = saved plan, plan = proposal */
function stepDiff(base, plan, k){
  const tm = toolMap(plan);
  const usesTxt = u => Object.entries(u||{}).filter(([id,q]) => q > 0 && tm[id]).map(([id,q]) => equipLabel(tm[id], q).toLowerCase()).join(', ') || 'nothing';
  const lenTxt = (p, t) => t.who === 'h' ? dur(t.dur||5) : dur(len(t));
  const whenTxt = (p, t) => t.who === 'h' ? 'Needed by ' + fmtDT(dueOf(p, t)) : fmtDT(sched(p, t));
  const ovenTxt = o => o ? `${o.temp}°F, ${o.min === o.max ? o.min : o.min + '–' + o.max} min${(o.slots||1) > 1 ? ', ' + o.slots + ' oven spaces' : ''}` : 'no oven';
  const out = {mine:[], other:[]};
  const push = (t, x) => (t.r === k ? out.mine : out.other).push(x);
  for(const t of plan.tasks){
    if(t.final) continue;
    const b = findTask(base, t.id);
    if(!b){ push(t, {type:'add', id:t.id, title:t.title, lines:[`${whenTxt(plan,t)} · ${lenTxt(plan,t)}${t.oven ? ' · oven ' + ovenTxt(t.oven) : ''}${t.who === 'h' ? ' · helper job' : ''}`], steps:t.steps}); continue; }
    const L = [];
    if(b.title !== t.title) L.push(`Renamed from "${b.title}"`);
    if(b.who !== t.who) L.push(t.who === 'h' ? 'Now a helper job' : 'Now a host-only task');
    const w0 = whenTxt(base,b), w1 = whenTxt(plan,t); if(w0 !== w1) L.push(`${w0} → ${w1}`);
    const l0 = lenTxt(base,b), l1 = lenTxt(plan,t); if(l0 !== l1 && !(t.oven && b.oven)) L.push(`${l0} → ${l1}`);
    if(JSON.stringify(b.oven ? [b.oven.temp,b.oven.min,b.oven.max,b.oven.slots||1] : null) !== JSON.stringify(t.oven ? [t.oven.temp,t.oven.min,t.oven.max,t.oven.slots||1] : null)) L.push(`Oven: ${ovenTxt(b.oven)} → ${ovenTxt(t.oven)}`);
    if(usesTxt(b.uses) !== usesTxt(t.uses) && t.who === 'mm') L.push(`Equipment: ${usesTxt(b.uses)} → ${usesTxt(t.uses)}`);
    const stepsChanged = JSON.stringify(b.steps||[]) !== JSON.stringify(t.steps||[]);
    if(stepsChanged) L.push('Instructions rewritten');
    if(L.length) push(t, {type:'chg', id:t.id, title:t.title, lines:L, steps: stepsChanged ? t.steps : null, old: stepsChanged ? b.steps : null});
  }
  for(const b of base.tasks) if(!b.final && !findTask(plan, b.id)) push(b, {type:'del', id:b.id, title:b.title, lines:[whenTxt(base,b)]});
  const ord = {del:0, chg:1, add:2};
  for(const key of ['mine','other']) out[key].sort((a,b) => ord[a.type] - ord[b.type]);
  return out;
}
function changeItem(x, why){
  const badge = {add:'<span class="cbadge add">Added</span>', chg:'<span class="cbadge chg">Changed</span>', del:'<span class="cbadge del">Removed</span>'}[x.type];
  return `<li class="citem ${x.type}"><div class="citem-h">${badge}<b>${esc(x.title)}</b></div>
    <ul class="clines">${x.lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>
    ${why ? `<p class="cwhy">${esc(why)}</p>` : ''}
    ${x.steps && x.steps.length ? `<details class="csteps"><summary>${x.type === 'add' ? 'See the instructions' : 'See the new instructions'}</summary><ol>${x.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>${x.old && x.old.length ? `<p class="sub">Before:</p><ol class="old">${x.old.map(s => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}</details>` : ''}
  </li>`;
}
/* Before/after bars for one dish, per day */
function dishCompare(base, plan, k){
  const M = 60000, H = 3600000;
  const span = (p, t) => { const s = t.who === 'h' ? displayTime(p, t) : sched(p, t); return [s, s + Math.max(1, t.who === 'h' ? (t.dur||5) : len(t)) * M]; };
  const blocksOf = (p, day) => {
    const bl = [];
    for(const t of p.tasks.filter(t => t.r === k && !t.final && dayOf(span(p,t)[0]) === day).sort((a,b) => span(p,a)[0] - span(p,b)[0])){
      const [s, e] = span(p, t), kk = kindOf(t);
      const b = bl.find(x => x.k === kk && s <= x.e + 15*M && (kk !== 'oven' || x.temp === t.oven.temp));
      if(b) b.e = Math.max(b.e, e); else bl.push({k:kk, s, e, temp: t.oven && t.oven.temp});
    }
    return bl.sort((a,b) => a.s - b.s);
  };
  const days = [...new Set([...planDays(base), ...planDays(plan)])].sort((x, y) => x - y).map(day => ({day, a: blocksOf(base, day), b: blocksOf(plan, day)})).filter(x => x.a.length || x.b.length);
  if(!days.length) return '<p class="empty">This dish has no steps.</p>';
  return days.map(({day, a, b}) => {
    const same = JSON.stringify(a.map(x => [x.k,x.s,x.e])) === JSON.stringify(b.map(x => [x.k,x.s,x.e]));
    let a0 = Math.min(...a.concat(b).map(x => x.s)), a1 = Math.max(...a.concat(b).map(x => x.e));
    a0 = Math.floor(a0 / H) * H; a1 = Math.max(a0 + H, Math.ceil(a1 / H) * H);
    const pct = ms => (ms - a0) / (a1 - a0) * 100, step = a1 - a0 > 6*H ? 2*H : H;
    const ticks = []; for(let x = a0; x <= a1; x += step) ticks.push(`<span class="t2-tick" style="left:${pct(x)}%">${esc(fmtShort(x))}</span>`);
    const track = bl => { const ends = []; const bars = bl.map(x => { let row = ends.findIndex(e => e <= x.s); if(row < 0){ row = ends.length; ends.push(x.e); } else ends[row] = x.e; const w = pct(x.e) - pct(x.s); return `<span class="t2-bar todo" style="--kc:${KINDS[x.k].color};--p:0%;left:${pct(x.s)}%;width:max(8px, ${w}%);top:${row*22}px">${x.k === 'oven' && w > 8 ? x.temp + '°' : ''}</span>`; }).join(''); return `<div class="t2-track" style="height:${Math.max(1,ends.length)*22-4}px">${bars || '<span class="sub cmp-none">Nothing this day</span>'}</div>`; };
    if(same) return `<div class="cmp-day"><div class="cmp-dh"><b>${DAY_NAME[day]}</b><span class="sub">No timing changes</span></div></div>`;
    return `<div class="cmp-day"><div class="cmp-dh"><b>${DAY_NAME[day]}</b></div>
      <div class="cmp"><div class="t2-axis"><div class="t2-plot">${ticks.join('')}</div></div>
      <div class="cmp-row"><span class="cmp-l">Before</span>${track(a)}</div>
      <div class="cmp-row"><span class="cmp-l">After</span>${track(b)}</div></div></div>`;
  }).join('');
}
function renderAIReview(){
  const d = S.draft, A = d.ai, plan = d.plan, base = d.base, k = d.recipeId, r = plan.recipes[k];
  const editMode = (d.mode || 'edit') === 'edit', save = !!A.save;
  // the review is about what the Assistant changed: compared with the plan as it was just before it ran
  const ref = A.pre || base;
  const keepBtn = tipBtn('aiKeep', 'Save without the step updates', SKIP_TIP, 'tip-keep');
  const head = `${backRow('aiBack', 'Back to editor')}<section class="card"><div class="card-h pg-h"><h1 class="ed-h">${save ? 'Check the step updates' : 'Review the changes'}</h1></div>
    <p class="sub" style="margin:0">${save ? `You changed the recipe for <b>${esc(r.name)}</b>, so the Assistant updated its steps to match. Nothing is saved yet: approve to save it all, or save your edits without these step updates.${A.msgs.length ? ' Not quite right? Tell the Assistant below.' : ''}`
      : `${A.kind === 'fix' ? 'The Assistant rescheduled ' : 'The Assistant updated the plan for '}<b>${esc(r.name)}</b>. Nothing is saved until you approve it. Not quite right? Tell the Assistant below, or go back to the editor and change steps yourself.`}</p></section>`;
  if(A.busy && !A.msgs.length) return `<div class="wrap review">${head}<section class="card"><div class="thinking-row"><span class="spinner" aria-hidden="true"></span><div><b>${A.kind === 'fix' ? 'Working out new times…' : 'Reading your changes and updating the steps…'}</b><p class="sub" style="margin:0">This usually takes 10 to 30 seconds.</p></div></div><div class="btns">${save ? keepBtn : '<button class="btn" data-act="reviewStop">Stop</button>'}</div></section></div>`;
  if(A.error && !A.msgs.length) return `<div class="wrap review">${head}<section class="card"><div class="alert crit"><p>${esc(A.error)}</p></div><div class="btns"><button class="btn primary" data-act="aiRetry">Try again</button>${save ? keepBtn : '<button class="btn ghost" data-act="aiDiscard">Back to editor</button>'}</div></section></div>`;
  const df = stepDiff(ref, plan, k), n = df.mine.length + df.other.length;
  const iss = planIssues(plan), baseKeys = new Set(planIssues(ref).map(i => i.text)), fresh = iss.filter(i => !baseKeys.has(i.text));
  const pf = plannedFinish(plan), goal = dinnerAt(plan), pf0 = plannedFinish(ref);
  const fit = `<div class="fitrow">${pf > goal ? `<span class="pill crit">Food ready ${esc(fmtTime(pf))}, ${dur(mins(pf-goal))} after your ${esc(fmtTime(goal))} goal</span>` : `<span class="pill good">Everything ready by ${esc(fmtTime(goal))}</span>`}${pf !== pf0 ? ` <span class="sub">(was ${esc(fmtTime(pf0))})</span>` : ''}
    ${fresh.length ? `<span class="pill crit">${fresh.length} new conflict${fresh.length>1?'s':''}</span>` : iss.length ? `<span class="pill neutral">No new conflicts</span>` : `<span class="pill good">No conflicts</span>`}</div>
    ${fresh.length ? `<div class="alerts">${fresh.map(i => `<div class="alert ${i.lv}"><p>${esc(i.text)}</p></div>`).join('')}</div>` : ''}`;
  const timing = `<section class="card"><div class="card-h"><h2>Timing, before and after</h2></div>${fit}${dishCompare(ref, plan, k)}
    <div class="legend t2-legend">${Object.values(KINDS).map(x => `<span class="lg"><i style="background:${x.color}"></i>${x.label}</span>`).join('')}</div></section>`;
  const list = `<section class="card"><div class="card-h"><h2>Step changes</h2><span class="sub">${n || 'None'}</span></div>
    ${df.mine.length ? `<ul class="clist">${df.mine.map(x => changeItem(x, A.why[x.id])).join('')}</ul>` : '<p class="empty">No steps for this dish changed.</p>'}
    ${df.other.length ? `<h3 class="cother">Other dishes moved to make room <span class="sub">${df.other.length}</span></h3><ul class="clist">${df.other.map(x => { const rr = recipeOf(plan, (findTask(plan,x.id) || findTask(ref,x.id) || {}).r); return changeItem(Object.assign({}, x, {title: rr.short + ': ' + x.title}), A.why[x.id]); }).join('')}</ul>` : ''}
  </section>`;
  const first = A.msgs[0];
  const summary = first ? `<section class="card ai-sum"><div class="ai-sum-h">${IC.chat}<b>What the Assistant changed</b></div><p>${esc(first.text)}</p></section>` : '';
  const msgs = A.msgs.slice(1).map((m, i) => m.role === 'user'
    ? `<div class="bubble me">${esc(m.text)}</div>`
    : `<div class="bubble ai">${esc(m.text)}${m.changes && m.changes.length ? `<ul class="chlist">${m.changes.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>`).join('');
  const examples = ['Keep the original start time', 'Use the small pot instead', 'Don\'t move the other dishes', `Make this ahead on ${DAY_NAME[-1]}`];
  const chat = `<section class="card chat-card" aria-labelledby="rv-h"><div class="card-h"><h2 id="rv-h">Tell the Assistant what to change</h2></div>
    <p class="sub" style="margin:0">Say what you'd like done differently. The Assistant updates the plan and the changes above refresh.</p>
    <div class="chat-log rv-log" aria-live="polite">${msgs}${A.busy ? '<div class="bubble ai thinking"><span class="spinner" aria-hidden="true"></span>Updating the plan…</div>' : ''}</div>
    ${A.msgs.length < 2 ? `<div class="chips">${examples.map(x => `<button class="pick" data-act="reviewExample" data-v="${esc(x)}">${esc(x)}</button>`).join('')}</div>` : ''}
    <div class="composer" id="rv-log"><label class="sr" for="rv-input">Tell the Assistant what to change</label>
      <textarea id="rv-input" rows="2" placeholder="e.g. Start the potatoes at 3:30 instead">${esc(A.input||'')}</textarea>
      ${A.busy ? '<button class="btn" data-act="reviewStop">Stop</button>' : '<button class="btn primary" data-act="reviewSend">Send</button>'}</div>
  </section>`;
  const bar = save
    ? `<div class="savebar rv-bar" role="region" aria-label="Save"><div class="savebar-in"><span>${n ? `${n} step change${n>1?'s':''} from the Assistant` : 'No step changes needed'}</span><div class="btns">${n ? keepBtn : ''}<button class="btn primary" data-act="aiApprove" ${A.busy?'disabled':''}>${n ? 'Approve and save' : 'Save'}</button></div></div></div>`
    : `<div class="savebar rv-bar" role="region" aria-label="Approve changes"><div class="savebar-in"><span>${n ? `${n} change${n>1?'s':''} to review` : 'Nothing changed'}</span><div class="btns"><button class="btn ghost" data-act="aiDiscard" aria-label="Undo the Assistant\'s changes">Undo changes</button><button class="btn primary" data-act="aiApprove" ${A.busy?'disabled':''}>${editMode ? 'Approve and save' : 'Keep these changes'}</button></div></div></div>`;
  return `<div class="wrap review">${head}${summary}${timing}${list}${chat}</div>${bar}`;
}
function aiApprove(){
  const d = S.draft; if(!d || !d.ai) return;
  if(d.ai.save) return saveReviewed(false);
  const k = d.recipeId;
  d.ai = null;
  if((d.mode || 'edit') !== 'edit'){ S.view = 'editRecipe'; toast(d.mode === 'review' ? 'Changes kept. Accept the dish when you\'re ready.' : 'Changes kept. Add the dish when you\'re ready.'); render(); window.scrollTo(0,0); return; }
  commitDraft(); S.draft = null; S.recipeTab = k;
  S.view = recipeKeys().includes(k) || (k === 'general' && isHost()) ? 'recipe' : homeView(); render(); window.scrollTo(0,0);
}

