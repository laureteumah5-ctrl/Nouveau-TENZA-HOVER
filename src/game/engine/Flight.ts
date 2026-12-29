// The trip from a world to the other, by plane: the player walks to it and
// gets in, it takes off, the camera draws back in three steps (as when one
// changes character in GTA), the map of the trip while the other world comes,
// three steps down to the other airport, the landing, and out by the doors of
// the terminal. Pure (tested by scripts/test-airports.ts): where the plane,
// the walker and the camera are at each moment; GameEngine draws it, the
// black bars, the map and the words are components/FlightOverlay.
import { AIRPORTS, type Airport, type XZ } from '../../data/airports';
import type { WorldId } from '../../data/worlds';

export type FlightPhase = 'board' | 'takeoff' | 'up1' | 'up2' | 'up3' | 'away' | 'down1' | 'down2' | 'down3' | 'land' | 'done';
/** Seconds of each; `away` lasts at least that, until the other world is there. */
export const FLIGHT_SECS: Record<Exclude<FlightPhase, 'done'>, number> = { board: 5.2, takeoff: 7, up1: 1.7, up2: 1.7, up3: 1.9, away: 3.6, down1: 1.7, down2: 1.7, down3: 1.7, land: 7 };
const ORDER = Object.keys(FLIGHT_SECS) as Exclude<FlightPhase, 'done'>[];
/** How high above the plane's shadow the camera is at each of the three steps (m). */
export const STEPS = [170, 480, 1250];
/** (the first instants: the key that called the plane does not skip it) */
const SKIP_FROM = 0.8;

export interface V3 { x: number; y: number; z: number }
export interface PlanePose extends V3 { heading: number; pitch: number; /** The stairs are there, the door open. */ stairs: boolean; gear: boolean; thrust: number }
export interface FlightView { pos: V3; look: V3; fov: number }

const ease = (t: number) => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };
const DOOR = { along: 10.4, side: 2.1, y: 2.55 }; // the front door, from the plane's middle (left side)

export class Flight {
  phase: FlightPhase = 'board';
  /** Into the phase (s); since the start (s). */
  t = 0;
  all = 0;
  readonly from: Airport;
  readonly to: Airport;
  constructor(from: WorldId, to: WorldId, /** Height of the ground there. */ private ground: (x: number, z: number) => number) {
    this.from = AIRPORTS[from];
    this.to = AIRPORTS[to];
  }
  /** The airport of the picture now. */
  get airport(): Airport {
    return ORDER.indexOf(this.phase as Exclude<FlightPhase, 'done'>) <= ORDER.indexOf('away') ? this.from : this.to;
  }
  /** `ready`: the other world is there. Returns the phase that begins now, if one does. */
  update(dt: number, ready: boolean): FlightPhase | null {
    if (this.phase === 'done') return null;
    this.t += dt;
    this.all += dt;
    if (this.t < FLIGHT_SECS[this.phase] || (this.phase === 'away' && !ready)) return null;
    this.phase = this.phase === 'land' ? 'done' : ORDER[ORDER.indexOf(this.phase) + 1];
    this.t = 0;
    return this.phase;
  }
  /** On to the map of the trip, or out of the plane at the end. */
  skip(): FlightPhase | null {
    if (this.all < SKIP_FROM || this.phase === 'away' || this.phase === 'done') return null;
    this.phase = ORDER.indexOf(this.phase) < ORDER.indexOf('away') ? 'away' : 'done';
    this.t = 0;
    return this.phase;
  }

