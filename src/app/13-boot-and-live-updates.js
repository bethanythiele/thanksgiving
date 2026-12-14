/* ============ BOOT ============ */
function localKey(){ let k = lsGet('tg-helper-key'); if(!k){ k = 'local-' + Math.random().toString(36).slice(2,10); lsSet('tg-helper-key', k); } return k; }
/* One-time upgrade: plans saved before the steps were rewritten get the new, self-contained step text.
   Only steps whose text is still exactly the original are replaced, so anything edited by hand or by the AI stays as it is. */
function upgradeSteps(plan){
  if(!plan || plan.stepsV >= 2 || typeof LEGACY_STEPS_V1 === 'undefined') return null;
  const p = clone(plan); let n = 0;
  for(const t of p.tasks){
    const old = LEGACY_STEPS_V1[t.id], def = DEFAULT_PLAN.tasks.find(x => x.id === t.id);
    if(!old || !def) continue;
    const cur = JSON.stringify(t.steps || []);
    if(cur === JSON.stringify(old) && cur !== JSON.stringify(def.steps)){ t.steps = clone(def.steps); n++; }
  }
  p.stepsV = 2;
  return {plan: p, n};
}
function applyUpgrade(formatChanged){
  const u = upgradeSteps(S.plan);
  if(u) S.plan = u.plan;
  // The host's phone records the meal's time zone, so guests in other time zones see the same clock times
  const tz = !S.plan.tz && S.me && S.me.role === 'host';
  if(tz) S.plan = Object.assign(clone(S.plan), {tz: DEVICE_TZ});
  if((u || formatChanged || tz) && S.conn !== 'readonly') persist('plan/current', {plan: S.plan, at: Date.now(), by: S.key || 'upgrade'});
}
function validPlan(p){ return p && p.v === 2 && Array.isArray(p.tasks) && p.recipes && p.kitchen && Array.isArray(p.recipeOrder); }
/* Nobody should be left on a loading screen. If the app isn't ready in 15 seconds it reloads once by itself,
   and if it still isn't, it says so and offers a Reload button. */
