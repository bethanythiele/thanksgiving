/* ============ ADD A DISH (step 1) ============ */
let sampleFn;
async function getSample(){
  if(sampleFn !== undefined) return sampleFn;
  const C = window.claude;
  if(!C || typeof C.use !== 'function'){ return gemini ? geminiSample() : null; }
  try{ sampleFn = await C.use('sample'); }catch(e){ sampleFn = null; }
  return sampleFn;
}
function renderAddDish(){
  if(S.noAI) return renderImportDish();
  const A = S.add || (S.add = {mode: gemini ? 'link' : 'text', text:'', url:'', files:[], own: !isHost(), busy:false, status:'', error:''});
  const photo = A.mode === 'photo', link = A.mode === 'link', canLink = !!gemini, canLib = !!(S.eid && S.hostUser && isGoogle());
  if(A.mode === 'library' && canLib) loadLibrary();
  return `<div class="wrap">${backLink('addDish')}<section class="card add-card">
    <div class="card-h pg-h"><div class="pg-t"><h1 class="ed-h">Add a dish</h1><span class="pill neutral">Step 1 of 2</span></div></div>
    <p class="sub" style="margin:0">${canLink ? 'Paste a link to the recipe, paste the recipe itself, or add a photo of it.' : 'Paste a recipe or add a photo of it.'} The planner reads it, writes the steps and fits it into the cooking schedule. You'll review everything before it's saved.</p>
    <div class="seg" role="group" aria-label="How to add it">${canLib ? `<button data-act="addMode" data-v="library" aria-pressed="${A.mode === 'library'}">Your dishes</button>` : ''}${canLink ? `<button data-act="addMode" data-v="link" aria-pressed="${link}">Link</button>` : ''}<button data-act="addMode" data-v="text" aria-pressed="${A.mode === 'text'}">Paste text</button><button data-act="addMode" data-v="photo" aria-pressed="${photo}">Photo</button><button data-act="addMode" data-v="claude" aria-pressed="${A.mode === 'claude'}">Claude</button></div>
    ${A.mode === 'library' && canLib ? libraryHtml() : A.mode === 'claude' ? claudeSteps(A) : photo ? `<label class="field" for="add-files">Recipe photos or screenshots (up to 4)<input id="add-files" type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple></label>
      ${A.files.length ? `<p class="sub" style="margin:0">${A.files.length} photo${A.files.length>1?'s':''} ready: ${A.files.map(f=>esc(f.name)).join(', ')}</p>` : ''}`
      : link ? `<label class="field" for="add-url">Recipe link<input id="add-url" type="url" inputmode="url" placeholder="https://…" value="${esc(A.url||'')}"></label>
        <p class="sub" style="margin:0">Works with most public recipe pages. If a site blocks it, copy the recipe text into Paste text, or use a screenshot.</p>`
      : `<label class="field" for="add-text">Recipe text<textarea id="add-text" rows="12" placeholder="Paste the title, ingredients and instructions">${esc(A.text)}</textarea></label>`}
    ${isHost() || A.mode === 'library' ? '' : `<label class="check-field"><input type="checkbox" id="add-own" ${A.own?'checked':''}> I'm making this dish</label>`}
    ${A.mode === 'library' && canLib ? '' : `<div class="actionbar">
    ${A.error ? `<p class="formerr" role="alert">${esc(A.error)}</p>` : ''}
    ${A.busy ? `<div class="thinking" role="status"><span class="spinner" aria-hidden="true"></span><span>${esc(A.status || 'Reading the recipe…')}</span></div>` : ''}
    <div class="btns">${A.busy ? `<button class="btn" data-act="stopRead">Stop</button>` : (A.mode === 'claude' ? `<button class="btn primary" data-act="importDish">Add Claude's answer to the plan</button>` : `<button class="btn primary" data-act="readRecipe">Analyze with the Assistant and add to the plan</button>`)}<button class="btn ghost" data-act="manualRecipe" ${A.busy?'disabled':''}>Manually add to the plan</button></div>
    </div>`}
  </section></div>`;
}
function importPrompt(){
  return recipePrompt('', true).replace('in the attached photo(s)', 'I give you (pasted text, a photo, or a link you can open)').replace(/\n*$/, '') +
    `\n\nWhen you reply, give only the JSON so I can paste it into my planner. Here is the recipe:\n`;
}
function claudeSteps(A){
  return `<p class="sub" style="margin:0">Needs a Claude account (free works). Claude writes the steps and fits the dish into the cooking schedule.</p>
    <ol class="steps import-steps">
      <li><b>Copy the planner prompt</b><div class="btns"><button class="btn primary small" data-act="copyPrompt">Copy prompt</button><button class="btn link" data-act="showPrompt">${A.showPrompt ? 'Hide it' : 'Show it instead'}</button></div>
        ${A.showPrompt ? `<label class="field" for="prompt-box">Select all and copy<textarea id="prompt-box" rows="6" readonly>${esc(importPrompt())}</textarea></label>` : ''}</li>
      <li><b>Paste it into Claude, then add your recipe</b><span>Paste the recipe text, attach a photo, or paste a link to the recipe page.</span></li>
      <li><b>Paste Claude's answer here</b>
        <label class="field" for="import-code">Claude's answer<textarea id="import-code" rows="8" placeholder='Starts with {"name": …'>${esc(A.code||'')}</textarea></label></li>
    </ol>`;
}
function renderImportDish(){
  const A = S.add || (S.add = {code:'', own: !isHost(), error:'', showPrompt:false});
  return `<div class="wrap">${backLink('addDish')}<section class="card add-card">
    <div class="card-h pg-h"><div class="pg-t"><h1 class="ed-h">Add a dish</h1><span class="pill neutral">Step 1 of 2</span></div></div>
    ${claudeSteps(A)}
    ${isHost() ? '' : `<label class="check-field"><input type="checkbox" id="add-own" ${A.own?'checked':''}> I'm making this dish</label>`}
    <div class="actionbar">
    ${A.error ? `<p class="formerr" role="alert">${esc(A.error)}</p>` : ''}
    <div class="btns"><button class="btn primary" data-act="importDish">Add Claude's answer to the plan</button><button class="btn ghost" data-act="manualRecipe">Manually add to the plan</button></div>
    </div>
  </section></div>`;
}
function importDish(){
  const A = S.add; A.error = '';
  const el = document.getElementById('import-code'); A.code = el ? el.value : A.code;
  const own = document.getElementById('add-own'); if(own) A.own = own.checked;
  const t = String(A.code||''), a = t.indexOf('{'), b = t.lastIndexOf('}');
  let j = null; try{ j = JSON.parse(t.slice(a, b + 1)); }catch(e){}
  if(!j || typeof j !== 'object'){ A.error = 'That doesn\'t look like Claude\'s planner answer. Copy its whole reply, starting with {"name".'; render(); return; }
  if(j.error){ A.error = 'Claude said: ' + j.error; render(); return; }
  const d = draftFromAI(j);
  S.draft = {kind:'recipe', mode:'new', plan:d.plan, base:clone(S.plan), recipeId:d.recipeId, own: isHost() ? false : A.own, ownerKey: isHost() ? null : (A.own ? S.key : null)};
  S.add = null; S.openTask = null; S.view = 'editRecipe'; render(); window.scrollTo(0,0);
}

/* How the Assistant reads days (see dayNum) */
function daysForAI(){ return `Days are numbers counted from dinner day: 0 is dinner day (${DAY_LABEL[0]}), -1 is the day before (${DAY_NAME[-1]}), -2 is two days before (${DAY_NAME[-2]}), and so on back to -${MAX_PREP_DAYS}.`; }
function scheduleSummary(plan, skipRecipe){
  return plan.tasks.filter(t => t.who==='mm' && !t.final && t.r !== skipRecipe).sort((a,b)=>sched(plan,a)-sched(plan,b)).map(t => {
    const s = sched(plan,t), e = endOf(plan,t), u = Object.entries(t.uses||{}).filter(([,q])=>q>0).map(([k,q])=>k+(q>1?'×'+q:'')).join(',');
    return `- day ${dayNum(t.day)} ${hm(s)}-${hm(e)}${t.oven ? ` OVEN ${t.oven.temp}F ${t.oven.slots||1} oven space(s)` : ''}${u ? ' uses '+u : ''} | ${recipeOf(plan,t.r).short}: ${t.title}`;
  }).join('\n');
}
const STEP_RULE = `Every step must stand on its own, for someone who never opens the recipe. Name each ingredient it uses with its amount (write "1 can (15 oz) tomato sauce, ⅓ cup maple syrup, …", never "the sauce ingredients" or "the spice mix"), plus the heat or oven temperature, the pot, pan or tool, how long, and how to tell it's done. If a helper prepped something earlier, still name it with its amount. Keep the recipe's exact quantities. Short, imperative lines someone can follow at the counter.`;
function kitchenSummary(plan){
  const k = plan.kitchen, list = a => (a || []).map(x => `${x.id}: ${x.name}, ${x.count}`).join('; ');
  return `Oven: ${k.ovenSpots} spaces (a sheet pan, casserole dish or pie each take one), one temperature at a time.
Stove: ${k.burners} burners. A stovetop step puts {"burner": how many burners} in "uses".
Pots and pans the cook could run short of (id: name, count): ${list(k.pots) || 'none listed, so pots and pans are not tracked'}.
Tools (id: name, count): ${list(k.tools) || 'none listed'}.
Only put a pot, pan or tool in "uses" when the step needs that exact item. The cook has plenty of anything not listed.`;
}
function recipePrompt(text, hasImages){
  const plan = S.plan;
  return `You are planning a big home-cooked meal for a group. Read the recipe ${hasImages ? 'in the attached photo(s)' : 'below'} and turn it into structured data plus a cooking schedule that fits around the existing plan.

DINNER: ${DAY_LABEL[0]} at ${plan.dinner} (24h). ${daysForAI()}
KITCHEN: ${kitchenSummary(plan)}
EXISTING COOK STEPS (day start-end, oven, tools | dish: step):
${scheduleSummary(plan) || '(none yet)'}

RULES
- Split the recipe into cook steps (who "mm") for the host and helper jobs (who "h") that anyone helping can pick up. Helper jobs: washing, peeling, chopping, grating, zesting, measuring, salting or seasoning something as the recipe says before it's cooked, mixing a dressing, marinade, rub or spice mix, putting something in the fridge to chill or marinate, lining pans, setting out ingredients, washing up. The host keeps anything on the stove or in the oven, anything that needs judgment (tasting and adjusting, telling when it's done), and carving.
- "serve" says when the dish should be ready:
  "hot": eaten hot or fresh at dinner (roasts, mashed potatoes, gravy, rolls warm from the oven, anything fried).
  "ahead": just as good made earlier and served cold, at room temperature or reheated (pies, cranberry sauce, salads that keep, dips). Also give "ahead": "hours" (a couple of hours before), "morning" (that morning), "day" (the day before) or "days2" (2 days before): the earliest it can be made without losing quality.
  "before": drinks, snacks and starters for when people arrive.
  "after": desserts that must be served fresh or warm after dinner (a warm cobbler, a soufflé). A dessert that keeps, like a pie, is "ahead".
  "why" is one short line the host will read, like "Best hot from the oven" or "Sets better made the day before".
- Make ahead the parts the recipe allows (doughs, fillings, sauces, braises), usually on day -1, even for a dish served hot. Use earlier days only when the recipe needs the time, like a 2-day brine.
- For each cook step, "after" lists the exact titles of this dish's cook steps that must be finished before it can start (you can't sear what isn't brined yet). Leave it empty when nothing has to finish first. Steps that can happen at the same time, like rice cooking while a broth simmers, don't wait for each other.
- "rest" is how many minutes a cook step's result must sit before the next step can start: chilling, rising, resting, marinating, brining or cooling. 0 when the next step can follow right away. Don't make steps that are only waiting; put the wait in "rest" on the step before it, and set "wait": true on that step. For a helper job whose result must sit (salted fish chilling, meat marinating), "before" includes that time.
- "active" is true when the cook has to stay with the step the whole time (frying, stirring, mashing, carving, assembling), false when it mostly cooks on its own (in the oven, simmering, boiling).
- The app works out the exact times so the dishes don't clash. Still give each step your best day and time, starting after the steps it waits for have finished and rested.
- Every oven step needs temp (F), min and max minutes, oven spaces (a sheet pan, casserole dish or pie each take one) and how to tell it's done. Do not overlap existing oven steps that use a different temperature, and never need more than ${plan.kitchen.ovenSpots} spaces at once.
- Do not book burners, pots, pans or tools beyond their count at the same time as existing steps. Use only the ids given.
- Helper jobs: "for" is the exact title of the cook step they prepare for, "before" is how many minutes before that step it must be done, "from" is the earliest day and time they can start.
- ${STEP_RULE}
- Times are 24h "HH:MM" in multiples of 5. Minutes are whole numbers.

Reply with only JSON in this shape:
{"name":"Full dish name","short":"1-2 word name","serve":{"when":"hot","ahead":null,"why":"one short line"},"meta":["yield","oven temp and time","make-ahead note"],"notes":["anything the cook must not miss"],"ingredients":[{"g":"group name","items":["1 cup flour"]}],"steps":[{"h":"short title","x":"instructions"}],"tasks":[{"title":"","who":"mm","day":0,"t":"14:00","dur":20,"after":["title of a cook step it waits for"],"rest":0,"wait":false,"active":true,"steps":["line"],"uses":{"burner":1},"oven":{"temp":350,"min":40,"max":45,"slots":1,"check":"golden and set"},"for":null,"before":0,"from":[0,"08:00"]}]}
Use "oven": null for steps that don't use the oven. If this isn't a recipe, reply {"error":"what's wrong, in one short sentence"}.
${hasImages ? '' : `\nRECIPE:\n"""\n${text.slice(0, 60000)}\n"""`}`;
}
const str = v => (v == null ? '' : String(v)).trim();
const arr = v => Array.isArray(v) ? v.map(str).filter(Boolean) : [];
const clampInt = (v, lo, hi, d) => { const n = Math.round(Number(v)); return isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
const validHM = v => { const m = /^(\d{1,2}):(\d{2})$/.exec(str(v)); if(!m) return null; const h = +m[1], mi = +m[2]; return h < 24 && mi < 60 ? fromMin(h*60 + Math.round(mi/5)*5) : null; };
function aiTasks(list, k, plan){
  const byTitle = {};
  const items = (Array.isArray(list) ? list : []).slice(0, 40).map((x, i) => { const id = 'x-' + k.slice(2) + '-' + i + Math.random().toString(36).slice(2,5); byTitle[str(x.title).toLowerCase()] = id; return {x, id}; });
  const out = items.map(({x, id}) => {
    const day = dayNum(x.day), t = validHM(x.t) || '12:00';
    const base = {id, r:k, day, t, title: str(x.title) || 'Step', steps: arr(x.steps)};
    if(x.who === 'h'){
      const d = clampInt(x.dur, 1, 240, 10), f = x.for && byTitle[str(x.for).toLowerCase()];
      const from = Array.isArray(x.from) && validHM(x.from[1]) ? [dayNum(x.from[0]), validHM(x.from[1])] : [day, '08:00'];
      return Object.assign(base, {who:'h', dur:d, from}, f ? {for:{id:f, before: clampInt(x.before, -60, 600, 0)}} : {due:[day, fromMin(toMin(t) + d)]});
    }
    const uses = normUses(plan, x.uses);
    let oven = null;
    if(x.oven && Number(x.oven.temp)){ oven = {temp: clampInt(x.oven.temp, 150, 550, 350), slots: clampInt(x.oven.slots, 1, 8, 1), min: clampInt(x.oven.min, 1, 720, 30), check: str(x.oven.check)}; oven.max = Math.max(oven.min, clampInt(x.oven.max, 1, 720, oven.min)); }
    const extra = {};
    if(x.rest != null && isFinite(Number(x.rest))) extra.rest = clampInt(x.rest, 0, 4320, 0);
    if(x.wait === true) extra.wait = true;
    if(typeof x.active === 'boolean' && !oven) extra.active = x.active;
    return Object.assign(base, {who:'mm', dur: oven ? oven.min : clampInt(x.dur, 0, 600, 15), uses, needs: []}, oven ? {oven} : {}, extra);
  });
  // The Assistant says what each step waits for. Older answers (or a pasted Claude answer) may not; then read it from the times.
  const cookItems = items.filter(({x}) => x.who !== 'h');
  if(cookItems.some(({x}) => Array.isArray(x.after))){
    const cookIds = new Set(out.filter(t => t.who === 'mm').map(t => t.id));
    for(const {x, id} of cookItems){
      const t = out.find(o => o.id === id);
      t.needs = [...new Set((Array.isArray(x.after) ? x.after : []).map(a => byTitle[str(a).toLowerCase()]).filter(n => n && n !== id && cookIds.has(n)))];
    }
    breakCycles(out.filter(t => t.who === 'mm'));
  } else linkCookSteps(out);
  return out;
}
/* "Waits for" links that loop back on themselves can't all be true: drop the link that closes each loop */
function breakCycles(tasks){
  const by = Object.fromEntries(tasks.map(t => [t.id, t])), state = {};
  const visit = t => {
    state[t.id] = 1;
    t.needs = t.needs.filter(n => { if(!by[n]) return false; if(state[n] === 1) return false; if(!state[n]) visit(by[n]); return true; });
    state[t.id] = 2;
  };
  for(const t of tasks) if(!state[t.id]) visit(t);
}
/* Which cook steps wait for which, read from the Assistant's own times: a step waits for an earlier step only if
   that step is finished by the time it starts. Steps the Assistant timed to overlap run side by side (rice cooking
   while the broth simmers), so they're never linked, and no link is made that its own schedule breaks.
   Links already implied through another step are left out. */
function linkCookSteps(tasks){
  const cook = tasks.filter(t => t.who === 'mm'), at = t => dayNum(t.day) * 1440 + toMin(t.t), end = t => at(t) + (t.dur || 0);
  const before = new Map();   // step id -> every step it waits for, directly or through another
  for(const t of cook){
    const done = cook.filter(p => p !== t && cook.indexOf(p) < cook.indexOf(t) && end(p) <= at(t));
    const implied = new Set(done.flatMap(p => [...(before.get(p.id) || [])]));
    t.needs = done.filter(p => !implied.has(p.id)).map(p => p.id);
    before.set(t.id, new Set([...done.map(p => p.id), ...implied]));
  }
}
function draftFromAI(j){
  const p = clone(S.plan), k = addDishFromAI(p, j);
  fitDish(p, k);
  return {plan: p, recipeId: k};
}
/* One dish the Assistant read, added to plan p as it came back (not yet fitted around the rest). Returns its key. */
function addDishFromAI(p, j){
  const k = rid('r-'), name = str(j.name) || 'New dish';
  p.recipes[k] = {name, short: str(j.short).slice(0, 20) || name.split(/\s+/).slice(-1)[0], meta: arr(j.meta), notes: arr(j.notes),
    ingredients: (Array.isArray(j.ingredients) ? j.ingredients : []).map(g => ({g: str(g && g.g) || 'Ingredients', items: arr(g && g.items)})),
    steps: (Array.isArray(j.steps) ? j.steps : []).map(s => ({h: str(s && s.h), x: str(s && s.x)}))};
  const sv = j.serve && typeof j.serve === 'object' ? j.serve : {};
  if(SERVE_WHEN.includes(sv.when)){
    const s = Object.assign({when: sv.when}, sv.when === 'ahead' && SERVE_AHEAD[sv.ahead] ? {ahead: sv.ahead} : {}, str(sv.why) ? {why: str(sv.why).slice(0, 120)} : {});
    p.recipes[k].serve = Object.assign({}, s, {ai: clone(s)});   // the Assistant's pick, kept so it can be offered again
  }
  p.recipeOrder.push(k);
  p.tasks.push(...aiTasks(j.tasks, k, p));
  return k;
}
async function readRecipe(){
  const A = S.add; A.error = '';
  const ta = document.getElementById('add-text'); if(ta) A.text = ta.value;
  const ui = document.getElementById('add-url'); if(ui) A.url = ui.value.trim();
  const own = document.getElementById('add-own'); if(own) A.own = own.checked;
  const photo = A.mode === 'photo';
  let link = A.mode === 'link' ? A.url : null;
  if(!photo && !link){ const m = /^\s*(https?:\/\/\S+)\s*$/i.exec(A.text || ''); if(m && gemini) link = m[1]; }
  if(A.mode === 'link' && !/^https?:\/\/\S+\.\S+/i.test(link || '')){ A.error = 'Paste the full link, starting with https://'; render(); return; }
  if(!link && (photo ? !A.files.length : A.text.trim().length < 40)){ A.error = photo ? 'Add a photo of the recipe first.' : 'Paste the recipe, including its ingredients and instructions.'; render(); return; }
  const sample = await getSample();
  if(!sample){ A.error = 'Automatic reading isn\'t available right now. Use the Claude copy-and-paste option, or enter the dish by hand.'; render(); return; }
  A.busy = true; A.status = 'Reading the recipe and fitting it into the day. This can take a minute.'; A.ctl = new AbortController(); render();
  try{
    const input = link ? `Open this web page and read the recipe on it: ${link}\nUse only what the page says; if you can't open it or it has no recipe, reply with the error JSON.` : A.text;
    const j = await sample.json(recipePrompt(input, photo), Object.assign({signal: A.ctl.signal, modelTier:'default'}, photo ? {images: A.files.slice(0,4)} : {}, link ? {urlContext: true} : {}));
    if(!j || typeof j !== 'object' || j.error){ A.error = (j && j.error) ? `That didn't work: ${j.error}` + (link ? ' Try copying the recipe text into Paste text instead.' : '') : 'No recipe was found there. Try pasting the text.'; return; }
    const d = draftFromAI(j);
    S.draft = {kind:'recipe', mode:'new', plan:d.plan, base:clone(S.plan), recipeId:d.recipeId, own: isHost() ? false : A.own, ownerKey: isHost() ? null : (A.own ? S.key : null)};
    S.add = null; S.openTask = null; S.view = 'editRecipe'; window.scrollTo(0,0);
  }catch(e){
    const c = e && e.code;
    A.error = c === 'cancelled' ? '' : c === 'not_granted' || c === 'sampling_disabled' ? 'Automatic reading isn\'t allowed here. Use the Claude copy-and-paste option or enter it by hand.'
      : c === 'ai_off' ? 'The Assistant isn\'t switched on in Firebase yet, or Google is still turning it on. Try again in a few minutes, or use the Claude copy-and-paste option.'
      : c === 'appcheck' ? 'Firebase App Check rejected the Assistant\'s request.'
      : c === 'paused' ? 'The Assistant is paused because its budget is used up. You can still add the dish by hand.'
      : c === 'daily_limit' ? dailyLimitText()
      : c === 'rate_limited' ? 'The Assistant is busy right now. Try again in a minute.'
      : c === 'image_rejected' ? 'That photo couldn\'t be used. Try a clearer JPEG or PNG.'
      : c === 'invalid_json' ? 'The answer came back incomplete. Try again, or paste less text.'
      : c === 'prompt_too_large' ? 'That recipe is too long. Paste just the ingredients and instructions.'
      : 'Something went wrong reading the recipe. Try again.';
    if(c && c !== 'cancelled' && S.aiErr) A.error += ' Details: ' + S.aiErr;
  }finally{ A.busy = false; render(); }
}
function manualRecipe(){
  const k = rid('r-'), p = clone(S.plan);
  p.recipes[k] = {name:'New dish', short:'New dish', meta:[], notes:[], ingredients:[{g:'Ingredients', items:[]}], steps:[]};
  p.recipeOrder.push(k);
  const own = S.add ? S.add.own : !isHost();
  S.draft = {kind:'recipe', mode:'new', plan:p, base:clone(S.plan), recipeId:k, own: isHost() ? false : own, ownerKey: isHost() ? null : (own ? S.key : null)};
  S.add = null; S.view = 'editRecipe'; render(); window.scrollTo(0,0);
}
/* ============ SAVE / SUBMIT A DRAFT ============ */
function setOwner(rk, key){
  for(const [k,p] of Object.entries(S.people)) if(Array.isArray(p.dishes) && p.dishes.includes(rk) && k !== key) savePerson(k, {dishes: p.dishes.filter(r => r !== rk)});
  if(key){ const cur = dishesOf(key); if(!cur.includes(rk)) savePerson(key, {dishes: [...cur, rk]}); }
}
/* Someone may have saved the plan while this draft was open (another device, a co-host, an accepted dish).
   Re-apply this draft's own changes on top of the latest plan, piece by piece, instead of overwriting theirs.
   Where both sides changed the same thing, this draft wins and the clash is reported. */
