// Static collision world: boxes (buildings, kiosks), circles (trees, poles)
// and thick segments (guard rails, barriers), stored in a uniform spatial hash
// so a query only visits nearby colliders.
// Heights are absolute (the world's y): `top` is where a collider ends (one
// passes over it from there up); `base`, when given, where it starts (the
// parapets of a bridge: whoever rides under the bridge passes below them).

/** Room a rider takes above the height they are at (m): a collider whose base is higher than that is passed under. */
const HEADROOM = 1.9;

export type ColliderTag = 'building' | 'tree' | 'pole' | 'rail' | 'barrier' | 'prop' | 'station' | 'water';

interface BoxCollider { kind: 0; minX: number; maxX: number; minZ: number; maxZ: number; top: number; base?: number; tag: ColliderTag; stamp: number }
/** A collider that can be switched afterwards (a door: top below the ground = open). */
export interface ColliderRef { top: number }
interface CircleCollider { kind: 1; x: number; z: number; r: number; top: number; base?: number; tag: ColliderTag; stamp: number }
interface SegmentCollider { kind: 2; x1: number; z1: number; x2: number; z2: number; r: number; top: number; base?: number; tag: ColliderTag; stamp: number }
/** A building of any shape: its walls one after the other (x, z, x, z …). */
interface PolyCollider { kind: 3; pts: Float64Array; minX: number; maxX: number; minZ: number; maxZ: number; top: number; base?: number; tag: ColliderTag; stamp: number }
type Collider = BoxCollider | CircleCollider | SegmentCollider | PolyCollider;
/** Colliders put in together, to be taken out together (the tiles of a town that comes and goes). */
export type ColliderGroup = { list: Collider[]; cells: number[] };

export interface Contact {
  nx: number;
  nz: number;
  depth: number;
  tag: ColliderTag;
}

const CELL = 16;

export class CollisionWorld {
  private cells = new Map<number, Collider[]>();
  private all: Collider[] = [];
  private stampCounter = 1;
  private group: ColliderGroup | null = null;

  get count() {
    return this.all.length;
  }

  // (cells of 16 m: ±65 km each way, the A1 Nord and its district included)
  private key(ix: number, iz: number) {
    return (ix + 4096) * 8192 + (iz + 4096);
  }

  private insert(c: Collider, minX: number, maxX: number, minZ: number, maxZ: number) {
    if (this.group) this.group.list.push(c);
    else this.all.push(c);
    const ix0 = Math.floor(minX / CELL), ix1 = Math.floor(maxX / CELL);
    const iz0 = Math.floor(minZ / CELL), iz1 = Math.floor(maxZ / CELL);
    for (let ix = ix0; ix <= ix1; ix++) {
      for (let iz = iz0; iz <= iz1; iz++) {
        const k = this.key(ix, iz);
        let list = this.cells.get(k);
        if (!list) {
          list = [];
          this.cells.set(k, list);
        }
        list.push(c);
        this.group?.cells.push(k);
      }
    }
  }

  /** Every collider added while `add` runs goes into a group (see `removeGroup`). */
  addGroup(add: () => void): ColliderGroup {
    const g: ColliderGroup = (this.group = { list: [], cells: [] });
    add();
    this.group = null;
    return g;
  }

  removeGroup(g: ColliderGroup) {
    const gone = new Set(g.list);
    for (const k of new Set(g.cells)) {
      const left = this.cells.get(k)?.filter((c) => !gone.has(c));
      if (left?.length) this.cells.set(k, left);
      else this.cells.delete(k);
    }
  }

