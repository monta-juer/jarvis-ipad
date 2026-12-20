/* JARVIS standalone: часы, погода, рынок и задачи без ноутбука. Safari 12: без ?. и ??. */
(function () {
  'use strict';
  function $(id) { return document.getElementById(id); }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  // ---------- тема: нажатие на ядро меняет цвет ----------
  var THEMES = ['#f2d600', '#2ee6c8', '#ff7a2f'];
  var accent = lsGet('accent') || THEMES[0];
  function setAccent(c) { accent = c; document.body.style.setProperty('--a', c); lsSet('accent', c); }
  setAccent(accent);
  $('core').onclick = function () { setAccent(THEMES[(THEMES.indexOf(accent) + 1) % THEMES.length]); };

  // ---------- часы ----------
  function tick() {
    var n = new Date(), h = n.getHours(), m = n.getMinutes();
    $('clock').textContent = (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
    var days = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
    var mons = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
    $('date').textContent = days[n.getDay()] + ', ' + n.getDate() + ' ' + mons[n.getMonth()];
  }
  setInterval(tick, 5000); tick();

  // ---------- погода (open-meteo, Алматы) ----------
  var WMO = { 0: 'ясно', 1: 'почти ясно', 2: 'переменная облачность', 3: 'пасмурно', 45: 'туман', 48: 'туман', 51: 'морось', 53: 'морось', 55: 'морось', 61: 'дождь', 63: 'дождь', 65: 'сильный дождь', 71: 'снег', 73: 'снег', 75: 'сильный снег', 77: 'снежные зёрна', 80: 'ливень', 81: 'ливень', 82: 'сильный ливень', 85: 'снегопад', 86: 'снегопад', 95: 'гроза', 96: 'гроза с градом', 99: 'гроза с градом' };
  function showWeather(c) {
    $('w-temp').textContent = Math.round(c.temperature_2m) + '°';
    $('w-desc').textContent = 'Алматы, ' + (WMO[c.weather_code] || '') + ', ощущается ' + Math.round(c.apparent_temperature) + '°, ветер ' + Math.round(c.wind_speed_10m) + ' км/ч';
  }
  function weather() {
    fetch('https://api.open-meteo.com/v1/forecast?latitude=43.25&longitude=76.95&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&timezone=auto')
      .then(function (r) { return r.json(); })
      .then(function (j) { if (j && j.current) { showWeather(j.current); lsSet('weather', JSON.stringify(j.current)); setNet(true); } })
      .catch(function () { setNet(false); });
  }
  try { var wc = JSON.parse(lsGet('weather') || 'null'); if (wc) showWeather(wc); } catch (e) {}
  weather(); setInterval(weather, 600000);

  function setNet(ok) { $('net').textContent = ok ? '' : 'ОФЛАЙН · ПОКАЗАНЫ ПОСЛЕДНИЕ ДАННЫЕ'; }

  // ---------- рынок: BTC/USDT (Binance), EUR/USD и USD/KZT (open.er-api.com) ----------
  function fmt(n, d) { return n == null || isNaN(n) ? '--' : n.toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d }); }
  function arrow(e, v) {
    if (v == null || isNaN(v)) { e.className = 'ar'; e.textContent = '– 1ч'; return; }
    var up = v > 0.005, dn = v < -0.005;
    e.className = 'ar' + (up ? ' up' : dn ? ' dn' : '');
    e.textContent = (up ? '▲ ' : dn ? '▼ ' : '– ') + Math.abs(v).toFixed(2) + '%';
  }
  function showRates(j) {
    $('r-btc').textContent = fmt(j.btc, 0);
    $('r-eur').textContent = fmt(j.eurusd, 4);
    $('r-kzt').textContent = fmt(j.usdkzt, 2) + ' ₸';
    var hr = j.hr || {};
    arrow($('a-btc'), hr.btc); arrow($('a-eur'), hr.eur); arrow($('a-kzt'), hr.kzt);
  }
  // Для евро и тенге почасовых данных без ключа нет: сравниваем с замером часовой давности, который страница записывает сама.
  function hourly(key, value) {
    var h = [];
    try { h = JSON.parse(lsGet('hist_' + key) || '[]'); } catch (e) { h = []; }
    var now = Date.now();
    h.push([now, value]);
    h = h.filter(function (p) { return now - p[0] < 4 * 3600000; });
    lsSet('hist_' + key, JSON.stringify(h));
    var old = null;
    for (var i = 0; i < h.length; i++) if (now - h[i][0] >= 3300000) old = h[i];
    return old ? (value - old[1]) / old[1] * 100 : null;
  }
  function rates() {
    var out = { btc: null, eurusd: null, usdkzt: null, hr: { btc: null, eur: null, kzt: null } };
    var cached = null;
    try { cached = JSON.parse(lsGet('rates') || 'null'); } catch (e) {}
    var p1 = fetch('https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1m&limit=61').then(function (r) { return r.json(); }).then(function (k) {
      var o = parseFloat(k[0][1]), c = parseFloat(k[k.length - 1][4]);
      out.btc = c; out.hr.btc = (c - o) / o * 100;
    }).catch(function () {});
    var p2 = fetch('https://open.er-api.com/v6/latest/USD').then(function (r) { return r.json(); }).then(function (j) {
      out.usdkzt = j.rates.KZT; out.eurusd = 1 / j.rates.EUR;
      out.hr.eur = hourly('eur', out.eurusd); out.hr.kzt = hourly('kzt', out.usdkzt);
    }).catch(function () {});
    Promise.all([p1, p2]).then(function () {
      if (out.btc == null && out.usdkzt == null) { setNet(false); return; }
      if (cached) {
        if (out.btc == null) { out.btc = cached.btc; out.hr.btc = null; }
        if (out.usdkzt == null) { out.usdkzt = cached.usdkzt; out.eurusd = cached.eurusd; out.hr.eur = null; out.hr.kzt = null; }
      }
      showRates(out);
      lsSet('rates', JSON.stringify(out));
      setNet(true);
    });
  }
  try { var rc = JSON.parse(lsGet('rates') || 'null'); if (rc) showRates(rc); } catch (e) {}
  rates(); setInterval(rates, 90000);

  // ---------- ежедневные задачи (хранятся на этом устройстве) ----------
  var tasks = [];
  try { tasks = JSON.parse(lsGet('tasks') || 'null'); } catch (e) { tasks = null; }
  if (!tasks) tasks = [];
  function today() { var n = new Date(); return n.getFullYear() + '-' + (n.getMonth() < 9 ? '0' : '') + (n.getMonth() + 1) + '-' + (n.getDate() < 10 ? '0' : '') + n.getDate(); }
  function save() { lsSet('tasks', JSON.stringify(tasks)); }
  function render() {
    var box = $('tasks'), td = today();
    var left = 0;
    for (var k = 0; k < tasks.length; k++) if (tasks[k].doneDay !== td) left++;
    $('t-cnt').textContent = ' — ' + left;
    box.innerHTML = '';
    if (!tasks.length) box.appendChild(el('div', 'small', 'Задач нет'));
    tasks.forEach(function (t, i) {
      var done = t.doneDay === td;
      var row = el('div', 'task' + (done ? ' done' : ''));
      var del = el('button', 'del', '×');
      row.onclick = function () { t.doneDay = done ? '' : td; save(); render(); };
      del.onclick = function (e) { e.stopPropagation(); tasks.splice(i, 1); save(); render(); };
      row.appendChild(el('span', 'cb', done ? '✓' : ''));
      row.appendChild(el('span', 'tx', t.text));
      row.appendChild(del);
      box.appendChild(row);
    });
  }
  function add() {
    var v = $('task-in').value.replace(/^\s+|\s+$/g, '');
    if (!v) return;
    $('task-in').value = '';
    tasks.push({ id: 't' + Date.now(), text: v.slice(0, 120), doneDay: '' });
    save(); render();
  }
  $('task-btn').onclick = add;
  $('task-in').onkeydown = function (e) { if (e.keyCode === 13) add(); };
  render();

  // ---------- звёзды ----------
  var cv = $('stars'), cx = cv.getContext('2d'), stars = [];
  function initStars() {
    cv.width = window.innerWidth; cv.height = window.innerHeight; stars = [];
    var n = Math.round(cv.width * cv.height / 14000);
    for (var i = 0; i < n; i++) stars.push({ x: Math.random() * cv.width, y: Math.random() * cv.height, r: Math.random() * 1.5 + 0.3, v: Math.random() * 0.25 + 0.04, a: Math.random() * 0.6 + 0.15, p: Math.random() * 6 });
  }
  initStars(); window.addEventListener('resize', initStars);
  var last = 0;
  function draw(ts) {
    requestAnimationFrame(draw);
    if (ts - last < 45) return;
    last = ts;
    cx.clearRect(0, 0, cv.width, cv.height);
    cx.fillStyle = accent;
    for (var i = 0; i < stars.length; i++) {
      var s = stars[i];
      s.y -= s.v; if (s.y < -2) { s.y = cv.height + 2; s.x = Math.random() * cv.width; }
      s.p += 0.04;
      cx.globalAlpha = s.a * (0.6 + 0.4 * Math.sin(s.p));
      cx.fillRect(s.x, s.y, s.r, s.r);
    }
    cx.globalAlpha = 1;
  }
  requestAnimationFrame(draw);

  // ---------- работа без сети: кэш страницы ----------
  if ('serviceWorker' in navigator) { try { navigator.serviceWorker.register('sw.js').catch(function () {}); } catch (e) {} }
})();
