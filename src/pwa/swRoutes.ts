// The service worker's routing, without browser APIs (tested in npm test by
// scripts/test-pwa.ts): which strategy each request gets, the cache names,
// the 206 answer to a Range request from a full cached file, and which media
// to drop when the media cache is over its size.

export type Strategy = 'network-only' | 'cache-first' | 'stale-while-revalidate' | 'navigation' | 'media';

export const SHELL_PREFIX = 'tenza-shell-';
export const MEDIA_CACHE = 'tenza-media';
export const FONTS_CACHE = 'tenza-fonts';
/** The media cache's size limit: past it, the oldest files go. */
export const MEDIA_MAX_BYTES = 60 * 1024 * 1024;
/** Kept with each cached media file (when it was cached, its size). */
export const AT_HEADER = 'x-tenza-cached-at';
export const SIZE_HEADER = 'x-tenza-size';

const FONT_HOSTS = new Set(['fonts.googleapis.com', 'fonts.gstatic.com']);
/** The game's big files (public/): cached the first time they are used. */
const MEDIA_DIRS = /^\/(models|textures|music|horns)\//;
/** Small files of the app's frame, refreshed in the background. */
const FRAME = /^\/(manifest\.webmanifest|splash\.webp|icons\/|splash\/|screenshots\/)/;
/** Never from a cache: the server's services, multiplayer, admin, the worker itself. */
const SERVER = /^\/(api|admin|mp)(\/|$)|^\/sw\.js$/;

type HeadersLike = { get(name: string): string | null } | Record<string, string | undefined>;
function header(h: HeadersLike | undefined, name: string): string {
  if (!h) return '';
  if (typeof (h as { get?: unknown }).get === 'function') return (h as { get(n: string): string | null }).get(name) ?? '';
  const rec = h as Record<string, string | undefined>;
  const key = Object.keys(rec).find((k) => k.toLowerCase() === name);
  return key ? rec[key] ?? '' : '';
}

/**
 * The strategy for one request. `origin` is the game's own (the worker's);
 * `navigate` is true for a page load (request.mode === 'navigate').
 */
export function strategyFor(
  url: string | URL,
  method: string,
  headers?: HeadersLike,
  origin = 'https://tenza-hover.onrender.com',
  navigate = false,
): Strategy {
  const u = typeof url === 'string' ? new URL(url, origin) : url;
  if (method.toUpperCase() !== 'GET') return 'network-only';
  if (u.protocol === 'ws:' || u.protocol === 'wss:' || header(headers, 'upgrade').toLowerCase() === 'websocket') return 'network-only';
  if (u.origin !== new URL(origin).origin) return FONT_HOSTS.has(u.hostname) ? 'stale-while-revalidate' : 'network-only';
  const p = u.pathname;
  if (SERVER.test(p)) return 'network-only';
  if (navigate || (header(headers, 'accept').includes('text/html') && !/\.[a-z0-9]+$/i.test(p)) || p === '/index.html') return 'navigation';
  // (the pilot's engine and model: kept from one version to the next, their names change with them)
  if (/^\/assets\/.*\.(wasm|onnx)$/.test(p)) return 'media';
  if (p.startsWith('/assets/')) return 'cache-first';
  if (MEDIA_DIRS.test(p)) return 'media';
  if (FRAME.test(p)) return 'stale-while-revalidate';
  return 'network-only';
}

/** The byte range asked for ("bytes=a-b", "bytes=a-", "bytes=-n") in a file of `size` bytes, or null. */
export function parseRange(range: string, size: number): { start: number; end: number } | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!m || (m[1] === '' && m[2] === '') || size <= 0) return null;
  let start: number, end: number;
  if (m[1] === '') {
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(size - 1, Number(m[2]));
  }
  return start <= end && start < size ? { start, end } : null;
}

/** The answer to a Range request from the whole file: 206 with that part, or 416 if the range is wrong. */
export function partialResponse(body: ArrayBuffer, range: string, type: string): Response {
  const size = body.byteLength;
  const r = parseRange(range, size);
  if (!r) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  return new Response(body.slice(r.start, r.end + 1), {
    status: 206,
    headers: {
      'Content-Type': type || 'application/octet-stream',
      'Content-Range': `bytes ${r.start}-${r.end}/${size}`,
      'Content-Length': String(r.end - r.start + 1),
      'Accept-Ranges': 'bytes',
    },
  });
}

/** Only whole, readable, successful answers are kept (no 206, no opaque, no error). */
export const cacheable = (r: { ok: boolean; status: number; type: string }) => r.ok && r.status === 200 && r.type !== 'opaque';

/** The media to drop (oldest first) to fit in `max` bytes. */
export function pickEvictions(entries: { url: string; size: number; at: number }[], max = MEDIA_MAX_BYTES): string[] {
  let total = entries.reduce((s, e) => s + e.size, 0);
  const out: string[] = [];
  for (const e of [...entries].sort((a, b) => a.at - b.at)) {
    if (total <= max) break;
    out.push(e.url);
    total -= e.size;
  }
  return out;
}

/** A list cut in groups of `n` (the first download, a few files at a time). */
export function batches<T>(list: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}

/** The page shown for a first visit without network (nothing cached yet). */
export const OFFLINE_HTML = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#000"><title>TENZA HOVER</title><style>html,body{margin:0;height:100%;background:#000;color:#e5e7eb;font:16px/1.5 system-ui,sans-serif}main{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;padding:24px;box-sizing:border-box;text-align:center}img{width:96px;height:96px;border-radius:22px}p{margin:0;max-width:30em}small{color:#9ca3af}button{margin-top:8px;padding:10px 20px;border:0;border-radius:999px;background:#22d3ee;color:#000;font-weight:700;font-size:15px}</style></head><body><main><img src="/icons/icon-192.png" alt=""><p id="m">Connecte-toi une première fois pour télécharger le jeu.</p><small id="s">Hors ligne</small><button id="b" onclick="location.reload()">Réessayer</button></main><script>var l=(navigator.language||'fr').slice(0,2);if(l==='en'){m.textContent='Go online once to download the game.';s.textContent='Offline';b.textContent='Retry'}else if(l==='es'){m.textContent='Conéctate una primera vez para descargar el juego.';s.textContent='Sin conexión';b.textContent='Reintentar'}</script></body></html>`;
