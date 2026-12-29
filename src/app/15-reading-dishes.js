/* ============ ADD DISHES: read several recipes at once ============
   The person lists dishes (a link, photos or pasted text each) and taps Read. That makes a job:
     events/{eid}/jobs/{jid}            who asked, how many dishes, and how each one is going (d0, d1, …)
       inputs/{i}                       dish i as it was given (link, text, how many photos) and the Assistant's prompt
       images/{i}-{n}                   its photos, shrunk to a JPEG of at most 1600 px
       results/{i}                      what the Assistant read, as JSON text
   The Assistant reads every dish at the same time, one request each. When the server function is set up
   (config/features.serverReading), Google's servers do it and the person can close the app. Otherwise, or if the
   server doesn't pick the job up, this page does it, and carries on where it left off whenever the app is open.
   The dashboard shows each job, and the review opens once the reading is done.
   A dish can also be one the host made at another event ("lib"): it already has its steps, so it rides along on the job
   (job.lib: which event and recipe) and joins the others in the review. If every dish is one of those, there's no
   job: the review opens right away. */
const BULK_MAX = 12, PHOTO_MAX = 4, JOB_WAIT_SERVER = 45000, JOB_STALE_PAGE = 3 * 60000, JOB_STALE_SERVER = 15 * 60000;
const DEV_ID = (() => { try{ let d = sessionStorage.getItem('sc-dev'); if(!d){ d = Math.random().toString(36).slice(2, 10); sessionStorage.setItem('sc-dev', d); } return d; }catch(e){ return Math.random().toString(36).slice(2, 10); } })();
const tms = v => !v ? 0 : v.toMillis ? v.toMillis() : Number(v) || 0;
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : (many || one + 's'));
const dishCount = n => plural(n, 'dish', 'dishes');
const serverReading = () => !!(S.features && S.features.serverReading);
/* Reading several dishes needs an event, the jobs list, and the Assistant (here or on the server) */
function bulkOK(){ return !!(S.eid && db && db.query && S.uid && !S.jobsOff && (gemini || serverReading())); }

