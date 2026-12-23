// The anime speed effect's rules (no drawing here): how strong it is at a
// speed, the steps that go off when a speed is reached (100, 150 … km/h), the
// cars brushed past in a row, a new personal record. Only a show: no money,
// nothing kept but the record the game already had.
import type { GameSettings } from '../types';

/** The lines start at LOW and are at their fullest at HIGH (km/h). */
export const RUSH_LOW = 50;
export const RUSH_HIGH = 210;
/** The steps, in the unit the player reads. */
export const TIERS_KMH = [100, 150, 200, 250, 300] as const;
export const TIERS_MPH = [60, 90, 120, 150, 180] as const;
const KM_PER_MILE = 1.609344;
/** A step goes off again only after falling this far (km/h) below it, and not before this long (s). */
const REARM = 18;
const REARM_TIME = 8;
/** Brushing past: this close (m, side to side), this fast one against the other (km/h); the next one within WINDOW s adds up. */
export const NEAR_GAP = 1.1;
export const NEAR_SPEED = 40;
export const NEAR_WINDOW = 7;
/** Records are told from this speed (km/h). */
const RECORD_FROM = 60;

/** On unless switched off (or the system asks for less motion and nothing was chosen). */
export function speedFxOn(settings: GameSettings | undefined): boolean {
  if (settings?.speedFx !== undefined) return settings.speedFx;
  return !(typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

/** How strong the effect is (0 … 1); the boost adds to it once moving fast enough. */
export function rushLevel(kmh: number, boosting: boolean): number {
  const v = Math.max(0, Math.min(1, (kmh - RUSH_LOW) / (RUSH_HIGH - RUSH_LOW)));
  const boost = boosting ? 0.3 * Math.max(0, Math.min(1, (kmh - 25) / 30)) : 0;
  return Math.min(1, Math.pow(v, 0.8) + boost);
}

export type RushEvent =
  | { type: 'tier'; tier: number; value: number }
  | { type: 'near'; combo: number; side: number }
  | { type: 'record'; kmh: number };

/** A vehicle close by: how far its side is (m), its speed against ours (km/h), which side it is on (-1 … 1). */
export interface NearCar { id: number; gap: number; rel: number; side: number }

export class SpeedRush {
  /** The step reached (0: none, 1: the first …). */
  tier = 0;
  combo = 0;
  private time = 0;
  private armed: number[] = TIERS_KMH.map(() => -1e9);
  private below: boolean[] = TIERS_KMH.map(() => true);
  private lastNear = -1e9;
  private cars = new Map<number, { min: number; rel: number; side: number; seen: number; done: boolean }>();
  /** The record as the ride began, the best of this ride, since when it no longer climbs. */
  private base = -1;
  private peak = 0;
  private peakAt = 0;
  private recordDone = false;

  /** One frame of riding. `record`: the best speed so far (km/h). */
  update(dt: number, kmh: number, cars: readonly NearCar[], imperial: boolean, record: number): RushEvent[] {
    this.time += dt;
    const out: RushEvent[] = [];
    const steps = imperial ? TIERS_MPH : TIERS_KMH, k = imperial ? KM_PER_MILE : 1;
    let tier = 0, best = -1;
    for (let i = 0; i < steps.length; i++) {
      const at = steps[i] * k;
      if (kmh < at - REARM) this.below[i] = true;
      if (kmh < at) continue;
      tier = i + 1;
      if (this.below[i] && this.time - this.armed[i] > REARM_TIME) best = i;
      this.below[i] = false;
    }
    this.tier = tier;
    // (only the highest one, if several are passed at once)
    if (best >= 0) {
      this.armed[best] = this.time;
      out.push({ type: 'tier', tier: best + 1, value: steps[best] });
    }

    // a record is told once a ride, when the speed stops climbing (not over a step's banner)
    if (this.base < 0) this.base = record;
    if (kmh > this.peak + 0.5) {
      this.peak = kmh;
      this.peakAt = this.time;
    }
    if (!this.recordDone && this.base >= RECORD_FROM && this.peak > this.base + 1 && this.time - this.peakAt > 1.6) {
      this.recordDone = true;
      out.push({ type: 'record', kmh: this.peak });
    }

    for (const c of cars) {
      let e = this.cars.get(c.id);
      if (!e) this.cars.set(c.id, (e = { min: Infinity, rel: 0, side: 0, seen: 0, done: false }));
      e.seen = this.time;
      if (c.gap < e.min) { e.min = c.gap; e.rel = c.rel; e.side = c.side; }
      // past it, without a touch
      if (!e.done && e.min < NEAR_GAP && e.min > 0.02 && e.rel >= NEAR_SPEED && c.gap > e.min + 1.2) {
        e.done = true;
        this.combo = this.time - this.lastNear < NEAR_WINDOW ? this.combo + 1 : 1;
        this.lastNear = this.time;
        out.push({ type: 'near', combo: this.combo, side: e.side });
      }
    }
    for (const [id, e] of this.cars) if (this.time - e.seen > 3) this.cars.delete(id);
    if (this.time - this.lastNear > NEAR_WINDOW) this.combo = 0;
    return out;
  }

  /** A crash, a fall, off the board: the row of cars brushed is lost. */
  reset() {
    this.tier = this.combo = 0;
    this.lastNear = -1e9;
    this.cars.clear();
    this.recordDone = false;
    this.base = -1;
    this.peak = 0;
  }
}

/** What the banner shows now (the engine sets it, components/hud/SpeedBanner reads it). */
export interface RushBanner { key: number; event: RushEvent }
let banner: RushBanner | null = null;
const listeners = new Set<() => void>();
export const speedBanner = {
  get: () => banner,
  show(event: RushEvent) {
    banner = { key: (banner?.key ?? 0) + 1, event };
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};
