/* ============ EDITORS: shared ============ */
function startDraft(kind, extra){ S.draft = Object.assign({kind, plan: clone(S.plan), base: clone(S.plan)}, extra || {}); }
function dirty(){ return !!S.draft && (JSON.stringify(S.draft.plan) !== JSON.stringify(S.draft.base) || !!S.draft.ownerChanged); }
function impactHtml(){
  const d = S.draft; if(!d) return '';
  const plan = d.plan, base = d.base;
  const iss = planIssues(plan), baseKeys = new Set(planIssues(base).map(i=>i.text));
  const pf = plannedFinish(plan), goal = dinnerAt(plan), pfBase = plannedFinish(base);
  const moved = [];
  for(const t of plan.tasks){
    const b = findTask(base, t.id);
    if(!b){ moved.push(`Added: "${t.title}"`); continue; }
    if(t.who !== b.who){ moved.push(`"${t.title}" is now ${t.who==='mm' ? 'a host-only task' : 'a helper job'}`); continue; }
    if(t.who === 'mm'){ const a = sched(base,b), z = sched(plan,t); if(a !== z || len(b) !== len(t)) moved.push(`"${t.title}": ${fmtDT(a)} → ${fmtDT(z)}${len(b)!==len(t) ? ` (${dur(len(b))} → ${dur(len(t))})` : ''}`); }
    else { const a = dueOf(base,b), z = dueOf(plan,t); if(a !== z) moved.push(`Helper deadline "${t.title}": by ${fmtDT(a)} → by ${fmtDT(z)}`); }
  }
  for(const b of base.tasks) if(!findTask(plan, b.id)) moved.push(`Removed: "${b.title}"`);
  if((plan.date || DEFAULT_DATE) !== (base.date || DEFAULT_DATE)) moved.unshift(`Dinner moves to ${DAY_LABEL[0]}. Every step moves with it, and make-ahead prep moves to the days before.`);
  const finishLine = pf > goal ? `<span class="pill crit">Food ready ${esc(fmtTime(pf))}, ${dur(mins(pf-goal))} after your ${esc(fmtTime(goal))} goal</span>` : `<span class="pill good">Everything ready by ${esc(fmtTime(goal))}</span>`;
  return `<div class="impact">
    <div class="card-h"><h2>What this changes</h2>${dirty() ? '<span class="pill warn">Not saved</span>' : '<span class="pill neutral">No changes yet</span>'}</div>
    <div>${finishLine}${pf !== pfBase ? ` <span class="sub">(was ${esc(fmtTime(pfBase))})</span>` : ''}</div>
    ${!S.noAI && d.kind === 'recipe' && d.recipeId !== 'general' && iss.some(i => !baseKeys.has(i.text)) ? `<div class="btns"><button class="btn small primary" data-act="fixAI">Fix the timing with the Assistant</button></div>` : ''}
    <div><h3>Conflicts ${iss.length ? `<span class="sub">${iss.length}</span>` : ''}</h3>
      ${iss.length ? `<div class="alerts">${iss.map(i=>`<div class="alert ${i.lv}"><p>${baseKeys.has(i.text)?'':'<b class="newtag">New</b> '}${esc(i.text)}</p></div>`).join('')}</div>` : '<p class="empty">No conflicts. Equipment, oven space and timing all fit.</p>'}
    </div>
    <div><h3>Steps that moved ${moved.length ? `<span class="sub">${moved.length}</span>` : ''}</h3>
      ${moved.length ? `<ul class="moved">${moved.slice(0,14).map(m=>`<li>${esc(m)}</li>`).join('')}${moved.length>14?`<li>…and ${moved.length-14} more</li>`:''}</ul>` : '<p class="empty">Nothing has moved.</p>'}
    </div>
  </div>`;
}
function saveBar(){
  const d = S.draft, mode = d && d.mode || 'edit', dt = dirty();
  let label = 'You have unsaved changes', btns;
  if(mode === 'new'){ label = isHost() ? 'Ready to add it?' : 'The host reviews new dishes before they join the plan.'; btns = `<button class="btn ghost" data-act="discard">Cancel</button><button class="btn primary" data-act="saveDraft">${isHost() ? 'Add to plan' : 'Send to host'}</button>`; }
  else if(mode === 'review'){ label = 'Accept this dish into the plan?'; btns = `<button class="btn ghost" data-act="declineSub">Decline</button><button class="btn primary" data-act="saveDraft">Accept</button>`; }
  // Kitchen setup, same one Save: with new pots, pans or tools, Save first has the Assistant find the steps that use
  // them, shows them on the page, then approve and save, or save without those step updates
  else if(d.kind === 'kitchen' && d.matching){ label = 'Finding the steps that use your new equipment…'; btns = `<button class="btn ghost" data-act="stopMatch">Stop</button>${tipBtn('kitSkip', 'Save without the step updates', KIT_SKIP_TIP, 'tip-kskip')}`; }
  else if(d.kind === 'kitchen' && d.matchReview){ const n = d.matchReview.n; label = n ? `The Assistant matched your new equipment to ${n} step${n === 1 ? '' : 's'}. Check the list, then save.` : 'No steps need your new equipment, so it won\'t limit the plan.';
    btns = n ? `${tipBtn('kitSkip', 'Save without the step updates', KIT_SKIP_TIP, 'tip-kskip')}<button class="btn primary" data-act="kitApprove">Approve and save</button>` : `<button class="btn primary" data-act="kitApprove">Save</button>`; }
  else if(d.kind === 'kitchen' && d.matchErr && kitNeedsMatch()){ label = d.matchErr; btns = `${tipBtn('kitSkip', 'Save without the step updates', KIT_SKIP_TIP, 'tip-kskip')}<button class="btn primary" data-act="saveDraft">Try again</button>`; }
  else { if(!dt) label = 'No unsaved changes'; else if(saveNeedsReview()) label = 'You changed the recipe. When you save, you\'ll check the step updates first.'; else if(kitNeedsMatch()) label = 'You added equipment. When you save, you\'ll check which steps use it first.'; btns = `<button class="btn ghost" data-act="discard" ${dt?'':'disabled'}>Discard</button><button class="btn primary" data-act="saveDraft" ${dt?'':'disabled'}>Save changes</button>`; }
  // while Kitchen setup checks its new equipment, the bar lays out like the recipe review's (stacked on phones)
  const rv = d && d.kind === 'kitchen' && (d.matching || d.matchReview || (d.matchErr && kitNeedsMatch()));
  return `<div class="savebar${rv ? ' rv-bar' : ''}" role="region" aria-label="Save changes"><div class="savebar-in"><span>${d && d.matching ? '<span class="spinner" aria-hidden="true"></span> ' : ''}${esc(label)}</span><div class="btns">${btns}</div></div></div>`;
}
function editorPage(title, sub, body){
  return `<div class="wrap split editor">${backLink(S.view)}
    <div class="col"><section class="card"><div class="card-h pg-h"><h1 class="ed-h">${esc(title)}</h1></div>${sub ? `<p class="sub" style="margin:0">${sub}</p>` : ''}</section>${body}</div>
    <aside class="rail"><section class="card" id="impact" aria-live="polite">${impactHtml()}</section></aside>
  </div>${saveBar()}`;
}
const lines = a => esc((a||[]).join('\n'));

