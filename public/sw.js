const CACHE_NAME = 'lecciones-vk-v5-2';
const APP_SHELL = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/css/styles.css',
  '/icons/logo-ipuc.png',
  '/icons/ninos-ed.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
  '/js/app.js',
  '/js/api.js',
  '/js/utils.js',
  '/js/components/lightbox.js',
  '/js/components/modal.js',
  '/js/components/installModal.js',
  '/js/views/login.js',
  '/js/views/categories.js',
  '/js/views/months.js',
  '/js/views/sundays.js',
  '/js/views/lesson.js',
  '/js/views/review.js',
  '/js/views/teachers.js',
  '/js/views/account.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.all(
        APP_SHELL.map(async (url) => {
          try {
            const res = await fetch(new Request(url, { cache: 'reload' }));
            if (res && res.ok) await cache.put(url, res);
          } catch {
            // ignore offline asset during install
          }
        })
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never cache authenticated API calls or private photos in the SW cache
  if (url.pathname.startsWith('/api/')) {
    return;
  }

  // SPA navigation requests: network-first with cached index fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(new Request(req.url, { cache: 'no-cache' }))
        .then((res) => {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', clone));
          return res;
        })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  // Static app shell: network-first so updates appear immediately, fallback to cache offline
  event.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res && res.ok) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(url.pathname, clone));
        }
        return res;
      })
      .catch(() => caches.match(url.pathname).then((c) => c || caches.match(req)))
  );
});
