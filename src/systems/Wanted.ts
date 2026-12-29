// Wanted by the police (pure, tested by scripts/test-police.ts):
//  - 0 to 5 stars. Speeding by more than 10 km/h, caught by a radar or by a
//    police car near: 1 star (2 from 40 km/h over, 3 from 80); again: one more,
//    3 at most. Running a red light in front of the police: one. Running into a car or a person: one more, 4 at most. Into a
//    police car: two more. Fleeing for long under their eyes: one more, 4 at most;
//  - each offence counts, but there is no fine before the arrest: the player
//    is told of it, and pays, only then (or on giving oneself up at a police
//    station: 25 % less). Never arrested: nothing to pay;
//  - out of the police's sight long enough, the stars go out. But the police
//    remembers: it comes back looking for the rider, several times, minutes
//    apart, and spotted then, the stars are back. When it has come for the
//    last time, it is over.
import { SPEED_TOLERANCE } from '../data/radars';
import { sanitizeAppearance, type Appearance } from '../game/engine/PoliceDescription';

export { SPEED_TOLERANCE };
export const MAX_STARS = 5;
export type Offence = 'radar' | 'speed' | 'red' | 'vehicle' | 'police' | 'person' | 'flee' | 'slow' | 'papers';
export const OFFENCES: Offence[] = ['radar', 'speed', 'red', 'vehicle', 'police', 'person', 'flee', 'slow', 'papers'];

export interface Wanted {
  stars: number;
  /** What is due once arrested ($), and how many times what. */
  fine: number;
  offences: Partial<Record<Offence, number>>;
  /** Seconds out of the police's sight (with stars). */
  unseen: number;
  /** Seconds under its eyes since the last star. */
  chased: number;
  /** After losing the stars: how many times the police will still come back, in how many seconds, and with how many stars. */
  returns: number;
  returnIn: number;
  returnStars: number;
}
/** What is kept in the save. */
export type WantedMemory = Pick<Wanted, 'fine' | 'offences' | 'returns' | 'returnStars'> & {
  /** What they were described as, when they no longer look like it (engine/PoliceDescription). */
  desc?: Appearance;
};

export const noWanted = (): Wanted => ({ stars: 0, fine: 0, offences: {}, unseen: 0, chased: 0, returns: 0, returnIn: 0, returnStars: 0 });

export const MAX_FINE = 5000;
/** $ for an offence (speeding: by the km/h over the limit). */
export function fineOf(o: Offence, over = 0): number {
  switch (o) {
    case 'radar':
    case 'speed': return Math.min(900, 40 + Math.round(over) * 4);
    case 'red': return 150;
    case 'vehicle': return 200;
    case 'person': return 500;
    case 'police': return 750;
    case 'flee': return 250;
    // (a check on the motorway: engine/IdentityCheck)
    case 'slow': return 60;
    case 'papers': return 100;
  }
}
/** The stars an offence brings the rider to, from `stars`. */
export function starsAfter(stars: number, o: Offence, over = 0): number {
  const up = (n: number, cap: number) => Math.max(stars, Math.min(cap, stars + n));
  if (o === 'radar' || o === 'speed') return Math.max(over > 80 ? 3 : over > 40 ? 2 : 1, up(1, 3));
  if (o === 'police') return up(2, MAX_STARS);
  if (o === 'slow' || o === 'papers') return stars;
  return up(1, 4);
}
export const isSpeeding = (kmh: number, limit: number) => kmh > limit + SPEED_TOLERANCE;

export function commit(w: Wanted, o: Offence, over = 0): Wanted {
  return {
    ...w, stars: starsAfter(w.stars, o, over), fine: Math.min(MAX_FINE, w.fine + fineOf(o, over)),
    offences: { ...w.offences, [o]: (w.offences[o] ?? 0) + 1 }, unseen: 0, chased: 0,
  };
}

/** Out of sight this long (s), the stars go out. */
export const loseTime = (stars: number) => 10 + 6 * stars;
/** Under the police's eyes this long, fleeing: one more star. */
export const FLEE_TIME = 75;
/** How many times the police comes back for someone who had this many stars. */
export const returnsFor = (stars: number) => 1 + Math.ceil(stars / 2);
/** Before it comes back (s): 50 to 130 s. */
export const returnDelay = (rnd: number) => 50 + 80 * rnd;

