// The line a pilot follows (TENZA PILOT AI): a route from the GPS, or a circuit
// of the training lab, cut in even steps, with the speed each place allows.
import { cornerSpeed, type LanePath, type P, type SegKind } from '../game/engine/RoutePlanner';

/** Spacing of the points (m). */
const STEP = 1;

export interface TrackPoint { x: number; z: number; /** direction of travel */ hx: number; hz: number }
/** Where a rider is along a track: distance done, metres to the right of the line (negative: left). */
export interface TrackPos { s: number; lat: number }

export class Track {
  readonly n: number;
  readonly length: number;
  private px: Float32Array;
  private pz: Float32Array;
  private curv: Float32Array;
  private kinds: SegKind[];
  /** Posted limit (m/s) at each point. */
  readonly limit: Float32Array;

  /**
   * `halfWidth`: free width on each side of the line (m); `limitAt`: posted speed (m/s).
   */
  constructor(pts: P[], readonly halfWidth: number, limitAt: number | ((x: number, z: number) => number), kindOf: SegKind[] | null = null) {
    const xs: number[] = [], zs: number[] = [], ks: SegKind[] = [];
    let left = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      if (d < 1e-6) continue;
      let t = left;
      for (; t < d; t += STEP) {
        xs.push(a.x + ((b.x - a.x) * t) / d);
        zs.push(a.z + ((b.z - a.z) * t) / d);
        ks.push(kindOf ? kindOf[i] : 'lane');
      }
      left = t - d;
    }
    const e = pts[pts.length - 1];
    // (a point already there would leave the end of the road without a direction)
    if (xs.length > 1 && Math.hypot(xs[xs.length - 1] - e.x, zs[zs.length - 1] - e.z) < 0.05) {
      xs.pop();
      zs.pop();
      ks.pop();
    }
    xs.push(e.x);
    zs.push(e.z);
    ks.push(ks[ks.length - 1] ?? 'lane');
    this.n = xs.length;
    this.px = Float32Array.from(xs);
    this.pz = Float32Array.from(zs);
    this.kinds = ks;
    this.length = (this.n - 1) * STEP;
    this.limit = new Float32Array(this.n);
    this.curv = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) {
      this.limit[i] = typeof limitAt === 'number' ? limitAt : limitAt(xs[i], zs[i]);
      // (bend over 3 m on each side, signed: + to the right)
      const a = Math.max(0, i - 3), b = Math.min(this.n - 1, i + 3);
      const m = Math.max(a + 1, Math.min(b - 1, i));
      const ux = xs[m] - xs[a], uz = zs[m] - zs[a], vx = xs[b] - xs[m], vz = zs[b] - zs[m];
      const lu = Math.hypot(ux, uz), lv = Math.hypot(vx, vz);
      if (lu < 0.1 || lv < 0.1) continue;
      const turn = Math.atan2(uz * vx - ux * vz, ux * vx + uz * vz); // + to the left (heading grows)
      this.curv[i] = -turn / ((lu + lv) / 2);
    }
  }

  static fromRoute(path: LanePath, halfWidth: number, limitAt: number | ((x: number, z: number) => number)): Track {
    return new Track(path.pts, halfWidth, limitAt, path.kind);
  }

  at(s: number): TrackPoint {
    const f = Math.max(0, Math.min(this.n - 1.001, s / STEP));
    const i = Math.floor(f), t = f - i;
    const dx = this.px[i + 1] - this.px[i], dz = this.pz[i + 1] - this.pz[i];
    const l = Math.hypot(dx, dz) || 1;
    // (straight on past the end)
    const over = s > this.length ? s - this.length : 0;
    return { x: this.px[i] + dx * t + (dx / l) * over, z: this.pz[i] + dz * t + (dz / l) * over, hx: dx / l, hz: dz / l };
  }

  kindAt(s: number): SegKind {
    return this.kinds[Math.max(0, Math.min(this.n - 1, Math.round(s / STEP)))];
  }

  curvature(s: number): number {
    return this.curv[Math.max(0, Math.min(this.n - 1, Math.round(s / STEP)))];
  }

  /** Posted limit (m/s) at `s`. */
  limitAt(s: number): number {
    return this.limit[Math.max(0, Math.min(this.n - 1, Math.round(s / STEP)))];
  }

  /** Speed (m/s) allowed at `s`: the posted limit, and what the board can turn. */
  speedAt(s: number, steerRate: number): number {
    const i = Math.max(0, Math.min(this.n - 1, Math.round(s / STEP)));
    return Math.min(this.limit[i], cornerSpeed(Math.abs(this.curv[i]), steerRate, this.kinds[i]));
  }

  /** Place along the track of (x, z), looked for around `near` (m), so a track may cross itself. */
  project(x: number, z: number, near: number, back = 8, ahead = 25): TrackPos {
    const i0 = Math.max(0, Math.floor((near - back) / STEP)), i1 = Math.min(this.n - 2, Math.ceil((near + ahead) / STEP));
    let best = Infinity, s = near, lat = 0;
    for (let i = i0; i <= i1; i++) {
      const ax = this.px[i], az = this.pz[i];
      const dx = this.px[i + 1] - ax, dz = this.pz[i + 1] - az;
      const l2 = dx * dx + dz * dz;
      if (l2 < 1e-9) continue;
      let t = ((x - ax) * dx + (z - az) * dz) / l2;
      const past = i === this.n - 2 && t > 1; // (past the end: the lateral offset only)
      if (!past) t = Math.max(0, Math.min(1, t));
      const ex = x - (ax + dx * t), ez = z - (az + dz * t);
      const d = ex * ex + ez * ez;
      if (d < best) {
        best = d;
        s = (i + Math.min(1, t)) * STEP;
        const l = Math.sqrt(l2);
        const side = (-dz * ex + dx * ez) / l; // right of (hx, hz) is (-hz, hx)
        lat = side;
      }
    }
    // (off the end of a segment the side distance is short: keep the real one)
    const d = Math.sqrt(best);
    return { s, lat: Math.abs(lat) < d - 1e-3 ? Math.sign(lat || 1) * d : lat };
  }
}
