// Tests for reader.js with a fake database and a fake Gemini. Run with `node --test test.mjs` (no installs needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { readJob, callGemini, nextCount, looseJSON } = createRequire(import.meta.url)('./reader.js');

const DISH = {name: 'Garlic green beans', short: 'Beans', tasks: [{title: 'Blanch', who: 'mm', day: 0, t: '16:00', dur: 8}]};
function fakeDb(docs){
  const store = new Map(Object.entries(JSON.parse(JSON.stringify(docs))));
  const tickets = {};
  return {
    store, tickets,
    get: async p => store.has(p) ? JSON.parse(JSON.stringify(store.get(p))) : null,
    set: async (p, d) => { store.set(p, d); },
    update: async (p, d) => { store.set(p, Object.assign({}, store.get(p), d)); },
    now: () => 'NOW',
    claim: async p => { const j = store.get(p); if(!j || j.status !== 'queued') return false; Object.assign(j, {status: 'reading', runner: 'server'}); return true; },
    ticket: async (p, limit) => { const n = (tickets[p] || 0) + 1; if(n > limit) return false; tickets[p] = n; return true; }
  };
}
const job = (n, extra) => Object.assign({by: 'sam', n, status: 'queued', labels: []}, extra);
const base = n => {
  const d = {'events/ev1': {hostIds: ['bethany']}, 'events/ev1/members/sam': {invite: 't'}, 'events/ev1/jobs/j1': job(n)};
  for(let i = 0; i < n; i++) d[`events/ev1/jobs/j1/inputs/${i}`] = {prompt: 'RECIPE ' + i, link: i === 0 ? 'https://x.test/a' : null, images: i === 1 ? 1 : 0};
  if(n > 1) d['events/ev1/jobs/j1/images/1-0'] = {mime: 'image/jpeg', data: 'AAAA'};
  return d;
};
// Gemini answers with the dish, or what `answer(prompt, body, model)` says
function fakeFetch(answer){
  const calls = [];
  const fn = async (url, opts) => {
    const body = JSON.parse(opts.body), model = url.match(/models\/([^:]+):/)[1], prompt = body.contents[0].parts[0].text;
    calls.push({url, model, body, key: opts.headers['x-goog-api-key'], prompt});
    const r = answer ? answer(prompt, body, model) : null;
    if(r && r.status) return {ok: false, status: r.status, text: async () => r.text || ''};
    const out = r && r.json !== undefined ? r.json : DISH;
    return {ok: true, status: 200, text: async () => JSON.stringify({candidates: [{content: {parts: [{text: typeof out === 'string' ? out : JSON.stringify(out)}]}}]})};
  };
  fn.calls = calls;
  return fn;
}
const run = (db, fetch, extra) => readJob(Object.assign({db, fetch, key: 'test-key', base: 'https://gem.test', eid: 'ev1', jid: 'j1'}, extra));

test('reads every dish, sends links and photos the right way, and stores the results', async () => {
  const db = fakeDb(base(3)), fetch = fakeFetch();
  assert.equal(await run(db, fetch), 'ready');
  const j = db.store.get('events/ev1/jobs/j1');
  assert.deepEqual([0, 1, 2].map(i => j['d' + i]), [0, 1, 2].map(() => ({s: 'done', name: 'Garlic green beans'})));
  assert.equal(j.status, 'ready');
  assert.equal(JSON.parse(db.store.get('events/ev1/jobs/j1/results/2').json).name, 'Garlic green beans');
  const byPrompt = Object.fromEntries(fetch.calls.map(c => [c.prompt, c]));
  assert.deepEqual(byPrompt['RECIPE 0'].body.tools, [{url_context: {}}]);                      // a link: the model opens the page
  assert.equal(byPrompt['RECIPE 0'].body.generationConfig, undefined);
  assert.equal(byPrompt['RECIPE 1'].body.contents[0].parts[1].inline_data.data, 'AAAA');         // a photo goes along
  assert.equal(byPrompt['RECIPE 2'].body.generationConfig.responseMimeType, 'application/json');
  assert.ok(fetch.calls.every(c => c.key === 'test-key' && c.model === 'gemini-flash-latest'));
  assert.equal(db.tickets['events/ev1/ai/sam'], 3);                                               // each dish counts once
});

