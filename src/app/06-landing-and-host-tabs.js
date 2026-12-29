/* ============ LANDING ============ */
function renderLanding(){
  const plan = S.plan, saved = S.people[S.key] || {};
  const canHost = !S.eid || S.hostUser || !!S.demoHost;   // the portfolio demo lets anyone pick the host
  let role = S.landingRole || roleOf(S.me) || roleOf(saved) || null;
  if(role === 'host' && !canHost) role = null;
  const name = S.landingName ?? ((S.me && S.me.name) || saved.name || S.suggestedName || '');
  const myK = keyFor(name), picked = S.landingDishes || dishesOf(myK);
  const dishes = plan.recipeOrder.filter(k => plan.recipes[k]);
  const dishList = `<div class="dishpick" role="group" aria-label="Dishes you're making"><label class="dish add${S.landingNew?' on':''}"><input type="checkbox" name="newdish" ${S.landingNew?'checked':''}><span class="tile" aria-hidden="true">+</span><span><b>Add a new dish</b><span class="sub">You'll add the recipe next</span></span></label>${dishes.length ? `<p class="dishpick-h">Or select from existing dishes</p>` : ''}${dishes.map(k => { const o = ownerOf(k), taken = o && o !== myK;
      return `<label class="dish${picked.includes(k)?' on':''}${taken?' taken':''}"><input type="checkbox" name="dish" value="${k}" ${picked.includes(k)?'checked':''} ${taken?'disabled':''}><span class="tile" aria-hidden="true">${esc((plan.recipes[k].short||'?').slice(0,1).toUpperCase())}</span><span><b>${esc(plan.recipes[k].short)}</b>${taken ? `<span class="sub">${esc(personName(o))} is making this</span>` : ''}</span></label>`; }).join('')}</div>`;
  return `<div class="band"><span class="app-name">${esc((S.event && S.event.name) || 'Sous Crew')}</span><h1 class="band-t">Hello!</h1><span class="nowpill tnum">${I_CLOCK}<span class="nowtxt">${esc(nowText())}</span></span></div>
  <main class="sheet-main"><div class="land">
    <h2 id="land-h">Welcome</h2>
    <p class="sub" style="margin:0">Dinner is ${esc(DAY_LABEL[0])} at ${esc(fmtTime(dinnerAt(plan)))}. Tell us who you are to get started.</p>
    <form id="land-form" class="land-form" aria-labelledby="land-h">
      <label class="field" for="land-name">Your name<input id="land-name" type="text" maxlength="30" autocomplete="given-name" value="${esc(name)}" placeholder="First name"></label>
      <fieldset class="roles"><legend>How are you pitching in?</legend>
        ${canHost ? `<label class="role${role==='host'?' on':''}"><input type="radio" name="role" value="host" ${role==='host'?'checked':''}><b>I'm the host</b><span>Run the whole dinner: every dish, the oven and the schedule.</span></label>` : ''}
        <label class="role${role==='h'?' on':''}"><input type="radio" name="role" value="h" ${role==='h'?'checked':''}><b>I'm helping</b><span>Pick up prep jobs like chopping and setting up.</span></label>
        <label class="role${role==='owner'?' on':''}"><input type="radio" name="role" value="owner" ${role==='owner'?'checked':''}><b>I'm making a dish</b><span>Pick the dishes you own, or add one. You get a plan just for them.</span></label>
        ${role==='owner' ? dishList : ''}
      </fieldset>
      <div class="submit-row"><p class="formerr" id="land-err" role="alert"></p><button class="btn primary big" type="button" data-act="landContinue">Continue</button></div>
    </form>
  </div></main>`;
}

/* ============ MASTERMIND: DASHBOARD ============ */

/* ============ RECIPES ============
   One page, from the nav bar or the menu: the list of dishes (the host sees every dish and the kitchen jobs; someone
   making dishes sees only their own). Nothing opens by itself. Tapping a dish opens its read-only page (view 'recipe'):
   oven times, progress, its steps in the plan, ingredients and method, with a strip to hop between dishes. */
const recipeKeys = () => S.plan.recipeOrder.filter(k => S.plan.recipes[k] && (isHost() || myDishes().includes(k)));
const ingCount = r => (r.ingredients || []).reduce((a, g) => a + g.items.length, 0);
const kitchenTasks = plan => plan.tasks.filter(t => !plan.recipes[t.r]);
const tileOf = name => esc((name || '?').slice(0, 1).toUpperCase());
function renderRecipes(){
  const plan = S.plan, order = recipeKeys(), host = isHost(), waiting = !host ? mySubs() : [];
  const top = `${host ? reviewQueue() : ''}${waiting.length ? `<section class="card"><h2>Waiting for the host</h2>${waiting.map(([id,x]) => `<div class="sub">${esc(x.recipe.name)}: sent ${esc(fmtRel(x.at))}</div>`).join('')}</section>` : ''}`;
  const row = k => { const r = plan.recipes[k], n = plan.tasks.filter(t => t.r === k).length, by = host ? ownerOf(k) : null;
    return `<div class="ritem rrow"><button class="r-open" data-act="openRecipe" data-v="${k}"><span class="tile" aria-hidden="true">${tileOf(r.short || r.name)}</span><span class="r-t"><b>${esc(r.name)}</b><span class="sub">${by ? 'Made by ' + esc(personName(by)) + ' · ' : ''}${plural(n, 'plan step')} · ${plural(ingCount(r), 'ingredient')}</span></span></button>
      <div class="btns">${canEditRecipe(k) ? `<button class="btn small secondary" data-act="editRecipe" data-id="${k}">Edit</button>` : ''}${host ? `<button class="btn small ghost" data-act="askRemoveRecipe" data-id="${k}">Remove</button>` : ''}</div></div>`; };
  const kitchen = host ? (n => `<div class="ritem rrow"><button class="r-open" data-act="openRecipe" data-v="general"><span class="tile" aria-hidden="true">K</span><span class="r-t"><b>Kitchen jobs</b><span class="sub">${plural(n, 'step')} not tied to a recipe, like dishes</span></span></button><div class="btns"><button class="btn small secondary" data-act="editRecipe" data-id="general">Edit</button></div></div>`)(kitchenTasks(plan).length) : '';
  const empty = order.length ? '' : `<p class="empty">${host ? 'No dishes yet. Add one and the Assistant turns it into timed steps.' : waiting.length ? 'Your dishes show here once the host adds them to the plan.' : 'Add a dish you\'re making. Its recipe shows here once the host adds it to the plan.'}</p>`;
  return `<div class="wrap">${top}<section class="card" aria-labelledby="rl-h">
    <div class="card-h"><h1 id="rl-h" class="ed-h">${host ? 'Recipes' : 'Your recipes'}</h1>${order.length ? `<span class="sub">${dishCount(order.length)}</span>` : ''}</div>
    <div class="btns team-btns"><button class="btn small primary" data-act="go" data-v="addDish">${IC.plus2}Add a dish</button></div>
    ${empty}<div class="rlist">${order.map(row).join('')}${kitchen}</div>
  </section></div>`;
}
function renderRecipe(){
  const plan = S.plan, order = recipeKeys(), host = isHost();
  const cur = S.recipeTab === 'general' && host ? 'general' : order.includes(S.recipeTab) ? S.recipeTab : null;
  if(!cur) return renderRecipes();
  const isGen = cur === 'general';
  const strip = `<nav class="subtabs" aria-label="Recipes">${order.map(k => `<button class="subtab" data-act="recipeTab" data-v="${k}" ${k === cur ? 'aria-current="page"' : ''}><span class="tile" aria-hidden="true">${tileOf(plan.recipes[k].short)}</span><span class="lbl">${esc(plan.recipes[k].short)}</span></button>`).join('')}${host ? `<button class="subtab" data-act="recipeTab" data-v="general" ${isGen ? 'aria-current="page"' : ''}><span class="tile" aria-hidden="true">K</span><span class="lbl">Kitchen jobs</span></button>` : ''}</nav>`;
  const tasks = (isGen ? kitchenTasks(plan) : plan.tasks.filter(t => t.r === cur)).sort(byListTime(plan));
  const stepsCard = `<section class="card"><h2>In the plan</h2><div class="tasks">${tasks.length ? tasks.map(t => taskRow(t, {showRecipe: false, withDay: true})).join('') : `<p class="empty">No steps scheduled yet. Edit ${isGen ? 'the kitchen jobs' : 'the recipe'} to add some.</p>`}</div></section>`;
  const edit = canEditRecipe(cur) ? `<button class="btn small secondary" data-act="editRecipe" data-id="${cur}">${isGen ? 'Edit jobs' : 'Edit recipe'}</button>` : '';
  const head = `<div class="wrap" style="padding-bottom:0">${backRow('go', 'Back to Recipes', 'recipes')}</div>${strip}`;
  if(isGen) return `${head}<div class="wrap"><section class="card rhead"><div class="card-h"><h1>Kitchen jobs</h1>${edit}</div><div class="sub">Jobs that aren't tied to one recipe, like dishes and setting out serving bowls.</div></section>${stepsCard}</div>`;
  const r = plan.recipes[cur], p = progress(t => t.r === cur), ovenSteps = tasks.filter(t => t.oven);
  return `${head}<div class="wrap">
    <section class="card rhead">
      <div class="card-h"><h1>${esc(r.name)}</h1>${edit}</div>
      ${ownerOf(cur) ? `<div class="sub">Made by ${esc(personName(ownerOf(cur)))}</div>` : ''}
      ${ovenSteps.length ? `<div class="ovenfacts">${ovenSteps.map(t => `<div class="ovenfact"><b>${t.oven.temp}°F</b><span>${esc(rangeDur(t.oven.min, t.oven.max))} · ${esc(DAY_SHORT[t.day])} ${esc(fmtTime(sched(plan,t,true)))}</span><span class="sub">${esc(t.title)}</span></div>`).join('')}</div>` : ''}
      <div class="chips">${(r.meta||[]).map(m=>`<span class="pill neutral">${esc(m)}</span>`).join('')}</div>
      <div class="prog" aria-label="${esc(r.short)} progress"><i style="width:${p.pct}%"></i></div>
      <div class="sub">${p.nd} of ${p.n} steps done</div>
      ${r.notes && r.notes.length ? `<div class="note"><ul>${r.notes.map(n=>`<li>${esc(n)}</li>`).join('')}</ul></div>` : ''}
    </section>
    ${stepsCard}
    <div class="rgrid">
      <section class="card ing"><h2>Ingredients</h2>${(r.ingredients||[]).map(g=>`<div><h3>${esc(g.g)}</h3><ul>${g.items.map(i=>`<li>${esc(i)}</li>`).join('')}</ul></div>`).join('')}</section>
      <section class="card"><h2>Method</h2><ol class="steps">${(r.steps||[]).map(s=>`<li><b>${esc(s.h)}</b>${esc(s.x)}</li>`).join('')}</ol></section>
    </div>
  </div>`;
}

