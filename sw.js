// App-shell cache. Financial data is NEVER cached: API calls always go to the network.
const VERSION = 'sf2027-v3';
const SHELL = ['./', 'index.html', 'styles.css', 'manifest.webmanifest', 'vendor/supabase.js',
  'js/app.js', 'js/api.js', 'js/engine.js', 'js/ui.js', 'js/config.js', 'icons/icon.svg', 'icons/icon-192.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // Supabase & fonts: network only
  // Network first so updates appear immediately; cache as offline fallback.
  e.respondWith(fetch(e.request).then((r) => {
    const copy = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); return r;
  }).catch(() => caches.match(e.request)));
});
