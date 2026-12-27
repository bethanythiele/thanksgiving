// Tests for ../firestore.rules. Run with `npm test` in this folder (starts the Firestore emulator).
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, query, where, getDocs, serverTimestamp, Timestamp } from 'firebase/firestore';

let env;
const google = (uid, email) => env.authenticatedContext(uid, {email, email_verified: true, firebase: {sign_in_provider: 'google.com'}}).firestore();
const guest = uid => env.authenticatedContext(uid, {firebase: {sign_in_provider: 'anonymous'}}).firestore();
const nobody = () => env.unauthenticatedContext().firestore();

// Bethany owns ev1; Alex is invited to co-host by email; Sam joined through the invite link; Zoe owns ev2.
const bethany = () => google('bethany', 'bethany@example.com');
const alex = () => google('alex', 'alex@example.com');
const sam = () => guest('sam');
const stranger = () => guest('mallory');
const zoe = () => google('zoe', 'zoe@example.com');

async function seed(){
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    const put = (p, d) => setDoc(doc(db, p), d);
    await put('events/ev1', {name: 'Thanksgiving', owner: 'bethany', hostIds: ['bethany'], cohostEmails: ['alex@example.com'], date: '2026-11-26'});
    await put('events/ev1/invites/tok-good', {by: 'bethany', eventName: 'Thanksgiving', hostName: 'Bethany'});
    await put('events/ev1/members/sam', {invite: 'tok-good', at: 1});
    await put('events/ev1/people/sam-sam', {name: 'Sam', role: 'h'});
    await put('events/ev1/people/bethany-bethany', {name: 'Bethany', role: 'host'});
    await put('events/ev1/plan/current', {plan: {v: 2}, at: 1});
    await put('events/ev1/tasks/t1', {done: true});
    await put('events/ev1/chats/host', {msgs: []});
    await put('events/ev2', {name: 'Zoe\'s brunch', owner: 'zoe', hostIds: ['zoe'], cohostEmails: []});
    await put('events/ev2/plan/current', {plan: {v: 2}});
    await put('plan/current', {plan: {v: 2}});
    await put('people/local-fig-bethany', {name: 'Bethany', role: 'host'});
  });
}

