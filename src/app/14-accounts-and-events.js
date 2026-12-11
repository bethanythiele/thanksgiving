/* ============ ACCOUNTS AND EVENTS ============
   Hosts sign in with Google. Guests are signed in without an account (Firebase anonymous sign-in) and join an event
   by opening its invite link. The address says what's open:
     #/                       your events, or the welcome page
     #/e/<event id>           an event
     #/join/<event id>/<code> an invite link
   An event's data lives under events/<id>/ (see firestore.rules). Inside an event, `db` is scoped to that folder,
   so the plan, progress and live-update code works the same as it did before events. */
const AUTH = {api: null, auth: null, user: null};
let rootDb = null;
const LEGACY_FROM = 'thanksgiving-2026';
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const siteUrl = () => location.origin + location.pathname;
const isGoogle = () => !!(AUTH.user && !AUTH.user.isAnonymous);
const firstName = s => String(s || '').trim().split(/\s+/)[0].slice(0, 30);
const nameSlug = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '').slice(0, 24) || 'me';
const meStore = () => S.eid ? 'sc-me:' + S.eid : 'tg-me';
/* Unguessable ids for events and invite links: 64 letters, digits, - and _, so every character carries 6 random bits */
function randomId(n){
  const a = new Uint8Array(n); crypto.getRandomValues(a);
  return [...a].map(b => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[b & 63]).join('');
}
function route(){
  const h = location.hash.replace(/^#\/?/, '').split('/');
  if(h[0] === 'e' && h[1]) return {kind:'event', eid:h[1]};
  if(h[0] === 'join' && h[1] && h[2]) return {kind:'join', eid:h[1], token:h[2]};
  if(h[0] === 'privacy') return {kind:'privacy'};
  return {kind:'home'};
}
/* Moving between events, or between an event and home, starts the page fresh: no listener or draft carries over */
function goRoute(hash){ location.hash = hash; location.reload(); }
function scopedDb(base, prefix){
  return {doc: p => base.doc(prefix + p), collection: p => base.collection(prefix + p), serverTime: base.serverTime,
    serverGet: base.serverGet ? p => base.serverGet(prefix + p) : null, kick: base.kick};
}
function showPage(page){ S.page = page; S.ready = true; closeModal(); render(); window.scrollTo(0, 0); }

/* ---- signing in */
async function startAuth(app, Au){
  AUTH.api = Au; AUTH.auth = Au.getAuth(app);
  AUTH.user = await new Promise(res => {
    let done = false, un = null;
    const finish = u => { if(done) return; done = true; res(u || null); setTimeout(() => { if(un) un(); }); };
    un = Au.onAuthStateChanged(AUTH.auth, finish, () => finish(null));
  });
}
async function ensureUser(){
  if(AUTH.user) return AUTH.user;
  AUTH.user = (await AUTH.api.signInAnonymously(AUTH.auth)).user;
  return AUTH.user;
}
/* A guest who signs in with Google keeps the events they joined: their guest account becomes their Google account.
   If that Google account already exists, it signs in to that one instead. */
async function signInGoogle(){
  const A = AUTH.api; if(!A) return;
  const prov = new A.GoogleAuthProvider();
  if(prov.setCustomParameters) prov.setCustomParameters({prompt: 'select_account'});
  try{
    if(AUTH.user && AUTH.user.isAnonymous){
      try{ await A.linkWithPopup(AUTH.user, prov); }
      catch(e){
        if(!(e && /credential-already-in-use|email-already-in-use/.test(e.code || ''))) throw e;
        const cred = A.GoogleAuthProvider.credentialFromError && A.GoogleAuthProvider.credentialFromError(e);
        if(cred) await A.signInWithCredential(AUTH.auth, cred); else await A.signInWithPopup(AUTH.auth, prov);
      }
    } else await A.signInWithPopup(AUTH.auth, prov);
    location.reload();
  }catch(e){
    const code = (e && e.code) || '';
    if(/popup-closed|cancelled-popup/.test(code)) return;
    toast(/popup-blocked/.test(code) ? 'Your browser blocked the sign-in window. Allow pop-ups for this site, then try again.'
      : /network/.test(code) ? 'Can\'t reach Google right now. Check your connection and try again.'
      : /unauthorized-domain|operation-not-allowed/.test(code) ? 'Google sign-in isn\'t set up for this address yet.'
      : 'Sign-in didn\'t work. Try again.');
  }
}
async function signOutAll(){ try{ await AUTH.api.signOut(AUTH.auth); }catch(e){} goRoute('#/'); }

/* ---- home: your events */
async function openHome(){
  S.page = 'home'; S.home = {loading: true}; S.ready = true; render();
  const H = {hosted: [], invited: [], joined: [], legacy: false};
  if(isGoogle()){
    const uid = AUTH.user.uid, email = String(AUTH.user.email || '').toLowerCase();
    const evs = docs => docs.filter(d => d.exists).map(d => Object.assign({id: d.id}, d.data()));
    try{ H.hosted = evs(await rootDb.where('events', 'hostIds', 'array-contains', uid)); }catch(e){ H.err = true; }
    if(email){ try{ H.invited = evs(await rootDb.where('events', 'cohostEmails', 'array-contains', email)).filter(e => !(e.hostIds || []).includes(uid)); }catch(e){} }
    if(!H.err && !H.hosted.some(e => e.from === LEGACY_FROM) && !lsGet('sc-legacy-hide')){
      try{ H.legacy = (await rootDb.doc('plan/current').get()).exists; }catch(e){}
    }
  }
  const mine = lsGet('sc-events') || {};
  const me = AUTH.user && AUTH.user.uid;   // this device may have been used with another account
  H.joined = Object.entries(mine).filter(([id, v]) => !H.hosted.some(e => e.id === id) && (!v.uid || v.uid === me)).map(([id, v]) => Object.assign({id}, v));
  H.hosted.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  H.joined.sort((a, b) => (b.at || 0) - (a.at || 0));
  S.home = H; render();
}
function eventDateText(date){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return '';
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-US', {timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric'});
}
function eventRow(e, sub){
  return `<button class="evrow" data-act="openEvent" data-id="${esc(e.id)}"><span class="evrow-t"><b>${esc(e.name || 'Untitled event')}</b><span>${esc([eventDateText(e.date), sub].filter(Boolean).join(' · '))}</span></span>${I_CHEV_R}</button>`;
}
function bandHtml(title, small){ return `<div class="band"><span class="app-name">${esc(small || 'Sous Crew')}</span><h1 class="band-t">${esc(title)}</h1></div>`; }
function renderHome(){
  const H = S.home || {loading: true}, g = isGoogle(), uid = AUTH.user && AUTH.user.uid;
  if(H.loading) return bandHtml('Sous Crew') + `<main class="sheet-main"><div class="wrap"><section class="card"><h2>Loading your events…</h2></section></div></main>`;
  const cards = [];
  if(!g) cards.push(`<section class="card hero-in"><h2>Plan a big meal together</h2>
    <p>Sous Crew turns your recipes into one timeline for the whole kitchen: who does what, when the oven is free, and what's running late.</p>
    <div class="btns"><button class="btn primary" data-act="signIn">Sign in with Google to host</button></div>
    <p class="sub" style="margin:0">Helping with someone else's meal? Open the invite link they sent you. You don't need an account.</p></section>`);
  if(H.invited && H.invited.length) cards.push(`<section class="card"><h2>Co-host invitations</h2><div class="evlist">${H.invited.map(e => `<div class="evrow static"><span class="evrow-t"><b>${esc(e.name || 'Untitled event')}</b><span>${esc(eventDateText(e.date))}</span></span><button class="btn small primary" data-act="acceptCohost" data-id="${esc(e.id)}">Accept</button></div>`).join('')}</div></section>`);
  if(H.legacy) cards.push(`<section class="card"><h2>Your Thanksgiving plan</h2>
    <p>Your plan from before sign-in is still here. Move it into your account to keep it. Then it works like any other event, with its own invite link.</p>
    <div class="btns"><button class="btn primary" data-act="migrateLegacy">Move it into my account</button><button class="btn ghost" data-act="hideLegacy">Not now</button></div></section>`);
  if(g) cards.push(`<section class="card"><div class="card-h"><h2>Your events</h2><button class="btn small secondary" data-act="newEvent">${IC.plus2}New event</button></div>
    ${H.err ? '<p class="formerr" role="alert">Couldn\'t load your events. Check your connection and reload.</p>' : ''}
    ${H.hosted.length ? `<div class="evlist">${H.hosted.map(e => eventRow(e, e.owner === uid ? 'Host' : 'Co-host')).join('')}</div>` : H.err ? '' : '<p class="sub" style="margin:0">No events yet. Start one for your next big meal.</p>'}</section>`);
  if(H.joined.length) cards.push(`<section class="card"><h2>Events you've joined</h2><div class="evlist">${H.joined.map(e => eventRow(e, e.host ? 'Host' : '')).join('')}</div></section>`);
  cards.push(`<p class="sub signed-in">${g ? `Signed in as ${esc(AUTH.user.email || AUTH.user.displayName || 'you')} · <button class="btn link" data-act="signOut">Sign out</button> · <button class="btn link" data-act="askDeleteAccount">Delete account</button> · ` : ''}<button class="btn link" data-act="privacy">Privacy</button></p>`);
  return bandHtml(g ? 'Hi, ' + (firstName(AUTH.user.displayName) || 'there') : 'Sous Crew') + `<main class="sheet-main"><div class="wrap home">${cards.join('')}</div></main>`;
}
/* What Sous Crew keeps and who can see it. Keep this in step with firestore.rules and the Assistant setup. */
function renderPrivacy(){
  const sec = (h, p) => `<section class="card"><h2>${h}</h2>${p}</section>`;
  return bandHtml('Privacy') + `<main class="sheet-main"><div class="wrap home privacy">
    ${backRow('goHome', 'Back to your events')}
    ${sec('What Sous Crew keeps', `<p>For each event: the plan, recipes, who's doing what and what's done, and the names people type in. If you host, your Google name and email, so you can sign in and co-hosts can be invited. Guests don't make an account. Their device keeps a random ID so they stay in the event.</p>`)}
    ${sec('Who can see it', `<p>Only an event's hosts and the people who joined it with its invite link. Anyone who has the link can join, so share it only with people you're cooking with. A host can turn the link off and make a new one at any time.</p>`)}
    ${sec('The Assistant', `<p>When you use the Assistant, what you send it (a recipe, a photo, a link or a message) and parts of the plan go to Google's Gemini model through Firebase, to write the answer. Because Sous Crew pays for Gemini, Google doesn't use this to improve its products. Google keeps it for a limited time, only to detect misuse. Each person can make a limited number of Assistant requests a day.</p>`)}
    ${sec('Where it\'s kept', `<p>In Google Firebase. Sous Crew doesn't sell your data, show ads or use analytics. The page loads its font from Google Fonts, and Google's reCAPTCHA checks that Assistant requests come from this site.</p>`)}
    ${sec('Deleting it', `<p>A host can delete an event (menu → Delete this event). That removes its plan, progress and names for everyone. A guest can leave an event (menu → Leave this event), which removes their name from it. A host can delete their account from their events page, which deletes the events they own.</p>`)}
  </div></main>`;
}
function renderOutside(){
  if(S.page === 'home') return renderHome();
  if(S.page === 'privacy') return renderPrivacy();
  const page = (h, p, btns) => bandHtml('Sous Crew') + `<main class="sheet-main"><div class="wrap"><section class="card" role="alert"><h2>${h}</h2><p>${p}</p><div class="btns">${btns}</div></section></div></main>`;
  const homeBtn = `<button class="btn" data-act="goHome">Your events</button>`;
  if(S.page === 'joining') return page('Joining…', 'Opening the invite.', '');
  if(S.page === 'badInvite') return page('This invite link doesn\'t work', 'The host may have turned it off. Ask them for the new link.', homeBtn);
  if(S.page === 'offline') return page('Can\'t reach Sous Crew', 'Check your internet connection, then reload.', `<button class="btn primary" data-act="crashReload">Reload</button>`);
  if(S.page === 'noAccess') return page('You\'re not in this event', 'Ask the host to send you the invite link. Opening it lets you in.'
    + (isGoogle() ? '' : ' Hosting this event? Sign in with the Google account you host with.'),
    (isGoogle() ? '' : `<button class="btn primary" data-act="signIn">Sign in with Google</button>`) + homeBtn);
  return page('Something went wrong', 'Reload the page to try again.', `<button class="btn primary" data-act="crashReload">Reload</button>`);
}

/* ---- starting an event */
function blankPlan(date, dinner){
  const p = clone(DEFAULT_PLAN);
  const serve = p.tasks.find(t => t.final);
  p.recipes = {}; p.recipeOrder = [];
  p.tasks = serve ? [Object.assign(serve, {needs: [], after: [], steps: ['Bring everything to the table. Dinner is served.']})] : [];
  p.kitchen.pots = []; p.kitchen.tools = [];
  return Object.assign(p, {date, dinner, tz: DEVICE_TZ, fmt: PLAN_FMT, setup: {}});
}
function newEventModalHtml(fromId){
  const d = new Date(Date.now() + 7 * 864e5), def = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const mine = S.eid ? [Object.assign({id: S.eid}, S.event)] : ((S.home && S.home.hosted) || []);
  const from = mine.find(e => e.id === fromId);
  return `<h2 id="dlg-h">${from ? 'Make this again' : 'New event'}</h2>
    ${mine.length ? `<label class="field">Start from<select id="ne-from"><option value="">A blank plan</option>${mine.map(e => `<option value="${esc(e.id)}" ${e.id === fromId ? 'selected' : ''}>${esc(e.name || 'Untitled event')}: same dishes and steps</option>`).join('')}</select></label>` : ''}
    <label class="field">Name<input id="ne-name" type="text" maxlength="60" placeholder="Christmas dinner" autocomplete="off" value="${esc(from ? againName(from.name) : '')}"></label>
    <div class="fgrid"><label class="field">Date<input id="ne-date" type="date" value="${def}"></label><label class="field">Dinner time<input id="ne-time" type="time" value="${esc(S.eid && from ? S.plan.dinner : '18:00')}"></label></div>
    <p class="sub" style="margin:0" id="ne-note">${from ? 'Nobody\'s progress, names or chat come along. Check the kitchen if you\'re cooking somewhere else.' : ''}</p>
    <p class="formerr" id="ne-err" role="alert"></p>
    <div class="btns"><button class="btn primary" data-act="createEvent">Create event</button><button class="btn ghost" data-act="close">Cancel</button></div>`;
}
async function createEvent(btn){
  const v = id => (document.getElementById(id) || {}).value || '', err = document.getElementById('ne-err');
  const name = v('ne-name').trim().slice(0, 60), date = v('ne-date'), dinner = validHM(v('ne-time')) || '18:00';
  if(!name){ err.textContent = 'Give the event a name.'; document.getElementById('ne-name').focus(); return; }
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)){ err.textContent = 'Pick a date.'; return; }
  btn.disabled = true; err.textContent = '';
  const eid = randomId(20), uid = AUTH.user.uid, from = v('ne-from');
  try{
    const plan = from ? await planForCopy(from, date, dinner) : blankPlan(date, dinner);
    await rootDb.doc('events/' + eid).set(Object.assign({name, owner: uid, hostIds: [uid], cohostEmails: [], date, createdAt: Date.now()}, from ? {copiedFrom: from} : {}));
    await rootDb.doc(`events/${eid}/plan/current`).set({plan, at: Date.now(), by: uid});
    goRoute('#/e/' + eid);
  }catch(e){ btn.disabled = false; err.textContent = 'Couldn\'t create the event. Check your connection and try again.'; }
}

/* ---- opening an event */
function rememberEvent(){
  const all = lsGet('sc-events') || {};
  all[S.eid] = {name: S.event.name || '', date: S.event.date || '', host: !!S.hostUser, at: Date.now(), uid: S.uid};
  lsSet('sc-events', all);
}
async function openEvent(eid){
  if(!ID_RE.test(eid)) return showPage('noAccess');
  let snap = null;
  try{ snap = await rootDb.doc('events/' + eid).get(); }
  catch(e){ if(!(e && e.code === 'permission-denied')) return showPage('offline'); }
  if(!snap || !snap.exists) return showPage('noAccess');
  S.page = null; S.eid = eid; S.event = snap.data(); S.uid = AUTH.user.uid;
  S.hostUser = (S.event.hostIds || []).includes(S.uid);
  rememberEvent();
  db = scopedDb(rootDb, `events/${eid}/`);
  S.key = S.baseKey = S.uid;
  S.me = lsGet(meStore());
  if(S.me && (!String(S.me.key || '').startsWith(S.uid + '-') || (S.me.role === 'host' && !S.hostUser))) S.me = null;
  if(!S.me && S.hostUser){ const name = firstName(AUTH.user.displayName) || 'Host'; S.me = {key: S.uid + '-' + nameSlug(name), name, role: 'host'}; S.autoHost = true; }
  listen('event', () => rootDb.doc('events/' + eid).onSnapshot(s => {
    if(!s.exists){ showPage('noAccess'); return; }
    S.event = s.data(); const was = S.hostUser; S.hostUser = (S.event.hostIds || []).includes(S.uid);
    if(was && !S.hostUser && S.me && S.me.role === 'host'){ S.me = null; lsSet(meStore(), null); S.view = 'landing'; }
    render();
  }, e => { if(e && e.code === 'permission-denied') showPage('noAccess'); else listenFailed('event', e); }));
  connectLive();
}
/* After the plan and people load: a host's own name on the plan, made the first time they open the event */
function hostIdentity(){
  if(!S.autoHost || !S.me) return;
  S.autoHost = false;
  const mine = Object.entries(S.people).find(([k, p]) => k.startsWith(S.uid + '-') && roleOf(p) === 'host');
  if(mine) S.me = {key: mine[0], name: mine[1].name || S.me.name, role: 'host'};
  lsSet(meStore(), S.me);
  if(!S.people[S.me.key]) savePerson(S.me.key, {name: S.me.name, role: 'host', joinedAt: Date.now()});
}

/* ---- the Assistant's daily cap: each request is counted in ai/<uid> first (the rules cap it per day:
   200 for hosts, 30 for guests). If counting fails for any other reason, like being offline, the request goes ahead. */
const AI_DAILY = {host: 200, guest: 30};
async function aiTicket(){
  if(!S.eid || !db || !db.serverTime || !S.uid) return;
  const path = 'ai/' + S.uid;
  let cur = null; try{ const s = await db.doc(path).get(); cur = s.exists ? s.data() : null; }catch(e){}
  const ms = cur && cur.at ? (cur.at.toMillis ? cur.at.toMillis() : Number(cur.at)) : 0;
  const sameDay = !!cur && Math.floor(ms / 864e5) === Math.floor(Date.now() / 864e5);
  const tries = cur ? (sameDay ? [cur.n + 1, 1] : [1, cur.n + 1]) : [1];   // the second guess covers a phone clock on the other side of midnight (UTC)
  for(const n of tries){
    try{ await db.doc(path).set({at: db.serverTime(), n}); return; }
    catch(e){ if(!(e && e.code === 'permission-denied')) return; }
  }
  throw {code: 'daily_limit'};
}
const dailyLimitText = () => `You've used today's ${S.hostUser ? AI_DAILY.host : AI_DAILY.guest} Assistant requests. They start again tomorrow. You can still make changes by hand.`;

/* ---- invite links */
async function openInvite(eid, token){
  if(!ID_RE.test(eid) || !ID_RE.test(token)) return showPage('badInvite');
  showPage('joining');
  let invite = null, inside = false;
  try{ const s = await rootDb.doc(`events/${eid}/invites/${token}`).get(); invite = s.exists; }
  catch(e){ if(!(e && e.code === 'permission-denied')) return showPage('offline'); }
  // already in? (a host, or someone who joined before). An invited co-host can read the event but isn't in it yet.
  try{ const ev = await rootDb.doc('events/' + eid).get(); inside = ev.exists && (ev.data().hostIds || []).includes(AUTH.user.uid); }catch(e){}
  if(!inside){ try{ inside = (await rootDb.doc(`events/${eid}/members/${AUTH.user.uid}`).get()).exists; }catch(e){} }
  if(!inside){
    if(!invite) return showPage('badInvite');
    try{ await rootDb.doc(`events/${eid}/members/${AUTH.user.uid}`).set({invite: token, at: Date.now()}); }
    catch(e){ return showPage(e && e.code === 'permission-denied' ? 'badInvite' : 'offline'); }
  }
  history.replaceState(null, '', '#/e/' + eid);
  S.page = null; S.ready = false;
  return openEvent(eid);
}
async function inviteLink(fresh){
  if(S.inviteToken && !fresh) return siteUrl() + '#/join/' + S.eid + '/' + S.inviteToken;
  let token = null;
  if(!fresh){ const list = await db.collection('invites').get(); const d = list.docs.find(x => x.exists); token = d ? d.id : null; }
  if(!token){
    token = randomId(22);
    await db.doc('invites/' + token).set({by: S.uid, at: Date.now(), eventName: S.event.name || '', hostName: (S.me && S.me.name) || ''});
  }
  S.inviteToken = token;
  return siteUrl() + '#/join/' + S.eid + '/' + token;
}
function inviteModalHtml(link, err){
  const body = err ? `<p class="formerr" role="alert">${esc(err)}</p>`
    : !link ? '<p class="sub">Making your link…</p>'
    : `<div class="linkbox"><input id="inv-link" type="text" readonly value="${esc(link)}" aria-label="Invite link"><button class="btn primary" data-act="copyInvite">Copy link</button></div>
      ${navigator.share ? '<div class="btns"><button class="btn" data-act="shareInvite">Share…</button></div>' : ''}`;
  return `<div class="card-h dlg-h"><h2 id="dlg-h">Invite people</h2>${xClose()}</div>
    <p style="margin:0">Send this link to your helpers and dish owners. They open it, type their name, and they're in. No account needed.</p>
    ${body}
    <p class="sub" style="margin:0">Anyone with the link can join and change the plan, so share it only with people you're cooking with.</p>
    ${link ? `<div class="btns"><button class="btn ghost" data-act="resetInvite">Turn off this link and make a new one</button></div>` : ''}`;
}
async function openInviteModal(fresh){
  const show = (link, err) => { const dlg = document.querySelector('.dialog[data-kind="invite"]'); if(dlg) dlg.innerHTML = inviteModalHtml(link, err); };
  if(!document.querySelector('.dialog[data-kind="invite"]')) openModal('invite');
  else show(null);
  try{
    if(fresh && S.inviteToken){ await db.doc('invites/' + S.inviteToken).delete(); S.inviteToken = null; }
    show(await inviteLink(fresh));
    if(fresh) toast('The old link is off. People who already joined keep their place.');
  }catch(e){ show(null, 'Couldn\'t make the link. Check your connection and try again.'); }
}
async function copyInvite(){
  const el = document.getElementById('inv-link'); if(!el) return;
  try{ await navigator.clipboard.writeText(el.value); toast('Link copied.'); setupDone('invite'); }
  catch(e){ el.select(); toast('Select the link and copy it.'); }
}
/* Ticks a step of the new-event checklist (see setupCard) */
function setupDone(step){ if(S.plan && S.plan.setup && !S.plan.setup[step] && isHost()){ const p = clone(S.plan); p.setup[step] = true; savePlan(p); } }

/* ---- co-hosts: only the owner adds or removes them, by the email they sign in to Google with */
const isOwner = () => !!(S.event && S.uid && S.event.owner === S.uid);
function hostName(uid){
  if(uid === S.uid) return 'You';
  const p = Object.entries(S.people).find(([k, x]) => k.startsWith(uid + '-') && roleOf(x) === 'host');
  return p ? p[1].name : 'A co-host who hasn\'t opened the event yet';
}
function cohostModalHtml(err){
  const ev = S.event || {}, own = isOwner();
  const hosts = (ev.hostIds || []).map(uid => `<div class="evrow static"><span class="evrow-t"><b>${esc(hostName(uid))}</b><span>${uid === ev.owner ? 'Owner' : 'Co-host'}</span></span>${own && uid !== ev.owner ? `<button class="btn small ghost" data-act="removeCohost" data-id="${esc(uid)}">Remove</button>` : ''}</div>`).join('');
  const pending = (ev.cohostEmails || []).map(em => `<div class="evrow static"><span class="evrow-t"><b>${esc(em)}</b><span>Invited · waiting for them to sign in</span></span>${own ? `<button class="btn small ghost" data-act="cancelCohost" data-v="${esc(em)}">Cancel</button>` : ''}</div>`).join('');
  return `<div class="card-h dlg-h"><h2 id="dlg-h">Co-hosts</h2>${xClose()}</div>
    <p style="margin:0">Co-hosts run the event with you: every dish, the schedule and the Assistant. They sign in with Google.</p>
    <div class="evlist">${hosts}${pending}</div>
    ${own ? `<label class="field">Their Google email<input id="ch-email" type="email" autocomplete="off" placeholder="name@gmail.com"></label>
      <p class="formerr" id="ch-err" role="alert">${esc(err || '')}</p>
      <div class="btns"><button class="btn primary" data-act="addCohost">Invite co-host</button></div>
      <p class="sub" style="margin:0">Then send them ${esc(siteUrl())}. When they sign in with that email, the invitation is waiting on their home page.</p>`
      : `<div class="btns"><button class="btn ghost" data-act="leaveCohost">Stop co-hosting this event</button></div>`}`;
}
function showCohosts(err){ const dlg = document.querySelector('.dialog[data-kind="cohosts"]'); if(dlg) dlg.innerHTML = cohostModalHtml(err); else openModal('cohosts'); }
async function saveEvent(next, okMsg){
  try{ await rootDb.doc('events/' + S.eid).set(next); S.event = next; showCohosts(); if(okMsg) toast(okMsg); return true; }
  catch(e){ showCohosts('Couldn\'t save that. Check your connection and try again.'); return false; }
}
async function addCohost(){
  const el = document.getElementById('ch-email'), em = String(el && el.value || '').trim().toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return showCohosts('Enter the email address they use with Google.');
  const ev = S.event;
  if((ev.cohostEmails || []).includes(em)) return showCohosts('They\'re already invited.');
  if((ev.hostIds || []).length + (ev.cohostEmails || []).length >= 20) return showCohosts('An event can have up to 20 hosts.');
  await saveEvent(Object.assign({}, ev, {cohostEmails: [...(ev.cohostEmails || []), em]}), 'Invited. Send them the link to Sous Crew.');
}
async function acceptCohost(eid, btn){
  const h = (S.home && S.home.invited || []).find(e => e.id === eid); if(!h) return;
  const uid = AUTH.user.uid, em = String(AUTH.user.email || '').toLowerCase();
  const {id, ...ev} = h;
  btn.disabled = true;
  try{
    await rootDb.doc('events/' + eid).set(Object.assign({}, ev, {hostIds: [...ev.hostIds, uid], cohostEmails: ev.cohostEmails.filter(x => x !== em)}));
    goRoute('#/e/' + eid);
  }catch(e){ btn.disabled = false; toast('Couldn\'t accept. Check your connection and try again.'); }
}

/* ---- Thanksgiving 2026, saved before events: copied into an event in the host's account.
   The host's old name key becomes their account's key, so "done by you" still means them. */
async function migrateLegacy(btn){
  btn.disabled = true; toast('Moving your plan…');
  try{
    const one = async p => { const s = await rootDb.doc(p).get(); return s.exists ? s.data() : null; };
    const all = async c => { const q = await rootDb.collection(c).get(); const m = {}; q.docs.forEach(d => { if(d.exists) m[d.id] = d.data(); }); return m; };
    const [plan, tasks, people, subs, chat, rev] = await Promise.all([one('plan/current'), all('tasks'), all('people'), all('submissions'), one('chats/host'), one('meta/rev')]);
    if(!plan || !validPlan(plan.plan)) throw new Error('no plan');
    const uid = AUTH.user.uid;
    const oldHost = Object.keys(people).find(k => roleOf(people[k]) === 'host');
    const name = (oldHost && people[oldHost].name) || firstName(AUTH.user.displayName) || 'Host';
    const newHost = uid + '-' + nameSlug(name);
    const swap = o => oldHost ? JSON.parse(JSON.stringify(o).split(JSON.stringify(oldHost)).join(JSON.stringify(newHost))) : o;
    const p = upgradeFormat(plan.plan) || plan.plan; if(!p.tz) p.tz = DEVICE_TZ;
    const eid = randomId(20), E = `events/${eid}/`;
    const ev = {name: 'Thanksgiving 2026', owner: uid, hostIds: [uid], cohostEmails: [], date: p.date || DEFAULT_DATE, createdAt: Date.now()};
    await rootDb.doc('events/' + eid).set(ev);
    const writes = [[E + 'plan/current', swap(Object.assign({}, plan, {plan: p}))]];
    for(const [k, v] of Object.entries(swap(tasks))) writes.push([E + 'tasks/' + k, v]);
    for(const [k, v] of Object.entries(swap(people))) writes.push([E + 'people/' + k, k === newHost ? Object.assign({}, v, {role: 'host'}) : v]);
    for(const [k, v] of Object.entries(swap(subs))) writes.push([E + 'submissions/' + k, v]);
    if(chat) writes.push([E + 'chats/host', swap(chat)]);
    if(rev) writes.push([E + 'meta/rev', rev]);
    for(let i = 0; i < writes.length; i += 20) await Promise.all(writes.slice(i, i + 20).map(([path, d]) => rootDb.doc(path).set(d)));
    // marked last, so a move that stopped partway is offered again
    await rootDb.doc('events/' + eid).set(Object.assign({}, ev, {from: LEGACY_FROM}));
    lsSet('sc-me:' + eid, {key: newHost, name, role: 'host'});
    goRoute('#/e/' + eid);
  }catch(e){ btn.disabled = false; toast('Couldn\'t move the plan. Check your connection and try again.'); }
}

/* ---- your dishes: recipes from your other events, copied into this one */
function loadLibrary(){
  if(S.lib) return;
  S.lib = {loading: true};
  (async () => {
    try{
      const evs = (await rootDb.where('events', 'hostIds', 'array-contains', S.uid)).filter(d => d.exists && d.id !== S.eid).map(d => Object.assign({id: d.id}, d.data()));
      const items = [];
      await Promise.all(evs.map(async e => {
        try{
          const s = await rootDb.doc(`events/${e.id}/plan/current`).get(), p = s.exists && s.data().plan;
          if(p && validPlan(p)) for(const k of p.recipeOrder) if(p.recipes[k]) items.push({event: e.name || 'Untitled event', date: e.date || '', key: k, name: p.recipes[k].name, plan: upgradeFormat(p) || p});
        }catch(err){}
      }));
      items.sort((a, b) => String(b.date).localeCompare(String(a.date)) || a.name.localeCompare(b.name));
      S.lib = {items};
    }catch(e){ S.lib = {error: true}; }
    render();
  })();
}
function libraryHtml(){
  const L = S.lib || {loading: true};
  if(L.loading) return '<p class="sub" style="margin:0">Looking through your other events…</p>';
  if(L.error) return '<p class="formerr" role="alert">Couldn\'t load your other events. Check your connection and try again.</p>';
  if(!L.items.length) return '<p class="sub" style="margin:0">Dishes from your other events show up here, so you can cook them again. You don\'t have any yet.</p>';
  const have = new Set(Object.values(S.plan.recipes).map(r => String(r.name).toLowerCase()));
  return `<p class="sub" style="margin:0">Add a dish you've made before. It comes with its steps and prep jobs, timed for this dinner.</p>
    <div class="evlist">${L.items.map((it, i) => `<div class="evrow static"><span class="evrow-t"><b>${esc(it.name)}</b><span>${esc(it.event)}</span></span>${have.has(String(it.name).toLowerCase()) ? '<span class="sub">In this plan</span>' : `<button class="btn small secondary" data-act="addFromLib" data-v="${i}">Add</button>`}</div>`).join('')}</div>`;
}
/* One recipe and its steps from another plan, fitted into this one: new ids where they'd clash, links to steps
   that didn't come along dropped, equipment this kitchen doesn't list left out (and named, so the host can add it),
   and dinner day's afternoon moved if dinner is at a different time. */
function copyRecipe(plan, src, rk){
  const p = clone(plan), r = clone(src.recipes[rk]);
  let key = rk; while(p.recipes[key]) key = rid(rk + '-');
  const tasks = src.tasks.filter(t => t.r === rk && !t.final && !t.adhoc).map(t => clone(t));
  const taken = new Set(p.tasks.map(t => t.id)), idMap = {};
  for(const t of tasks){ let id = t.id; while(taken.has(id)) id = rid('c-'); taken.add(id); idMap[t.id] = id; }
  const kitchen = new Set(equip(p).map(x => x.id)), names = {}, missing = new Set();
  for(const x of equip(src)) names[x.id] = x.name;
  for(const t of tasks){
    t.id = idMap[t.id]; t.r = key;
    if(Array.isArray(t.needs)) t.needs = t.needs.map(id => idMap[id]).filter(Boolean);
    if(t.after){ if(idMap[t.after.id]) t.after.id = idMap[t.after.id]; else delete t.after; }
    if(t.for){ if(idMap[t.for.id]) t.for.id = idMap[t.for.id]; else delete t.for; }
    if(t.uses){ for(const k of Object.keys(t.uses)) if(!kitchen.has(k) && !isLegacyBurner(k) && names[k]) missing.add(names[k]); t.uses = normUses(p, t.uses); }
  }
  const delta = toMin(p.dinner) - toMin(src.dinner || p.dinner);
  if(delta) shiftAfternoon(tasks, delta);
  p.recipes[key] = r; p.recipeOrder.push(key); p.tasks.push(...tasks);
  return {plan: p, recipeId: key, missing: [...missing]};
}
function addFromLib(i){
  const it = S.lib && S.lib.items && S.lib.items[+i]; if(!it) return;
  const c = copyRecipe(S.plan, it.plan, it.key);
  S.draft = {kind: 'recipe', mode: 'new', plan: c.plan, base: clone(S.plan), recipeId: c.recipeId, own: false, ownerKey: null};
  S.add = null; S.openTask = null; S.view = 'editRecipe'; render(); window.scrollTo(0, 0);
  if(c.missing.length) toast(`This kitchen doesn't list ${c.missing.join(', ')}. If you have ${c.missing.length > 1 ? 'them' : 'it'}, add ${c.missing.length > 1 ? 'them' : 'it'} in Kitchen setup.`);
}

