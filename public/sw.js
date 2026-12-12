// Bricked's service worker: the whole build is cached on install and then served cache-first.
// The build (vite.config.ts) fills in the next two lines in dist/sw.js: a content hash, and every
// file to cache. Any change to the game changes this file, which is how browsers notice an update.
const BUILD = 'dev';
const FILES = [];

const PREFIX = 'bricked-';
const CACHE = PREFIX + BUILD;
const PAGE = 'index.html';
/** A very slow network counts as offline for the page itself. */
const PAGE_TIMEOUT = 3000;

// Each version fills its own cache and waits until the old game is closed (no skipWaiting), so a
// running game never loses files it may still load.
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'no-cache' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Other sites can share this origin on GitHub Pages: only touch our own caches.
    const old = (await caches.keys()).filter((k) => k.startsWith(PREFIX) && k !== CACHE);
    await Promise.all(old.map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

const cached = async (request) => (await caches.open(CACHE)).match(request, { ignoreSearch: true, ignoreVary: true });

/** Network first, so a new version shows up at once; the cached page when offline or too slow. */
async function page(request) {
  const network = fetch(request);
  const saved = await cached(PAGE);
  if (!saved) return network;
  try {
    const late = new Promise((_, reject) => { setTimeout(reject, PAGE_TIMEOUT); });
    const response = await Promise.race([network, late]);
    if (response.ok || response.type === 'opaqueredirect') return response;
  } catch { /* offline or slow */ }
  return saved;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  event.respondWith(
    request.mode === 'navigate' ? page(request) : cached(request).then((hit) => hit ?? fetch(request)),
  );
});
