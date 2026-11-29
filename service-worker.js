// service-worker.js
const CACHE_VERSION = 'v1.4.0';
const CACHE_NAME    = `migry-${CACHE_VERSION}`;

// Обязательные файлы — без них приложение не запустится
const REQUIRED = [
  './index.html',
  './style.css',
  './app.js',
  './db.js',
  './analytics.js',
  './import.js',
  './manifest.json',
];

// Необязательные — кэшируем по возможности, не блокируем установку
const OPTIONAL = [
  'https://fonts.googleapis.com/css2?family=Manrope:wght@300;400;500;600;700;800&display=swap',
  'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-192.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
  './icons/favicon.ico',
  './icons/logo-shark.png',
];

// ── INSTALL ──────────────────────────────────────────────────────────────────
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async cache => {
      await cache.addAll(REQUIRED);
      await Promise.allSettled(
        OPTIONAL.map(url =>
          fetch(url)
            .then(r => (r.ok ? cache.put(url, r) : null))
            .catch(() => null)
        )
      );
      return self.skipWaiting();
    })
  );
});

// ── ACTIVATE ─────────────────────────────────────────────────────────────────
// Удаляем все старые кэши migry-*, захватываем открытые вкладки
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(names =>
        Promise.all(
          names
            .filter(n => n.startsWith('migry-') && n !== CACHE_NAME)
            .map(n => caches.delete(n))
        )
      )
      .then(() => self.clients.claim())
  );
});

// ── FETCH ────────────────────────────────────────────────────────────────────
// Страница и код своего сайта — network-first: после деплоя сразу свежая версия,
// офлайн — из кэша. Картинки и сторонние библиотеки/шрифты — cache-first.
const isAsset = url =>
  url.origin !== self.location.origin ||
  /\.(png|jpe?g|webp|gif|svg|ico|woff2?)$/i.test(url.pathname);

async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const res = await fetch(request);
    if (res && res.status === 200 && res.type !== 'opaque') {
      cache.put(request, res.clone());
    }
    return res;
  } catch (e) {
    const cached = await cache.match(request, { ignoreSearch: request.mode === 'navigate' });
    if (cached) return cached;
    if (request.mode === 'navigate') {
      const fallback = await cache.match('./index.html');
      if (fallback) return fallback;
    }
    return new Response('Нет соединения', { status: 503 });
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const res = await fetch(request);
    if (res && res.status === 200) cache.put(request, res.clone());
    return res;
  } catch (e) {
    return new Response('', { status: 504 });
  }
}

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (!['http:', 'https:'].includes(url.protocol)) return;

  event.respondWith(isAsset(url) ? cacheFirst(event.request) : networkFirst(event.request));
});

// ── MESSAGE — ручной skipWaiting из UI при обновлении ───────────────────────
self.addEventListener('message', event => {
  if (event.data?.action === 'skipWaiting') {
    self.skipWaiting();
  }
});
