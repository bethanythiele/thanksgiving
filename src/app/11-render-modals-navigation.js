/* Builds the whole page. render() catches anything this throws and shows crashHtml() instead of a blank screen. */
function pageHtml(landing, role, nav){
  if(S.page) return renderOutside();
  let body;
  if(!S.ready) body = S.stuck ? stuckHtml() : '<div class="wrap"><section class="card"><h2>Loading…</h2><p class="sub" style="margin:0">Getting the latest plan and progress.</p></section></div>';
  else if(landing) body = renderLanding();
  else if(S.view === 'addDish') body = bulkOK() ? renderAddDishes() : renderAddDish();
  else if(S.view === 'importDish') body = renderImportDish();
  else if(S.view === 'reading') body = renderReading();
  else if(S.view === 'bulkReview' && S.draft && S.draft.kind === 'bulk') body = renderBulkReview();
  else if(S.view === 'editRecipe' && S.draft) body = renderEditRecipe();
  else if(S.view === 'aiReview' && S.draft && S.draft.ai) body = renderAIReview();
  else if(role === 'host') body = ({dashboard:renderDashboard, recipes:renderRecipes, recipe:renderRecipe, helpers:renderHelpersAdmin, recipesAdmin:renderRecipes,
    kitchen:renderKitchen, dinner:renderDinner, schedule:renderSchedule, chat:renderChat}[S.view] || renderDashboard)();
  else if(role === 'owner') body = ({mine:renderOwner, recipes:renderRecipes, recipe:renderRecipe, help:renderHelper}[S.view] || renderOwner)();
  else body = renderHelper();
  if(!S.ready) return `<div class="band"><h1 class="band-t">Hello!</h1></div><main class="sheet-main">${body}</main>`;
  if(landing) return rehearseBar() + body;
  // the privacy page, as small print at the bottom of the main pages
  const foot = S.eid && ['dashboard', 'recipes', 'recipe', 'helpers', 'mine', 'help', 'helper', undefined, null, ''].includes(S.view) && !S.draft ? '<p class="pagefoot"><button class="btn link" data-act="privacy">Privacy</button></p>' : '';
  return rehearseBar() + header() + `<main class="sheet-main">${banner()}${body}${foot}</main>` + (nav ? bottomNav() : '');
}
function crashHtml(){
  return `<main class="sheet-main" data-crash><div class="wrap"><section class="card" role="alert"><h2>This page hit a problem</h2>
    <p class="sub">Your saved plan and progress are safe. Go back to the start, or reload the page.</p>
    <div class="btns"><button class="btn primary" data-act="crashHome">Go to the start</button><button class="btn" data-act="crashReload">Reload</button></div></section></div></main>`;
}