/* ---- make this again: a new event from an earlier one's plan, with no progress, people or chat */
function againName(name){ const y = /\b(20\d\d)\b/.exec(name || ''); return y ? name.replace(y[1], String(+y[1] + 1)) : (name ? name + ' (again)' : ''); }
async function planForCopy(eid, date, dinner){
  const s = await rootDb.doc(`events/${eid}/plan/current`).get();
  if(!s.exists || !validPlan(s.data().plan)) throw new Error('no plan');
  const src = s.data().plan, p = clone(upgradeFormat(src) || src);
  p.tasks = p.tasks.filter(t => !t.adhoc);
  if(p.dinner && dinner !== p.dinner) shiftAfternoon(p.tasks, toMin(dinner) - toMin(p.dinner));
  delete p.name;
  return Object.assign(p, {date, dinner, tz: DEVICE_TZ, fmt: PLAN_FMT, setup: {dishes: true}});
}

/* ---- deleting and leaving */
const EVENT_PARTS = ['tasks', 'people', 'submissions', 'chats', 'meta', 'invites', 'ai', 'plan', 'members'];
async function deleteEventData(eid){
  for(const c of EVENT_PARTS){
    const base = `events/${eid}/${c}`, q = await rootDb.collection(base).get();
    const ids = q.docs.filter(d => d.exists).map(d => d.id);
    for(let i = 0; i < ids.length; i += 20) await Promise.all(ids.slice(i, i + 20).map(id => rootDb.doc(base + '/' + id).delete()));
  }
  await rootDb.doc('events/' + eid).delete();
}
/* A guest leaving: their names on the plan and their Assistant count go, then their membership */
async function leaveEventData(eid, uid){
  const people = await rootDb.collection(`events/${eid}/people`).get();
  for(const d of people.docs) if(d.exists && d.id.startsWith(uid + '-')) await rootDb.doc(`events/${eid}/people/${d.id}`).delete();
  try{ await rootDb.doc(`events/${eid}/ai/${uid}`).delete(); }catch(e){}
  await rootDb.doc(`events/${eid}/members/${uid}`).delete();
}
function forgetEvent(eid){ const all = lsGet('sc-events') || {}; delete all[eid]; lsSet('sc-events', all); lsSet('sc-me:' + eid, null); }
function confirmModalHtml(h, p, act, label){
  return `<h2 id="dlg-h">${esc(h)}</h2><p style="margin:0">${p}</p><p class="formerr" id="cf-err" role="alert"></p>
    <div class="btns"><button class="btn primary danger" data-act="${act}">${esc(label)}</button><button class="btn ghost" data-act="close" data-autofocus>Cancel</button></div>`;
}
async function busy(btn, work, failMsg){
  btn.disabled = true; const err = document.getElementById('cf-err');
  try{ await work(); }
  catch(e){ btn.disabled = false; if(err) err.textContent = failMsg; }
}
async function deleteAccount(btn){
  await busy(btn, async () => {
    const uid = AUTH.user.uid, H = S.home || {};
    for(const e of (H.hosted || [])){
      if(e.owner === uid) await deleteEventData(e.id);
      else { const {id, ...ev} = e; await rootDb.doc('events/' + id).set(Object.assign({}, ev, {hostIds: ev.hostIds.filter(x => x !== uid)})); }
    }
    for(const e of (H.joined || [])){ try{ await leaveEventData(e.id, uid); }catch(err){} }
    const A = AUTH.api;
    try{ await AUTH.user.delete(); }
    catch(e){
      if(!(e && e.code === 'auth/requires-recent-login')) throw e;
      await A.reauthenticateWithPopup(AUTH.user, new A.GoogleAuthProvider());
      await AUTH.user.delete();
    }
    try{ localStorage.clear(); }catch(e){}
    goRoute('#/');
  }, 'Couldn\'t finish deleting. Check your connection and try again. Anything already deleted stays deleted.');
}

