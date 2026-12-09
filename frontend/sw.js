/*
 * sw.js - Service worker: makes PosterForge installable and usable offline.
 *
 * Strategy:
 *  - App files (HTML/CSS/JS/icons) are pre-cached on install.
 *  - Requests to this site: serve from cache instantly, update the cache in
 *    the background ("stale-while-revalidate").
 *  - Google Fonts are cached after the first visit.
 *  - API calls (/api, /ws, other servers) always go to the network.
 *
 * IMPORTANT: change CACHE_NAME whenever you change app files, so users get
 * the new version.
 */
const CACHE_NAME = 'posterforge-v1';
const APP_FILES = [
  './', './index.html', './manifest.json',
  './css/tokens.css', './css/base.css', './css/pages.css', './css/editor.css',
  './js/config.js', './js/core/model.js', './js/core/history.js', './js/core/geometry.js',
  './js/core/render.js', './js/core/pdf.js', './js/core/palette.js', './js/templates.js',
  './js/ui/ui.js', './js/api/index.js', './js/api/local.js', './js/api/http.js',
  './js/live.js', './js/editor.js', './js/app.js', './js/pwa.js',
  './assets/logo.svg', './icons/icon-192.png', './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(APP_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  // Delete caches from older versions.
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameSite = url.origin === self.location.origin;
  const isFont = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!(sameSite || isFont) || url.pathname.includes('/api/') || url.pathname.includes('/files/')) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: sameSite });
      const network = fetch(req)
        .then((res) => {
          if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
          return res;
        })
        .catch(() => cached);
      return cached || network;
    }),
  );
});
