// Кэш оболочки панели: страница открывается и без компьютера (по https).
var CACHE = 'jarvis-shell-v1';
var SHELL = ['./', 'app.js', 'app.css', 'icon.png'];
var ROOT = new URL('./', self.location.href).pathname;
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request;
  var url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.indexOf('/api/') >= 0) return;
  var nav = req.mode === 'navigate';
  if (nav && url.pathname !== ROOT) return;
  var key = nav ? ROOT : req.url;
  e.respondWith(caches.open(CACHE).then(function (c) {
    return c.match(key).then(function (hit) {
      var net = fetch(req).then(function (r) { if (r && r.ok) c.put(key, r.clone()); return r; }).catch(function () { return null; });
      e.waitUntil(net);
      return hit || net.then(function (r) { return r || new Response('Компьютер не в сети', { status: 503 }); });
    });
  }));
});