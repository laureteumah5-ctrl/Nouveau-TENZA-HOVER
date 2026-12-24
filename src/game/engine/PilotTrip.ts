// TENZA PILOT's "Auto" mode: who drives. By the road (the AI on the highway, the
// usual autopilot everywhere else), or by the length of the trip: under 20 km
// the trained AI, from 20 km the usual autopilot. That length is the planned way's,
// measured once: when the autopilot sets off, or when the destination changes.
// Without a destination, the AI drives until 20 km have been ridden.
type P = { x: number; z: number };

export const SHORT_TRIP_M = 20_000;
export type TripKind = 'short' | 'long' | 'free' | 'freeLong';
export type RoadKind = 'highway' | 'town';
/** What "Auto" mode goes by. */
export type AutoBy = 'road' | 'trip';
/** On the other kind of road for this long (s) before the driver changes (riding along the border is no reason to). */
export const ROAD_HOLD = 1.5;

const lengthOf = (way: readonly P[]) => way.reduce((s, p, i) => (i ? s + Math.hypot(p.x - way[i - 1].x, p.z - way[i - 1].z) : 0), 0);

export class PilotTrip {
  /** Length of the way to the destination (m); null: none, or not planned yet. */
  length: number | null = null;
  private ridden = 0;
  private key: string | null = null;

  /** One frame of riding with the autopilot; `plan`: the way, on the frames when it was just planned. */
  update(dt: number, speed: number, dest: P | null, plan: readonly P[] | null) {
    const key = dest ? `${dest.x},${dest.z}` : '';
    if (key !== this.key) {
      this.reset();
      this.key = key;
    }
    this.ridden += Math.max(0, speed) * dt;
    // (planned again on the way, after a detour: still the same trip)
    if (dest && plan && this.length === null) this.length = lengthOf(plan);
  }

  /** null: not known yet. */
  get kind(): TripKind | null {
    if (this.key === null) return null;
    if (this.key === '') return this.ridden < SHORT_TRIP_M ? 'free' : 'freeLong';
    return this.length === null ? null : this.length < SHORT_TRIP_M ? 'short' : 'long';
  }

  /** The autopilot was switched off: the next time is another trip. */
  reset() {
    this.length = null;
    this.ridden = 0;
    this.key = null;
  }
}

/** The kind of road ridden: the highway (its ramps and rest areas too), or anywhere else. */
export class PilotRoad {
  kind: RoadKind | null = null;
  private other = 0;

  update(dt: number, highway: boolean) {
    const now = highway ? 'highway' : 'town';
    this.other = now === this.kind ? 0 : this.other + dt;
    if (this.kind !== null && (now === this.kind || this.other < ROAD_HOLD)) return;
    this.kind = now;
    this.other = 0;
  }

  reset() {
    this.kind = null;
    this.other = 0;
  }
}

/** Is it for the AI? */
export const forAi = (k: TripKind | RoadKind | null) => k === 'short' || k === 'free' || k === 'highway';
