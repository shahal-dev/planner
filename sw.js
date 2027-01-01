// Offline support: app files are cached; map and terrain tiles you've viewed are kept for offline use.
const APP = 'pp-app-v23';
const TILES = 'pp-tiles-v1';
const SHELL = [
  './', 'index.html', 'css/app.css', 'manifest.webmanifest', 'data/dso.json',
  'js/app.js', 'js/astro.js', 'js/geo.js', 'js/camera.js', 'js/gear.js', 'js/terrain.js', 'js/night.js',
  'js/eclipse.js', 'js/deepsky.js', 'js/skyui.js', 'js/ar.js', 'js/calendar.js', 'js/view3d.js', 'js/milkyway.js', 'js/account.js', 'js/free3d.js', 'vendor/vectortile.js', 'vendor/fastpng.js', 'vendor/firebase.js',
  'vendor/maplibre-gl.js', 'vendor/maplibre-gl.css', 'vendor/astronomy.browser.min.js', 'vendor/luxon.min.js', 'vendor/tz-lookup.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/logo.svg', 'icons/bkash-qr.svg', 'icons/apple-touch-icon.png',
];
const TILE_HOSTS = ['s3.amazonaws.com', 'server.arcgisonline.com', 'tile.openstreetmap.org', 'tile.opentopomap.org', 'gibs.earthdata.nasa.gov', 'tiles.openfreemap.org'];
const MAX_TILES = 3000;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(APP).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== APP && k !== TILES).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

async function trim() {
  const c = await caches.open(TILES);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await c.delete(keys[i]);
}

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // Leave analytics and the sign-in handler to the network, never the cache.
  if (u.pathname.startsWith('/_vercel/') || u.pathname.startsWith('/__/') || u.pathname.startsWith('/guide/')) return;
  if (u.origin === location.origin) {
    // App files: network first so updates arrive, cache as fallback offline.
    e.respondWith(fetch(e.request).then((r) => {
      const copy = r.clone(); caches.open(APP).then((c) => c.put(e.request, copy)); return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true })));
    return;
  }
  if (TILE_HOSTS.some((h) => u.hostname.endsWith(h))) {
    // Tiles: cache first.
    e.respondWith(caches.open(TILES).then(async (c) => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok) { c.put(e.request, r.clone()); trim(); }
      return r;
    }));
  }
});