  /** A closed shape (x, z, x, z …). */
  addPolygon(pts: Float64Array, top = 1000, tag: ColliderTag = 'building') {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < pts.length; i += 2) {
      minX = Math.min(minX, pts[i]);
      maxX = Math.max(maxX, pts[i]);
      minZ = Math.min(minZ, pts[i + 1]);
      maxZ = Math.max(maxZ, pts[i + 1]);
    }
    this.insert({ kind: 3, pts, minX, maxX, minZ, maxZ, top, tag, stamp: 0 }, minX, maxX, minZ, maxZ);
  }

  addBox(minX: number, maxX: number, minZ: number, maxZ: number, top = 1000, tag: ColliderTag = 'building', base?: number): ColliderRef {
    const c: BoxCollider = { kind: 0, minX, maxX, minZ, maxZ, top, base, tag, stamp: 0 };
    this.insert(c, minX, maxX, minZ, maxZ);
    return c;
  }

  addCircle(x: number, z: number, r: number, top = 1000, tag: ColliderTag = 'pole', base?: number) {
    this.insert({ kind: 1, x, z, r, top, base, tag, stamp: 0 }, x - r, x + r, z - r, z + r);
  }

  addSegment(x1: number, z1: number, x2: number, z2: number, r: number, top = 1.2, tag: ColliderTag = 'rail', base?: number) {
    this.insert(
      { kind: 2, x1, z1, x2, z2, r, top, base, tag, stamp: 0 },
      Math.min(x1, x2) - r, Math.max(x1, x2) + r, Math.min(z1, z2) - r, Math.max(z1, z2) + r,
    );
  }

  /** Adds a polyline of thick segments (curved rails). */
  addPolyline(points: { x: number; z: number }[], r: number, top = 1.2, tag: ColliderTag = 'rail', base?: number) {
    for (let i = 0; i < points.length - 1; i++) this.addSegment(points[i].x, points[i].z, points[i + 1].x, points[i + 1].z, r, top, tag, base);
  }

  private gather(minX: number, maxX: number, minZ: number, maxZ: number, out: Collider[]) {
    const stamp = ++this.stampCounter;
    out.length = 0;
    const ix0 = Math.floor(minX / CELL), ix1 = Math.floor(maxX / CELL);
    const iz0 = Math.floor(minZ / CELL), iz1 = Math.floor(maxZ / CELL);
    for (let ix = ix0; ix <= ix1; ix++) {
      for (let iz = iz0; iz <= iz1; iz++) {
        const list = this.cells.get(this.key(ix, iz));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const c = list[i];
          if (c.stamp === stamp) continue;
          c.stamp = stamp;
          out.push(c);
        }
      }
    }
  }

  private scratch: Collider[] = [];

  /**
   * Pushes a circle (x, z, radius) out of every overlapping collider whose top is
   * above `bottomY` (you can jump over low barriers) and whose base is not over
   * the rider's head. Mutates `pos`, fills `contacts`. `only`: the kinds of
   * colliders that count (all of them by default).
   */
  resolveCircle(pos: { x: number; z: number }, radius: number, bottomY: number, contacts: Contact[], only?: (tag: ColliderTag) => boolean): number {
    contacts.length = 0;
    const list = this.scratch;
    for (let pass = 0; pass < 3; pass++) {
      this.gather(pos.x - radius - 1, pos.x + radius + 1, pos.z - radius - 1, pos.z + radius + 1, list);
      let moved = false;
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        if (c.top <= bottomY || (c.base !== undefined && c.base > bottomY + HEADROOM) || (only && !only(c.tag))) continue;
        let nx = 0, nz = 0, depth = 0;
        if (c.kind === 0) {
          const cx = Math.max(c.minX, Math.min(pos.x, c.maxX));
          const cz = Math.max(c.minZ, Math.min(pos.z, c.maxZ));
          const dx = pos.x - cx, dz = pos.z - cz;
          const d2 = dx * dx + dz * dz;
          if (d2 > radius * radius) continue;
          if (d2 > 1e-8) {
            const d = Math.sqrt(d2);
            nx = dx / d; nz = dz / d; depth = radius - d;
          } else {
            // Centre inside the box: exit through the closest face.
            const l = pos.x - c.minX, r = c.maxX - pos.x, b = pos.z - c.minZ, t = c.maxZ - pos.z;
            const m = Math.min(l, r, b, t);
            if (m === l) { nx = -1; depth = l + radius; }
            else if (m === r) { nx = 1; depth = r + radius; }
            else if (m === b) { nz = -1; depth = b + radius; }
            else { nz = 1; depth = t + radius; }
          }
        } else if (c.kind === 1) {
          const dx = pos.x - c.x, dz = pos.z - c.z;
          const rr = c.r + radius;
          const d2 = dx * dx + dz * dz;
          if (d2 >= rr * rr) continue;
          const d = Math.sqrt(d2) || 1e-4;
          nx = dx / d; nz = dz / d; depth = rr - d;
        } else if (c.kind === 3) {
          if (pos.x < c.minX - radius || pos.x > c.maxX + radius || pos.z < c.minZ - radius || pos.z > c.maxZ + radius) continue;
          const q = polyNear(c.pts, pos.x, pos.z);
          if (!q.inside && q.d >= radius) continue;
          const d = q.d || 1e-4, k = q.inside ? -1 : 1;
          nx = (k * (pos.x - q.x)) / d; nz = (k * (pos.z - q.z)) / d; depth = q.inside ? d + radius : radius - d;
        } else {
          const sx = c.x2 - c.x1, sz = c.z2 - c.z1;
          const len2 = sx * sx + sz * sz || 1e-6;
          let t = ((pos.x - c.x1) * sx + (pos.z - c.z1) * sz) / len2;
          t = Math.max(0, Math.min(1, t));
          const px = c.x1 + sx * t, pz = c.z1 + sz * t;
          const dx = pos.x - px, dz = pos.z - pz;
          const rr = c.r + radius;
          const d2 = dx * dx + dz * dz;
          if (d2 >= rr * rr) continue;
          const d = Math.sqrt(d2) || 1e-4;
          nx = dx / d; nz = dz / d; depth = rr - d;
        }
        pos.x += nx * depth;
        pos.z += nz * depth;
        moved = true;
        if (contacts.length < 8) contacts.push({ nx, nz, depth, tag: c.tag });
      }
      if (!moved) break;
    }
    return contacts.length;
  }

  /** True if the point is inside a solid collider (used to validate spawns); `y`: the height of the ground there. */
  isBlocked(x: number, z: number, radius: number, y = 0): boolean {
    const p = { x, z };
    const tmp: Contact[] = [];
    this.resolveCircle(p, radius, y, tmp);
    return tmp.some((c) => c.tag === 'building' || c.tag === 'station' || c.tag === 'prop');
  }

  /**
   * 2D ray cast (for the ACC radar, autopilot sensors and camera). Returns the
   * distance to the first collider hit by a ray of the given thickness.
   */
  raycast(ox: number, oz: number, dx: number, dz: number, maxDist: number, thickness = 0.5, minTop = 0.8, step = 2): number {
    const steps = Math.ceil(maxDist / step);
    const p = { x: 0, z: 0 };
    const tmp: Contact[] = [];
    for (let i = 1; i <= steps; i++) {
      const d = (i / steps) * maxDist;
      p.x = ox + dx * d;
      p.z = oz + dz * d;
      this.resolveCircle(p, thickness, minTop, tmp);
      if (tmp.length > 0) return Math.max(0, d - thickness);
    }
    return Infinity;
  }

  private rayStamp: Collider[] = [];

  /**
   * Exact distance along a ray (dx, dz: unit vector) to the first collider a
   * circle of radius `thickness` would touch, Infinity beyond `maxDist`: thin
   * posts are never missed, unlike `raycast`, which samples the way. Only the
   * cells on the way are visited (the sensors of TENZA PILOT AI).
   */
  castRay(ox: number, oz: number, dx: number, dz: number, maxDist: number, thickness: number, bottomY: number): number {
    const list = this.rayStamp;
    let best = maxDist;
    // Cell by cell; a collider wider than its cell is in each it covers, `thickness` under half a cell: look one step around
    for (let d = 0; d < best + CELL; d += CELL) {
      const a = Math.min(d, best), b = Math.min(d + CELL, best);
      if (d > 0 && a >= best) break;
      const x0 = ox + dx * a, z0 = oz + dz * a, x1 = ox + dx * b, z1 = oz + dz * b;
      this.gather(Math.min(x0, x1) - thickness, Math.max(x0, x1) + thickness, Math.min(z0, z1) - thickness, Math.max(z0, z1) + thickness, list);
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        if (c.top <= bottomY || (c.base !== undefined && c.base > bottomY + HEADROOM)) continue;
        const t = hitTime(c, ox, oz, dx, dz, thickness);
        if (t < best) best = t;
      }
    }
    return best < maxDist ? best : Infinity;
  }

  /** Distance from a point to the nearest collider surface within `maxDist`. */
  nearestDistance(x: number, z: number, maxDist: number): number {
    const list = this.scratch;
    this.gather(x - maxDist, x + maxDist, z - maxDist, z + maxDist, list);
    let best = maxDist;
    for (const c of list) {
      let d: number;
      if (c.kind === 0) {
        const dx = Math.max(c.minX - x, 0, x - c.maxX);
        const dz = Math.max(c.minZ - z, 0, z - c.maxZ);
        d = Math.hypot(dx, dz);
      } else if (c.kind === 1) {
        d = Math.hypot(x - c.x, z - c.z) - c.r;
      } else if (c.kind === 3) {
        const q = polyNear(c.pts, x, z);
        d = q.inside ? 0 : q.d;
      } else {
        const sx = c.x2 - c.x1, sz = c.z2 - c.z1;
        const len2 = sx * sx + sz * sz || 1e-6;
        const t = Math.max(0, Math.min(1, ((x - c.x1) * sx + (z - c.z1) * sz) / len2));
        d = Math.hypot(x - (c.x1 + sx * t), z - (c.z1 + sz * t)) - c.r;
      }
      if (d < best) best = Math.max(0, d);
    }
    return best;
  }
}

