/* PowerBatch offline app-shell service worker. */
/* global self, caches, fetch, Request, URL, Response */

const CACHE_VERSION = 'v1';
const CACHE_PREFIX = 'powerbatch-shell-';
const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`;

const ORIGIN = self.location.origin;
const SHELL_URL = `${ORIGIN}/`;
const SHELL_PATH = '/';

// Static files that are always part of the installable shell.
const SHELL_ASSETS = [
  '/manifest.webmanifest',
  '/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
];

const CACHE_FIRST_PATHS = new Set([
  '/manifest.webmanifest',
  '/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
]);

function absoluteUrl(value) {
  return new URL(value, ORIGIN).href;
}

function discoverShellAssets(html) {
  const discovered = new Set();
  const attributePattern = /(?:src|href)="([^"]+)"/g;
  let match;
  while ((match = attributePattern.exec(html)) !== null) {
    const raw = match[1].replace(/&amp;/g, '&');
    if (!raw || raw.startsWith('data:') || raw.startsWith('mailto:')) continue;
    let url;
    try {
      url = new URL(raw, ORIGIN);
    } catch {
      continue;
    }
    if (url.origin !== ORIGIN) continue;
    if (url.pathname.startsWith('/_next/static/') || CACHE_FIRST_PATHS.has(url.pathname)) {
      discovered.add(url.href);
    }
  }
  return [...discovered];
}

function isCacheableResponse(response) {
  return Boolean(response && response.ok && response.type === 'basic');
}

async function cacheFreshShell(cache, html, response) {
  const assets = new Set(SHELL_ASSETS.map(absoluteUrl));
  for (const asset of discoverShellAssets(html)) assets.add(asset);

  await cache.put(SHELL_URL, response);

  await Promise.all(
    [...assets].map(async (assetUrl) => {
      if (assetUrl === SHELL_URL) return;
      const assetResponse = await fetch(assetUrl, { cache: 'reload' });
      if (!isCacheableResponse(assetResponse)) {
        throw new Error(`Could not precache ${assetUrl} (${assetResponse.status})`);
      }
      await cache.put(assetUrl, assetResponse);
    }),
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const shellResponse = await fetch(SHELL_URL, { cache: 'no-store' });
      if (!isCacheableResponse(shellResponse)) {
        throw new Error(`Could not precache the app shell (${shellResponse.status})`);
      }
      const html = await shellResponse.clone().text();
      await cacheFreshShell(cache, html, shellResponse);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

async function handleConnectivityCheck() {
  let online = false;
  try {
    // HEAD is not intercepted by this worker's GET handlers and is never cached.
    const probe = await fetch(
      new Request(new URL('/manifest.webmanifest', ORIGIN).href, { method: 'HEAD', cache: 'no-store' }),
    );
    online = probe.status < 500;
  } catch {
    online = false;
  }
  return new Response(JSON.stringify({ online }), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (isCacheableResponse(response)) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    const fallback = await caches.match(request, { ignoreSearch: true });
    if (fallback) return fallback;
    throw error;
  }
}

async function handleNavigation(request) {
  const url = new URL(request.url);

  try {
    // Network-first: never serve stale HTML while online.
    const response = await fetch(request, { cache: 'no-store' });

    if (
      url.pathname === SHELL_PATH &&
      isCacheableResponse(response) &&
      (response.headers.get('content-type') || '').includes('text/html')
    ) {
      try {
        const html = await response.clone().text();
        const assets = discoverShellAssets(html);
        const cache = await caches.open(CACHE_NAME);
        await cache.put(SHELL_URL, response.clone());
        // Cache any new hashed assets referenced by freshly deployed HTML so
        // an updated shell remains self-contained offline.
        await Promise.all(
          assets.map(async (assetUrl) => {
            if (await cache.match(assetUrl)) return;
            try {
              const assetResponse = await fetch(assetUrl, { cache: 'reload' });
              if (isCacheableResponse(assetResponse)) await cache.put(assetUrl, assetResponse);
            } catch {
              // A failed optional asset fetch must not break the live navigation.
            }
          }),
        );
      } catch {
        // Caching is best-effort; return the live response below.
      }
    }

    return response;
  } catch (error) {
    if (url.pathname === SHELL_PATH) {
      const cached = await caches.match(SHELL_URL);
      if (cached) return cached;
    }
    return new Response('You are offline and this page is not cached yet.', {
      status: 503,
      statusText: 'Offline',
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Never intercept or cache non-GET or cross-origin requests.
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (url.origin !== ORIGIN) return;

  // Never cache, queue or replay API traffic (AI extraction, customer messages).
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return;

  // RSC payload requests are network-only; never treat them as cached HTML.
  if (request.headers.get('RSC') === '1' || url.searchParams.has('_rsc')) return;

  // Small network-reachability probe for the AI offline notice; never cached.
  if (url.pathname === '/__connectivity') {
    event.respondWith(handleConnectivityCheck());
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request));
    return;
  }

  if (url.pathname.startsWith('/_next/static/') || CACHE_FIRST_PATHS.has(url.pathname)) {
    event.respondWith(cacheFirst(request));
  }
});
