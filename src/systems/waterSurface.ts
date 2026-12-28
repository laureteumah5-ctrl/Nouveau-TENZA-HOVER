// The water of a pond, a pool or a fountain: a grid of heights moved by the wave
// equation. Things push on it (a board, legs, drops, the rain), the waves travel,
// bounce back a little and die on the shore; what floats is lifted by them.
// Adapted from the `Surface` of wobble-fx/realistic-water (MIT, © 2026 dxu,
// docs/licences/wobble-fx.txt): same nine-point stencil, pushes, impacts, wakes.

const STEP = 1 / 60;
const fade = (t: number) => {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
};
const bound = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

export interface WaterShape {
  /** Half sizes of the grid (m, along x and z). */
  hx: number;
  hz: number;
  /** Distance to the shore (m) at a point of the water's own frame: positive inside. */
  shore: (x: number, z: number) => number;
  /** Depth (m) in the middle: the waves go faster where it is deep. */
  depth: number;
}

interface Impact { x: number; z: number; p: number; age: number; period: number; back: boolean }

export class WaterSurface {
  readonly nx: number;
  readonly nz: number;
  readonly spacing: number;
  private now: Float32Array;
  private last: Float32Array;
  readonly foam: Float32Array;
  /** What each cell keeps of its movement (0: land). */
  readonly retention: Float32Array;
  private readonly k: number;
  private impacts: Impact[] = [];
  private left = 0;

  /** `cells`: along the longer side; the drawn surface rises at most by `limit` (m) and falls at most by `hollow`. */
  constructor(readonly shape: WaterShape, cells: number, readonly limit = 0.2, readonly hollow = limit) {
    const long = Math.max(shape.hx, shape.hz) * 2;
    this.spacing = long / (cells - 1);
    this.nx = Math.max(8, Math.round((shape.hx * 2) / this.spacing) + 1);
    this.nz = Math.max(8, Math.round((shape.hz * 2) / this.spacing) + 1);
    const n = this.nx * this.nz;
    this.now = new Float32Array(n);
    this.last = new Float32Array(n);
    this.foam = new Float32Array(n);
    this.retention = new Float32Array(n);
    // Shallow water: c = √(g·d), held to what the grid can carry
    const speed = Math.min(Math.sqrt(9.8 * shape.depth), (0.6 * this.spacing) / STEP);
    this.k = ((speed * STEP) / this.spacing) ** 2;
    const soft = Math.max(this.spacing * 2.5, Math.min(1.2, shape.hx * 0.12));
    for (let j = 1; j < this.nz - 1; j++) {
      for (let i = 1; i < this.nx - 1; i++) {
        const d = shape.shore(this.xOf(i), this.zOf(j));
        this.retention[j * this.nx + i] = d <= 0 ? 0 : 0.9945 * (0.86 + 0.14 * fade(d / soft));
      }
    }
  }

  xOf(i: number) { return (i - (this.nx - 1) / 2) * this.spacing; }
  zOf(j: number) { return (j - (this.nz - 1) / 2) * this.spacing; }
  inside(x: number, z: number) { return this.shape.shore(x, z) > 0; }

  /** A short push on the water, over a radius `r` (m); a negative speed (m/s) digs a hollow. `air`: the foam it leaves. */
  push(x: number, z: number, r: number, speed: number, air = 0) {
    const cx = x / this.spacing + (this.nx - 1) / 2, cz = z / this.spacing + (this.nz - 1) / 2;
    const w = Math.max(1.75, r / this.spacing);
    const x0 = Math.max(1, Math.ceil(cx - w)), x1 = Math.min(this.nx - 2, Math.floor(cx + w));
    const z0 = Math.max(1, Math.ceil(cz - w)), z1 = Math.min(this.nz - 2, Math.floor(cz + w));
    for (let j = z0; j <= z1; j++) {
      for (let i = x0; i <= x1; i++) {
        const u = 1 - ((i - cx) ** 2 + (j - cz) ** 2) / (w * w), q = j * this.nx + i;
        if (u <= 0 || this.retention[q] === 0) continue;
        this.last[q] -= u * u * STEP * speed;
        if (air > 0) this.foam[q] = Math.min(1, this.foam[q] + u * air);
      }
    }
  }