before(async () => {
  env = await initializeTestEnvironment({projectId: 'demo-sous', firestore: {rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8')}});
});
after(async () => { await env.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); await seed(); });

// ---- outsiders
test('signed-out visitors can read and write nothing', async () => {
  const db = nobody();
  for(const p of ['events/ev1', 'events/ev1/plan/current', 'events/ev1/invites/tok-good', 'plan/current'])
    await assertFails(getDoc(doc(db, p)));
  await assertFails(setDoc(doc(db, 'events/ev1/tasks/t2'), {done: true}));
});

test('a guest without the invite link sees nothing of the event', async () => {
  const db = stranger();
  for(const p of ['events/ev1', 'events/ev1/plan/current', 'events/ev1/tasks/t1', 'events/ev1/people/sam-sam', 'events/ev1/members/sam'])
    await assertFails(getDoc(doc(db, p)));
  await assertFails(setDoc(doc(db, 'events/ev1/tasks/t1'), {done: false}));
  await assertFails(setDoc(doc(db, 'events/ev1/plan/current'), {plan: {}}));
  await assertFails(getDocs(collection(db, 'events/ev1/invites')));
  await assertFails(getDocs(collection(db, 'events')));
});

test('joining needs a real invite token, for your own account only', async () => {
  const db = stranger();
  await assertFails(setDoc(doc(db, 'events/ev1/members/mallory'), {invite: 'tok-guess', at: 1}));
  await assertFails(setDoc(doc(db, 'events/ev1/members/someone-else'), {invite: 'tok-good', at: 1}));
  await assertFails(setDoc(doc(db, 'events/ev1/members/mallory'), {invite: 'tok-good', at: 1, role: 'host'}));
  await assertSucceeds(getDoc(doc(db, 'events/ev1/invites/tok-good')));
  await assertSucceeds(setDoc(doc(db, 'events/ev1/members/mallory'), {invite: 'tok-good', at: 1}));
  // now a member
  await assertSucceeds(getDoc(doc(db, 'events/ev1')));
  await assertSucceeds(getDoc(doc(db, 'events/ev1/plan/current')));
  await assertSucceeds(setDoc(doc(db, 'events/ev1/tasks/t2'), {done: true}));
  await assertSucceeds(setDoc(doc(db, 'events/ev1/people/mallory-mal'), {name: 'Mal', role: 'h'}));
  // but still not in someone else's event
  await assertFails(getDoc(doc(db, 'events/ev2/plan/current')));
});

// ---- guests who joined
test('a guest can do their part: plan, progress, their own names, dishes sent to the host', async () => {
  const db = sam();
  await assertSucceeds(getDoc(doc(db, 'events/ev1/plan/current')));
  await assertSucceeds(setDoc(doc(db, 'events/ev1/plan/current'), {plan: {v: 2, x: 1}, at: 2}));
  await assertSucceeds(setDoc(doc(db, 'events/ev1/tasks/t1'), {done: false}));
  await assertSucceeds(setDoc(doc(db, 'events/ev1/submissions/s1'), {by: 'sam-sam'}));
  await assertSucceeds(setDoc(doc(db, 'events/ev1/meta/rev'), {at: 3}));
  await assertSucceeds(setDoc(doc(db, 'events/ev1/people/sam-samuel'), {name: 'Samuel', role: 'owner', dishes: ['pie']}));
  await assertSucceeds(getDocs(collection(db, 'events/ev1/people')));
});

test('a guest cannot make themselves a host or speak for someone else', async () => {
  const db = sam();
  await assertFails(setDoc(doc(db, 'events/ev1/people/sam-sam'), {name: 'Sam', role: 'host'}));
  await assertFails(setDoc(doc(db, 'events/ev1/people/bethany-bethany'), {name: 'Bethany', role: 'h'}));
  await assertFails(setDoc(doc(db, 'events/ev1/people/samx-sam'), {name: 'Sam', role: 'h'}));
  await assertFails(deleteDoc(doc(db, 'events/ev1/people/bethany-bethany')));
  await assertFails(updateDoc(doc(db, 'events/ev1'), {name: 'Mine now'}));
  await assertFails(updateDoc(doc(db, 'events/ev1'), {hostIds: ['bethany', 'sam']}));
  await assertFails(getDoc(doc(db, 'events/ev1/chats/host')));
  await assertFails(getDocs(collection(db, 'events/ev1/invites')));
  await assertFails(setDoc(doc(db, 'events/ev1/invites/tok-mine'), {by: 'sam'}));
  await assertFails(setDoc(doc(db, 'events/ev1/members/sam'), {invite: 'tok-good', at: 5}));
  await assertFails(deleteDoc(doc(db, 'events/ev1')));
});

test('a guest can leave', async () => {
  await assertSucceeds(deleteDoc(doc(sam(), 'events/ev1/members/sam')));
  await assertFails(getDoc(doc(sam(), 'events/ev1/plan/current')));
});

// ---- hosts
test('hosts start events with Google only, as the sole host', async () => {
  const ok = {name: 'Christmas', owner: 'zoe', hostIds: ['zoe'], cohostEmails: []};
  await assertSucceeds(setDoc(doc(zoe(), 'events/ev3'), ok));
  await assertFails(setDoc(doc(guest('zoe'), 'events/ev4'), ok));
  await assertFails(setDoc(doc(zoe(), 'events/ev5'), {...ok, hostIds: ['zoe', 'bethany']}));
  await assertFails(setDoc(doc(zoe(), 'events/ev6'), {...ok, owner: 'bethany', hostIds: ['bethany']}));
  await assertFails(setDoc(doc(zoe(), 'events/ev7'), {...ok, cohostEmails: ['x@example.com']}));
  await assertFails(setDoc(doc(zoe(), 'events/ev8'), {...ok, name: ''}));
});

test('hosts see only their own events', async () => {
  const mine = await assertSucceeds(getDocs(query(collection(bethany(), 'events'), where('hostIds', 'array-contains', 'bethany'))));
  if(mine.docs.map(d => d.id).join() !== 'ev1') throw new Error('expected only ev1, got ' + mine.docs.map(d => d.id));
  await assertFails(getDocs(collection(bethany(), 'events')));
  await assertFails(getDocs(query(collection(bethany(), 'events'), where('hostIds', 'array-contains', 'zoe'))));
  await assertFails(getDoc(doc(bethany(), 'events/ev2')));
});

test('a host runs everything in their event', async () => {
  const db = bethany();
  await assertSucceeds(updateDoc(doc(db, 'events/ev1'), {name: 'Thanksgiving 2026', date: '2026-11-26'}));
  await assertSucceeds(setDoc(doc(db, 'events/ev1/plan/current'), {plan: {v: 2}, at: 9}));
  await assertSucceeds(setDoc(doc(db, 'events/ev1/chats/host'), {msgs: [1]}));
  await assertSucceeds(setDoc(doc(db, 'events/ev1/invites/tok-new'), {by: 'bethany'}));
  await assertSucceeds(getDocs(collection(db, 'events/ev1/invites')));
  await assertSucceeds(setDoc(doc(db, 'events/ev1/people/old-key-alex'), {name: 'Alex', role: 'h'}));
  await assertSucceeds(setDoc(doc(db, 'events/ev1/people/bethany-bethany'), {name: 'Bethany', role: 'host'}));
});

test('turning off an invite link stops new joins but keeps people who already joined', async () => {
  await assertSucceeds(deleteDoc(doc(bethany(), 'events/ev1/invites/tok-good')));
  await assertFails(setDoc(doc(stranger(), 'events/ev1/members/mallory'), {invite: 'tok-good', at: 1}));
  await assertSucceeds(getDoc(doc(sam(), 'events/ev1/plan/current')));
});

test('a host can remove someone, who then loses access', async () => {
  await assertSucceeds(deleteDoc(doc(bethany(), 'events/ev1/members/sam')));
  await assertFails(getDoc(doc(sam(), 'events/ev1/plan/current')));
});

// ---- co-hosts
test('only the owner invites or removes co-hosts', async () => {
  await assertSucceeds(updateDoc(doc(bethany(), 'events/ev1'), {cohostEmails: ['alex@example.com', 'pat@example.com']}));
  // Alex accepts and becomes a co-host, then tries to invite someone else
  await assertSucceeds(updateDoc(doc(alex(), 'events/ev1'), {hostIds: ['bethany', 'alex'], cohostEmails: ['pat@example.com']}));
  await assertFails(updateDoc(doc(alex(), 'events/ev1'), {cohostEmails: ['pat@example.com', 'eve@example.com']}));
  await assertFails(updateDoc(doc(alex(), 'events/ev1'), {hostIds: ['alex']}));
  await assertFails(updateDoc(doc(alex(), 'events/ev1'), {owner: 'alex'}));
  await assertSucceeds(updateDoc(doc(bethany(), 'events/ev1'), {hostIds: ['bethany']}));
  await assertFails(getDoc(doc(alex(), 'events/ev1/plan/current')));
});

test('the owner cannot be removed or hand the event to nobody', async () => {
  await assertFails(updateDoc(doc(bethany(), 'events/ev1'), {hostIds: []}));
  await assertFails(updateDoc(doc(bethany(), 'events/ev1'), {owner: 'alex', hostIds: ['alex']}));
});

test('an invited co-host sees the invitation and accepts it, and only that', async () => {
  const db = alex();
  await assertSucceeds(getDoc(doc(db, 'events/ev1')));
  const inv = await assertSucceeds(getDocs(query(collection(db, 'events'), where('cohostEmails', 'array-contains', 'alex@example.com'))));
  if(inv.size !== 1) throw new Error('expected one invitation');
  await assertFails(getDoc(doc(db, 'events/ev1/plan/current')));
  await assertFails(updateDoc(doc(db, 'events/ev1'), {hostIds: ['bethany', 'alex'], cohostEmails: ['alex@example.com']}));
  await assertFails(updateDoc(doc(db, 'events/ev1'), {hostIds: ['bethany', 'alex'], cohostEmails: [], name: 'Alex\'s now'}));
  await assertSucceeds(updateDoc(doc(db, 'events/ev1'), {hostIds: ['bethany', 'alex'], cohostEmails: []}));
  await assertSucceeds(getDoc(doc(db, 'events/ev1/plan/current')));
  await assertSucceeds(setDoc(doc(db, 'events/ev1/chats/host'), {msgs: []}));
});

test('someone else cannot accept an invitation meant for another email', async () => {
  await assertFails(updateDoc(doc(zoe(), 'events/ev1'), {hostIds: ['bethany', 'zoe'], cohostEmails: ['alex@example.com']}));
  await assertFails(updateDoc(doc(zoe(), 'events/ev1'), {hostIds: ['bethany', 'zoe'], cohostEmails: []}));
  // an anonymous account can't claim an email
  const anonAlex = env.authenticatedContext('alex2', {email: 'alex@example.com', email_verified: true, firebase: {sign_in_provider: 'anonymous'}}).firestore();
  await assertFails(updateDoc(doc(anonAlex, 'events/ev1'), {hostIds: ['bethany', 'alex2'], cohostEmails: []}));
  const unverified = env.authenticatedContext('alex3', {email: 'alex@example.com', email_verified: false, firebase: {sign_in_provider: 'google.com'}}).firestore();
  await assertFails(updateDoc(doc(unverified, 'events/ev1'), {hostIds: ['bethany', 'alex3'], cohostEmails: []}));
});

test('a co-host can leave, but only the owner can delete the event', async () => {
  await assertSucceeds(updateDoc(doc(alex(), 'events/ev1'), {hostIds: ['bethany', 'alex'], cohostEmails: []}));
  await assertFails(deleteDoc(doc(alex(), 'events/ev1')));
  await assertSucceeds(updateDoc(doc(alex(), 'events/ev1'), {hostIds: ['bethany']}));
  await assertSucceeds(deleteDoc(doc(bethany(), 'events/ev1')));
});

// ---- Thanksgiving 2026 from before events
test('the old top-level data can be read by a Google host to move it, and never written', async () => {
  await assertSucceeds(getDoc(doc(bethany(), 'plan/current')));
  await assertSucceeds(getDocs(collection(bethany(), 'people')));
  await assertFails(getDoc(doc(sam(), 'plan/current')));
  await assertFails(setDoc(doc(bethany(), 'plan/current'), {plan: {}}));
  await assertFails(setDoc(doc(bethany(), 'tasks/t1'), {done: true}));
  await assertFails(deleteDoc(doc(bethany(), 'people/local-fig-bethany')));
  await assertFails(setDoc(doc(bethany(), 'anything/x'), {a: 1}));
});

// ---- Assistant requests per person per day
test('each Assistant request counts up by one, stamped by the server', async () => {
  const db = sam();
  await assertSucceeds(setDoc(doc(db, 'events/ev1/ai/sam'), {at: serverTimestamp(), n: 1}));
  await assertSucceeds(setDoc(doc(db, 'events/ev1/ai/sam'), {at: serverTimestamp(), n: 2}));
  await assertFails(setDoc(doc(db, 'events/ev1/ai/sam'), {at: serverTimestamp(), n: 2}));
  await assertFails(setDoc(doc(db, 'events/ev1/ai/sam'), {at: serverTimestamp(), n: 1}));
  await assertFails(setDoc(doc(db, 'events/ev1/ai/sam'), {at: serverTimestamp(), n: 9}));
  await assertFails(setDoc(doc(db, 'events/ev1/ai/sam'), {at: Timestamp.fromMillis(Date.now() - 864e5), n: 3}));
  await assertFails(setDoc(doc(db, 'events/ev1/ai/sam'), {at: serverTimestamp(), n: 3, extra: true}));
  await assertFails(setDoc(doc(db, 'events/ev1/ai/bethany'), {at: serverTimestamp(), n: 1}));
  await assertFails(setDoc(doc(stranger(), 'events/ev1/ai/mallory'), {at: serverTimestamp(), n: 1}));
  await assertFails(getDoc(doc(stranger(), 'events/ev1/ai/sam')));
  await assertSucceeds(getDoc(doc(bethany(), 'events/ev1/ai/sam')));
});

test('guests get 30 Assistant requests a day and hosts 200, starting again the next day', async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'events/ev1/ai/sam'), {at: Timestamp.now(), n: 30});
    await setDoc(doc(db, 'events/ev1/ai/bethany'), {at: Timestamp.now(), n: 30});
    await setDoc(doc(db, 'events/ev1/members/sam2'), {invite: 'tok-good', at: 1});
    await setDoc(doc(db, 'events/ev1/ai/sam2'), {at: Timestamp.fromMillis(Date.now() - 2 * 864e5), n: 30});
  });
  await assertFails(setDoc(doc(sam(), 'events/ev1/ai/sam'), {at: serverTimestamp(), n: 31}));
  await assertSucceeds(setDoc(doc(bethany(), 'events/ev1/ai/bethany'), {at: serverTimestamp(), n: 31}));
  await assertFails(setDoc(doc(guest('sam2'), 'events/ev1/ai/sam2'), {at: serverTimestamp(), n: 31}));
  await assertSucceeds(setDoc(doc(guest('sam2'), 'events/ev1/ai/sam2'), {at: serverTimestamp(), n: 1}));
});