function watchLoading(){
  const ok = () => S.ready && S.page !== 'joining';
  setTimeout(() => {
    let tried = false; try{ tried = !!sessionStorage.getItem('sc-retried'); }catch(e){}
    if(ok()){ try{ sessionStorage.removeItem('sc-retried'); }catch(e){} return; }
    if(!tried){ try{ sessionStorage.setItem('sc-retried', '1'); }catch(e){} location.reload(); return; }
    S.stuck = true; render();
    const later = setInterval(() => { if(ok()){ clearInterval(later); S.stuck = false; try{ sessionStorage.removeItem('sc-retried'); }catch(e){} render(); } }, 1000);
  }, window.__stuckMs || 15000);
}
async function boot(){
  watchLoading();
  render();
  setInterval(() => { if(S.page || document.getElementById('modal').innerHTML || drag) return; const a = document.activeElement; if(a && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) { document.querySelectorAll('.nowtxt').forEach(n => n.textContent = nowText()); document.querySelectorAll('.rh-time').forEach(n => n.textContent = fmtDT(now())); return; } render(); }, 15000);
  S.noAI = true;
  if(!FIREBASE_CONFIG) return finishLocal();
  try{
    const emu = EMULATOR, ac = !window.__testFirebase && !emu && APPCHECK_SITE_KEY;
    const [A, F, Au, AC] = window.__testFirebase || await Promise.all([import(FB_SDK + 'firebase-app.js'), import(FB_SDK + 'firebase-firestore.js'), import(FB_SDK + 'firebase-auth.js'), ac ? import(FB_SDK + 'firebase-app-check.js').catch(() => null) : null]);   // without App Check only the Assistant stops working
    const app = A.initializeApp(emu ? Object.assign({}, FIREBASE_CONFIG, {projectId: 'demo-sous'}) : FIREBASE_CONFIG);
    setupAppCheck(app, AC);   // before the database and sign-in, as Firebase requires
    let fdb; try{ fdb = F.initializeFirestore ? F.initializeFirestore(app, {experimentalAutoDetectLongPolling: true}) : F.getFirestore(app); }catch(e){ fdb = F.getFirestore(app); }
    if(emu) F.connectFirestoreEmulator(fdb, '127.0.0.1', 8080);
    rootDb = fsAdapter(F, fdb);
    if(!emu) setupGemini(app);
    await startAuth(app, Au, emu);
  }catch(e){ return showPage('offline'); }
  const r = route();
  if(r.kind === 'privacy') return showPage('privacy');
  if(r.kind === 'home') return openHome();
  try{ await ensureUser(); }catch(e){ return showPage('offline'); }
  if(r.kind === 'join') return openInvite(r.eid, r.token);
  return openEvent(r.eid);
}
/* No database (no Firebase config): everything stays on this device */
function finishLocal(){
  S.conn = 'local'; if(!S.key) S.key = localKey();
  const l = lsGet('tg-local2'); if(l){ S.tasks = l.tasks || {}; S.people = l.people || {}; if(planTooNew(l.plan)) S.tooNew = true; else if(validPlan(l.plan)){ const k = upgradeFormat(l.plan); S.plan = k || l.plan; applyUpgrade(!!k); } }
  S.subs = lsGet('tg-subs') || {};
  afterIdentity(); S.ready = true; render();
}
/* Live listeners for the open event (db is scoped to it) */
function connectLive(){
  S.conn = 'loading';
  let gotTasks = false, gotPlan = false, gotPeople = false;
  const loaded = () => { if(gotTasks && gotPlan && gotPeople && !S.ready){ S.ready = true; afterIdentity(); } };
  const loadTimer = setTimeout(() => { if(!S.ready){ S.ready = true; afterIdentity(); } if(S.conn === 'loading'){ S.conn = 'stale'; } render(); }, 10000);
  const onTasks = snap => {
    const m = {}; snap.docs.forEach(x => { if(x.exists) m[x.id] = x.data(); });
    if(S.ready && gotTasks) announceRemote(S.tasks, m);
    S.tasks = m;
    if(!snap.metadata.fromCache){ gotTasks = true; clearTimeout(loadTimer); if(S.conn === 'loading' || S.conn === 'stale') S.conn = 'live'; }
    loaded(); render();
  };
  listen('plan', () => db.doc('plan/current').onSnapshot(snap => {
    if(snap.exists && planTooNew((snap.data()||{}).plan)) S.tooNew = true;
    else if(snap.exists && validPlan((snap.data()||{}).plan)){ const raw = snap.data().plan, k = upgradeFormat(raw); S.plan = k || raw; if(!snap.metadata.fromCache) applyUpgrade(!!k); }
    if(!snap.metadata.fromCache){ gotPlan = true; heard(); }
    loaded(); render();
  }, e => { gotPlan = true; loaded(); listenFailed('plan', e); }));
  listen('tasks', () => db.collection('tasks').onSnapshot(snap => { onTasks(snap); if(!snap.metadata.fromCache) heard(); }, e => { clearTimeout(loadTimer); gotTasks = true; loaded(); listenFailed('tasks', e); }));
  listen('subs', () => db.collection('submissions').onSnapshot(snap => { const m = {}; snap.docs.forEach(x => { if(x.exists) m[x.id] = x.data(); }); S.subs = m; heard(); render(); }, e => listenFailed('subs', e)));
  listen('people', () => db.collection('people').onSnapshot(snap => {
    const m = {}; snap.docs.forEach(x => { if(x.exists) m[x.id] = x.data(); }); S.people = m;
    if(!snap.metadata || !snap.metadata.fromCache){ gotPeople = true; heard(); }
    loaded(); render();
  }, e => { gotPeople = true; loaded(); listenFailed('people', e); }));
  listen('rev', () => db.doc('meta/rev').onSnapshot(snap => { S.revSeen = snap.exists ? ((snap.data()||{}).at || 0) : 0; if(!snap.metadata || !snap.metadata.fromCache) heard(); }, e => listenFailed('rev', e)));
  watchJobs();
  startWatchdog();
}

/* ============ LIVE UPDATES ============
   Firestore pushes every change to everyone straight away. Phones that sleep or switch apps can come back with a dead
   connection, so: listeners restart themselves after an error, every write also stamps meta/rev, and a cheap check
   compares the server's stamp with the last one this device heard. If they don't match, the connection is reopened. */