const _near = { x: 0, z: 0, d: 0, inside: false };
/** The point of a closed shape's walls nearest to (x, z), and whether (x, z) is inside. */
function polyNear(p: Float64Array, x: number, z: number): typeof _near {
  let best = Infinity, inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const ax = p[j], az = p[j + 1], bx = p[i], bz = p[i + 1];
    if (az > z !== bz > z && x < ax + ((bx - ax) * (z - az)) / (bz - az)) inside = !inside;
    const sx = bx - ax, sz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * sx + (z - az) * sz) / (sx * sx + sz * sz || 1e-9)));
    const qx = ax + sx * t, qz = az + sz * t, d = (x - qx) * (x - qx) + (z - qz) * (z - qz);
    if (d < best) {
      best = d;
      _near.x = qx;
      _near.z = qz;
    }
  }
  _near.d = Math.sqrt(best);
  _near.inside = inside;
  return _near;
}

/** Distance along a ray to a circle (Infinity if missed; already touching: 0 towards it, Infinity away from it). */
function circleTime(ox: number, oz: number, dx: number, dz: number, cx: number, cz: number, r: number): number {
  const ex = cx - ox, ez = cz - oz;
  const c2 = ex * ex + ez * ez - r * r;
  const m = ex * dx + ez * dz;
  if (c2 <= 0) return m > 0 ? 0 : Infinity;
  if (m <= 0) return Infinity;
  const q = m * m - c2;
  return q < 0 ? Infinity : m - Math.sqrt(q);
}