export type WantedEvent = 'lost' | 'patrol' | 'flee';
/**
 * Time goes by. `seen`: the police sees the rider now (with stars). Without
 * stars, the countdown to its next return: 'patrol' when it comes ('spotted'
 * or 'patrolGone' then say how that went). `lose`: the search given up sooner
 * (the rider no longer looks as described).
 */
export function tickWanted(w: Wanted, dt: number, seen: boolean, rnd: () => number = Math.random, lose = 1): { w: Wanted; event: WantedEvent | null } {
  if (w.stars > 0) {
    if (seen) {
      const chased = w.chased + dt;
      if (chased >= FLEE_TIME && w.stars < 4) return { w: commit(w, 'flee'), event: 'flee' };
      return { w: { ...w, unseen: 0, chased }, event: null };
    }
    const unseen = w.unseen + dt;
    if (unseen < loseTime(w.stars) * lose) return { w: { ...w, unseen }, event: null };
    // (found again and lost again: one return less, never more)
    const returns = w.returns > 0 ? w.returns - 1 : returnsFor(w.stars);
    return { w: { ...w, stars: 0, unseen: 0, chased: 0, returns, returnStars: Math.max(1, w.stars - 1), returnIn: returnDelay(rnd()), ...(returns ? {} : { fine: 0, offences: {}, returnStars: 0 }) }, event: 'lost' };
  }
  if (w.returns > 0 && w.returnIn > 0) {
    const returnIn = Math.max(0, w.returnIn - dt);
    return { w: { ...w, returnIn }, event: returnIn === 0 ? 'patrol' : null };
  }
  return { w, event: null };
}
/** The police recognises the rider: the stars are back. */
export const spotted = (w: Wanted): Wanted => ({ ...w, stars: Math.max(1, w.returnStars), unseen: 0, chased: 0, returnIn: 0 });
/** It came back and found nobody: one return less; the last one: it is over. */
export function patrolGone(w: Wanted, rnd: () => number = Math.random): Wanted {
  const returns = Math.max(0, w.returns - 1);
  return returns ? { ...w, returns, returnIn: returnDelay(rnd()) } : noWanted();
}

/** Known to the police (stars, or remembered). */
export const isKnown = (w: Pick<Wanted, 'stars' | 'returns'>) => w.stars > 0 || w.returns > 0;
/** Of one's own accord at a police station: 25 % off. */
export const SURRENDER_OFF = 0.25;

const int = (v: unknown, lo: number, hi: number) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v as number))) : lo);
/** What the save keeps: with stars on leaving the game, the police will come back for them. */
export function toMemory(w: Wanted): WantedMemory | null {
  if (!isKnown(w)) return null;
  return w.stars > 0
    ? { fine: w.fine, offences: w.offences, returns: Math.max(1, w.returns || returnsFor(w.stars)), returnStars: w.stars }
    : { fine: w.fine, offences: w.offences, returns: w.returns, returnStars: w.returnStars };
}
export function sanitizeOffences(v: unknown): Partial<Record<Offence, number>> {
  const m = (v && typeof v === 'object' ? v : {}) as Partial<Record<Offence, number>>, out: Partial<Record<Offence, number>> = {};
  for (const o of OFFENCES) {
    const n = int(m[o], 0, 99);
    if (n) out[o] = n;
  }
  return out;
}
export function sanitizeWanted(v: unknown): WantedMemory | null {
  const m = v as WantedMemory | null | undefined;
  if (!m || typeof m !== 'object') return null;
  const returns = int(m.returns, 0, 4);
  if (!returns) return null;
  const desc = sanitizeAppearance(m.desc);
  return { fine: int(m.fine, 0, MAX_FINE), offences: sanitizeOffences(m.offences), returns, returnStars: int(m.returnStars, 1, MAX_STARS), ...(desc ? { desc } : {}) };
}
export function fromMemory(m: WantedMemory | null | undefined, rnd: () => number = Math.random): Wanted {
  const s = sanitizeWanted(m);
  return s ? { ...noWanted(), fine: s.fine, offences: s.offences, returns: s.returns, returnStars: s.returnStars, returnIn: returnDelay(rnd()) } : noWanted();
}