const LIVE = {unsubs:{}, makers:{}, tries:{}, miss:0, checking:false, revTimer:0, lastCheck:0};
function listen(name, make){ LIVE.makers[name] = make; try{ const u = make(); LIVE.unsubs[name] = typeof u === 'function' ? u : null; }catch(e){ listenFailed(name, e); } }
function listenFailed(name, e){
  if(e && e.code === 'permission-denied'){ if(name === 'rev'){ LIVE.off = true; return; } S.conn = 'readonly'; render(); return; }
  setLive('reconnecting');
  const n = LIVE.tries[name] = (LIVE.tries[name] || 0) + 1;
  setTimeout(() => { try{ LIVE.unsubs[name] && LIVE.unsubs[name](); }catch(_){} listen(name, LIVE.makers[name]); }, Math.min(30000, 1000 * 2 ** Math.min(n, 5)));
}
function heard(){ LIVE.tries = {}; if(S.conn === 'stale') S.conn = 'live'; setLive('live'); }
function setLive(st){
  if(S.live === st) return; S.live = st;
  document.querySelectorAll('.livechip').forEach(el => { el.outerHTML = liveChip(); });
}
function liveChip(){
  if(!db || S.conn === 'local') return '';
  const st = S.live || 'live';
  const label = st === 'live' ? 'Live' : st === 'offline' ? 'Offline' : 'Reconnecting…';
  const tip = st === 'live' ? 'Changes from everyone show up here as they happen' : st === 'offline' ? 'No internet. Your changes will send when you\'re back online' : 'Catching up with everyone else\'s changes';
  return `<span class="livechip ${st}" role="status" title="${tip}"><i aria-hidden="true"></i>${label}</span>`;
}
function bumpRev(){ if(LIVE.off) return; clearTimeout(LIVE.revTimer); LIVE.revTimer = setTimeout(() => { persist('meta/rev', {at: Date.now(), by: S.key || null}); }, 400); }
async function liveCheck(reason){
  if(!db || !db.serverGet || document.hidden || LIVE.checking || LIVE.off) return;
  if(navigator.onLine === false){ setLive('offline'); return; }
  LIVE.checking = true; LIVE.lastCheck = Date.now();
  try{
    const r = await db.serverGet('meta/rev'), at = r.exists ? ((r.data()||{}).at || 0) : 0;
    if(at === (S.revSeen || 0)){ LIVE.miss = 0; setLive('live'); }
    else if(reason === 'back' || ++LIVE.miss >= 2){ LIVE.miss = 0; setLive('reconnecting'); if(db.kick) await db.kick(); setTimeout(() => liveCheck('after'), 3000); }
    else setTimeout(() => liveCheck('again'), 4000);
  }catch(e){ if(e && e.code === 'permission-denied'){ LIVE.off = true; setLive('live'); } else setLive(navigator.onLine === false ? 'offline' : 'reconnecting'); }
  finally{ LIVE.checking = false; }
}
function startWatchdog(){
  setInterval(() => liveCheck('timer'), 20000);
  const back = () => { if(!document.hidden && Date.now() - LIVE.lastCheck > 2000) liveCheck('back'); };
  document.addEventListener('visibilitychange', back);
  window.addEventListener('focus', back);
  window.addEventListener('pageshow', back);
  window.addEventListener('online', () => { setLive('reconnecting'); if(db && db.kick) db.kick().catch(() => {}); setTimeout(() => liveCheck('after'), 2500); });
  window.addEventListener('offline', () => setLive('offline'));
}
/* Tell people when someone else claims, finishes or starts something */
function announceRemote(prev, next){
  const msgs = [];
  for(const [id, n] of Object.entries(next)){
    const o = prev[id] || {};
    if(!n || n.by === S.key || !n.by) continue;
    const t = findTask(S.plan, id); if(!t) continue;
    const who = personName(n.by), title = '"' + t.title + '"';
    if(n.done && !o.done) msgs.push(`${who} finished ${title}`);
    else if(n.offer && n.offer.to === S.key && (!o.offer || o.offer.at !== n.offer.at)) msgs.push(`${personName(n.offer.by)} asked you to do ${title}`);
    else if(n.assignee && n.assignee !== o.assignee) msgs.push(o.offer && o.offer.to === n.assignee ? `${personName(n.assignee)} accepted ${title}` : n.assignee === S.key ? `${who} gave you ${title}` : `${personName(n.assignee)} claimed ${title}`);
    else if(n.declined && (!o.declined || o.declined.at !== n.declined.at)) msgs.push(`${personName(n.declined.by)} said no to ${title}`);
    else if(o.offer && o.offer.to === S.key && !n.offer && !n.assignee) msgs.push(`The request for ${title} was cancelled`);
    else if(!n.assignee && o.assignee && !n.done) msgs.push(`${title} is open again`);
    else if(n.inOvenAt && !o.inOvenAt) msgs.push(`${who} put ${title} in the oven`);
    else if(n.startedAt && !o.startedAt) msgs.push(`${who} started ${title}`);
  }
  if(msgs.length) toast(msgs.length === 1 ? msgs[0] : `${msgs[0]}, plus ${msgs.length - 1} more update${msgs.length > 2 ? 's' : ''}`);
}
function afterIdentity(){
  S.baseKey = S.baseKey || S.key;
  if(S.me && !(S.me.key && S.me.key.startsWith(S.baseKey + '-'))) S.me = null;   // saved identity from another account
  if(S.eid) hostIdentity();
  if(S.me) S.key = S.me.key;
  S.view = S.me ? homeView() : 'landing';
}
/* A button on its own is the main thing to do there, so it shows as primary.
   Secondary only when it sits next to another button (ghost ones count). The ⋮ menu doesn't.
   Add-something and edit buttons in card headers are marked .secondary and stay secondary. */
function promoteLone(root){
  for(const b of root.querySelectorAll('.btn:not(.primary):not(.heat):not(.ghost):not(.link):not(.secondary)')){
    const p = b.parentElement; if(!p) continue;
    if(![...p.querySelectorAll('.btn')].some(x => x !== b)) b.classList.add('primary');
  }
}
new MutationObserver(muts => { for(const m of muts) for(const n of m.addedNodes) if(n.nodeType === 1) promoteLone(n.parentElement || n); })
  .observe(document.body, {childList:true, subtree:true});
