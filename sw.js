/**
 * Ridge Rush — Service Worker (Offline PWA Support)
 *
 * - Network-First (with cache fallback) for HTML, CSS, JS, and manifest
 * - Cache-First for icons and local Planck.js library
 * - Only lists actually existing local assets in PRECACHE_URLS
 */

const CACHE_VERSION = 'v1';
const CACHE_NAME = `ridge-rush-${CACHE_VERSION}`;

const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/style.css',
  './lib/planck.min.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './js/config.js',
  './js/storage.js',
  './js/audio.js',
  './js/input.js',
  './js/terrain.js',
  './js/physics.js',
  './js/renderer.js',
  './js/main.js',
];

function isCacheFirstAsset(url) {
  return url.pathname.includes('/icons/') || url.pathname.includes('/lib/');
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('ridge-rush-') && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (isCacheFirstAsset(url)) {
    // Cache-First for static icons and Planck.js library
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        });
      })
    );
    return;
  }

  // Network-First for HTML, JS, CSS, manifest (with offline fallback from cache)
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then((cached) => {
          if (cached) return cached;
          if (req.mode === 'navigate') {
            return caches.match('./index.html');
          }
          return new Response('Offline', { status: 503, statusText: 'Offline' });
        })
      )
  );
});
