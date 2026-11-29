const CACHE = 'bravokurt-shell-v3';
const CORE = ['/', '/manifest.webmanifest', '/favicon.svg', '/icon.svg'];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(CORE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Network-first documents prevent an old cached homepage hiding deployments.
  if (request.mode === 'navigate' || url.pathname === '/') {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (!response.ok) return response;
          return caches.open(CACHE)
            .then(cache => cache.put(request, response.clone()))
            .then(() => response);
        })
        .catch(async () => (await caches.match(request)) || caches.match('/'))
    );
    return;
  }

  // Vite assets are content-hashed, so cache-first is safe for offline reloads.
  event.respondWith(
    caches.match(request).then(cached => cached || fetch(request).then(response => {
      if (!response.ok) return response;
      return caches.open(CACHE)
        .then(cache => cache.put(request, response.clone()))
        .then(() => response);
    }))
  );
});
