// The service worker (built to dist/sw.js by the pwaServiceWorker plugin in
// vite.config.ts, with esbuild): the game's shell cached at install, media
// cached when first used, everything served without network afterwards. A new
// version waits until the page asks for it (SKIP_WAITING): never mid-game.
import {
  AT_HEADER, FONTS_CACHE, MEDIA_CACHE, OFFLINE_HTML, SHELL_PREFIX, SIZE_HEADER,
  batches, cacheable, partialResponse, pickEvictions, strategyFor,
} from './swRoutes';

declare const self: ServiceWorkerGlobalScope;
/** Set at build: the files of the shell, the ones it cannot start without, the version. */
declare const PRECACHE: string[];
declare const PRECACHE_CRITICAL: string[];
declare const CACHE_VERSION: string;

const SHELL = `${SHELL_PREFIX}${CACHE_VERSION}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// --- Install: the shell, a few files at a time, each tried 3 times -------------------------
async function precache() {
  const cache = await caches.open(SHELL);
  const failed: string[] = [];
  for (const group of batches(PRECACHE, 6)) {
    await Promise.all(group.map(async (url) => {
      for (let i = 0; i < 3; i++) {
        try {
          const r = await fetch(url, { cache: 'reload' });
          if (cacheable(r)) return cache.put(url, r);
        } catch { /* try again */ }
        await sleep(400 * (i + 1));
      }
      failed.push(url);
    }));
  }
  // (a missing icon or chunk can be fetched later; the page and its main script cannot)
  if (failed.some((u) => PRECACHE_CRITICAL.includes(u))) throw new Error(`precache failed: ${failed.join(', ')}`);
}
self.addEventListener('install', (e) => e.waitUntil(precache()));

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith(SHELL_PREFIX) && k !== SHELL) await caches.delete(k);
  await self.clients.claim();
})()));

// --- Strategies ------------------------------------------------------------------------------
async function navigation(req: Request): Promise<Response> {
  try {
    const r = await Promise.race([fetch(req), sleep(3000).then(() => Promise.reject(new Error('timeout')))]);
    if (r.ok) return r;
  } catch { /* offline or slow: the cached page */ }
  // (the cached page is the one of this worker's version: its scripts are all in the shell)
  const hit = await caches.match('/index.html', { cacheName: SHELL });
  return hit ?? new Response(OFFLINE_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

async function cacheFirst(req: Request): Promise<Response> {
  const hit = await caches.match(req.url, { ignoreSearch: true });
  const range = req.headers.get('range');
  if (hit) return range ? partialResponse(await hit.arrayBuffer(), range, hit.headers.get('content-type') ?? '') : hit;
  if (range) return fetch(req);
  const r = await fetch(req);
  if (cacheable(r)) void caches.open(SHELL).then((c) => c.put(req.url, r.clone())).catch(() => undefined);
  return r;
}

async function staleWhileRevalidate(req: Request, e: FetchEvent): Promise<Response> {
  const name = new URL(req.url).origin === self.location.origin ? SHELL : FONTS_CACHE;
  const cache = await caches.open(name);
  const hit = await cache.match(req, { ignoreSearch: name === SHELL });
  const fresh = fetch(req).then(async (r) => {
    if (cacheable(r)) await cache.put(req, r.clone());
    return r;
  });
  if (hit) {
    e.waitUntil(fresh.catch(() => undefined));
    return hit;
  }
  return fresh;
}

/** The media key: the file's address without query. */
const mediaKey = (url: string) => { const u = new URL(url); u.search = ''; u.hash = ''; return u.href; };

/** A whole media file put in the cache (with its date and size), then the cache trimmed. */
async function storeMedia(key: string, r: Response) {
  const blob = await r.blob();
  const headers = new Headers(r.headers);
  headers.set(AT_HEADER, String(Date.now()));
  headers.set(SIZE_HEADER, String(blob.size));
  headers.delete('content-encoding');
  const cache = await caches.open(MEDIA_CACHE);
  await cache.put(key, new Response(blob, { status: 200, statusText: 'OK', headers }));
  await trimMedia();
}
async function trimMedia() {
  const cache = await caches.open(MEDIA_CACHE);
  const entries: { url: string; size: number; at: number }[] = [];
  for (const k of await cache.keys()) {
    const r = await cache.match(k);
    entries.push({ url: k.url, size: Number(r?.headers.get(SIZE_HEADER) ?? 0), at: Number(r?.headers.get(AT_HEADER) ?? 0) });
  }
  for (const url of pickEvictions(entries)) await cache.delete(url);
}
/** Fetches the whole file (no Range) and keeps it, unless it is already there. */
async function fetchMedia(key: string): Promise<boolean> {
  const cache = await caches.open(MEDIA_CACHE);
  if (await cache.match(key)) return true;
  const r = await fetch(key, { cache: 'no-cache' });
  if (!cacheable(r)) return false;
  await storeMedia(key, r);
  return true;
}

async function media(req: Request, e: FetchEvent): Promise<Response> {
  const key = mediaKey(req.url);
  const range = req.headers.get('range');
  const hit = await (await caches.open(MEDIA_CACHE)).match(key);
  if (hit) return range ? partialResponse(await hit.arrayBuffer(), range, hit.headers.get('content-type') ?? '') : hit;
  if (range) {
    // (the player asks for parts: the network answers, the whole file is cached meanwhile)
    e.waitUntil(fetchMedia(key).catch(() => false));
    return fetch(req);
  }
  const r = await fetch(req);
  if (cacheable(r)) e.waitUntil(storeMedia(key, r.clone()).catch(() => undefined));
  return r;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const s = strategyFor(req.url, req.method, req.headers, self.location.origin, req.mode === 'navigate');
  if (s === 'network-only') return; // the browser's own handling
  if (s === 'navigation') e.respondWith(navigation(req));
  else if (s === 'cache-first') e.respondWith(cacheFirst(req));
  else if (s === 'stale-while-revalidate') e.respondWith(staleWhileRevalidate(req, e));
  else e.respondWith(media(req, e));
});

// --- Messages from the page ----------------------------------------------------------------------
type Msg = { type: 'SKIP_WAITING' } | { type: 'GET_VERSION' } | { type: 'CACHE_ALL_MEDIA'; urls: string[] };
self.addEventListener('message', (e) => {
  const msg = e.data as Msg | null;
  const reply = (data: unknown) => (e.ports[0] ?? (e.source as Client | null))?.postMessage(data);
  if (!msg) return;
  if (msg.type === 'SKIP_WAITING') void self.skipWaiting();
  else if (msg.type === 'GET_VERSION') reply({ type: 'VERSION', version: CACHE_VERSION });
  else if (msg.type === 'CACHE_ALL_MEDIA') {
    e.waitUntil((async () => {
      const urls = [...new Set(msg.urls.map((u) => mediaKey(new URL(u, self.location.origin).href)))];
      let done = 0, failed = 0;
      reply({ type: 'CACHE_PROGRESS', done, total: urls.length });
      for (const url of urls) {
        const ok = await fetchMedia(url).catch(() => false);
        if (!ok) failed++;
        reply({ type: 'CACHE_PROGRESS', done: ++done, total: urls.length });
      }
      reply({ type: 'CACHE_DONE', total: urls.length, failed });
    })());
  }
});
