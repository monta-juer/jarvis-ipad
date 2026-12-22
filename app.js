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
  // Запасной адрес для мобильного интернета: временный туннель, который панель запомнила дома.
  var TUN = '';
  try { TUN = localStorage.getItem('ptunnel') || ''; } catch (e) {}
  var useTun = false;
  function api(method, path, data, raw) {
    if (HOSTED && TUN) {
      var first = useTun ? TUN : BASE, second = useTun ? BASE : TUN;
      return api1(first, method, path, data, raw).then(function (r) { return r; }, function (e) {
        if (path !== '/api/state' && !useTun) throw e;
        return api1(second, method, path, data, raw).then(function (r) { useTun = !useTun; return r; });
      });
    }
    return api1(BASE, method, path, data, raw);
  }
  function api1(base, method, path, data, raw) {
    var opt = { method: method, headers: hdr(), credentials: base ? 'omit' : 'same-origin' };
    if (raw) { opt.body = raw; opt.headers['Content-Type'] = 'application/octet-stream'; }
    else if (data) { opt.body = JSON.stringify(data); opt.headers['Content-Type'] = 'application/json'; }
    return new Promise(function (resolve, reject) {
      var done = false;
      var t = setTimeout(function () { if (!done) { done = true; reject(new Error('timeout')); } }, path === '/api/state' ? 6000 : 40000);
      fetch(base + path, opt).then(function (r) {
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
  // Главный экран (Ambient): всё считается по реальным размерам, чтобы ничего не наезжало друг на друга.
  // Сверху шапка, ниже ядро, часы, дата и подсказка, внизу карточки (при нехватке места они прокручиваются).
  var ambSig = '';
  function placeCore() {
    var w = window.innerWidth, h = window.innerHeight;
    var x, y, s;
    if (view === 'amb') {
      var L = layoutAmbient(w, h);
      s = L.size / 300; x = (w - L.size) / 2; y = L.coreTop;
    } else {
      s = 0.16; x = 14; y = 3;
    }
    var tf = 'translate3d(' + Math.round(x) + 'px,' + Math.round(y) + 'px,0) scale(' + s + ')';
    $('core').style.webkitTransform = tf;
    $('core').style.transform = tf;
  }
  function layoutAmbient(w, h) {
    var wd = $('widgets'), ck = $('clock'), dt = $('date'), ht = $('hint');
    var y0 = $('bar').offsetHeight + 6;
    var bottomPad = 12;
    // реальная высота карточек
    wd.style.top = '0px'; wd.style.bottom = 'auto'; wd.style.maxHeight = 'none';
    var wh = wd.scrollHeight;
    var clockPx = w < 600 ? 52 : w < 900 ? 68 : 84;
    var dateH = 18, hintH = 18, gap = 8;
    var textH = clockPx + gap + dateH + 4 + hintH;
    var minCore = w < 600 ? 90 : 120;
    // сколько места карточкам: не больше половины экрана и столько, чтобы осталось место на ядро и часы
    var room = h - y0 - bottomPad - 14;
    var cap = Math.min(wh, Math.floor(room * 0.52));
    var upper = room - cap;
    var size = Math.min(230, w * 0.55, upper - textH - 16);
    if (size < minCore) {
      // тесно: уменьшаем часы и ядро, а карточки отдаём под прокрутку
      clockPx = Math.max(40, clockPx - 14);
      textH = clockPx + gap + dateH + 4 + hintH;
      cap = Math.max(110, Math.min(wh, room - textH - minCore - 16));
      upper = room - cap;
      size = Math.max(70, Math.min(230, upper - textH - 16));
    }
    var coreTop = y0 + Math.max(0, Math.floor((upper - textH - size) / 2));
    var cTop = coreTop + size + gap;
    ck.style.fontSize = clockPx + 'px';
    ck.style.top = cTop + 'px';
    dt.style.top = (cTop + clockPx + 6) + 'px';
    ht.style.top = (cTop + clockPx + 6 + dateH + 6) + 'px';
    wd.style.top = 'auto';
    wd.style.bottom = bottomPad + 'px';
    wd.style.maxHeight = cap + 'px';
    wd.style.overflowY = wh > cap ? 'auto' : 'visible';
    ambSig = [w, h, wh, y0].join('/');
    return { size: size, coreTop: coreTop };
  }
  // карточки подгружаются позже (погода, курсы, задачи): подстраиваемся, когда их высота меняется
  setInterval(function () {
    if (view !== 'amb') return;
    var wd = $('widgets');
    var cur = [window.innerWidth, window.innerHeight, wd.scrollHeight, $('bar').offsetHeight].join('/');
    if (wd.style.top === 'auto' && cur === ambSig) return;
    placeCore();
  }, 900);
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
    $('m-btc').textContent = fmt(j.btc, 0); $('m-eur').textContent = fmt(j.eurusd, 4); $('m-kzt').textContent = fmt(j.usdkzt, 2) + ' ₸';
    arrow($('ma-btc'), hr.btc); arrow($('ma-eur'), hr.eur); arrow($('ma-kzt'), hr.kzt);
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

  // ---------- общие помощники ----------
  var DN = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
  var DFULL = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
  var MS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
  var MG = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  var MN = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseYmd(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(s, n) { var d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); }
  function today() { return ymd(new Date()); }
  function jget(k) { try { return JSON.parse(lsGet(k) || 'null'); } catch (e) { return null; } }

  // ---------- погода: сейчас, по часам, неделя ----------
  var WMO = { 0: 'ясно', 1: 'почти ясно', 2: 'переменная облачность', 3: 'пасмурно', 45: 'туман', 48: 'туман', 51: 'морось', 53: 'морось', 55: 'морось', 56: 'ледяная морось', 57: 'ледяная морось', 61: 'дождь', 63: 'дождь', 65: 'сильный дождь', 66: 'ледяной дождь', 67: 'ледяной дождь', 71: 'снег', 73: 'снег', 75: 'сильный снег', 77: 'снежные зёрна', 80: 'ливень', 81: 'ливень', 82: 'сильный ливень', 85: 'снегопад', 86: 'снегопад', 95: 'гроза', 96: 'гроза с градом', 99: 'гроза с градом' };
  function wIcon(c) {
    if (c === 0) return '☀️'; if (c === 1) return '🌤'; if (c === 2) return '⛅'; if (c === 3) return '☁️';
    if (c === 45 || c === 48) return '🌁';
    if (c >= 51 && c <= 57) return '🌦';
    if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) return '🌧';
    if ((c >= 71 && c <= 77) || c === 85 || c === 86) return '❄️';
    if (c >= 95) return '⛈';
    return '·';
  }
  function wI(node, c) {
    if (c === 45 || c === 48) node.innerHTML = '<svg viewBox="0 0 64 64" width="1.15em" height="1.15em" style="vertical-align:-0.2em" xmlns="http://www.w3.org/2000/svg"><path d="M20 38c-6 0-10-4-10-9 0-5 4-9 9-9 1-6 6-10 12-10 7 0 12 5 13 11 5 0 9 4 9 9s-4 8-9 8z" fill="#d3dbe4" stroke="#8f9cab" stroke-width="2"/><g stroke="#b9c7d6" stroke-width="4" stroke-linecap="round"><line x1="10" y1="46" x2="42" y2="46"/><line x1="20" y1="53" x2="54" y2="53"/><line x1="12" y1="60" x2="40" y2="60"/></g></svg>';
    else node.textContent = wIcon(c);
    return node;
  }
  var wx = jget('jwx');
  function wxLoad() {
    fetch('https://api.open-meteo.com/v1/forecast?latitude=43.25&longitude=76.95&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m&hourly=temperature_2m,precipitation_probability,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,sunrise,sunset&timezone=auto&forecast_days=7')
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j || !j.current || !j.daily) return;
        wx = { t: Date.now(), j: j };
        lsSet('jwx', JSON.stringify(wx));
        wxRender();
      }, function () {});
  }
  function wxRender() {
    if (!wx || !wx.j) return;
    var j = wx.j, c = j.current, d = j.daily;
    $('w-temp').textContent = Math.round(c.temperature_2m) + '°';
    wI($('w-ico'), c.weather_code);
    $('w-desc').textContent = 'Алматы, ' + (WMO[c.weather_code] || '') + ', ощущается ' + Math.round(c.apparent_temperature) + '°';
    var mini = $('w-mini'); mini.innerHTML = '';
    for (var i = 1; i < 4 && i < d.time.length; i++) {
      var m = el('div', 'wm');
      m.appendChild(el('span', '', DN[parseYmd(d.time[i]).getDay()]));
      m.appendChild(wI(el('b', '', ''), d.weather_code[i]));
      m.appendChild(el('span', '', Math.round(d.temperature_2m_max[i]) + '°'));
      mini.appendChild(m);
    }
    // страница «Погода»
    $('wp-temp').textContent = Math.round(c.temperature_2m) + '°';
    wI($('wp-ico'), c.weather_code);
    $('wp-desc').textContent = (WMO[c.weather_code] || '') + ' · ощущается ' + Math.round(c.apparent_temperature) + '°';
    var sr = (d.sunrise[0] || '').slice(11, 16), ss = (d.sunset[0] || '').slice(11, 16);
    $('wp-facts').innerHTML = '';
    [['Ветер', Math.round(c.wind_speed_10m) + ' км/ч'], ['Влажность', Math.round(c.relative_humidity_2m) + '%'], ['Восход', sr], ['Закат', ss]].forEach(function (f) {
      var b = el('div', 'fact'); b.appendChild(el('span', '', f[0])); b.appendChild(el('b', '', f[1])); $('wp-facts').appendChild(b);
    });
    // по часам: ближайшие сутки с шагом 3 часа
    var hb = $('wp-hours'); hb.innerHTML = '';
    var nowH = new Date().toISOString().slice(0, 13); var h = j.hourly, start = 0, k;
    var lt = ymd(new Date()) + 'T' + pad(new Date().getHours());
    for (k = 0; k < h.time.length; k++) { if (h.time[k].slice(0, 13) >= lt) { start = k; break; } }
    for (k = start; k < start + 24 && k < h.time.length; k += 3) {
      var hc = el('div', 'hr');
      hc.appendChild(el('span', '', h.time[k].slice(11, 16)));
      hc.appendChild(wI(el('b', '', ''), h.weather_code[k]));
      hc.appendChild(el('em', '', Math.round(h.temperature_2m[k]) + '°'));
      hc.appendChild(el('small', '', (h.precipitation_probability[k] || 0) + '%'));
      hb.appendChild(hc);
    }
    // неделя
    var wk = $('wp-week'); wk.innerHTML = '';
    var minAll = Math.min.apply(null, d.temperature_2m_min), maxAll = Math.max.apply(null, d.temperature_2m_max), span = Math.max(1, maxAll - minAll);
    for (var q = 0; q < d.time.length; q++) {
      var dd = parseYmd(d.time[q]);
      var card = el('div', 'day' + (q === 0 ? ' now' : ''));
      card.appendChild(el('span', 'dn', q === 0 ? 'сегодня' : DN[dd.getDay()]));
      card.appendChild(el('small', '', dd.getDate() + ' ' + MS[dd.getMonth()]));
      card.appendChild(wI(el('b', 'di', ''), d.weather_code[q]));
      var rng = el('div', 'rng'), fill = el('i', '');
      fill.style.left = ((d.temperature_2m_min[q] - minAll) / span * 100) + '%';
      fill.style.right = ((maxAll - d.temperature_2m_max[q]) / span * 100) + '%';
      rng.appendChild(fill); card.appendChild(rng);
      card.appendChild(el('em', '', Math.round(d.temperature_2m_max[q]) + '° / ' + Math.round(d.temperature_2m_min[q]) + '°'));
      var pr = d.precipitation_probability_max[q] || 0, mm = d.precipitation_sum[q] || 0;
      card.appendChild(el('small', 'pp' + (pr >= 50 ? ' hi' : ''), (mm >= 0.1 ? mm.toFixed(1) + ' мм · ' : '') + pr + '%'));
      card.appendChild(el('small', '', (WMO[d.weather_code[q]] || '') + ' · ' + Math.round(d.wind_speed_10m_max[q]) + ' км/ч'));
      wk.appendChild(card);
    }
  }

  // ---------- задачи: название, описание, период «с — по», полосы на календаре ----------
  var tasks = jget('jtasks') || [];
  var COLS = ['#f2d600', '#6fb1ff', '#c58bff', '#38d66b', '#ff9f5a', '#4dd0e1'];
  function normTask(t) {
    if (t.u === undefined) { t.u = 0; if (t.daily === undefined) t.daily = true; }
    t.due = t.due || ''; t.start = t.start || ''; t.desc = t.desc || ''; t.time = t.time || ''; t.done = !!t.done; t.daily = !!t.daily; t.doneDay = t.doneDay || '';
    if (t.start && !t.due) t.due = t.start;
    if (t.start && t.due && t.start > t.due) { var x = t.start; t.start = t.due; t.due = x; }
    if (t.start === t.due) t.start = '';
    var lg = {}; (Array.isArray(t.log) ? t.log : []).forEach(function (s) { if (/^\d{4}-\d{2}-\d{2}$/.test(s)) lg[s] = 1; });
    if (!Object.keys(lg).length && t.done && !t.daily && t.u > 0) lg[ymd(new Date(t.u))] = 1;
    t.log = Object.keys(lg).sort().slice(-400);
    return t;
  }
  // журнал выполнения: в какие дни задача была отмечена сделанной
  function setLog(t, day, on) {
    t.log = (t.log || []).filter(function (d) { return d !== day; });
    if (on) { t.log.push(day); t.log.sort(); }
  }
  function doneOn(t, day) { return (t.log || []).indexOf(day) >= 0; }
  function createdDay(t) {
    var m = /^t(\d{12,})/.exec(String(t.id));
    if (m) return ymd(new Date(+m[1]));
    return t.u > 0 ? ymd(new Date(t.u)) : '';
  }
  tasks = tasks.map(normTask);
  function cacheTasks() { lsSet('jtasks', JSON.stringify(tasks)); }
  function vis() { return tasks.filter(function (t) { return !t.del; }); }
  function isDone(t) { return t.daily ? t.doneDay === today() : t.done; }
  function overdue(t) { return !t.daily && !isDone(t) && t.due && t.due < today(); }
  function sStart(t) { return t.start || t.due; }
  function sortKey(t) { return (t.due || '9999-99-99') + (t.time || '99:99'); }
  function bySoon(a, b) { return sortKey(a) < sortKey(b) ? -1 : sortKey(a) > sortKey(b) ? 1 : 0; }
  function colorOf(t) {
    if (overdue(t)) return '#ff6b6b';
    var h = 0, s = String(t.id), i; for (i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 997;
    return COLS[h % COLS.length];
  }
  function shortD(s) { var d = parseYmd(s); return d.getDate() + ' ' + MS[d.getMonth()]; }
  function relD(s) {
    var td = today();
    if (s === td) return 'сегодня'; if (s === addDays(td, 1)) return 'завтра'; if (s === addDays(td, -1)) return 'вчера';
    var d = parseYmd(s); return DN[d.getDay()] + ', ' + d.getDate() + ' ' + MS[d.getMonth()];
  }
  function daysIn(s, e) { return Math.round((parseYmd(e) - parseYmd(s)) / 86400000) + 1; }
  function dueLabel(t) {
    if (t.daily) return 'каждый день' + (t.time ? ' ' + t.time : '');
    if (!t.due) return t.time || '';
    if (t.start) return shortD(t.start) + ' → ' + shortD(t.due) + (t.time ? ' ' + t.time : '');
    return relD(t.due) + (t.time ? ' ' + t.time : '');
  }
  function syncTasks() {
    if (!online) return;
    apiJson('POST', '/api/tasks', { tasks: tasks }).then(function (l) { tasks = l.map(normTask); cacheTasks(); lsSet('jtasks_dirty', '0'); renderTasks(); }, function () {});
  }
  function saveTasks() { cacheTasks(); lsSet('jtasks_dirty', '1'); syncTasks(); }
  function loadTasks() {
    if (lsGet('jtasks_dirty') === '1') { syncTasks(); return; }
    apiJson('GET', '/api/tasks').then(function (l) { tasks = l.map(normTask); cacheTasks(); renderTasks(); }, function () {});
  }
  function toggleTask(t) {
    var was = isDone(t);
    if (t.daily) t.doneDay = was ? '' : today(); else t.done = !t.done;
    setLog(t, today(), !was);
    t.u = Date.now(); renderTasks(); saveTasks();
  }
  function removeTask(t) { t.del = true; t.u = Date.now(); if (openId === t.id) closeTask(); renderTasks(); saveTasks(); }
  var openId = null, draft = null, selDay = '';
  function taskById(id) { return tasks.filter(function (t) { return t.id === id; })[0]; }
  function secOpen() { return $('sec').className.indexOf('closed') < 0; }
  function taskRow(t) {
    var done = isDone(t);
    var row = el('div', 'task' + (done ? ' done' : '') + (overdue(t) ? ' late' : ''));
    var cb = el('span', 'cb', done ? '✓' : '');
    var tx = el('span', 'tx', t.text);
    var ch = el('span', 'chip', dueLabel(t));
    var del = el('button', 'del', '×');
    cb.onclick = function (e) { e.stopPropagation(); toggleTask(t); };
    row.onclick = function (e) { e.stopPropagation(); openTask(t.id); };
    del.onclick = function (e) { e.stopPropagation(); removeTask(t); };
    if (t.desc) tx.appendChild(el('small', 'tdesc', t.desc.slice(0, 80)));
    if (!t.daily && t.due) { var sw = el('i', 'sw', ''); sw.style.background = colorOf(t); row.appendChild(sw); }
    row.appendChild(cb); row.appendChild(tx); if (ch.textContent) row.appendChild(ch); row.appendChild(del);
    return row;
  }
  function renderTasks() {
    var v = vis(), open = v.filter(function (t) { return !isDone(t); }).sort(bySoon);
    $('t-cnt').textContent = ' — ' + open.length;
    var box = $('tasks'); box.innerHTML = '';
    if (!open.length) box.appendChild(el('div', 'small', v.length ? 'Всё сделано' : 'Задач нет'));
    open.slice(0, 4).forEach(function (t) {
      var row = el('div', 'task' + (overdue(t) ? ' late' : ''));
      var cb = el('span', 'cb', '');
      var tx = el('span', 'tx', t.text);
      var ch = el('span', 'chip', dueLabel(t));
      cb.onclick = function (e) { e.stopPropagation(); toggleTask(t); };
      row.onclick = function (e) { e.stopPropagation(); openSec('tasks'); openTask(t.id); };
      row.appendChild(cb); row.appendChild(tx); if (ch.textContent) row.appendChild(ch);
      box.appendChild(row);
    });
    if (open.length > 4) box.appendChild(el('div', 'more', 'ещё ' + (open.length - 4)));
    if (secOpen() && secName === 'tasks') { renderCal(); if (!openId) renderTaskList(); }
  }

  // Календарь: у задач с периодом — цветная полоса от начала до дедлайна
  var calY = new Date().getFullYear(), calM = new Date().getMonth();
  function spans() {
    var out = [];
    vis().forEach(function (t) {
      if (t.daily || !t.due) return;
      var s = sStart(t), e = t.due;
      if (openId === t.id && draft) { s = draft.start || draft.due || s; e = draft.due || draft.start || e; if (s > e) { var x = s; s = e; e = x; } }
      else if (isDone(t)) return;
      out.push({ t: t, s: s, e: e });
    });
    out.sort(function (a, b) { return a.s < b.s ? -1 : a.s > b.s ? 1 : a.e < b.e ? -1 : 1; });
    var lanes = [];
    out.forEach(function (o) {
      var L = 0; while (lanes[L] && lanes[L] >= o.s) L++;
      lanes[L] = o.e; o.lane = L;
    });
    return out;
  }
  function renderCal() {
    var cal = $('cal'); cal.innerHTML = '';
    var head = el('div', 'calhead');
    var prev = el('button', '', '‹'), next = el('button', '', '›'), tdb = el('button', 'tdy', 'СЕГОДНЯ');
    prev.onclick = function () { calM--; if (calM < 0) { calM = 11; calY--; } renderCal(); };
    next.onclick = function () { calM++; if (calM > 11) { calM = 0; calY++; } renderCal(); };
    tdb.onclick = function () { var n = new Date(); calY = n.getFullYear(); calM = n.getMonth(); selDay = ''; $('tf-date').value = ''; if (openId) closeTask(); renderTasks(); };
    head.appendChild(prev); head.appendChild(el('span', 'cm', MN[calM] + ' ' + calY)); head.appendChild(next); head.appendChild(tdb);
    cal.appendChild(head);
    var wd = el('div', 'calwd');
    ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'].forEach(function (n) { wd.appendChild(el('span', '', n)); });
    cal.appendChild(wd);
    var sp = spans(), doneCnt = {};
    vis().forEach(function (t) { (t.log || []).forEach(function (k) { doneCnt[k] = (doneCnt[k] || 0) + 1; }); });
    var first = new Date(calY, calM, 1), lead = (first.getDay() + 6) % 7, days = new Date(calY, calM + 1, 0).getDate(), td = today();
    var d = 1 - lead;
    for (var w = 0; w < 6; w++) {
      if (d > days) break;
      var row = el('div', 'calrow');
      for (var c = 0; c < 7; c++, d++) {
        var cell = el('div', 'cd');
        if (d >= 1 && d <= days) {
          var key = calY + '-' + pad(calM + 1) + '-' + pad(d);
          cell.appendChild(el('span', 'dn', String(d)));
          if (doneCnt[key]) cell.appendChild(el('b', 'dc', String(doneCnt[key])));
          var bars = el('div', 'bars'), lanes = [null, null, null];
          sp.forEach(function (o) { if (o.lane < 3 && o.s <= key && key <= o.e) lanes[o.lane] = o; });
          lanes.forEach(function (o) {
            var b = el('i', 'bar');
            if (o) {
              b.style.background = colorOf(o.t);
              b.className = 'bar on' + (key === o.s ? ' s' : '') + (key === o.e ? ' e' : '') + (openId && openId !== o.t.id ? ' dim' : '') + (openId === o.t.id ? ' cur' : '');
              if (openId === o.t.id && key === o.e) b.appendChild(el('u', '', ''));
            }
            bars.appendChild(b);
          });
          cell.appendChild(bars);
          if (key === td) cell.className += ' today';
          if (key === selDay) cell.className += ' sel';
          (function (k) { cell.onclick = function () { if (openId) return; selDay = selDay === k ? '' : k; $('tf-date').value = selDay; renderTasks(); }; })(key);
        } else cell.className += ' empty';
        row.appendChild(cell);
      }
      cal.appendChild(row);
    }
    if (sp.length) {
      var lg = el('div', 'callegend', openId ? '' : 'Полоса — период задачи, до даты дедлайна');
      if (lg.textContent) cal.appendChild(lg);
    }
    if (!openId && Object.keys(doneCnt).length) cal.appendChild(el('div', 'callegend', 'Зелёное число — сколько задач сделано в этот день'));
  }
  function group(box, title, list, cls) {
    if (!list.length) return;
    box.appendChild(el('h5', cls || '', title + ' · ' + list.length));
    list.forEach(function (t) { box.appendChild(taskRow(t)); });
  }
  // Отчёт за прошедший день: что сделано, что нет
  function histRow(t, ok) {
    var row = el('div', 'task hist' + (ok ? ' done' : ' miss'));
    row.appendChild(el('span', 'cb', ok ? '✓' : '✕'));
    var tx = el('span', 'tx', t.text); if (t.desc) tx.appendChild(el('small', 'tdesc', t.desc.slice(0, 80)));
    row.appendChild(tx);
    var ch = el('span', 'chip', t.daily ? 'каждый день' : ''); if (ch.textContent) row.appendChild(ch);
    row.onclick = function (e) { e.stopPropagation(); openSec('tasks'); openTask(t.id); };
    return row;
  }
  // план на будущий день: ежедневные задачи видны каждый день, отметить можно только в сам день
  function planRow(t) {
    var row = el('div', 'task hist plan');
    if (!t.daily && t.due) { var sw = el('i', 'sw', ''); sw.style.background = colorOf(t); row.appendChild(sw); }
    row.appendChild(el('span', 'cb', ''));
    var tx = el('span', 'tx', t.text); if (t.desc) tx.appendChild(el('small', 'tdesc', t.desc.slice(0, 80)));
    row.appendChild(tx);
    var ch = el('span', 'chip', dueLabel(t)); if (ch.textContent) row.appendChild(ch);
    row.onclick = function (e) { e.stopPropagation(); openTask(t.id); };
    return row;
  }
  function renderReport(box, day, v) {
    var made = v.filter(function (t) { return doneOn(t, day); });
    var missed = v.filter(function (t) {
      if (doneOn(t, day)) return false;
      if (t.daily) { var c = createdDay(t); return !!c && c <= day; }
      if (!covers(t, day)) return false;
      var firstDone = (t.log || [])[0];
      return !(firstDone && firstDone < day);
    });
    var total = made.length + missed.length;
    if (!total) { box.appendChild(el('div', 'empty', 'В этот день задач не было')); return; }
    var pct = Math.round(made.length * 100 / total);
    var sum = el('div', 'daysum');
    sum.appendChild(el('span', 'ds-n', made.length + ' из ' + total));
    var bar = el('i', 'ds-bar'); var fill = el('b', '', ''); fill.style.width = pct + '%'; bar.appendChild(fill); sum.appendChild(bar);
    sum.appendChild(el('span', 'ds-p', pct + '%'));
    box.appendChild(sum);
    if (made.length) { box.appendChild(el('h5', '', 'Сделано · ' + made.length)); made.forEach(function (t) { box.appendChild(histRow(t, true)); }); }
    if (missed.length) { box.appendChild(el('h5', 'late', 'Не сделано · ' + missed.length)); missed.forEach(function (t) { box.appendChild(histRow(t, false)); }); }
  }
  function covers(t, day) { return !t.daily && t.due && sStart(t) <= day && day <= t.due; }
  function renderTaskList() {
    var box = $('tl'); box.innerHTML = '';
    var td = today(), v = vis();
    if (selDay) {
      var d = parseYmd(selDay);
      var hd = el('div', 'dayhead', DFULL[d.getDay()] + ', ' + d.getDate() + ' ' + MG[d.getMonth()]);
      var all = el('button', '', 'ВСЕ ЗАДАЧИ'); all.onclick = function () { selDay = ''; $('tf-date').value = ''; renderTasks(); };
      hd.appendChild(all); box.appendChild(hd);
      if (selDay < td) { renderReport(box, selDay, v); return; }
      var dl = v.filter(function (t) { return covers(t, selDay) || t.daily; }).sort(bySoon);
      if (!dl.length) box.appendChild(el('div', 'empty', 'На этот день задач нет'));
      dl.forEach(function (t) { box.appendChild(selDay === td ? taskRow(t) : planRow(t)); });
      return;
    }
    var un = v.filter(function (t) { return !isDone(t); }).sort(bySoon);
    group(box, 'Просрочено', un.filter(overdue), 'late');
    group(box, 'Сегодня', un.filter(function (t) { return covers(t, td); }));
    group(box, 'Каждый день', un.filter(function (t) { return t.daily; }));
    group(box, 'Скоро', un.filter(function (t) { return !t.daily && t.due && sStart(t) > td; }));
    group(box, 'Без срока', un.filter(function (t) { return !t.daily && !t.due; }));
    group(box, 'Выполнено', v.filter(isDone).sort(function (a, b) { return b.u - a.u; }).slice(0, 8), 'dim');
    if (!v.length) box.appendChild(el('div', 'empty', 'Задач пока нет. Добавьте выше или скажите Джарвису: «добавь задачу…»'));
  }

  // Карточка задачи
  function tdLen() {
    var a = $('td-from').value, b = $('td-to').value, box = $('td-len');
    if (draft && draft.daily) { box.textContent = 'Повторяется каждый день'; return; }
    if (!b && !a) { box.textContent = 'Без срока'; return; }
    var s = a || b, e = b || a;
    if (s > e) { var x = s; s = e; e = x; }
    var n = daysIn(s, e);
    box.textContent = (n === 1 ? 'Один день: ' + relD(s) : n + ' ' + (n < 5 ? 'дня' : 'дней') + ': с ' + relD(s) + ' по ' + relD(e)) + ', ещё ' + Math.max(0, daysIn(today(), e) - 1) + ' дн. до дедлайна';
    if (e < today()) box.textContent = n + ' дн.: дедлайн прошёл';
  }
  function showDetail(on) {
    var det = $('tdetail'), left = $('tcol');
    if (on) { left.style.display = 'none'; det.style.display = 'block'; det.className = 'anim'; }
    else { det.style.display = 'none'; left.style.display = 'block'; left.className = 'anim'; }
  }
  function openTask(id) {
    var t = taskById(id); if (!t) return;
    openId = id;
    draft = { start: t.start, due: t.due, daily: t.daily };
    $('td-title').value = t.text; $('td-desc').value = t.desc; $('td-from').value = t.start || (t.due || ''); $('td-to').value = t.due; $('td-time').value = t.time;
    if (!t.start) $('td-from').value = t.due || '';
    $('td-daily').className = t.daily ? 'on' : '';
    $('td-done').textContent = isDone(t) ? 'ВЕРНУТЬ В РАБОТУ' : 'ВЫПОЛНЕНО';
    var sw = $('td-sw'); sw.style.background = colorOf(t);
    var ds = t.start || t.due; if (ds) { var d = parseYmd(ds); calY = d.getFullYear(); calM = d.getMonth(); }
    showDetail(true); tdLen(); renderCal();
    $('sec-body').scrollTop = 0;
  }
  function closeTask() { openId = null; draft = null; showDetail(false); renderTasks(); }
  function draftChange() {
    if (!draft) return;
    var a = $('td-from').value, b = $('td-to').value;
    draft.start = a; draft.due = b || a;
    var t = taskById(openId);
    if (t && draft.due && a && a > draft.due) draft.start = draft.due;
    if (draft.due) { var d = parseYmd(draft.start || draft.due); calY = d.getFullYear(); calM = d.getMonth(); }
    tdLen(); renderCal();
  }
  $('td-from').onchange = draftChange; $('td-to').onchange = draftChange; $('td-from').oninput = draftChange; $('td-to').oninput = draftChange;
  $('td-daily').onclick = function () { if (!draft) return; draft.daily = !draft.daily; $('td-daily').className = draft.daily ? 'on' : ''; tdLen(); renderCal(); };
  $('td-save').onclick = function () {
    var t = taskById(openId); if (!t) return closeTask();
    var v = $('td-title').value.replace(/^\s+|\s+$/g, ''); if (!v) { toast('Назовите задачу', 1800); return; }
    t.text = v; t.desc = $('td-desc').value.slice(0, 600); t.daily = !!draft.daily;
    var a = $('td-from').value, b = $('td-to').value || a;
    if (a && b && a > b) { var x = a; a = b; b = x; }
    t.due = t.daily ? '' : b || ''; t.start = t.daily || a === b ? '' : a || '';
    t.time = $('td-time').value || ''; t.u = Date.now();
    normTask(t); closeTask(); saveTasks();
  };
  $('td-cancel').onclick = closeTask;
  $('td-del').onclick = function () { var t = taskById(openId); if (t) removeTask(t); };
  $('td-done').onclick = function () { var t = taskById(openId); if (t) { toggleTask(t); closeTask(); } };

  var tfDaily = false;
  $('tf-daily').onclick = function () { tfDaily = !tfDaily; $('tf-daily').className = tfDaily ? 'on' : ''; };
  $('tf-add').onclick = function () {
    var v = $('tf-text').value.replace(/^\s+|\s+$/g, '');
    if (!v) return;
    var a = $('tf-from').value, b = $('tf-date').value || a;
    tasks.push(normTask({ id: 't' + Date.now(), text: v, start: tfDaily ? '' : a, due: tfDaily ? '' : b, time: $('tf-time').value || '', done: false, daily: tfDaily, doneDay: '', u: Date.now() }));
    $('tf-text').value = ''; $('tf-time').value = ''; $('tf-from').value = '';
    renderTasks(); saveTasks();
  };
  $('tf-text').onkeydown = function (e) { if (e.keyCode === 13) $('tf-add').onclick(); };

  // ---------- новости: Календарь Forex Factory и отобранные новости со стрелками влияния ----------
  var NT = [{ k: 'ff', n: 'Календарь' }, { k: 'kz', n: 'Казахстан' }, { k: 'world', n: 'Мир' }, { k: 'crypto', n: 'Крипто' }];
  var RAW = { kz: 'https://tengrinews.kz/news.rss', world: 'https://feeds.bbci.co.uk/russian/rss.xml', crypto: 'https://cointelegraph.com/rss' };
  var SYM = { ff: '▦', kz: '₸', world: '$', crypto: '₿' };
  var newsKey = 'ff';
  var nx = jget('jnewsx'); // {updated, tabs:{kz,world,crypto}, ff:[...]} — последняя копия с компьютера, живёт на устройстве
  var rawCache = {};
  function agoMs(t) {
    var m = Math.round((Date.now() - t) / 60000);
    if (isNaN(m)) return '';
    if (m < 1) return 'только что'; if (m < 60) return m + ' мин назад'; if (m < 1440) return Math.round(m / 60) + ' ч назад';
    return Math.round(m / 1440) + ' дн назад';
  }
  function impacts(n) {
    var box = el('div', 'imps');
    [['BTC', n.b], ['USD/KZT', n.k], ['EUR/USD', n.e]].forEach(function (p) {
      if (p[1]) box.appendChild(el('span', 'imp ' + (p[1] > 0 ? 'up' : 'dn'), p[0] + ' ' + (p[1] > 0 ? '▲' : '▼')));
    });
    return box;
  }
  function placeholder(tab, cls) { var p = el('div', 'ph ph-' + (tab || 'world') + (cls ? ' ' + cls : ''), SYM[tab] || '•'); return p; }
  function thumb(n, tab) {
    if (!n.img) return placeholder(tab);
    var w = el('div', 'th');
    var im = el('img', ''); im.alt = ''; im.src = n.img;
    im.onerror = function () { if (w.parentNode) w.parentNode.replaceChild(placeholder(tab), w); };
    w.appendChild(im);
    return w;
  }
  function renderNewsTabs() {
    var tabs = $('ntabs'); tabs.innerHTML = '';
    NT.forEach(function (x) {
      var b = el('button', x.k === newsKey ? 'on' : '', x.n);
      b.onclick = function () { newsKey = x.k; renderNewsTabs(); renderNewsTab(); if (!nx || !online) rawFallback(x.k); };
      tabs.appendChild(b);
    });
  }
  function renderFF(box) {
    var list = (nx && nx.ff) || [];
    if (!list.length) { box.appendChild(el('div', 'empty', 'Календарь появится, когда компьютер будет в сети')); return; }
    var lastDay = '', now = Date.now();
    list.forEach(function (e) {
      var d = new Date(e.d), key = ymd(d);
      if (key !== lastDay) { lastDay = key; box.appendChild(el('h5', key === today() ? 'now' : '', (key === today() ? 'Сегодня · ' : '') + DFULL[d.getDay()] + ', ' + d.getDate() + ' ' + MG[d.getMonth()])); }
      var row = el('div', 'ev' + (e.d < now ? ' past' : '') + (e.imp === 'High' ? ' hi' : ''));
      row.appendChild(el('span', 'et', pad(d.getHours()) + ':' + pad(d.getMinutes())));
      row.appendChild(el('span', 'ec ' + e.c, e.c));
      var tx = el('div', 'etx');
      tx.appendChild(el('b', '', e.ru || e.t));
      var nums = [];
      if (e.a) nums.push('факт ' + e.a); if (e.f) nums.push('прогноз ' + e.f); if (e.p) nums.push('до этого ' + e.p);
      if (nums.length) tx.appendChild(el('small', e.a ? 'fact' : '', nums.join(' · ')));
      if (e.b || e.k || e.e) { tx.appendChild(impacts(e)); if (e.why) tx.appendChild(el('small', 'why', e.why)); }
      row.appendChild(tx);
      row.appendChild(el('span', 'dots2', e.imp === 'High' ? '●●●' : '●●○'));
      box.appendChild(row);
    });
  }
  function renderNewsTab() {
    var box = $('news'); box.innerHTML = '';
    box.className = newsKey === 'ff' ? '' : 'cols';
    $('nupd').textContent = nx && nx.updated ? 'неделя с ' + (nx.week ? new Date(nx.week).getDate() + ' ' + MS[new Date(nx.week).getMonth()] : '') + ' · обновлено ' + agoMs(nx.updated) : '';
    if (newsKey === 'ff') { renderFF(box); return; }
    var items = (nx && nx.tabs && nx.tabs[newsKey]) || [];
    var raw = !items.length && rawCache[newsKey];
    if (raw) items = raw;
    if (!items.length) { box.appendChild(el('div', 'empty', (nx && nx.updated ? 'Важных новостей на этой неделе пока нет.' : 'Новости появятся после первой связи с компьютером. Дальше они хранятся здесь, и их можно читать без связи.'))); return; }
    if (raw) box.appendChild(el('div', 'empty rawnote', 'Компьютер не в сети: это обычные заголовки без отбора и стрелок.'));
    var lastDayN = '';
    items.forEach(function (n) {
      var dk = ymd(new Date(n.d));
      if (dk !== lastDayN) { lastDayN = dk; var dd = new Date(n.d); box.appendChild(el('h5', dk === today() ? 'now' : '', (dk === today() ? 'Сегодня · ' : '') + DFULL[dd.getDay()] + ', ' + dd.getDate() + ' ' + MG[dd.getMonth()])); }
      var a = el('div', 'ni');
      a.appendChild(thumb(n, newsKey));
      var tx = el('div', 'nt'); tx.appendChild(el('b', '', n.ru));
      tx.appendChild(el('small', '', (n.src ? n.src + ' · ' : '') + (n.raw ? agoMs(n.d) : pad(new Date(n.d).getHours()) + ':' + pad(new Date(n.d).getMinutes()))));
      if (n.b || n.k || n.e) { tx.appendChild(impacts(n)); if (n.why) tx.appendChild(el('small', 'why', n.why)); }
      a.appendChild(tx);
      a.onclick = function () { if (n.raw) window.open(n.l, '_blank'); else openReader(n, newsKey); };
      box.appendChild(a);
    });
  }
  // Без компьютера: обычные заголовки (без отбора и стрелок), пока своей копии нет.
  function rawFallback(k) {
    return; // другой список без отбора не показываем: только копия, снятая с ПК
    if (k === 'ff' || (nx && nx.tabs && nx.tabs[k] && nx.tabs[k].length)) return;
    fetch('https://api.rss2json.com/v1/api.json?rss_url=' + encodeURIComponent(RAW[k])).then(function (r) { return r.json(); }).then(function (j) {
      if (!j || !j.items) return;
      rawCache[k] = j.items.slice(0, 10).map(function (x) { return { raw: true, ru: x.title, l: x.link, img: x.thumbnail || '', d: Date.parse(String(x.pubDate).replace(' ', 'T') + 'Z'), src: '' }; });
      if (newsKey === k) renderNewsTab();
    }, function () {});
  }
  // Свежее с компьютера; статьи для чтения без сети докачиваются по одной, лишние удаляются.
  function prefetchArticles() {
    if (!nx || !nx.tabs) return;
    var ids = [];
    ['kz', 'world', 'crypto'].forEach(function (k) { (nx.tabs[k] || []).slice(0, 40).forEach(function (n) { ids.push(n.id); }); });
    var i;
    try { for (i = localStorage.length - 1; i >= 0; i--) { var key = localStorage.key(i); if (key && (key.indexOf('jart_') === 0 || (key.indexOf('jart2_') === 0 && ids.indexOf(key.slice(6)) < 0))) localStorage.removeItem(key); } } catch (e) {}
    var todo = ids.filter(function (id) { return !lsGet('jart2_' + id); });
    (function next() {
      var id = todo.shift();
      if (!id || !online) return;
      apiJson('GET', '/api/article?id=' + id).then(function (a) { lsSet('jart2_' + id, JSON.stringify(a)); next(); }, function () { next(); });
    })();
  }
  var newsBusy = false;
  function refreshNews() {
    if (!online || newsBusy) return;
    newsBusy = true;
    apiJson('GET', '/api/news?force=1').then(function (j) {
      newsBusy = false;
      if (!j) return;
      nx = j; lsSet('jnewsx', JSON.stringify(j));
      if ($('sec').className.indexOf('closed') < 0 && secName === 'market') renderNewsTab();
      prefetchArticles();
    }, function () { newsBusy = false; });
  }
  setInterval(function () { if (online) refreshNews(); }, 600000);

  // Чтение внутри Джарвиса
  function openReader(n, tab) {
    var body = $('rd-body'); body.innerHTML = '';
    $('reader').className = '';
    $('rd-link').href = n.l || '#';
    var art = jget('jart2_' + n.id);
    function paint(a, failed) {
      body.innerHTML = '';
      var hero = a && a.img ? thumb({ img: a.img }, tab) : placeholder(tab);
      hero.className += ' hero'; body.appendChild(hero);
      body.appendChild(el('h2', '', n.ru));
      body.appendChild(el('small', 'meta', (n.src || '') + ' · ' + agoMs(n.d)));
      // Строка влияния и кнопка к оригиналу рядом
      var row = n.b || n.k || n.e ? impacts(n) : el('div', 'imps');
      if (n.l) { var ob = el('a', 'orig', 'К ОРИГИНАЛУ ↗'); ob.href = n.l; ob.target = '_blank'; ob.rel = 'noopener'; row.appendChild(ob); }
      body.appendChild(row);
      if (n.why) body.appendChild(el('div', 'why big', n.why));
      var sum = (a && a.sum) || '';
      if (sum) { body.appendChild(el('h6', '', 'Суть')); body.appendChild(el('p', 'sum', sum)); }
      var txt = (a && a.txt) || '';
      if (txt) {
        if (sum || /[A-Za-z]{4}/.test(txt.slice(0, 60))) body.appendChild(el('h6', '', 'Текст источника'));
        txt.split('\n\n').forEach(function (p2) { body.appendChild(el('p', 'src', p2)); });
      } else if (!sum) {
        body.appendChild(el('p', 'dim', failed ? 'Текст не загрузился. Нажмите «К оригиналу», чтобы прочитать на сайте.' : (online ? 'Загружаю текст…' : 'Текст этой новости не сохранён. Откройте её при подключении к компьютеру.')));
      } else {
        body.appendChild(el('p', 'dim', 'Полный текст сайт не отдаёт. Нажмите «К оригиналу», чтобы прочитать целиком.'));
      }
    }
    paint(art);
    if (!art && online) apiJson('GET', '/api/article?id=' + n.id).then(function (a) { lsSet('jart2_' + n.id, JSON.stringify(a)); paint(a, !(a && (a.txt || a.sum))); }, function () { paint(null, true); });
    body.scrollTop = 0;
  }
  $('rd-x').onclick = function () { $('reader').className = 'closed'; };

  // ---------- разделы: Задачи, Погода, Рынок ----------
  var secName = '';
  function openSec(n) {
    secName = n;
    $('sec').className = '';
    ['tasks', 'weather', 'market'].forEach(function (k) {
      $('p-' + k).style.display = k === n ? 'block' : 'none';
      $('s-' + k).className = k === n ? 'on' : '';
    });
    if (n === 'tasks') { renderCal(); renderTaskList(); }
    if (n === 'weather') { wxRender(); wxLoad(); }
    if (n === 'market') { rates(); renderNewsTabs(); renderNewsTab(); refreshNews(); if (!nx || !online) rawFallback(newsKey); }
    var pg = $('p-' + n); pg.className = 'page'; void pg.offsetWidth; pg.className = 'page anim';
    $('sec-body').scrollTop = 0;
  }
  function closeSec() {
    if (EMBED) { try { parent.postMessage('jarvis-dash-close', '*'); } catch (e) {} return; } $('sec').className = 'closed'; if (openId) { openId = null; draft = null; showDetail(false); } $('reader').className = 'closed'; }
  ['tasks', 'weather', 'market'].forEach(function (k) { $('s-' + k).onclick = function () { openSec(k); }; });
  $('sec-x').onclick = closeSec;
  $('cw').onclick = function () { openSec('weather'); };
  $('cm').onclick = function () { openSec('market'); };
  $('ct').onclick = function () { openSec('tasks'); };
  wxRender(); wxLoad(); setInterval(wxLoad, 600000);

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
    if (modes && Object.keys(modes).length) lsSet('jmodes', JSON.stringify(modes));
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
          if (!online) { toast('Режим включается на компьютере: нужна связь с ним.', 3000); return; }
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
      if (s.home && s.home !== HOME) { HOME = s.home; lsSet('jhome', HOME); }
      if (HOSTED && s.tunnel && s.tunnel !== TUN) { TUN = s.tunnel; try { localStorage.setItem('ptunnel', TUN); } catch (e) {} }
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
      flushOffline();
      if (!loadedExtra) { loadedExtra = true; rates(); loadTasks(); refreshNews(); }
      refreshCore();
      if (s.rev !== rev) { rev = s.rev; loadDialog(); loadTasks(); }
      else maybeSpeak();
      pollTimer = setTimeout(poll, s.busy ? 500 : 1500);
    }).catch(function () {
      online = false;
      loadedExtra = false;
      $('dot').className = 'dot bad';
      $('conn').textContent = hasDirect() ? 'ПК НЕ В СЕТИ · ОТВЕЧАЮ САМ' : 'ПК НЕ В СЕТИ · АВТОНОМНО';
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
    if (p.type === 'places') {
      var pbox = el('div', 'places');
      (p.items || []).forEach(function (it, i) {
        var row = el('div', 'place');
        row.appendChild(el('div', 'pname', (i + 1) + '. ' + it.name));
        var bs = el('div', 'pbtns');
        [['2ГИС', it.gis], ['Google', it.google], ['Маршрут от дома', it.route]].forEach(function (x) {
          if (x[1]) bs.appendChild(openLink(x[1], x[0]));
        });
        row.appendChild(bs);
        pbox.appendChild(row);
      });
      return pbox;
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
    var viaGroq = !online && !!KEYS.g;
    (viaGroq ? groqStt(pcm.buffer) : api('POST', '/api/stt', null, pcm.buffer).then(function (resp) {
      if (resp.status === 401) { showLogin(''); throw new Error('login'); }
      return resp.json();
    })).then(function (j) {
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
      if (cur && (cur + p).length > 190) { out.push(cur.trim()); cur = ''; }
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
    }).catch(function () {
      // ноутбук недоступен: красивый голос из ElevenLabs, если задан ключ
      if (!online && KEYS.e) return elevenSpeech(text);
      return null;
    });
  }
  function shortSpeech(t) {
    var s = String(t).replace(/\s+/g, ' ').match(/[^.!?…]+[.!?…]*/g) || [t], o = '';
    for (var i = 0; i < s.length && i < 2; i++) { if (o && (o + s[i]).length > 260) break; o += s[i]; }
    return (o || String(t)).slice(0, 300).trim();
  }
  function elevenSpeech(text) {
    return fetch('https://api.elevenlabs.io/v1/text-to-speech/' + (KEYS.vid || 'pNInz6obpgDQGcFmaJgB') + '?output_format=mp3_44100_64', {
      method: 'POST',
      headers: { 'xi-api-key': KEYS.e, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
      body: JSON.stringify({ text: text, model_id: 'eleven_multilingual_v2' })
    }).then(function (r) {
      if (!r.ok) throw new Error('tts ' + r.status);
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
        for (i = 0; i < vs.length; i++) if (/^ru/i.test(vs[i].lang) && /milena|yuri|katya|pavel/i.test(vs[i].name)) { v = vs[i]; break; }
        var u = new SpeechSynthesisUtterance(text);
        u.lang = 'ru-RU'; u.rate = 1; u.pitch = 1;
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
          return !!ok;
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
  var EMBED = /[?&]embed=1/.test(location.search); // внутри окна Джарвиса на ПК: только разделы, без голоса
  var voiceOn = !EMBED;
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
    if (EMBED) return;
    if (!asked || dlg.busy) return;
    var ms = dlg.messages;
    if (ms.length < asked.base + 2) return;
    var last = ms[ms.length - 1];
    if (last.role !== 'bot') return;
    var text = last.text;
    asked = null;
    local.think = false; refreshCore();
    $('liveline').className = ''; $('liveline').textContent = '';
    if (voiceOn && text) speak(String(text).split(/\n\n/)[0]);
  }

  // ---------- отправка команд ----------

  // ---------- без связи с ПК: задачи по тексту разбираем на самом устройстве ----------
  var WDN = 'понедельник|вторник|сред[ауы]|четверг|пятниц[ауы]|суббот[ауы]|воскресень[ея]';
  var MONN = 'январ[яь]|феврал[яь]|марта?|апрел[яь]|ма[яй]|июн[яь]|июл[яь]|август[а]?|сентябр[яь]|октябр[яь]|ноябр[яь]|декабр[яь]';
  var DATE_RE = '(?:сегодня|завтра|послезавтра|(?:' + WDN + ')[а-я]*|\\d{1,2}\\s+(?:' + MONN + ')|\\d{1,2}[./]\\d{1,2}(?:[./]\\d{2,4})?)';
  function dateOfWord(w) {
    w = w.toLowerCase().replace(/^\s+|\s+$/g, '');
    var td = today(), d;
    if (w === 'сегодня') return td;
    if (w === 'завтра') return addDays(td, 1);
    if (w === 'послезавтра') return addDays(td, 2);
    var wk = [['воскр', 0], ['понед', 1], ['вторн', 2], ['сред', 3], ['четв', 4], ['пятн', 5], ['субб', 6]], i;
    for (i = 0; i < wk.length; i++) if (w.indexOf(wk[i][0]) === 0) {
      var diff = (wk[i][1] - new Date().getDay() + 7) % 7; if (diff === 0) diff = 7;
      return addDays(td, diff);
    }
    var m = /^(\d{1,2})\s+(\S+)$/.exec(w), day, mon = -1;
    if (m) {
      day = +m[1];
      var names = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
      for (i = 0; i < 12; i++) if (m[2].indexOf(names[i]) === 0 || (i === 4 && /^ма[яй]/.test(m[2]))) mon = i;
    } else {
      m = /^(\d{1,2})[./](\d{1,2})/.exec(w);
      if (!m) return '';
      day = +m[1]; mon = +m[2] - 1;
    }
    if (mon < 0 || mon > 11 || day < 1 || day > 31) return '';
    var y = new Date().getFullYear();
    d = new Date(y, mon, day);
    if (ymd(d) < td) d = new Date(y + 1, mon, day);
    return ymd(d);
  }
  function offlineCmd(text) {
    var low = text.toLowerCase();
    if (/(какие|покажи|открой|список).*задач|мои задачи/.test(low)) { openSec('tasks'); return true; }
    if (/\d+\s+задач|задачи\s+на\s|сделай|повседневн|ежедневн.*(эти|все)|\bвсе\s+задачи|измени|удали|перенеси/i.test(text) || text.length > 140 || (text.match(/,/g) || []).length >= 3) return false;
    var m = /^(?:добавь|добавить|поставь|поставить|создай|создать|запиши|записать|внеси|напомни(?:\s+мне)?|задача|задачу)[\s:,\-]*(?:мне\s+)?(?:новую\s+)?(?:задачу|задача|в\s+задачи|в\s+список\s+задач)?[\s:,\-]*(.+)$/i.exec(text);
    if (!m) return false;
    var title = m[1], daily = false, time = '', start = '', due = '';
    if (/каждый день|ежедневно/i.test(title)) { daily = true; title = title.replace(/каждый день|ежедневно/ig, ' '); }
    var tm = /(?:(?:^|\s)(?:в|к|около)\s+)?(\d{1,2}):(\d{2})(?!\d)/.exec(title);
    if (tm && +tm[1] < 24) { time = pad(+tm[1]) + ':' + tm[2]; title = title.replace(tm[0], ' '); }
    else { tm = /(?:^|\s)в\s+(\d{1,2})\s*(?:час|ч)(?![а-я])/i.exec(title); if (tm && +tm[1] < 24) { time = pad(+tm[1]) + ':00'; title = title.replace(tm[0], ' '); } }
    var range = new RegExp('(?:^|\\s)с\\s+(' + DATE_RE + ')\\s+по\\s+(' + DATE_RE + ')', 'i').exec(title);
    if (range) { start = dateOfWord(range[1]); due = dateOfWord(range[2]); title = title.replace(range[0], ' '); }
    else {
      var re = new RegExp('(?:(?:^|\\s)(?:до|к|на|в|во)\\s+)?(' + DATE_RE + ')', 'ig'), hit, last = null;
      while ((hit = re.exec(title))) last = hit;
      if (last) { due = dateOfWord(last[1]); title = title.replace(last[0], ' '); }
    }
    if (start && due && start > due) { var sw = start; start = due; due = sw; }
    title = title.replace(/(?:^|[\s,])(?:дедлайн|срок|до|на|к|в)\s*$/i, ' ').replace(/\s+/g, ' ').replace(/^[\s,.:;-]+|[\s,.:;-]+$/g, '');
    if (!title) return false;
    tasks.push(normTask({ id: 't' + Date.now(), text: title.charAt(0).toUpperCase() + title.slice(1), start: daily ? '' : start, due: daily ? '' : due, time: time, done: false, daily: daily, doneDay: '', u: Date.now() }));
    renderTasks(); saveTasks();
    offAdd(text, 'Записал задачу «' + title + '»' + (due ? ', срок ' + relD(due) : '') + (time ? ' ' + time : '') + (daily ? ', каждый день' : '') + '.', 'done');
    toast('Записал: «' + title + '»' + (due ? (start ? ', с ' + relD(start) + ' по ' + relD(due) : ', срок ' + relD(due)) : '') + (time ? ' ' + time : '') + (daily ? ', каждый день' : '') + '. Без связи с ПК, на устройстве.', 4500);
    return true;
  }

  // ---------- команды без связи: журнал и очередь ----------
  function offList() { return jget('joffh') || []; }
  function offSave(l) { lsSet('joffh', JSON.stringify(l.slice(-60))); }
  function offAdd(text, reply, kind) {
    var l = offList();
    l.push({ id: 'o' + Date.now() + Math.floor(Math.random() * 99), text: text, reply: reply, kind: kind, t: Date.now(), sent: false });
    offSave(l);
  }
  var flushing = false;
  function flushOffline() {
    if (flushing || !online) return;
    var l = offList(), todo = l.filter(function (x) { return !x.sent; });
    if (!todo.length) return;
    flushing = true;
    var done = todo.filter(function (x) { return x.kind === 'done'; });
    var queued = todo.filter(function (x) { return x.kind === 'queued'; });
    function mark(ids) { var cur = offList(); cur.forEach(function (x) { if (ids.indexOf(x.id) >= 0) x.sent = true; }); offSave(cur); }
    function nextQ() {
      if (!queued.length || !online) { flushing = false; return; }
      var q = queued[0];
      if (lastState && lastState.busy) { setTimeout(nextQ, 2500); return; }
      apiJson('POST', '/api/ask', { text: q.text }).then(function (r) {
        if (r && r.ok) { queued.shift(); mark([q.id]); setTimeout(nextQ, 4000); }
        else setTimeout(nextQ, 3000);
      }, function () { flushing = false; });
    }
    var fin = function () { nextQ(); };
    if (done.length) {
      apiJson('POST', '/api/offline', { items: done.map(function (x) { return { text: x.text, reply: x.reply, t: x.t }; }) }).then(function () { mark(done.map(function (x) { return x.id; })); fin(); }, function () { flushing = false; });
    } else fin();
  }
  function offlineNote() { toast('Нет связи с ПК. Без него я умею только ставить задачи: напишите «добавь задачу …» или «покажи задачи». Голос и остальное работают, когда ПК в сети.', 5500); }

  // ---------- режим без ноутбука: Джарвис отвечает прямо с устройства ----------
  var KEYS = jget('jkeys') || {};
  function hasDirect() { return !!(KEYS.a && KEYS.a.length > 20); }
  var ldlg = [];
  var DMODEL = 'claude-haiku-5-5';
  var DTOOLS = [
    { name: 'add_task', description: 'Добавить задачу пользователя. Даты в формате ГГГГ-ММ-ДД, считай от сегодняшней даты.', input_schema: { type: 'object', properties: { text: { type: 'string' }, due_date: { type: 'string', description: 'срок (дедлайн)' }, start_date: { type: 'string', description: 'начало периода, если задача на промежуток' }, time: { type: 'string', description: 'ЧЧ:ММ' }, description: { type: 'string' }, daily: { type: 'boolean', description: 'повторять каждый день' } }, required: ['text'] } },
    { name: 'list_tasks', description: 'Показать текущие задачи.', input_schema: { type: 'object', properties: {} } },
    { name: 'complete_task', description: 'Отметить задачу выполненной по части названия.', input_schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
    { name: 'delete_task', description: 'Удалить задачу по части названия.', input_schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
    { name: 'show_table', description: 'Показать пользователю таблицу сравнения на экране (цены, характеристики, варианты). Используй для сравнений.', input_schema: { type: 'object', properties: { title: { type: 'string' }, columns: { type: 'array', items: { type: 'string' } }, rows: { type: 'array', items: { type: 'array', items: { type: 'string' } } }, note: { type: 'string' } }, required: ['title', 'columns', 'rows'] } },
    { name: 'show_route', description: 'Построить маршрут на карте между двумя местами (на машине). Если откуда не указано, едем из дома пользователя.', input_schema: { type: 'object', properties: { to: { type: 'string', description: 'куда: адрес или название места с городом' }, from: { type: 'string', description: 'откуда, необязательно' } }, required: ['to'] } }
  ];
  var SEARCH_TOOL = { type: 'web_search_20250305', name: 'web_search', max_uses: 4 };
  var noSearch = false;
  var HOME = lsGet('jhome') || '';
  var dstages = [];
  function geocodeGis(q) {
    var base = 'https://catalog.api.2gis.com/3.0/items';
    function pick(j) { var it = j && j.result && j.result.items && j.result.items[0]; return it && it.point ? { lat: it.point.lat, lon: it.point.lon, label: String(it.full_name || it.address_name || it.name || q).split(',').slice(0, 2).join(',').replace(/^\s+|\s+$/g, '') } : null; }
    return fetch(base + '/geocode?fields=items.point&q=' + encodeURIComponent(q) + '&key=' + encodeURIComponent(KEYS.d)).then(function (r) { return r.json(); }).then(function (j) {
      var p = pick(j); if (p) return p;
      return fetch(base + '?type=branch,building&fields=items.point&page_size=1&q=' + encodeURIComponent(q) + '&key=' + encodeURIComponent(KEYS.d)).then(function (r) { return r.json(); }).then(function (j2) { var p2 = pick(j2); if (!p2) throw new Error('нет в 2ГИС'); return p2; });
    });
  }
  function geocode(q) {
    if (KEYS.d) return geocodeGis(q).catch(function () { return geocodeOsm(q); });
    return geocodeOsm(q);
  }
  function geocodeOsm(q) {
    return fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&accept-language=ru&q=' + encodeURIComponent(q)).then(function (r) { return r.json(); }).then(function (a) {
      if (!a || !a.length) throw new Error('не нашёл место: ' + q);
      return { lat: parseFloat(a[0].lat), lon: parseFloat(a[0].lon), label: String(a[0].display_name || q).split(',').slice(0, 2).join(',').replace(/^\s+|\s+$/g, '') };
    });
  }
  function doRoute(i) {
    var fromQ = i.from || HOME, toQ = i.to;
    if (!fromQ) return Promise.reject(new Error('не знаю, откуда ехать: назовите адрес отправления'));
    return Promise.all([geocode(fromQ), geocode(toQ)]).then(function (pts) {
      var a = pts[0], b = pts[1];
      function viaGis() {
        return fetch('https://routing.api.2gis.com/get_dist_matrix?version=2.0&key=' + encodeURIComponent(KEYS.d), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ points: [{ lon: a.lon, lat: a.lat }, { lon: b.lon, lat: b.lat }], sources: [0], targets: [1], transport: 'driving' }) }).then(function (r) { return r.json(); }).then(function (j) {
          var x = j && j.routes && j.routes[0];
          if (!x || x.status !== 'OK') throw new Error('нет маршрута в 2ГИС');
          return { distance: x.distance, duration: x.duration };
        });
      }
      function viaOsrm() {
        return fetch('https://router.project-osrm.org/route/v1/driving/' + a.lon + ',' + a.lat + ';' + b.lon + ',' + b.lat + '?overview=false').then(function (r) { return r.json(); }).then(function (j) {
          if (!j.routes || !j.routes.length) throw new Error('маршрут не построился');
          return { distance: j.routes[0].distance, duration: j.routes[0].duration };
        });
      }
      return (KEYS.d ? viaGis().catch(viaOsrm) : viaOsrm()).then(function (rt) {
        var km = Math.round(rt.distance / 100) / 10, min = Math.round(rt.duration / 60);
        dstages.push({ type: 'url', title: 'Маршрут: ' + b.label, url: 'https://2gis.kz/almaty/directions/points/' + a.lon + '%2C' + a.lat + '%7C' + b.lon + '%2C' + b.lat });
        loadStages(dstages.slice(), false);
        return 'Маршрут открыт на экране в 2ГИС: ' + a.label + ' → ' + b.label + '. Точное время и расстояние с учётом пробок видны в самом 2ГИС. Для справки, без пробок по дорогам примерно ' + km + ' км и ' + min + ' минут, но выбери вариант по карте 2ГИС, он может отличаться.';
      });
    });
  }
  function findTask(q) {
    q = String(q || '').toLowerCase();
    var l = vis().filter(function (t) { return t.text.toLowerCase().indexOf(q) >= 0; });
    return l[0] || null;
  }
  function runTool(name, i) {
    i = i || {};
    if (name === 'add_task') {
      var t = normTask({ id: 't' + Date.now() + Math.floor(Math.random() * 99), text: String(i.text || '').slice(0, 200), due: i.due_date || '', start: i.start_date || '', time: i.time || '', desc: i.description || '', done: false, daily: !!i.daily, doneDay: '', u: Date.now() });
      if (t.daily) { t.due = ''; t.start = ''; }
      tasks.push(t); renderTasks(); saveTasks();
      return 'Задача добавлена: ' + t.text + (t.due ? ', срок ' + t.due : '') + (t.daily ? ', каждый день' : '');
    }
    if (name === 'list_tasks') {
      var l = vis().filter(function (x) { return !isDone(x); });
      return l.length ? l.map(function (x) { return '- ' + x.text + (dueLabel(x) ? ' (' + dueLabel(x) + ')' : ''); }).join('\n') : 'Задач нет';
    }
    if (name === 'complete_task' || name === 'delete_task') {
      var f = findTask(i.text);
      if (!f) return 'Такой задачи нет';
      f.u = Date.now();
      if (name === 'delete_task') f.del = true; else { if (f.daily) f.doneDay = today(); else f.done = true; setLog(f, today(), true); }
      renderTasks(); saveTasks();
      return (name === 'delete_task' ? 'Удалена: ' : 'Выполнена: ') + f.text;
    }
    if (name === 'show_table') {
      dstages.push({ type: 'table', title: String(i.title || 'Таблица'), columns: i.columns || [], rows: (i.rows || []).map(function (r) { return r.map(String); }), note: i.note || '' });
      loadStages(dstages.slice(), false);
      return 'Таблица показана на экране.';
    }
    if (name === 'show_route') return doRoute(i).catch(function (e) { return 'Не получилось: ' + e.message; });
    return 'Неизвестное действие';
  }
  function directSystem() {
    var n = new Date();
    var days = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
    var s = 'Ты Джарвис, личный голосовой помощник пользователя из Алматы. Сейчас ты работаешь прямо с телефона или iPad, ноутбук недоступен. ' +
      'Отвечай по-русски, коротко и по делу, обычным разговорным текстом без разметки и списков со звёздочками. ' +
      'ФОРМАТ ОТВЕТА. Первая строка всегда «ГОЛОС: » и одна-две короткие фразы с самым главным: ответ на вопрос или итог. Её озвучат вслух. Со второй строки, только если есть что добавить, дай подробности текстом: найденные факты, параметры сравнения, причины выбора, до 6 коротких предложений. Для простого вопроса или команды достаточно одной строки «ГОЛОС: …». Не повторяй в подробностях то, что уже сказано в первой строке, не пиши вступлений и лишних слов, токены дорогие. Если пользователь сравнивает, в голосовой строке честно скажи, какой вариант лучше, а параметры и причины дай в подробностях. ' +
      'Ты умеешь: отвечать на вопросы, управлять задачами пользователя (add_task, list_tasks, complete_task, delete_task), искать в интернете (web_search) для цен, новостей и фактов, показывать таблицу сравнения (show_table) и строить маршрут на карте (show_route). Задачу добавляй сразу, не переспрашивай. Для сравнений сначала найди данные, затем покажи таблицу и коротко назови итог. ' +
      'Открывать сайты и программы на компьютере ты сейчас не можешь: если просят, коротко скажи, что это доступно, когда ноутбук включён. Не выдумывай цены и факты, ссылайся на найденное. Пометки «Системная пометка» в истории показывают, что поиск и действия правда были выполнены: не отрицай этого и не извиняйся за то, что было сделано. В своих ответах такие пометки не пиши. ' +
      'Сегодня ' + days[n.getDay()] + ', ' + today() + ', время ' + pad(n.getHours()) + ':' + pad(n.getMinutes()) + '.';
    var act = vis().filter(function (x) { return !isDone(x); }).slice(0, 25);
    if (act.length) s += '\nТекущие задачи пользователя:\n' + act.map(function (x) { return '- ' + x.text + (dueLabel(x) ? ' (' + dueLabel(x) + ')' : ''); }).join('\n');
    try {
      if (wx && wx.j && wx.j.current) s += '\nПогода в Алматы (на ' + new Date(wx.t).getHours() + ':00): ' + Math.round(wx.j.current.temperature_2m) + '°, ' + (WMO[wx.j.current.weather_code] || '') + '.';
    } catch (e) {}
    return s;
  }
  function anthropic(msgs) {
    return fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': KEYS.a, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: JSON.stringify({ model: DMODEL, max_tokens: 800, system: directSystem(), tools: noSearch ? DTOOLS : DTOOLS.concat([SEARCH_TOOL]), messages: msgs })
    }).then(function (r) {
      return r.json().then(function (j) {
        if (!r.ok) {
          var m = (j && j.error && j.error.message) || ('ошибка ' + r.status);
          if (!noSearch && /web_search|web search/i.test(m)) { noSearch = true; return anthropic(msgs); }
          throw new Error(r.status === 401 ? 'неверный ключ Anthropic' : m);
        }
        return j;
      });
    });
  }
  function directShow(busy) {
    dlg = { id: 'local', messages: ldlg.slice(), live: [], busy: !!busy };
    renderLog();
  }
  function directAsk(text) {
    ensureCtx();
    if (view === 'amb') setView('ctl');
    ldlg.push({ role: 'user', text: text });
    directShow(true);
    local.think = true; refreshCore();
    var ll = $('liveline'); ll.className = 'on'; ll.textContent = 'Думаю...';
    var hist = [];
    ldlg.slice(0, -1).slice(-12).forEach(function (m) {
      var c = m.text;
      if (m.role !== 'user' && m.actions && m.actions.length) c += '\n[Системная пометка: в этом ответе действительно выполнено: ' + m.actions.join('; ') + ']';
      hist.push({ role: m.role === 'user' ? 'user' : 'assistant', content: c });
    });
    // начало истории всегда с реплики пользователя
    while (hist.length && hist[0].role !== 'user') hist.shift();
    var msgs = hist.concat([{ role: 'user', content: text }]);
    var actions = [];
    dstages = [];
    function step(n) {
      return anthropic(msgs).then(function (j) {
        var cont = j.content || [];
        cont.forEach(function (b) { if (b.type === 'server_tool_use') actions.push('Поиск: ' + String((b.input && b.input.query) || '').slice(0, 60)); });
        var uses = cont.filter(function (b) { return b.type === 'tool_use'; });
        if (j.stop_reason === 'pause_turn' && n < 6) {
          msgs.push({ role: 'assistant', content: cont });
          return step(n + 1);
        }
        if (j.stop_reason === 'tool_use' && uses.length && n < 6) {
          msgs.push({ role: 'assistant', content: cont });
          return Promise.all(uses.map(function (u) {
            actions.push(({ add_task: 'Задача добавлена', list_tasks: 'Задачи', complete_task: 'Задача выполнена', delete_task: 'Задача удалена', show_table: 'Таблица', show_route: 'Маршрут' })[u.name] || u.name);
            return Promise.resolve(runTool(u.name, u.input)).then(function (out) { return { type: 'tool_result', tool_use_id: u.id, content: String(out) }; });
          })).then(function (res) {
            msgs.push({ role: 'user', content: res });
            return step(n + 1);
          });
        }
        return (j.content || []).filter(function (b) { return b.type === 'text'; }).map(function (b) { return b.text; }).join('\n').replace(/^\s+|\s+$/g, '') || 'Готово.';
      });
    }
    return step(0).then(function (reply) {
      var vm = /^\s*ГОЛОС:\s*([^\n]*)\n?([\s\S]*)$/.exec(reply), spoken = null;
      if (vm && vm[1].trim()) { spoken = vm[1].trim(); reply = spoken + (vm[2].trim() ? '\n\n' + vm[2].trim() : ''); }
      ldlg.push({ role: 'bot', text: reply, actions: actions, stages: dstages.slice() });
      saveCurLocal();
      directShow(false);
      local.think = false; refreshCore();
      ll.className = ''; ll.textContent = '';
      offAdd(text, reply, 'done');
      if (voiceOn && KEYS.e) speak(spoken || shortSpeech(reply));
    }, function (e) {
      ldlg.push({ role: 'bot', text: 'Не получилось: ' + (e && e.message || 'нет связи') + '.', actions: [] });
      directShow(false);
      local.think = false; refreshCore();
      ll.className = ''; ll.textContent = '';
    });
  }
  // голос без ноутбука: запись уходит в Groq прямо с устройства
  function wavOf(pcmBuf) {
    var n = pcmBuf.byteLength, b = new ArrayBuffer(44 + n), v = new DataView(b), i;
    function s(o, str) { for (var k = 0; k < str.length; k++) v.setUint8(o + k, str.charCodeAt(k)); }
    s(0, 'RIFF'); v.setUint32(4, 36 + n, true); s(8, 'WAVE'); s(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, n, true);
    new Uint8Array(b, 44).set(new Uint8Array(pcmBuf));
    return b;
  }
  function groqStt(pcmBuf) {
    var fd = new FormData();
    fd.append('file', new Blob([wavOf(pcmBuf)], { type: 'audio/wav' }), 'speech.wav');
    fd.append('model', 'whisper-large-v3-turbo');
    fd.append('language', 'ru');
    fd.append('response_format', 'json');
    return fetch('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: 'Bearer ' + KEYS.g }, body: fd }).then(function (r) {
      if (!r.ok) throw new Error('groq ' + r.status);
      return r.json();
    });
  }
  // окно настроек
  function cfgStatus() {
    $('cfg-st').textContent = 'Адреса и расстояния: ' + (KEYS.d ? 'через 2ГИС' : 'нужен ключ 2ГИС (по желанию, иначе менее точно)') + '. Ответы без ноутбука: ' + (hasDirect() ? 'включены' : 'нужен ключ Anthropic') + '. Слушать без ноутбука: ' + (KEYS.g ? 'включено' : 'нужен ключ Groq (по желанию)') + '. Говорить без ноутбука: ' + (KEYS.e ? 'включено' : 'нужен ключ ElevenLabs (по желанию, иначе только текст)') + '.';
  }
  $('b-cfg').onclick = function () { $('cfg-dk').value = ''; $('cfg-dk').placeholder = KEYS.d ? 'ключ сохранён (введите новый, чтобы заменить)' : 'не задан'; $('cfg-ak').value = ''; $('cfg-gk').value = ''; $('cfg-ek').value = ''; $('cfg-vid').value = KEYS.vid || ''; $('cfg-ek').placeholder = KEYS.e ? 'ключ сохранён (введите новый, чтобы заменить)' : 'не задан'; $('cfg-ak').placeholder = KEYS.a ? 'ключ сохранён (введите новый, чтобы заменить)' : 'не задан'; $('cfg-gk').placeholder = KEYS.g ? 'ключ сохранён (введите новый, чтобы заменить)' : 'не задан'; cfgStatus(); $('cfg').className = 'on'; };
  $('cfg-x').onclick = function () { $('cfg').className = ''; };
  $('cfg-save').onclick = function () {
    var a = $('cfg-ak').value.replace(/\s+/g, ''), g = $('cfg-gk').value.replace(/\s+/g, ''), e = $('cfg-ek').value.replace(/\s+/g, '');
    var dk = $('cfg-dk').value.replace(/\s+/g, '');
    if (a) KEYS.a = a; if (g) KEYS.g = g; if (e) KEYS.e = e; if (dk) KEYS.d = dk;
    $('cfg-dk').value = '';
    $('cfg-ek').value = '';
    var vv = $('cfg-vid').value.replace(/[^A-Za-z0-9]/g, '');
    if (vv) KEYS.vid = vv; else delete KEYS.vid;
    lsSet('jkeys', JSON.stringify(KEYS));
    $('cfg-ak').value = ''; $('cfg-gk').value = '';
    cfgStatus(); toast('Сохранено на этом устройстве', 2500);
  };
  $('cfg-clear').onclick = function () { KEYS = {}; $('cfg-dk').placeholder = 'не задан'; $('cfg-ek').placeholder = 'не задан'; lsSet('jkeys', '{}'); $('cfg-ak').placeholder = 'не задан'; $('cfg-gk').placeholder = 'не задан'; cfgStatus(); toast('Ключи удалены', 2500); };
  function sendText(text) {
    if (!online && hasDirect()) { directAsk(text); return; }
    if (!online) { if (!offlineCmd(text)) { offAdd(text, 'Без связи с ПК не разобрать. Сохранил и передам Джарвису, когда ПК будет в сети.', 'queued'); toast('Сохранил. Джарвис выполнит, когда ПК будет в сети.', 4500); } return; }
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
      ll.className = ''; ll.textContent = '';
      if (!offlineCmd(text)) { offAdd(text, 'Без связи с ПК не разобрать. Сохранил и передам Джарвису, когда ПК будет в сети.', 'queued'); toast('Сохранил. Джарвис выполнит, когда ПК будет в сети.', 4500); }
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
  function growText() { var t = $('text'); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 2, 120) + 'px'; }
  $('text').oninput = growText;
  $('text').onkeydown = function (e) { if (e.keyCode === 13 && !e.shiftKey) { e.preventDefault(); submitText(); setTimeout(growText, 0); } };

  $('mic').onclick = function () {
    lastTouch = Date.now();
    if (!online && !KEYS.g) { toast('Голос без ноутбука: добавьте ключ Groq в настройках (шестерёнка) или пишите текстом.', 4500); return; }
    if (local.rec) { stopRec(); return; }
    stopSpeech();
    startRec();
  };

  // ядро: нажатие = слушать (в Ambient сначала переходим в Control)
  $('core').onclick = function () {
    lastTouch = Date.now();
    if (!online && !KEYS.g && view === 'ctl') { toast('Голос без ноутбука: добавьте ключ Groq в настройках или пишите текстом.', 4500); return; }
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
    if (!online) { ldlg = []; curLocal = null; directShow(false); return; }
    apiJson('POST', '/api/new', {}).then(function () { rev = -1; poll(); }, function () { ldlg = []; curLocal = null; directShow(false); });
  };
  $('b-pc').onclick = function () { apiJson('POST', '/api/show', {}).then(function () { toast('Окно открыто на компьютере', 1800); }, function () {}); };
  // ---------- история: тонкие строки, нажал и попал в диалог ----------
  var curLocal = null; // номер текущего диалога, который ведётся на устройстве
  function localList() { return jget('jlocal') || []; }
  function localSave(l) {
    l.sort(function (x, y) { return y.updated - x.updated; });
    lsSet('jlocal', JSON.stringify(l.slice(0, 20)));
  }
  function saveCurLocal() {
    if (!ldlg.length) return;
    var l = localList(), d = null, i;
    for (i = 0; i < l.length; i++) if (l[i].id === curLocal) d = l[i];
    if (!d) { curLocal = 'l' + Date.now(); d = { id: curLocal, title: '', updated: 0, messages: [] }; l.push(d); }
    d.title = d.title || (ldlg[0].text || '').slice(0, 80);
    d.updated = Date.now();
    d.messages = ldlg.slice(-60).map(function (x) { return { role: x.role, text: x.text, actions: x.actions || [] }; });
    localSave(l);
  }
  function openLocalCopy(d, title) {
    ldlg = d.messages.map(function (x) { return { role: x.role, text: x.text, actions: x.actions || [] }; });
    curLocal = d.id && /^l/.test(d.id) ? d.id : null;
    clearStage();
    setView('ctl');
    directShow(false);
    $('drawer').className = 'closed';
    setTimeout(function () { try { $('text').focus(); } catch (e) {} }, 400);
  }
  function cacheServerDialogs(list) {
    var idx = jget('jdcidx') || {}, todo = list.slice(0, 10).filter(function (it) { return idx[it.id] !== it.updated; });
    (function next() {
      var it = todo.shift();
      if (!it || !online) return;
      apiJson('GET', '/api/dialog?id=' + encodeURIComponent(it.id)).then(function (d) {
        if (d && d.messages) { lsSet('jdc_' + it.id, JSON.stringify(d.messages)); idx[it.id] = it.updated; lsSet('jdcidx', JSON.stringify(idx)); }
        setTimeout(next, 200);
      }, function () {});
    })();
  }
  function fmtWhen(t) { return new Date(t).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); }
  function row(title, meta, cls, fn) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = cls || '';
    b.appendChild(el('b', '', title));
    b.appendChild(el('small', '', meta));
    b.onclick = fn;
    return b;
  }
  $('b-hist').onclick = function () {
    var d = $('drawer');
    if (d.className.indexOf('closed') < 0) { d.className = 'closed'; return; }
    function fill(list, fromCache) {
      var box = $('dlist');
      box.innerHTML = '';
      var any = false;
      // что ещё ждёт ноутбука
      offList().filter(function (o) { return o.kind === 'queued' && !o.sent; }).reverse().forEach(function (o) {
        any = true;
        box.appendChild(row(o.text, 'ждёт ПК · ' + fmtWhen(o.t), 'pend', function () { toast('Эта команда уйдёт Джарвису, когда ноутбук будет в сети.', 3000); }));
      });
      // диалоги, которые велись на устройстве
      localList().forEach(function (it) {
        any = true;
        box.appendChild(row(it.title || 'Диалог', fmtWhen(it.updated) + ' · ' + it.messages.length + ' · на устройстве', it.id === curLocal && !online ? 'cur' : '', function () { stopSpeech(); openLocalCopy(it); }));
      });
      // диалоги с ноутбука
      list.forEach(function (it) {
        any = true;
        var meta = (it.current && online ? 'ОТКРЫТ · ' : '') + fmtWhen(it.updated) + ' · ' + it.n;
        box.appendChild(row(it.title || 'Диалог', meta, it.current && online ? 'cur' : '', function () {
          stopSpeech();
          if (online) {
            apiJson('POST', '/api/open', { id: it.id }).then(function () { clearStage(); rev = -1; setView('ctl'); $('drawer').className = 'closed'; poll(); setTimeout(function () { try { $('text').focus(); } catch (e) {} }, 500); }, function () { toast('Не получилось открыть диалог', 3000); });
            return;
          }
          var c = jget('jdc_' + it.id);
          if (!c) { toast('Этот диалог ещё не сохранён на устройстве. Откройте историю при включённом ноутбуке.', 4500); return; }
          openLocalCopy({ id: 'c' + it.id, messages: c });
        }));
      });
      if (!any) box.appendChild(el('div', '', 'Пока пусто.'));
      d.className = '';
    }
    apiJson('GET', '/api/history').then(function (list) { lsSet('jhistlist', JSON.stringify(list)); fill(list, false); cacheServerDialogs(list); }, function () { fill(jget('jhistlist') || [], true); });
  };
  $('dclose').onclick = function () { $('drawer').className = 'closed'; };

  // ---------- старт ----------
  placeCore();
  setView('amb');
  if (EMBED) {
    body.className += ' embed';
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeSec(); });
    var zw = window.innerWidth, zz = zw >= 1700 ? 1.5 : zw >= 1400 ? 1.35 : zw >= 1100 ? 1.2 : 1;
    if (zz > 1) { $('sec').style.zoom = zz; $('reader').style.zoom = zz; }
    var em = /[?&]sec=(\w+)/.exec(location.search);
    openSec(em ? em[1] : 'tasks');
  }
  var ca = lsGet('jaccent');
  if (ca) { accent = ca; body.style.setProperty('--a', ca); }
  renderTasks(); showCachedRates(); rates();
  var cachedModes = jget('jmodes'); renderModes(cachedModes && Object.keys(cachedModes).length ? cachedModes : { work: { title: 'work' } });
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
