// The « Maison moderne » of the Quartier des Cèdres in triangles (no three.js):
// the parts of data/homePlan by layer, coloured from the model's materials,
// sorted by how they are drawn (walls and furniture, glass, outdoor lamps,
// what glows by itself). House frame, heights above the lot.
import type { HomeAccent } from '../../data/residentialLots';
import { HOME_PLAN, type Layer, type Mat, type Part } from '../../data/homePlan';

type RGB = [number, number, number];
type V3 = [number, number, number];
export interface Tris { pos: number[]; col: number[] }
/** The triangles of some layers: the frame in white (its colour: the home's accent, by instance). */
export interface HouseTris { body: Tris; frame: Tris; glass: Tris; lamp: Tris; glow: Tris }

/** A colour of the model (sRGB) as three.js reads vertex colours (linear): as in the renders. */
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const rgb = (hex: number): RGB => [lin(((hex >> 16) & 255) / 255), lin(((hex >> 8) & 255) / 255), lin((hex & 255) / 255)];

/** The model's colours (the frame: the home's accent). */
const PALETTE: Record<Mat, number> = {
  render: 0xe3daca, paint: 0xece6da, ceiling: 0xf1efea, frame: 0xb3242b, black: 0x1b1c1e, matte: 0x141415,
  woodA: 0x9c5c2c, woodB: 0x844c24, woodC: 0xa8622f, doorWood: 0x3d2716, oak: 0xc49a6a, walnut: 0x5a3a22, panel: 0x6a4428, furn: 0x74492e,
  parquet: 0xc39a69, tiles: 0xb0ada6, deck: 0x8c6a4a, concrete: 0xc6c3bc, garageFloor: 0x8e8d89, membrane: 0x7e7d79,
  white: 0xedebe6, lacquer: 0xf3f1ed, darkGrey: 0x3a3c3f, grey: 0x8c8e91, steel: 0xb8babd, brass: 0xb08d57,
  glass: 0x9fb7c4, blueGlass: 0x3a6cd2, mezzGlass: 0xcfe0e6, sheer: 0xf4f1ea, led: 0xfff3d6, bulb: 0xffe2a8, lamp: 0xfff0cf,
  fabric: 0xe4ddd0, cushionR: 0xb13a28, cushionB: 0x8c4a27, cushionC: 0xf0e9db, throw: 0x244581, velvet: 0x2c4c8e, rug: 0xe7dfcf, rugRed: 0xa3332b,
  leaf: 0x3f6a28, olive: 0x60783f, tropical: 0x2a5a24, grass: 0xa39f68, pampas: 0xdccba9, bark: 0x5a4f46,
  terracotta: 0xae603c, potGrey: 0x7b7b77, potBlack: 0x2a2a2b, tyre: 0x121212, bikeRed: 0xa3232a, bikeGrey: 0x8d949b, yellow: 0xe0ae1a,
  bottle: 0x2c62b5, toolRed: 0xc02a23, canvas: 0xebe2cf, artBlue: 0x25457f, screen: 0x050506, mulch: 0x3a2a1f,
  book0: 0x8e2b25, book1: 0x2d4a78, book2: 0xd8cfbd, book3: 0x3f5d3a, book4: 0xc28a3a, book5: 0x2b2b2d,
  mirror: 0xc4d0d6, inox: 0xa7abaf, ceramic: 0x0b0b0d, burner: 0x4a2a26, cardboard: 0xb48a5a, towel: 0xe6dfd2, rugBlue: 0x3a5478, rugGrey: 0x9a948b, monitor: 0x2a4f80,
};
/** The frame's colour by accent. */
export const ACCENTS: Record<HomeAccent, number> = { rouge: 0xc62f38, ardoise: 0x3a3d42, bleu: 0x24406e, sauge: 0x6d8466 };

const GLASS = new Set<Mat>(['glass', 'mezzGlass', 'sheer']), GLOW = new Set<Mat>(['led', 'bulb']);
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** A triangle facing away from `c` (the shapes are all convex). */
function tri(t: Tris, a: V3, b: V3, d: V3, col: RGB, c: V3) {
  const n = cross(sub(b, a), sub(d, a));
  const m: V3 = [(a[0] + b[0] + d[0]) / 3 - c[0], (a[1] + b[1] + d[1]) / 3 - c[1], (a[2] + b[2] + d[2]) / 3 - c[2]];
  const [p, q, r] = dot(n, m) >= 0 ? [a, b, d] : [a, d, b];
  t.pos.push(...p, ...q, ...r);
  t.col.push(...col, ...col, ...col);
}
const quad = (t: Tris, a: V3, b: V3, d: V3, e: V3, col: RGB, c: V3) => {
  tri(t, a, b, d, col, c);
  tri(t, a, d, e, col, c);
};
/** Eight corners (bit 0: +u, bit 1: +v, bit 2: +w): six faces; `top` / `bottom` the +v / -v faces (in `caps` if given). */
function hexa(t: Tris, k: V3[], col: RGB, top = col, bottom = col, capTop = t, capBottom = t) {
  const c: V3 = [0, 0, 0];
  for (const p of k) for (let i = 0; i < 3; i++) c[i] += p[i] / 8;
  quad(capBottom, k[0], k[1], k[5], k[4], bottom, c);
  quad(capTop, k[2], k[3], k[7], k[6], top, c);
  quad(t, k[0], k[2], k[6], k[4], col, c);
  quad(t, k[1], k[3], k[7], k[5], col, c);
  quad(t, k[0], k[1], k[3], k[2], col, c);
  quad(t, k[4], k[5], k[7], k[6], col, c);
}
/** Corners from a centre and three half-axes. */
const corners = (o: V3, u: V3, v: V3, w: V3): V3[] => {
  const out: V3[] = [];
  for (let i = 0; i < 8; i++) {
    const su = i & 1 ? 1 : -1, sv = i & 2 ? 1 : -1, sw = i & 4 ? 1 : -1;
    out.push([o[0] + su * u[0] + sv * v[0] + sw * w[0], o[1] + su * u[1] + sv * v[1] + sw * w[1], o[2] + su * u[2] + sv * v[2] + sw * w[2]]);
  }
  return out;
};

