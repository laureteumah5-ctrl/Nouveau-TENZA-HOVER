// NaviCity's memory (this device, per account): the favourite places and the
// last destinations. Not part of the save. And the length and time of a route.
import { speedLimitAt } from '../data/speedLimits';

export interface SavedPlace { x: number; z: number; name: string; kind: string }
export interface NavMemory { favs: SavedPlace[]; recent: SavedPlace[] }
export const MAX_FAVS = 12;
export const MAX_RECENT = 5;

const key = (user: string | null | undefined) => `TENZA_NAVICITY_V1:${user || 'guest'}`;
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clean = (l: unknown, max: number): SavedPlace[] => (Array.isArray(l) ? l : [])
  .filter((p): p is SavedPlace => Boolean(p) && num(p.x) && num(p.z) && typeof p.name === 'string' && typeof p.kind === 'string')
  .slice(0, max)
  .map((p) => ({ x: p.x, z: p.z, name: p.name.slice(0, 80), kind: p.kind }));

export function loadNav(user: string | null | undefined): NavMemory {
  try {
    const r = JSON.parse(localStorage.getItem(key(user)) || '{}') as Partial<NavMemory> | null;
    return { favs: clean(r?.favs, MAX_FAVS), recent: clean(r?.recent, MAX_RECENT) };
  } catch {
    return { favs: [], recent: [] };
  }
}
export function saveNav(user: string | null | undefined, m: NavMemory) {
  try {
    localStorage.setItem(key(user), JSON.stringify(m));
  } catch {
    // (storage full or refused: kept for this session only)
  }
}

export const samePlace = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.abs(a.x - b.x) < 2 && Math.abs(a.z - b.z) < 2;
const slim = (p: SavedPlace): SavedPlace => ({ x: p.x, z: p.z, name: p.name, kind: p.kind });
export const isFav = (m: NavMemory, p: { x: number; z: number }) => m.favs.some((f) => samePlace(f, p));
/** A favourite added (the oldest makes room) or removed. */
export const toggleFav = (m: NavMemory, p: SavedPlace): NavMemory => ({
  ...m, favs: isFav(m, p) ? m.favs.filter((f) => !samePlace(f, p)) : [slim(p), ...m.favs].slice(0, MAX_FAVS),
});
/** The last destinations, the newest first. */
export const addRecent = (m: NavMemory, p: SavedPlace): NavMemory => ({ ...m, recent: [slim(p), ...m.recent.filter((r) => !samePlace(r, p))].slice(0, MAX_RECENT) });

/** A careful rider: a little under the limit, junctions and bends included. */
const PACE = 0.85;
/** What is left of a route from (x, z): metres, and seconds at the limits (never faster than the board). */
export function routeLeft(route: { x: number; z: number }[], x: number, z: number, maxKmh: number): { m: number; s: number } {
  let m = 0, s = 0, px = x, pz = z;
  for (const p of route) {
    const d = Math.hypot(p.x - px, p.z - pz);
    // (a long straight can cross two limits)
    const n = Math.max(1, Math.min(12, Math.ceil(d / 300)));
    for (let i = 0; i < n; i++) {
      const k = (i + 0.5) / n;
      const v = Math.max(5, Math.min(maxKmh, speedLimitAt(px + (p.x - px) * k, pz + (p.z - pz) * k)) * PACE) / 3.6;
      s += d / n / v;
    }
    m += d;
    px = p.x;
    pz = p.z;
  }
  return { m, s };
}