/* ---- the Add dishes screen */
const newItem = mode => ({id: rid('q'), mode: mode && mode !== 'lib' ? mode : (gemini || serverReading() ? 'link' : 'text'), url: '', text: '', files: [], lib: '', err: ''});
// Nothing given for it yet
const blankItem = it => it.mode === 'link' ? !it.url.trim() : it.mode === 'photo' ? !it.files.length : it.mode === 'lib' ? !it.lib : !it.text.trim();
const libOn = () => !!(S.eid && S.hostUser && isGoogle());
// A dish from another event, by "eventId:recipeKey"
const libItem = v => { const [e, k] = String(v).split(':'); return ((S.lib && S.lib.items) || []).find(x => x.eid === e && x.key === k) || null; };
function bulkState(){ return S.bulk || (S.bulk = {items: [newItem()], own: !isHost(), error: '', busy: false}); }
/* Several dishes at once only from the new-event checklist (bulk.multi); everywhere else it's one dish */
const bulkMulti = () => { const B = bulkState(); return !!B.multi || B.items.length > 1; };
ACTS.addDishes = () => { go('addDish'); bulkState().multi = true; render(); };
function renderAddDishes(){
  const B = bulkState(), n = B.items.length, multi = bulkMulti(), count = Math.max(1, B.items.filter(it => !blankItem(it)).length), label = bulkLabel();
  if(libOn()) loadLibrary();
  return `<div class="wrap">${backLink('addDish')}<section class="card add-card">
    <div class="card-h pg-h"><h1 class="ed-h">${multi ? 'Add dishes' : 'Add a dish'}</h1></div>
    <p class="sub" style="margin:0">${multi ? 'Add every dish you\'re making, then review them together. The Assistant reads each recipe, splits it into steps, and times them all into one plan for the whole meal.' : 'Add a link, a photo or the recipe text. The Assistant splits it into timed steps and fits them into the plan for the whole meal.'}</p>
    ${multi ? `<ol class="dishq" aria-label="Dishes to add">${B.items.map((it, i) => itemHtml(it, i, n)).join('')}</ol>` : itemHtml(B.items[0], 0, 1, true)}
    ${!multi ? '' : n < BULK_MAX ? `<div class="btns"><button class="btn small secondary dq-more" data-act="bulkAdd" ${B.busy ? 'disabled' : ''}>${IC.plus2}Add another dish</button></div>` : `<p class="sub" style="margin:0">That's ${BULK_MAX}, the most at once. Add these, then add more.</p>`}
    ${isHost() ? '' : `<label class="check-field"><input type="checkbox" id="bulk-own" ${B.own ? 'checked' : ''}> I'm making ${n === 1 ? 'this dish' : 'these dishes'}</label>`}
    <div class="actionbar">
      ${B.error ? `<p class="formerr" role="alert">${esc(B.error)}</p>` : ''}
      ${B.busy ? `<div class="thinking" role="status"><span class="spinner" aria-hidden="true"></span><span>Sending ${count === 1 ? 'the recipe' : 'the recipes'}…</span></div>` : ''}
      <div class="btns"><button class="btn primary" data-act="bulkRead" ${B.busy ? 'disabled' : ''}>${label}</button></div>
      <p class="sub dq-alt">Or <button class="btn link" data-act="go" data-v="importDish" ${B.busy ? 'disabled' : ''}>use Claude instead</button></p>
    </div>
  </section></div>`;
}
// The button says what happens next: reading, or straight to the review when every dish is one made before
function bulkLabel(){
  const given = bulkState().items.filter(it => !blankItem(it)), lib = given.filter(it => it.mode === 'lib').length, n = Math.max(1, given.length);
  if(!bulkMulti()) return lib && lib === given.length ? 'Review dish' : 'Add dish';
  return lib && lib === given.length ? `Review ${dishCount(n)}` : `Add ${dishCount(n)}`;
}
function itemHtml(it, i, n, single){
  const name = single ? 'the dish' : `dish ${i + 1}`, mode = it.mode, id = it.id, lib = mode === 'lib';
  const seg = ['link', 'photo', 'text'].map(m => `<button data-act="bulkMode" data-id="${id}" data-v="${m}" aria-pressed="${mode === m}">${m === 'link' ? 'Link' : m === 'photo' ? 'Photo' : 'Paste'}</button>`).join('');
  const input = lib ? '' : mode === 'link' ? `<label class="field">Recipe link<input type="url" inputmode="url" id="dq-${id}" data-bq="url" data-id="${id}" placeholder="https://…" value="${esc(it.url)}" aria-describedby="dq-err-${id}"></label>`
    : mode === 'photo' ? `<label class="field">Photos or screenshots (up to ${PHOTO_MAX})<input type="file" id="dq-${id}" data-bq="files" data-id="${id}" accept="image/jpeg,image/png,image/webp,image/gif" multiple aria-describedby="dq-err-${id}"></label>
        ${it.files.length ? `<p class="sub" style="margin:0">${plural(it.files.length, 'photo')} ready: ${it.files.map(f => esc(f.name || 'photo')).join(', ')}</p>` : ''}`
    : `<label class="field">Recipe text<textarea rows="6" id="dq-${id}" data-bq="text" data-id="${id}" placeholder="Paste the title, ingredients and instructions" aria-describedby="dq-err-${id}">${esc(it.text)}</textarea></label>`;
  const pick = libPickHtml(it);
  const tag = single ? 'div' : 'li';
  return `<${tag} class="dq${lib ? ' dq-lib' : ''}${single ? ' dq-single' : ''}">
    ${single ? '' : `<div class="dq-h"><b>Dish ${i + 1}</b>${n > 1 ? `<button class="btn link small" data-act="bulkDrop" data-id="${id}" aria-label="Remove ${name}">Remove</button>` : ''}</div>`}
    <div class="seg small" role="group" aria-label="How to add ${name}">${seg}</div>
    ${input}
    ${pick ? `<div class="dq-or" aria-hidden="true">or</div>${pick}` : ''}
    <p class="formerr dq-err" id="dq-err-${id}" role="alert">${esc(it.err || '')}</p>
  </${tag}>`;
}
/* "A dish you've made before": dishes from the host's other events, one of the ways to add each dish. A search box
   with a list under it (a combobox): type to narrow it by dish or event, arrows and Enter or a tap to pick. */
function libPickHtml(it){
  if(!libOn()) return '';
  const L = S.lib || {loading: true}, id = it.id, lab = "Pick a dish you've made before";
  if(L.loading) return `<label class="field">${lab}<input disabled placeholder="Looking through your other events…"></label>`;
  if(L.error) return '';
  // none yet: the box still shows, so the choice is the same everywhere, and says where they'll come from
  if(!L.items || !L.items.length) return `<div class="field libpick"><label for="lp-${id}">${lab}</label><div class="lp-box">${IC.search}<input id="lp-${id}" disabled placeholder="None yet"></div>
    <p class="sub" style="margin:0">Dishes from your other events show up here, so you can cook them again.</p></div>`;
  // not one that's in the plan already, or picked for another dish here
  const have = new Set(Object.values(S.plan.recipes).map(r => String(r.name).toLowerCase()));
  const taken = new Set(bulkState().items.filter(x => x !== it && x.mode === 'lib' && x.lib).map(x => x.lib)), groups = {};
  L.items.forEach(x => { (groups[x.event] = groups[x.event] || []).push(x); });
  const chosen = it.mode === 'lib' && it.lib ? libItem(it.lib) : null;
  let n = 0;
  const opt = (x, ev) => { const v = x.eid + ':' + x.key, inPlan = have.has(String(x.name).toLowerCase()), off = inPlan || taken.has(v);
    return `<li role="option" id="lpo-${id}-${n++}" class="lp-o" data-v="${esc(v)}" data-q="${esc((x.name + ' ' + ev).toLowerCase())}" aria-selected="${it.lib === v}" ${off ? 'aria-disabled="true"' : `data-act="libChoose" data-id="${id}"`}>
      <span>${esc(x.name)}</span>${inPlan ? '<span class="sub">In this plan</span>' : taken.has(v) ? '<span class="sub">Added above</span>' : ''}</li>`; };
  return `<div class="field libpick">
    <label for="lp-${id}">${lab}</label>
    <div class="lp-box">${IC.search}<input id="lp-${id}" data-lp="${id}" role="combobox" aria-expanded="false" aria-controls="lpl-${id}" aria-autocomplete="list" autocomplete="off"
      placeholder="Search your dishes" value="${esc(chosen ? chosen.name : '')}" aria-describedby="dq-err-${id}">
      ${chosen ? `<button class="lp-x" data-act="libClear" data-id="${id}" aria-label="Clear ${esc(chosen.name)}">${IC.x}</button>` : ''}</div>
    <ul class="lp-list" id="lpl-${id}" role="listbox" aria-label="Dishes you've made before" hidden>
      ${Object.entries(groups).map(([ev, list]) => `<li role="presentation" class="lp-g" data-g="${esc(ev)}">${esc(ev)}</li>${list.map(x => opt(x, ev)).join('')}`).join('')}
      <li role="presentation" class="lp-none" hidden>No dishes match</li>
    </ul>
    ${chosen ? `<p class="sub" style="margin:0">From ${esc(chosen.event)}. It comes with its steps and prep jobs, timed for this dinner.</p>` : ''}
  </div>`;
}
// Show the list, narrowed to what's typed (an empty box shows them all)
function lpOpen(inp, filter){
  const ul = document.getElementById('lpl-' + inp.dataset.lp); if(!ul) return;
  const q = filter ? inp.value.trim().toLowerCase() : '';
  let any = 0, group = null, inGroup = 0;
  const close = () => { if(group) group.hidden = !inGroup; };
  for(const li of ul.children){
    if(li.classList.contains('lp-g')){ close(); group = li; inGroup = 0; continue; }
    if(!li.classList.contains('lp-o')) continue;
    const show = !q || li.dataset.q.includes(q); li.hidden = !show; if(show){ any++; inGroup++; }
  }
  close();
  ul.querySelector('.lp-none').hidden = !!any;
  ul.hidden = false; inp.setAttribute('aria-expanded', 'true');
  lpActive(inp, null);
}
function lpClose(inp){
  const ul = document.getElementById('lpl-' + inp.dataset.lp); if(ul) ul.hidden = true;
  inp.setAttribute('aria-expanded', 'false'); inp.removeAttribute('aria-activedescendant');
}
function lpActive(inp, li){
  const ul = document.getElementById('lpl-' + inp.dataset.lp); if(!ul) return;
  for(const o of ul.querySelectorAll('.lp-o.on')) o.classList.remove('on');
  if(li){ li.classList.add('on'); inp.setAttribute('aria-activedescendant', li.id); li.scrollIntoView({block: 'nearest'}); }
  else inp.removeAttribute('aria-activedescendant');
}
function lpChoose(id, v){
  const it = S.bulk && S.bulk.items.find(x => x.id === id); if(!it) return;
  if(v){ if(it.mode !== 'lib') it.was = it.mode; it.mode = 'lib'; it.lib = v; }
  else { it.mode = it.was || newItem().mode; it.lib = ''; }
  it.err = ''; render();
  const f = document.getElementById('lp-' + id); if(f) f.focus();
}
ACTS.libChoose = (el, id) => lpChoose(id, el.dataset.v);
ACTS.libClear = (el, id) => lpChoose(id, '');
document.addEventListener('input', e => { if(e.target.dataset && e.target.dataset.lp) lpOpen(e.target, true); });
document.addEventListener('click', e => { const inp = e.target.closest && e.target.closest('[data-lp]'); if(inp && inp.getAttribute('aria-expanded') !== 'true') lpOpen(inp, false); });
// tapping the list mustn't take focus from the box first, or it closes before the tap lands
document.addEventListener('pointerdown', e => { if(e.target.closest && e.target.closest('.lp-list')) e.preventDefault(); });
document.addEventListener('keydown', e => {
  const inp = e.target; if(!inp.dataset || !inp.dataset.lp) return;
  const ul = document.getElementById('lpl-' + inp.dataset.lp); if(!ul) return;
  const opts = [...ul.querySelectorAll('.lp-o:not([hidden]):not([aria-disabled])')], cur = ul.querySelector('.lp-o.on'), i = opts.indexOf(cur);
  if(e.key === 'ArrowDown' || e.key === 'ArrowUp'){
    e.preventDefault();
    if(ul.hidden){ lpOpen(inp, false); return; }
    if(opts.length) lpActive(inp, opts[e.key === 'ArrowDown' ? (i + 1) % opts.length : (i <= 0 ? opts.length - 1 : i - 1)]);
  } else if(e.key === 'Enter' && !ul.hidden){
    e.preventDefault();
    const pick = cur || (opts.length === 1 ? opts[0] : null); if(pick) lpChoose(inp.dataset.lp, pick.dataset.v);
  } else if(e.key === 'Escape' && !ul.hidden){
    e.preventDefault(); e.stopPropagation(); lpRestore(inp); lpClose(inp);
  }
});
// Leaving the box: an emptied box clears the pick; anything else typed goes back to the dish picked
function lpRestore(inp){
  const it = S.bulk && S.bulk.items.find(x => x.id === inp.dataset.lp); if(!it) return;
  const chosen = it.mode === 'lib' && it.lib ? libItem(it.lib) : null;
  if(chosen && !inp.value.trim()) return lpChoose(it.id, '');
  inp.value = chosen ? chosen.name : '';
}
document.addEventListener('focusout', e => {
  const inp = e.target; if(!inp.dataset || !inp.dataset.lp) return;
  setTimeout(() => { if(document.activeElement !== inp && document.body.contains(inp)){ lpClose(inp); lpRestore(inp); } }, 0);
});
document.addEventListener('input', e => {
  const el = e.target;
  if(el.dataset && el.dataset.bq && el.dataset.bq !== 'files' && S.bulk){
    const it = S.bulk.items.find(x => x.id === el.dataset.id); if(!it) return;
    it[el.dataset.bq] = el.value;
    if(it.err){ it.err = ''; const er = document.getElementById('dq-err-' + it.id); if(er) er.textContent = ''; }
    const b = document.querySelector('[data-act=bulkRead]'); if(b) b.textContent = bulkLabel();
  }
  if(el.id === 'bulk-own' && S.bulk) S.bulk.own = el.checked;
});
document.addEventListener('change', e => {
  const el = e.target;
  if(el.dataset && el.dataset.bq === 'files' && S.bulk){
    const it = S.bulk.items.find(x => x.id === el.dataset.id); if(!it) return;
    it.files = [...el.files].slice(0, PHOTO_MAX); it.err = ''; render();
  }
});
ACTS.bulkAdd = () => { const B = bulkState(); if(B.items.length < BULK_MAX){ B.items.push(newItem(B.items[B.items.length - 1].mode)); render(); const f = document.querySelectorAll('.dq')[B.items.length - 1]; if(f){ const x = f.querySelector('input,textarea'); if(x) x.focus(); } } };
ACTS.bulkDrop = (el, id) => { const B = bulkState(); B.items = B.items.filter(x => x.id !== id); if(!B.items.length) B.items.push(newItem()); render(); };
ACTS.bulkMode = (el, id, v) => { const it = bulkState().items.find(x => x.id === id); if(it){ it.mode = v; it.lib = ''; it.err = ''; render(); const f = document.getElementById('dq-' + id); if(f && v !== 'photo') f.focus(); } };
ACTS.bulkRead = () => bulkRead();

/* What each dish is called until it's read: the page name in a link, the first line of pasted text, or the photo */
function dishLabel(it){
  if(it.mode === 'link'){
    try{
      const u = new URL(it.url.trim()), tail = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '').replace(/\.\w+$/, '').replace(/[-_+]+/g, ' ').replace(/\b\d{3,}\b/g, '').trim();
      return (tail ? tail.charAt(0).toUpperCase() + tail.slice(1, 50) + ' · ' : '') + u.hostname.replace(/^www\./, '');
    }catch(e){ return 'Recipe link'; }
  }
  if(it.mode === 'photo') return it.files.length === 1 ? (it.files[0].name || 'Recipe photo') : plural(it.files.length, 'recipe photo');
  return ((it.text || '').split('\n').map(x => x.trim()).find(Boolean) || 'Pasted recipe').slice(0, 60);
}
const linkInput = link => `Open this web page and read the recipe on it: ${link}\nUse only what the page says; if you can't open it or it has no recipe, reply with the error JSON.`;
/* A photo, shrunk to fit a database document: a JPEG at most 1600 px on its longest side */
async function shrinkImage(f){
  if(f && typeof f.data === 'string') return {mime: f.mime || 'image/jpeg', data: f.data, name: f.name || ''};
  const url = URL.createObjectURL(f);
  try{
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej({code: 'image_rejected'}); i.src = url; });
    const s = Math.min(1, 1600 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * s)); c.height = Math.max(1, Math.round(img.naturalHeight * s));
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    for(const q of [0.82, 0.7, 0.55, 0.4]){ const d = c.toDataURL('image/jpeg', q).split(',')[1]; if(d.length < 900000) return {mime: 'image/jpeg', data: d, name: (f.name || '').slice(0, 80)}; }
    throw {code: 'image_rejected'};
  }finally{ URL.revokeObjectURL(url); }
}
async function bulkRead(){
  const B = bulkState(); if(B.busy) return;
  B.error = '';
  // dishes left empty are skipped, as long as there's at least one to add
  const use = B.items.some(it => !blankItem(it)) ? B.items.filter(it => !blankItem(it)) : B.items;
  let bad = 0;
  for(const it of B.items) it.err = '';
  for(const it of use){
    it.err = '';
    if(it.mode === 'lib'){ if(!libItem(it.lib)) it.err = 'Choose a dish, or add it another way.'; if(it.err) bad++; continue; }
    if(it.mode === 'link' && !/^https?:\/\/\S+\.\S+/i.test(it.url.trim())) it.err = it.url.trim() ? 'Paste the full link, starting with https://' : 'Paste a link to the recipe, or remove this dish.';
    else if(it.mode === 'photo' && !it.files.length) it.err = 'Add a photo of the recipe, or remove this dish.';
    else if(it.mode === 'text' && !/^\s*https?:\/\/\S+\s*$/i.test(it.text) && it.text.trim().length < 40) it.err = it.text.trim() ? 'Paste the whole recipe, with its ingredients and instructions.' : 'Paste the recipe, or remove this dish.';
    if(it.err) bad++;
  }
  if(bad){ render(); const f = document.querySelector('.dq-err:not(:empty)'); if(f){ const x = f.closest('.dq').querySelector('input,textarea'); if(x) x.focus(); } return; }
  const libs = use.filter(it => it.mode === 'lib').map(it => libItem(it.lib)), items = use.filter(it => it.mode !== 'lib');
  // only dishes made before: nothing to read, so on to the review
  if(!items.length){ openLibReview(libs); return; }
  if(!bulkOK()){ B.error = 'Reading isn\'t available right now. Use Claude instead.'; render(); return; }
  B.busy = true; render();
  const jid = randomId(20), path = 'jobs/' + jid;
  try{
    await db.doc(path).set(Object.assign({by: S.uid, at: db.serverTime(), n: items.length, own: isHost() ? false : !!B.own, status: 'uploading', labels: items.map(dishLabel)},
      libs.length ? {lib: libs.map(x => ({e: x.eid, k: x.key, name: str(x.name).slice(0, 80)}))} : {}));
    for(let i = 0; i < items.length; i++){
      const it = items[i], imgs = it.mode === 'photo' ? await Promise.all(it.files.slice(0, PHOTO_MAX).map(shrinkImage)) : [];
      for(let k = 0; k < imgs.length; k++) await db.doc(`${path}/images/${i}-${k}`).set(imgs[k]);
      const pasted = it.mode === 'text' ? it.text.trim().slice(0, 30000) : '', link = it.mode === 'link' ? it.url.trim() : /^https?:\/\/\S+$/i.test(pasted) ? pasted : null;
      await db.doc(`${path}/inputs/${i}`).set({kind: it.mode, url: it.mode === 'link' ? it.url.trim() : '', text: pasted, link, images: imgs.length,
        prompt: recipePrompt(link ? linkInput(link) : pasted, it.mode === 'photo')});
    }
    await db.doc(path).update({status: 'queued', queuedAt: db.serverTime()});
    if(B.replaces) dropJob(B.replaces);
    // a helper sending dishes they're making now makes dishes too: their home becomes My tasks, with a Recipes tab
    if(!isHost() && B.own) becomeOwner();
    S.bulk = null; S.readingJob = jid; S.view = 'reading'; render(); window.scrollTo(0, 0);
    pumpJobs();
  }catch(e){
    B.busy = false;
    B.error = e && e.code === 'image_rejected' ? 'One of the photos couldn\'t be used. Try a JPEG or PNG screenshot.' : 'Couldn\'t send the recipes. Check your connection and try again.';
    dropJob(jid); render();
  }
}

