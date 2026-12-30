/* ============ EVENTS ============ */
/* Click actions that live with their own screens (files after this one add to it): ACTS[act](el, id, v, event) */
const ACTS = {};
document.addEventListener('input', e => {
  const el = e.target;
  if(el.dataset && el.dataset.b && !el.dataset.struct){ if(applyBind(el)) refreshImpact(); }
  if(el.dataset && el.dataset.dinner){ applyDinner(); refreshImpact(); }
  if(el.id === 'land-name') S.landingName = el.value;
  if(el.name === 'role'){ S.landingRole = el.value; render(); }
  if(el.name === 'dish'){ S.landingDishes = [...document.querySelectorAll('input[name="dish"]:checked')].map(x => x.value); el.closest('.dish').classList.toggle('on', el.checked); }
  if(el.name === 'newdish'){ S.landingNew = el.checked; el.closest('.dish').classList.toggle('on', el.checked); }
  if(el.id === 'add-text' && S.add) S.add.text = el.value;
  if(el.id === 'add-url' && S.add) S.add.url = el.value;
  if(el.id === 'import-code' && S.add) S.add.code = el.value;
  if(el.id === 'chat-input' && S.chat) S.chat.input = el.value;
  if(el.id === 'nj-title'){ const e = document.getElementById('nj-err'); if(e) e.textContent = ''; }
  if(el.id === 'rv-input' && S.draft && S.draft.ai) S.draft.ai.input = el.value;
  if(el.closest && el.closest('.tt') && S.ttId !== undefined){ const pv = document.getElementById('tt-preview'); if(pv) pv.innerHTML = ttPreview(S.ttId); }
  if(el.id === 'add-own' && S.add) S.add.own = el.checked;
});
document.addEventListener('change', e => {
  const el = e.target;
  if(el.id === 'add-files' && S.add){ S.add.files = [...el.files].slice(0,4); S.add.error = ''; render(); return; }
  if(el.id === 'owner-sel' && S.draft){ S.draft.ownerKey = el.value || null; S.draft.ownerChanged = true; refreshImpact(); return; }
  if(el.dataset && el.dataset.b && (el.dataset.struct || el.tagName === 'SELECT')){ if(applyBind(el)) render(); }
});
document.addEventListener('submit', e => { if(e.target.id === 'land-form'){ e.preventDefault(); landContinue(); } });
function landContinue(){
  const role = (document.querySelector('input[name="role"]:checked') || {}).value;
  const name = document.getElementById('land-name').value.trim().slice(0,30);
  const err = document.getElementById('land-err');
  if(!name){ err.textContent = 'Enter your name so others know who\'s who.'; document.getElementById('land-name').focus(); return; }
  if(!role || (role === 'host' && S.eid && !S.hostUser)){ err.textContent = 'Choose how you\'re pitching in.'; return; }
  const dishes = role === 'owner' ? [...document.querySelectorAll('input[name="dish"]:checked')].map(x => x.value) : [];
  const addNew = role === 'owner' && !!(document.querySelector('input[name="newdish"]') || {}).checked;
  if(role === 'owner' && !dishes.length && !addNew){ err.textContent = 'Pick at least one dish, or choose "Add a new dish".'; return; }
  S.key = keyFor(name);
  S.me = {key: S.key, name, role}; lsSet(meStore(), S.me);
  savePerson(S.key, {name, role, dishes, joinedAt: (S.people[S.key] && S.people[S.key].joinedAt) || Date.now()});
  S.landingRole = null; S.landingName = null; S.landingDishes = null; S.landingNew = false;
  if(addNew){ S.add = null; S.view = 'addDish'; } else S.view = homeView();
  render(); window.scrollTo(0,0);
}
document.addEventListener('click', e => {
  if(!e.target.closest('.more')) closeMenus();
  const el = e.target.closest('[data-act]'); if(!el) return;
  if(el.getAttribute('role') === 'menuitem') closeMenus();
  const act = el.dataset.act, id = el.dataset.id, v = el.dataset.v;
  if(act === 'scrim'){ if(e.target === el) closeModal(); return; }
  const plan = S.plan;
  if(ACTS[act]){ ACTS[act](el, id, v, e); return; }
  switch(act){
    case 'go': go(v); break;
    case 'more': { const pop = el.nextElementSibling, opening = pop.hidden; closeMenus(); if(opening){ pop.hidden = false; el.setAttribute('aria-expanded', 'true'); const kr = el.getBoundingClientRect(), ph = pop.offsetHeight; pop.style.right = Math.max(8, window.innerWidth - kr.right) + 'px'; pop.style.top = (kr.bottom + 6 + ph > window.innerHeight - 8 && kr.top - 6 - ph > 8 ? kr.top - 6 - ph : kr.bottom + 6) + 'px'; if(e.detail === 0){ const f = pop.querySelector('[role=menuitem]'); if(f) f.focus(); } } break; }
    case 'cardToggle': { const k = el.dataset.k; S.closedCards.has(k) ? S.closedCards.delete(k) : S.closedCards.add(k); try { localStorage.setItem('tg-cards', JSON.stringify([...S.closedCards])); } catch(_) {} render(); break; }
    case 'taskTime': closeModal(); openModal('taskTime', id); break;
    case 'saveTT': { const p2 = ttPlan(id); closeModal(); savePlan(p2); toast('Time updated.'); break; }
    case 'chatSend': chatSend(); break;
    case 'chatImpact': S.chatImpactOpen = !S.chatImpactOpen; break;
    case 'chatStop': if(S.chat && S.chat.ctl) S.chat.ctl.abort(); break;
    case 'chatApply': if(S.draft && S.draft.kind === 'chat'){ savePlan(clone(S.draft.plan)); S.draft = null; chatSettle('applied'); render(); toast('Applied. Everyone now sees the updated plan.'); } break;
    case 'chatUndo': if(S.draft && S.draft.kind === 'chat'){ S.draft = null; chatSettle('undone'); render(); toast('Undone. The plan is back to how it was.'); } break;
    case 'chatNew': openModal('chatNew'); break;
    case 'doChatNew': { const C = chatState(); if(C.ctl && C.busy) C.ctl.abort(); C.msgs = []; C.input = ''; if(S.draft && S.draft.kind === 'chat') S.draft = null; saveChat(); closeModal(); render(); break; }
    case 'landContinue': landContinue(); break;
    case 'menu': openModal('menu'); break;
    case 'switch': closeModal(); S.view = 'landing'; S.draft = null; render(); window.scrollTo(0,0); break;
    case 'recipeTab': S.recipeTab = v; render(); break;
    case 'openRecipe': S.recipeTab = v; go('recipe'); break;
    case 'planDay': S.planDay = v; render(); break;
    case 'taskModal': openModal('task', id); break;
    case 'hjFilter': S.hjFilter = v; render(); break;
    case 'expand': { const set = el.dataset.auto ? S.collapsed : S.expanded; set.has(id) ? set.delete(id) : set.add(id); render(); break; }
    case 'toggle': {
      const t = findTask(plan, id), s = prog(id);
      if(s.done){ saveTask(id, {done:false, doneAt:null, outAt:null}); if(effRole() === 'h') toast('Marked not done. It\'s back on your list.'); }
      else { saveTask(id, Object.assign({done:true, doneAt:now(), doneBy:S.key}, t && t.oven ? {outAt: now()} : {})); if(effRole() === 'h' && t) toast(doneNotice(plan, t)); }
      break;
    }
    case 'start': saveTask(id, {startedAt: now()}); break;
    case 'unstart': saveTask(id, {startedAt: null}); break;
    case 'ovenTime': openModal('ovenTime', id); break;
    case 'saveOven': { const val = document.getElementById('oven-time').value; closeModal(); if(val){ const [h,m] = val.split(':').map(Number), p = zoneParts(now()); saveTask(id, {inOvenAt: zonedMs(p.y, p.mo, p.d, h, m, planTZ()), done:false}); } break; }
    case 'unoven': saveTask(id, {inOvenAt:null, midDone:false}); break;
    case 'out': saveTask(id, {done:true, outAt:now(), doneAt:now(), doneBy:S.key}); break;
    case 'mid': saveTask(id, {midDone:true}); break;
    case 'ask': openModal('ask', id); break;
    case 'askPerson': openModal('askPerson', v); break;
    case 'newJob': openModal('newJob', v || ''); break;
    case 'njQuick': { const el = document.getElementById('nj-due'), d = Math.max(Number(v) || 30, Number((document.getElementById('nj-dur')||{}).value) || 0); if(el) el.value = hm(Math.ceil((now() + d*60000) / 300000) * 300000); break; }
    case 'saveNewJob': saveNewJob(); break;
    case 'doAsk': { const t = findTask(plan, id); if(!t) break; const a = prog(id).assignee; if(a){ toast(`${personName(a)} already has that one.`); closeModal(); break; } saveTask(id, {offer:{to:v, by:S.key, at:Date.now()}, declined:null}); closeModal(); toast(`Asked ${personName(v)}. It's theirs once they accept.`); break; }
    case 'cancelOffer': saveTask(id, {offer:null}); toast('Request cancelled.'); break;
    case 'acceptOffer': { const o = offerOf(findTask(plan, id) || {id}); if(!o || o.to !== S.key){ toast('That request was withdrawn or someone else took it.'); render(); break; } saveTask(id, claimFields(plan, id)); toast('It\'s yours. The steps are under "Your jobs".'); break; }
    case 'declineOffer': { const by = (prog(id).offer||{}).by; saveTask(id, {offer:null, declined:{by:S.key, at:Date.now()}}); toast(`No problem. ${by ? personName(by) : 'The host'} will see you said no.`); break; }
    case 'claim': { const a = prog(id).assignee; if(a && a !== S.key){ toast(`${personName(a)} already took that one.`); break; } saveTask(id, claimFields(plan, id)); toast(effRole() === 'h' ? 'It\'s yours. The steps are under "Your jobs".' : 'Marked as yours. Helpers can see you\'re doing it.'); break; }
    case 'release': saveTask(id, {assignee:null, claimedAt:null, startAt:null}); if(effRole() !== 'h') toast('Back on the open helper list.'); break;
    case 'toMM': { const p = clone(plan), t = findTask(p, id); if(!t) break; makeHostTask(p, t); savePlan(p); if(prog(id).assignee) saveTask(id, {assignee:null}); toast(ownerOf(t.r) && ownerOf(t.r) !== S.key ? `Now ${personName(ownerOf(t.r))}'s task (it's their dish).` : 'Now a host-only task.'); break; }
    case 'toHelper': { const p = clone(plan), t0 = findTask(plan, id), t = findTask(p, id); if(!t) break; const hadTools = !t.wasHelper && Object.values(t.uses||{}).some(q => q > 0); makeHelperJob(p, t); savePlan(p); if(prog(id).startedAt) saveTask(id, {startedAt:null}); toast(hadTools ? 'Now a helper job. Helpers can claim it. Pots and burners for helper jobs aren\'t tracked, so keep an eye on the stove.' : 'Now a helper job. Helpers can claim it.'); break; }
    case 'editTask': { const t = findTask(plan, id); if(t){ openRecipeEditor(plan.recipes[t.r] ? t.r : 'general'); if(S.view === 'editRecipe'){ S.openTask = id; render(); } } break; }
    case 'editRecipe': openRecipeEditor(id); break;
    case 'addRecipe': go('addDish'); break;
    case 'askRemoveRecipe': openModal('removeRecipe', id); break;
    case 'removeRecipe': { const p = clone(plan); delete p.recipes[id]; p.recipeOrder = p.recipeOrder.filter(k=>k!==id); p.tasks = p.tasks.filter(t=>t.r!==id); for(const t of p.tasks){ if(t.for && !findTask(p, t.for.id)){ const d = dueOf(plan, t); t.due = [dayOf(d), hm(d)]; delete t.for; } if(t.needs) t.needs = t.needs.filter(n => findTask(p, n)); } S.draft = null; savePlan(p); closeModal(); S.view = 'recipes'; render(); toast('Recipe removed.'); break; }
    case 'openTask': S.openTask = S.openTask === id ? null : id; render(); break;
    case 'addTask': { const t = {id: rid('x-'), r: S.draft.recipeId, day:0, t:'12:00', dur:15, who:'mm', title:'New step', steps:[], uses:{}}; S.draft.plan.tasks.push(t); S.openTask = t.id; render(); break; }
    case 'delTask': S.draft.plan.tasks = S.draft.plan.tasks.filter(t => t.id !== id); render(); break;
    case 'addGroup': S.draft.plan.recipes[S.draft.recipeId].ingredients.push({g:'New group', items:[]}); render(); break;
    case 'delGroup': S.draft.plan.recipes[S.draft.recipeId].ingredients.splice(Number(el.dataset.i),1); render(); break;
    case 'addMethod': S.draft.plan.recipes[S.draft.recipeId].steps.push({h:'New step', x:''}); render(); break;
    case 'delMethod': S.draft.plan.recipes[S.draft.recipeId].steps.splice(Number(el.dataset.i),1); render(); break;
    case 'addEquip': { syncInputs(); const k = S.draft.plan.kitchen, pot = v === 'pot', list = pot ? (k.pots = k.pots || []) : (k.tools = k.tools || []); list.push({id: rid(pot ? 'pot-' : 'tool-'), name:'', count:1}); render(); const f = document.querySelector(`[data-b="${v}.${list.length - 1}.name"]`); if(f) f.focus(); break; }
    case 'delEquip': { syncInputs(); const k = S.draft.plan.kitchen, list = v === 'pot' ? k.pots : k.tools, x = list && list.splice(Number(el.dataset.i), 1)[0]; if(x) for(const t of S.draft.plan.tasks) if(t.uses) delete t.uses[x.id]; render(); break; }
    case 'kitApprove': kitFinish(true); break;
    case 'kitSkip': kitFinish(false); break;
    case 'stopMatch': if(S.draft && S.draft.matching){ const run = S.draft.matching; S.draft.matching = null; S.draft.matchAfter = null; run.ctl.abort(); render(); } break;
    case 'schedDay': S.schedDay = v; render(); break;
    case 'editTime': openModal('editTime', id); break;
    case 'applyTime': { const t = findTask(S.draft.plan, id); t.day = dayNum(document.getElementById('et-day').value); const tv = document.getElementById('et-time').value; if(tv) t.t = tv; const du = document.getElementById('et-dur'); if(du) t.dur = Math.max(0, Number(du.value)||0); closeModal(); if(t.day !== S.schedDay) toast(`Moved to ${DAY_NAME[t.day]}.`); render(); break; }
    case 'discard': if(S.draft){ if(S.draft.mode === 'new'){ S.draft = null; go(isHost() ? 'recipes' : homeView(), true); toast('Dish not added.'); break; } S.draft.plan = clone(S.draft.base); if(S.draft.kind==='dinner') S.draft.shift = true; if(S.draft.kind === 'kitchen'){ S.draft.matchReview = null; S.draft.matchErr = ''; S.draft.matched = {}; } render(); toast('Changes discarded.'); } break;
    case 'saveDraft': { if(!S.draft) break; if(saveNeedsReview()){ aiPropose('update', {save: true}); break; } if(kitNeedsMatch()){ matchEquip(); break; } const nv = commitDraft(); if(nv){ S.view = nv; window.scrollTo(0,0); } render(); break; }
    case 'saveAndGo': if(S.draft && S.draft.ai && S.draft.ai.save && !S.draft.ai.busy){ closeModal(); S.draft.ai.after = v; saveReviewed(false); break; }
      if(saveNeedsReview()){ closeModal(); aiPropose('update', {save: true, after: v}); break; }
      if(S.draft && S.draft.kind === 'kitchen' && S.draft.matchReview){ closeModal(); S.draft.matchAfter = v; kitFinish(true); break; }
      if(kitNeedsMatch()){ closeModal(); matchEquip(v); break; }
      if(S.draft && S.draft.kind === 'chat') chatSettle('applied'); if(S.draft && (dirty() || S.draft.mode === 'new')) commitDraft(); S.draft = null; afterLeave(v); break;
    case 'declineSub': if(S.draft && S.draft.subId){ removeSub(S.draft.subId); S.draft = null; toast('Declined. It won\'t be added.'); go('recipes', true); } break;
    case 'reviewSub': openReview(id); break;
    case 'addMode': if(S.add){ const ta = document.getElementById('add-text'); if(ta) S.add.text = ta.value; const ic = document.getElementById('import-code'); if(ic) S.add.code = ic.value; const u = document.getElementById('add-url'); if(u) S.add.url = u.value; S.add.mode = v; S.add.error = ''; if(v === 'library') S.lib = null; render(); } break;
    case 'readRecipe': readRecipe(); break;
    case 'importDish': importDish(); break;
    case 'useImport': S.add = {code:'', own: !isHost(), error:'', showPrompt:false, forceImport:true}; render(); break;
    case 'useAuto': S.add = null; render(); break;
    case 'regenSteps': aiPropose('update'); break;
    case 'aiUpdate': aiPropose('update'); break;
    case 'aiRetry': { const a = S.draft && S.draft.ai; aiPropose(a ? a.kind : 'update', a ? {save: a.save, after: a.after} : {}); break; }
    case 'aiKeep': saveReviewed(true); break;
    case 'aiApprove': aiApprove(); break;
    case 'aiBack': if(S.draft){ const a = S.draft.ai; if(a && a.save) S.draft.plan = a.pre; S.draft.ai = null; if(a && a.busy && a.ctl) a.ctl.abort(); } S.view = 'editRecipe'; render(); window.scrollTo(0,0); break;
    case 'aiDiscard': if(S.draft && S.draft.ai){ if(S.draft.ai.busy && S.draft.ai.ctl) S.draft.ai.ctl.abort(); S.draft.plan = S.draft.ai.pre; S.draft.ai = null; } S.view = 'editRecipe'; toast('The Assistant\'s changes are undone. Your own edits are still here.'); render(); window.scrollTo(0,0); break;
    case 'reviewSend': reviewSend(); break;
    case 'reviewExample': reviewSend(v); break;
    case 'reviewStop': if(S.draft && S.draft.ai && S.draft.ai.ctl) S.draft.ai.ctl.abort(); break;
    case 'showPrompt': if(S.add){ const c = document.getElementById('import-code'); if(c) S.add.code = c.value; S.add.showPrompt = !S.add.showPrompt; render(); } break;
    case 'copyPrompt': { const c = document.getElementById('import-code'); if(c && S.add) S.add.code = c.value;
      const txt = importPrompt();
      (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => toast('Copied. Paste it into Claude, then add your recipe.'), () => { if(S.add){ S.add.showPrompt = true; render(); } toast('Copy didn\'t work here. Select the prompt below and copy it.'); });
      break; }
    case 'stopRead': if(S.add && S.add.ctl) S.add.ctl.abort(); break;
    case 'fixAI': aiPropose('fix'); break;
    case 'zoom': S.zoom = v; render(); break;
    case 'addOvenStep': { const t = {id: rid('x-'), r: S.draft.recipeId, day:0, t:'15:00', dur:30, who:'mm', title:'Bake', steps:[], uses:{}, oven:{temp:350, slots:1, min:30, max:35, check:''}}; S.draft.plan.tasks.push(t); render(); break; }
    case 'discardAndGo': if(S.draft && S.draft.kind === 'chat') chatSettle('undone'); S.draft = null; afterLeave(v); break;
    case 'pretend': openModal('pretend'); break;
    case 'savePretend': { const val = document.getElementById('pretend-time').value; if(val){ const was = !!S.pretend; const [dp, tp] = val.split('T'), [py, pm, pd] = dp.split('-').map(Number), [ph, pmi] = (tp || '00:00').split(':').map(Number); S.pretend = {at: zonedMs(py, pm, pd, ph || 0, pmi || 0, planTZ()), setAt:Date.now()}; lsSet('tg-pretend', S.pretend); closeModal(); render(); toast(was ? 'Pretend time changed.' : 'Rehearsing. Turn it off from the banner or the menu.'); } break; }
    case 'realtime': { const sw = document.querySelector('.sw[data-act=realtime]'); if(sw) sw.setAttribute('aria-checked', 'false'); S.pretend = null; lsSet('tg-pretend', null); setTimeout(() => { closeModal(); render(); toast('Rehearse is off. Back to real time.'); }, sw ? 180 : 0); break; }
    case 'askReset': openModal('reset'); break;
    case 'doReset': resetAll(); closeModal(); break;
    case 'crashHome': S.draft = null; closeModal(); S.view = homeView(); render(); break;
    case 'crashReload': location.reload(); break;
    case 'close': closeModal(); break;
    default: if(Object.prototype.hasOwnProperty.call(ACCOUNT_ACTS, act)) ACCOUNT_ACTS[act](el, e);
  }
});
function afterLeave(v){ closeModal(); if(v === 'editRecipe' && S.pendingRecipe){ const k = S.pendingRecipe; S.pendingRecipe = null; startDraft('recipe', {recipeId:k}); S.view = 'editRecipe'; render(); } else go(v, true); }
/* ============ DROPDOWNS (desktop) ============ */
const ddFine = () => window.matchMedia('(pointer:fine) and (min-width:720px)').matches;
let ddOpen = null;
function ddClose(){ if(ddOpen){ ddOpen.pop.remove(); ddOpen.sel.classList.remove('dd-on'); ddOpen = null; } }
function ddMark(){ ddOpen.pop.querySelectorAll('.dd-o').forEach((el, i) => el.classList.toggle('act', i === ddOpen.i)); const a = ddOpen.pop.querySelector('.act'); if(a) a.scrollIntoView({block:'nearest'}); }
function ddShow(sel){
  ddClose(); if(sel.disabled) return;
  const r = sel.getBoundingClientRect(), pop = document.createElement('div');
  pop.className = 'dd'; pop.setAttribute('role', 'listbox');
  pop.innerHTML = [...sel.options].map((o, i) => `<div class="dd-o${o.selected ? ' sel' : ''}${o.disabled ? ' dis' : ''}" role="option" data-i="${i}" aria-selected="${o.selected}">${esc(o.text)}</div>`).join('');
  document.body.appendChild(pop);
  const below = window.innerHeight - r.bottom - 14, h = Math.min(pop.scrollHeight, 340);
  pop.style.minWidth = r.width + 'px'; pop.style.left = Math.min(r.left, window.innerWidth - pop.offsetWidth - 8) + 'px';
  if(below >= Math.min(h, 220) || r.top < below){ pop.style.top = (r.bottom + 6) + 'px'; pop.style.maxHeight = Math.max(140, below) + 'px'; }
  else { pop.style.maxHeight = (r.top - 16) + 'px'; pop.style.top = Math.max(8, r.top - 6 - Math.min(h, r.top - 16)) + 'px'; }
  ddOpen = {sel, pop, i: sel.selectedIndex}; sel.classList.add('dd-on');
  const cur = pop.querySelector('.sel'); if(cur) cur.scrollIntoView({block:'nearest'});
}
function ddPick(i){
  const sel = ddOpen.sel; ddClose(); sel.focus();
  if(i < 0 || !sel.options[i] || sel.options[i].disabled || sel.selectedIndex === i) return;
  sel.selectedIndex = i; sel.dispatchEvent(new Event('input', {bubbles:true})); sel.dispatchEvent(new Event('change', {bubbles:true}));
}
document.addEventListener('mousedown', e => {
  const sel = e.target.closest && e.target.closest('select');
  if(sel && ddFine()){ e.preventDefault(); if(ddOpen && ddOpen.sel === sel){ ddClose(); return; } sel.focus(); ddShow(sel); return; }
  if(ddOpen && !(e.target.closest && e.target.closest('.dd'))) ddClose();
}, true);
document.addEventListener('click', e => { const o = e.target.closest && e.target.closest('.dd-o'); if(o && ddOpen && !o.classList.contains('dis')) ddPick(+o.dataset.i); }, true);
document.addEventListener('keydown', e => {
  if(ddOpen){
    const n = ddOpen.sel.options.length;
    if(e.key === 'Escape'){ e.preventDefault(); e.stopPropagation(); const s = ddOpen.sel; ddClose(); s.focus(); return; }
    if(e.key === 'ArrowDown' || e.key === 'ArrowUp'){ e.preventDefault(); ddOpen.i = Math.max(0, Math.min(n - 1, ddOpen.i + (e.key === 'ArrowDown' ? 1 : -1))); ddMark(); return; }
    if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); ddPick(ddOpen.i); return; }
    if(e.key === 'Tab') ddClose();
    return;
  }
  const sel = e.target.closest && e.target.closest('select');
  if(sel && ddFine() && (e.key === ' ' || e.key === 'Enter' || (e.altKey && e.key === 'ArrowDown'))){ e.preventDefault(); ddShow(sel); return; }
  const pop = e.target.closest && e.target.closest('.menu-pop');
  if(e.key === 'Escape' && document.querySelector('.menu-pop:not([hidden])')){ const open = document.querySelector('.menu-pop:not([hidden])'); closeMenus(); const b = open.previousElementSibling; if(b) b.focus(); e.stopPropagation(); return; }
  if(pop && (e.key === 'ArrowDown' || e.key === 'ArrowUp')){ e.preventDefault(); const items = [...pop.querySelectorAll('[role=menuitem]')], i = items.indexOf(document.activeElement); const nx = items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]; if(nx) nx.focus(); }
}, true);
window.addEventListener('scroll', e => { if(ddOpen && e.target !== ddOpen.pop) ddClose(); if(!(e.target.closest && e.target.closest('.menu-pop'))) closeMenus(); }, true);
window.addEventListener('resize', () => ddClose());
document.addEventListener('keydown', e => {
  if(e.key === 'Escape') closeModal();
  if(e.key === 'Enter' && e.target.id === 'land-name'){ e.preventDefault(); landContinue(); }
  if(e.key === 'Enter' && !e.shiftKey && e.target.id === 'chat-input'){ e.preventDefault(); chatSend(); }
  if(e.key === 'Enter' && !e.shiftKey && e.target.id === 'rv-input'){ e.preventDefault(); reviewSend(); }
  const g = e.target.closest && e.target.closest('[data-grip]');
  if(g && (e.key === 'ArrowUp' || e.key === 'ArrowDown')){
    e.preventDefault();
    const t = findTask(S.draft.plan, g.dataset.grip); t.t = fromMin(toMin(t.t) + (e.key==='ArrowUp' ? -5 : 5));
    render(); const ng = document.querySelector(`[data-grip="${CSS.escape(t.id)}"]`); if(ng) ng.focus();
  }
});