  // --- The runway: s from its first end (m) ---
  private strip() {
    const { ax, az, bx, bz } = this.airport.runway, L = Math.hypot(bx - ax, bz - az);
    return { L, ux: (bx - ax) / L, uz: (bz - az) / L, heading: Math.atan2(bx - ax, bz - az), at: (s: number, off = 0): XZ => ({ x: ax + ((bx - ax) / L) * s - ((bz - az) / L) * off, z: az + ((bz - az) / L) * s + ((bx - ax) / L) * off }) };
  }
  /** How far down the runway, how high and how nose up it is. */
  private run(): { s: number; h: number; pitch: number } {
    const L = this.strip().L, T = FLIGHT_SECS;
    const after = this.phase === 'up1' ? this.t : this.phase === 'up2' ? T.up1 + this.t : this.phase === 'up3' ? T.up1 + T.up2 + this.t : 0;
    if (this.phase === 'takeoff' || this.phase.startsWith('up')) {
      // 25 m/s to 80 in 5 s, off the ground from then on
      const t = this.phase === 'takeoff' ? this.t : T.takeoff + after, a = 11, t1 = Math.min(5, t), s = L * 0.18 + 25 * t1 + (a * t1 * t1) / 2 + 80 * (t - t1), f = Math.max(0, t - 4.2);
      return { s, h: 3.2 * f * f * (f < 4 ? 1 : 0) + (f >= 4 ? 51.2 + 25.6 * (f - 4) : 0), pitch: 0.21 * ease(f / 1.1) };
    }
    // coming down: 3 s after the start of `land` the wheels touch
    const left = this.phase === 'land' ? 3 - this.t : this.phase === 'down3' ? 3 + T.down3 - this.t : this.phase === 'down2' ? 3 + T.down3 + T.down2 - this.t : 3 + T.down3 + T.down2 + T.down1 - this.t;
    const down = L * 0.2;
    if (left >= 0) return { s: down - 70 * left, h: 5.5 * left * (left < 1 ? left : 1) , pitch: 0.06 + 0.05 * ease(1.5 - left) };
    const r = Math.min(-left, 4), slow = 9;
    return { s: down + 70 * r - (slow * r * r) / 2, h: 0, pitch: 0.11 * (1 - ease(r / 1.2)) };
  }
  /** The plane now (null: none in the picture). */
  plane(): PlanePose | null {
    if (this.phase === 'away' || this.phase === 'done') return null;
    if (this.phase === 'board') {
      const { x, z, heading } = this.from.stand;
      return { x, y: this.ground(x, z), z, heading, pitch: 0, stairs: true, gear: true, thrust: 0.15 };
    }
    const R = this.strip(), r = this.run(), p = R.at(r.s), on = R.at(Math.max(0, Math.min(R.L, r.s)));
    return { x: p.x, y: this.ground(on.x, on.z) + r.h, z: p.z, heading: R.heading, pitch: r.pitch, stairs: false, gear: r.h < 45, thrust: this.phase === 'land' ? 0.4 : 1 };
  }
  /** The foot of the stairs, their top (world), and the way up them. */
  private stairs() {
    const { x, z, heading } = this.from.stand, s = Math.sin(heading), c = Math.cos(heading), y = this.ground(x, z);
    const p = (along: number, side: number) => ({ x: x + s * along + c * side, z: z + c * along - s * side });
    return { foot: { ...p(DOOR.along, DOOR.side + 5.2), y }, top: { ...p(DOOR.along, DOOR.side - 0.3), y: y + DOOR.y }, from: { ...p(DOOR.along + 5, DOOR.side + 9.5), y }, dir: { x: c, z: -s } };
  }
  /** The player on their way up into the plane (null: not in the picture). */
  walker(): (V3 & { heading: number; speed: number }) | null {
    if (this.phase !== 'board') return null;
    const S = this.stairs(), a = 2.6, b = 4.6, t = this.t;
    if (t >= b) return null;
    const [p, q, k] = t < a ? [S.from, S.foot, t / a] : [S.foot, S.top, (t - a) / (b - a)];
    return { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k, z: p.z + (q.z - p.z) * k, heading: Math.atan2(q.x - p.x, q.z - p.z), speed: 2.1 };
  }
  /** Where the camera is and looks. */
  view(): FlightView | null {
    const p = this.plane();
    if (!p) return null;
    if (this.phase === 'board') {
      const { heading } = this.from.stand, s = Math.sin(heading), c = Math.cos(heading), k = ease(this.t / FLIGHT_SECS.board);
      const at = (along: number, side: number, y: number): V3 => ({ x: p.x + s * along + c * side, y: p.y + y, z: p.z + c * along - s * side });
      return { pos: at(30 - 5 * k, 17 + 3 * k, 2.3 + 1.2 * k), look: at(7, 2, 3), fov: 42 };
    }
    const R = this.strip();
    if (this.phase === 'takeoff' || this.phase === 'land') {
      // from beside the runway, the plane goes by
      const land = this.phase === 'land', c = R.at(land ? R.L * 0.2 + 95 : R.L * 0.18 + 215, land ? 42 : 46), y = this.ground(c.x, c.z);
      return { pos: { x: c.x, y: y + 3.4, z: c.z }, look: { x: p.x, y: p.y + 3, z: p.z }, fov: 46 - 14 * ease(Math.hypot(p.x - c.x, p.z - c.z) / 420) };
    }
    // straight down, each step begun a little nearer and easing back (coming down: the other way)
    const up = this.phase.startsWith('up'), i = Number(this.phase.slice(-1)) - 1, h = STEPS[up ? i : 2 - i], k = 1 - (1 - Math.min(1, this.t / 1.1)) ** 3;
    const H = h * (up ? 0.84 + 0.16 * k : 1.16 - 0.16 * k), g = this.ground(R.at(R.L / 2).x, R.at(R.L / 2).z);
    return { pos: { x: p.x - R.ux * H * 0.02, y: Math.max(g, p.y) + H, z: p.z - R.uz * H * 0.02 }, look: { x: p.x, y: p.y, z: p.z }, fov: 50 };
  }
}