/* ---- after Read: what happens now */
function renderReading(){
  const jid = S.readingJob, j = S.jobs && S.jobs[jid];
  if(!j) return `<div class="wrap"><section class="card"><h1 class="ed-h">Reading your dishes</h1><p class="sub" style="margin:0">Getting started…</p><div class="btns"><button class="btn primary" data-act="go" data-v="${homeView()}">Go to dashboard</button></div></section></div>`;
  const ready = j.status === 'ready' && !j.reviewed, server = j.runner === 'server' || (serverReading() && j.runner !== 'page');
  return `<div class="wrap"><section class="card read-card" aria-labelledby="rd-h">
    <div class="card-h pg-h"><h1 class="ed-h" id="rd-h">${ready ? 'Ready to review' : 'Reading ' + dishCount(j.n)}</h1></div>
    ${jobDishList(j)}
    ${ready ? '' : `<p style="margin:0">${server ? 'This takes a few minutes. You can close Sous Crew and come back later.' : 'This takes a few minutes. You can minimize Sous Crew and come back later. If your phone pauses it, reading picks up where it left off when you come back.'}</p>
    <p class="sub" style="margin:0">Your dashboard shows when they're ready to review.</p>`}
    <div class="btns">${ready ? `<button class="btn primary" data-act="jobReview" data-id="${jid}">Review ${dishCount(jobCounts(j).done + jobLib(j).length)}</button>` : ''}<button class="btn ${ready ? 'ghost' : 'primary'}" data-act="go" data-v="${homeView()}">Go to dashboard</button></div>
  </section></div>`;
}
const jobLib = j => Array.isArray(j.lib) ? j.lib.filter(x => x && x.e && x.k) : [];
function jobCounts(j){
  const st = Array.from({length: j.n}, (_, i) => j['d' + i] || {});
  return {st, done: st.filter(d => d.s === 'done').length, failed: st.filter(d => d.s === 'failed').length};
}
function jobDishList(j, only){
  const {st} = jobCounts(j), labels = j.labels || [];
  const rows = st.map((d, i) => [d, i]).filter(([d]) => !only || d.s === only);
  return `<ul class="jobdishes">${rows.map(([d, i]) => {
    const name = d.name || labels[i] || 'Dish ' + (i + 1);
    const ico = d.s === 'done' ? `<span class="jd-ico good" aria-hidden="true">${I_CHECK}</span>` : d.s === 'failed' ? `<span class="jd-ico bad" aria-hidden="true">!</span>` : `<span class="spinner" aria-hidden="true"></span>`;
    const state = d.s === 'done' ? 'Read' : d.s === 'failed' ? jobErrText(d) : j.status === 'uploading' ? 'Sending' : 'Reading';
    return `<li>${ico}<span><b>${esc(name)}</b><span class="sub">${esc(state)}</span></span></li>`;
  }).join('')}${only ? '' : jobLib(j).map(x => `<li><span class="jd-ico good" aria-hidden="true">${I_CHECK}</span><span><b>${esc(x.name || 'A dish you made before')}</b><span class="sub">Made before, already has its steps</span></span></li>`).join('')}</ul>`;
}
function jobErrText(d){
  const c = d && d.err;
  return c === 'no_recipe' ? (d.msg ? `No recipe there: ${d.msg}` : 'No recipe was found there.') + ' Try pasting the recipe text instead.'
    : c === 'daily_limit' ? dailyLimitText()
    : c === 'image_rejected' ? 'That photo couldn\'t be used. Try a clearer photo or a screenshot.'
    : c === 'prompt_too_large' ? 'That recipe is too long. Paste just the ingredients and instructions.'
    : c === 'invalid_json' ? 'The answer came back incomplete. Try again.'
    : c === 'rate_limited' ? 'The Assistant was busy. Try again in a minute.'
    : c === 'paused' ? 'The Assistant is paused because its budget is used up.'
    : c === 'ai_off' || c === 'appcheck' || c === 'not_granted' || c === 'sampling_disabled' ? 'The Assistant isn\'t available right now. Try again in a few minutes.'
    : 'Something went wrong reading it. Try again.';
}

/* ---- the card on the dashboard */
function jobsCard(){
  const mine = Object.entries(S.jobs || {}).filter(([, j]) => j.by === S.uid).sort((a, b) => tms(b[1].at) - tms(a[1].at));
  return mine.map(([jid, j]) => jobCardHtml(jid, j)).join('');
}
function jobCardHtml(jid, j){
  const {done, failed} = jobCounts(j), lib = j.reviewed ? 0 : jobLib(j).length, stale = j.status === 'uploading' && Date.now() - tms(j.at) > 10 * 60000;
  const server = j.runner === 'server' || (serverReading() && j.runner !== 'page');
  let h, body = '', btns = '', busy = false;
  if(j.status === 'uploading' && !stale){ h = `Sending ${dishCount(j.n)}`; busy = true; }
  else if(stale){ h = `Couldn't send ${dishCount(j.n)}`; body = '<p class="sub" style="margin:0">The connection dropped while the recipes were being sent.</p>'; btns = `<button class="btn small primary" data-act="jobFix" data-id="${jid}">Try again</button><button class="btn small ghost" data-act="jobDrop" data-id="${jid}">Remove</button>`; }
  else if(j.status === 'queued' || j.status === 'reading'){
    h = `Reading ${dishCount(j.n)}`; busy = true;
    body = `<p class="sub" style="margin:0">${done + failed} of ${j.n} read. ${server ? 'You can close Sous Crew; this updates when they\'re ready.' : 'Keep Sous Crew open, or come back later: reading picks up where it left off.'}</p>`;
  }
  else if(j.status === 'ready' && !j.reviewed){
    h = done + lib === 1 ? '1 dish is ready to review' : `${done + lib} dishes are ready to review`;
    body = `<p class="sub" style="margin:0">${failed ? `${dishCount(failed)} couldn't be read. You can fix ${failed === 1 ? 'it' : 'them'} after this.` : 'Check who does each step and when, then add them to the plan.'}</p>`;
    btns = `<button class="btn small primary" data-act="jobReview" data-id="${jid}" ${S.loadingReview === jid ? 'disabled' : ''}>${S.loadingReview === jid ? 'Opening…' : 'Review'}</button>`;
  }
  else {
    h = failed === 1 ? 'A dish couldn\'t be read' : `${failed} dishes couldn't be read`;
    body = jobDishList(j, 'failed');
    btns = `<button class="btn small primary" data-act="jobFix" data-id="${jid}">Fix it</button><button class="btn small ghost" data-act="jobDrop" data-id="${jid}">Remove</button>`;
    // the dishes made before are still fine: review those now, or fix the rest first and review them all together
    if(lib) body += `<p class="sub" style="margin:0">${lib === 1 ? 'The dish you made before is' : `The ${lib} dishes you made before are`} ready to review.</p>`,
      btns += `<button class="btn small secondary" data-act="jobReview" data-id="${jid}" ${S.loadingReview === jid ? 'disabled' : ''}>Review ${dishCount(lib)}</button>`;
  }
  return `<section class="card jobcard" aria-labelledby="jh-${jid}" ${busy ? 'aria-busy="true"' : ''}>
    <div class="card-h"><h2 id="jh-${jid}">${esc(h)}</h2></div>
    <div role="status">${body}</div>
    ${busy ? jobDishList(j) : ''}
    ${btns ? `<div class="btns">${btns}</div>` : ''}
  </section>`;
}
ACTS.jobReview = (el, id) => openJobReview(id);
ACTS.jobFix = (el, id) => fixJob(id);
ACTS.jobDrop = (el, id) => { dropJob(id); toast('Removed.'); };

