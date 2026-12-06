// The service worker from the page: registered after the game is drawn,
// checked for a new version when the game comes back to the screen and every
// hour. A new version waits: the player restarts it from the pause menu or the
// start screen (« Redémarrer »), after a save — never a reload mid-game.
import { useSyncExternalStore } from 'react';

interface SwState {
  /** A new version is installed and waiting. */
  waiting: boolean;
  /** Its version, the running one (CACHE_VERSION of each worker). */
  next: string | null;
  current: string | null;
  online: boolean;
}
let state: SwState = { waiting: false, next: null, current: null, online: typeof navigator === 'undefined' ? true : navigator.onLine };
const subs = new Set<() => void>();
const set = (p: Partial<SwState>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const useSw = () => useSyncExternalStore(subscribe, () => state, () => state);

let reg: ServiceWorkerRegistration | null = null;
let beforeRestart: (() => void) | null = null;
/** What to do before the restart (the game's save). */
export const setBeforeRestart = (fn: (() => void) | null) => { beforeRestart = fn; };

/** Asks one worker for its version. */
function versionOf(w: ServiceWorker | null | undefined): Promise<string | null> {
  if (!w) return Promise.resolve(null);
  return new Promise((ok) => {
    const ch = new MessageChannel();
    const t = setTimeout(() => ok(null), 3000);
    ch.port1.onmessage = (e) => { clearTimeout(t); ok((e.data as { version?: string })?.version ?? null); };
    w.postMessage({ type: 'GET_VERSION' }, [ch.port2]);
  });
}

async function noteWaiting(w: ServiceWorker | null) {
  // (the first install has nothing to replace: no banner)
  if (!w || !navigator.serviceWorker.controller) return;
  set({ waiting: true, next: await versionOf(w) });
}

function track(r: ServiceWorkerRegistration) {
  if (r.waiting) void noteWaiting(r.waiting);
  r.addEventListener('updatefound', () => {
    const w = r.installing;
    w?.addEventListener('statechange', () => { if (w.state === 'installed') void noteWaiting(w); });
  });
}

/** Whether the worker is wanted here (not in dev unless ?sw=1, not in a frame, only on https or localhost). */
export function swWanted(): boolean {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return false;
  if ((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV && !new URLSearchParams(location.search).has('sw')) return false;
  try { if (window.self !== window.top) return false; } catch { return false; }
  return location.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
}

export function registerSW() {
  window.addEventListener('online', () => set({ online: true }));
  window.addEventListener('offline', () => set({ online: false }));
  if (!swWanted()) return;
  const go = async () => {
    try {
      reg = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
      track(reg);
      set({ current: await versionOf(navigator.serviceWorker.controller) });
      const check = () => { if (navigator.onLine) reg?.update().catch(() => undefined); };
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
      setInterval(check, 60 * 60 * 1000);
    } catch { /* no worker: the game runs online as before */ }
  };
  if (document.readyState === 'complete') void go();
  else window.addEventListener('load', () => void go(), { once: true });
}

/** « Redémarrer »: save, switch to the waiting version, reload once it is in charge. */
export function restartWithUpdate() {
  const w = reg?.waiting;
  try { beforeRestart?.(); } catch { /* the save is best effort */ }
  if (!w) { location.reload(); return; }
  let done = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (done) return;
    done = true;
    location.reload();
  });
  w.postMessage({ type: 'SKIP_WAITING' });
}

export function useSwUpdate() {
  const s = useSw();
  return { waiting: s.waiting, version: s.next, current: s.current, restart: restartWithUpdate };
}
export const useOnline = () => useSw().online;
/** Whether a worker serves the page (so « hors ligne » downloads can work). */
export const swActive = () => typeof navigator !== 'undefined' && Boolean(navigator.serviceWorker?.controller);

/** Downloads every media file into the worker's cache; `progress` gets (done, total). */
export function cacheAllMedia(urls: string[], progress: (done: number, total: number) => void): Promise<{ total: number; failed: number }> {
  const sw = navigator.serviceWorker?.controller;
  if (!sw) return Promise.reject(new Error('no service worker'));
  // (asked once: the browser may keep the game's files even when space runs low)
  void navigator.storage?.persist?.().catch(() => false);
  return new Promise((ok) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = (e) => {
      const d = e.data as { type: string; done?: number; total?: number; failed?: number };
      if (d.type === 'CACHE_PROGRESS') progress(d.done ?? 0, d.total ?? 0);
      else if (d.type === 'CACHE_DONE') { ch.port1.close(); ok({ total: d.total ?? 0, failed: d.failed ?? 0 }); }
    };
    sw.postMessage({ type: 'CACHE_ALL_MEDIA', urls }, [ch.port2]);
  });
}