/* ============ ROOT RENDER ============ */
function render(){
  if(drag){ return; }
  ddClose();
  const app = document.getElementById('app');
  const focus = document.activeElement && document.activeElement.closest && document.activeElement.closest('#app') ? captureFocus() : null;
  const logPos = S.view === 'chat' && document.getElementById('chat-log') ? {top: window.scrollY, end: window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 8} : null;
  const landing = !S.page && S.ready && (!S.me || S.view === 'landing');
  const role = S.ready && !landing && !S.page ? effRole() : null;
  if(S.ready && !landing){ if(S.view !== S.lastView) noteBack(S.lastView, S.view); S.lastView = S.view; } else S.lastView = null;
  const nav = role === 'host' || role === 'owner';
  let html;
  try{ html = pageHtml(landing, role, nav); }
  catch(e){ console.error('Render failed', e); html = crashHtml(); }
  document.body.classList.toggle('has-nav', !!nav && !html.includes('data-crash'));
  app.innerHTML = html;
  enhanceCards();
  { const sb = app.querySelector('.savebar'); document.body.classList.toggle('has-bar', !!sb); document.body.style.setProperty('--barh', sb ? ((sb.querySelector('.savebar-in') || sb).offsetHeight + 12) + 'px' : '0px'); }
  if(focus) restoreFocus(focus);
  if(S.chatScroll && S.view === 'chat'){ S.chatScroll = false; scrollChat(); }
  else if(logPos && S.view === 'chat') window.scrollTo(0, logPos.end ? document.documentElement.scrollHeight : logPos.top);
  const dlg = document.querySelector('.dialog[data-kind="task"]');
  if(dlg && S.modalTask) dlg.innerHTML = taskModalHtml(S.modalTask);
}
/* ============ COLLAPSIBLE CARDS ============ */
function cardScope(){
  const role = S.ready && S.me && S.view !== 'landing' ? effRole() : null;
  if(role === 'host') return (!S.view || S.view === 'dashboard') ? 'dashboard' : null;
  if(role === 'owner') return S.view === 'help' ? 'help' : (['recipes', 'recipe'].includes(S.view) ? null : 'mine');
  return role ? 'helper' : null;
}
function enhanceCards(){
  const scope = cardScope(); if(!scope) return;
  for(const card of document.querySelectorAll('#app .sheet-main section.card')){
    if(card.classList.contains('hero') || card.classList.contains('jobcard') || card.classList.contains('setup')) continue;
    let h = card.querySelector(':scope > .card-h'); let h2 = h ? h.querySelector(':scope > h2') : card.querySelector(':scope > h2');
    if(!h2) continue;
    if(!h){ h = document.createElement('div'); h.className = 'card-h'; card.insertBefore(h, h2); h.appendChild(h2); }
    const name = h2.textContent.trim(), key = scope + ':' + (h2.id || name), closed = S.closedCards.has(key);
    const t = document.createElement('div'); t.className = 'card-t'; h.insertBefore(t, h2);
    t.innerHTML = `<button class="ctog" data-act="cardToggle" data-k="${esc(key)}" aria-expanded="${!closed}" aria-label="${closed ? 'Show' : 'Hide'} ${esc(name)}">${closed ? I_CHEV_R : I_CHEV_D}</button>`;
    t.appendChild(h2); h2.dataset.act = 'cardToggle'; h2.dataset.k = key; h2.classList.add('ctog-h');
    card.classList.toggle('closed', closed);
  }
}
function closeMenus(except){ for(const m of document.querySelectorAll('.menu-pop:not([hidden])')) if(m !== except){ m.hidden = true; const b = m.previousElementSibling; if(b) b.setAttribute('aria-expanded', 'false'); } }
function captureFocus(){ const el = document.activeElement; let s = null, e = null; try{ s = el.selectionStart; e = el.selectionEnd; }catch(_){} return el.dataset && el.dataset.b ? {b: el.dataset.b, s, e} : (el.id ? {id: el.id, s, e} : null); }
function restoreFocus(f){
  const el = f.b ? document.querySelector(`[data-b="${CSS.escape(f.b)}"]`) : document.getElementById(f.id);
  if(el){ el.focus(); try{ if(f.s != null) el.setSelectionRange(f.s, f.e); }catch(e){} }
}
function refreshImpact(){
  const box = document.getElementById('impact'); if(box) box.innerHTML = impactHtml();
  const sb = document.querySelector('.savebar'); if(sb) sb.outerHTML = saveBar();
}