/* ---- buttons for all of the above (the main click handler sends unknown actions here) */
const ACCOUNT_ACTS = {
  signIn: () => signInGoogle(),
  signOut: () => signOutAll(),
  goHome: () => goRoute('#/'),
  openEvent: el => goRoute('#/e/' + el.dataset.id),
  newEvent: () => openModal('newEvent'),
  createEvent: el => createEvent(el),
  acceptCohost: el => acceptCohost(el.dataset.id, el),
  migrateLegacy: el => migrateLegacy(el),
  hideLegacy: () => { lsSet('sc-legacy-hide', true); S.home.legacy = false; render(); },
  openInvite: () => { closeModal(); openInviteModal(false); },
  resetInvite: () => openInviteModal(true),
  copyInvite: () => copyInvite(),
  shareInvite: () => { const el = document.getElementById('inv-link'); if(el && navigator.share) navigator.share({title: S.event.name || 'Sous Crew', text: 'Join me in Sous Crew', url: el.value}).then(() => setupDone('invite'), () => {}); },
  hideSetup: () => setupDone('hidden'),
  addFromLib: el => addFromLib(el.dataset.v),
  makeAgain: () => { closeModal(); openModal('newEvent', S.eid); },
  privacy: () => goRoute('#/privacy'),
  askDeleteEvent: () => { closeModal(); openModal('deleteEvent'); },
  deleteEvent: el => busy(el, async () => { await deleteEventData(S.eid); forgetEvent(S.eid); goRoute('#/'); }, 'Couldn\'t delete everything. Check your connection and try again.'),
  askLeave: () => { closeModal(); openModal('leaveEvent'); },
  leaveEvent: el => busy(el, async () => { await leaveEventData(S.eid, S.uid); forgetEvent(S.eid); goRoute('#/'); }, 'Couldn\'t leave. Check your connection and try again.'),
  askDeleteAccount: () => openModal('deleteAccount'),
  deleteAccount: el => deleteAccount(el),
  openCohosts: () => { closeModal(); openModal('cohosts'); },
  addCohost: () => addCohost(),
  cancelCohost: el => saveEvent(Object.assign({}, S.event, {cohostEmails: (S.event.cohostEmails || []).filter(x => x !== el.dataset.v)}), 'Invitation cancelled.'),
  removeCohost: el => saveEvent(Object.assign({}, S.event, {hostIds: (S.event.hostIds || []).filter(x => x !== el.dataset.id)}), 'Removed.'),
  leaveCohost: async () => {
    try{ await rootDb.doc('events/' + S.eid).set(Object.assign({}, S.event, {hostIds: (S.event.hostIds || []).filter(x => x !== S.uid)})); lsSet(meStore(), null); goRoute('#/'); }
    catch(e){ showCohosts('Couldn\'t save that. Check your connection and try again.'); }
  }
};
/* New event dialog: picking an event to start from fills in its next name and its dinner time */
document.addEventListener('change', async e => {
  if(!e.target || e.target.id !== 'ne-from') return;
  const id = e.target.value, name = document.getElementById('ne-name'), time = document.getElementById('ne-time'), note = document.getElementById('ne-note');
  const ev = [...((S.home && S.home.hosted) || []), ...(S.eid ? [Object.assign({id: S.eid}, S.event)] : [])].find(x => x.id === id);
  if(note) note.textContent = id ? 'Nobody\'s progress, names or chat come along. Check the kitchen if you\'re cooking somewhere else.' : '';
  if(!ev) return;
  if(name && !name.value.trim()) name.value = againName(ev.name);
  try{ const s = await rootDb.doc(`events/${id}/plan/current`).get(); const p = s.exists && s.data().plan; if(p && p.dinner && time) time.value = p.dinner; }catch(err){}
});
