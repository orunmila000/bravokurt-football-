// BravoScore service worker: instant repeat visits (stale-while-revalidate app shell).
const CACHE = 'bravoscore-shell-v13';
const CORE = ['/', '/manifest.webmanifest', '/favicon.svg', '/icon.svg', '/icon-192.png', '/icon-512.png', '/icon-512-maskable.png', '/apple-touch-icon.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(CORE)).then(() => self.skipWaiting()));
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
  if (url.origin !== self.location.origin || url.pathname.startsWith('/yt/')) return;
  if (url.pathname === '/sw.js') return;
  const isPage = request.mode === 'navigate' || url.pathname === '/';
  const key = isPage ? '/' : request;
  event.respondWith(
    caches.open(CACHE).then(async cache => {
      const cached = await cache.match(key);
      const network = fetch(request).then(response => {
        if (response.ok && response.type === 'basic') cache.put(key, response.clone());
        return response;
      });
      if (cached) {
        event.waitUntil(network.catch(() => {}));
        return cached;
      }
      return network.catch(async () => (await cache.match('/')) || Response.error());
    })
  );
});