/* ============ MODALS ============ */
function openModal(kind, id){
  const m = document.getElementById('modal'); let inner = '';
  if(kind === 'menu'){
    const role = effRole(), mm = role === 'host';
    const mi = (act, v, icon, label, sub) => `<button class="menu-item" data-act="${act}" ${v?`data-v="${v}"`:''}><span class="mi-ico">${icon}</span><span><b>${label}</b>${sub?`<span>${sub}</span>`:''}</span></button>`;
    const items = mm ? [
      mi('go','recipes',IC.book,'Recipes','Edit, review or remove recipes'),
      ...(S.eid && S.hostUser ? [mi('openInvite','',IC.people,'Invite people','Share a link for helpers or add a co-host')] : []),
      mi('go','schedule',IC.cal,'Schedule','Drag steps to new times'),
      mi('go','dinner',IC.clock,'Dinner time','Change your goal'),
      mi('go','kitchen',IC.pot,'Kitchen setup','Oven space, burners and tools'),
      mi('go','helpers',IC.clip,'Helper jobs','Progress and who does what'),
      mi('askReset','',IC.trash,'Clear all progress','Uncheck everything for everyone')
    ].join('') : role === 'owner' ? '' : [mi('go','addDish',IC.plus2,'Add a dish','Paste a recipe or add a photo')].join('');
    const lower = [S.eid ? mi('goHome','',IC.home,'All events', isGoogle() ? 'View, manage and create events' : 'Your other events') : '',
      S.eid && !S.hostUser ? mi('askLeave','',IC.out,'Leave this event','Takes your name off the plan') : ''].join('');
    const evName = S.eid ? (S.plan && S.plan.name) || (S.event && S.event.name) || '' : '';
    // Only while rehearsing (on any role): a switch at the top to get back to real time
    const rh = S.pretend ? `<div class="rh-row"><div><b id="rh-sw-l">Rehearse</b><span>Pretend time <span class="rh-time">${esc(fmtDT(now()))}</span>. Only this device sees it.</span></div><button class="sw" role="switch" aria-checked="true" aria-labelledby="rh-sw-l" data-act="realtime"></button></div>` : '';
    m.innerHTML = `<div class="scrim drawer" data-act="scrim"><div class="drawer-panel" role="dialog" aria-modal="true" aria-labelledby="dlg-h" tabindex="-1">
      <div class="drawer-top"><span class="grabber" aria-hidden="true"></span><button class="drawer-close" data-act="close" aria-label="Close menu">${IC.x}</button></div>
      <div class="drawer-me"><div class="avatar" aria-hidden="true">${esc((S.me && S.me.name || '?').slice(0,1).toUpperCase())}</div><div><b id="dlg-h">${esc(S.me ? S.me.name : 'Menu')}</b><span>${mm ? 'Host' : role === 'owner' ? 'Dish owner' : 'Helper'}</span></div>
        <button class="drawer-switch" data-act="switch" aria-label="Switch user" title="Switch user"><span class="ds-ico" aria-hidden="true">${IC.swap}</span></button></div>
      ${rh}
      ${items ? `<div class="menu-sec">${evName ? `<p class="menu-lbl">${esc(evName)}</p>` : ''}<div class="menu">${items}</div></div>` : ''}
      ${lower ? `<div class="menu menu-foot">${lower}</div>` : ''}
      <div class="drawer-end">${isGoogle() ? `<button class="btn link" data-act="signOut">Sign out</button>` : '<span></span>'}<span class="drawer-ver">${esc(APP_VERSION)}</span></div>
    </div></div>`;
    m.querySelector('.drawer-panel').focus();   // into the menu, without lighting up its first item
    return;
  } else if(kind === 'taskTime'){
    S.ttId = id;
    m.innerHTML = `<div class="scrim" data-act="scrim"><div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-h" data-kind="taskTime">${taskTimeHtml(id)}</div></div>`;
    const f = m.querySelector('select,input'); if(f) f.focus();
    return;
  } else if(kind === 'task'){
    S.modalTask = id;
    m.innerHTML = `<div class="scrim" data-act="scrim"><div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-h" data-kind="task">${taskModalHtml(id)}</div></div>`;
    const f = m.querySelector('button'); if(f) f.focus();
    return;
  } else if(kind === 'ovenTime'){
    const t = findTask(S.plan, id), s = prog(id);
    inner = `<h2 id="dlg-h">${esc(t.title)}</h2>
      <label class="field" for="oven-time">What time did it go in?<input id="oven-time" type="time" value="${hm(s.inOvenAt || now())}"></label>
      <div class="sub">Oven at ${t.oven.temp}°F. Ready in ${rangeDur(t.oven.min, t.oven.max)}.</div>
      <div class="btns"><button class="btn heat" data-act="saveOven" data-id="${id}">Save</button><button class="btn ghost" data-act="close">Cancel</button></div>`;
  } else if(kind === 'pretend'){
    const ms = S.pretend ? now() : at(0, '15:20'), p = zoneParts(ms);
    const val = `${ymdStr([p.y, p.mo, p.d])}T${hm(ms)}`;
    inner = `<h2 id="dlg-h">Pretend it's…</h2>
      <label class="field" for="pretend-time">Date and time<input id="pretend-time" type="datetime-local" value="${val}" min="${pretendRange()[0]}" max="${pretendRange()[1]}"></label>
      <div class="sub">The clock keeps running from there. Only this device sees it.</div>
      <div class="btns"><button class="btn primary" data-act="savePretend">Use this time</button>${S.pretend?'<button class="btn" data-act="realtime">Back to real time</button>':''}<button class="btn ghost" data-act="close">Cancel</button></div>`;
  } else if(kind === 'ask'){ inner = askModalHtml(id);
  } else if(kind === 'askPerson'){ inner = askPersonModalHtml(id);
  } else if(kind === 'newJob'){ inner = newJobModalHtml(id);
  } else if(kind === 'newEvent'){ inner = newEventModalHtml(id);
  } else if(kind === 'invite'){ inner = inviteModalHtml(null);
  } else if(kind === 'deleteEvent'){ const ev = eventById(id); inner = confirmModalHtml(`Delete ${(ev && ev.name) || 'this event'}?`, 'This deletes the plan, the recipes, everyone\'s progress and names, and the invite link, for everyone. It can\'t be undone.', 'deleteEvent', 'Delete event', id);
  } else if(kind === 'leaveEvent'){ inner = confirmModalHtml(`Leave ${(S.event && S.event.name) || 'this event'}?`, 'Your name comes off the plan. Steps you finished stay finished. To come back, you\'ll need the invite link again.', 'leaveEvent', 'Leave event');
  } else if(kind === 'chatNew'){
    inner = `<h2 id="dlg-h">Start a new chat?</h2><p style="margin:0">This clears the conversation. Your plan stays as it is${S.draft && S.draft.kind === 'chat' && dirty() ? ', and changes you haven\'t applied are dropped' : ''}.</p>
      <div class="btns"><button class="btn primary" data-act="doChatNew">Start new chat</button><button class="btn ghost" data-act="close">Keep this one</button></div>`;
  } else if(kind === 'reset'){
    inner = `<h2 id="dlg-h">Clear all progress?</h2><p style="margin:0">This unchecks every step, clears oven times and releases every helper job, for everyone. Your recipes and schedule stay.</p>
      <div class="btns"><button class="btn primary" data-act="doReset">Clear everything</button><button class="btn ghost" data-act="close">Keep it</button></div>`;
  } else if(kind === 'removeRecipe'){
    const r = S.plan.recipes[id] || (S.draft && S.draft.plan.recipes[id]);
    inner = `<h2 id="dlg-h">Remove ${esc(r ? r.name : 'this recipe')}?</h2><p style="margin:0">Its ingredients, method and every plan step for it are removed for everyone.</p>
      <div class="btns"><button class="btn primary" data-act="removeRecipe" data-id="${id}">Remove recipe</button><button class="btn ghost" data-act="close">Keep it</button></div>`;
  } else if(kind === 'leave'){
    inner = `<h2 id="dlg-h">Discard your changes?</h2><p style="margin:0">You have edits you haven't saved.</p>
      <div class="btns"><button class="btn primary" data-act="saveAndGo" data-v="${id}">Save and continue</button><button class="btn" data-act="discardAndGo" data-v="${id}">Discard</button><button class="btn ghost" data-act="close">Keep editing</button></div>`;
  } else if(kind === 'editTime'){
    const t = findTask(S.draft.plan, id);
    inner = `<h2 id="dlg-h">${esc(t.title)}</h2>
      <div class="fgrid"><label class="field">Day${daySelect('id="et-day"', t.day, S.draft ? S.draft.plan : S.plan)}</label>
      <label class="field">Start time<input id="et-time" type="time" value="${esc(t.t)}"></label>
      ${t.oven ? '' : `<label class="field">Minutes<input id="et-dur" type="number" min="0" max="600" value="${t.dur||0}"></label>`}</div>
      <div class="btns"><button class="btn primary" data-act="applyTime" data-id="${id}">Apply</button><button class="btn ghost" data-act="close">Cancel</button></div>`;
  }
  m.innerHTML = `<div class="scrim" data-act="scrim"><div class="dialog${kind==='menu'?' sheet':''}" role="dialog" aria-modal="true" aria-labelledby="dlg-h" data-kind="${kind}">${inner}</div></div>`;
  const f = m.querySelector('[data-autofocus]') || m.querySelector('input,select,.menu-item,button'); if(f) f.focus();
}
function closeModal(){ document.getElementById('modal').innerHTML = ''; S.modalTask = null; }
function taskModalHtml(id){
  const t = findTask(S.plan, id); if(!t) return '';
  return `<div class="card-h dlg-h"><h2 id="dlg-h">${esc(t.title)}</h2>${xClose()}</div>
    ${t.who==='h' ? neededBy(dueOf(S.plan,t), isDone(t)) : ''}
    <div class="tasks">${taskRow(t, {forceOpen:true, withDay:true})}</div>`;
}
let toastTimer;
function toast(msg){ const el = document.getElementById('toast'); el.innerHTML = `<div class="toast">${esc(msg)}</div>`; clearTimeout(toastTimer); toastTimer = setTimeout(()=>{ el.innerHTML=''; }, 5500); }

