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
      if (st.error) { ownerMsg = st.error === 'pin' ? 'Wrong PIN. Change not saved.' : 'Could not save.'; return refresh(); }
      setState(st); store('rasoi_state', STATE); render();
    }).catch(function () { ownerMsg = 'No internet. Change not saved.'; render(); });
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
    if (!keys.length) return '<div class="pack low">' + ic('alert') + '<span>Chicken ya prawn kuch nahi bacha. Naya mangwana hai.</span></div>';
    return keys.map(function (k) {
      var s = stock[k], n = s.freezer + s.fridge;
      return '<div class="pack' + (n <= 2 ? ' low' : '') + '">' + ic(n <= 2 ? 'alert' : 'snow') + '<span>' + esc(PROTEIN[k] || k) + ': ' +
        (s.freezer ? 'freezer mein ' + s.freezer + ' packet' : '') + (s.freezer && s.fridge ? ', ' : '') + (s.fridge ? 'fridge mein ' + s.fridge + ' packet' : '') +
        (n <= 2 ? '. Naya mangwana hai.' : '') + '</span></div>';
    }).join('');
  }

  /* ---------- audio ---------- */
  // gen changes every time a clip starts or audio is stopped, so a late
  // error from an old clip can never skip the clip that is playing now.
  var player = new Audio(), queue = [], activeBtn = null, gen = 0;
  function clearNow() { var now = document.querySelector('.step.now, .icell.now'); if (now) now.classList.remove('now'); }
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
    if (item.onStart) item.onStart();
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
  // Icons are one inline SVG sprite in index.html (no image files, no emoji that can show as a blank box).
  function ic(name, cls) { return '<svg class="ic' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#i-' + name + '"/></svg>'; }
  var EQ = '<span class="eq"><i></i><i></i><i></i></span>';
  function spk(attrs, label) { return '<button class="spk" ' + attrs + ' aria-label="Suno">' + ic('speaker', 'pl') + EQ + (label ? '<span>' + label + '</span>' : '') + '</button>'; }
  // What each ingredient looks like until its photo arrives: a shape from the sprite filled with the item's own
  // colour, or an emoji only where it shows the real thing and is old enough to render on any Android phone.
  var ICON = {
    chicken: 'e:🍗', anda: 'e:🥚', chicken_keema: 'packet:#E8A0A0', tofu: 'block:#F4F1E8', prawn: 'e:🍤',
    chawal: 'e:🍚', sushi_chawal: 'packet:#FBFAF5', atta: 'packet:#E9D8B4', maida: 'packet:#FFFFFF', besan: 'packet:#E8C35A',
    rajma: 'seeds:#8B2A1E', panko: 'packet:#E7C27D', potato_starch: 'packet:#F7F7F2', tempura_flour: 'packet:#F2E6C4',
    noodles: 'packet:#F3EBDA', bhuna_chana: 'seeds:#E2B84A', chana: 'seeds:#E3C48E',
    methi_dana: 'seeds:#C9A227', hing: 'jar:#F2E3B3', namak: 'powder:#FFFFFF', chini: 'seeds:#FFFFFF', haldi: 'powder:#E8B21A',
    lal_mirch: 'powder:#B3261E', kali_mirch: 'seeds:#2B2522', dhaniya_powder: 'powder:#A9874F', garam_masala: 'powder:#6B3E26',
    jeera: 'seeds:#8A6A3D', kasuri_methi: 'leaf:#7C8B4A', jeera_powder: 'powder:#7E5A35', sabut_lal_mirch: 'chilli:#A3201A',
    chaat_masala: 'powder:#9C6B4E', mixed_herbs: 'leaf:#6E7B3A', basil_dried: 'leaf:#5C6B33', tej_patta: 'leaf:#9A8F55',
    dalchini: 'seeds:#8B4A2B', elaichi: 'seeds:#9DB36A', laung: 'seeds:#5A3420', madras_curry_powder: 'packet:#E0892B',
    til: 'seeds:#E9D9AE', rai: 'seeds:#3A2A22', ajwain: 'seeds:#B59B6A', amchur: 'powder:#E3D3A4',
    soy_sauce: 'bottle:#3B2414', sirka: 'bottle:#EDEFE9', tel: 'bottle:#E3B341', sarson_tel: 'bottle:#B7791F', ghee: 'jar:#E9C46A',
    ketchup: 'bottle:#C0392B', chilli_sauce: 'bottle:#D9480F', kecap_manis: 'bottle:#2A1A10', olive_oil: 'bottle:#8A9A2B',
    veeba_sweet_onion: 'bottle:#F1E7C8', peanut_sauce: 'jar:#B07A3B',
    makhan: 'block:#F6E27A', dahi: 'jar:#FFFFFF', malai: 'jar:#FFF8E7', cheddar: 'e:🧀', dosa_batter: 'jar:#F3EEDF', nariyal: 'powder:#F5EFE0',
    pyaz: 'bulb:#C9787A', aloo: 'e:🥔', tamatar: 'e:🍅', gajar: 'e:🥕', kheera: 'e:🥒', shimla_mirch: 'bulb:#3E8E41',
    hara_pyaz: 'leaf:#4C9A3B', lehsun: 'bulb:#F4EFE6', adrak: 'block:#D6B072', hari_mirch: 'chilli:#3E9B3A', hara_dhaniya: 'leaf:#3E9B3A',
    nimbu: 'e:🍋', kadi_patta: 'leaf:#25612C', pudina: 'leaf:#58B368', matar: 'seeds:#6DB33F', mushroom: 'bulb:#D8C7B0',
    patta_gobhi: 'leaf:#9CCB7A', shakarkandi: 'e:🍠', baingan: 'e:🍆', beans: 'leaf:#7DBA55', lettuce: 'leaf:#8BC34A',
    sb_curry: 'packet:#C8102E', nori: 'packet:#1F3A2B', rice_paper: 'packet:#F5F1E6', momo_sheets: 'packet:#F5F1E6',
    coconut_milk: 'packet:#FFFFFF', tortilla: 'packet:#E9D3A5',
    oats: 'packet:#E6D5B0', chia: 'seeds:#3B3833', doodh: 'e:🥛', shahad: 'jar:#D9981E', kela: 'e:🍌'
  };
  var DISH_EMOJI = { '🍛': 1, '🍚': 1, '🍣': 1, '🍳': 1, '🍲': 1, '🍗': 1, '🍤': 1, '🧀': 1, '🥔': 1, '🥣': 1 };
  function dishCat(r) {
    if (proteinOf(r)) return 'protein';
    var first = D.ing[(r.ing[0] || [])[0]];
    return first && (first.cat === 'anaaj' || first.cat === 'protein' || first.cat === 'fridge') ? 'anaaj' : 'sabzi';
  }
  // kind: 'i' = ingredient, 'd' = dish
  function pic(o, kind) {
    var inner, cat, style = '';
    if (kind === 'd') {
      cat = dishCat(o);
      inner = o.img ? '<img src="img/' + esc(o.img) + '" alt="">' : DISH_EMOJI[o.emoji] ? '<span class="em">' + o.emoji + '</span>' : ic('pot');
    } else {
      var spec = o.icon || ICON[o.id] || 'packet', p = spec.split(':');
      cat = o.cat || '';
      if (o.img) inner = '<img src="img/' + esc(o.img) + '" alt="">';
      else if (p[0] === 'e') inner = '<span class="em">' + p[1] + '</span>';
      else { inner = ic(p[0]); if (p[1]) style = ' style="--c:' + esc(p[1]) + '"'; }
    }
    return '<span class="pic" data-cat="' + cat + '"' + style + '>' + inner + '</span>';
  }
  // "Sarson ka Tel (mustard oil)" -> the same words, the bracket part on a smaller second line
  function nameHTML(name) {
    var i = name.indexOf(' (');
    return i > 0 ? esc(name.slice(0, i)) + '<i>' + esc(name.slice(i + 1)) + '</i>' : esc(name);
  }
  // a small or a big spoon mark after the word, so teaspoon and tablespoon look different at a glance
  function spoons(html) {
    // (the number is not glued to the unit: "1 1/2 tablespoon" + mark would overflow a 120 px cell)
    return html.replace(/\b(teaspoon|tablespoon)\b/g, function (w) { return '<span class="nw">' + w + '<svg class="sp' + (w.charAt(1) === 'a' ? ' T' : '') + '" aria-hidden="true"><use href="#i-spoon"/></svg></span>'; });
  }
  function top(title, sub, ui, back) {
    return '<div class="top">' + (back ? '<a class="back" href="' + back + '" aria-label="Wapas">' + ic('back') + '</a>' : '') +
      '<h1>' + esc(title) + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</h1>' +
      (ui ? spk('data-ui="' + ui + '"') : '') + '</div>';
  }
  var TODAY = '';
  function ticked(key) { return key && (STATE.ticks[TODAY] || {})[key]; }
  function tickBtn(key, label) {                // key = 'shift|task'; only used on the Aaj screen
    if (!key) return '';
    return '<button class="tick' + (ticked(key) ? ' on' : '') + '" data-tick="' + esc(key) + '" aria-label="Ho gaya">' + ic('check') + '<span>Ho gaya</span></button>';
  }
  function dishCard(id, key) {
    var r = D.rec[id];
    var a = '<a class="dish" href="#/r/' + id + '">' + pic(r, 'd') + '<span class="dt"><b>' + esc(r.name) + '</b><small>' + ic('clock') + esc(r.time || '') + '</small></span><span class="go">' + ic('chev') + '</span></a>';
    return key ? '<div class="row' + (ticked(key) ? ' done' : '') + '">' + a + tickBtn(key) + '</div>' : a;
  }
  function taskCard(t) {
    return '<div class="row' + (ticked(t.key) ? ' done' : '') + '"><div class="step prep"><p>' + esc(t.t) + (t.rec ? ' <a class="lnk" href="#/r/' + t.rec + '">Tareeka dekho' + ic('chev') + '</a>' : '') +
      '</p><div class="acts">' + spk('data-src="' + t.src + '"', 'Suno') + tickBtn(t.key) + '</div></div></div>';
  }
  // Ingredient cell. Recipe page: the whole cell opens the big picture. Kal/Khatam: the picture opens it,
  // the rest of the cell marks "nahi hai".
  function cell(id, qty, i) {
    var g = D.ing[id]; if (!g) return '';
    return '<button class="icell" data-zoom="' + i + '" id="c' + i + '">' + pic(g, 'i') + '<span class="ct"><b>' + nameHTML(g.name) + '</b>' +
      (qty ? '<small>' + spoons(esc(qty)) + '</small>' : '') + '</span></button>';
  }
  function pickCell(id, i) {
    var g = D.ing[id]; if (!g) return '';
    return '<div class="cell' + (picked[id] ? ' miss' : '') + '"><button class="zoom" data-zoom="' + i + '" aria-label="Badi photo">' + pic(g, 'i') +
      '<span class="zb">' + ic('zoom') + '</span></button><button class="cbody" data-ing="' + id + '" data-pick="1"><b>' + nameHTML(g.name) + '</b>' +
      (picked[id] ? '<small>' + ic('close') + 'Nahi hai</small>' : '') + '</button></div>';
  }
  function mealsHTML(menu) {
    var h = '';
    D.menu.meals.forEach(function (m) {
      var ids = (menu.meals[m.id] || []).filter(function (id) { return D.rec[id]; });
      if (ids.length) h += '<div class="mline"><span class="ml">' + esc(m.name) + '</span>' + ids.map(function (id) {
        return '<a class="dchip" href="#/r/' + id + '">' + esc(D.rec[id].name) + ic('chev') + '</a>';
      }).join('') + '</div>';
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
        if (task.rec) missed.push({ t: task.t, why: 'off', when: d.label + ', ' + S[si].name, iso: d.iso, si: si });
        return;
      }
      if (task.rec && off === 0 && S[si].until && hm >= S[si].until && !(STATE.ticks[d.iso] || {})[key])
        missed.push({ t: task.t, why: 'late', when: S[si].name, iso: d.iso, si: si });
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
      body += '<h3>' + ic('clock') + 'Sabse pehle (isme time lagta hai)</h3>' + T.first.map(taskCard).join('');
      q.push({ src: 'ui/pehle.mp3' }); T.first.forEach(function (t) { q.push({ src: t.src }); });
    }
    sh.meals.forEach(function (mid) {
      var m = D.menu.meals.filter(function (x) { return x.id === mid; })[0] || { name: mid };
      var ids = (menu.meals[mid] || []).filter(function (id) { return D.rec[id]; });
      if (!ids.length) return;
      dishes += '<h3>' + esc(m.name) + '</h3>' + ids.map(function (id) { return dishCard(id, sh.id + '|d:' + id); }).join('');
      ids.forEach(function (id) { dq.push({ src: 'r/' + id + '_name.mp3' }); });
    });
    var onLeave = menu.holiday === 'full' || menu.holiday === sh.id;
    var nothing = sh.meals.every(function (m) { return menu.off[m] || (menu.changed[m] && !(menu.meals[m] || []).length); });
    if (onLeave) { QUEUES[sh.id] = []; return '<section class="shift now"><div class="shead"><div class="sht"><h2><span>' + esc(sh.name) + '</span></h2></div></div><div class="empty">Is time aapki chhutti hai.</div></section>'; }
    if (nothing) body += '<div class="empty">Is time khana nahi banana hai.</div>';
    else if (dishes) { body += dishes; q.push({ src: 'ui/banana.mp3' }); q = q.concat(dq); }
    else body += '<div class="empty">Is time ka khana abhi tay nahi hua.<br>Didi se pooch lo.</div>';
    if (!nothing) (sh.after || []).forEach(function (a, n) {
      if (!n) { body += '<h3>' + ic('pot') + 'Banane ke baad</h3>'; q.push({ src: 'ui/baad.mp3' }); }
      var t = { key: sh.id + '|a:' + (n + 1), t: a.t, src: 'shift/' + sh.id + '_' + (n + 1) + '.mp3' };
      body += taskCard(t); q.push({ src: t.src });
    });
    var isLast = si === S.length - 1;
    if (T.last.length || isLast) {
      body += '<h3>' + ic('cal') + 'Jaane se pehle (kal ke liye)</h3>' + T.last.map(taskCard).join('');
      q.push({ src: 'ui/jaane.mp3' }); T.last.forEach(function (t) { q.push({ src: t.src }); });
      if (isLast) {
        var kk = sh.id + '|k';
        body += '<div class="row' + (ticked(kk) ? ' done' : '') + '"><a class="dish" href="#/kal"><span class="pic" data-cat="anaaj">' + ic('basket') + '</span><span class="dt"><b>Kal ka saaman dekh lo</b><small>Jo nahi hai woh bata do</small></span><span class="go">' + ic('chev') + '</span></a>' + tickBtn(kk) + '</div>';
        q.push({ src: 'ui/kal_saaman.mp3' });
      }
    }
    QUEUES[sh.id] = q;
    var all = (body.match(/data-tick=/g) || []).length, done = (body.match(/class="tick on"/g) || []).length;
    return '<section class="shift' + (isNow ? ' now' : '') + '"><div class="shead"><div class="sht"><h2><span>' + esc(sh.name) + '</span>' +
      (isNow ? '<span class="badge">ABHI</span>' : '') + '</h2>' + (all ? '<span class="prog">' + done + '/' + all + ' ho gaya</span>' : '') + '</div>' +
      spk('data-q="' + sh.id + '"') + '</div>' + body + '</section>';
  }
  function updateProg(t) {
    var sec = t.closest('.shift'), p = sec && sec.querySelector('.prog');
    if (p) p.textContent = sec.querySelectorAll('.tick.on').length + '/' + sec.querySelectorAll('.tick').length + ' ho gaya';
  }

  /* ---------- "nahi hai" picking + WhatsApp ---------- */
  // Picks are kept as a draft on this phone until sent, so opening a dish and coming back keeps them.
  var picked = {}, sendTitle = '', K = { cat: '' };
  function draftKey() {
    var h = location.hash.replace(/^#\/?/, '');
    return h === 'kal' ? 'rasoi_draft_kal_' + indiaDay(1).iso : h === 'khatam' ? 'rasoi_draft_khatam' : '';
  }
  function togglePick(id) {
    if (picked[id]) delete picked[id]; else picked[id] = 1;
    var k = draftKey(); if (k) store(k, picked);
  }
  function sendBar() {
    var ids = Object.keys(picked), n = ids.length;
    return '<div class="sendwrap">' + (n ? '<div class="strip">' + ids.map(function (id) {
      return D.ing[id] ? '<button data-unpick="' + id + '" aria-label="Hatao">' + esc(D.ing[id].name) + ic('close') + '</button>' : '';
    }).join('') + '</div>' : '') +
      '<button class="big send" id="send"' + (n ? '' : ' disabled') + '>WhatsApp par bhejo' + (n ? ' (' + n + ')' : '') + '</button></div>';
  }
  function sendWhatsApp() {
    var ids = Object.keys(picked); if (!ids.length) return;
    var lines = ids.map(function (id) { var g = D.ing[id]; return '• ' + g.name + (g.link ? ' - ' + g.link : ''); });
    var msg = sendTitle + '\n' + lines.join('\n'); // no emoji: WhatsApp links garble them
    markOut(ids);
    var k = draftKey(); if (k) store(k, {});
    picked = {}; render();                       // sent: start the next list empty
    // No phone number here: WhatsApp opens and she picks the family group.
    location.href = 'https://wa.me/?text=' + encodeURIComponent(msg);
  }

  /* ---------- big picture of one ingredient ----------
     Lives outside #app so a re-render never closes it. Android back closes it: opening pushes a history
     entry with the same URL (no hashchange), and popstate closes it. */
  var ov = document.getElementById('ov'), OV = null, ZL = { rows: [], pick: false };
  function ovHTML() {
    var x = ZL.rows[OV.i], g = D.ing[x[0]] || { id: x[0], name: x[0] }, n = ZL.rows.length;
    return '<div class="pv" role="dialog" aria-modal="true"><button class="x" data-x="1" aria-label="Band karo">' + ic('close') + '</button>' +
      '<div class="big-pic">' + pic(g, 'i') + '</div><h2>' + nameHTML(g.name) + '</h2>' + (x[1] ? '<p class="qty">' + spoons(esc(x[1])) + '</p>' : '') +
      '<div class="nav3"><button data-nav="-1"' + (OV.i ? '' : ' disabled') + ' aria-label="Pichhla">' + ic('chev', 'lf') + '</button>' +
      spk('data-say="1"', 'Naam suno') + '<button data-nav="1"' + (OV.i < n - 1 ? '' : ' disabled') + ' aria-label="Agla">' + ic('chev') + '</button></div>' +
      (ZL.pick ? '<div class="toggle"><button data-have="1" class="have' + (picked[g.id] ? '' : ' on') + '">' + ic('check') + 'Hai</button>' +
        '<button data-have="0" class="miss' + (picked[g.id] ? ' on' : '') + '">' + ic('close') + 'Nahi hai</button></div>' : '') +
      '<p class="pos">' + (OV.i + 1) + ' / ' + n + '</p></div>';
  }
  function ovSay() { play([{ src: 'i/' + ZL.rows[OV.i][0] + '.mp3' }], ov.querySelector('[data-say]')); }
  function ovOpen(i) {
    if (!ZL.rows[i] || !D.ing[ZL.rows[i][0]]) return;
    OV = { i: i }; ov.innerHTML = ovHTML(); ov.hidden = false;
    void ov.offsetWidth; ov.className = 'open';
    try { history.pushState({ ov: 1 }, ''); OV.pushed = 1; } catch (e) { /* old browser: X and backdrop still close it */ }
    ovSay();
  }
  function ovHide() { if (!OV) return; OV = null; stopAudio(); ov.className = ''; ov.hidden = true; ov.innerHTML = ''; }
  function ovClose() { if (OV && OV.pushed) history.back(); else ovHide(); }
  window.addEventListener('popstate', function () { if (OV) ovHide(); });
  ov.addEventListener('click', function (e) {
    if (e.target === ov) return ovClose();
    var b = e.target.closest('button'); if (!b || !OV) return;
    if (b.dataset.x) return ovClose();
    if (b.dataset.nav) {
      var j = OV.i + (+b.dataset.nav); if (j < 0 || j >= ZL.rows.length) return;
      OV.i = j; ov.innerHTML = ovHTML(); return ovSay();
    }
    if (b.dataset.say) return ovSay();
    if (b.dataset.have) {
      var id = ZL.rows[OV.i][0], miss = b.dataset.have === '0';
      if (!!picked[id] !== miss) { togglePick(id); render(); }
      ov.innerHTML = ovHTML();
    }
  });

  /* ---------- guided cooking: one step at a time from the bar at the bottom ---------- */
  var G = null, WL = null;
  function wake(on) {                            // keep the screen on while she cooks, where the phone allows it
    try {
      if (on && !WL && typeof navigator !== 'undefined' && navigator.wakeLock) {
        navigator.wakeLock.request('screen').then(function (l) { WL = l; }).catch(function () {});
      }
      if (!on && WL) { WL.release(); WL = null; }
    } catch (e) { WL = null; }
  }
  function gInit(r) {
    var pr = (store('rasoi_progress') || {})[r.id];
    return { id: r.id, n: r.steps.length, i: 0, resume: pr && pr.date === indiaDay(0).iso && pr.step > 1 && pr.step <= r.steps.length ? pr.step : 0 };
  }
  function sbarHTML() {
    if (!G.i) return '<div class="sbar" id="sbar"><div class="in idle"><button class="sb start" data-g="start">' + ic('speaker') +
      '<span>' + (G.resume ? 'Step ' + G.resume + ' se aage' : 'Tareeka shuru karo') + '</span></button></div></div>';
    var last = G.i >= G.n;
    return '<div class="sbar" id="sbar"><div class="in"><button class="sb prev" data-g="prev"' + (G.i <= 1 ? ' disabled' : '') + ' aria-label="Pichhla step">' + ic('chev', 'lf') + '</button>' +
      '<button class="sb again" data-g="again">' + ic('speaker', 'pl') + EQ + '<span>Step ' + G.i + '/' + G.n + '</span></button>' +
      '<button class="sb next" data-g="next">' + (last ? ic('check') + '<span>Ho gaya</span>' : '<span>Agla</span>' + ic('chev')) + '</button></div></div>';
  }
  function gMark() {
    for (var k = 1; k <= G.n; k++) {
      var el = document.getElementById('s' + k);
      if (el) { el.classList.toggle('done', G.i > 0 && k < G.i); el.classList.toggle('cur', k === G.i); }
    }
    var bar = document.getElementById('sbar'); if (bar) bar.outerHTML = sbarHTML();
  }
  function gGo(i) {
    G.i = i; G.resume = 0;
    var pr = store('rasoi_progress') || {}; pr[G.id] = { date: indiaDay(0).iso, step: i }; store('rasoi_progress', pr);
    gMark(); wake(true);
    play([{ src: 'r/' + G.id + '_' + i + '.mp3', el: document.getElementById('s' + i) }], document.querySelector('#sbar .again'));
  }
  function gEnd() {
    var pr = store('rasoi_progress') || {}; delete pr[G.id]; store('rasoi_progress', pr);
    stopAudio(); G.i = 0; G.resume = 0; gMark(); wake(false);
  }
  if (document.addEventListener) document.addEventListener('visibilitychange', function () {
    WL = null;                                   // the phone drops the lock when the page is hidden
    if (document.visibilityState === 'visible' && G && G.i) wake(true);
  });

  /* ---------- cook's screens ---------- */
  function noteHTML(menu) { return menu.note ? '<div class="note">' + ic('note') + '<span>' + esc(menu.note) + '</span></div>' : ''; }
  function vAaj() {
    var day = indiaDay(0), menu = dayPlan(day.iso), S = D.menu.shifts || [], h;
    TODAY = day.iso;
    h = top('Aaj ka kaam', day.label) + noteHTML(menu);
    // She never has to choose: the clock picks the visit. A shift shows until its "until" time.
    var tasks = shiftTasks(0).shifts, now = S.length - 1, hm = indiaHM(), i, peeking = peek !== null && !!S[peek];
    for (i = 0; i < S.length; i++) if (S[i].until && hm < S[i].until) { now = i; break; }
    var clock = now;
    if (peeking) now = peek;
    h += shiftHTML(now, menu, tasks, now === clock);
    if (S.length > 1) {
      var other = (now + 1) % S.length;
      h += now !== clock ? '<button class="other" data-peek="-1">' + ic('back') + 'Abhi ka kaam</button>'
        : '<button class="other" data-peek="' + other + '">' + esc(S[other].name) + ' dekho' + ic('chev') + '</button>';
    }
    return h + stockHTML(menu.stock) +
      (D.rules.length ? '<h2>Hamesha yaad rakho</h2>' + D.rules.map(function (r, i) {
        return '<div class="step prep"><p>' + esc(r.t) + '</p><div class="acts one">' + spk('data-src="rule/' + (i + 1) + '.mp3"', 'Suno') + '</div></div>';
      }).join('') : '') + '<p class="src"><a href="#/malik">Malik ke liye</a></p>';
  }

  function vKal() {
    var day = indiaDay(1), menu = dayPlan(day.iso), ids = dishesOf(menu), need = [], h;
    sendTitle = 'Kal (' + day.label + ') ke liye yeh saaman NAHI hai:';
    h = top('Kal kya banana hai', day.label, 'kal') + noteHTML(menu);
    if (!ids.length) return h + '<div class="empty">' + (menu.skip ? 'Kal khana nahi banana hai.' : 'Kal ka khana abhi tay nahi hua.') + '</div>';
    h += '<div class="meals">' + mealsHTML(menu) + '</div>';
    ids.forEach(function (id) { D.rec[id].ing.forEach(function (x) { if (need.indexOf(x[0]) < 0 && D.ing[x[0]]) need.push(x[0]); }); });
    // like things next to each other (vegetables, then fridge, ...), so she can check one shelf at a time; no headings
    var co = D.cats.map(function (c) { return c.id; }), pos = function (id) { var k = co.indexOf(D.ing[id].cat); return k < 0 ? co.length : k; };
    need = need.map(function (id, n) { return [id, n]; }).sort(function (a, b) { return pos(a[0]) - pos(b[0]) || a[1] - b[1]; }).map(function (x) { return x[0]; });
    ZL = { rows: need.map(function (id) { return [id, '']; }), pick: true };
    h += '<h2>Kal ka saaman · ' + need.length + '</h2><p class="hint">Jo ghar mein nahi hai, uspe dabao. Photo dabao to badi photo dikhegi.</p>' +
      '<div class="igrid">' + need.map(pickCell).join('') + '</div>';
    return h + sendBar();
  }

  function vKhatam() {
    sendTitle = 'Yeh saaman KHATAM ho gaya / hone wala hai:';
    var items = D.ingList.filter(function (g) { return g.staple; });
    var cats = D.cats.filter(function (c) { return items.some(function (g) { return g.cat === c.id; }); });
    if (!cats.some(function (c) { return c.id === K.cat; })) K.cat = cats.length ? cats[0].id : '';
    var list = items.filter(function (g) { return g.cat === K.cat; });
    ZL = { rows: list.map(function (g) { return [g.id, '']; }), pick: true };
    return top('Kya khatam hai', 'Jo khatam hai use dabao', 'khatam') +
      '<div class="filt">' + cats.map(function (c) {
        var n = items.filter(function (g) { return g.cat === c.id && picked[g.id]; }).length;
        return '<button class="' + (c.id === K.cat ? 'on' : '') + '" data-fcat="' + c.id + '">' + esc(c.name) + (n ? '<span class="n">' + n + '</span>' : '') + '</button>';
      }).join('') + '</div><p class="hint">Photo dabao to badi photo dikhegi.</p>' +
      '<div class="igrid">' + list.map(function (g, i) { return pickCell(g.id, i); }).join('') + '</div>' + sendBar();
  }

  function vSab() {
    return top('Sab khana', '', 'sab') + D.recList.map(function (r) { return dishCard(r.id); }).join('');
  }

  function vRecipe(id) {
    var r = D.rec[id];
    if (!G || G.id !== id) G = gInit(r);
    ZL = { rows: r.ing, pick: false };
    var parts = String(r.time || '').split(' + '), np = (r.prep || []).length;
    return '<div class="hero' + (r.img ? '' : ' ph') + '" data-cat="' + dishCat(r) + '">' + (r.img ? '<img src="img/' + esc(r.img) + '" alt="">' : ic('pot')) +
      '<button class="back" data-back="1" aria-label="Wapas">' + ic('back') + '</button></div>' +
      '<div class="rhead"><h1>' + nameHTML(r.name) + '</h1>' + spk('data-src="r/' + id + '_name.mp3"') + '</div>' +
      '<div class="meta"><span>' + ic('clock') + esc(parts[0]) + '</span><span>' + ic('users') + '2 log</span>' +
      (parts.length > 1 ? '<span class="ahead">' + ic('clock') + esc(parts.slice(1).join(' + ')) + '</span>' : '') + '</div>' +
      (np ? '<details class="prepbox"><summary>' + ic('clock') + '<span>Pehle se taiyaari (' + np + ')</span>' + ic('chev', 'dn') + '</summary>' + r.prep.map(function (p, i) {
        return '<div class="prow"><p>' + esc(p.t) + '</p>' + spk('data-src="r/' + id + '_prep' + (i + 1) + '.mp3"') + '</div>';
      }).join('') + '</details>' : '') +
      '<div class="sechead"><h2>Saaman · ' + r.ing.length + '</h2><button class="say" id="names">' + ic('speaker', 'pl') + EQ + '<span>Naam suno</span></button></div>' +
      '<p class="hint">Photo dabao to badi photo dikhegi.</p><div class="igrid">' + r.ing.map(function (x, i) { return cell(x[0], x[1], i); }).join('') + '</div>' +
      '<div class="sechead"><h2>Tareeka · ' + r.steps.length + ' step</h2><button class="say" id="all" data-rec="' + id + '">' + ic('speaker', 'pl') + EQ + '<span>Poora ek saath suno</span></button></div>' +
      '<p class="hint">Step dabao to woh sunai dega.</p><div class="method">' + r.steps.map(function (s, i) {
        var n = i + 1;
        return '<div class="step' + (G.i && n < G.i ? ' done' : '') + (n === G.i ? ' cur' : '') + '" id="s' + n + '" data-step="' + n + '" role="button" tabindex="0"><span class="n">' + n + '</span>' +
          ic('speaker', 'sh') + ic('check', 'ok') + '<p>' + spoons(esc(s.t)) + '</p></div>';
      }).join('') + '</div>' +
      (r.src ? '<p class="src">Tareeka: <a href="' + esc(r.src.url) + '" target="_blank" rel="noopener">' + esc(r.src.name) + '</a> (2 log aur kam tel ke liye badla hua)</p>' : '') +
      sbarHTML();
  }

  /* ---------- owner's screen (#/malik): English ---------- */
  var O = { edit: null, sel: [], det: {}, add: { protein: 'breast', where: 'freezer', portions: 8 } };
  var EN_MEAL = { nashta: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' }, EN_SHIFT = { subah: 'Morning visit', shaam: 'Evening visit' };
  var EN_CAT = { protein: 'Chicken, eggs, prawn', sabzi: 'Vegetables', fridge: 'Fridge', anaaj: 'Flour, rice, dal', masala: 'Spices', sauce: 'Oils & sauces', packet: 'Packets' };
  var EN_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function enDay(iso) { var d = new Date(iso + 'T00:00:00Z'); return EN_DAYS[d.getUTCDay()] + ', ' + d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()]; }
  function enDate(iso) { var d = new Date(iso + 'T00:00:00Z'); return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()]; }
  function mealEn(m) { return m.en || EN_MEAL[m.id] || m.name; }
  function shiftEn(sh) { return sh.en || EN_SHIFT[sh.id] || sh.name; }
  function chips(name, opts, cur) {
    return '<div class="chips seg">' + opts.map(function (o) {
      return '<button class="chip' + (String(o[0]) === String(cur) ? ' on' : '') + '" data-set="' + name + '" data-val="' + esc(o[0]) + '">' + esc(o[1]) + '</button>';
    }).join('') + '</div>';
  }
  function ownerDay(off) {
    var d = indiaDay(off), p = dayPlan(d.iso), raw = STATE.days[d.iso] || {}, h = '';
    if (p.skip) h += '<div class="empty">' + (p.holiday ? 'The cook is on leave.' : 'Nothing will be cooked this day.') + '</div>';
    else D.menu.meals.forEach(function (m) {
      var names = (p.meals[m.id] || []).map(function (id) { return D.rec[id] ? D.rec[id].name : id; }).join(' + ') ||
        (p.off[m.id] ? 'Cook on leave' : p.changed[m.id] ? 'Nothing (eating out / ordering in)' : '—');
      h += '<div class="orow"><span><b>' + esc(mealEn(m)) + '</b><br>' + esc(names) + (p.changed[m.id] ? ' <em>changed</em>' : '') + '</span>' +
        '<span class="btns">' + (p.changed[m.id] ? '<button class="mini" data-o="unmeal" data-date="' + d.iso + '" data-meal="' + m.id + '">Back to plan</button>' : '') +
        '<button class="mini" data-o="edit" data-date="' + d.iso + '" data-meal="' + m.id + '">Change</button></span></div>';
    });
    if (!p.holiday || p.holiday !== 'full') h += '<button class="mini wide' + (raw.skip ? ' on' : '') + '" data-o="skip" data-date="' + d.iso + '" data-on="' + (raw.skip ? 0 : 1) + '">' +
      (raw.skip ? 'Undo: food will be cooked' : (off < 0 ? 'Mark yesterday as not cooked' : off === 0 ? 'Mark today as not cooked' : 'Nothing will be cooked tomorrow')) + '</button>';
    if (off >= 0) h += '<div class="orow"><input id="note' + off + '" maxlength="200" placeholder="Note for the cook, e.g. mirch kam" value="' + esc(raw.note || '') + '">' +
      '<button class="mini" data-o="note" data-date="' + d.iso + '" data-in="note' + off + '">Save</button></div>';
    return h;
  }
  function ownerTicks() {
    var day = indiaDay(0), S = D.menu.shifts || [], tasks, h = '';
    TODAY = day.iso; tasks = shiftTasks(0).shifts;
    var menu = dayPlan(day.iso), ticks = STATE.ticks[day.iso] || {};
    S.forEach(function (sh, si) {
      var rows = [];
      tasks[si].first.forEach(function (t) { rows.push([t.key, t.t]); });
      sh.meals.forEach(function (mid) { (menu.meals[mid] || []).forEach(function (id) { if (D.rec[id]) rows.push([sh.id + '|d:' + id, D.rec[id].name]); }); });
      var nothing = sh.meals.every(function (m) { return menu.off[m] || (menu.changed[m] && !(menu.meals[m] || []).length); });
      if (!nothing) (sh.after || []).forEach(function (a, n) { rows.push([sh.id + '|a:' + (n + 1), a.t]); });   // same rule as her screen
      tasks[si].last.forEach(function (t) { rows.push([t.key, t.t]); });
      var n = rows.filter(function (r) { return ticks[r[0]]; }).length;
      h += '<h3>' + esc(shiftEn(sh)) + ' · ' + n + '/' + rows.length + '</h3>' + rows.map(function (r) {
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
    h = '<h2>Pantry: what can we cook</h2>';
    if (O.pantry) {
      h += '<p class="hint">Tap everything that is NOT in the house right now. Tap again to undo. Spices, oils, ghee, rice, atta, onion, tomato, garlic, ginger and green chilli are taken as always there, so they are not listed.</p>';
      D.cats.forEach(function (c) {
        var items = D.ingList.filter(function (g) { return g.cat === c.id && (!g.basic || STATE.out[g.id]) && !/^(chicken|chicken_keema|prawn)$/.test(g.id); });
        if (items.length) h += '<h3>' + esc(c.en || EN_CAT[c.id] || c.name) + '</h3><div class="chips">' + items.map(function (g) {
          return '<button class="chip' + (STATE.out[g.id] ? ' on' : '') + '" data-o="out" data-id="' + g.id + '" data-on="' + (STATE.out[g.id] ? 0 : 1) + '">' + esc(g.name) + '</button>';
        }).join('') + '</div>';
      });
      return h + '<button class="mini wide on stick" data-o="pantry">Done</button>';
    }
    h += '<p class="hint">Not in the house now (tap one when it arrives):</p><div class="chips">' +
      (outIds.map(function (id) { return '<button class="chip on" data-o="out" data-id="' + esc(id) + '" data-on="0">' + esc(ingName(id)) + ' ✕</button>'; }).join('') || '<span class="hint">Nothing marked.</span>') +
      '</div><button class="mini wide" data-o="pantry">Mark items that are not available</button>';
    h += '<div class="orow"><span><b>Can cook now: ' + can.length + ' of ' + D.recList.length + '</b><br><span class="sub">' + esc(can.join(', ') || 'Nothing') + '</span></span></div>';
    Object.keys(one).sort(function (a, b) { return one[b].length - one[a].length; }).forEach(function (id) {
      h += '<div class="orow"><span><b>Order ' + esc(ingName(id)) + '</b> and you can also make: <span class="sub">' + esc(one[id].join(', ')) + '</span></span></div>';
    });
    if (more) h += '<p class="hint">' + more + ' more dishes need two or more missing items.</p>';
    return h;
  }
  function planGaps() {                          // planned dishes for today and tomorrow that need something not in the house
    var rows = [], top = '';
    [0, 1].forEach(function (off) {
      var d = indiaDay(off), p = dayPlan(d.iso);
      // the owner picked a chicken/keema/prawn dish but there is no packet for it (always shown, never folded)
      if (p.protein && !p.from && !p.off[(D.menu.plan || {}).protein_meal || 'dinner'])
        top += ('<div class="pack low">' + ic('alert') + '<span>' + (off ? 'Tomorrow' : 'Today') + ': no ' + esc((PROTEIN[p.protein] || p.protein).toLowerCase()) + ' in stock for the planned dish. Add a delivery below or change the dish.</span></div>');
      dishesOf(p).forEach(function (id) {
        var m = missingFor(D.rec[id], p.stock).filter(function (x) { return !/^(chicken|chicken_keema|prawn)$/.test(x); });
        if (m.length) rows.push('<div class="pack low">' + ic('alert') + '<span>' + (off ? 'Tomorrow' : 'Today') + ': ' + esc(D.rec[id].name) + ' needs ' + esc(m.map(ingName).join(', ')) + ', marked as not available.</span></div>');
      });
    });
    // one common item (oil, garlic) can touch every dish: show 3, fold the rest so the page is not a wall of red
    if (rows.length <= 4) return top + rows.join('');
    return top + rows.slice(0, 3).join('') + '<details class="more"><summary>' + (rows.length - 3) + ' more dishes affected</summary>' + rows.slice(3).join('') + '</details>';
  }
  function attention() {
    var h = '', S = D.menu.shifts || [];
    // Prep that will not happen: she is on leave in that visit, or it is overdue and not ticked.
    shiftTasks(0).missed.concat(shiftTasks(1).missed).forEach(function (w) {
      var sh = S[w.si] || {}, off = w.why === 'off';
      h += '<div class="pack low">' + ic('alert') + '<span>' + esc(off ? enDay(w.iso) + ', ' + shiftEn(sh).toLowerCase() : shiftEn(sh)) +
        (off ? ': the cook is on leave, so this prep will not happen: “' : ': not ticked yet: “') + esc(w.t.replace(/[.\s]+$/, '')) + '”. Change the dish or do it yourself.</span></div>';
    });
    h += planGaps();
    var stock = dayPlan(indiaDay(0).iso).stock, keys = Object.keys(stock);
    if (!keys.length) h += '<div class="pack low">' + ic('alert') + '<span>No chicken, keema or prawn left. Add a delivery below when it comes.</span></div>';
    keys.forEach(function (k) {
      var n = stock[k].freezer + stock[k].fridge;
      if (n <= 2) h += '<div class="pack low">' + ic('alert') + '<span>' + esc(PROTEIN[k] || k) + ': only ' + n + ' packet' + (n === 1 ? '' : 's') + ' left. Time to order.</span></div>';
    });
    if (BACKEND && !PIN) h += '<div class="pack low">' + ic('alert') + '<span>Enter your PIN in Settings to save changes.</span></div>';
    return h ? '<h2>Needs attention</h2>' + h : '';
  }
  // Leave tracker: tap a date to cycle  at work -> full day off -> morning only -> evening only -> at work.
  function holidayHTML() {
    var S = D.menu.shifts || [], today = indiaDay(0).iso, month = today.slice(0, 7), total = 0, h;
    Object.keys(STATE.holidays).forEach(function (iso) { if (iso.slice(0, 7) === month) total += STATE.holidays[iso].k === 'full' ? 1 : 0.5; });
    h = '<h2>Cook\'s leave</h2><p class="hint">Tap a date: full day → morning only → evening only → clear. This month: <b>' + total + (total === 1 ? ' day' : ' days') + '</b></p><div class="chips">';
    for (var off = -7; off <= 21; off++) {
      var d = indiaDay(off), cur = (STATE.holidays[d.iso] || {}).k || '', tag = '';
      if (cur === 'full') tag = ' · full day'; else S.forEach(function (sh) { if (cur === sh.id) tag = ' · ' + shiftEn(sh).split(' ')[0].toLowerCase(); });
      h += '<button class="chip' + (cur ? ' on' : '') + (off === 0 ? ' today' : '') + '" data-o="holiday" data-date="' + d.iso + '" data-cur="' + esc(cur) + '">' + esc(enDate(d.iso) + tag) + '</button>';
    }
    return h + '</div>';
  }
  function vMalik() {
    var today = indiaDay(0), p = dayPlan(today.iso), h;
    h = top('Kitchen control panel', BACKEND ? 'Synced with the cook\'s phone' : 'Saved on this phone only (backend not connected)', '', '#/');
    if (ownerMsg) h += '<div class="pack low">' + ic('alert') + '<span>' + esc(ownerMsg) + '</span></div>';
    if (O.edit) {                                 // dish picker for one meal
      var m = D.menu.meals.filter(function (x) { return x.id === O.edit.meal; })[0];
      h += '<h2>What\'s for ' + esc(mealEn(m)) + '? Pick up to 4</h2>' +
        '<p class="hint">' + ic('clock') + ' needs prep in the visit before (soak, marinate or thaw)</p><div class="chips">' + D.recList.map(function (r) {
          return '<button class="chip' + (O.sel.indexOf(r.id) >= 0 ? ' on' : '') + '" data-o="pickdish" data-id="' + r.id + '">' +
            esc(r.name) + ((r.prep && r.prep.length) || proteinOf(r) ? ic('clock') : '') + '</button>';
        }).join('') + '</div><div class="orow btnrow"><button class="mini" data-o="cancel">Cancel</button>' +
        '<button class="mini" data-o="nomeal">Nothing — eating out / ordering in</button><button class="mini on" data-o="savemeal">Save (' + O.sel.length + ')</button></div>';
      return h;
    }
    h += attention();
    if (O.pantry) return h + pantryHTML();
    h += '<section class="panel"><h2>Today <small>' + esc(enDay(today.iso)) + '</small></h2>' + ownerDay(0) + '<h3 class="sub">Done so far</h3>' + ownerTicks() + '</section>';
    h += '<section class="panel"><h2>Tomorrow <small>' + esc(enDay(indiaDay(1).iso)) + '</small></h2>' + ownerDay(1) + '</section>';
    h += '<section class="panel">' + pantryHTML() + '</section>';
    h += '<section class="panel"><h2>Chicken &amp; prawn stock</h2><h3>In stock now</h3>' + (p.stocks.filter(function (s) { return s.left > 0; }).map(function (s) {
      return '<div class="orow"><span>' + esc(PROTEIN[s.protein] || s.protein) + ' · ' + (s.where === 'fridge' ? 'fridge' : 'freezer') + ' · ' + s.left + ' packet' + (s.left === 1 ? '' : 's') + ' left (added ' + esc(enDate(s.added)) + ')</span>' +
        '<button class="mini" data-o="delstock" data-id="' + esc(s.id) + '">Remove</button></div>';
    }).join('') || '<div class="empty">Nothing in stock.</div>') +
      '<h3>Add a delivery</h3><p class="lbl">Item</p>' + chips('protein', [['breast', 'Chicken breast'], ['keema', 'Chicken keema'], ['prawn', 'Prawn']], O.add.protein) +
      '<p class="lbl">Stored in</p>' + chips('where', [['freezer', 'Freezer'], ['fridge', 'Fridge (cook in 1–2 days)']], O.add.where) +
      '<p class="lbl">Amount</p>' + chips('portions', [[1, '250 g'], [2, '500 g'], [4, '1 kg'], [8, '2 kg']], O.add.portions) +
      '<button class="mini wide on" data-o="addstock">Add</button></section>';
    h += '<section class="panel">' + holidayHTML() + '</section>';
    h += '<details class="panel"' + (O.det.y ? ' open' : '') + '><summary data-det="y">Yesterday <small>' + esc(enDay(indiaDay(-1).iso)) + '</small></summary>' + ownerDay(-1) + '</details>';
    h += '<details class="panel"' + (O.det.s || (BACKEND && !PIN) ? ' open' : '') + '><summary data-det="s">Settings</summary>' +
      (BACKEND ? '<div class="orow"><input id="pin" type="password" inputmode="numeric" placeholder="PIN" value="' + esc(PIN) + '"><button class="mini" data-o="pin">Save PIN</button></div>'
        : '<p class="hint">No backend connected: changes are saved on this phone only.</p>') +
      '<p><a class="lnk" href="#/">Open the cook\'s view' + ic('chev') + '</a></p></details>';
    return h;
  }
  function ownerClick(t) {
    var o = t.dataset.o, date = t.dataset.date, today = indiaDay(0).iso;
    if (o === 'pin') { PIN = document.getElementById('pin').value.trim(); store('rasoi_pin', PIN); ownerMsg = 'PIN saved.'; return render(); }
    if (o === 'skip') return ownerOp({ type: 'skip', date: date, on: t.dataset.on === '1', thawed: date <= today });
    if (o === 'note') return ownerOp({ type: 'note', date: date, text: document.getElementById(t.dataset.in).value.trim() });
    if (o === 'unmeal') return ownerOp({ type: 'meal', date: date, meal: t.dataset.meal, dishes: null });
    if (o === 'edit') { O.edit = { date: date, meal: t.dataset.meal }; O.sel = (dayPlan(date).meals[t.dataset.meal] || []).slice(); render(); return window.scrollTo(0, 0); }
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
  var inApp = false;                             // true once she has moved inside the app, so "back" can use history
  function render() {
    stopAudio();
    var h = location.hash.replace(/^#\/?/, ''), tab = 'aaj', html, cls = '';
    if (h === 'kal') { tab = 'kal'; cls = 'has-send'; html = vKal(); }
    else if (h === 'khatam') { tab = 'khatam'; cls = 'has-send'; html = vKhatam(); }
    else if (h === 'sab') { tab = 'sab'; html = vSab(); }
    else if (h === 'malik') { tab = ''; cls = 'owner'; html = vMalik(); }
    else if (h.indexOf('r/') === 0 && D.rec[h.slice(2)]) { tab = ''; cls = 'recipe'; html = vRecipe(h.slice(2)); }
    else if (h.indexOf('r/') === 0) { tab = 'sab'; html = vSab(); }
    else html = vAaj();
    app.className = cls;
    app.innerHTML = html;
    [].forEach.call(document.querySelectorAll('#nav a'), function (a) { a.classList.toggle('on', a.dataset.tab === tab); });
  }
  function go() {
    O.edit = null; O.pantry = false; peek = null; G = null; wake(false); ovHide();
    var k = draftKey(); picked = k ? (store(k) || {}) : {};
    render(); window.scrollTo(0, 0);
  }

  app.addEventListener('click', function (e) {
    var s = e.target.closest('summary[data-det]');
    if (s) { O.det[s.dataset.det] = !s.parentNode.open; return; }
    var t = e.target.closest('button, [data-step]'); if (!t) return;
    if (t.dataset.tick) {
      var on = !t.classList.contains('on'), row = t.closest('.row');
      t.classList.toggle('on', on);
      if (row) row.classList.toggle('done', on);
      if (on) { t.classList.add('pop'); setTimeout(function () { t.classList.remove('pop'); }, 300); if (navigator.vibrate) navigator.vibrate(15); }
      updateProg(t);
      return setTick(TODAY, t.dataset.tick, on);
    }
    if (t.dataset.back) { if (inApp) history.back(); else location.hash = '#/'; return; }
    if (t.dataset.peek) { peek = +t.dataset.peek; render(); return window.scrollTo(0, 0); }
    if (t.dataset.o) return ownerClick(t);
    if (t.dataset.set) { O.add[t.dataset.set] = t.dataset.val; return render(); }
    if (t.id === 'send') return sendWhatsApp();
    if (t.dataset.unpick) { togglePick(t.dataset.unpick); return render(); }
    if (t.dataset.fcat) {
      K.cat = t.dataset.fcat; render();
      var fo = document.querySelector('.filt .on'), fl = fo && fo.parentNode;
      if (fl) fl.scrollLeft = fo.offsetLeft - (fl.clientWidth - fo.offsetWidth) / 2;   // keep the chosen group in view
      return;
    }
    if (t.dataset.g) {
      var g = t.dataset.g;
      if (g === 'start') return gGo(G.resume || 1);
      if (g === 'prev') return gGo(Math.max(1, G.i - 1));
      if (g === 'again') return play([{ src: 'r/' + G.id + '_' + G.i + '.mp3', el: document.getElementById('s' + G.i) }], t);
      if (g === 'next') return G.i >= G.n ? gEnd() : gGo(G.i + 1);
    }
    if (t.dataset.step) return gGo(+t.dataset.step);
    if (t.dataset.zoom) return ovOpen(+t.dataset.zoom);
    if (t.id === 'all') {
      var id = t.dataset.rec;
      return play(D.rec[id].steps.map(function (s, i) { return { src: 'r/' + id + '_' + (i + 1) + '.mp3', el: document.getElementById('s' + (i + 1)) }; }), t);
    }
    if (t.id === 'names') return play(ZL.rows.map(function (x, i) { return { src: 'i/' + x[0] + '.mp3', el: document.getElementById('c' + i) }; }), t);
    if (t.dataset.q) return play(QUEUES[t.dataset.q] || [], t);
    if (t.dataset.ui) return play([{ src: 'ui/' + t.dataset.ui + '.mp3' }], t);
    if (t.dataset.src) return play([{ src: t.dataset.src }], t);
    if (t.dataset.ing) {
      var gi = t.dataset.ing;
      if (t.dataset.pick) { togglePick(gi); render(); }
      play([{ src: 'i/' + gi + '.mp3' }]);
    }
  });
  window.addEventListener('hashchange', function () { inApp = true; go(); });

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