/* ============ EDITOR: one recipe ============ */
function taskForm(plan, t){
  const open = S.openTask === t.id;
  const tools = [...(plan.kitchen.pots || []), ...(plan.kitchen.tools || [])];
  const mmTasks = plan.tasks.filter(x => x.who==='mm' && x.id !== t.id).sort((a,b)=>sched(plan,a)-sched(plan,b));
  const P = 't.' + t.id + '.';
  const summary = t.who==='h' ? `Helper job · needed by ${fmtDT(dueOf(plan,t))}` : `${fmtDT(sched(plan,t))} · ${dur(len(t))}${t.oven ? ` · oven ${t.oven.temp}°F` : ''}`;
  return `<div class="tform${open?' open':''}">
    <div><b>${esc(t.title)}</b><div class="sub">${esc(summary)}</div><button class="vi" data-act="openTask" data-id="${t.id}" aria-expanded="${open}"><span class="vi-ic" aria-hidden="true">${open?I_MINUS:I_PLUS}</span>${open?'Close editor':'Edit this step'}</button></div>
    ${open ? `<div class="fgrid">
      <label class="field wide">Step name<input data-b="${P}title" value="${esc(t.title)}"></label>
      <label class="field">Key step<select data-b="${P}keyMode" data-struct="1"><option value="" ${t.key == null ? 'selected' : ''}>Automatic (${keyMap(plan)[t.id] && t.key == null ? 'yes' : t.key == null ? 'no' : '…'})</option><option value="yes" ${t.key === true ? 'selected' : ''}>Yes, it's key</option><option value="no" ${t.key === false ? 'selected' : ''}>No</option></select></label>
      <label class="field">Who does it<select data-b="${P}who" data-struct="1"><option value="mm" ${t.who==='mm'?'selected':''}>Host-only (or the dish's owner)</option><option value="h" ${t.who==='h'?'selected':''}>Helper job</option></select></label>
      ${t.who==='mm' ? `
        <label class="field">Day${daySelect(`data-b="${P}day"`, t.day, plan)}</label>
        <label class="field">Start time<input type="time" data-b="${P}t" value="${esc(t.t)}" ${t.final?'disabled':''}></label>
        ${t.oven ? '' : `<label class="field">Minutes<input type="number" min="0" max="600" data-b="${P}dur" data-type="num" value="${t.dur||0}"></label>`}
        <label class="field check-field"><input type="checkbox" data-b="${P}ovenOn" data-struct="1" ${t.oven?'checked':''}> Uses the oven</label>
        ${t.oven ? `
          <label class="field">Oven °F<input type="number" min="150" max="550" step="5" data-b="${P}oven.temp" data-type="num" value="${t.oven.temp}"></label>
          <label class="field">Oven spaces<input type="number" min="1" max="8" data-b="${P}oven.slots" data-type="num" value="${t.oven.slots||1}"></label>
          <label class="field">Bake, min<input type="number" min="1" max="720" data-b="${P}oven.min" data-type="num" value="${t.oven.min}"></label>
          <label class="field">Bake, max<input type="number" min="1" max="720" data-b="${P}oven.max" data-type="num" value="${t.oven.max}"></label>
          <label class="field wide">Done when<input data-b="${P}oven.check" value="${esc(t.oven.check||'')}"></label>` : ''}
        <label class="field">Burners it uses<input type="number" min="0" max="12" data-b="${P}uses.burner" data-type="num" value="${(t.uses||{}).burner||0}"></label>
        ${tools.length ? `<fieldset class="field wide tools"><legend>Pots, pans and tools it ties up</legend>${tools.map(x=>`<label class="toolq">${esc(x.name || 'Unnamed')}<input type="number" min="0" max="9" data-b="${P}uses.${x.id}" data-type="num" value="${(t.uses||{})[x.id]||0}"></label>`).join('')}</fieldset>` : ''}
      ` : `
        <label class="field">Minutes it takes<input type="number" min="1" max="240" data-b="${P}dur" data-type="num" value="${t.dur||5}"></label>
        <label class="field">Earliest day${daySelect(`data-b="${P}from.0"`, (t.from||[])[0], plan)}</label>
        <label class="field">Earliest time<input type="time" data-b="${P}from.1" value="${esc((t.from||[])[1]||'08:00')}"></label>
        <label class="field wide">Needed for<select data-b="${P}for.id" data-struct="1"><option value="">A fixed time</option>${mmTasks.map(x=>`<option value="${x.id}" ${(t.for||{}).id===x.id?'selected':''}>${esc(DAY_SHORT[x.day]+' '+fmtTime(sched(plan,x))+' · '+x.title)}</option>`).join('')}</select></label>
        ${(() => { const due = dueOf(plan, t), dsel = b => daySelect(`data-b="${P}${b}"`, dayOf(due), plan);
          return t.for && t.for.id
            ? `<label class="field">Needed by<span class="sub" style="font-weight:400">Day · moves with that step</span>${dsel('forAt.day')}</label><label class="field">&nbsp;<span class="sub" style="font-weight:400">Time</span><input type="time" data-b="${P}forAt.time" value="${esc(hm(due))}"></label>`
            : `<label class="field">Needed by<span class="sub" style="font-weight:400">Day</span>${dsel('due.0')}</label><label class="field">&nbsp;<span class="sub" style="font-weight:400">Time</span><input type="time" data-b="${P}due.1" value="${esc(hm(due))}"></label>`; })()}
      `}
      <label class="field wide">How to do it (one step per line)<textarea rows="4" data-b="${P}steps" data-type="lines">${lines(t.steps)}</textarea></label>
      <label class="field wide">Notes (one per line)<textarea rows="2" data-b="${P}notes" data-type="lines">${lines(t.notes)}</textarea></label>
      <div class="btns wide"><button class="btn small ghost" data-act="delTask" data-id="${t.id}">Delete this step</button></div>
    </div>` : ''}
  </div>`;
}
function renderEditRecipe(){
  const d = S.draft, plan = d.plan, k = d.recipeId, isGen = k === 'general', mode = d.mode || 'edit';
  const r = isGen ? {short:'Kitchen jobs', name:'Kitchen jobs'} : plan.recipes[k];
  if(!r) return renderRecipes();
  const tasks = plan.tasks.filter(t => t.r === k).sort(byListTime(plan));
  const canAI = !S.noAI && !isGen;
  const stepsCard = `<section class="card"><div class="card-h"><h2>Plan steps</h2><div class="btns">${canAI ? `<button class="btn small primary" data-act="aiUpdate">Update steps with the Assistant</button>` : ''}<button class="btn small" data-act="addTask">Add a plan step</button></div></div>
      ${canAI ? '<p class="sub" style="margin:0">Changed the ingredients or method? "Update steps with the Assistant" updates this dish\'s steps, helper jobs and oven times to match and fits them around everything else. You\'ll see every change and approve it before anything is saved.</p>' : ''}
      <p class="sub" style="margin:0">${mode === 'edit' ? 'The timed steps on the dashboards and the helper list.' : 'These were written from the recipe and placed in the day.'} Edit any of them. The panel shows what each change does to the rest of the plan.</p>
      <div class="tforms">${tasks.length ? tasks.map(t=>taskForm(plan,t)).join('') : '<p class="empty">No plan steps yet.</p>'}</div>
    </section>`;
  if(isGen) return editorPage('Kitchen jobs', 'General jobs that aren\'t tied to one recipe, like dishes and setting out serving bowls.', stepsCard);
  const ov = tasks.filter(t => t.oven && t.who === 'mm');
  const ovenHtml = `<section class="card oven-card" aria-labelledby="oven-h">
    <div class="card-h"><h2 id="oven-h">${IC.pot.replace('<svg','<svg class="h-ico"')}Oven</h2><button class="btn small secondary" data-act="addOvenStep">Add an oven step</button></div>
    ${ov.length ? ov.map(t => { const P = 't.' + t.id + '.'; return `<div class="ovenedit">
      <b>${esc(t.title)}</b>
      <div class="ovengrid">
        <label class="field big-num">Temperature<span class="unit-in"><input type="number" min="150" max="550" step="5" data-b="${P}oven.temp" data-type="num" value="${t.oven.temp}"><i>°F</i></span></label>
        <label class="field big-num bake">Bake time<span class="unit-in"><input type="number" min="1" max="720" data-b="${P}oven.min" data-type="num" value="${t.oven.min}"><i>to</i><input type="number" min="1" max="720" data-b="${P}oven.max" data-type="num" value="${t.oven.max}"><i>min</i></span></label>
        <label class="field">Day${daySelect(`data-b="${P}day"`, t.day, plan)}</label>
        <label class="field">Goes in at<input type="time" data-b="${P}t" value="${esc(t.t)}"></label>
        <label class="field">Oven spaces<input type="number" min="1" max="8" data-b="${P}oven.slots" data-type="num" value="${t.oven.slots||1}"></label>
        <label class="field">Done when<input data-b="${P}oven.check" value="${esc(t.oven.check||'')}"></label>
      </div></div>`; }).join('') : '<p class="empty">This dish doesn\'t use the oven.</p>'}
  </section>`;
  const people = Object.entries(S.people).filter(([kk,p]) => roleOf(p) !== 'host');
  const curOwner = 'ownerKey' in d ? d.ownerKey : ownerOf(k);
  const body = `
    ${mode === 'review' ? `<section class="card note-card"><b>${esc(personName(S.subs[d.subId] ? S.subs[d.subId].by : ''))} added this dish${d.own ? ' and will make it' : ''}.</b><p class="sub" style="margin:0">Check the oven times and the panel to see how it fits the day. Change anything you like, then accept it.</p></section>` : ''}
    ${serveEditHtml(plan, k)}
    ${ovenHtml}
    <section class="card"><h2>Dish</h2><div class="fgrid">
      <label class="field wide">Name<input data-b="r.name" value="${esc(r.name)}"></label>
    </div></section>
    <section class="card"><div class="card-h"><h2>Ingredients</h2><button class="btn small secondary" data-act="addGroup">Add a group</button></div>
      ${(r.ingredients||[]).map((g,i)=>`<div class="fgrid group"><label class="field wide">Group name<input data-b="ing.${i}.g" value="${esc(g.g)}"></label><label class="field wide">Ingredients (one per line)<textarea rows="${Math.min(10, Math.max(3, g.items.length+1))}" data-b="ing.${i}.items" data-type="lines">${lines(g.items)}</textarea></label><div class="btns wide"><button class="btn small ghost" data-act="delGroup" data-i="${i}">Remove group</button></div></div>`).join('')}
    </section>
    <section class="card"><div class="card-h"><h2>Method</h2><button class="btn small secondary" data-act="addMethod">Add a step</button></div>
      ${(r.steps||[]).length ? '' : '<p class="empty">No method yet.</p>'}
      ${(r.steps||[]).map((st,i)=>`<div class="fgrid group"><label class="field wide">Step ${i+1} title<input data-b="step.${i}.h" value="${esc(st.h)}"></label><label class="field wide">Instructions<textarea rows="3" data-b="step.${i}.x">${esc(st.x)}</textarea></label><div class="btns wide"><button class="btn small ghost" data-act="delMethod" data-i="${i}">Remove step</button></div></div>`).join('')}
    </section>
    ${stepsCard}
    <details class="card advanced"><summary><h2>Advanced</h2><span class="sub">Short name, quick facts, notes${isHost() ? ', owner' : ''}</span></summary>
      <div class="fgrid">
        <label class="field">Short name (for tabs)<input data-b="r.short" maxlength="20" value="${esc(r.short)}"></label>
        ${isHost() ? `<label class="field">Who's making it<select id="owner-sel"><option value="">The host</option>${people.map(([kk,p]) => `<option value="${kk}" ${curOwner===kk?'selected':''}>${esc(p.name)}</option>`).join('')}</select></label>` : ''}
        <label class="field wide">Quick facts (one per line)<textarea rows="3" data-b="r.meta" data-type="lines">${lines(r.meta)}</textarea></label>
        <label class="field wide">Notes (one per line)<textarea rows="3" data-b="r.notes" data-type="lines">${lines(r.notes)}</textarea></label>
      </div>
    </details>
    ${mode === 'edit' && isHost() ? `<section class="card"><div class="btns"><button class="btn ghost" data-act="askRemoveRecipe" data-id="${k}">Remove this recipe</button></div></section>` : ''}`;
  const title = mode === 'new' ? 'Review your dish' : mode === 'review' ? 'Review: ' + r.short : 'Edit: ' + r.short;
  const sub = mode === 'new' ? 'Step 2 of 2. Check what was written, especially the oven, then save.' : mode === 'review' ? '' : 'Changes stay in this editor until you save.';
  return editorPage(title, sub, body);
}

/* When the dish is served: changing it moves the dish's steps so it's ready then */
function serveEditHtml(plan, k){
  const s = serveOf(plan, k), dz = dinnerAt(plan), st = serveTimes(plan), cur = s.when === 'ahead' ? 'ahead:' + s.ahead : s.when;
  const aheadBy = a => fmtWhen(serveTarget(Object.assign({}, plan, {recipes: Object.assign({}, plan.recipes, {[k]: Object.assign({}, plan.recipes[k], {serve: {when: 'ahead', ahead: a}})})}), k));
  const opts = [['hot', `Hot, at dinner · ${fmtTime(dz)}`], ...Object.entries(SERVE_AHEAD).map(([a, l]) => ['ahead:' + a, `Made ahead: ${l.toLowerCase()} · by ${aheadBy(a)}`]),
    ['before', `Before dinner · ${fmtTime(dz - st.before * 60000)}`], ['after', `After dinner · ${fmtTime(dz + st.after * 60000)}`],
    ...(s.when === 'at' ? [['at', `A different time · ready by ${fmtDT(serveTarget(plan, k))}`]] : [])];
  return `<section class="card" aria-labelledby="svd-h"><h2 id="svd-h">When it's served</h2>
    <label class="field" for="serve-sel">Ready<select id="serve-sel">${opts.map(([v, l]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
    ${s.why ? `<p class="sub" style="margin:0">${esc(s.why)}</p>` : ''}
    <p class="sub" style="margin:0">Changing this moves the dish's steps so it's ready then.</p>
  </section>`;
}
document.addEventListener('change', e => {
  const el = e.target;
  if(el.id !== 'serve-sel' || !S.draft || !S.draft.recipeId || !S.draft.plan.recipes[S.draft.recipeId]) return;
  const [when, ahead] = el.value.split(':');
  setServe(S.draft.plan, S.draft.recipeId, ahead ? {when, ahead} : {when});
  render();
});

/* ============ EDITOR: kitchen ============ */
/* The Assistant reads every cook step and picks the ones that tie up each new pot, pan or tool. */
function equipPrompt(plan, items){
  const steps = plan.tasks.filter(t => t.who === 'mm' && !t.final).map(t => `- ${t.id} | ${recipeOf(plan, t.r).short} | ${t.title} | ${(t.steps || []).join(' ')}`).join('\n');
  return `You are helping plan a big home-cooked meal. The cook listed pots, pans and tools they could run short of. For each item, find the cook steps that tie it up.

ITEMS (id | name | how many the cook has):
${items.map(x => `- ${x.id} | ${str(x.name)} | ${x.count}`).join('\n')}

COOK STEPS (id | dish | title | instructions):
${steps || '(none yet)'}

RULES
- Only pick a step if it needs this exact item: the instructions name it or clearly mean it, or the job only works with it (boiling 5 lb of potatoes needs a big stock pot; melting a little butter doesn't).
- The cook has plenty of ordinary pots, pans, bowls and utensils, and only listed what they could run short of. Don't give an item to a step that an ordinary pot or pan would handle.
- "n" is how many of the item the step uses at the same time. It's usually 1.
- Use only the item ids and step ids above. Leave "steps" empty for an item no step needs.

Reply with only JSON in this shape: {"matches":[{"item":"item id","steps":[{"id":"step id","n":1}]}]}`;
}
function applyEquipMatches(plan, items, j){
  const ids = new Set(items.map(x => x.id)), byId = Object.fromEntries(plan.tasks.map(t => [t.id, t])), hit = new Set();
  for(const t of plan.tasks) if(t.uses) for(const k of ids) delete t.uses[k];
  for(const m of (j && Array.isArray(j.matches) ? j.matches : [])){
    const id = str(m && m.item); if(!ids.has(id)) continue;
    for(const x of (Array.isArray(m.steps) ? m.steps : [])){
      const t = byId[str(x && typeof x === 'object' ? x.id : x)]; if(!t || t.who !== 'mm' || t.final) continue;
      t.uses = t.uses || {}; t.uses[id] = clampInt(x && x.n, 1, 9, 1); hit.add(t.id);
    }
  }
  return hit.size;
}
const kitNeedsMatch = () => { const d = S.draft; return !!d && d.kind === 'kitchen' && !S.noAI && equipToMatch(d).length > 0; };
async function matchEquip(after){
  const d = S.draft; if(!d || d.kind !== 'kitchen' || d.matching) return;
  syncInputs();
  const items = equipToMatch(d).map(x => ({id:x.id, name:str(x.name), count:x.count})); if(!items.length) return;
  d.matchAfter = after || null;
  const sample = await getSample();
  if(!sample || !sample.json){ kitFinish(false); toast('Saved. The Assistant isn\'t available right now, so no steps were matched.'); return; }
  const run = d.matching = {ctl: new AbortController()}; d.matchErr = ''; render();
  try{
    const j = await sample.json(equipPrompt(d.plan, items), {signal: run.ctl.signal});
    if(d.matching !== run) return;
    const n = applyEquipMatches(d.plan, items, j);
    d.matched = d.matched || {}; for(const x of items) d.matched[x.id] = x.name;
    d.matchReview = {ids: items.map(x => x.id), n};
  }catch(e){ if(d.matching === run && !(e && e.code === 'cancelled')) d.matchErr = aiErrText(e); }
  finally{ if(d.matching === run){ d.matching = null; if(S.draft === d) render(); } }
}
// Save Kitchen setup after the match: with the steps the Assistant found (approve), or without them
function kitFinish(approve){
  const d = S.draft; if(!d || d.kind !== 'kitchen') return;
  const r = d.matchReview, after = d.matchAfter;
  if(d.matching){ const run = d.matching; d.matching = null; run.ctl.abort(); }
  if(!approve && r) for(const t of d.plan.tasks) if(t.uses) for(const id of r.ids) delete t.uses[id];
  d.matchReview = null; d.matchErr = ''; d.matchAfter = null;
  commitDraft();
  if(r) toast(approve ? (r.n ? 'Saved. Those steps now use your new equipment.' : 'Saved.') : 'Saved without the step updates.');
  if(after){ S.draft = null; afterLeave(after); return; }
  render();
}
/* Pots, pans and tools added in this draft that the Assistant hasn't matched to steps yet */
function equipToMatch(d){
  const bk = d.base.kitchen || {}, had = new Set([...(bk.pots || []), ...(bk.tools || [])].map(x => x.id)), m = d.matched || {};
  return [...(d.plan.kitchen.pots || []), ...(d.plan.kitchen.tools || [])].filter(x => str(x.name) && !had.has(x.id) && m[x.id] !== str(x.name));
}
function equipRows(kind, list, plan){
  const waiting = new Set(equipToMatch(S.draft).map(x => x.id));
  return list.map((x, i) => {
    const users = plan.tasks.filter(t => t.who === 'mm' && !t.final && (t.uses || {})[x.id] > 0), n = users.length;
    const note = waiting.has(x.id) ? `<p class="tr-note waiting">${S.noAI ? 'Set which steps use it in each recipe\'s step editor.' : 'New. Not matched to steps yet.'}</p>`
      : n ? `<div class="tr-steps"><span class="tr-lbl" id="tu-${esc(x.id)}">Used for</span><span class="tr-pills" role="list" aria-labelledby="tu-${esc(x.id)}">${users.map(t => `<span class="pill neutral" role="listitem">${esc(recipeOf(plan, t.r).short)}: ${esc(t.title)}</span>`).join('')}</span></div>` : '';
    return `<div class="toolrow">
      <label class="field tr-name">Name<input data-b="${kind}.${i}.name" value="${esc(x.name)}" placeholder="${kind === 'pot' ? 'e.g. Big stock pot' : 'e.g. Instant Pot'}"></label>
      <label class="field tr-count">How many<input type="number" min="1" max="20" data-b="${kind}.${i}.count" data-type="num" value="${x.count}"></label>
      <div class="sub tr-uses">${n} step${n === 1 ? ' uses' : 's use'} it</div>
      <button class="btn small ghost tr-del" data-act="delEquip" data-v="${kind}" data-i="${i}">Remove</button>
      ${note}
    </div>`;
  }).join('');
}
function renderKitchen(){
  const plan = S.draft.plan, k = plan.kitchen, pots = k.pots || [], tools = k.tools || [];
  const body = `<section class="card" aria-labelledby="kov-h"><h2 id="kov-h">Oven</h2><div class="fgrid">
      <label class="field">Spaces in the oven<input type="number" min="1" max="12" data-b="k.ovenSpots" data-type="num" value="${k.ovenSpots}"></label></div>
      <p class="sub" style="margin:0">How many dishes fit in at once. A sheet pan, casserole dish or pie each take one space.</p></section>
    <section class="card" aria-labelledby="kst-h"><h2 id="kst-h">Stovetop</h2><div class="fgrid">
      <label class="field">Burners<input type="number" min="0" max="12" data-b="k.burners" data-type="num" value="${k.burners}"></label></div>
      <p class="sub" style="margin:0">How many pots and pans you can have on the heat at once. Only count burners that are useful for cooking.</p></section>
    <section class="card" aria-labelledby="kpp-h"><div class="card-h"><h2 id="kpp-h">Pots and pans <span class="opt">Optional</span></h2><button class="btn small secondary k-add" data-act="addEquip" data-v="pot" aria-label="Add a pot or pan">${IC.plus2}Add</button></div>
      <p class="sub" style="margin:0">Only list the ones you could run short of, like your one big stock pot. Anything you leave off isn't tracked, so the plan assumes you have plenty.</p>
      ${pots.length ? `<div class="toolrows">${equipRows('pot', pots, plan)}</div>` : '<p class="empty">Nothing listed, so pots and pans won\'t limit the plan.</p>'}
    </section>
    <section class="card" aria-labelledby="ktl-h"><div class="card-h"><h2 id="ktl-h">Tools <span class="opt">Optional</span></h2><button class="btn small secondary k-add" data-act="addEquip" data-v="tool" aria-label="Add a tool">${IC.plus2}Add</button></div>
      <p class="sub" style="margin:0">Appliances and tools you only have one or two of, like an Instant Pot, air fryer or stand mixer.</p>
      ${tools.length ? `<div class="toolrows">${equipRows('tool', tools, plan)}</div>` : '<p class="empty">Nothing listed, so tools won\'t limit the plan.</p>'}
    </section>`;
  return editorPage('Kitchen setup', 'Your oven, stovetop and the equipment you could run short of. The plan checks every step against this.', body);
}

/* ============ EDITOR: dinner time ============ */
function renderDinner(){
  const d = S.draft;
  const body = `<section class="card" aria-labelledby="dn-h"><h2 id="dn-h">Dinner on the table</h2><div class="fgrid">
      ${S.eid ? `<label class="field wide">Event name<input type="text" id="dinner-name" data-dinner="1" maxlength="60" value="${esc(d.plan.name || (S.event && S.event.name) || '')}"></label>` : ''}
      <label class="field">Date<input type="date" id="dinner-date" data-dinner="1" value="${esc(d.plan.date || DEFAULT_DATE)}"></label>
      <label class="field">Time<input type="time" id="dinner-time" data-dinner="1" value="${esc(d.plan.dinner)}"></label>
      <label class="field check-field wide"><input type="checkbox" id="dinner-shift" data-dinner="1" ${d.shift!==false?'checked':''}> When the time changes, move dinner day's afternoon steps with it (recommended)</label>
    </div>
    <p class="sub" style="margin:0">A new date moves the whole plan: make-ahead prep the day before, cooking on the day. Morning steps stay put when only the time changes. Helper deadlines follow the steps they're for.</p></section>
    ${servingCard(d.plan)}
    ${rehearseCard()}`;
  return editorPage('Dinner time', 'Set when dinner hits the table, or rehearse the day at a pretend time.', body);
}
/* When dishes served before and after dinner are ready, and whether anyone helps cook */
function servingCard(plan){
  const st = serveTimes(plan), dz = dinnerAt(plan), help = plan.helpers !== false;
  return `<section class="card" aria-labelledby="sv-h"><h2 id="sv-h">Serving and helpers</h2>
    <p class="sub" style="margin:0">Dishes served before dinner (drinks, snacks) and after it (dessert) are ready at these times.</p>
    <div class="fgrid">
      <label class="field">Before dinner<span class="unit-in"><input type="number" id="dinner-before" data-dinner="1" min="0" max="240" step="5" value="${st.before}"><i>min</i></span><span class="sub" style="font-weight:400">Ready ${esc(fmtTime(dz - st.before * 60000))}</span></label>
      <label class="field">After dinner<span class="unit-in"><input type="number" id="dinner-after" data-dinner="1" min="0" max="300" step="5" value="${st.after}"><i>min</i></span><span class="sub" style="font-weight:400">Ready ${esc(fmtTime(dz + st.after * 60000))}</span></label>
    </div>
    <fieldset class="ne-help"><legend>Will anyone help you cook?</legend>
      <label class="check-field"><input type="radio" name="dinner-helpers" data-dinner="1" value="yes" ${help ? 'checked' : ''}> Yes, I'll have helpers</label>
      <label class="check-field"><input type="radio" name="dinner-helpers" data-dinner="1" value="no" ${help ? '' : 'checked'}> No, I'm cooking on my own</label>
    </fieldset>
    <p class="sub" style="margin:0">With no helpers, new dishes skip designating steps as host or helper.</p>
  </section>`;
}
/* Rehearse: a pretend clock on this device only. Progress you check off still saves for real. */
function pretendRange(){ const [y,m,d] = dayYMD(0), u = new Date(Date.UTC(y, m - 1, d + 1)); return [ymdStr(dayYMD(planDays()[0] - 1)) + 'T00:00', ymdStr([u.getUTCFullYear(), u.getUTCMonth() + 1, u.getUTCDate()]) + 'T00:00']; }
function rehearseCard(){
  const ms = S.pretend ? now() : at(0, '15:20'), p = zoneParts(ms), [lo, hi] = pretendRange();
  const val = `${ymdStr([p.y, p.mo, p.d])}T${hm(ms)}`;
  return `<section class="card" aria-labelledby="rh-h"><div class="card-h"><h2 id="rh-h">Rehearse</h2>${S.pretend ? '<span class="pill warn">On</span>' : ''}</div>
    <p class="sub" style="margin:0">Practice the day at a pretend time and see what every screen would show. The pretend clock keeps running, and only this device sees it. Anything you check off still counts for everyone.</p>
    <div class="fgrid"><label class="field">Pretend it's<input type="datetime-local" id="pretend-time" value="${val}" min="${lo}" max="${hi}"></label></div>
    <div class="btns">${S.pretend ? '<button class="btn" data-act="savePretend">Change pretend time</button><button class="btn ghost" data-act="realtime">Back to real time</button>' : '<button class="btn" data-act="savePretend">Start rehearsing</button>'}</div>
  </section>`;
}
function rehearseBar(){
  if(!S.pretend) return '';
  return `<div class="rh-bar" role="status"><span class="rh-ico" aria-hidden="true">${IC.replay}</span><span class="rh-txt"><b>Rehearsing</b> · pretend time <span class="rh-time">${esc(fmtDT(now()))}</span><span class="rh-note"> · only on this device</span></span><button class="rh-off" data-act="realtime">Turn off</button></div>`;
}
function applyDinner(){
  const d = S.draft, v = document.getElementById('dinner-time').value, shift = document.getElementById('dinner-shift').checked, dv = document.getElementById('dinner-date').value;
  if(!v) return;
  d.shift = shift;
  const plan = clone(d.base), delta = toMin(v) - toMin(d.base.dinner);
  const nameEl = document.getElementById('dinner-name'), name = nameEl ? nameEl.value.trim().slice(0, 60) : '';
  if(name && name !== (d.base.name || (S.event && S.event.name))) plan.name = name;
  plan.dinner = v;
  if(dv && dv !== (d.base.date || DEFAULT_DATE)) plan.date = dv; else if(d.base.date) plan.date = d.base.date;
  if(shift && delta) shiftAfternoon(plan.tasks, delta);
  // serving times: dishes served before or after dinner move with them
  const bf = document.getElementById('dinner-before'), af = document.getElementById('dinner-after');
  if(bf && af && bf.value !== '' && af.value !== ''){
    const st0 = serveTimes(d.base), nb = clampInt(bf.value, 0, 240, st0.before), na = clampInt(af.value, 0, 300, st0.after);
    if(nb !== st0.before || na !== st0.after){
      plan.serveTimes = {before: nb, after: na};
      for(const k of plan.recipeOrder){ const w = plan.recipes[k] && serveOf(plan, k).when; if(w === 'before') shiftDish(plan, k, (st0.before - nb) * 60000); else if(w === 'after') shiftDish(plan, k, (na - st0.after) * 60000); }
    }
  }
  const hy = document.querySelector('input[name="dinner-helpers"]:checked');
  if(hy && (hy.value !== 'no') !== (d.base.helpers !== false)){ if(hy.value === 'no') plan.helpers = false; else delete plan.helpers; }
  d.plan = plan;
}
/* Dinner moved by `delta` minutes: dinner day's afternoon steps (and helper windows) move with it; mornings stay */
function shiftAfternoon(tasks, delta){
  for(const t of tasks){
    if(dayNum(t.day) === 0 && toMin(t.t) >= 12*60) t.t = fromMin(toMin(t.t) + delta);
    if(t.who === 'h' && t.from && dayNum(t.from[0]) === 0 && toMin(t.from[1]) >= 12*60) t.from = [0, fromMin(toMin(t.from[1]) + delta)];
    if(t.due && dayNum(t.due[0]) === 0 && toMin(t.due[1]) >= 12*60) t.due = [0, fromMin(toMin(t.due[1]) + delta)];
  }
}

/* ============ LANE LAYOUT (estimates text height so nothing is cut off) ============ */
function estLines(text, widthPx, charPx){
  const cpl = Math.max(6, Math.floor((widthPx - 22) / charPx));
  let lines = 1, cur = 0;
  for(const w of String(text).split(/\s+/)){ const L = w.length; if(cur === 0) cur = L; else if(cur + 1 + L <= cpl) cur += 1 + L; else { lines++; cur = L; } while(cur > cpl){ lines++; cur -= cpl; } }
  return lines;
}
function layoutLane(items, laneW, ppm, heightFor, startM){
  // Columns come from real time overlap only; long text pushes later blocks in the same column down.
  const sorted = items.slice().sort((a,b) => a.s - b.s);
  const cols = [], colOf = {};
  for(const x of sorted){ const e = x.s + Math.max(x.d, 15); let c = cols.findIndex(end => end <= x.s); if(c < 0){ c = cols.length; cols.push(e); } else cols[c] = e; colOf[x.id] = c; }
  const n = Math.max(1, cols.length), colW = laneW / n - 4;
  const place = {}, bottoms = new Array(n).fill(-Infinity);
  let bottom = 0;
  for(const x of sorted){
    const c = colOf[x.id], h = Math.max(x.d * ppm, heightFor(x, colW));
    const y = Math.max((x.s - startM) * ppm, bottoms[c] + 6);
    bottoms[c] = y + h; bottom = Math.max(bottom, y + h);
    place[x.id] = {col:c, y, h};
  }
  return {place, n, bottom};
}

/* ============ EDITOR: schedule (drag and drop) ============ */
const PPM = 2; // pixels per minute
function laneOf(t){ return t.oven ? 'oven' : (Object.values(t.uses||{}).some(q=>q>0) ? 'tools' : 'hands'); }
function renderSchedule(){
  const plan = S.draft.plan;
  const days = planDays(plan), day = S.schedDay != null && days.includes(dayNum(S.schedDay)) ? dayNum(S.schedDay) : startDay(plan);
  S.schedDay = day;
  const tasks = plan.tasks.filter(t => t.who==='mm' && dayNum(t.day)===day && !t.final);
  const issues = planIssues(plan), bad = new Set(issues.flatMap(i => i.ids));
  let startM = 7*60, endM = day === 0 ? toMin(plan.dinner) + 60 : 22*60;
  for(const t of tasks){ const s = toMin(t.t); startM = Math.min(startM, Math.floor(s/60)*60); endM = Math.max(endM, Math.ceil((s+len(t))/60)*60); }
  const lanes = [['oven','Oven'],['tools','Stove & tools'],['hands','Hands-on']];
  const LANE_W = 235;
  const lay = {};
  for(const [k] of lanes){
    const items = tasks.filter(t => laneOf(t)===k).map(t => ({id:t.id, s:toMin(t.t), d:len(t), title:t.title}));
    const hf = (it, w) => 18 + 10 + 17 + estLines(it.title, w, 7.8) * 17 + 10;
    let L = layoutLane(items, LANE_W, PPM, hf, startM);
    const w = Math.max(LANE_W, L.n * 150);
    if(w !== LANE_W) L = layoutLane(items, w, PPM, hf, startM);
    L.w = w; lay[k] = L;
  }
  endM = Math.min(endM, 24*60);
  const H = Math.max((endM - startM) * PPM, ...Object.values(lay).map(l => l.bottom + 12));
  const lanesHtml = lanes.map(([k,label]) => {
    const items = tasks.filter(t => laneOf(t)===k);
    const L = lay[k], n = L.n;
    return `<div class="lane" data-lane="${k}"><div class="lane-h">${label}</div><div class="lane-body" style="height:${H}px">
      ${items.map(t => { const s = toMin(t.t), pl = L.place[t.id];
        return `<div class="blk${bad.has(t.id)?' bad':''}" data-id="${t.id}" style="top:${pl.y}px;min-height:${pl.h}px;left:calc(${pl.col*100/n}% + 2px);width:calc(${100/n}% - 4px);--h:${hueOf(plan,t.r)}">
          <button class="grip" data-grip="${t.id}" aria-label="Move ${esc(t.title)}. Use arrow keys to shift by 5 minutes.">• • •</button>
          <button class="blk-body" data-act="editTime" data-id="${t.id}"><span class="blk-time tnum">${fmtTime(at(day,t.t))}</span><span class="blk-t">${esc(t.title)}</span></button>
        </div>`; }).join('')}
    </div></div>`;
  }).join('');
  const hours = []; for(let m = startM; m <= endM; m += 60) hours.push(`<div class="hr" style="top:${(m-startM)*PPM}px"><span>${fmtTime(at(day, fromMin(m)))}</span></div>`);
  const body = `<section class="card">
    <div class="card-h"><h2>Timeline</h2><span class="sub">${DAY_LABEL[day]}</span></div>
    ${dayPick('schedDay', days, day)}
    <p class="sub" style="margin:0">Drag a step by its top strip to move it · tap it to set an exact time</p>
    <div class="timeline" style="height:${H+40}px;grid-template-columns:60px minmax(${lanes.reduce((a,[k])=>a+lay[k].w,0)+16}px,1fr)"><div class="hours">${hours.join('')}</div><div class="lanes" style="grid-template-columns:${lanes.map(([k])=>`minmax(${lay[k].w}px,${lay[k].w}fr)`).join(' ')}">${lanesHtml}</div></div>
    <p class="sub" style="margin:0">Helper jobs aren't on the timeline. Their deadlines follow the step they're for, listed under "Steps that moved".</p>
  </section>`;
  return editorPage('Schedule', 'Move your steps and watch conflicts and helper deadlines update.', body);
}

