/* JARVIS Touch: клиент для iPad (Safari 12). Без ?. и ??, без gap, с префиксами там, где нужно. */
(function () {
  'use strict';
  function $(id) { return document.getElementById(id); }
  var body = document.body;

  // ---------- вход и запросы ----------
  // На GitHub Pages страница живёт отдельно от ноутбука и ходит к нему по адресу BASE (нужен CORS на ПК).
  var HOSTED = /github\.io$/.test(location.hostname);
  var BASE = '';
  if (HOSTED) { try { BASE = localStorage.getItem('pcbase') || ''; } catch (e) {} if (!BASE) BASE = 'https://LENOVO.local:8766'; }
  var token = '';
  try { token = localStorage.getItem('jtoken') || ''; } catch (e) {}
  var m = location.search.match(/[?&]k=([0-9a-f]+)/);
  if (m) { token = m[1]; try { localStorage.setItem('jtoken', token); } catch (e) {} }

  function hdr(extra) {
    var h = { 'X-Jarvis': '1' };
    if (token) h['X-Token'] = token;
    for (var k in (extra || {})) h[k] = extra[k];
    return h;
  }
  function api(method, path, data, raw) {
    var opt = { method: method, headers: hdr(), credentials: BASE ? 'omit' : 'same-origin' };
    if (raw) { opt.body = raw; opt.headers['Content-Type'] = 'application/octet-stream'; }
    else if (data) { opt.body = JSON.stringify(data); opt.headers['Content-Type'] = 'application/json'; }
    return new Promise(function (resolve, reject) {
      var done = false;
      var t = setTimeout(function () { if (!done) { done = true; reject(new Error('timeout')); } }, path === '/api/state' ? 6000 : 40000);
      fetch(BASE + path, opt).then(function (r) {
        if (done) return;
        done = true; clearTimeout(t);
        resolve(r);
      }, function (e) { if (!done) { done = true; clearTimeout(t); reject(e); } });
    });
  }
  function apiJson(method, path, data) {
    return api(method, path, data).then(function (r) {
      if (r.status === 401) { showLogin(''); throw new Error('login'); }
      if (r.status === 429) { showLogin('Слишком много попыток, подождите минуту'); throw new Error('blocked'); }
      return r.json();
    });
  }

  var toastTimer = null;
  function toast(t, ms) {
    var e = $('toast');
    e.textContent = t;
    e.className = 'on';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { e.className = ''; }, ms || 3500);
  }

  function showLogin(msg) {
    $('login').className = 'on';
    $('err').textContent = msg || '';
  }
  $('enter').onclick = function () {
    var code = $('code').value.replace(/\D/g, '');
    $('err').textContent = '';
    api('POST', '/api/login', { code: code }).then(function (r) {
      if (r.status === 401) { $('err').textContent = 'Неверный код'; return; }
      if (r.status === 429) { $('err').textContent = 'Слишком много попыток, подождите минуту'; return; }
      return r.json().then(function (j) {
        token = j.token || '';
        try { localStorage.setItem('jtoken', token); } catch (e) {}
        // Адрес с токеном: если добавить страницу «На экран Домой», устройство останется запомненным.
        if (!BASE) { try { history.replaceState(null, '', '/?k=' + token); } catch (e) {} }
        $('login').className = '';
        $('code').value = '';
        poll();
      });
    }, function () { $('err').textContent = 'Нет связи с компьютером'; });
  };

  // ---------- режимы Ambient / Control ----------
  var view = 'amb';
  var lastTouch = Date.now();
  function setView(v) {
    view = v;
    body.className = (v === 'amb' ? 'amb' : 'ctl') + (hasStage ? ' has-stage' : '');
    placeCore();
    lastTouch = Date.now();
    if (v === 'ctl') setTimeout(function () { scrollLog(); resizeMaps(); }, 750);
  }
  function placeCore() {
    var w = window.innerWidth, h = window.innerHeight;
    var x, y, s;
    if (view === 'amb') {
      var size = Math.min(230, Math.min(w, h) * 0.34);
      s = size / 300;
      x = (w - size) / 2;
      y = Math.max(20, h * 0.5 - size - 80);
      layoutAmbient(y + size);
    } else {
      s = 0.16; x = 14; y = 3;
    }
    var tf = 'translate3d(' + Math.round(x) + 'px,' + Math.round(y) + 'px,0) scale(' + s + ')';
    $('core').style.webkitTransform = tf;
    $('core').style.transform = tf;
  }
  function layoutAmbient(coreBottom) {
    $('clock').style.top = (coreBottom + 10) + 'px';
    $('date').style.top = (coreBottom + 10 + 74) + 'px';
    $('hint').style.top = (coreBottom + 10 + 100) + 'px';
    // Телефон: виджеты идут столбиком под часами и прокручиваются.
    $('widgets').style.top = window.innerWidth < 600 ? (coreBottom + 10 + 128) + 'px' : '';
  }
  window.addEventListener('resize', function () { placeCore(); resizeMaps(); });
  window.addEventListener('orientationchange', function () { setTimeout(function () { placeCore(); resizeMaps(); }, 350); });
  ['touchstart', 'mousedown', 'keydown'].forEach(function (ev) {
    document.addEventListener(ev, function () { lastTouch = Date.now(); }, true);
  });
  $('b-amb').onclick = function () { setView('amb'); };

  // ---------- часы и виджеты ----------
  function tick() {
    var n = new Date();
    var hh = n.getHours(), mm = n.getMinutes();
    $('clock').textContent = (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
    var days = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
    var mons = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
    $('date').textContent = days[n.getDay()] + ', ' + n.getDate() + ' ' + mons[n.getMonth()];
  }
  setInterval(tick, 5000); tick();

  var WMO = { 0: 'ясно', 1: 'почти ясно', 2: 'переменная облачность', 3: 'пасмурно', 45: 'туман', 48: 'туман', 51: 'морось', 53: 'морось', 55: 'морось', 61: 'дождь', 63: 'дождь', 65: 'сильный дождь', 71: 'снег', 73: 'снег', 75: 'сильный снег', 77: 'снежные зёрна', 80: 'ливень', 81: 'ливень', 82: 'сильный ливень', 85: 'снегопад', 86: 'снегопад', 95: 'гроза', 96: 'гроза с градом', 99: 'гроза с градом' };
  function weather() {
    fetch('https://api.open-meteo.com/v1/forecast?latitude=43.25&longitude=76.95&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&timezone=auto')
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var c = j && j.current;
        if (!c) return;
        $('w-temp').textContent = Math.round(c.temperature_2m) + '°';
        $('w-desc').textContent = 'Алматы, ' + (WMO[c.weather_code] || '') + ', ощущается ' + Math.round(c.apparent_temperature) + '°, ветер ' + Math.round(c.wind_speed_10m) + ' км/ч';
      }, function () {});
  }
  weather(); setInterval(weather, 600000);

  // ---------- курсы ----------
  function fmt(n, d) { return n == null || isNaN(n) ? '--' : n.toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d }); }
  function arrow(e, v) {
    if (v == null || isNaN(v)) { e.className = 'ar'; e.textContent = '– 1ч'; return; }
    var up = v > 0.005, dn = v < -0.005;
    e.className = 'ar' + (up ? ' up' : dn ? ' dn' : '');
    e.textContent = (up ? '▲ ' : dn ? '▼ ' : '– ') + Math.abs(v).toFixed(2) + '%';
  }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function applyRates(j) {
    $('r-btc').textContent = fmt(j.btc, 0);
    var hr = j.hr || {};
    arrow($('a-btc'), hr.btc); arrow($('a-eur'), hr.eur); arrow($('a-kzt'), hr.kzt);
    $('r-eur').textContent = fmt(j.eurusd, 4);
    $('r-kzt').textContent = fmt(j.usdkzt, 2) + ' ₸';
  }
  function showCachedRates() {
    try { var c = JSON.parse(lsGet('jrates') || 'null'); if (c) applyRates(c); } catch (e) {}
  }
  // Без компьютера: iPad берёт цены напрямую (Binance для BTC, open.er-api.com для евро и тенге).
  function directRates() {
    var out = { btc: null, eurusd: null, usdkzt: null, hr: { btc: null, eur: null, kzt: null } };
    var cached = null;
    try { cached = JSON.parse(lsGet('jrates') || 'null'); } catch (e) {}
    var p1 = fetch('https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1m&limit=61').then(function (r) { return r.json(); }).then(function (k) {
      var o = parseFloat(k[0][1]), c = parseFloat(k[k.length - 1][4]);
      out.btc = c; out.hr.btc = (c - o) / o * 100;
    }).catch(function () {});
    var p2 = fetch('https://open.er-api.com/v6/latest/USD').then(function (r) { return r.json(); }).then(function (j) {
      out.usdkzt = j.rates.KZT; out.eurusd = 1 / j.rates.EUR;
    }).catch(function () {});
    Promise.all([p1, p2]).then(function () {
      if (out.btc == null && out.usdkzt == null) return;
      if (cached) {
        if (out.btc == null) { out.btc = cached.btc; out.hr.btc = null; }
        if (out.usdkzt == null) { out.usdkzt = cached.usdkzt; out.eurusd = cached.eurusd; }
      }
      applyRates(out);
      lsSet('jrates', JSON.stringify(out));
    });
  }
  function rates() {
    if (!online) return directRates();
    api('GET', '/api/rates').then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || (j.btc == null && j.usdkzt == null)) return directRates();
      applyRates(j);
      lsSet('jrates', JSON.stringify(j));
    }, directRates);
  }
  setInterval(rates, 90000);

  // ---------- ежедневные задачи ----------
  var tasks = [];
  try { tasks = JSON.parse(lsGet('jtasks') || '[]'); } catch (e) { tasks = []; }
  function today() { var n = new Date(); return n.getFullYear() + '-' + (n.getMonth() < 9 ? '0' : '') + (n.getMonth() + 1) + '-' + (n.getDate() < 10 ? '0' : '') + n.getDate(); }
  function cacheTasks() { lsSet('jtasks', JSON.stringify(tasks)); }
  // Задачи всегда сохраняются на iPad; на компьютер уходят, когда он в сети.
  function syncTasks() {
    if (!online) return;
    apiJson('POST', '/api/tasks', { tasks: tasks }).then(function (l) { tasks = l; cacheTasks(); lsSet('jtasks_dirty', '0'); renderTasks(); }, function () {});
  }
  function saveTasks() { cacheTasks(); lsSet('jtasks_dirty', '1'); syncTasks(); }
  function renderTasks() {
    var box = $('tasks'), td = today();
    var left = tasks.filter(function (t) { return t.doneDay !== td; }).length;
    $('t-cnt').textContent = ' — ' + left;
    box.innerHTML = '';
    if (!tasks.length) box.appendChild(el('div', 'small', 'Задач нет'));
    tasks.forEach(function (t, i) {
      var done = t.doneDay === td;
      var row = el('div', 'task' + (done ? ' done' : ''));
      var cb = el('span', 'cb', done ? '✓' : '');
      var tx = el('span', 'tx', t.text);
      var del = el('button', 'del', '×');
      row.onclick = function () { t.doneDay = done ? '' : td; renderTasks(); saveTasks(); };
      del.onclick = function (e) { e.stopPropagation(); tasks.splice(i, 1); renderTasks(); saveTasks(); };
      row.appendChild(cb); row.appendChild(tx); row.appendChild(del);
      box.appendChild(row);
    });
  }
  function loadTasks() {
    if (lsGet('jtasks_dirty') === '1') { syncTasks(); return; }
    apiJson('GET', '/api/tasks').then(function (l) { tasks = l; cacheTasks(); renderTasks(); }, function () {});
  }
  $('task-btn').onclick = function () {
    var v = $('task-in').value.replace(/^\s+|\s+$/g, '');
    if (!v) return;
    $('task-in').value = '';
    tasks.push({ id: 't' + Date.now(), text: v, doneDay: '' });
    renderTasks(); saveTasks();
  };
  $('task-in').onkeydown = function (e) { if (e.keyCode === 13) $('task-btn').onclick(); };

  // ---------- выключение компьютера ----------
  var pwrTimer = null;
  function pwrClose() { $('pwr').className = ''; clearInterval(pwrTimer); }
  $('power').onclick = function () {
    $('pwr-t').textContent = 'Выключить компьютер?';
    $('pwr-s').textContent = 'Сохраните работу. Включить его с iPad будет нельзя.';
    $('pwr-yes').style.display = '';
    $('pwr-no').textContent = 'ОТМЕНА';
    $('pwr').className = 'on';
  };
  $('pwr-no').onclick = function () {
    if ($('pwr-yes').style.display === 'none') apiJson('POST', '/api/power', { action: 'cancel' }).then(function () { toast('Выключение отменено', 2500); }, function () {});
    pwrClose();
  };
  $('pwr-yes').onclick = function () {
    apiJson('POST', '/api/power', { action: 'shutdown' }).then(function () {
      var left = 15;
      $('pwr-t').textContent = 'Выключение через ' + left + ' с';
      $('pwr-s').textContent = 'Можно отменить, пока идёт отсчёт.';
      $('pwr-yes').style.display = 'none';
      $('pwr-no').textContent = 'ОТМЕНИТЬ';
      pwrTimer = setInterval(function () { left--; $('pwr-t').textContent = left > 0 ? 'Выключение через ' + left + ' с' : 'Компьютер выключается'; if (left <= 0) clearInterval(pwrTimer); }, 1000);
    }, function () { toast('Не удалось отправить команду', 3000); });
  };

  // ---------- звёзды в фоне Ambient ----------
  var cv = $('stars'), cx = cv.getContext('2d');
  var stars = [];
  function initStars() {
    cv.width = window.innerWidth; cv.height = window.innerHeight;
    stars = [];
    var n = Math.round(cv.width * cv.height / 14000);
    for (var i = 0; i < n; i++) stars.push({ x: Math.random() * cv.width, y: Math.random() * cv.height, r: Math.random() * 1.5 + 0.3, v: Math.random() * 0.25 + 0.04, a: Math.random() * 0.6 + 0.15, p: Math.random() * 6 });
  }
  initStars();
  window.addEventListener('resize', initStars);
  var lastFrame = 0;
  function draw(ts) {
    requestAnimationFrame(draw);
    if (ts - lastFrame < 45) return;
    lastFrame = ts;
    cx.clearRect(0, 0, cv.width, cv.height);
    var amb = view === 'amb';
    cx.fillStyle = accent;
    for (var i = 0; i < stars.length; i++) {
      var s = stars[i];
      s.y -= s.v * (amb ? 1 : 0.3);
      if (s.y < -2) { s.y = cv.height + 2; s.x = Math.random() * cv.width; }
      s.p += 0.04;
      cx.globalAlpha = (amb ? 1 : 0.35) * s.a * (0.6 + 0.4 * Math.sin(s.p));
      cx.fillRect(s.x, s.y, s.r, s.r);
    }
    cx.globalAlpha = 1;
  }
  requestAnimationFrame(draw);

  // ---------- состояние ПК ----------
  var accent = '#f2d600';
  var rev = -1;
  var lastState = null;
  var online = false;
  var modesKey = '';
  var local = { rec: false, speak: false, think: false };

  function coreState(s) {
    var pill = (s && s.pill) || '';
    if (local.rec) return ['listen', 'СЛУШАЮ'];
    if (local.speak) return ['speak', 'ГОВОРЮ'];
    if (local.think || (s && s.busy) || /Распознаю|Думаю/.test(pill)) return ['think', 'ДУМАЮ'];
    if (/Слушаю/.test(pill)) return ['listen', 'ПК СЛУШАЕТ'];
    if (/Говорю/.test(pill)) return ['speak', 'ПК ГОВОРИТ'];
    return ['', 'ГОТОВ'];
  }
  function refreshCore() {
    var c = coreState(lastState);
    $('core').className = c[0];
    $('status').textContent = c[1];
    $('mic').className = local.rec ? 'rec' : '';
  }

  function renderModes(modes) {
    var key = JSON.stringify(Object.keys(modes || {}));
    if (key === modesKey) return;
    modesKey = key;
    ['modes', 'ambmodes'].forEach(function (id) {
      var box = $(id);
      box.innerHTML = '';
      Object.keys(modes || {}).forEach(function (k) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = (modes[k] && modes[k].title) || k;
        b.onclick = function () {
          b.className = 'run';
          apiJson('POST', '/api/mode', { mode: k }).then(function () { setTimeout(function () { b.className = ''; }, 1500); }, function () {});
        };
        box.appendChild(b);
      });
    });
  }

  var loadedExtra = false;
  var pollTimer = null;
  function poll() {
    clearTimeout(pollTimer);
    api('GET', '/api/state').then(function (r) {
      if (r.status === 401) { showLogin(''); online = false; return null; }
      return r.json();
    }).then(function (s) {
      if (!s) return;
      $('login').className = '';
      online = true;
      lastState = s;
      accent = s.accentHex || accent;
      body.style.setProperty('--a', accent);
      $('dot').className = 'dot ok';
      $('conn').textContent = s.secure ? 'СВЯЗЬ · HTTPS' : 'СВЯЗЬ';
      lsSet('jaccent', accent);
      if (s.say) {
        if (lastSayN === null) lastSayN = s.say.n;
        else if (s.say.n !== lastSayN) { lastSayN = s.say.n; if (asked && voiceOn && s.say.text && !fillerP) speak(s.say.text, true); }
      }
      renderModes(s.modes);
      if (!loadedExtra) { loadedExtra = true; rates(); loadTasks(); }
      refreshCore();
      if (s.rev !== rev) { rev = s.rev; loadDialog(); }
      else maybeSpeak();
      pollTimer = setTimeout(poll, s.busy ? 500 : 1500);
    }).catch(function () {
      online = false;
      loadedExtra = false;
      $('dot').className = 'dot bad';
      $('conn').textContent = 'ПК НЕ В СЕТИ · АВТОНОМНО';
      pollTimer = setTimeout(poll, 3000);
    });
    // из Control возвращаемся в Ambient, когда долго ничего не происходит
    if (view === 'ctl' && Date.now() - lastTouch > 180000 && !local.rec && !local.speak && !(lastState && lastState.busy)) setView('amb');
  }

  // ---------- диалог ----------
  var dlg = { id: null, messages: [], live: [], busy: false };
  var hasStage = false;
  var asked = null; // { base: число сообщений на момент вопроса }

  function loadDialog() {
    apiJson('GET', '/api/dialog').then(function (d) {
      if (dlg.id !== d.id) { clearStage(); }
      dlg = d;
      renderLog();
      // этапы текущей команды показываем сразу, пока Джарвис ещё думает
      if (d.busy && d.live && d.live.length) loadStages(d.live, true);
      var last = d.messages.length ? d.messages[d.messages.length - 1] : null;
      var bot = last && last.role === 'bot';
      if (!d.busy && bot && last.stages && last.stages.length && asked) loadStages(last.stages, true);
      var w = d.messages.length ? d.messages[0].text : '';
      maybeSpeak();
    }, function () {});
  }

  function scrollLog() { var l = $('log'); l.scrollTop = l.scrollHeight; }
  function mkMsg(role, text, extra) {
    var d = document.createElement('div');
    d.className = 'msg ' + (role === 'user' ? 'me' : 'bot');
    var s = document.createElement('small');
    s.textContent = role === 'user' ? 'ВЫ' : 'ДЖАРВИС';
    var t = document.createElement('div');
    t.className = 't';
    t.textContent = text;
    d.appendChild(s); d.appendChild(t);
    if (extra && ((extra.actions && extra.actions.length) || (extra.stages && extra.stages.length))) {
      var chips = document.createElement('div');
      chips.className = 'chips';
      (extra.actions || []).forEach(function (a) {
        var c = document.createElement('span'); c.className = 'chip'; c.textContent = a; chips.appendChild(c);
      });
      if (extra.stages && extra.stages.length) {
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'chip';
        b.textContent = 'Показать снова (' + extra.stages.length + ')';
        b.onclick = function () { loadStages(extra.stages, false); };
        chips.appendChild(b);
      }
      d.appendChild(chips);
    }
    return d;
  }
  function renderLog() {
    var log = $('log');
    var atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    log.innerHTML = '';
    dlg.messages.forEach(function (m) { log.appendChild(mkMsg(m.role, m.text, m)); });
    if (dlg.busy) {
      var th = document.createElement('div');
      th.className = 'msg bot';
      th.innerHTML = '<small>ДЖАРВИС</small><div class="t">Думаю...</div>';
      log.appendChild(th);
    }
    if (atBottom || dlg.busy) scrollLog();
  }

  // ---------- сцена (маршруты, таблицы, визуализации) ----------
  var stages = [], panels = [], activeTab = -1, stageSig = '';
  function clearStage() {
    stages = []; panels = []; activeTab = -1; stageSig = '';
    $('sbody').innerHTML = '';
    $('tabs').innerHTML = '';
    $('stagecol').className = 'hidden';
    hasStage = false;
    body.className = (view === 'amb' ? 'amb' : 'ctl');
  }
  function loadStages(list, keep) {
    var sig = list.map(function (s) { return (s.title || '') + s.type + (s.html ? s.html.length : ''); }).join('|');
    if (keep && sig === stageSig) return;
    var prev = activeTab;
    stageSig = sig;
    stages = list;
    panels = [];
    $('sbody').innerHTML = '';
    var tabs = $('tabs');
    tabs.innerHTML = '';
    list.forEach(function (st, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = (i + 1) + '. ' + String(st.title || (st.type === 'table' ? 'Таблица' : st.type === 'html' ? 'Визуализация' : 'Страница')).replace(/^Маршрут:\s*/, '');
      b.onclick = function () { activate(i); };
      tabs.appendChild(b);
    });
    tabs.className = list.length < 2 ? 'single' : '';
    hasStage = list.length > 0;
    $('stagecol').className = hasStage ? '' : 'hidden';
    body.className = (view === 'amb' ? 'amb' : 'ctl') + (hasStage ? ' has-stage' : '');
    if (hasStage) activate(keep && prev >= 0 && prev < list.length ? prev : list.length > 1 && keep ? list.length - 1 : 0);
  }
  function activate(i) {
    activeTab = i;
    var btns = $('tabs').children;
    for (var k = 0; k < btns.length; k++) btns[k].className = k === i ? 'on' : '';
    for (var j = 0; j < panels.length; j++) if (panels[j]) panels[j].style.display = j === i ? '' : 'none';
    if (!panels[i]) {
      panels[i] = buildPanel(stages[i]);
      $('sbody').appendChild(panels[i]);
      if (panels[i]._init) panels[i]._init();
    }
    panels[i].style.display = '';
    $('stitle').textContent = stages[i].title || '';
    if (panels[i]._map) setTimeout(function () { panels[i]._map.invalidateSize(); if (panels[i]._fit) panels[i]._fit(); }, 60);
  }
  function resizeMaps() {
    panels.forEach(function (p) { if (p && p._map) { p._map.invalidateSize(); } });
  }
  $('sclose').onclick = function () { $('stagecol').className = 'hidden'; hasStage = false; body.className = (view === 'amb' ? 'amb' : 'ctl'); };
  $('sfull').onclick = function () {
    var c = $('stagecol');
    var full = /full/.test(c.className);
    c.className = full ? '' : 'full';
    $('sfull').textContent = full ? 'НА ВЕСЬ ЭКРАН' : 'СВЕРНУТЬ';
    setTimeout(resizeMaps, 100);
  };

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function openLink(url, label) {
    var a = el('a', '', label);
    a.href = url; a.target = '_blank'; a.rel = 'noopener';
    return a;
  }
  function buildPanel(p) {
    if (p.type === 'html') {
      var f = document.createElement('iframe');
      f.setAttribute('sandbox', 'allow-scripts');
      f.srcdoc = p.html || '';
      return f;
    }
    if (p.type === 'table') {
      var wrap = el('div', 'tbl');
      var t = document.createElement('table');
      var head = document.createElement('tr');
      (p.columns || []).forEach(function (c) { head.appendChild(el('th', '', c)); });
      t.appendChild(head);
      (p.rows || []).forEach(function (row) {
        var tr = document.createElement('tr');
        row.forEach(function (cell) { tr.appendChild(el('td', '', cell)); });
        t.appendChild(tr);
      });
      wrap.appendChild(t);
      if (p.note) wrap.appendChild(el('div', 'note', p.note));
      return wrap;
    }
    if (p.route && p.route.line && p.route.line.length && window.L) {
      var box = el('div', 'map');
      var bar = el('div', 'routebar');
      bar.appendChild(el('div', '', p.route.from.label + ' → ' + p.route.to.label));
      bar.appendChild(el('div', '', p.route.km + ' км · около ' + p.route.min + ' мин на машине'));
      bar.appendChild(openLink(p.url, 'ОТКРЫТЬ КАРТУ'));
      var holder = el('div', '');
      holder.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%';
      box.appendChild(holder);
      box.appendChild(bar);
      box._init = function () {
        var map = L.map(holder, { zoomControl: false });
        L.control.zoom({ position: 'bottomright' }).addTo(map);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, className: 'darktiles', attribution: '© OpenStreetMap' }).addTo(map);
        var line = L.polyline(p.route.line, { color: accent, weight: 6, opacity: 0.92 }).addTo(map);
        L.circleMarker([p.route.from.lat, p.route.from.lon], { radius: 9, color: '#0e0e11', weight: 3, fillColor: '#6fb1ff', fillOpacity: 1 }).addTo(map).bindTooltip(p.route.from.label, { permanent: true, direction: 'top' });
        L.circleMarker([p.route.to.lat, p.route.to.lon], { radius: 9, color: '#0e0e11', weight: 3, fillColor: accent, fillOpacity: 1 }).addTo(map).bindTooltip(p.route.to.label, { permanent: true, direction: 'top' });
        box._fit = function () { map.fitBounds(line.getBounds(), { padding: [50, 50] }); };
        box._map = map;
        box._fit();
      };
      return box;
    }
    // Остальные страницы: 2ГИС показываем внутри, остальным сайтам часто запрещено вставляться в рамку.
    var host = '';
    try { host = new URL(p.url).hostname; } catch (e) {}
    if (/(^|\.)2gis\./.test(host)) {
      var fr = document.createElement('iframe');
      fr.src = p.url;
      return fr;
    }
    var card = el('div', 'card');
    card.appendChild(el('div', 'big', p.title || host));
    card.appendChild(el('div', '', host));
    card.appendChild(openLink(p.url, 'ОТКРЫТЬ СТРАНИЦУ'));
    return card;
  }

  // ---------- голос: запись ----------
  var actx = null;
  function ensureCtx() {
    if (!actx) { var C = window.AudioContext || window.webkitAudioContext; actx = new C(); }
    if (actx.state === 'suspended') actx.resume();
    return actx;
  }
  ['touchend', 'click'].forEach(function (ev) {
    document.addEventListener(ev, function () { if (actx && actx.state !== 'running') actx.resume(); }, true);
  });

  var micStream = null, srcNode = null, procNode = null, chunks = [], rate = 44100;
  var heardAt = 0, lastLoud = 0, recStart = 0, floor = 0, nChunks = 0, firstLoudChunk = -1;
  function micAvailable() {
    return window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
  }
  function startRec() {
    if (local.rec) return;
    if (!micAvailable()) {
      var s = lastState;
      toast(s && s.httpsReady ? 'Для микрофона откройте https://' + location.hostname + ':' + s.httpsPort : 'Микрофон недоступен. Можно писать текстом или диктовать клавиатурой iPad.', 6000);
      return;
    }
    stopSpeech();
    var ctx = ensureCtx();
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      micStream = stream;
      rate = ctx.sampleRate;
      srcNode = ctx.createMediaStreamSource(stream);
      procNode = ctx.createScriptProcessor(4096, 1, 1);
      chunks = []; nChunks = 0; heardAt = 0; lastLoud = 0; floor = 0; firstLoudChunk = -1;
      recStart = Date.now();
      procNode.onaudioprocess = onAudio;
      srcNode.connect(procNode);
      procNode.connect(ctx.destination);
      local.rec = true;
      $('liveline').className = 'on';
      $('liveline').textContent = '● Слушаю...';
      refreshCore();
    }, function (err) {
      var name = (err && err.name) || 'ошибка';
      var msg;
      if (window.navigator.standalone) msg = 'Панель открыта с экрана «Домой»: в таком режиме iOS 12 не даёт микрофон. Откройте адрес в обычной вкладке Safari.';
      else if (name === 'NotAllowedError' || name === 'SecurityError') msg = 'Микрофон запрещён для этой страницы. Настройки, Safari, Настройки веб-сайтов, Микрофон: выберите «Спрашивать» или «Разрешить», потом обновите страницу. (' + name + ')';
      else if (name === 'NotFoundError') msg = 'Микрофон не найден. (' + name + ')';
      else msg = 'Не удалось включить микрофон. (' + name + ')';
      toast(msg, 9000);
    });

  }
  function onAudio(e) {
    if (!local.rec) return;
    var d = new Float32Array(e.inputBuffer.getChannelData(0));
    chunks.push(d);
    var s = 0;
    for (var i = 0; i < d.length; i += 4) s += d[i] * d[i];
    var rms = Math.sqrt(s / (d.length / 4));
    var lv = $('lv');
    var sc = 1 + Math.min(1.6, rms * 14);
    lv.style.webkitTransform = 'scale(' + sc + ')'; lv.style.transform = 'scale(' + sc + ')';
    nChunks++;
    if (nChunks <= 3) floor = Math.max(floor, rms);
    var th = Math.min(0.05, Math.max(0.014, floor * 2.6));
    var now = Date.now();
    if (nChunks > 3 && rms > th) {
      if (!heardAt) { heardAt = now; firstLoudChunk = nChunks - 1; }
      lastLoud = now;
    }
    var sec = (now - recStart) / 1000;
    if (heardAt && now - lastLoud > 1300) return stopRec();
    if (!heardAt && sec > 7) return stopRec();
    if (sec > 28) return stopRec();
    $('liveline').textContent = '● Слушаю... ' + sec.toFixed(1) + ' с';
  }
  function releaseMic() {
    try { if (procNode) { procNode.onaudioprocess = null; procNode.disconnect(); } } catch (e) {}
    try { if (srcNode) srcNode.disconnect(); } catch (e) {}
    try { if (micStream) micStream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
    procNode = srcNode = micStream = null;
    var lv = $('lv');
    lv.style.webkitTransform = ''; lv.style.transform = '';
  }
  function toPCM16(list, fromRate, startChunk) {
    var from = Math.max(0, startChunk - 3);
    var total = 0, i, j;
    for (i = from; i < list.length; i++) total += list[i].length;
    var all = new Float32Array(total), o = 0;
    for (i = from; i < list.length; i++) { all.set(list[i], o); o += list[i].length; }
    var ratio = fromRate / 16000;
    var n = Math.floor(total / ratio);
    var out = new Int16Array(n);
    for (i = 0; i < n; i++) {
      var a = Math.floor(i * ratio), b = Math.max(a + 1, Math.floor((i + 1) * ratio)), sum = 0;
      for (j = a; j < b && j < total; j++) sum += all[j];
      var v = sum / (b - a);
      v = Math.max(-1, Math.min(1, v));
      out[i] = v < 0 ? v * 32768 : v * 32767;
    }
    return out;
  }
  var HALLU = ['продолжение следует', 'субтитры', 'спасибо за просмотр', 'редактор субтитров', 'подписывайтесь'];
  function stopRec() {
    if (!local.rec) return;
    local.rec = false;
    var heard = !!heardAt, list = chunks, r = rate, fc = firstLoudChunk;
    releaseMic();
    chunks = [];
    if (!heard) {
      $('liveline').className = ''; $('liveline').textContent = '';
      toast('Не услышал речь. Нажмите на ядро и повторите.', 3000);
      refreshCore();
      return;
    }
    local.think = true; refreshCore();
    $('liveline').textContent = 'Распознаю...';
    var pcm = toPCM16(list, r, fc);
    api('POST', '/api/stt', null, pcm.buffer).then(function (resp) {
      if (resp.status === 401) { showLogin(''); throw new Error('login'); }
      return resp.json();
    }).then(function (j) {
      var text = ((j && j.text) || '').replace(/[\s,.!?:;-]+$/, '').trim();
      var low = text.toLowerCase();
      var bad = text.length < 2 || HALLU.some(function (h) { return low.indexOf(h) >= 0; });
      if (bad) {
        local.think = false; refreshCore();
        $('liveline').className = ''; $('liveline').textContent = '';
        toast('Не расслышал. Нажмите на ядро и повторите.', 3000);
        return;
      }
      $('liveline').textContent = 'Услышал: ' + text;
      sendText(text);
    }, function () {
      local.think = false; refreshCore();
      $('liveline').className = ''; $('liveline').textContent = '';
      toast('Не удалось распознать речь. Проверьте связь с компьютером.', 4000);
    });
  }

  // ---------- голос: ответ ----------
  // Воспроизводим обычным <audio>, а не Web Audio: на iPhone/iPad Web Audio глушится переключателем «Без звука»
  // и засыпает после записи с микрофона. Элемент разблокируется первым касанием и потом играет сам.
  var speakToken = 0, curFin = null;
  var ttsEl = new Audio();
  ttsEl.preload = 'auto';
  var ttsUnlocked = false;
  var SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
  function unlockAudio() {
    if (ttsUnlocked) return;
    ttsUnlocked = true;
    try {
      ttsEl.src = SILENT;
      var p = ttsEl.play();
      if (p && p.catch) p.catch(function () { ttsUnlocked = false; });
    } catch (e) { ttsUnlocked = false; }
    try { if (window.speechSynthesis && window.SpeechSynthesisUtterance) { var u0 = new SpeechSynthesisUtterance(''); u0.volume = 0; window.speechSynthesis.speak(u0); } } catch (e) {}
  }
  ['touchend', 'click'].forEach(function (ev) { document.addEventListener(ev, unlockAudio, true); });
  var stopEpoch = 0, fillerP = null, lastSayN = null;
  function stopSpeech() {
    stopEpoch++; fillerP = null;
    speakToken++;
    try { ttsEl.pause(); ttsEl.removeAttribute('src'); } catch (e) {}
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}
    if (curFin) curFin();
    if (local.speak) { local.speak = false; refreshCore(); }
  }
  function splitSentences(t) {
    var parts = t.replace(/\s+/g, ' ').match(/[^.!?…]+[.!?…]*\s*/g) || [t];
    var out = [], cur = '';
    parts.forEach(function (p) {
      if (cur && (cur + p).length > 230) { out.push(cur.trim()); cur = ''; }
      cur += p;
    });
    if (cur.trim()) out.push(cur.trim());
    return out;
  }
  function fetchSpeech(text) {
    return api('POST', '/api/tts', { text: text }).then(function (r) {
      if (!r.ok) throw new Error('tts');
      return r.arrayBuffer();
    }).then(function (buf) {
      return URL.createObjectURL(new Blob([buf], { type: 'audio/mpeg' }));
    }).catch(function () { return null; });
  }
  // Играет один кусок. true = прозвучал, false = не получилось (нет звука, ошибка, остановили).
  function playOne(url, token) {
    return new Promise(function (resolve) {
      if (token !== speakToken) { try { URL.revokeObjectURL(url); } catch (e) {} return resolve(true); }
      var done = false, guard = null;
      function fin(ok) {
        if (done) return;
        done = true; clearTimeout(guard);
        ttsEl.onended = ttsEl.onerror = null;
        if (curFin === fin) curFin = null;
        try { URL.revokeObjectURL(url); } catch (e) {}
        resolve(ok === true);
      }
      curFin = fin;
      ttsEl.onended = function () { fin(true); }; ttsEl.onerror = function () { fin(false); };
      guard = setTimeout(function () { fin(false); }, 90000);
      if (!voiceOn) return fin(true);
      ttsEl.src = url;
      var p = ttsEl.play();
      if (p && p.catch) p.catch(function () { fin(false); });
    });
  }
  // Запасной голос: речь самого iPad/телефона, если ПК не отвечает или звук из сети не запустился.
  function speakLocal(text) {
    return new Promise(function (resolve) {
      try {
        var s = window.speechSynthesis;
        if (!s || !window.SpeechSynthesisUtterance) return resolve(false);
        var vs = s.getVoices(), v = null, i;
        for (i = 0; i < vs.length; i++) if (/^ru/i.test(vs[i].lang)) { v = vs[i]; break; }
        var u = new SpeechSynthesisUtterance(text);
        u.lang = 'ru-RU';
        if (v) u.voice = v;
        var done = false;
        function fin(ok) { if (done) return; done = true; if (curFin === fin2) curFin = null; resolve(ok); }
        function fin2() { try { s.cancel(); } catch (e) {} fin(false); }
        curFin = fin2;
        u.onend = function () { fin(true); }; u.onerror = function () { fin(false); };
        s.speak(u);
      } catch (e) { resolve(false); }
    });
  }
  // Фраза-отклик играет сразу, итоговый ответ ждёт, пока она договорит (и отменяется, если нажали стоп).
  function speak(text, isFiller) {
    var epoch = stopEpoch;
    if (isFiller) {
      var fp = runSpeak(text);
      fillerP = fp;
      fp.then(function () { if (fillerP === fp) fillerP = null; });
      return fp;
    }
    var wait = fillerP || Promise.resolve();
    return wait.then(function () { if (epoch === stopEpoch) return runSpeak(text); });
  }
  function runSpeak(text) {
    var token = ++speakToken;
    var parts = splitSentences(text);
    var jobs = parts.map(fetchSpeech);
    var good = 0, bad = 0;
    local.speak = true; refreshCore();
    var chain = Promise.resolve();
    jobs.forEach(function (j, i) {
      chain = chain.then(function () { return j; }).then(function (url) {
        if (token !== speakToken) return;
        // Не пришло с ПК: просим ещё раз; не вышло или не заиграло: говорим голосом самого устройства.
        var got = url ? Promise.resolve(url) : fetchSpeech(parts[i]);
        return got.then(function (u) {
          if (token !== speakToken) return true;
          return u ? playOne(u, token) : false;
        }).then(function (ok) {
          if (token !== speakToken) return true;
          return ok ? true : speakLocal(parts[i]);
        }).then(function (ok) {
          if (ok) good++; else bad++;
          return new Promise(function (r) { setTimeout(r, 90); });
        });
      });
    });
    return chain.then(function () {
      if (token !== speakToken) return;
      local.speak = false; refreshCore();
      if (bad && !good) toast('Голос не заиграл. Проверьте звук и переключатель «Без звука», нажмите на экран и повторите. Ответ выше текстом.', 6000);
    });
  }
  var voiceOn = true;
  try { voiceOn = localStorage.getItem('jvoice') !== '0'; } catch (e) {}
  function renderVoice() { $('b-voice').className = 'ico' + (voiceOn ? '' : ' mute'); }
  renderVoice();
  $('b-voice').onclick = function () {
    voiceOn = !voiceOn;
    try { localStorage.setItem('jvoice', voiceOn ? '1' : '0'); } catch (e) {}
    if (!voiceOn) stopSpeech();
    renderVoice();
    toast(voiceOn ? 'Голос на iPad включён' : 'Голос на iPad выключен: ответы только текстом', 2000);
  };
  function maybeSpeak() {
    if (!asked || dlg.busy) return;
    var ms = dlg.messages;
    if (ms.length < asked.base + 2) return;
    var last = ms[ms.length - 1];
    if (last.role !== 'bot') return;
    var text = last.text;
    asked = null;
    local.think = false; refreshCore();
    $('liveline').className = ''; $('liveline').textContent = '';
    if (voiceOn && text) speak(text);
  }

  // ---------- отправка команд ----------
  function sendText(text) {
    ensureCtx();
    asked = { base: dlg.messages.length };
    local.think = true; refreshCore();
    var ll = $('liveline');
    ll.className = 'on'; if (!/^Услышал/.test(ll.textContent)) ll.textContent = 'Отправляю...';
    apiJson('POST', '/api/ask', { text: text }).then(function (r) {
      if (!r.ok) {
        asked = null; local.think = false; refreshCore();
        ll.className = ''; ll.textContent = '';
        toast('Джарвис ещё занят предыдущей командой. Подождите секунду.', 3000);
        return;
      }
      rev = -1; // принудительно подтянуть диалог
      clearTimeout(pollTimer); poll();
    }, function () {
      asked = null; local.think = false; refreshCore();
      toast('Не удалось отправить команду.', 3000);
    });
  }
  function submitText() {
    var t = $('text').value.replace(/^\s+|\s+$/g, '');
    if (!t) return;
    $('text').value = '';
    $('text').blur();
    stopSpeech();
    sendText(t);
  }
  $('send').onclick = submitText;
  $('text').onkeydown = function (e) { if (e.keyCode === 13) submitText(); };

  $('mic').onclick = function () {
    lastTouch = Date.now();
    if (local.rec) { stopRec(); return; }
    stopSpeech();
    startRec();
  };

  // ядро: нажатие = слушать (в Ambient сначала переходим в Control)
  $('core').onclick = function () {
    lastTouch = Date.now();
    if (local.rec) { stopRec(); return; }
    if (local.speak) { stopSpeech(); return; }
    if (view === 'amb') setView('ctl');
    startRec();
  };

  // ---------- кнопки ----------
  $('b-new').onclick = function () {
    stopSpeech();
    // Плюс сразу открывает чистый диалог и ставит курсор в строку: можно печатать, не нажимая на ядро.
    if (view === 'amb') setView('ctl');
    clearStage();
    setTimeout(function () { try { $('text').focus(); } catch (e) {} }, 60);
    apiJson('POST', '/api/new', {}).then(function () { rev = -1; poll(); }, function () { toast('Нет связи с компьютером: диалог не создан', 3000); });
  };
  $('b-pc').onclick = function () { apiJson('POST', '/api/show', {}).then(function () { toast('Окно открыто на компьютере', 1800); }, function () {}); };
  $('b-hist').onclick = function () {
    var d = $('drawer');
    if (d.className.indexOf('closed') < 0) { d.className = 'closed'; return; }
    apiJson('GET', '/api/history').then(function (list) {
      var box = $('dlist');
      box.innerHTML = '';
      if (!list.length) box.appendChild(el('div', '', 'Пока пусто.'));
      list.forEach(function (it) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = it.current ? 'cur' : '';
        var t = el('b', '', it.title);
        var s = el('small', '', (it.current ? 'ОТКРЫТ · ' : '') + new Date(it.updated).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' · сообщений: ' + it.n);
        b.appendChild(t); b.appendChild(s);
        b.onclick = function () {
          stopSpeech();
          apiJson('POST', '/api/open', { id: it.id }).then(function () { clearStage(); rev = -1; $('drawer').className = 'closed'; poll(); }, function () {});
        };
        box.appendChild(b);
      });
      d.className = '';
    }, function () {});
  };
  $('dclose').onclick = function () { $('drawer').className = 'closed'; };

  // ---------- старт ----------
  placeCore();
  setView('amb');
  var ca = lsGet('jaccent');
  if (ca) { accent = ca; body.style.setProperty('--a', ca); }
  renderTasks(); showCachedRates(); rates();
  // На версии с GitHub нажатие на надпись связи позволяет указать другой адрес ноутбука (например, по IP).
  if (HOSTED) {
    $('conn').onclick = function () {
      var v = window.prompt('Адрес ноутбука (https://...:8766):', BASE);
      if (v && /^https:\/\/[^\s\/]+$/.test(v)) { BASE = v; try { localStorage.setItem('pcbase', v); } catch (e) {} poll(); }
    };
  }
  if ('serviceWorker' in navigator && location.protocol === 'https:') { try { navigator.serviceWorker.register('sw.js').catch(function () {}); } catch (e) {} }
  if (token) poll(); else {
    // без токена всё равно пробуем: вдруг cookie уже есть
    poll();
  }
})();