/* ============ MASTERMIND: HELPERS ============ */
/* Switch a step between host-only and helper job. Each direction remembers what it replaced, so switching back restores it. */
function makeHelperJob(p, t){
  if(!t || t.who === 'h' || t.final) return;
  if(t.wasHelper){
    const w = t.wasHelper, moved = w.at && (dayNum(w.at[0]) !== dayNum(t.day) || w.at[1] !== t.t);
    t.who = 'h'; delete t.oven; delete t.uses; delete t.for; delete t.due;
    if(moved){ const e = sched(p, t) + Math.max(5, t.dur||5) * 60000; t.from = [t.day, t.t]; t.due = [dayOf(e), hm(e)]; }
    else { if(w.from) t.from = w.from; else delete t.from; if(w.for) t.for = w.for; else if(w.due) t.due = w.due; else t.due = [t.day, t.t]; if(w.day != null && w.day !== ''){ t.day = w.day; t.t = w.t; } }
    delete t.wasHelper; return;
  }
  const s = sched(p, t), e = s + Math.max(5, len(t)) * 60000, due = [dayOf(e), hm(e)];
  t.wasCook = {day:t.day, t:t.t, dur:t.dur, uses:t.uses || {}, oven:t.oven || null, after:t.after || null, due};
  t.who = 'h'; t.dur = Math.max(5, len(t)); t.from = [t.day, t.t]; t.due = due; delete t.for; t.uses = {}; delete t.oven; delete t.after;
}
function makeHostTask(p, t){
  if(!t || t.who !== 'h') return;
  if(t.wasCook){
    const c = t.wasCook, moved = JSON.stringify(t.due || null) !== JSON.stringify(c.due);
    const d0 = dueOf(p, t) - (t.dur||5)*60000;
    t.who = 'mm'; t.uses = c.uses || {}; if(c.oven) t.oven = c.oven; if(c.dur != null && !moved) t.dur = c.dur;
    if(moved){ t.day = dayOf(d0); t.t = hm(d0); } else { t.day = c.day; t.t = c.t; if(c.after) t.after = c.after; }
    delete t.from; delete t.due; delete t.for; delete t.wasCook; return;
  }
  const d0 = dueOf(p, t) - (t.dur||5)*60000;
  t.wasHelper = {from:t.from||null, for:t.for||null, due:t.due||null, day:t.day, t:t.t}; t.who = 'mm'; t.day = dayOf(d0); t.t = hm(d0); t.wasHelper.at = [t.day, t.t];
}
function renderHelpersAdmin(){
  const plan = S.plan, nowMs = now();
  const hj = plan.tasks.filter(t => t.who === 'h');
  const people = Object.entries(S.people).filter(([k,p]) => roleOf(p) !== 'host' && k !== S.key);
  const chipR = t => `<span class="chip" style="--h:${hueOf(plan,t.r)}">${esc(recipeOf(plan,t.r).short)}</span>`;
  const dueTxt = t => { const d = dueOf(plan,t); return d < nowMs ? `<span class="latetxt">${dur(mins(nowMs - d))} past its deadline</span>` : 'by ' + esc(fmtDT(d)); };
  // What each person is doing right now: helper jobs they claimed, plus cook steps on their own dishes that are under way
  const activeOf = k => plan.tasks.filter(t => !isDone(t) && !t.final && (t.who === 'h' ? prog(t.id).assignee === k : (dishesOf(k).includes(t.r) && (started(t) || inOven(t)))));
  const doneOf = k => plan.tasks.filter(t => isDone(t) && !t.final && (prog(t.id).doneBy === k || (t.who === 'h' && prog(t.id).assignee === k))).length;
  const roster = people.map(([k,p]) => ({k, p, act: activeOf(k), done: doneOf(k)}))
    .sort((a,b) => (b.act.length > 0) - (a.act.length > 0) || (a.p.joinedAt||0) - (b.p.joinedAt||0));
  const mine = activeOf(S.key).filter(t => t.who === 'h');
  const open = hj.filter(t => !isDone(t) && !prog(t.id).assignee).sort((a,b) => listTime(plan,a) - listTime(plan,b) || dueOf(plan,a) - dueOf(plan,b));
  const finished = hj.filter(isDone).sort((a,b) => (prog(b.id).doneAt||0) - (prog(a.id).doneAt||0));
  const working = roster.filter(x => x.act.length).length;
  const jobLi = t => `<li class="pj${dueOf(plan,t) < nowMs ? ' late' : ''}"><div class="pj-main"><b>${esc(t.title)}</b><div class="pj-meta">${chipR(t)}${t.who === 'h' ? dueTxt(t) + (prog(t.id).claimedAt ? ' · claimed ' + esc(fmtTime(prog(t.id).claimedAt)) : '') : inOven(t) ? 'In the oven' : 'Started ' + esc(fmtTime(prog(t.id).startedAt))}</div></div>${t.who === 'h' ? `<button class="btn small ghost" data-act="release" data-id="${t.id}">Unassign</button>` : ''}</li>`;
  const card = x => {
    const owns = dishesOf(x.k).filter(r => plan.recipes[r]).map(r => esc(plan.recipes[r].short));
    const role = owns.length ? 'Owns ' + owns.join(', ') : 'Helper';
    return `<article class="pcard${x.act.length ? ' busy' : ''}">
      <div class="pc-h"><div class="avatar" style="background:${colorFor(x.k)}" aria-hidden="true">${esc((x.p.name||'?').slice(0,1).toUpperCase())}</div>
        <div class="pc-name"><b>${esc(x.p.name || 'Someone')}</b><div class="sub">${role}${x.p.joinedAt ? ' · joined ' + esc(fmtDT(x.p.joinedAt)) : ''}</div></div>
        <div class="pc-done"><b class="tnum">${x.done}</b><span>done</span></div></div>
      ${x.act.length ? `<p class="pc-l">Working on</p><ul class="pjobs">${x.act.map(jobLi).join('')}</ul>` : '<p class="pc-idle">Not on anything right now</p>'}
      ${(() => { const asked = plan.tasks.filter(t => t.who === 'h' && (offerOf(t) || {}).to === x.k); return asked.length ? `<p class="pc-l">Asked, waiting for an answer</p><ul class="pjobs">${asked.map(t => `<li class="pj"><div class="pj-main"><b>${esc(t.title)}</b><div class="pj-meta">${chipR(t)}due ${esc(fmtDT(dueOf(plan,t)))}</div></div><button class="btn small ghost" data-act="cancelOffer" data-id="${t.id}">Cancel</button></li>`).join('')}</ul>` : ''; })()}
      <div class="btns"><button class="btn small secondary" data-act="askPerson" data-v="${esc(x.k)}">Ask ${esc(x.p.name || 'them')} to do a job</button></div>
    </article>`;
  };
  const team = `<section class="card" aria-labelledby="team-h"><div class="card-h"><h2 id="team-h">Who's helping</h2><span class="sub">${people.length} joined${people.length ? ' · ' + working + ' working' : ''}</span></div>
    <div class="btns team-btns"><button class="btn small primary" data-act="newJob">${IC.plus2}New helper job</button>${S.eid && S.hostUser ? `<button class="btn small" data-act="openInvite">${IC.people}Invite people</button>` : ''}</div>
    ${people.length ? `<div class="pgrid">${roster.map(card).join('')}</div>` : '<p class="empty">Nobody has joined yet. Share your invite link: people open it, enter their name and pick their dishes or "I\'m helping."</p>'}
    ${mine.length ? `<p class="pc-l" style="margin-top:6px">You're doing</p><ul class="pjobs">${mine.map(jobLi).join('').replace(/>Unassign</g, '>Give it back<')}</ul>` : ''}
  </section>`;
  const openCard = `<section class="card" aria-labelledby="open-h"><div class="card-h"><h2 id="open-h">Open helper jobs</h2><span class="sub">${open.length ? open.length + ' nobody has claimed' : 'All claimed'}</span></div>
    <p class="sub" style="margin:0">Anything you'd rather do yourself can come off the helper list. It goes to you, or to the dish's owner if it has one.</p>
    <div class="tasks">${open.length ? open.map(t => {
      const o = S.expanded.has(t.id);
      return `<div class="task nocheck"><div class="tmain">
        <div class="trow"><div class="tmeta">${chipR(t)}<span class="chip">about ${t.dur} min</span></div>${moreMenu([offerOf(t) ? ['ghost', 'cancelOffer', 'Cancel request', IC.x] : ['ghost', 'ask', 'Ask someone', IC.ask], ['ghost', 'toMM', 'Make host-only task', IC.user], ['ghost', 'taskTime', 'Change time', IC.clock], ['ghost', 'editTask', 'Edit job', IC.edit]], t.id)}</div>
        <div class="ttitle">${esc(t.title)}</div>
        ${startBadge(plan, t)}
        ${neededBy(dueOf(plan,t), false)}
        ${o ? detail(t, viLink(t.id, o)) : viLink(t.id, o)}
        ${offerOf(t) ? claimBar(t, prog(t.id), false) : ''}
        <div class="btns"><button class="btn small" data-act="claim" data-id="${t.id}">I'm doing this</button></div>
      </div></div>`;
    }).join('') : `<p class="empty">${plan.tasks.some(t => t.who === 'h') ? 'Every helper job has someone on it.' : 'No helper jobs yet. When you add a dish, the Assistant suggests prep jobs for helpers. You can also make one with New helper job.'}</p>`}</div>
  </section>`;
  const doneCard = finished.length ? `<section class="card"><details class="fin"><summary><h2>Finished jobs</h2><span class="sub">${finished.length} of ${hj.length}</span></summary>
    <ul class="pjobs">${finished.map(t => { const by = prog(t.id).doneBy || prog(t.id).assignee; return `<li class="pj done"><div class="pj-main"><b>${esc(t.title)}</b><div class="pj-meta">${chipR(t)}${by ? (by === S.key ? 'You' : esc(personName(by))) : ''}${prog(t.id).doneAt ? ' · ' + esc(fmtTime(prog(t.id).doneAt)) : ''}</div></div></li>`; }).join('')}</ul></details></section>` : '';
  const converted = plan.tasks.filter(t => t.who === 'mm' && t.wasHelper);
  const conv = converted.length ? `<section class="card"><h2>Moved off the helper list</h2><p class="sub" style="margin:0">Former helper jobs that are now host-only.</p>
    <div class="tasks">${converted.map(t => `<div class="task nocheck"><div class="tmain"><div class="tmeta"><span class="time">${fmtDT(sched(plan,t))}</span>${chipR(t)}</div><div class="ttitle">${esc(t.title)}</div><div class="btns"><button class="btn small" data-act="toHelper" data-id="${t.id}">Make helper job</button></div></div></div>`).join('')}</div></section>` : '';
  return `<div class="wrap split"><div class="col">${team}${openCard}</div><aside class="rail">${doneCard}${conv}</aside></div>`;
}

