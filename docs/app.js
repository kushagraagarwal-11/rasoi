/* Rasoi - simple cooking helper. No server: data comes from /data/*.json */
(function () {
  var app = document.getElementById('app');
  var D = { ing: {}, ingList: [], rec: {}, recList: [], menu: null, sheet: [], rules: [] };
  var DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  var DAY_NAMES = ['Ravivaar', 'Somvaar', 'Mangalvaar', 'Budhvaar', 'Guruvaar', 'Shukravaar', 'Shanivaar'];
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  /* ---------- helpers ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function getJSON(url) { return fetch(url, { cache: 'no-cache' }).then(function (r) { return r.json(); }); }

  // "Today" always follows India time, whatever the phone is set to.
  function indiaDay(offset) {
    var now = new Date(Date.now() + 5.5 * 3600 * 1000 + (offset || 0) * 86400 * 1000);
    var y = now.getUTCFullYear(), m = now.getUTCMonth(), d = now.getUTCDate(), w = now.getUTCDay();
    return {
      iso: y + '-' + ('0' + (m + 1)).slice(-2) + '-' + ('0' + d).slice(-2),
      dow: DAYS[w], label: DAY_NAMES[w] + ', ' + d + ' ' + MONTHS[m]
    };
  }

  function parseCSV(text) {
    var rows = [], row = [], cur = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(cur); cur = ''; }
      else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else if (c !== '\r') cur += c;
    }
    if (cur || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }

  function findRecipe(x) {
    x = String(x || '').trim().toLowerCase();
    if (D.rec[x]) return x;
    for (var i = 0; i < D.recList.length; i++) if (D.recList[i].name.toLowerCase() === x) return D.recList[i].id;
    return null;
  }

  // Menu for a day: sheet rows win, then a dated change, then the weekly default.
  function menuFor(day) {
    var out = { meals: {}, note: '' }, rows = D.sheet.filter(function (r) { return r.date === day.iso; });
    if (rows.length) {
      rows.forEach(function (r) {
        if (r.note) out.note = out.note ? out.note + ' ' + r.note : r.note;
        if (r.dish) (out.meals[r.meal] = out.meals[r.meal] || []).push(r.dish);
      });
      return out;
    }
    var dated = (D.menu.dates || {})[day.iso] || {}, week = (D.menu.weekly || {})[day.dow] || {};
    var plan = planFor(day) || { meals: {} };
    D.menu.meals.forEach(function (m) { out.meals[m.id] = dated[m.id] || plan.meals[m.id] || week[m.id] || []; });
    out.note = dated.note || '';
    out.pack = plan.pack || null;
    return out;
  }

  /* ---------- pack planner ----------
     The owner buys one protein at a time (e.g. 2 kg breast). The pack is cut into
     portions; each cooked day uses one portion and the next dish in that protein's
     list. A day listed in plan.skips ("nothing was cooked") uses no portion, so the
     same dish simply moves to the next day. Other meals rotate by calendar day. */
  function dayNum(iso) { return Math.round(Date.parse(iso + 'T00:00:00Z') / 86400000); }
  function isoOf(n) { return new Date(n * 86400000).toISOString().slice(0, 10); }
  function planFor(day) {
    var P = D.menu.plan; if (!P) return null;
    var out = { meals: {}, pack: null }, n = dayNum(day.iso), skips = P.skips || [], b = null;
    Object.keys(P.other || {}).forEach(function (meal) {
      var list = P.other[meal];
      if (list && list.length) out.meals[meal] = list[n % list.length];
    });
    (P.batches || []).forEach(function (x) { if (x.start <= day.iso && (!b || x.start > b.start)) b = x; });
    if (!b) return out;
    var total = Math.floor(b.kg * 1000 / (P.portion_g || 250)), used = 0, rot = (P.rotation || {})[b.protein] || [];
    for (var d = dayNum(b.start); d < n; d++) if (skips.indexOf(isoOf(d)) < 0) used++;
    out.pack = { protein: b.protein, total: total, left: Math.max(0, total - used) };
    if (used < total && rot.length) out.meals[P.protein_meal || 'dinner'] = rot[(used + (b.offset || 0)) % rot.length];
    return out;
  }
  var PROTEIN = { breast: 'Chicken breast', keema: 'Chicken keema', prawn: 'Prawn' };
  function packHTML(p) {
    if (!p) return '';
    var name = PROTEIN[p.protein] || p.protein;
    if (!p.left) return '<div class="pack low">🧊 ' + esc(name) + ' khatam ho gaya. Naya mangwana hai.</div>';
    return '<div class="pack' + (p.left <= 2 ? ' low' : '') + '">🧊 ' + esc(name) + ': ' + p.total + ' mein se ' + p.left + ' packet bache hain.' +
      (p.left <= 2 ? ' Naya mangwana hai.' : '') + '</div>';
  }
  function dishesOf(menu) {
    var ids = [];
    D.menu.meals.forEach(function (m) { (menu.meals[m.id] || []).forEach(function (id) { if (D.rec[id] && ids.indexOf(id) < 0) ids.push(id); }); });
    return ids;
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
  function dishCard(id) {
    var r = D.rec[id];
    return '<a class="dish" href="#/r/' + id + '">' + pic(r) + '<span><b>' + esc(r.name) + '</b><small>⏱ ' + esc(r.time || '') + '</small></span><span class="go">▶</span></a>';
  }
  function tile(id, qty, pickable) {
    var g = D.ing[id]; if (!g) return '';
    return '<button class="tile' + (pickable && picked[id] ? ' miss' : '') + '" data-ing="' + id + '"' + (pickable ? ' data-pick="1"' : '') + '>' +
      pic(g) + '<b>' + esc(g.name) + '</b>' + (qty ? '<small>' + esc(qty) + '</small>' : '') + '</button>';
  }
  function mealsHTML(menu) {
    var h = '';
    D.menu.meals.forEach(function (m) {
      var ids = (menu.meals[m.id] || []).filter(function (id) { return D.rec[id]; });
      if (ids.length) h += '<h2>' + m.emoji + ' ' + esc(m.name) + '</h2>' + ids.map(dishCard).join('');
    });
    return h;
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
    // No phone number here: WhatsApp opens and she picks the family group.
    location.href = 'https://wa.me/?text=' + encodeURIComponent(msg);
  }

  /* ---------- screens ---------- */
  function vAaj() {
    var day = indiaDay(0), menu = menuFor(day), body = mealsHTML(menu);
    return top('Aaj kya banana hai', day.label, body ? 'aaj' : 'khali') +
      (menu.note ? '<div class="note">📝 ' + esc(menu.note) + '</div>' : '') +
      (body || '<div class="empty">Aaj ka khana abhi tay nahi hua.<br>Didi se pooch lo.</div>') +
      packHTML(menu.pack) +
      (D.rules.length ? '<h2>📌 Hamesha yaad rakho</h2>' + D.rules.map(function (r, i) {
        return '<div class="step prep"><p>' + esc(r.t) + '</p><button class="spk" data-src="rule/' + (i + 1) + '.mp3">🔊</button></div>';
      }).join('') : '');
  }

  function vKal() {
    var day = indiaDay(1), menu = menuFor(day), ids = dishesOf(menu), need = [], h;
    sendTitle = 'Kal (' + day.label + ') ke liye yeh saaman NAHI hai:';
    h = top('Kal kya banana hai', day.label, 'kal') + (menu.note ? '<div class="note">📝 ' + esc(menu.note) + '</div>' : '');
    if (!ids.length) return h + '<div class="empty">Kal ka khana abhi tay nahi hua.</div>';
    h += mealsHTML(menu);
    var preps = ids.filter(function (id) { return D.rec[id].prep; }), seen = {};
    preps = preps.filter(function (id) { var t = D.rec[id].prep.t; if (seen[t]) return false; seen[t] = 1; return true; });
    if (preps.length) {
      h += '<h2>⏰ Aaj hi karna hai</h2>' + preps.map(function (id) {
        return '<div class="step prep"><p>' + esc(D.rec[id].prep.t) + '</p><button class="spk" data-src="r/' + id + '_prep.mp3">🔊</button></div>';
      }).join('');
    }
    ids.forEach(function (id) { D.rec[id].ing.forEach(function (x) { if (need.indexOf(x[0]) < 0) need.push(x[0]); }); });
    h += '<h2>🧺 Kal ka saaman - jo nahi hai use dabao</h2><div class="tiles">' + need.map(function (id) { return tile(id, '', true); }).join('') + '</div>';
    return h + sendBar();
  }

  function vKhatam() {
    sendTitle = 'Yeh saaman KHATAM ho gaya / hone wala hai:';
    return top('Kya khatam hai', 'Jo khatam hai use dabao', 'khatam') +
      '<div class="tiles">' + D.ingList.filter(function (g) { return g.staple; }).map(function (g) { return tile(g.id, '', true); }).join('') + '</div>' + sendBar();
  }

  function vSab() {
    return top('Sab khana', '', 'sab') + D.recList.map(function (r) { return dishCard(r.id); }).join('');
  }

  function vRecipe(id) {
    var r = D.rec[id]; if (!r) return vSab();
    return top(r.name, '⏱ ' + (r.time || ''), '', 'javascript:history.back()') +
      '<button class="big" id="all" data-rec="' + id + '">🔊 Poora tareeka suno</button>' +
      '<h2>🧺 Saaman (dabao to naam sunai dega)</h2><div class="tiles">' + r.ing.map(function (x) { return tile(x[0], x[1], false); }).join('') + '</div>' +
      '<h2>👩‍🍳 Kaise banana hai</h2>' + r.steps.map(function (s, i) {
        return '<div class="step" id="s' + (i + 1) + '"><span class="n">' + (i + 1) + '</span><p>' + esc(s.t) + '</p><button class="spk" data-src="r/' + id + '_' + (i + 1) + '.mp3">🔊</button></div>';
      }).join('') +
      (r.src ? '<p class="src">Tareeka: <a href="' + esc(r.src.url) + '" target="_blank" rel="noopener">' + esc(r.src.name) + '</a> (2 log aur kam tel ke liye badla hua)</p>' : '');
  }

  /* ---------- router + events ---------- */
  function render() {
    stopAudio();
    var h = location.hash.replace(/^#\/?/, ''), tab = 'aaj', html;
    if (h === 'kal') { tab = 'kal'; picked = {}; html = vKal(); }
    else if (h === 'khatam') { tab = 'khatam'; picked = {}; html = vKhatam(); }
    else if (h === 'sab') { tab = 'sab'; html = vSab(); }
    else if (h.indexOf('r/') === 0) { tab = ''; html = vRecipe(h.slice(2)); }
    else html = vAaj();
    app.innerHTML = html;
    [].forEach.call(document.querySelectorAll('#nav a'), function (a) { a.classList.toggle('on', a.dataset.tab === tab); });
    window.scrollTo(0, 0);
  }

  app.addEventListener('click', function (e) {
    var t = e.target.closest('button'); if (!t) return;
    if (t.id === 'send') return sendWhatsApp();
    if (t.id === 'all') {
      var id = t.dataset.rec;
      return play(D.rec[id].steps.map(function (s, i) { return { src: 'r/' + id + '_' + (i + 1) + '.mp3', el: document.getElementById('s' + (i + 1)) }; }), t);
    }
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
  window.addEventListener('hashchange', render);

  /* ---------- load ---------- */
  Promise.all([getJSON('data/ingredients.json'), getJSON('data/recipes.json'), getJSON('data/menu.json'), getJSON('data/rules.json')]).then(function (a) {
    D.rules = a[3].items || [];
    D.ingList = a[0].items; D.ingList.forEach(function (g) { D.ing[g.id] = g; });
    D.recList = a[1].items; D.recList.forEach(function (r) { D.rec[r.id] = r; });
    D.menu = a[2];
    if (!D.menu.sheet_csv) return;
    return fetch(D.menu.sheet_csv, { cache: 'no-cache' }).then(function (r) { return r.text(); }).then(function (txt) {
      parseCSV(txt).slice(1).forEach(function (c) {
        var meal = String(c[1] || '').trim().toLowerCase();
        D.sheet.push({ date: String(c[0] || '').trim(), meal: meal, dish: findRecipe(c[2]), note: String(c[3] || '').trim() });
      });
    }).catch(function () { /* sheet not reachable: fall back to the weekly menu */ });
  }).then(render).catch(function () {
    app.innerHTML = '<div class="empty">Kuch gadbad hai. Page dobara kholo.</div>';
  });
})();
