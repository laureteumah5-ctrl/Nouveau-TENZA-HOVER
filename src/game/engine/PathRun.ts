// Following a polyline at a speed (traffic and NPC riders on the ramps).
export interface PathPoint {
  x: number;
  z: number;
}

export interface PathRun {
  pts: PathPoint[];
  /** Segment (from pts[i] to pts[i + 1]) and metres into it. */
  i: number;
  u: number;
}

const segLen = (r: PathRun, i: number) => Math.hypot(r.pts[i + 1].x - r.pts[i].x, r.pts[i + 1].z - r.pts[i].z);

export function startRun(pts: PathPoint[]): PathRun {
  return { pts, i: 0, u: 0 };
}

/** Moves `d` metres on; true once at the end. */
export function advanceRun(r: PathRun, d: number): boolean {
  let left = d;
  while (r.i < r.pts.length - 1) {
    const L = segLen(r, r.i);
    if (r.u + left < L) {
      r.u += left;
      return false;
    }
    left -= L - r.u;
    r.i++;
    r.u = 0;
  }
  r.i = r.pts.length - 1;
  r.u = 0;
  return true;
}

/** Where it is, and the heading (towards the next point). */
export function runPose(r: PathRun): { x: number; z: number; heading: number } {
  const n = r.pts.length;
  if (r.i >= n - 1) {
    const a = r.pts[Math.max(0, n - 2)], b = r.pts[n - 1];
    return { x: b.x, z: b.z, heading: Math.atan2(b.x - a.x, b.z - a.z) };
  }
  const a = r.pts[r.i], b = r.pts[r.i + 1];
  const L = Math.max(1e-6, segLen(r, r.i));
  const t = r.u / L;
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, heading: Math.atan2(b.x - a.x, b.z - a.z) };
}

/** Metres from where it is to point `index` (0 once past it). */
export function runDistTo(r: PathRun, index: number): number {
  if (index <= r.i) return 0;
  let d = segLen(r, r.i) - r.u;
  for (let i = r.i + 1; i < Math.min(index, r.pts.length - 1); i++) d += segLen(r, i);
  return d;
}

/** Metres left to the end. */
export function runLeft(r: PathRun): number {
  return runDistTo(r, r.pts.length - 1);
}
