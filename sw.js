// ── app-shell cache so MICROJAM runs as an installed PWA ────────
const CACHE = 'acna-microjam-v1';

const ASSETS = [
  '/',
  '/index.html',
  '/css/main.css',
  '/manifest.json',
  '/icons/icon.svg',
  '/js/main.js',
  '/js/engine.js',
  '/js/project.js',
  '/js/music.js',
  '/js/rng.js',
  '/js/voices.js',
  '/js/fx.js',
  '/js/granular.js',
  '/js/capture.js',
  '/js/midi.js',
  '/js/mod.js',
  '/js/render.js',
  '/js/ui.js',
  '/worklets/granular-processor.js',
  '/worklets/capture-processor.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || !req.url.startsWith(self.location.origin)) return;

  // Network-first: always pick up edits, fall back to the shell offline.
  event.respondWith(
    fetch(req)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match('/index.html')))
  );
});
