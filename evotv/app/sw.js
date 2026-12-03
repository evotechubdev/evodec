// Marte-06: mininovelas próprias reproduzidas no PWA com ticket web e sem a ponte IPTV.
// Mantém a reprodução de filmes, séries, canais e shows pelo EVOTV Link Bridge 1.12.2.
// Atualiza o shell quando a leitura e o envio das avaliações de séries mudam.
const CACHE = 'Marte-0677f745d7ede52f8655ff771c304d98021f2b3fb76ffe44c8d2c5703db3d45234';
// Reload the cached app shell when the live player overlay changes.
// Refresh the shell for backend-shared profile photos.
const APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './auth-api.js',
  './playback-progress.js',
  './device-vault.js',
  './catalog-db.js',
  './series-catalog-db.js',
  './live-screen.html',
  './live-screen.css',
  './live-screen.js',
  './vendor/mpegts.js',
  './vendor/hls.min.js',
  './manifest.webmanifest',
  './assets/media-placeholder.svg',
  './assets/fallback-shows.png',
  './assets/logo_evotv.png',
  './assets/icon-192.png',
  './assets/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || event.request.method !== 'GET') return;
  event.respondWith((async () => {
    const cached = await caches.match(event.request);
    if (event.request.mode === 'navigate') {
      try {
        const response = await fetch(event.request);
        if (response.ok) {
          const responseCopy = response.clone();
          void caches.open(CACHE).then(cache => cache.put(event.request, responseCopy)).catch(() => {});
        }
        return response;
      } catch {
        const fallback = cached || await caches.match(new URL('./index.html', self.registration.scope).href);
        return fallback;
      }
    }
    if (cached) return cached;
    const response = await fetch(event.request);
    if (response.ok) {
      const responseCopy = response.clone();
      void caches.open(CACHE).then(cache => cache.put(event.request, responseCopy)).catch(() => {});
    }
    return response;
  })());
});