const sameJSON = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function rebaseDraft(base, mine, theirs){
  if(sameJSON(base, theirs)) return {plan: mine, clashes: []};
  const out = clone(theirs), clashes = [];
  for(const k of new Set([...Object.keys(base), ...Object.keys(mine)])){
    if(k === 'tasks' || k === 'recipes' || sameJSON(base[k], mine[k])) continue;
    if(!sameJSON(base[k], theirs[k]) && !sameJSON(mine[k], theirs[k])) clashes.push(k === 'kitchen' ? 'Kitchen setup' : k === 'dinner' || k === 'date' ? 'Dinner time' : k);
    if(mine[k] === undefined) delete out[k]; else out[k] = clone(mine[k]);
  }
  const bR = base.recipes || {}, mR = mine.recipes || {}, tR = theirs.recipes || {};
  out.recipes = out.recipes || {};
  for(const id of new Set([...Object.keys(bR), ...Object.keys(mR)])){
    if(sameJSON(bR[id], mR[id])) continue;
    if(!sameJSON(bR[id], tR[id]) && !sameJSON(mR[id], tR[id])) clashes.push((mR[id] || bR[id]).name);
    if(mR[id] === undefined) delete out.recipes[id]; else out.recipes[id] = clone(mR[id]);
  }
  const byId = a => Object.fromEntries((a || []).map(t => [t.id, t])), B = byId(base.tasks), M = byId(mine.tasks), T = byId(theirs.tasks);
  const tasks = (out.tasks || []).filter(t => !(B[t.id] && !M[t.id])).map(t => {
    const b = B[t.id], m = M[t.id];
    if(!m || sameJSON(b, m)) return t;
    if(b && !sameJSON(b, t) && !sameJSON(m, t)) clashes.push(m.title);
    return clone(m);
  });
  for(const m of mine.tasks || []){
    if(T[m.id]) continue;
    if(!B[m.id]) tasks.push(clone(m));
    else if(!sameJSON(B[m.id], m)){ tasks.push(clone(m)); clashes.push(m.title); }
  }
  out.tasks = tasks;
  return {plan: out, clashes: [...new Set(clashes)]};
}
function commitDraft(){
  const d = S.draft; if(!d) return null;
  if(d.kind === 'kitchen'){ const k = d.plan.kitchen; k.pots = (k.pots || []).filter(x => str(x.name)); k.tools = (k.tools || []).filter(x => str(x.name)); }
  const mode = d.mode || 'edit';
  if(mode === 'new' && !isHost()){
    const r = d.plan.recipes[d.recipeId], tasks = d.plan.tasks.filter(t => t.r === d.recipeId);
    const id = rid('s-'), sub = {recipeId:d.recipeId, recipe:r, tasks, by:S.key, own:!!d.own, at:Date.now()};
    S.subs[id] = sub; persist('submissions/' + id, sub);
    S.draft = null; toast('Sent to the host. It joins the plan once they accept it.');
    return homeView();
  }
  const merged = rebaseDraft(d.base, d.plan, S.plan);
  if(d.kind === 'kitchen' && merged.plan.setup) merged.plan.setup.kitchen = true;
  savePlan(clone(merged.plan));
  const clashNote = merged.clashes.length ? ` Someone else also changed ${merged.clashes.slice(0, 2).map(x => `"${x}"`).join(' and ')}${merged.clashes.length > 2 ? ' and more' : ''}; your version was kept.` : '';
  if(mode === 'review'){
    const sub = S.subs[d.subId];
    if(sub && sub.own) setOwner(d.recipeId, sub.by);
    removeSub(d.subId);
    S.draft = null; toast('Accepted. It\'s in the plan now.' + clashNote);
    return 'recipes';
  }
  if('ownerKey' in d && (mode === 'new' || d.ownerChanged)) setOwner(d.recipeId, d.ownerKey);
  if(mode === 'new'){ S.draft = null; S.recipeTab = d.recipeId; toast('Added to the plan.' + clashNote); return isHost() ? 'recipes' : homeView(); }
  d.plan = clone(merged.plan); d.base = clone(merged.plan); toast('Saved. Everyone now sees the updated plan.' + clashNote);
  return null;
}
function removeSub(id){
  delete S.subs[id];
  if(db){ db.doc('submissions/' + id).delete().catch(() => {}); } else lsSet('tg-subs', S.subs);
}
function openReview(id){
  const sub = S.subs[id]; if(!sub) return;
  const p = clone(S.plan); p.recipes[sub.recipeId] = clone(sub.recipe);
  if(!p.recipeOrder.includes(sub.recipeId)) p.recipeOrder.push(sub.recipeId);
  p.tasks = p.tasks.filter(t => t.r !== sub.recipeId).concat(clone(sub.tasks));
  S.draft = {kind:'recipe', mode:'review', plan:p, base:clone(S.plan), recipeId:sub.recipeId, subId:id, own:sub.own};
  closeModal(); S.openTask = null; S.view = 'editRecipe'; render(); window.scrollTo(0,0);
}
function reviewQueue(){
  const subs = Object.entries(S.subs);
  if(!subs.length) return '';
  return `<section class="card review-q"><div class="card-h"><h2>Waiting for your review</h2><span class="pill warn">${subs.length}</span></div>
    ${subs.map(([id,x]) => `<div class="ritem"><span class="tile" aria-hidden="true">${esc((x.recipe.short||'?').slice(0,1).toUpperCase())}</span><div><b>${esc(x.recipe.name)}</b><div class="sub">From ${esc(personName(x.by))}${x.own ? ', who will make it' : ''} · ${x.tasks.length} steps</div></div><div class="btns"><button class="btn small primary" data-act="reviewSub" data-id="${id}">Review</button></div></div>`).join('')}
  </section>`;
}

