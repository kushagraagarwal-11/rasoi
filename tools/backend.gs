/**
 * Rasoi backend: one small state document shared by the cook's phone and the owner's phone.
 * Runs free as a Google Apps Script web app in the owner's personal Google account.
 *
 * Setup (once): see tools/BACKEND_SETUP.md
 *   Script property PIN = the owner's secret PIN (owner changes are refused without it).
 *
 * GET  ?a=state                         -> the state
 * POST {a:'tick', date, id, on}         -> cook ticks a task (no PIN; only today/yesterday, known id shape)
 * POST {a:'owner', pin, op}             -> owner change (PIN checked here, never stored in the site)
 */
var KEEP_DAYS = 60, KEEP_HOLIDAYS = 400;

function doGet() { return out(load()); }

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var req = JSON.parse(e.postData.contents), st = load();
    if (req.a === 'tick') {
      var today = isoDay(0), yest = isoDay(-1);
      if ((req.date !== today && req.date !== yest) || !/^[a-z0-9_:|]{1,60}$/.test(String(req.id))) return out({ error: 'bad' });
      st.ticks[req.date] = st.ticks[req.date] || {};
      if (req.on) { if (Object.keys(st.ticks[req.date]).length < 80) st.ticks[req.date][req.id] = 1; }
      else delete st.ticks[req.date][req.id];
    } else if (req.a === 'out') {                 // cook reports missing items (can only add; the owner clears them)
      if (!Array.isArray(req.ids) || req.ids.length > 100 || !req.ids.every(function (i) { return /^[a-z0-9_]{1,40}$/.test(String(i)); })) return out({ error: 'bad' });
      req.ids.forEach(function (i) { if (Object.keys(st.out).length < 200) st.out[i] = 1; });
    } else if (req.a === 'owner') {
      var pin = PropertiesService.getScriptProperties().getProperty('PIN');
      if (!pin || String(req.pin) !== pin) return out({ error: 'pin' });
      if (!req.op || !okOp(req.op)) return out({ error: 'bad' });
      applyOp(st, req.op);
    } else return out({ error: 'bad' });
    prune(st);
    PropertiesService.getScriptProperties().setProperty('STATE', JSON.stringify(st));
    return out(st);
  } catch (err) {
    return out({ error: 'bad' });
  } finally {
    lock.releaseLock();
  }
}

function load() {
  var raw = PropertiesService.getScriptProperties().getProperty('STATE'), st = raw ? JSON.parse(raw) : {};
  st.stock = st.stock || []; st.days = st.days || {}; st.ticks = st.ticks || {}; st.holidays = st.holidays || {}; st.out = st.out || {};
  return st;
}
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function isoDay(offset) { return new Date(Date.now() + 5.5 * 3600 * 1000 + offset * 86400 * 1000).toISOString().slice(0, 10); }  // India date

function okOp(op) {
  var isDate = /^\d{4}-\d{2}-\d{2}$/, word = /^[a-z0-9_]{1,40}$/;
  if (['skip', 'meal', 'note', 'holiday', 'people', 'fb'].indexOf(op.type) >= 0 && !isDate.test(String(op.date))) return false;
  if (op.type === 'meal') return word.test(String(op.meal)) && (op.dishes === null || (Array.isArray(op.dishes) && op.dishes.every(function (d) { return word.test(String(d)); })));
  if (op.type === 'holiday') return op.k === null || word.test(String(op.k));
  if (op.type === 'stock_add') return word.test(String(op.protein)) && word.test(String(op.where)) && word.test(String(op.id)) && isDate.test(String(op.added));
  if (op.type === 'stock_del' || op.type === 'out') return word.test(String(op.id));
  if (op.type === 'stock_adj') return word.test(String(op.id)) && Math.abs(op.delta | 0) <= 40;
  if (op.type === 'fb') return word.test(String(op.rec));
  if (op.type === 'people') return (op.n | 0) >= 1 && (op.n | 0) <= 8;
  return op.type === 'skip' || op.type === 'note';
}

// Same function as applyOp in docs/app.js. Keep the two in step.
function applyOp(st, op) {
  var d;
  function day() { st.days[op.date] = st.days[op.date] || {}; return st.days[op.date]; }
  if (op.type === 'skip') { d = day(); if (op.on) { d.skip = true; d.thawed = op.thawed !== false; } else { delete d.skip; delete d.thawed; } }
  else if (op.type === 'meal') {
    d = day(); d.meals = d.meals || {};
    if (op.dishes) { d.meals[op.meal] = op.dishes.slice(0, 4); d.thawed = op.thawed !== false; } else delete d.meals[op.meal];
  }
  else if (op.type === 'holiday') { st.holidays = st.holidays || {}; if (op.k) st.holidays[op.date] = { k: op.k, thawed: !!op.thawed }; else delete st.holidays[op.date]; }
  else if (op.type === 'note') { d = day(); if (op.text) d.note = String(op.text).slice(0, 200); else delete d.note; }
  else if (op.type === 'out') { st.out = st.out || {}; if (op.on) st.out[op.id] = 1; else delete st.out[op.id]; }
  else if (op.type === 'stock_add') st.stock.push({ id: op.id, protein: op.protein, where: op.where, portions: Math.max(1, Math.min(40, op.portions | 0)), added: op.added });
  else if (op.type === 'stock_del') st.stock = st.stock.filter(function (s) { return s.id !== op.id; });
  else if (op.type === 'stock_adj') st.stock.forEach(function (s) { if (s.id === op.id) s.portions = Math.max(0, Math.min(40, (s.portions | 0) + (op.delta | 0))); });
  else if (op.type === 'people') { d = day(); if (op.n && +op.n !== 2) d.n = Math.max(1, Math.min(8, op.n | 0)); else delete d.n; }
  else if (op.type === 'fb') { st.fb = st.fb || {}; if (op.good || op.text) st.fb[op.rec] = { good: !!op.good, text: String(op.text || '').slice(0, 200), date: op.date }; else delete st.fb[op.rec]; }
  return st;
}

// Keep the document small: recent days and ticks only; holidays for about a year.
function prune(st) {
  var cutDays = isoDay(-KEEP_DAYS), cutTicks = isoDay(-3), cutHol = isoDay(-KEEP_HOLIDAYS);
  Object.keys(st.days).forEach(function (k) { if (k < cutDays || !Object.keys(st.days[k]).length) delete st.days[k]; });
  Object.keys(st.ticks).forEach(function (k) { if (k < cutTicks) delete st.ticks[k]; });
  Object.keys(st.holidays).forEach(function (k) { if (k < cutHol) delete st.holidays[k]; });
  st.stock = st.stock.filter(function (s) { return s.added >= cutDays; }).slice(-30);
}