/** Distance along a ray to a box (Infinity if missed, 0 from inside). */
function boxTime(ox: number, oz: number, dx: number, dz: number, x0: number, x1: number, z0: number, z1: number): number {
  let t0 = 0, t1 = Infinity;
  for (let k = 0; k < 2; k++) {
    const o = k ? oz : ox, d = k ? dz : dx, lo = k ? z0 : x0, hi = k ? z1 : x1;
    if (Math.abs(d) < 1e-9) {
      if (o < lo || o > hi) return Infinity;
      continue;
    }
    const u = (lo - o) / d, v = (hi - o) / d;
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
  }
  return t0 <= t1 ? t0 : Infinity;
}

/** Distance along a ray to a collider grown by `r`. */
function hitTime(c: Collider, ox: number, oz: number, dx: number, dz: number, r: number): number {
  if (c.kind === 1) return circleTime(ox, oz, dx, dz, c.x, c.z, c.r + r);
  if (c.kind === 0) {
    const { minX: x0, maxX: x1, minZ: z0, maxZ: z1 } = c;
    if (boxTime(ox, oz, dx, dz, x0 - r, x1 + r, z0 - r, z1 + r) === Infinity) return Infinity;
    // (already touching: only going towards it counts)
    const nx = Math.max(x0, Math.min(ox, x1)) - ox, nz = Math.max(z0, Math.min(oz, z1)) - oz;
    if (nx * nx + nz * nz < r * r) return (nx === 0 && nz === 0) || nx * dx + nz * dz > 0 ? 0 : Infinity;
    // its four sides, its rounded corners
    return Math.min(
      boxTime(ox, oz, dx, dz, x0 - r, x1 + r, z0, z1), boxTime(ox, oz, dx, dz, x0, x1, z0 - r, z1 + r),
      circleTime(ox, oz, dx, dz, x0, z0, r), circleTime(ox, oz, dx, dz, x0, z1, r), circleTime(ox, oz, dx, dz, x1, z0, r), circleTime(ox, oz, dx, dz, x1, z1, r),
    );
  }
  if (c.kind === 3) {
    const p = c.pts;
    if (boxTime(ox, oz, dx, dz, c.minX - r, c.maxX + r, c.minZ - r, c.maxZ + r) === Infinity) return Infinity;
    if (polyNear(p, ox, oz).inside) return 0;
    let t = Infinity;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) t = Math.min(t, wallTime(p[j], p[j + 1], p[i], p[i + 1], ox, oz, dx, dz, r));
    return t;
  }
  return wallTime(c.x1, c.z1, c.x2, c.z2, ox, oz, dx, dz, c.r + r);
}

/** Distance along a ray to a thick segment (half as thick as R): its two ends, and its two long sides. */
function wallTime(x1: number, z1: number, x2: number, z2: number, ox: number, oz: number, dx: number, dz: number, R: number): number {
  let best = Math.min(circleTime(ox, oz, dx, dz, x1, z1, R), circleTime(ox, oz, dx, dz, x2, z2, R));
  const sx = x2 - x1, sz = z2 - z1, len = Math.hypot(sx, sz);
  if (len < 1e-6) return best;
  const ux = sx / len, uz = sz / len;
  const px = ox - x1, pz = oz - z1;
  const side = -uz * px + ux * pz, along = ux * px + uz * pz;
  const vn = -uz * dx + ux * dz;
  if (Math.abs(side) < R && along > 0 && along < len) return side * vn < 0 ? 0 : Infinity;
  if (Math.abs(vn) > 1e-9) {
    const t = ((side > 0 ? R : -R) - side) / vn;
    const w = along + (ux * dx + uz * dz) * t;
    if (t >= 0 && w >= 0 && w <= len && t < best) best = t;
  }
  return best;
}