/* Back to Add dishes with the ones that couldn't be read (or couldn't be sent), as they were given */
async function fixJob(jid){
  const j = S.jobs[jid]; if(!j) return;
  const items = [];
  for(let i = 0; i < j.n; i++){
    const d = j['d' + i] || {}; if(d.s === 'done' && j.status !== 'uploading') continue;
    try{
      const s = await db.doc(`jobs/${jid}/inputs/${i}`).get(); if(!s.exists) continue;
      const inp = s.data(), files = [];
      for(let k = 0; k < (inp.images || 0); k++){ const im = await db.doc(`jobs/${jid}/images/${i}-${k}`).get(); if(im.exists) files.push(im.data()); }
      items.push(Object.assign(newItem(inp.kind), {url: inp.url || '', text: inp.text || '', files, err: d.err ? jobErrText(d) : ''}));
    }catch(e){}
  }
  // dishes made before that haven't been reviewed come along again
  if(!j.reviewed){ if(libOn()) loadLibrary(); for(const x of jobLib(j)) items.push(Object.assign(newItem(), {mode: 'lib', lib: x.e + ':' + x.k})); }
  S.bulk = {items: items.length ? items : [newItem()], own: !!j.own, error: '', busy: false, replaces: jid, multi: items.length > 1};
  closeModal(); S.draft = null; S.view = 'addDish'; render(); window.scrollTo(0, 0);
}
async function dropJob(jid){
  if(S.jobs) delete S.jobs[jid];
  render();
  const path = 'jobs/' + jid;
  for(const c of ['inputs', 'images', 'results']){
    try{ const q = await db.collection(`${path}/${c}`).get(); await Promise.all(q.docs.filter(d => d.exists).map(d => db.doc(`${path}/${c}/${d.id}`).delete())); }catch(e){}
  }
  try{ await db.doc(path).delete(); }catch(e){}
}