function shapeTris(t: Tris, p: Part, col: RGB, pal: (m: Mat) => RGB, caps = t) {
  const s = p.shape;
  if (s.s === 'box') {
    const b = s.b;
    const k = corners([(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2], [(b.x1 - b.x0) / 2, 0, 0], [0, (b.y1 - b.y0) / 2, 0], [0, 0, (b.z1 - b.z0) / 2]);
    hexa(t, k, col, s.top ? pal(s.top) : col, s.bottom ? pal(s.bottom) : col, s.top ? caps : t, s.bottom ? caps : t);
  } else if (s.s === 'rbox') {
    const ca = Math.cos(s.a), sa = Math.sin(s.a);
    // (as three.js's rotation.y: its own x towards (cos a, -sin a), its own z towards (sin a, cos a))
    hexa(t, corners([s.x, (s.y0 + s.y1) / 2, s.z], [(ca * s.w) / 2, 0, (-sa * s.w) / 2], [0, (s.y1 - s.y0) / 2, 0], [(sa * s.d) / 2, 0, (ca * s.d) / 2]), col);
  } else if (s.s === 'seg') {
    const d = sub(s.b, s.a), dir = norm(d);
    let across = cross(dir, [0, 1, 0]);
    if (Math.hypot(...across) < 1e-3) across = [1, 0, 0];
    across = norm(across);
    const up = norm(cross(across, dir));
    const o: V3 = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2, (s.a[2] + s.b[2]) / 2];
    hexa(t, corners(o, [d[0] / 2, d[1] / 2, d[2] / 2], [(up[0] * s.h) / 2, (up[1] * s.h) / 2, (up[2] * s.h) / 2], [(across[0] * s.w) / 2, (across[1] * s.w) / 2, (across[2] * s.w) / 2]), col);
  } else if (s.s === 'cyl') {
    const d = norm(sub(s.b, s.a));
    let e1 = cross(d, [0, 1, 0]);
    if (Math.hypot(...e1) < 1e-3) e1 = [1, 0, 0];
    e1 = norm(e1);
    const e2 = cross(d, e1);
    const c: V3 = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2, (s.a[2] + s.b[2]) / 2];
    const ring = (o: V3, r: number) =>
      Array.from({ length: s.n }, (_, i): V3 => {
        const a = (i / s.n) * Math.PI * 2, x = Math.cos(a) * r, y = Math.sin(a) * r;
        return [o[0] + e1[0] * x + e2[0] * y, o[1] + e1[1] * x + e2[1] * y, o[2] + e1[2] * x + e2[2] * y];
      });
    const A = ring(s.a, s.r0), Br = ring(s.b, s.r1);
    for (let i = 0; i < s.n; i++) {
      const j = (i + 1) % s.n;
      if (s.r0 > 1e-4 || s.r1 > 1e-4) quad(t, A[i], A[j], Br[j], Br[i], col, c);
      if (s.r0 > 1e-4) tri(t, s.a, A[i], A[j], col, c);
      if (s.r1 > 1e-4) tri(t, s.b, Br[i], Br[j], col, c);
    }
  } else {
    // a low sphere, squashed
    const c: V3 = [s.x, s.y, s.z], N = 7, M = 5;
    const P = (i: number, j: number): V3 => {
      const th = (i / N) * Math.PI * 2, ph = (j / M) * Math.PI - Math.PI / 2;
      return [s.x + Math.cos(ph) * Math.cos(th) * s.rx, s.y + Math.sin(ph) * s.ry, s.z + Math.cos(ph) * Math.sin(th) * s.rz];
    };
    for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) {
      const a = P(i, j), b = P(i + 1, j), d = P(i + 1, j + 1), e = P(i, j + 1);
      if (j > 0) tri(t, a, b, d, col, c);
      if (j < M - 1) tri(t, a, d, e, col, c);
    }
  }
}

const cache = new Map<string, HouseTris>();
/** The triangles of the plan's parts in these layers (kept: the same for every home). */
export function houseTris(layers: Layer[]): HouseTris {
  const key = layers.join(',');
  const hit = cache.get(key);
  if (hit) return hit;
  const pal = (m: Mat): RGB => (m === 'frame' ? [1, 1, 1] : rgb(PALETTE[m]));
  const T = (): Tris => ({ pos: [], col: [] });
  const out: HouseTris = { body: T(), frame: T(), glass: T(), lamp: T(), glow: T() };
  for (const p of HOME_PLAN.parts) {
    if (!layers.includes(p.layer)) continue;
    const dst = GLASS.has(p.m) ? out.glass : GLOW.has(p.m) ? out.glow : p.m === 'lamp' ? out.lamp : p.m === 'frame' ? out.frame : out.body;
    // (a frame's top / bottom of another material: with the body)
    shapeTris(dst, p, pal(p.m), pal, out.body);
  }
  cache.set(key, out);
  return out;
}
