importScripts('./release-config.js');

// Release atual: mininovelas próprias reproduzidas no PWA com ticket web e sem a ponte IPTV.
// Mantém a reprodução de filmes, séries, canais e shows pela ponte do navegador no computador.
// O aplicativo iOS é nativo e não carrega nem depende deste PWA.
const CACHE = self.EVOTV_PWA_RELEASE.cacheId;
// Reload the cached app shell when the live player overlay changes.
// Refresh the shell for backend-shared profile photos.
// Refresh the shell for TMDB ratings, credits and cast.
// Refresh the shell for Home image loading and profile photos.
// Refresh the shell for persistent Continue Assistindo history.
// Refresh the shell for favorites shared by profile across devices.
// Refresh the login fields and password visibility control without changing the release version.
// Refresh payment request timing in the cached PWA without changing the release version.
// Refresh the payment summary layout and account details without changing the release version.
const APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './auth-api.js',
  './release-config.js',
  './playback-progress.js',
  './device-vault.js',
  './catalog-db.js',
  './series-catalog-db.js',
  './episode-duration.js',
  './episode-media-info.js',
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
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys
      .filter((key) => key !== CACHE && (/^Marte-/i.test(key) || /^evotv-/i.test(key)))
      .map((key) => caches.delete(key))))
    .then(() => self.clients.claim()));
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
