/* ============ BASICS ============ */
/* Days count from dinner day: 0 is dinner day, -1 the day before, -2 two days before, and so on, back to
   -MAX_PREP_DAYS (so every day has a different weekday name). Plans saved before Dec 11 used 'thu' for dinner day
   and 'wed' for the day before; dayNum() reads those too. */
const DEFAULT_DATE = '2026-11-26';
const MAX_PREP_DAYS = 6;
const dayNum = d => d === 'thu' ? 0 : d === 'wed' ? -1 : Math.max(-MAX_PREP_DAYS, Math.min(0, Math.round(Number(d)) || 0));
function curPlan(){ return typeof S === 'undefined' ? null : (S.draft && S.draft.plan) || S.plan || null; }
function planDate(){ const p = curPlan(); return (p && p.date) || DEFAULT_DATE; }
/* Times are wall-clock times where the meal happens (plan.tz), so a phone in another time zone shows the same times.
   Plans without a time zone use the phone's own. */
const DEVICE_TZ = (() => { try{ return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; }catch(e){ return 'UTC'; } })();
const TZ_FMT = {};
function tzFmt(tz){
  if(!(tz in TZ_FMT)){ try{ TZ_FMT[tz] = new Intl.DateTimeFormat('en-US', {timeZone: tz, hourCycle:'h23', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit'}); }catch(e){ TZ_FMT[tz] = null; } }
  return TZ_FMT[tz];
}
function planTZ(){ const p = curPlan(), tz = p && p.tz; return tz && tzFmt(tz) ? tz : DEVICE_TZ; }
/* The wall-clock parts of a moment in a time zone */
function zoneParts(ms, tz){
  const f = tzFmt(tz || planTZ()) || tzFmt('UTC'), o = {};
  for(const p of f.formatToParts(new Date(ms))) o[p.type] = p.value;
  return {y: +o.year, mo: +o.month, d: +o.day, h: (+o.hour) % 24, mi: +o.minute};
}
/* The moment a wall-clock time happens in a time zone (DST-safe: corrects the guess until the clock matches) */
function zonedMs(y, mo, d, h, mi, tz){
  const want = Date.UTC(y, mo - 1, d, h, mi); let t = want;
  for(let i = 0; i < 3; i++){ const p = zoneParts(t, tz); const got = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi); if(got === want) break; t += want - got; }
  return t;
}
const pad2 = n => String(n).padStart(2, '0');
function dayYMD(day){ const [y,m,d] = planDate().split('-').map(Number); const u = new Date(Date.UTC(y, m - 1, d + dayNum(day))); return [u.getUTCFullYear(), u.getUTCMonth() + 1, u.getUTCDate()]; }
const ymdStr = ([y, m, d]) => `${y}-${pad2(m)}-${pad2(d)}`;
const dayFmt = (day, o) => { const [y,m,d] = dayYMD(day); return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-US', Object.assign({timeZone: 'UTC'}, o)); };
const DAY_LABEL = new Proxy({}, {get: (_, k) => dayFmt(k, {weekday:'long', month:'short', day:'numeric'})});
const DAY_SHORT = new Proxy({}, {get: (_, k) => dayFmt(k, {weekday:'short'})});
const DAY_NAME = new Proxy({}, {get: (_, k) => dayFmt(k, {weekday:'long'})});
function at(day, hmStr){ const [h,m] = String(hmStr || '00:00').split(':').map(Number); const [y,mo,d] = dayYMD(day); return zonedMs(y, mo, d, h || 0, m || 0, planTZ()); }
/* The days that have steps, earliest first, always including dinner day */
function planDays(plan, extra){
  const s = new Set([0]);
  for(const t of ((plan || curPlan() || {}).tasks || [])){ s.add(dayNum(t.day)); if(t.from) s.add(dayNum(t.from[0])); if(t.due) s.add(dayNum(t.due[0])); }
  if(extra != null) s.add(dayNum(extra));
  return [...s].sort((a, b) => a - b);
}
/* A day picker for step editors: every day of the plan plus one earlier, so a step can move a day further ahead */
function daySelect(attrs, sel, plan){
  const v = dayNum(sel), days = planDays(plan, v), list = [];
  for(let d = Math.max(-MAX_PREP_DAYS, days[0] - 1); d <= 0; d++) list.push(d);
  return `<select ${attrs} data-type="num">${list.map(d => `<option value="${d}" ${d === v ? 'selected' : ''}>${esc(DAY_NAME[d])}</option>`).join('')}</select>`;
}
/* The day switch for plan views: full weekday names, or short ones when there are more than three days */
function dayPick(act, days, day){
  if(days.length < 2) return '';   // one day: nothing to switch to (the card's heading already names it)
  const short = days.length > 3;
  return `<div class="seg daypick${short ? ' many' : ''}" role="group" aria-label="Day">${days.map(d => `<button data-act="${act}" data-v="${d}" aria-pressed="${d === day}">${esc(short ? DAY_SHORT[d] : DAY_NAME[d])}</button>`).join('')}</div>`;
}
/* Which plan day to show first: today if the plan has steps today, else the next day that does */
function startDay(plan){ const days = planDays(plan), d = dayOf(now()); return days.includes(d) ? d : (days.find(x => x > d) ?? 0); }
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
function fmtTime(ms){ return new Date(ms).toLocaleTimeString([], {hour:'numeric', minute:'2-digit', timeZone: planTZ()}); }
function fmtDT(ms){ return new Date(ms).toLocaleDateString([], {weekday:'short', timeZone: planTZ()}) + ' ' + fmtTime(ms); }
function fmtRel(ms){ const a = zoneParts(ms), b = zoneParts(now()); return a.y === b.y && a.mo === b.mo && a.d === b.d ? fmtTime(ms) : fmtDT(ms); }
function mins(ms){ return Math.round(ms/60000); }
function dur(m){ m = Math.round(m); if(Math.abs(m) < 60) return m + ' min'; const h = Math.floor(Math.abs(m)/60), r = Math.abs(m)%60; return h + ' hr' + (r ? ' ' + r + ' min' : ''); }
function rangeDur(a,b){ if(a===b) return dur(a); if(a<60 && b<60) return a+'–'+b+' min'; return dur(a)+' – '+dur(b); }
function relTo(ms){ const d = mins(ms - now()); if(Math.abs(d) <= 1) return 'now'; return d > 0 ? 'in ' + dur(d) : dur(-d) + ' late'; }
function hm(ms){ const p = zoneParts(ms); return pad2(p.h) + ':' + pad2(p.mi); }
function dayOf(ms){ const p = zoneParts(ms), [y,m,d] = planDate().split('-').map(Number); return dayNum(Math.round((Date.UTC(p.y, p.mo - 1, p.d) - Date.UTC(y, m - 1, d)) / 864e5)); }
function toMin(hmStr){ const [h,m] = hmStr.split(':').map(Number); return h*60+m; }
function fromMin(n){ n = Math.max(0, Math.min(23*60+55, n)); return String(Math.floor(n/60)).padStart(2,'0') + ':' + String(n%60).padStart(2,'0'); }

