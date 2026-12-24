/* ============ FIREBASE (paste your config here) ============ */
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyAbhS6MayRlnkPAaO8eKkfbsb2UvLqKSqg",
  authDomain: "thanksgiving-planner-bd998.firebaseapp.com",
  projectId: "thanksgiving-planner-bd998",
  storageBucket: "thanksgiving-planner-bd998.firebasestorage.app",
  messagingSenderId: "568992142411",
  appId: "1:568992142411:web:ae66b224824fd3b8d769ce"
};

const FB_SDK = 'https://www.gstatic.com/firebasejs/12.12.1/';
const APP_VERSION = 'v74 · Dec 24';
(function(){ // record what App Check pass the AI requests carry (for troubleshooting)
  const f0 = window.fetch;
  if(!f0) return;
  window.fetch = function(input, init){
    try{
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      if(/firebasevertexai|generativelanguage/.test(url)){
        const h = new Headers((init && init.headers) || (input && input.headers) || {});
        const t = h.get('X-Firebase-AppCheck');
        let info = t ? 'sent (' + t.length + ' chars)' : 'missing';
        if(t){ try{ const pl = JSON.parse(atob(t.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))); info += ', app ' + String(pl.sub||'?').slice(-12) + ', expires in ' + Math.round(((pl.exp||0)*1000 - Date.now())/60000) + ' min'; }catch(e){ info += ', not a normal token'; } }
        S.acHeader = info;
      }
    }catch(e){}
    return f0.apply(this, arguments);
  };
})();
/* App Check proves AI requests come from this site. The key is a reCAPTCHA Enterprise (Fraud Defense) site key for
   bethanythiele.github.io; site keys are public by design. It only works on that domain. */
const APPCHECK_SITE_KEY = '6LeIcEUuAAAAABT1bew67nKJywdmJTKw7-gG7TMg';
/* The AI budget is used up: prepaid credits ran out (HTTP 402) or the monthly spend cap was hit. Trying another model won't help. */
const AI_PAUSED = /\b402\b|payment required|credits? (are|is) depleted|prepay|spend ?cap|budget/i;
const GEMINI_MODELS = ['gemini-flash-latest', 'gemini-3.5-flash', 'gemini-2.5-flash'];
let gemini = null;
function fsAdapter(F, fdb){
  const wrap = x => ({id: x.id, exists: typeof x.exists === 'function' ? x.exists() : !!x.exists, data: () => x.data(), metadata: x.metadata});
  return {
    doc: path => ({
      set: data => F.setDoc(F.doc(fdb, path), data),
      update: data => F.updateDoc(F.doc(fdb, path), data),
      delete: () => F.deleteDoc(F.doc(fdb, path)),
      get: async () => wrap(await F.getDoc(F.doc(fdb, path))),
      onSnapshot: (next, err) => F.onSnapshot(F.doc(fdb, path), x => next(wrap(x)), err)
    }),
    collection: path => ({
      onSnapshot: (next, err) => F.onSnapshot(F.collection(fdb, path), q => next({docs: q.docs.map(wrap), size: q.size, empty: q.empty, metadata: q.metadata}), err),
      get: async () => { const q = await F.getDocs(F.collection(fdb, path)); return {docs: q.docs.map(wrap), size: q.size, empty: q.empty}; }
    }),
    // The docs in a collection where one field matches, e.g. where('events', 'hostIds', 'array-contains', uid)
    // A live list of the docs in a collection where one field matches, e.g. query('jobs', 'by', '==', uid)
    query: (path, field, op, value) => ({onSnapshot: (next, err) => F.onSnapshot(F.query(F.collection(fdb, path), F.where(field, op, value)), q => next({docs: q.docs.map(wrap), size: q.size, empty: q.empty, metadata: q.metadata}), err)}),
    serverTime: () => F.serverTimestamp(),
    where: async (path, field, op, value) => (await F.getDocs(F.query(F.collection(fdb, path), F.where(field, op, value)))).docs.map(wrap),
    // Drop and re-open the live connection, which makes every listener catch up right away
    kick: async () => { if(F.disableNetwork && F.enableNetwork){ await F.disableNetwork(fdb); await F.enableNetwork(fdb); } },
    // Read one doc straight from the server, skipping the local cache
    serverGet: async path => wrap(await (F.getDocFromServer || F.getDoc)(F.doc(fdb, path)))
  };
}
/* App Check proves requests come from this site. Firebase needs it set up before the database or sign-in are
   used, so boot() calls this right after initializeApp. */