// ---- deleting
test('the owner can delete everything in an event, then the event', async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), 'events/ev1/ai/sam'), {at: Timestamp.now(), n: 3});
    await setDoc(doc(ctx.firestore(), 'events/ev1/submissions/s1'), {by: 'sam-sam'});
    await setDoc(doc(ctx.firestore(), 'events/ev1/meta/rev'), {at: 1});
  });
  const db = bethany();
  for(const p of ['ai/sam', 'submissions/s1', 'meta/rev', 'tasks/t1', 'chats/host', 'people/sam-sam', 'people/bethany-bethany', 'members/sam', 'invites/tok-good', 'plan/current'])
    await assertSucceeds(deleteDoc(doc(db, 'events/ev1/' + p)));
  await assertSucceeds(deleteDoc(doc(db, 'events/ev1')));
  await assertFails(getDoc(doc(db, 'events/ev1')));   // gone, and no one hosts it any more
});

test('a guest leaving removes their own names and count, then their membership', async () => {
  await env.withSecurityRulesDisabled(async ctx => { await setDoc(doc(ctx.firestore(), 'events/ev1/ai/sam'), {at: Timestamp.now(), n: 3}); });
  const db = sam();
  await assertSucceeds(deleteDoc(doc(db, 'events/ev1/people/sam-sam')));
  await assertSucceeds(deleteDoc(doc(db, 'events/ev1/ai/sam')));
  await assertFails(deleteDoc(doc(db, 'events/ev1/people/bethany-bethany')));
  await assertSucceeds(deleteDoc(doc(db, 'events/ev1/members/sam')));
});