test('a job that is no longer queued is left alone', async () => {
  const d = base(1); d['events/ev1/jobs/j1'].status = 'reading';
  const db = fakeDb(d), fetch = fakeFetch();
  assert.equal(await run(db, fetch), 'skipped');
  assert.equal(fetch.calls.length, 0);
});

test('a page with no recipe fails that dish only', async () => {
  const db = fakeDb(base(2)), fetch = fakeFetch(p => p === 'RECIPE 0' ? {json: {error: 'No recipe on this page'}} : null);
  assert.equal(await run(db, fetch), 'ready');
  const j = db.store.get('events/ev1/jobs/j1');
  assert.deepEqual(j.d0, {s: 'failed', err: 'no_recipe', msg: 'No recipe on this page'});
  assert.equal(j.d1.s, 'done');
});

test('a busy or missing model falls back to the next one', async () => {
  const db = fakeDb(base(1)), fetch = fakeFetch((p, b, model) => model === 'gemini-flash-latest' ? {status: 429, text: 'RESOURCE_EXHAUSTED'} : null);
  assert.equal(await run(db, fetch), 'ready');
  assert.deepEqual(fetch.calls.map(c => c.model), ['gemini-flash-latest', 'gemini-3.5-flash']);
});

test('the daily limit stops the rest of the job', async () => {
  const db = fakeDb(base(3)); db.tickets['events/ev1/ai/sam'] = 29;                          // a guest: 30 a day
  const fetch = fakeFetch();
  assert.equal(await run(db, fetch, {at: 1}), 'ready');
  const j = db.store.get('events/ev1/jobs/j1');
  assert.deepEqual([j.d0.s, j.d1.err, j.d2.err], ['done', 'daily_limit', 'daily_limit']);
  assert.equal(fetch.calls.length, 1);
});

test('hosts get the host limit', async () => {
  const d = base(1); d['events/ev1/jobs/j1'].by = 'bethany';
  const db = fakeDb(d); db.tickets['events/ev1/ai/bethany'] = 150;
  assert.equal(await run(db, fakeFetch()), 'ready');
});

test('a used-up budget or a bad key fails every dish with a reason the app explains', async () => {
  let db = fakeDb(base(2));
  assert.equal(await run(db, fakeFetch(() => ({status: 402, text: 'Your prepayment credits are depleted'})), {at: 1}), 'failed');
  assert.deepEqual(['d0', 'd1'].map(k => db.store.get('events/ev1/jobs/j1')[k].err), ['paused', 'paused']);
  db = fakeDb(base(1));
  assert.equal(await run(db, fakeFetch(() => ({status: 400, text: 'API key not valid. Please pass a valid API key. API_KEY_INVALID'}))), 'failed');
  assert.equal(db.store.get('events/ev1/jobs/j1').d0.err, 'ai_off');
  db = fakeDb(base(1));
  assert.equal(await run(db, fakeFetch(), {key: ''}), 'failed');
  assert.equal(db.store.get('events/ev1/jobs/j1').d0.err, 'ai_off');
});

test('someone who is not in the event gets nothing read', async () => {
  const d = base(1); d['events/ev1/jobs/j1'].by = 'mallory';
  const db = fakeDb(d), fetch = fakeFetch();
  assert.equal(await run(db, fetch), 'failed');
  assert.equal(db.store.get('events/ev1/jobs/j1').d0.err, 'not_allowed');
  assert.equal(fetch.calls.length, 0);
});

test('answers wrapped in extra text still parse; garbage does not', () => {
  assert.deepEqual(looseJSON('Here you go:\n```json\n{"a":1}\n```'), {a: 1});
  assert.throws(() => looseJSON('no json'), e => e.code === 'invalid_json');
});

test('the daily count starts again on a new UTC day and stops at the limit', () => {
  const day = 864e5, now = 20 * day + 1000;
  assert.equal(nextCount(null, now, 30), 1);
  assert.equal(nextCount({n: 5, atMs: now - 1000}, now, 30), 6);
  assert.equal(nextCount({n: 30, atMs: now - 1000}, now, 30), null);
  assert.equal(nextCount({n: 30, atMs: now - day}, now, 30), 1);
});