function setupAppCheck(app, AC){
  if(!AC || !APPCHECK_SITE_KEY) return;
  try{
    const ac = AC.initializeAppCheck(app, {provider: new AC.ReCaptchaEnterpriseProvider(APPCHECK_SITE_KEY), isTokenAutoRefreshEnabled: true});
    S.appCheck = 'starting';
    AC.getToken(ac).then(() => { S.appCheck = 'ok'; }, e => { S.appCheck = 'failed'; S.appCheckErr = String((e && e.message) || e).slice(0, 300); });
  }catch(e){ S.appCheck = 'failed'; S.appCheckErr = String((e && e.message) || e).slice(0, 300); }
}
async function setupGemini(app){
  try{
    const M = window.__testGeminiM || await import(FB_SDK + 'firebase-ai.js');
    gemini = {M, ai: M.getAI(app, {backend: new M.GoogleAIBackend()})};
    S.noAI = false; render();
  }catch(e){ gemini = null; }
}
const fileB64 = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(f); });
function looseJSON(t){
  t = String(t || ''); try{ return JSON.parse(t); }catch(e){}
  const a = Math.min(...['{','['].map(c => t.indexOf(c)).filter(i => i >= 0)), b = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
  if(isFinite(a) && b > a){ try{ return JSON.parse(t.slice(a, b + 1)); }catch(e){} }
  throw {code:'invalid_json', message:'Could not parse JSON'};
}
function geminiSample(){
  const fn = async () => { throw {code:'invalid_request'}; };
  fn.json = async (prompt, opts = {}) => {
    const parts = [{text: prompt}];
    // photos come as files, or already encoded as {mime, data}
    for(const f of (opts.images ? Array.from(opts.images) : [])) parts.push({inlineData: f && typeof f.data === 'string' ? {mimeType: f.mime || 'image/jpeg', data: f.data} : {mimeType: f.type || 'image/jpeg', data: await fileB64(f)}});
    let last = null;
    await aiTicket();
    for(const name of GEMINI_MODELS){
      if(opts.signal && opts.signal.aborted) throw {code:'cancelled'};
      try{
        const model = gemini.M.getGenerativeModel(gemini.ai, opts.urlContext ? {model: name, tools: [{urlContext: {}}]} : {model: name, generationConfig: {responseMimeType: 'application/json'}});
        const call = model.generateContent(parts);
        const res = opts.signal ? await Promise.race([call, new Promise((_, rej) => opts.signal.addEventListener('abort', () => rej({code:'cancelled'}), {once:true}))]) : await call;
        return looseJSON(res.response.text());
      }catch(e){
        if(e && (e.code === 'cancelled' || e.code === 'invalid_json')) throw e;
        last = e; const msg = String((e && e.message) || e);
        S.aiErr = msg.slice(0, 400) + (S.appCheckErr ? ' | App Check: ' + S.appCheckErr : S.appCheck ? ' | App Check: ' + S.appCheck : ' | App Check: not set up in this version') + ' | Pass: ' + (S.acHeader || 'unknown') + ' | ' + APP_VERSION;
        if((e && e.code === 'api-not-enabled') || /has not been used in project|SERVICE_DISABLED|API_NOT_ENABLED|it is disabled/i.test(msg)) throw {code:'ai_off', message: msg};
        if(/app ?check/i.test(msg)) throw {code:'appcheck', message: msg};
        if(AI_PAUSED.test(msg)) throw {code:'paused', message: msg};
      }
    }
    const msg = String((last && last.message) || last);
    throw {code: /429|quota|RESOURCE_EXHAUSTED|rate/i.test(msg) ? 'rate_limited' : 'upstream_error', message: msg};
  };
  return fn;
}

