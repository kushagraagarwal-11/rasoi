/* Rasoi - cooking helper for the cook (Aaj / Kal / Khatam / Sab khana) and the owner (#/malik).
   Static files only. Recipes, ingredients and rotations come from /data/*.json.
   What changes day to day (stock, swaps, "not cooked", notes, ticks) is ONE small state
   document: read from the backend if menu.json has backend_url, else kept on this phone. */
(function () {
  var app = document.getElementById('app');
  var D = { ing: {}, ingList: [], cats: [], rec: {}, recList: [], menu: null, rules: [] };
  var DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  var DAY_NAMES = ['Ravivaar', 'Somvaar', 'Mangalvaar', 'Budhvaar', 'Guruvaar', 'Shukravaar', 'Shanivaar'];
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var PROTEIN = { breast: 'Chicken breast', keema: 'Chicken keema', prawn: 'Prawn' };
  var CLIP = { breast: 'chicken', keema: 'keema', prawn: 'prawn' };     // audio file names

  /* ---------- helpers ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function getJSON(url) { return fetch(url, { cache: 'no-cache' }).then(function (r) { return r.json(); }); }
  function dayNum(iso) { return Math.round(Date.parse(iso + 'T00:00:00Z') / 86400000); }
  function isoOf(n) { return new Date(n * 86400000).toISOString().slice(0, 10); }
  // "Today" always follows India time, whatever the phone is set to.
  function indiaDay(offset) {
    var now = new Date(Date.now() + 5.5 * 3600 * 1000 + (offset || 0) * 86400 * 1000);
    var m = now.getUTCMonth(), d = now.getUTCDate(), w = now.getUTCDay();
    return { iso: now.toISOString().slice(0, 10), dow: DAYS[w], label: DAY_NAMES[w] + ', ' + d + ' ' + MONTHS[m] };
  }
  function indiaHM() { return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(11, 16); }   // "HH:MM"
  var peek = null;                             // set only when she taps "other shift dekho"; cleared on every page change
  function proteinOf(r) {
    var ids = r.ing.map(function (x) { return x[0]; });
    return ids.indexOf('prawn') >= 0 ? 'prawn' : ids.indexOf('chicken_keema') >= 0 ? 'keema' : ids.indexOf('chicken') >= 0 ? 'breast' : null;
  }
  function store(key, val) {
    try {
      if (val === undefined) return JSON.parse(localStorage.getItem(key));
      localStorage.setItem(key, JSON.stringify(val));
    } catch (e) { /* private mode: carry on without saving */ }
    return null;
  }

  /* ---------- state ----------
     { stock: [{id, protein, where: 'freezer'|'fridge', portions, added}],
       days:  { 'YYYY-MM-DD': { skip, thawed, meals: {meal: [recipe ids]}, note } },
       ticks: { 'YYYY-MM-DD': { 'shift|task': 1 } } }
     applyOp is the only way the owner changes it. tools/backend.gs holds a copy of applyOp. */
  var STATE = { stock: [], days: {}, ticks: {} }, SIM = {};
  function setState(s) {
    STATE = s || {}; STATE.stock = STATE.stock || []; STATE.days = STATE.days || {}; STATE.ticks = STATE.ticks || {};
    STATE.holidays = STATE.holidays || {};     // { 'YYYY-MM-DD': { k: 'full' | shift id, thawed } } = the cook's leave
    STATE.out = STATE.out || {};               // { ingredient id: 1 } = not in the house right now
    SIM = {};
  }
  function applyOp(st, op) {
    var d;
    function day() { st.days[op.date] = st.days[op.date] || {}; return st.days[op.date]; }
    if (op.type === 'skip') { d = day(); if (op.on) { d.skip = true; d.thawed = op.thawed !== false; } else { delete d.skip; delete d.thawed; } }
    else if (op.type === 'meal') {
      d = day(); d.meals = d.meals || {};
      // null = back to the plan; [] = nothing will be cooked for this meal (ordered in, eating out)
      if (op.dishes) { d.meals[op.meal] = op.dishes.slice(0, 4); d.thawed = op.thawed !== false; } else delete d.meals[op.meal];
    }
    else if (op.type === 'holiday') { st.holidays = st.holidays || {}; if (op.k) st.holidays[op.date] = { k: op.k, thawed: !!op.thawed }; else delete st.holidays[op.date]; }
    else if (op.type === 'note') { d = day(); if (op.text) d.note = String(op.text).slice(0, 200); else delete d.note; }
    else if (op.type === 'out') { st.out = st.out || {}; if (op.on) st.out[op.id] = 1; else delete st.out[op.id]; }
    else if (op.type === 'stock_add') st.stock.push({ id: op.id, protein: op.protein, where: op.where, portions: Math.max(1, Math.min(40, op.portions | 0)), added: op.added });
    else if (op.type === 'stock_del') st.stock = st.stock.filter(function (s) { return s.id !== op.id; });
    return st;
  }
  var BACKEND = '', PIN = store('rasoi_pin') || '';
  function post(req) {                         // text/plain keeps the browser from sending a preflight
    return fetch(BACKEND, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(req) })
      .then(function (r) { return r.json(); });
  }
  var ownerMsg = '';
  function ownerOp(op) {
    applyOp(STATE, op); setState(STATE); store('rasoi_state', STATE); ownerMsg = ''; render();
    if (!BACKEND) return;
    post({ a: 'owner', pin: PIN, op: op }).then(function (st) {
      if (st.error) { ownerMsg = st.error === 'pin' ? 'PIN galat hai. Badlav save nahi hua.' : 'Save nahi hua.'; return refresh(); }
      setState(st); store('rasoi_state', STATE); render();
    }).catch(function () { ownerMsg = 'Internet nahi hai. Badlav save nahi hua.'; render(); });
  }
  function setTick(date, key, on) {
    STATE.ticks[date] = STATE.ticks[date] || {};
    if (on) STATE.ticks[date][key] = 1; else delete STATE.ticks[date][key];
    store('rasoi_state', STATE);
    if (!BACKEND) return;
    var pend = store('rasoi_pending') || [];
    pend.push({ a: 'tick', date: date, id: key, on: on ? 1 : 0 });
    store('rasoi_pending', pend); flush();
  }
  // What the cook reports as missing also lands in the shared pantry list, so the owner page knows.
  function markOut(ids) {
    ids.forEach(function (id) { STATE.out[id] = 1; });
    store('rasoi_state', STATE);
    if (!BACKEND) return;
    var pend = store('rasoi_pending') || [];
    pend.push({ a: 'out', ids: ids });
    store('rasoi_pending', pend); flush();
  }
  var flushing = false;
  function flush() {                           // send ticks made while offline, oldest first
    var pend = store('rasoi_pending') || [];
    if (flushing || !pend.length || !BACKEND) return Promise.resolve();
    flushing = true;
    return post(pend[0]).then(function () {
      var p = store('rasoi_pending') || []; p.shift(); store('rasoi_pending', p);
      flushing = false; return flush();
    }).catch(function () { flushing = false; });
  }
  function refresh() {
    if (!BACKEND) return Promise.resolve();
    return flush().then(function () { return getJSON(BACKEND + '?a=state'); }).then(function (st) {
      if (!st || st.error) return;
      var before = JSON.stringify(STATE);
      setState(st); store('rasoi_state', STATE);
      if (JSON.stringify(STATE) !== before && !activeBtn) render();
    }).catch(function () { /* offline: keep showing the saved copy */ });
  }

  /* ---------- planner ----------
     Walks day by day from the first stock entry. Each cooked day uses one portion for the
     protein meal: something already in the fridge first (a carried-over thawed packet, then
     fresh stock), then the oldest frozen pack. The dish is the next one in that protein's
     rotation. "Not cooked", or a last-minute swap to a dish without that protein, uses no
     portion: the packet thawed for that day waits in the fridge and is used the next day. */
  function runSim(toIso) {
    var P = D.menu.plan || {}, pm = P.protein_meal || 'dinner', cnt = {}, carry = {};
    var stocks = STATE.stock.map(function (s) { return { id: s.id, protein: s.protein, where: s.where, added: s.added, total: s.portions, left: s.portions }; })
      .sort(function (a, b) { return a.added < b.added ? -1 : a.added > b.added ? 1 : 0; });
    var end = dayNum(toIso), start = stocks.length ? Math.min(dayNum(stocks[0].added), end) : end;
    function pick(pr, iso) {
      var k, i, s;
      for (k in carry) if (carry[k] > 0 && (!pr || pr === k)) return { kind: 'carry', protein: k };
      for (i = 0; i < stocks.length; i++) { s = stocks[i]; if (s.where === 'fridge' && s.left > 0 && s.added <= iso && (!pr || pr === s.protein)) return { kind: 'fridge', protein: s.protein, s: s }; }
      for (i = 0; i < stocks.length; i++) { s = stocks[i]; if (s.where !== 'fridge' && s.left > 0 && s.added <= iso && (!pr || pr === s.protein)) return { kind: 'freezer', protein: s.protein, s: s }; }
      return null;
    }
    function take(src) { if (src.kind === 'carry') carry[src.protein]--; else src.s.left--; }
    function keepThawed(wasThawed, iso) {      // the packet thawed for today stays in the fridge
      var src = pick(null, iso);
      if (src && src.kind === 'freezer' && wasThawed) { src.s.left--; carry[src.protein] = (carry[src.protein] || 0) + 1; }
    }
    function snapshot(iso) {
      var out = {};
      stocks.forEach(function (s) {
        if (s.added > iso || !s.left) return;
        out[s.protein] = out[s.protein] || { freezer: 0, fridge: 0 };
        out[s.protein][s.where === 'fridge' ? 'fridge' : 'freezer'] += s.left;
      });
      Object.keys(carry).forEach(function (k) { if (carry[k] > 0) { out[k] = out[k] || { freezer: 0, fridge: 0 }; out[k].fridge += carry[k]; } });
      return out;
    }
    for (var d = start; d <= end; d++) {
      var iso = isoOf(d), day = STATE.days[iso] || {}, src, want = null;
      // Which meals are not cooked today: owner said "not cooked" (whole day), or the cook is on leave (day or one visit).
      var hol = STATE.holidays[iso] || null, offAll = !!day.skip || !!(hol && hol.k === 'full'), off = {};
      (D.menu.shifts || []).forEach(function (sh) { if (offAll || (hol && hol.k === sh.id)) sh.meals.forEach(function (m) { off[m] = 1; }); });
      if (offAll) D.menu.meals.forEach(function (m) { off[m.id] = 1; });
      var rec = { meals: {}, note: day.note || '', skip: offAll, holiday: hol ? hol.k : null, off: off, from: null, protein: null, stock: snapshot(iso), changed: {} };
      Object.keys(P.other || {}).forEach(function (meal) { var l = P.other[meal]; if (l && l.length) rec.meals[meal] = l[d % l.length]; });
      var ov = day.meals && day.meals[pm];
      if (off[pm]) keepThawed(day.skip ? day.thawed !== false : !!(hol && hol.thawed), iso);
      else if (ov) {
        ov.forEach(function (id) { if (!want && D.rec[id]) want = proteinOf(D.rec[id]); });
        if (want) { src = pick(want, iso); if (src) { take(src); rec.from = src.kind; } rec.protein = want; }
        else keepThawed(day.thawed !== false, iso);
      } else {
        src = pick(null, iso);
        var rot = src ? (P.rotation || {})[src.protein] || [] : [];
        if (rot.length) {
          take(src); cnt[src.protein] = cnt[src.protein] || 0;
          rec.meals[pm] = rot[cnt[src.protein]++ % rot.length]; rec.from = src.kind; rec.protein = src.protein;
        }
      }
      Object.keys(day.meals || {}).forEach(function (meal) { rec.meals[meal] = day.meals[meal]; rec.changed[meal] = 1; });
      Object.keys(off).forEach(function (meal) { rec.meals[meal] = []; });
      rec.stocks = stocks.map(function (s) { return { id: s.id, protein: s.protein, where: s.where, added: s.added, total: s.total, left: s.left }; });
      SIM[iso] = rec;
    }
  }
  function dayPlan(iso) { if (!SIM[iso]) runSim(iso); return SIM[iso]; }
  function dishesOf(menu) {
    var ids = [];
    D.menu.meals.forEach(function (m) { (menu.meals[m.id] || []).forEach(function (id) { if (D.rec[id] && ids.indexOf(id) < 0) ids.push(id); }); });
    return ids;
  }
  function stockHTML(stock) {
    var keys = Object.keys(stock);
    if (!keys.length) return '<div class="pack low">🧊 Chicken ya prawn kuch nahi bacha. Naya mangwana hai.</div>';
    return keys.map(function (k) {
      var s = stock[k], n = s.freezer + s.fridge;
      return '<div class="pack' + (n <= 2 ? ' low' : '') + '">🧊 ' + esc(PROTEIN[k] || k) + ': ' +
        (s.freezer ? 'freezer mein ' + s.freezer + ' packet' : '') + (s.freezer && s.fridge ? ', ' : '') + (s.fridge ? 'fridge mein ' + s.fridge + ' packet' : '') +
        (n <= 2 ? '. Naya mangwana hai.' : '') + '</div>';
    }).join('');
  }

  /* ---------- audio ---------- */
  // gen changes every time a clip starts or audio is stopped, so a late
  // error from an old clip can never skip the clip that is playing now.
  var player = new Audio(), queue = [], activeBtn = null, gen = 0;
  function clearNow() { var now = document.querySelector('.step.now'); if (now) now.classList.remove('now'); }
  function stopAudio() {
    gen++; queue = []; player.pause();
    if (activeBtn) activeBtn.classList.remove('playing');
    activeBtn = null;
    clearNow();
  }
  function failed(my) { if (my === gen) playNext(); }
  function playNext() {
    clearNow();
    var item = queue.shift(), my = ++gen, p;
    if (!item) { if (activeBtn) activeBtn.classList.remove('playing'); activeBtn = null; return; }
    if (item.el) { item.el.classList.add('now'); item.el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    player.src = 'audio/' + item.src;
    p = player.play();
    if (p && p.catch) p.catch(function (e) { if (!e || e.name !== 'AbortError') failed(my); });
  }
  player.onended = playNext;
  player.onerror = function () { failed(gen); };
  // list = [{src, el?}] ; tapping the same button again stops it
  function play(list, btn) {
    var same = btn && btn === activeBtn;
    stopAudio();
    if (same) return;
    activeBtn = btn || null;
    if (btn) btn.classList.add('playing');
    queue = list.slice();
    playNext();
  }

  /* ---------- small view pieces ---------- */
  function pic(o) { return '<span class="pic">' + (o.img ? '<img src="img/' + esc(o.img) + '" alt="">' : esc(o.emoji || '🍽️')) + '</span>'; }
  function top(title, sub, ui, back) {
    return '<div class="top">' + (back ? '<a class="back" href="' + back + '">←</a>' : '') +
      '<h1>' + esc(title) + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</h1>' +
      (ui ? '<button class="spk" data-ui="' + ui + '" aria-label="Suno">🔊</button>' : '') + '</div>';
  }
  var TODAY = '';
  function tickBtn(key) {                       // key = 'shift|task'; only used on the Aaj screen
    if (!key) return '';
    var on = (STATE.ticks[TODAY] || {})[key];
    return '<button class="tick' + (on ? ' on' : '') + '" data-tick="' + esc(key) + '" aria-label="Ho gaya">✓</button>';
  }
  function dishCard(id, key) {
    var r = D.rec[id];
    var a = '<a class="dish" href="#/r/' + id + '">' + pic(r) + '<span><b>' + esc(r.name) + '</b><small>⏱ ' + esc(r.time || '') + '</small></span><span class="go">▶</span></a>';
    return key ? '<div class="row">' + tickBtn(key) + a + '</div>' : a;
  }
  function taskCard(t) {
    return '<div class="row">' + tickBtn(t.key) + '<div class="step prep"><p>' + esc(t.t) + (t.rec ? ' <a class="lnk" href="#/r/' + t.rec + '">Tareeka dekho ▶</a>' : '') +
      '</p><button class="spk" data-src="' + t.src + '">🔊</button></div></div>';
  }
  function tile(id, qty, pickable) {
    var g = D.ing[id]; if (!g) return '';
    return '<button class="tile' + (pickable && picked[id] ? ' miss' : '') + '" data-ing="' + id + '"' + (pickable ? ' data-pick="1"' : '') + '>' +
      pic(g) + '<b>' + esc(g.name) + '</b>' + (qty ? '<small>' + esc(qty) + '</small>' : '') + '</button>';
  }
  // rows = [[ingredient id, quantity]]; shown under group headings so similar things sit together
  function tilesByCat(rows, pickable) {
    var h = '', used = {};
    D.cats.forEach(function (c) {
      var part = rows.filter(function (x) { return D.ing[x[0]] && D.ing[x[0]].cat === c.id; });
      if (!part.length) return;
      part.forEach(function (x) { used[x[0]] = 1; });
      h += '<h3>' + c.emoji + ' ' + esc(c.name) + '</h3><div class="tiles">' + part.map(function (x) { return tile(x[0], x[1], pickable); }).join('') + '</div>';
    });
    var rest = rows.filter(function (x) { return D.ing[x[0]] && !used[x[0]]; });
    if (rest.length) h += '<div class="tiles">' + rest.map(function (x) { return tile(x[0], x[1], pickable); }).join('') + '</div>';
    return h;
  }
  function mealsHTML(menu) {
    var h = '';
    D.menu.meals.forEach(function (m) {
      var ids = (menu.meals[m.id] || []).filter(function (id) { return D.rec[id]; });
      if (ids.length) h += '<h2>' + m.emoji + ' ' + esc(m.name) + '</h2>' + ids.map(function (id) { return dishCard(id); }).join('');
    });
    return h;
  }

  /* ---------- shift tasks ----------
     The cook comes once per shift (morning: nashta + lunch, evening: dinner).
     Anything that needs a head start is shown in the shift BEFORE the one that cooks it:
       - recipe.prep (soak, marinate, cook rice ahead): the previous shift
       - a frozen packet: into the fridge the evening before, plus a morning check.
       - a packet already in the fridge (fresh, or carried over): the morning check only.
     "first" = needed later today, so do it first. "last" = for tomorrow, do before leaving. */
  var THAW = {
    breast: { thaw: 'Kal ke liye chicken ka 1 packet freezer se nikal kar fridge mein rakh do.', check: 'Shaam ke chicken ka packet fridge mein hona chahiye. Agar abhi freezer mein hai, to abhi nikal kar fridge mein rakh do.' },
    keema: { thaw: 'Kal ke liye keema ka 1 packet freezer se nikal kar fridge mein rakh do.', check: 'Shaam ke keema ka packet fridge mein hona chahiye. Agar abhi freezer mein hai, to abhi nikal kar fridge mein rakh do.' },
    prawn: { thaw: 'Kal ke liye prawn ka 1 packet freezer se nikal kar fridge mein rakh do.', check: 'Shaam ke prawn ka packet fridge mein hona chahiye. Agar abhi freezer mein hai, to abhi nikal kar fridge mein rakh do.' }
  };
  // base = which day's task lists to build (0 = today). Also returns "missed": prep that cannot
  // happen because the cook is on leave in that visit, or that is overdue - shown to the owner.
  function shiftTasks(base) {
    base = base || 0;
    var S = D.menu.shifts || [], last = S.length - 1, seen = {}, pm = (D.menu.plan || {}).protein_meal || 'dinner';
    var out = S.map(function () { return { first: [], last: [] }; }), missed = [], hm = indiaHM();
    function add(off, si, bucket, task) {
      if (off !== base || si < 0) return;            // only tasks that fall on the base day
      var k = si + bucket + task.key; if (seen[k]) return; seen[k] = 1;
      var d = indiaDay(off), land = dayPlan(d.iso), key = S[si].id + '|' + task.key;
      if (land.holiday === 'full' || land.holiday === S[si].id) {
        if (task.rec) missed.push({ t: task.t, why: 'off', when: d.label + ', ' + S[si].name });
        return;
      }
      if (task.rec && off === 0 && S[si].until && hm >= S[si].until && !(STATE.ticks[d.iso] || {})[key])
        missed.push({ t: task.t, why: 'late', when: S[si].name });
      task.key = key;
      out[si][bucket].push(task);
    }
    [base, base + 1].forEach(function (off) {         // the base day's menu and the next day's
      var menu = dayPlan(indiaDay(off).iso), bucket = off === base ? 'first' : 'last';
      S.forEach(function (sh, si) {
        var pOff = si > 0 ? off : off - 1, pSi = si > 0 ? si - 1 : last;   // the shift before this one
        sh.meals.forEach(function (meal) {
          (menu.meals[meal] || []).forEach(function (id) {
            var r = D.rec[id]; if (!r) return;
            (r.prep || []).forEach(function (p, n) { add(pOff, pSi, bucket, { key: 'p:' + id + ':' + (n + 1), t: p.t, src: 'r/' + id + '_prep' + (n + 1) + '.mp3', rec: id }); });
            var pr = proteinOf(r); if (!pr) return;
            var frozen = meal === pm ? menu.from === 'freezer' : true;       // planner knows where the protein meal's packet is
            if (frozen) add(off - 1, last, 'last', { key: 't:' + pr, t: THAW[pr].thaw, src: 'ui/thaw_' + CLIP[pr] + '.mp3' });
            if (si === last && last > 0) add(off, 0, 'first', { key: 'c:' + pr, t: THAW[pr].check, src: 'ui/check_' + CLIP[pr] + '.mp3' });
          });
        });
      });
    });
    // fridge checks come before marinating: frozen chicken cannot be marinated
    out.forEach(function (o) { o.first.sort(function (a, b) { return (a.rec ? 1 : 0) - (b.rec ? 1 : 0); }); });
    return { shifts: out, missed: missed };
  }

  var QUEUES = {};
  function shiftHTML(si, menu, tasks, isNow) {
    var S = D.menu.shifts, sh = S[si], T = tasks[si], q = [], body = '', dishes = '', dq = [];
    if (T.first.length) {
      body += '<h3>⏰ Sabse pehle (isme time lagta hai)</h3>' + T.first.map(taskCard).join('');
      q.push({ src: 'ui/pehle.mp3' }); T.first.forEach(function (t) { q.push({ src: t.src }); });
    }
    sh.meals.forEach(function (mid) {
      var m = D.menu.meals.filter(function (x) { return x.id === mid; })[0] || { name: mid, emoji: '' };
      var ids = (menu.meals[mid] || []).filter(function (id) { return D.rec[id]; });
      if (!ids.length) return;
      dishes += '<h3>' + m.emoji + ' ' + esc(m.name) + '</h3>' + ids.map(function (id) { return dishCard(id, sh.id + '|d:' + id); }).join('');
      ids.forEach(function (id) { dq.push({ src: 'r/' + id + '_name.mp3' }); });
    });
    var onLeave = menu.holiday === 'full' || menu.holiday === sh.id;
    var nothing = sh.meals.every(function (m) { return menu.off[m] || (menu.changed[m] && !(menu.meals[m] || []).length); });
    if (onLeave) { QUEUES[sh.id] = []; return '<section class="shift now"><div class="shead"><h2>' + sh.emoji + ' ' + esc(sh.name) + '</h2></div><div class="empty">Is time aapki chhutti hai.</div></section>'; }
    if (nothing) body += '<div class="empty">Is time khana nahi banana hai.</div>';
    else if (dishes) { body += dishes; q.push({ src: 'ui/banana.mp3' }); q = q.concat(dq); }
    else body += '<div class="empty">Is time ka khana abhi tay nahi hua.<br>Didi se pooch lo.</div>';
    if (!nothing) (sh.after || []).forEach(function (a, n) {
      if (!n) { body += '<h3>📦 Banane ke baad</h3>'; q.push({ src: 'ui/baad.mp3' }); }
      var t = { key: sh.id + '|a:' + (n + 1), t: a.t, src: 'shift/' + sh.id + '_' + (n + 1) + '.mp3' };
      body += taskCard(t); q.push({ src: t.src });
    });
    var isLast = si === S.length - 1;
    if (T.last.length || isLast) {
      body += '<h3>🚪 Jaane se pehle (kal ke liye)</h3>' + T.last.map(taskCard).join('');
      q.push({ src: 'ui/jaane.mp3' }); T.last.forEach(function (t) { q.push({ src: t.src }); });
      if (isLast) {
        body += '<div class="row">' + tickBtn(sh.id + '|k') + '<a class="dish" href="#/kal"><span class="pic">🧺</span><span><b>Kal ka saaman dekh lo</b><small>Jo nahi hai woh bata do</small></span><span class="go">▶</span></a></div>';
        q.push({ src: 'ui/kal_saaman.mp3' });
      }
    }
    QUEUES[sh.id] = q;
    return '<section class="shift' + (isNow ? ' now' : '') + '"><div class="shead"><h2>' + sh.emoji + ' ' + esc(sh.name) +
      (isNow ? ' <span class="badge">ABHI</span>' : '') + '</h2><button class="spk" data-q="' + sh.id + '" aria-label="Suno">🔊</button></div>' + body + '</section>';
  }

  /* ---------- "nahi hai" picking + WhatsApp ---------- */
  var picked = {}, sendTitle = '';
  function sendBar() {
    var n = Object.keys(picked).length;
    return '<button class="big send" id="send"' + (n ? '' : ' disabled') + '>📲 WhatsApp par bhejo' + (n ? ' (' + n + ')' : '') + '</button>';
  }
  function sendWhatsApp() {
    var ids = Object.keys(picked); if (!ids.length) return;
    var lines = ids.map(function (id) { var g = D.ing[id]; return '• ' + g.name + (g.link ? ' - ' + g.link : ''); });
    var msg = sendTitle + '\n' + lines.join('\n'); // no emoji: WhatsApp links garble them
    markOut(ids);
    // No phone number here: WhatsApp opens and she picks the family group.
    location.href = 'https://wa.me/?text=' + encodeURIComponent(msg);
  }

  /* ---------- cook's screens ---------- */
  function vAaj() {
    var day = indiaDay(0), menu = dayPlan(day.iso), S = D.menu.shifts || [], h;
    TODAY = day.iso;
    h = top('Aaj ka kaam', day.label, 'aaj') + (menu.note ? '<div class="note">📝 ' + esc(menu.note) + '</div>' : '');
    // She never has to choose: the clock picks the visit. A shift shows until its "until" time.
    var tasks = shiftTasks(0).shifts, now = S.length - 1, hm = indiaHM(), i;
    for (i = 0; i < S.length; i++) if (S[i].until && hm < S[i].until) { now = i; break; }
    if (peek !== null && S[peek]) now = peek;
    h += shiftHTML(now, menu, tasks, true);
    if (S.length > 1) {
      var other = (now + 1) % S.length;
      h += '<p class="src"><button class="linkbtn" data-peek="' + other + '">' + esc(S[other].name) + ' dekho</button></p>';
    }
    return h + stockHTML(menu.stock) +
      (D.rules.length ? '<h2>📌 Hamesha yaad rakho</h2>' + D.rules.map(function (r, i) {
        return '<div class="step prep"><p>' + esc(r.t) + '</p><button class="spk" data-src="rule/' + (i + 1) + '.mp3">🔊</button></div>';
      }).join('') : '') + '<p class="src"><a href="#/malik">Malik ke liye</a></p>';
  }

  function vKal() {
    var day = indiaDay(1), menu = dayPlan(day.iso), ids = dishesOf(menu), need = [], h;
    sendTitle = 'Kal (' + day.label + ') ke liye yeh saaman NAHI hai:';
    h = top('Kal kya banana hai', day.label, 'kal') + (menu.note ? '<div class="note">📝 ' + esc(menu.note) + '</div>' : '');
    if (!ids.length) return h + '<div class="empty">' + (menu.skip ? 'Kal khana nahi banana hai.' : 'Kal ka khana abhi tay nahi hua.') + '</div>';
    h += mealsHTML(menu);
    ids.forEach(function (id) { D.rec[id].ing.forEach(function (x) { if (need.indexOf(x[0]) < 0) need.push(x[0]); }); });
    h += '<h2>🧺 Kal ka saaman - jo nahi hai use dabao</h2>' + tilesByCat(need.map(function (id) { return [id, '']; }), true);
    return h + sendBar();
  }

  function vKhatam() {
    sendTitle = 'Yeh saaman KHATAM ho gaya / hone wala hai:';
    return top('Kya khatam hai', 'Jo khatam hai use dabao', 'khatam') +
      tilesByCat(D.ingList.filter(function (g) { return g.staple; }).map(function (g) { return [g.id, '']; }), true) + sendBar();
  }

  function vSab() {
    return top('Sab khana', '', 'sab') + D.recList.map(function (r) { return dishCard(r.id); }).join('');
  }

  function vRecipe(id) {
    var r = D.rec[id]; if (!r) return vSab();
    return top(r.name, '⏱ ' + (r.time || ''), '', 'javascript:history.back()') +
      '<button class="big" id="all" data-rec="' + id + '">🔊 Poora tareeka suno</button>' +
      '<h2>🧺 Saaman (dabao to naam sunai dega)</h2>' + tilesByCat(r.ing, false) +
      '<h2>👩‍🍳 Kaise banana hai</h2>' + r.steps.map(function (s, i) {
        return '<div class="step" id="s' + (i + 1) + '"><span class="n">' + (i + 1) + '</span><p>' + esc(s.t) + '</p><button class="spk" data-src="r/' + id + '_' + (i + 1) + '.mp3">🔊</button></div>';
      }).join('') +
      (r.src ? '<p class="src">Tareeka: <a href="' + esc(r.src.url) + '" target="_blank" rel="noopener">' + esc(r.src.name) + '</a> (2 log aur kam tel ke liye badla hua)</p>' : '');
  }

  /* ---------- owner's screen (#/malik) ---------- */
  var O = { edit: null, sel: [], add: { protein: 'breast', where: 'freezer', portions: 8 } };
  function chips(name, opts, cur) {
    return '<div class="chips">' + opts.map(function (o) {
      return '<button class="chip' + (String(o[0]) === String(cur) ? ' on' : '') + '" data-set="' + name + '" data-val="' + esc(o[0]) + '">' + esc(o[1]) + '</button>';
    }).join('') + '</div>';
  }
  function ownerDay(off, title) {
    var d = indiaDay(off), p = dayPlan(d.iso), raw = STATE.days[d.iso] || {}, h;
    h = '<section class="shift now"><div class="shead"><h2>' + esc(title) + ' <small>' + esc(d.label) + '</small></h2></div>';
    if (p.skip) h += '<div class="empty">' + (p.holiday ? 'Cook ki chhutti hai.' : 'Is din khana nahi banega.') + '</div>';
    else D.menu.meals.forEach(function (m) {
      var names = (p.meals[m.id] || []).map(function (id) { return D.rec[id] ? D.rec[id].name : id; }).join(' + ') ||
        (p.off[m.id] ? 'Chhutti' : p.changed[m.id] ? 'Kuch nahi banega' : '—');
      h += '<div class="orow"><span><b>' + m.emoji + ' ' + esc(m.name) + '</b><br>' + esc(names) + (p.changed[m.id] ? ' <em>(badla hua)</em>' : '') + '</span>' +
        '<span>' + (p.changed[m.id] ? '<button class="mini" data-o="unmeal" data-date="' + d.iso + '" data-meal="' + m.id + '">Wapas</button> ' : '') +
        '<button class="mini" data-o="edit" data-date="' + d.iso + '" data-meal="' + m.id + '">Badlo</button></span></div>';
    });
    if (!p.holiday || p.holiday !== 'full') h += '<button class="mini wide' + (raw.skip ? ' on' : '') + '" data-o="skip" data-date="' + d.iso + '" data-on="' + (raw.skip ? 0 : 1) + '">' +
      (raw.skip ? '↩ Khana banega (wapas karo)' : (off < 0 ? '✖ Is din kuch nahi bana tha' : off === 0 ? '✖ Aaj kuch nahi bana / banega' : '✖ Kal kuch nahi banega')) + '</button>';
    if (off >= 0) h += '<div class="orow"><input id="note' + off + '" maxlength="200" placeholder="Note, jaise: mirch kam" value="' + esc(raw.note || '') + '">' +
      '<button class="mini" data-o="note" data-date="' + d.iso + '" data-in="note' + off + '">Save</button></div>';
    return h + '</section>';
  }
  function ownerTicks() {
    var day = indiaDay(0), S = D.menu.shifts || [], tasks, h = '';
    TODAY = day.iso; tasks = shiftTasks(0).shifts;
    var menu = dayPlan(day.iso), ticks = STATE.ticks[day.iso] || {};
    S.forEach(function (sh, si) {
      var rows = [];
      tasks[si].first.forEach(function (t) { rows.push([t.key, t.t]); });
      sh.meals.forEach(function (mid) { (menu.meals[mid] || []).forEach(function (id) { if (D.rec[id]) rows.push([sh.id + '|d:' + id, D.rec[id].name]); }); });
      (sh.after || []).forEach(function (a, n) { rows.push([sh.id + '|a:' + (n + 1), a.t]); });
      tasks[si].last.forEach(function (t) { rows.push([t.key, t.t]); });
      h += '<h3>' + sh.emoji + ' ' + esc(sh.name) + '</h3>' + rows.map(function (r) {
        return '<div class="orow"><span>' + (ticks[r[0]] ? '✅' : '⬜') + ' ' + esc(r[1]) + '</span></div>';
      }).join('');
    });
    return h;
  }
  /* Pantry: which recipes can be cooked with what is in the house.
     An ingredient marked "chaho to" (optional) never blocks a dish. Chicken, keema and prawn
     come from the stock list, not from the pantry marks. */
  var PROTEIN_ING = { breast: 'chicken', keema: 'chicken_keema', prawn: 'prawn' };
  function missingFor(r, stock) {
    var m = r.ing.filter(function (x) { return x[1].indexOf('chaho to') < 0 && STATE.out[x[0]] && !/^(chicken|chicken_keema|prawn)$/.test(x[0]); })
      .map(function (x) { return x[0]; });
    var pr = proteinOf(r);
    if (pr && !stock[pr]) m.push(PROTEIN_ING[pr]);
    return m;
  }
  function ingName(id) { return D.ing[id] ? D.ing[id].name : id; }
  function pantryHTML() {
    var stock = dayPlan(indiaDay(0).iso).stock, can = [], one = {}, more = 0, outIds = Object.keys(STATE.out), h;
    D.recList.forEach(function (r) {
      var m = missingFor(r, stock);
      if (!m.length) can.push(r.name); else if (m.length === 1) (one[m[0]] = one[m[0]] || []).push(r.name); else more++;
    });
    h = '<h2>🧺 Pantry: what can we cook</h2>';
    if (O.pantry) {
      h += '<p class="hint">Tap everything that is NOT in the house right now. Tap again to undo.</p>';
      D.cats.forEach(function (c) {
        var items = D.ingList.filter(function (g) { return g.cat === c.id && !/^(chicken|chicken_keema|prawn)$/.test(g.id); });
        if (items.length) h += '<h3>' + c.emoji + ' ' + esc(c.name) + '</h3><div class="chips">' + items.map(function (g) {
          return '<button class="chip' + (STATE.out[g.id] ? ' on' : '') + '" data-o="out" data-id="' + g.id + '" data-on="' + (STATE.out[g.id] ? 0 : 1) + '">' + esc(g.name) + '</button>';
        }).join('') + '</div>';
      });
      return h + '<button class="mini wide on" data-o="pantry">Done</button>';
    }
    h += '<p class="hint">Not in the house now (tap one when it arrives):</p><div class="chips">' +
      (outIds.map(function (id) { return '<button class="chip on" data-o="out" data-id="' + esc(id) + '" data-on="0">' + esc(ingName(id)) + ' ✕</button>'; }).join('') || '<span class="hint">Nothing marked.</span>') +
      '</div><button class="mini wide" data-o="pantry">Mark items that are not available</button>';
    h += '<div class="orow"><span><b>Can cook now: ' + can.length + ' of ' + D.recList.length + '</b><br>' + esc(can.join(', ') || 'Nothing') + '</span></div>';
    Object.keys(one).sort(function (a, b) { return one[b].length - one[a].length; }).forEach(function (id) {
      h += '<div class="orow"><span><b>Order ' + esc(ingName(id)) + '</b> and you can also make: ' + esc(one[id].join(', ')) + '</span></div>';
    });
    if (more) h += '<p class="hint">' + more + ' more dishes need two or more missing items.</p>';
    return h;
  }
  function planGaps() {                          // planned dishes for today and tomorrow that need something not in the house
    var h = '';
    [0, 1].forEach(function (off) {
      var d = indiaDay(off), p = dayPlan(d.iso);
      dishesOf(p).forEach(function (id) {
        var m = missingFor(D.rec[id], p.stock).filter(function (x) { return !/^(chicken|chicken_keema|prawn)$/.test(x); });
        if (m.length) h += '<div class="pack low">⚠ ' + (off ? 'Tomorrow' : 'Today') + ': ' + esc(D.rec[id].name) + ' needs ' + esc(m.map(ingName).join(', ')) + ', marked as not available.</div>';
      });
    });
    return h;
  }

  // Leave tracker: tap a date to cycle  kaam par -> poore din chhutti -> sirf subah -> sirf shaam -> kaam par.
  function holidayHTML() {
    var S = D.menu.shifts || [], today = indiaDay(0).iso, month = today.slice(0, 7), total = 0, h;
    Object.keys(STATE.holidays).forEach(function (iso) { if (iso.slice(0, 7) === month) total += STATE.holidays[iso].k === 'full' ? 1 : 0.5; });
    h = '<h2>🏖 Cook ki chhutti</h2><p class="hint">Tareekh dabao: poora din → sirf subah → sirf shaam → hatao. Is mahine: <b>' + total + ' din</b></p><div class="chips">';
    for (var off = -7; off <= 21; off++) {
      var d = indiaDay(off), cur = (STATE.holidays[d.iso] || {}).k || '', label = d.label.split(', ')[1], tag = '';
      if (cur === 'full') tag = ' · poora din'; else S.forEach(function (sh) { if (cur === sh.id) tag = ' · ' + sh.id; });
      h += '<button class="chip' + (cur ? ' on' : '') + (off === 0 ? ' today' : '') + '" data-o="holiday" data-date="' + d.iso + '" data-cur="' + esc(cur) + '">' + esc(label + tag) + '</button>';
    }
    return h + '</div>';
  }
  function vMalik() {
    var today = indiaDay(0), p = dayPlan(today.iso), h;
    h = top('Malik', BACKEND ? 'Dono phone par dikhega' : 'Abhi sirf is phone par (backend nahi juda)', '', '#/');
    if (ownerMsg) h += '<div class="pack low">' + esc(ownerMsg) + '</div>';
    if (BACKEND) h += '<div class="orow"><input id="pin" type="password" inputmode="numeric" placeholder="PIN" value="' + esc(PIN) + '"><button class="mini" data-o="pin">PIN save</button></div>';
    if (O.edit) {                                 // dish picker for one meal
      var m = D.menu.meals.filter(function (x) { return x.id === O.edit.meal; })[0];
      h += '<h2>' + esc(m.name) + ' mein kya banega? (4 tak chuno)</h2>' +
        '<p class="hint">⏰ = pehle se taiyaari chahiye (bhigona, marinate, ya freezer se nikalna)</p><div class="chips">' + D.recList.map(function (r) {
          return '<button class="chip' + (O.sel.indexOf(r.id) >= 0 ? ' on' : '') + '" data-o="pickdish" data-id="' + r.id + '">' +
            esc(r.emoji + ' ' + r.name) + ((r.prep && r.prep.length) || proteinOf(r) ? ' ⏰' : '') + '</button>';
        }).join('') + '</div><div class="orow"><button class="mini" data-o="cancel">Cancel</button>' +
        '<button class="mini" data-o="nomeal">Kuch nahi banega (bahar se aayega)</button><button class="mini on" data-o="savemeal">Save (' + O.sel.length + ')</button></div>';
      return h;
    }
    // Prep that will not happen: she is on leave in that visit, or it is overdue and not ticked.
    shiftTasks(0).missed.concat(shiftTasks(1).missed).forEach(function (w) {
      h += '<div class="pack low">⚠ ' + (w.why === 'off' ? esc(w.when) + ' mein chhutti hai, isliye yeh kaam nahi ho payega: ' : esc(w.when) + ' mein yeh kaam hona tha, tick nahi hua: ') +
        esc(w.t) + ' Dish badal do ya khud kar do.</div>';
    });
    h += planGaps();
    if (O.pantry) return h + pantryHTML();
    h += ownerDay(0, 'Aaj') + ownerDay(1, 'Kal') + ownerDay(-1, 'Beeta kal') + pantryHTML() + holidayHTML();
    h += '<h2>🛒 Saaman aaya</h2>' + chips('protein', [['breast', 'Chicken breast'], ['keema', 'Keema'], ['prawn', 'Prawn']], O.add.protein) +
      chips('where', [['freezer', 'Freezer mein rakha'], ['fridge', 'Fridge mein hai (1-2 din mein banana hai)']], O.add.where) +
      chips('portions', [[1, '250 g'], [2, '500 g'], [4, '1 kg'], [8, '2 kg']], O.add.portions) +
      '<button class="mini wide on" data-o="addstock">Jod do</button>';
    h += '<h2>🧊 Abhi kya rakha hai</h2>' + (p.stocks.filter(function (s) { return s.left > 0; }).map(function (s) {
      return '<div class="orow"><span>' + esc(PROTEIN[s.protein] || s.protein) + ' · ' + (s.where === 'fridge' ? 'fridge' : 'freezer') + ' · ' + s.left + ' packet bache (' + esc(s.added) + ')</span>' +
        '<button class="mini" data-o="delstock" data-id="' + esc(s.id) + '">Hatao</button></div>';
    }).join('') || '<div class="empty">Kuch nahi.</div>');
    return h + '<h2>✅ Aaj usne kya kiya</h2>' + ownerTicks();
  }
  function ownerClick(t) {
    var o = t.dataset.o, date = t.dataset.date, today = indiaDay(0).iso;
    if (o === 'pin') { PIN = document.getElementById('pin').value.trim(); store('rasoi_pin', PIN); ownerMsg = 'PIN save ho gaya.'; return render(); }
    if (o === 'skip') return ownerOp({ type: 'skip', date: date, on: t.dataset.on === '1', thawed: date <= today });
    if (o === 'note') return ownerOp({ type: 'note', date: date, text: document.getElementById(t.dataset.in).value.trim() });
    if (o === 'unmeal') return ownerOp({ type: 'meal', date: date, meal: t.dataset.meal, dishes: null });
    if (o === 'edit') { O.edit = { date: date, meal: t.dataset.meal }; O.sel = (dayPlan(date).meals[t.dataset.meal] || []).slice(); return render(); }
    if (o === 'pickdish') { var i = O.sel.indexOf(t.dataset.id); if (i >= 0) O.sel.splice(i, 1); else if (O.sel.length < 4) O.sel.push(t.dataset.id); return render(); }
    if (o === 'cancel') { O.edit = null; return render(); }
    if (o === 'pantry') { O.pantry = !O.pantry; render(); return window.scrollTo(0, 0); }
    if (o === 'out') return ownerOp({ type: 'out', id: t.dataset.id, on: t.dataset.on === '1' });
    if (o === 'nomeal') { var e0 = O.edit; O.edit = null; return ownerOp({ type: 'meal', date: e0.date, meal: e0.meal, dishes: [], thawed: e0.date <= today }); }
    if (o === 'holiday') {
      var cycle = [''].concat(['full'], (D.menu.shifts || []).map(function (sh) { return sh.id; })), next = cycle[(cycle.indexOf(t.dataset.cur) + 1) % cycle.length];
      return ownerOp({ type: 'holiday', date: date, k: next || null, thawed: date <= today });
    }
    if (o === 'savemeal') { var e = O.edit; O.edit = null; return ownerOp({ type: 'meal', date: e.date, meal: e.meal, dishes: O.sel, thawed: e.date <= today }); }
    if (o === 'addstock') return ownerOp({ type: 'stock_add', id: 's' + Date.now().toString(36), protein: O.add.protein, where: O.add.where, portions: +O.add.portions, added: today });
    if (o === 'delstock') return ownerOp({ type: 'stock_del', id: t.dataset.id });
  }

  /* ---------- router + events ---------- */
  function render() {
    stopAudio();
    var h = location.hash.replace(/^#\/?/, ''), tab = 'aaj', html;
    if (h === 'kal') { tab = 'kal'; picked = {}; html = vKal(); }
    else if (h === 'khatam') { tab = 'khatam'; picked = {}; html = vKhatam(); }
    else if (h === 'sab') { tab = 'sab'; html = vSab(); }
    else if (h === 'malik') { tab = ''; html = vMalik(); }
    else if (h.indexOf('r/') === 0) { tab = ''; html = vRecipe(h.slice(2)); }
    else html = vAaj();
    app.innerHTML = html;
    [].forEach.call(document.querySelectorAll('#nav a'), function (a) { a.classList.toggle('on', a.dataset.tab === tab); });
  }
  function go() { O.edit = null; O.pantry = false; peek = null; render(); window.scrollTo(0, 0); }

  app.addEventListener('click', function (e) {
    var t = e.target.closest('button'); if (!t) return;
    if (t.dataset.tick) {
      var on = !t.classList.contains('on');
      t.classList.toggle('on', on);
      return setTick(TODAY, t.dataset.tick, on);
    }
    if (t.dataset.peek) { peek = +t.dataset.peek; render(); return window.scrollTo(0, 0); }
    if (t.dataset.o) return ownerClick(t);
    if (t.dataset.set) { O.add[t.dataset.set] = t.dataset.val; return render(); }
    if (t.id === 'send') return sendWhatsApp();
    if (t.id === 'all') {
      var id = t.dataset.rec;
      return play(D.rec[id].steps.map(function (s, i) { return { src: 'r/' + id + '_' + (i + 1) + '.mp3', el: document.getElementById('s' + (i + 1)) }; }), t);
    }
    if (t.dataset.q) return play(QUEUES[t.dataset.q] || [], t);
    if (t.dataset.ui) return play([{ src: 'ui/' + t.dataset.ui + '.mp3' }], t);
    if (t.dataset.src) return play([{ src: t.dataset.src }], t);
    if (t.dataset.ing) {
      var g = t.dataset.ing;
      if (t.dataset.pick) {
        if (picked[g]) delete picked[g]; else picked[g] = 1;
        t.classList.toggle('miss', !!picked[g]);
        var old = document.getElementById('send'); if (old) old.outerHTML = sendBar();
      }
      play([{ src: 'i/' + g + '.mp3' }]);
    }
  });
  window.addEventListener('hashchange', go);

  /* ---------- load ---------- */
  Promise.all([getJSON('data/ingredients.json'), getJSON('data/recipes.json'), getJSON('data/menu.json'), getJSON('data/rules.json')]).then(function (a) {
    D.cats = a[0].cats || [];
    D.ingList = a[0].items; D.ingList.forEach(function (g) { D.ing[g.id] = g; });
    D.recList = a[1].items; D.recList.forEach(function (r) { D.rec[r.id] = r; });
    D.menu = a[2]; D.rules = a[3].items || [];
    BACKEND = D.menu.backend_url || '';
    setState(store('rasoi_state') || JSON.parse(JSON.stringify(D.menu.state || {})));
    go();
    refresh();
  }).catch(function () {
    app.innerHTML = '<div class="empty">Kuch gadbad hai. Page dobara kholo.</div>';
  });
})();