/* Drag on the schedule timeline */
let drag = null, raf = 0;
document.addEventListener('pointerdown', e => {
  const g = e.target.closest && e.target.closest('[data-grip]'); if(!g || !S.draft) return;
  e.preventDefault();
  const blk = g.closest('.blk'), t = findTask(S.draft.plan, g.dataset.grip);
  drag = {t, blk, y0: e.clientY, m0: toMin(t.t), top0: parseFloat(blk.style.top), pid: e.pointerId};
  try{ g.setPointerCapture(e.pointerId); }catch(_){}
  blk.classList.add('dragging');
});
document.addEventListener('pointermove', e => {
  if(!drag || e.pointerId !== drag.pid) return;
  const delta = Math.round((e.clientY - drag.y0) / PPM / 5) * 5;
  const m = Math.max(0, Math.min(23*60+55, drag.m0 + delta));
  drag.blk.style.top = (drag.top0 + (m - drag.m0) * PPM) + 'px';
  drag.t.t = fromMin(m);
  const lbl = drag.blk.querySelector('.blk-time'); if(lbl) lbl.textContent = fmtTime(at(drag.t.day, drag.t.t));
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(() => {
    refreshImpact();
    const bad = new Set(planIssues(S.draft.plan).flatMap(i => i.ids));
    document.querySelectorAll('.blk').forEach(b => b.classList.toggle('bad', bad.has(b.dataset.id)));
  });
});
function endDrag(e){ if(!drag || (e && e.pointerId !== drag.pid)) return; drag = null; render(); }
document.addEventListener('pointerup', endDrag);
document.addEventListener('pointercancel', endDrag);

async function resetAll(){
  const ids = Object.keys(S.tasks); S.tasks = {}; render();
  if(!db){ lsSet('tg-local2', {tasks:{}, people:S.people, plan:S.plan}); return; }
  for(const id of ids){ try{ await db.doc('tasks/'+id).delete(); }catch(e){} }
  toast('Progress cleared.');
}