// ---- dishes being read
const newJob = (by, n = 2) => ({by, at: serverTimestamp(), n, own: false, status: 'uploading', labels: Array.from({length: n}, (_, i) => 'Dish ' + i)});
test('a guest uploads dishes to read, queues them, and their own app reads them', async () => {
  const db = sam(), j = 'events/ev1/jobs/j1';
  await assertFails(setDoc(doc(db, j), Object.assign(newJob('sam'), {status: 'queued'})));       // has to start by uploading
  await assertFails(setDoc(doc(db, j), newJob('bethany')));                                        // only as themselves
  await assertFails(setDoc(doc(db, j), newJob('sam', 13)));                                        // at most 12
  await assertFails(setDoc(doc(db, j), Object.assign(newJob('sam'), {lib: 'pie'})));               // dishes made before: a list
  await assertFails(setDoc(doc(db, j), Object.assign(newJob('sam'), {lib: Array(13).fill({e: 'ev2', k: 'pie'})})));
  await assertSucceeds(setDoc(doc(db, 'events/ev1/jobs/jl'), Object.assign(newJob('sam'), {lib: [{e: 'ev2', k: 'pie', name: 'Pie'}]})));
  await assertSucceeds(setDoc(doc(db, j), newJob('sam')));
  await assertSucceeds(setDoc(doc(db, j + '/inputs/0'), {kind: 'link', url: 'https://x.test/a', text: '', link: 'https://x.test/a', images: 0, prompt: 'p'}));
  await assertSucceeds(setDoc(doc(db, j + '/images/1-0'), {mime: 'image/jpeg', data: 'abc', name: 'a.jpg'}));
  await assertFails(setDoc(doc(db, j + '/results/0'), {json: '{}'}));                              // nobody's reading it yet
  await assertSucceeds(updateDoc(doc(db, j), {status: 'queued', queuedAt: serverTimestamp()}));
  await assertFails(setDoc(doc(db, j + '/inputs/1'), {kind: 'text', text: 'late', prompt: 'p'}));  // no more uploads once queued
  await assertSucceeds(updateDoc(doc(db, j), {status: 'reading', runner: 'page', dev: 'phone', claimedAt: serverTimestamp()}));
  await assertSucceeds(setDoc(doc(db, j + '/results/0'), {json: '{"name":"Soup"}'}));
  await assertSucceeds(updateDoc(doc(db, j), {d0: {s: 'done', name: 'Soup'}, claimedAt: serverTimestamp()}));
  await assertSucceeds(updateDoc(doc(db, j), {d1: {s: 'failed', err: 'no_recipe'}}));
  await assertFails(updateDoc(doc(db, j), {n: 5}));
  await assertFails(updateDoc(doc(db, j), {by: 'bethany'}));
  await assertSucceeds(updateDoc(doc(db, j), {status: 'ready', doneAt: serverTimestamp()}));
  await assertSucceeds(updateDoc(doc(db, j), {reviewed: true}));
  await assertSucceeds(getDoc(doc(db, j + '/results/0')));
  await assertSucceeds(getDocs(query(collection(db, 'events/ev1/jobs'), where('by', '==', 'sam'))));
});

