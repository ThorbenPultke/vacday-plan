// Lets the app start without a connection. Data is kept by the app itself, see src/web/api.ts.
const CACHE = 'app';
const FILES = ['/icon.svg', '/icon-192.png', '/manifest.webmanifest'];
const PATIENCE = 3000;

/** Keeps the page and the files it needs, and drops those of earlier versions. */
async function store(page) {
  const html = await page.clone().text();
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(([, path]) => path);
  const cache = await caches.open(CACHE);
  const wanted = new Set(['/', ...FILES, ...assets]);
  const cached = (await cache.keys()).map(({ url }) => new URL(url).pathname);
  await cache.addAll([...FILES, ...assets].filter((path) => !cached.includes(path)));
  // Last, so that a stored page always has its files.
  await cache.put('/', page);
  await Promise.all(cached.filter((path) => !wanted.has(path)).map((path) => cache.delete(path)));
}

async function load(event) {
  const network = fetch(event.request);
  event.waitUntil(
    network.then((page) => (page.ok ? store(page.clone()) : undefined)).catch(() => undefined),
  );
  const cached = await caches.match('/');
  if (!cached) return network;
  // Away from home, a request may hang for a long time.
  const late = new Promise((resolve) => setTimeout(resolve, PATIENCE, cached));
  return Promise.race([network.catch(() => cached), late]);
}

self.addEventListener('install', (event) => {
  event.waitUntil(fetch('/', { cache: 'no-cache' }).then(store));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== 'GET' || origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    if (pathname === '/') event.respondWith(load(event));
  } else if (pathname.startsWith('/assets/') || FILES.includes(pathname)) {
    event.respondWith(caches.match(pathname).then((cached) => cached ?? fetch(request)));
  }
});