/* ============ NAVIGATION ============ */
function go(v, force){
  closeModal();
  const editorViews = ['editRecipe','aiReview','kitchen','dinner','schedule','chat'];
  if(S.view === 'aiReview' && S.draft && S.draft.ai && S.draft.ai.ctl && S.draft.ai.busy) S.draft.ai.ctl.abort();
  if(!force && editorViews.includes(S.view) && S.draft && (dirty() || S.draft.mode === 'new') && S.draft.mode !== 'review' && v !== S.view){ openModal('leave', v); return; }
  if(v === 'kitchen'){ startDraft('kitchen'); setTimeout(() => setupDone('kitchen')); }
  else if(v === 'dinner'){ startDraft('dinner', {shift:true}); }
  else if(v === 'schedule'){ startDraft('schedule'); }
  else if(v === 'chat'){ if(S.draft && S.draft.kind !== 'chat') S.draft = null; }
  else if(!editorViews.includes(v)) S.draft = null;
  if(v === 'addDish' || v === 'importDish'){ S.add = null; S.bulk = null; }
  if(v === 'chat') S.chatScroll = true;
  S.view = v; window.scrollTo(0,0); render();
}
function openRecipeEditor(k){
  closeModal();
  if(['editRecipe','kitchen','dinner','schedule'].includes(S.view) && dirty() && !(S.view==='editRecipe' && S.draft.recipeId===k)){ S.pendingRecipe = k; openModal('leave', 'editRecipe'); return; }
  startDraft('recipe', {recipeId:k}); S.openTask = null; S.view = 'editRecipe'; render(); window.scrollTo(0,0);
}

