// In-memory stand-in for the Firebase SDK (app, Firestore, Auth), seeded from window.__mkSeed().
// The store and the signed-in user are kept in sessionStorage, so they survive the page reloads the app does when
// it moves between events and home. Access rules are tested separately (rules/), against the real emulator;
// window.__fakeDeny(path), when a test sets it, makes reads and writes of matching paths fail the way the rules would.
(function(){
  const SS = window.sessionStorage;
  const clone = d => JSON.parse(JSON.stringify(d));
  let store = null;
  const S0 = () => {
    if(!store){ let saved = null; try{ saved = JSON.parse(SS.getItem('__fakeStore')); }catch(e){} store = new Map(saved || Object.entries(window.__mkStore ? window.__mkStore() : window.__mkSeed ? window.__mkSeed() : {})); }
    return store;
  };
  const save = () => { try{ SS.setItem('__fakeStore', JSON.stringify([...S0()])); }catch(e){} };
  const subs = [];
  const meta = {fromCache:false, hasPendingWrites:false};
  const depth = p => p.split('/').length;
  const match = (d, f) => { const v = d && d[f.field]; return f.op === 'array-contains' ? Array.isArray(v) && v.includes(f.value) : f.op === '==' ? v === f.value : false; };
  const snapDoc = p => ({id: p.split('/').pop(), exists: () => S0().has(p), data: () => S0().has(p) ? clone(S0().get(p)) : undefined, metadata: meta});
  const snapCol = (c, filters) => {
    const docs = [...S0().keys()].filter(k => k.startsWith(c + '/') && depth(k) === depth(c) + 1 && (filters || []).every(f => match(S0().get(k), f))).map(snapDoc);
    return {docs, size: docs.length, empty: !docs.length, metadata: meta};
  };
  const fire = () => subs.forEach(s => setTimeout(() => { if(window.__fakeDeny && window.__fakeDeny(s.path)){ if(s.err) s.err(deny()); return; } s.cb(s.kind === 'doc' ? snapDoc(s.path) : snapCol(s.path, s.filters)); }, 0));
  const stamp = d => { for(const k of Object.keys(d)) if(d[k] && d[k].__serverTime) d[k] = Date.now(); return d; };
  const deny = () => { const e = new Error('Missing or insufficient permissions.'); e.code = 'permission-denied'; return e; };
  const blocked = p => !!(window.__fakeDeny && window.__fakeDeny(p));
  const F = {
    initializeFirestore: () => ({}), getFirestore: () => ({}),
    doc: (db, p) => ({kind:'doc', path:p}), collection: (db, p) => ({kind:'col', path:p}),
    query: (c, ...filters) => ({kind:'col', path:c.path, filters}), where: (field, op, value) => ({field, op, value}),
    serverTimestamp: () => ({__serverTime: true}),
    setDoc: async (r, d) => { if(blocked(r.path)) throw deny(); d = clone(d); for(const k of Object.keys(d)) if(d[k] && d[k].__serverTime) d[k] = Date.now(); S0().set(r.path, d); save(); fire(); },
    updateDoc: async (r, d) => { if(blocked(r.path)) throw deny(); if(!S0().has(r.path)){ const e = new Error('No document to update'); e.code = 'not-found'; throw e; } S0().set(r.path, Object.assign(clone(S0().get(r.path)), stamp(clone(d)))); save(); fire(); },
    deleteDoc: async r => { if(blocked(r.path)) throw deny(); S0().delete(r.path); save(); fire(); },
    getDoc: async r => { if(window.__fakeHang && window.__fakeHang(r.path)) await new Promise(() => {}); if(blocked(r.path)) throw deny(); return snapDoc(r.path); },
    getDocFromServer: async r => { if(blocked(r.path)) throw deny(); return snapDoc(r.path); },
    getDocs: async q => { if(blocked(q.path)) throw deny(); return snapCol(q.path, q.filters); },
    onSnapshot: (r, cb, err) => {
      if(blocked(r.path)){ setTimeout(() => err && err(deny()), 0); return () => {}; }
      const s = {kind:r.kind, path:r.path, filters:r.filters, cb, err}; subs.push(s);
      setTimeout(() => cb(r.kind === 'doc' ? snapDoc(r.path) : snapCol(r.path, r.filters)), 0);
      return () => { const i = subs.indexOf(s); if(i >= 0) subs.splice(i, 1); };
    },
    disableNetwork: async () => {}, enableNetwork: async () => {}
  };
  // The signed-in user starts as window.__testUser (set by the harness) and is kept across reloads
  let user = SS.getItem('__fakeUser') !== null ? JSON.parse(SS.getItem('__fakeUser')) : (window.__testUser || null);
  const setUser = u => { user = u; SS.setItem('__fakeUser', JSON.stringify(u)); };
  // what the SDK hands the app: the user's fields plus delete()
  const live = () => user ? Object.assign({}, user, {delete: async () => { window.__fakeDeleted = user.uid; setUser(null); }}) : null;
  const closed = () => { const e = new Error('The popup was closed'); e.code = 'auth/popup-closed-by-user'; return e; };
  function GoogleAuthProvider(){}
  GoogleAuthProvider.prototype.setCustomParameters = function(){};
  GoogleAuthProvider.credentialFromError = () => null;
  const Au = {
    getAuth: () => ({}),
    onAuthStateChanged: (a, cb) => { setTimeout(() => cb(live()), 0); return () => {}; },
    signInAnonymously: async () => { setUser({uid: 'anon-' + Math.random().toString(36).slice(2, 8), isAnonymous: true}); return {user: live()}; },
    GoogleAuthProvider,
    signInWithPopup: async () => { if(!window.__testGoogle) throw closed(); setUser(window.__testGoogle); return {user}; },
    linkWithPopup: async () => { if(!window.__testGoogle) throw closed(); setUser(Object.assign({}, window.__testGoogle, {uid: user.uid})); return {user}; },
    signInWithCredential: async () => ({user}),
    signOut: async () => { setUser(null); }
  };
  // for tests that imitate the access rules (see RULES_LITE in harness.py)
  window.__fakeHas = p => S0().has(p);
  window.__fakeGet = p => S0().has(p) ? clone(S0().get(p)) : null;
  window.__fakeUid = () => user && user.uid;
  window.__testFirebase = [{initializeApp: () => ({})}, F, Au];
  window.__testGeminiM = {getAI: () => ({}), getGenerativeModel: () => ({}), GoogleAIBackend: function(){}};
})();
