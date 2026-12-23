const NAME = 'schach-coach-v2';
const DATEIEN = ['./', 'index.html', 'app.js', 'matt.js', 'style.css', 'manifest.json', 'icon-192.png', 'icon-512.png',
  'lib/chess.js', 'lib/stockfish-19-lite-single.js', 'lib/stockfish-19-lite-single.wasm'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(NAME).then((c) => c.addAll(DATEIEN.map((d) => new Request(d, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== NAME).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => { e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request))); });