test('jobs are private to who asked, but hosts can see and clean them up', async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), 'events/ev1/jobs/j2'), Object.assign(newJob('sam'), {at: Timestamp.now(), status: 'reading', runner: 'server', claimedAt: Timestamp.now()}));
    await setDoc(doc(ctx.firestore(), 'events/ev1/jobs/j2/inputs/0'), {prompt: 'p'});
  });
  await assertFails(getDoc(doc(stranger(), 'events/ev1/jobs/j2')));
  await assertFails(getDoc(doc(zoe(), 'events/ev1/jobs/j2/inputs/0')));
  await assertFails(updateDoc(doc(bethany(), 'events/ev1/jobs/j2'), {status: 'ready'}));            // not theirs to change
  await assertSucceeds(getDocs(collection(bethany(), 'events/ev1/jobs')));
  await assertSucceeds(getDoc(doc(bethany(), 'events/ev1/jobs/j2/inputs/0')));
  await assertSucceeds(deleteDoc(doc(bethany(), 'events/ev1/jobs/j2/inputs/0')));
  await assertSucceeds(deleteDoc(doc(bethany(), 'events/ev1/jobs/j2')));
});

test('the server is given 15 minutes before the app takes a job back', async () => {
  const at = ms => Timestamp.fromMillis(Date.now() - ms);
  await env.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), 'events/ev1/jobs/fresh'), Object.assign(newJob('sam'), {at: at(0), status: 'reading', runner: 'server', claimedAt: at(60000)}));
    await setDoc(doc(ctx.firestore(), 'events/ev1/jobs/stuck'), Object.assign(newJob('sam'), {at: at(0), status: 'reading', runner: 'server', claimedAt: at(20 * 60000)}));
  });
  const claim = {runner: 'page', dev: 'phone', claimedAt: serverTimestamp()};
  await assertFails(updateDoc(doc(sam(), 'events/ev1/jobs/fresh'), claim));
  await assertFails(setDoc(doc(sam(), 'events/ev1/jobs/fresh/results/0'), {json: '{}'}));
  await assertSucceeds(updateDoc(doc(sam(), 'events/ev1/jobs/stuck'), claim));
  await assertSucceeds(setDoc(doc(sam(), 'events/ev1/jobs/stuck/results/0'), {json: '{}'}));
});

test('everyone signed in can read the feature switches; nobody can change them', async () => {
  await env.withSecurityRulesDisabled(async ctx => { await setDoc(doc(ctx.firestore(), 'config/features'), {serverReading: true}); });
  await assertSucceeds(getDoc(doc(sam(), 'config/features')));
  await assertFails(getDoc(doc(nobody(), 'config/features')));
  await assertFails(setDoc(doc(bethany(), 'config/features'), {serverReading: false}));
});
