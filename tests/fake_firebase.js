// In-memory stand-in for the Firestore SDK, seeded from window.__seed
(function(){
  let store = null; const S0 = () => { if(!store) store = new Map(Object.entries(window.__mkSeed ? window.__mkSeed() : {})); return store; };
  const subs = [];
  const meta = {fromCache:false, hasPendingWrites:false};
  const snapDoc = p => ({id: p.split('/').pop(), exists: () => S0().has(p), data: () => S0().has(p) ? JSON.parse(JSON.stringify(S0().get(p))) : undefined, metadata: meta});
  const snapCol = c => { const docs = [...S0().keys()].filter(k => k.startsWith(c + '/') && k.split('/').length === 2).map(snapDoc); return {docs, size: docs.length, empty: !docs.length, metadata: meta}; };
  const fire = () => subs.forEach(s => setTimeout(() => s.cb(s.kind === 'doc' ? snapDoc(s.path) : snapCol(s.path)), 0));
  const F = {
    initializeFirestore: () => ({}), getFirestore: () => ({}),
    doc: (db, p) => ({kind:'doc', path:p}), collection: (db, p) => ({kind:'col', path:p}),
    setDoc: async (r, d) => { S0().set(r.path, JSON.parse(JSON.stringify(d))); fire(); },
    deleteDoc: async r => { S0().delete(r.path); fire(); },
    getDoc: async r => snapDoc(r.path), getDocFromServer: async r => snapDoc(r.path),
    onSnapshot: (r, cb) => { const s = {kind:r.kind, path:r.path, cb}; subs.push(s); setTimeout(() => cb(r.kind === 'doc' ? snapDoc(r.path) : snapCol(r.path)), 0); return () => {}; },
    disableNetwork: async () => {}, enableNetwork: async () => {}
  };
  const A = {initializeApp: () => ({})};
  window.__testFirebase = [A, F];
  window.__testGeminiM = {getAI: () => ({}), getGenerativeModel: () => ({}), GoogleAIBackend: function(){}};
})();