/* ---- keeping up with my jobs, and reading them here when the server doesn't */
let jobsUnsub = null, jobsTimer = 0;
function watchJobs(){
  if(!S.eid || !db || !db.query || !S.uid || jobsUnsub) return;
  rootDb.doc('config/features').get().then(s => { S.features = s.exists ? s.data() : {}; pumpJobs(); render(); }, () => { S.features = {}; });
  const start = () => {
    try{
      jobsUnsub = db.query('jobs', 'by', '==', S.uid).onSnapshot(snap => {
        const m = {}; snap.docs.forEach(x => { if(x.exists) m[x.id] = x.data(); });
        S.jobs = m; S.jobsOff = false; pumpJobs(); render();
      }, e => { jobsUnsub = null; if(e && e.code === 'permission-denied'){ S.jobsOff = true; render(); return; } setTimeout(start, 5000); });
    }catch(e){ jobsUnsub = null; }
  };
  start();
  clearInterval(jobsTimer); jobsTimer = setInterval(pumpJobs, 20000);
}
const RUNNING = {};
function pumpJobs(){
  if(!S.eid || !db || !S.jobs) return;
  const t = Date.now();
  for(const [jid, j] of Object.entries(S.jobs)){
    if(j.by !== S.uid || RUNNING[jid]) continue;
    if(j.status === 'queued'){
      if(!serverReading() || t - tms(j.queuedAt || j.at) > JOB_WAIT_SERVER) claimJob(jid, {status: 'reading', runner: 'page', dev: DEV_ID, claimedAt: db.serverTime()});
    } else if(j.status === 'reading' && j.runner === 'page'){
      if(j.dev === DEV_ID) claimJob(jid, null);
      else if(t - tms(j.claimedAt) > JOB_STALE_PAGE) claimJob(jid, {dev: DEV_ID, claimedAt: db.serverTime()});
    } else if(j.status === 'reading' && j.runner === 'server' && t - tms(j.claimedAt) > JOB_STALE_SERVER){
      claimJob(jid, {runner: 'page', dev: DEV_ID, claimedAt: db.serverTime()});
    }
  }
}
async function claimJob(jid, patch){
  RUNNING[jid] = true;
  try{ if(patch) await db.doc('jobs/' + jid).update(patch); }
  catch(e){ delete RUNNING[jid]; return; }   // the server (or another device) got there first
  try{ await runJob(jid); }finally{ delete RUNNING[jid]; }
}
const STOP_ALL = ['daily_limit', 'ai_off', 'paused', 'appcheck', 'not_granted', 'sampling_disabled'];
async function runJob(jid){
  const path = 'jobs/' + jid, j = S.jobs[jid]; if(!j) return;
  const mark = (i, v) => db.doc(path).update({['d' + i]: v}).catch(() => {});
  const todo = []; for(let i = 0; i < j.n; i++){ const d = j['d' + i]; if(!d || (d.s !== 'done' && d.s !== 'failed')) todo.push(i); }
  const sample = await getSample();
  let stop = sample && sample.json ? null : 'ai_off';
  const one = async i => {
    if(stop){ await mark(i, {s: 'failed', err: stop}); return; }
    try{
      db.doc(path).update({claimedAt: db.serverTime()}).catch(() => {});
      const s = await db.doc(`${path}/inputs/${i}`).get(), inp = s.exists ? s.data() : null;
      if(!inp){ await mark(i, {s: 'failed', err: 'missing'}); return; }
      const imgs = [];
      for(let k = 0; k < (inp.images || 0); k++){ const im = await db.doc(`${path}/images/${i}-${k}`).get(); if(im.exists) imgs.push(im.data()); }
      const res = await sample.json(inp.prompt || '', Object.assign({modelTier: 'default'}, imgs.length ? {images: imgs} : {}, inp.link ? {urlContext: true} : {}));
      if(!res || typeof res !== 'object' || res.error || !Array.isArray(res.tasks) || !res.tasks.length){ await mark(i, {s: 'failed', err: 'no_recipe', msg: str(res && res.error).slice(0, 160)}); return; }
      await db.doc(`${path}/results/${i}`).set({json: JSON.stringify(res)});
      await mark(i, {s: 'done', name: str(res.name).slice(0, 80) || 'New dish'});
    }catch(e){
      const c = (e && e.code) || 'upstream_error';
      if(STOP_ALL.includes(c)) stop = c;
      await mark(i, {s: 'failed', err: c});
    }
  };
  const queue = todo.slice();
  await Promise.all([0, 1, 2].map(async () => { while(queue.length) await one(queue.shift()); }));
  let now = null; try{ const s = await db.doc(path).get(); now = s.exists ? s.data() : null; }catch(e){}
  if(!now) return;
  const anyDone = Array.from({length: now.n}, (_, i) => now['d' + i] || {}).some(d => d.s === 'done');
  await db.doc(path).update({status: anyDone ? 'ready' : 'failed', doneAt: db.serverTime()}).catch(() => {});
}
