// Файлы приложения хранятся на телефоне и работают без интернета.
// При наличии сети всегда берётся свежая версия с сервера (если сервер отвечает быстрее 4 секунд).
const CACHE = 'cub-v59';
const FILES = ['./', 'index.html', 'style.css', 'ingredients.js', 'app.js', 'gestures.js', 'fonts/golos-cyrillic.woff2', 'fonts/golos-latin.woff2', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'privacy.html', 'i18n.js',
  // английская версия «Menu to Cart»
  'en/', 'en/index.html', 'en/en.js', 'en/manifest.webmanifest', 'en/privacy.html'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const net = fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; });
    const timeout = new Promise(res => setTimeout(res, 4000));
    try {
      const r = await Promise.race([net, timeout]);
      if (r) return r;
    } catch (err) { /* нет сети */ }
    const hit = await c.match(e.request, { ignoreSearch: true });
    return hit || net;
  })());
});