  /** Something falls in: a hollow, a crown thrown outwards, then the water closing back. */
  impact(x: number, z: number, power: number, radius = 0.3) {
    const p = bound(power, 0.1, 2.5);
    if (this.impacts.length > 12) this.impacts.shift();
    this.impacts.push({ x, z, p, age: 0, period: 0.24 * Math.sqrt(p) + radius * 0.4, back: false });
    this.push(x, z, radius, -1.6 * p, 0.5 * Math.min(1, p));
    const n = 14;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      this.push(x + Math.cos(a) * radius * 0.9, z + Math.sin(a) * radius * 0.9, radius * 0.45, 0.6 * p, 0.12);
    }
  }

  /** A body going through: pressure on its leading half, a hollow behind it (the wake). */
  moveBody(x: number, z: number, r: number, vx: number, vz: number, weight = 0) {
    const v = Math.hypot(vx, vz), heading = Math.atan2(vz, vx);
    if (weight > 0) this.push(x, z, r, -weight);
    if (v < 0.05) return;
    const w = Math.min(v, 6);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2, c = Math.cos(a);
      this.push(x + r * Math.cos(heading + a), z + r * Math.sin(heading + a), r * 0.55, 0.018 * w * c, 0.0045 * Math.max(0, w - 1.2) * Math.abs(c));
    }
  }

  private advance() {
    const { now, last, retention, nx, nz, k } = this;
    for (let j = 1; j < nz - 1; j++) {
      const row = j * nx;
      for (let i = row + 1; i < row + nx - 1; i++) {
        const keep = retention[i];
        if (keep === 0) continue;
        const h = now[i];
        const sides = now[i - 1] + now[i + 1] + now[i - nx] + now[i + nx];
        const corners = now[i - nx - 1] + now[i - nx + 1] + now[i + nx - 1] + now[i + nx + 1];
        last[i] = h * 0.9996 + keep * (h - last[i] + (k * (4 * sides + corners - 20 * h)) / 6);
      }
    }
    this.now = last;
    this.last = now;
  }

  /** Moves the water by `dt` (fixed steps; `each` gets how long before now each one is, s); true when it moved. */
  step(dt: number, each?: (ago: number) => void): boolean {
    this.left = Math.min(this.left + dt, STEP * 6);
    let moved = false;
    while (this.left >= STEP) {
      this.left -= STEP;
      each?.(this.left);
      this.advance();
      const f = this.foam;
      for (let i = 0; i < f.length; i++) f[i] *= 0.966;
      for (const a of this.impacts) {
        a.age += STEP;
        if (!a.back && a.age > a.period * 0.5) {
          a.back = true;
          this.push(a.x, a.z, 0.2 + 0.1 * a.p, 1.7 * a.p, 0.2);
        }
      }
      this.impacts = this.impacts.filter((a) => a.age < a.period);
      moved = true;
    }
    return moved;
  }

  /** Drawn height of a cell: the crests softened, the hollows never under what is painted below. */
  heightOf(i: number): number {
    const h = this.now[i];
    return h / (1 + Math.abs(h) / (h < 0 ? this.hollow : this.limit));
  }

  /** The same with hollows as deep as the crests are high: what the light sees of them. */
  reliefOf(i: number): number {
    const h = this.now[i];
    return h / (1 + Math.abs(h) / this.limit);
  }

  /** Height of the water (m, from its rest) at a point; 0 on land. */
  sample(x: number, z: number): number {
    const fx = x / this.spacing + (this.nx - 1) / 2, fz = z / this.spacing + (this.nz - 1) / 2;
    const i = Math.floor(fx), j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= this.nx - 1 || j >= this.nz - 1) return 0;
    const a = fx - i, b = fz - j, q = j * this.nx + i;
    return (this.heightOf(q) * (1 - a) + this.heightOf(q + 1) * a) * (1 - b) + (this.heightOf(q + this.nx) * (1 - a) + this.heightOf(q + this.nx + 1) * a) * b;
  }

  /** How much the water moves now (mean square: the waves dying, tests). */
  energy(): number {
    let e = 0;
    for (let i = 0; i < this.now.length; i++) e += this.now[i] ** 2 + (this.now[i] - this.last[i]) ** 2;
    return e / this.now.length;
  }
}
