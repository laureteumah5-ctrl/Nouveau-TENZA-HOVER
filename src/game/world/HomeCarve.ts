// Cuts boxes out of a mesh of triangles (no three.js): what lies inside them
// goes, what crosses their faces is split on them. Used to open the houses of
// the Quartier des Cèdres (their doors' openings, the volume of their rooms).
import type { Box3 } from '../../data/homePlan';

type V = [number, number, number];
const EPS = 1e-5;

/** Splits a convex polygon by the plane coord[axis] = v: the part with coord ≥ v (`hi`) and the other (`lo`). */
function split(poly: V[], axis: 0 | 1 | 2, v: number): { lo: V[]; hi: V[] } {
  const lo: V[] = [], hi: V[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const da = a[axis] - v, db = b[axis] - v;
    if (da >= -EPS) hi.push(a);
    if (da <= EPS) lo.push(a);
    if ((da > EPS && db < -EPS) || (da < -EPS && db > EPS)) {
      const t = da / (da - db);
      const p: V = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
      hi.push(p);
      lo.push(p);
    }
  }
  return { lo, hi };
}

const area2 = (p: V[]) => {
  let x = 0, y = 0, z = 0;
  for (let i = 1; i + 1 < p.length; i++) {
    const u = [p[i][0] - p[0][0], p[i][1] - p[0][1], p[i][2] - p[0][2]], w = [p[i + 1][0] - p[0][0], p[i + 1][1] - p[0][1], p[i + 1][2] - p[0][2]];
    x += u[1] * w[2] - u[2] * w[1];
    y += u[2] * w[0] - u[0] * w[2];
    z += u[0] * w[1] - u[1] * w[0];
  }
  return Math.hypot(x, y, z);
};

/** The parts of a polygon outside a box. */
function outside(poly: V[], b: Box3): V[][] {
  const out: V[][] = [];
  let inside = poly;
  const planes: [0 | 1 | 2, number, boolean][] = [[0, b.x0, true], [0, b.x1, false], [1, b.y0, true], [1, b.y1, false], [2, b.z0, true], [2, b.z1, false]];
  for (const [axis, v, low] of planes) {
    const s = split(inside, axis, v);
    // (`low`: the box is above v, what is below is out)
    const o = low ? s.lo : s.hi, i = low ? s.hi : s.lo;
    if (o.length >= 3 && area2(o) > 1e-8) out.push(o);
    inside = i;
    if (inside.length < 3 || area2(inside) <= 1e-8) return out;
  }
  return out;
}

/**
 * The triangles of `pos` (9 numbers each) with the boxes cut out; `emit` gets
 * each triangle kept (or piece of one), with the index of the one it comes from.
 */
export function carveTris(pos: ArrayLike<number>, boxes: Box3[], emit: (src: number, a: V, b: V, c: V) => void) {
  const n = Math.floor(pos.length / 9);
  for (let t = 0; t < n; t++) {
    const tri: V[] = [0, 1, 2].map((k) => [pos[t * 9 + k * 3], pos[t * 9 + k * 3 + 1], pos[t * 9 + k * 3 + 2]] as V);
    let polys: V[][] = [tri];
    for (const b of boxes) {
      const next: V[][] = [];
      for (const p of polys) {
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (const v of p) {
          x0 = Math.min(x0, v[0]); x1 = Math.max(x1, v[0]);
          y0 = Math.min(y0, v[1]); y1 = Math.max(y1, v[1]);
          z0 = Math.min(z0, v[2]); z1 = Math.max(z1, v[2]);
        }
        // (not touching the box: kept whole)
        if (x1 <= b.x0 + EPS || x0 >= b.x1 - EPS || y1 <= b.y0 + EPS || y0 >= b.y1 - EPS || z1 <= b.z0 + EPS || z0 >= b.z1 - EPS) next.push(p);
        else for (const o of outside(p, b)) next.push(o);
      }
      polys = next;
      if (!polys.length) break;
    }
    for (const p of polys) for (let i = 1; i + 1 < p.length; i++) emit(t, p[0], p[i], p[i + 1]);
  }
}
