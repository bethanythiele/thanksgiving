/* ============ BASICS ============ */
/* The plan has two days: 'thu' is dinner day and 'wed' is the day before. The host picks the dinner date (plan.date). */
const DEFAULT_DATE = '2026-11-26';
function planDate(){ const p = (typeof S !== 'undefined' && S.draft && S.draft.plan) || (typeof S !== 'undefined' && S.plan); return (p && p.date) || DEFAULT_DATE; }
function dayDate(day){ const [y,m,d] = planDate().split('-').map(Number); return new Date(y, m-1, d - (day === 'wed' ? 1 : 0)); }
const dayFmt = (day, o) => dayDate(day).toLocaleDateString('en-US', o);
const DAY_LABEL = new Proxy({}, {get: (_, k) => dayFmt(k, {weekday:'long', month:'short', day:'numeric'})});
const DAY_SHORT = new Proxy({}, {get: (_, k) => dayFmt(k, {weekday:'short'})});
const DAY_NAME = new Proxy({}, {get: (_, k) => dayFmt(k, {weekday:'long'})});
function at(day, hm){ const [h,m] = String(hm||'00:00').split(':').map(Number); const d = dayDate(day === 'wed' ? 'wed' : 'thu'); d.setHours(h||0, m||0, 0, 0); return d.getTime(); }
const isoDay = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const clone = o => JSON.parse(JSON.stringify(o));
const rid = p => p + Math.random().toString(36).slice(2, 8);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function lsGet(k){ try{ return JSON.parse(localStorage.getItem(k)); }catch(e){ return null; } }
function lsSet(k,v){ try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){} }
const HUES = [348, 205, 150, 32, 270, 95, 15, 225, 180, 310];

/* ============ STATE ============ */
const S = {
  plan: clone(DEFAULT_PLAN), tasks:{}, people:{},
  me: lsGet('tg-me'),            // {key, name, role}
  key: null, suggestedName: '',
  conn:'loading', ready:false,
  view:'dashboard', recipeTab:null, planDay:null,
  expanded:new Set(), collapsed:new Set(), closedCards:new Set((() => { try { return JSON.parse(localStorage.getItem('tg-cards') || '[]'); } catch(_) { return []; } })()),
  draft:null,                     // {kind, plan, base, recipeId?, shift?}
  schedDay:null, hjFilter:'open', openTask:null,
  pretend: lsGet('tg-pretend'), modalTask: null,
  subs:{}, add:null, zoom:'day', landingDishes:null, backOf:{}, lastView:null
};
if(S.me && S.me.role === 'mm') S.me.role = 'host';
let db = null, userCap = null;
function now(){ const p = S.pretend; return p ? p.at + (Date.now() - p.setAt) : Date.now(); }

/* ============ FORMAT ============ */
function fmtTime(ms){ return new Date(ms).toLocaleTimeString([], {hour:'numeric', minute:'2-digit'}); }
function fmtDT(ms){ const d = new Date(ms); return d.toLocaleDateString([], {weekday:'short'}) + ' ' + fmtTime(ms); }
function fmtRel(ms){ const d = new Date(ms), n = new Date(now()); return d.toDateString() === n.toDateString() ? fmtTime(ms) : fmtDT(ms); }
function mins(ms){ return Math.round(ms/60000); }
function dur(m){ m = Math.round(m); if(Math.abs(m) < 60) return m + ' min'; const h = Math.floor(Math.abs(m)/60), r = Math.abs(m)%60; return h + ' hr' + (r ? ' ' + r + ' min' : ''); }
function rangeDur(a,b){ if(a===b) return dur(a); if(a<60 && b<60) return a+'–'+b+' min'; return dur(a)+' – '+dur(b); }
function relTo(ms){ const d = mins(ms - now()); if(Math.abs(d) <= 1) return 'now'; return d > 0 ? 'in ' + dur(d) : dur(-d) + ' late'; }
function hm(ms){ const d = new Date(ms); return String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0'); }
function dayOf(ms){ return isoDay(new Date(ms)) === isoDay(dayDate('wed')) ? 'wed' : 'thu'; }
function toMin(hmStr){ const [h,m] = hmStr.split(':').map(Number); return h*60+m; }
function fromMin(n){ n = Math.max(0, Math.min(23*60+55, n)); return String(Math.floor(n/60)).padStart(2,'0') + ':' + String(n%60).padStart(2,'0'); }