/* ============ DRAFT BINDING ============ */
function setPath(obj, parts, val){
  let o = obj;
  for(let i=0;i<parts.length-1;i++){ const p = parts[i]; if(o[p] == null) o[p] = /^\d+$/.test(parts[i+1]) ? [] : {}; o = o[p]; }
  o[parts[parts.length-1]] = val;
}
function applyBind(el){
  const d = S.draft; if(!d) return false;
  const path = el.dataset.b, type = el.dataset.type;
  let val = el.type === 'checkbox' ? el.checked : el.value;
  if(type === 'num'){ val = Number(val); if(!isFinite(val)) return false; }
  if(type === 'lines') val = String(val).split('\n').map(s=>s.trim()).filter(Boolean);
  const plan = d.plan, parts = path.split('.');
  if(parts[0] === 'r'){ setPath(plan.recipes[d.recipeId], parts.slice(1), val); }
  else if(parts[0] === 'ing'){ setPath(plan.recipes[d.recipeId].ingredients, parts.slice(1), val); }
  else if(parts[0] === 'step'){ setPath(plan.recipes[d.recipeId].steps, parts.slice(1), val); }
  else if(parts[0] === 'k'){ setPath(plan.kitchen, parts.slice(1), val); }
  else if(parts[0] === 'pot'){ setPath(plan.kitchen.pots, parts.slice(1), val); }
  else if(parts[0] === 'tool'){ setPath(plan.kitchen.tools, parts.slice(1), val); }
  else if(parts[0] === 't'){
    const t = findTask(plan, parts[1]); if(!t) return false;
    const f = parts.slice(2);
    if(f[0] === 'ovenOn'){ if(val){ t.oven = {temp:350, slots:1, min: t.dur||30, max:(t.dur||30)+5, check:''}; } else { t.dur = t.oven ? t.oven.min : t.dur; delete t.oven; } }
    else if(f[0] === 'who'){
      if(val === 'h') makeHelperJob(plan, t);
      else if(val === 'mm') makeHostTask(plan, t);
    }
    else if(f[0] === 'for' && f[1] === 'id'){ if(val){ t.for = {id: val, before: (t.for && t.for.before) || 0}; delete t.due; } else { const due = dueOf(plan,t); t.due = [dayOf(due), hm(due)]; delete t.for; } }
    else if(f[0] === 'keyMode'){ if(val === 'yes') t.key = true; else if(val === 'no') t.key = false; else delete t.key; }
    else if(f[0] === 'forAt'){ const tg = t.for && findTask(plan, t.for.id); if(tg){ const cur = dueOf(plan, t), day = f[1] === 'day' ? val : dayOf(cur), tm = f[1] === 'time' ? validHM(val) : hm(cur); if(tm) t.for.before = Math.round((sched(plan, tg, true) - at(day, tm)) / 60000); } }
    else if(f[0] === 'due'){ const cur = dueOf(plan, t); t.due = f[1] === '0' ? [val, t.due ? t.due[1] : hm(cur)] : [t.due ? t.due[0] : dayOf(cur), val]; }
    else if(f[0] === 'oven' && (f[1] === 'min' || f[1] === 'max')){ setPath(t, f, val); if(t.oven.max < t.oven.min) t.oven[f[1]==='min'?'max':'min'] = val; t.dur = t.oven.min; }
    else setPath(t, f, val);
  }
  return true;
}

