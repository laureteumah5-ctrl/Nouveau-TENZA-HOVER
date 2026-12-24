// TENZA PILOT's "Auto" mode: who drives this trip, by its length. Under 20 km
// the trained AI, from 20 km the usual autopilot. The length is the planned way's,
// measured once: when the autopilot sets off, or when the destination changes.
// Without a destination, the AI drives until 20 km have been ridden.
type P = { x: number; z: number };

export const SHORT_TRIP_M = 20_000;
export type TripKind = 'short' | 'long' | 'free' | 'freeLong';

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

/** Is this trip for the AI? */
export const forAi = (k: TripKind | null) => k === 'short' || k === 'free';
