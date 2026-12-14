'use strict';
/* Sous Crew's server function: reads the dishes in a job once the app queues it (see reader.js).
   Deployed by CI (.github/workflows/checks.yml) with the GEMINI_API_KEY secret. */
const {onDocumentUpdated} = require('firebase-functions/v2/firestore');
const {defineSecret} = require('firebase-functions/params');
const {initializeApp} = require('firebase-admin/app');
const {getFirestore, FieldValue, Timestamp} = require('firebase-admin/firestore');
const {readJob, nextCount} = require('./reader');

initializeApp();
const fs = getFirestore();
const GEMINI_API_KEY = defineSecret('GEMINI_API_KEY');
// The region has to match the database's location; CI writes it here before deploying.
let REGION = 'us-central1';
try{ REGION = require('./region.json').region || REGION; }catch(e){}

const db = {
  get: async p => { const s = await fs.doc(p).get(); return s.exists ? s.data() : null; },
  set: (p, d) => fs.doc(p).set(d),
  update: (p, d) => fs.doc(p).update(d),
  now: () => FieldValue.serverTimestamp(),
  // take the job only if it's still waiting
  claim: p => fs.runTransaction(async tx => {
    const ref = fs.doc(p), s = await tx.get(ref);
    if(!s.exists || s.data().status !== 'queued') return false;
    tx.update(ref, {status: 'reading', runner: 'server', claimedAt: FieldValue.serverTimestamp()});
    return true;
  }),
  // one more Assistant request today, unless that's over the limit
  ticket: (p, limit) => fs.runTransaction(async tx => {
    const ref = fs.doc(p), s = await tx.get(ref), d = s.exists ? s.data() : null;
    const n = nextCount(d && {n: d.n, atMs: d.at && d.at.toMillis ? d.at.toMillis() : Number(d.at) || 0}, Date.now(), limit);
    if(n === null) return false;
    tx.set(ref, {at: Timestamp.now(), n});
    return true;
  })
};

exports.readDishes = onDocumentUpdated({document: 'events/{eid}/jobs/{jid}', region: REGION, secrets: [GEMINI_API_KEY], timeoutSeconds: 540, memory: '512MiB', maxInstances: 10, retry: false}, async event => {
  const before = event.data.before.data() || {}, after = event.data.after.data() || {};
  if(before.status === 'queued' || after.status !== 'queued') return;
  const result = await readJob({db, fetch, key: GEMINI_API_KEY.value(), base: process.env.GEMINI_BASE_URL || undefined,
    eid: event.params.eid, jid: event.params.jid, log: m => console.log(m)});
  console.log(`job ${event.params.jid}: ${result}`);
});
