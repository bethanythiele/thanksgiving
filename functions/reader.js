'use strict';
/* Reading the dishes in one job, on the server. The app stores each dish's prompt and photos
   (events/{eid}/jobs/{jid}/inputs and images) and queues the job; index.js calls readJob when it's queued.
   Every dish is sent to Gemini at the same time (a few at once), each counted against the person's daily
   Assistant limit, the same count the app keeps (events/{eid}/ai/{uid}). Each dish's result is written as soon
   as it's back, so the dashboard shows progress, and the job ends 'ready' (at least one read) or 'failed'.
   The database is passed in (db), so tests can use a fake one; see index.js for the real one. */
const MODELS = ['gemini-flash-latest', 'gemini-3.5-flash', 'gemini-2.5-flash'];
const LIMIT = {host: 200, guest: 30};
const STOP_ALL = new Set(['daily_limit', 'ai_off', 'paused']);
const PAUSED = /\b402\b|payment required|credits? (are|is) depleted|prepay|spend ?cap|budget/i;

function looseJSON(t){
  t = String(t || '');
  try{ return JSON.parse(t); }catch(e){}
  const starts = ['{', '['].map(c => t.indexOf(c)).filter(i => i >= 0), a = Math.min(...starts), b = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
  if(isFinite(a) && b > a){ try{ return JSON.parse(t.slice(a, b + 1)); }catch(e){} }
  throw {code: 'invalid_json'};
}

/* One request to Gemini, trying each model in turn. Throws {code} the app knows how to explain. */
async function callGemini({fetch, key, base, prompt, images, link}){
  let last = null;
  for(const model of MODELS){
    const parts = [{text: prompt}, ...images.map(im => ({inline_data: {mime_type: im.mime || 'image/jpeg', data: im.data}}))];
    const body = {contents: [{role: 'user', parts}]};
    if(link) body.tools = [{url_context: {}}]; else body.generationConfig = {responseMimeType: 'application/json'};
    let res, txt;
    try{
      res = await fetch(`${base}/v1beta/models/${model}:generateContent`, {method: 'POST', headers: {'content-type': 'application/json', 'x-goog-api-key': key}, body: JSON.stringify(body)});
      txt = await res.text();
    }catch(e){ last = {code: 'upstream_error', message: String(e && e.message || e)}; continue; }
    if(res.ok){
      let j = null; try{ j = JSON.parse(txt); }catch(e){}
      const cand = j && (j.candidates || [])[0], text = ((cand && cand.content && cand.content.parts) || []).map(p => p.text || '').join('');
      if(text) return looseJSON(text);
      last = {code: 'upstream_error', message: (j && j.promptFeedback && j.promptFeedback.blockReason) || 'empty answer'};
      continue;
    }
    const msg = String(txt || '').slice(0, 600);
    if(res.status === 402 || PAUSED.test(msg)) throw {code: 'paused', message: msg};
    if(/API_KEY_INVALID|API key not valid|SERVICE_DISABLED|has not been used in project|API_KEY_SERVICE_BLOCKED/.test(msg) || (res.status === 403 && !/model/i.test(msg))) throw {code: 'ai_off', message: msg};
    if(res.status === 400 && /image|inline_data|Unable to process input/i.test(msg)) throw {code: 'image_rejected', message: msg};
    if(res.status === 400 && /token count|too long|exceeds the maximum/i.test(msg)) throw {code: 'prompt_too_large', message: msg};
    last = {code: res.status === 429 ? 'rate_limited' : 'upstream_error', message: msg};   // try the next model
  }
  throw last || {code: 'upstream_error'};
}

async function readJob({db, fetch, key, base = 'https://generativelanguage.googleapis.com', eid, jid, at = 4, log = () => {}}){
  const path = `events/${eid}/jobs/${jid}`;
  if(!await db.claim(path)) return 'skipped';           // not queued any more: the app (or another run) has it
  const job = await db.get(path);
  if(!job) return 'gone';
  const n = Math.max(0, Math.min(12, job.n | 0)), range = Array.from({length: n}, (_, i) => i);
  const ev = await db.get(`events/${eid}`), host = !!ev && (ev.hostIds || []).includes(job.by);
  const member = host || !!(await db.get(`events/${eid}/members/${job.by}`));
  const mark = (i, v) => db.update(path, {['d' + i]: v, claimedAt: db.now()});
  let stop = member ? (key ? null : 'ai_off') : 'not_allowed';
  const one = async i => {
    const had = job['d' + i];
    if(had && (had.s === 'done' || had.s === 'failed')) return;
    if(stop){ await mark(i, {s: 'failed', err: stop}); return; }
    try{
      if(!await db.ticket(`events/${eid}/ai/${job.by}`, host ? LIMIT.host : LIMIT.guest)){ stop = 'daily_limit'; await mark(i, {s: 'failed', err: 'daily_limit'}); return; }
      const inp = await db.get(`${path}/inputs/${i}`);
      if(!inp){ await mark(i, {s: 'failed', err: 'missing'}); return; }
      const images = [];
      for(let k = 0; k < Math.min(inp.images | 0, 4); k++){ const im = await db.get(`${path}/images/${i}-${k}`); if(im && typeof im.data === 'string') images.push(im); }
      const res = await callGemini({fetch, key, base, prompt: String(inp.prompt || '').slice(0, 200000), images, link: typeof inp.link === 'string' && /^https?:\/\//.test(inp.link)});
      if(!res || typeof res !== 'object' || res.error || !Array.isArray(res.tasks) || !res.tasks.length){
        await mark(i, {s: 'failed', err: 'no_recipe', msg: String((res && res.error) || '').slice(0, 160)}); return;
      }
      await db.set(`${path}/results/${i}`, {json: JSON.stringify(res)});
      await mark(i, {s: 'done', name: String(res.name || '').trim().slice(0, 80) || 'New dish'});
    }catch(e){
      const code = (e && e.code) || 'upstream_error';
      log(`dish ${i} of ${jid}: ${code} ${String(e && e.message || '').slice(0, 300)}`);
      if(STOP_ALL.has(code)) stop = code;
      await mark(i, {s: 'failed', err: code});
    }
  };
  const queue = range.slice();
  await Promise.all(Array.from({length: Math.max(1, at)}, async () => { while(queue.length) await one(queue.shift()); }));
  const now = await db.get(path);
  if(!now) return 'gone';
  const anyDone = range.some(i => (now['d' + i] || {}).s === 'done');
  await db.update(path, {status: anyDone ? 'ready' : 'failed', doneAt: db.now()});
  return anyDone ? 'ready' : 'failed';
}

/* The daily count, the same way the app and the rules keep it: back to 1 on a new UTC day */
function nextCount(cur, nowMs, limit){
  const day = ms => Math.floor(ms / 864e5);
  const fresh = !cur || !cur.atMs || day(cur.atMs) < day(nowMs);
  const n = fresh ? 1 : (cur.n || 0) + 1;
  return n > limit ? null : n;
}

module.exports = {readJob, callGemini, looseJSON, nextCount, MODELS, LIMIT};
