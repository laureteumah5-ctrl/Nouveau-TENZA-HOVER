// The little trade of Yaoundé's streets: a table under a parasol, fruit and
// vegetables in heaps, the painted kiosk of the corner, the fish and the meat
// on their grill. Where they stand is worked out from the streets (the same
// for everyone); whoever keeps one is a passer-by who stays (PedestrianSystem).
import * as THREE from 'three';
import { YAOUNDE } from '../../data/yaounde';
import { Y_NET, type OpenCity } from '../../data/openCity';
import { AIRPORTS, type XZ } from '../../data/airports';

export interface Stall { x: number; z: number; /** The way it faces: the street. */ h: number; kind: 0 | 1 | 2 | 3; hue: number }
const hash = (a: number, b: number, c = 0) => {
  const s = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453;
  return s - Math.floor(s);
};
/** How much room each takes (m, half). */
export const STALL_R = [0.8, 1.05, 1.25, 0.85];

/** The stalls of a square of the town (`x0 … x0 + size`), clear of its buildings (`walls`: their outlines); `city`: Yaoundé or Dakar, `air`: its airport's doors. */
export function stallsIn(x0: number, z0: number, size: number, walls: Float64Array[], city: OpenCity = YAOUNDE, air: XZ = AIRPORTS.yaounde.door): Stall[] {
  const st = city.streets(), out: Stall[] = [];
  if (!st) return out;
  for (const e of city.streetsNear(x0 + size / 2, z0 + size / 2, size * 0.75)) {
    const k = st.k[e];
    if (!(st.fl[e] & Y_NET) || k < 1 || k > 5) continue;
    const every = k <= 3 ? 46 : k === 4 ? 40 : 75;
    let run = hash(e, 3) * every;
    for (let i = st.from[e]; i + 1 < st.from[e + 1]; i++) {
      const dx = st.px[i + 1] - st.px[i], dz = st.pz[i + 1] - st.pz[i], l = Math.hypot(dx, dz) || 1e-6;
      for (; run < l; run += every * (0.5 + hash(e, i, run))) {
        const side = hash(e, run, i) < 0.5 ? -1 : 1, kind = ([0, 1, 1, 2, 3, 0, 1, 2] as const)[Math.floor(hash(run, e, 7) * 8)];
        const off = st.half[e] + STALL_R[kind] + 0.75, nx = (-dz / l) * side, nz = (dx / l) * side;
        const x = st.px[i] + (dx / l) * run + nx * off, z = st.pz[i] + (dz / l) * run + nz * off;
        if (x < x0 || x >= x0 + size || z < z0 || z >= z0 + size) continue;
        // (the forecourt of the airport is kept clear)
        if (Math.hypot(x - air.x, z - air.z) < 34) continue;
        // (never in a street, another one's neither; nor in a wall)
        const near = city.nearestStreet(x, z, 12, false);
        if (near && near.d < st.half[near.e] + STALL_R[kind] + 0.4) continue;
        if (walls.some((p) => clash(p, x, z, STALL_R[kind] + 0.35)) || out.some((o) => Math.hypot(o.x - x, o.z - z) < 5)) continue;
        out.push({ x, z, h: Math.atan2(-nx, -nz), kind, hue: hash(x, z, 1) });
      }
      run -= l;
    }
  }
  return out;
}
function clash(p: Float64Array, x: number, z: number, r: number): boolean {
  let inside = false;
  for (let i = 0, n = p.length / 2, j = n - 1; i < n; j = i++) {
    const ax = p[j * 2], az = p[j * 2 + 1], bx = p[i * 2], bz = p[i * 2 + 1];
    if (i === 0 && Math.abs(ax - x) > 150) return false;
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
    const sx = bx - ax, sz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * sx + (z - az) * sz) / (sx * sx + sz * sz || 1e-6)));
    if (Math.hypot(x - ax - sx * t, z - az - sz * t) < r) return true;
  }
  return inside;
}

// --- Their looks -----------------------------------------------------------------------------
const c = new THREE.Color();
function paint(g: THREE.BufferGeometry, hex: number, vary = 0): THREE.BufferGeometry {
  const q = g.index ? g.toNonIndexed() : g, n = q.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 3) {
    c.set(hex).multiplyScalar(1 - vary * hash(i, n));
    for (let k = 0; k < 3; k++) c.toArray(a, (i + k) * 3);
  }
  q.setAttribute('color', new THREE.BufferAttribute(a, 3));
  q.deleteAttribute('uv');
  return q;
}
function merge(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const all: number[] = [];
    for (const g of list) for (const v of g.attributes[name].array as Float32Array) all.push(v);
    out.setAttribute(name, new THREE.Float32BufferAttribute(all, 3));
  }
  out.computeBoundingSphere();
  return out;
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number, vary = 0) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex, vary);
const WOOD = 0x8a6540, DARK = 0x4d3a28;
const table = (w: number, d: number, y: number, z = 0) => [
  box(w, 0.05, d, 0, y, z, WOOD, 0.2),
  ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => box(0.06, y, 0.06, a * (w / 2 - 0.06), y / 2, z + b * (d / 2 - 0.06), DARK)),
];
/** A heap of round things: a small pyramid of them. */
const heap = (x: number, y: number, z: number, r: number, hex: number) => {
  const out: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 3; k++) for (let i = 0; i < 6 - k * 2; i++) {
    const a = (i / Math.max(1, 6 - k * 2)) * Math.PI * 2 + k, q = r * (2 - k * 0.9) * (k === 2 ? 0 : 1);
    out.push(paint(new THREE.IcosahedronGeometry(r, 0).translate(x + Math.cos(a) * q, y + r * (0.8 + k * 1.4), z + Math.sin(a) * q), hex, 0.25));
  }
  return out;
};
const stool = (x: number, z: number, hex: number) => [paint(new THREE.CylinderGeometry(0.16, 0.2, 0.42, 7).translate(x, 0.21, z), hex)];
/** The parasol's cloth, in the colour of each. */
const cloth = (x: number, y: number, z: number, r: number) => {
  const g = new THREE.ConeGeometry(r, 0.42, 8, 1, true).translate(x, y, z);
  const q = paint(g, 0xffffff), a = q.attributes.color;
  // (one panel in two paler)
  for (let i = 0; i < a.count; i++) {
    const p = q.attributes.position, seg = Math.floor((Math.atan2(p.getX(i - (i % 3)) + p.getX(i - (i % 3) + 1) + p.getX(i - (i % 3) + 2) - 3 * x, p.getZ(i - (i % 3)) + p.getZ(i - (i % 3) + 1) + p.getZ(i - (i % 3) + 2) - 3 * z) / Math.PI + 1) * 4);
    if (seg % 2) a.setXYZ(i, 0.62, 0.62, 0.62);
  }
  return q;
};
const mast = (x: number, z: number, h: number) => paint(new THREE.CylinderGeometry(0.025, 0.025, h, 5).translate(x, h / 2, z), 0xb9bcc0);

/** Of each kind: what never changes, what is in its own colour. Facing +z (the street), its keeper behind (-z). */
export function stallGeometries(): { fixed: THREE.BufferGeometry; own: THREE.BufferGeometry }[] {
  return [
    // a table, a parasol: telephone credit, sweets, tissues
    { fixed: merge([...table(0.95, 0.55, 0.72), mast(0, -0.3, 2.35), box(0.3, 0.22, 0.2, -0.24, 0.86, 0.02, 0xf2c230), box(0.24, 0.12, 0.24, 0.12, 0.81, 0.05, 0xc8372d), box(0.16, 0.16, 0.16, 0.35, 0.83, -0.05, 0xe8e4da), ...stool(0.05, -0.85, 0x2d5f9e), ...stool(0.8, 0.4, 0xd9d4c8)]), own: cloth(0, 2.3, -0.3, 1.25) },
    // fruit and vegetables
    { fixed: merge([...table(1.75, 0.95, 0.66), mast(-0.75, -0.42, 2.45), ...heap(-0.6, 0.68, 0.15, 0.075, 0xc93a24), ...heap(-0.2, 0.68, 0.18, 0.075, 0xc93a24), ...heap(0.2, 0.68, 0.16, 0.08, 0xe08a1e), ...heap(0.6, 0.68, 0.14, 0.1, 0x6f9a35),
      ...[0, 1, 2, 3, 4].map((i) => paint(new THREE.CapsuleGeometry(0.045, 0.24, 2, 5).rotateZ(1.2).translate(-0.55 + i * 0.24, 0.75, -0.24), i % 2 ? 0xd9b32c : 0x86a63a)), box(0.5, 0.3, 0.4, 0.95, 0.15, 0.55, 0x9a7a4c, 0.2), ...stool(0.2, -0.9, 0x9e2d2d)]), own: cloth(-0.1, 2.4, -0.42, 1.45) },
    // the kiosk
    { fixed: merge([box(2.3, 0.08, 1.7, 0, 0.12, 0, DARK), box(2.55, 0.06, 2.3, 0, 2.36, 0.22, 0x9aa0a4, 0.15), box(1.7, 1.0, 0.03, 0, 1.55, 0.79, 0x15120f), box(1.9, 0.05, 0.38, 0, 1.02, 0.95, WOOD),
      ...[0, 1, 2, 3, 4, 5].map((i) => box(0.18, 0.2 + 0.08 * (i % 3), 0.05, -0.7 + i * 0.28, 1.3 + 0.38 * (i % 2), 0.82, [0xd8382c, 0xf2c230, 0x3b7fc4, 0xe8e4da, 0x4f9a48, 0xe07a26][i]))]),
    own: merge([box(0.05, 2.2, 1.6, -1.12, 1.2, 0, 0xffffff), box(0.05, 2.2, 1.6, 1.12, 1.2, 0, 0xffffff), box(2.28, 2.2, 0.05, 0, 1.2, -0.8, 0xffffff), box(2.28, 0.9, 0.05, 0, 0.58, 0.8, 0xffffff), box(0.3, 1.3, 0.05, -0.99, 1.65, 0.8, 0xffffff), box(0.3, 1.3, 0.05, 0.99, 1.65, 0.8, 0xffffff), box(2.28, 0.28, 0.05, 0, 2.2, 0.8, 0xffffff)]) },
    // the grill: fish, skewers
    { fixed: merge([paint(new THREE.CylinderGeometry(0.28, 0.28, 1.05, 10, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(Math.PI / 2).translate(0, 0.8, 0), 0x2a2624), box(1.0, 0.02, 0.5, 0, 0.82, 0, 0x6d3a1c, 0.5),
      ...[-0.35, -0.12, 0.12, 0.35].map((x, i) => paint(new THREE.SphereGeometry(1, 6, 4).scale(0.07, 0.035, 0.2).translate(x, 0.87, 0.02), i % 2 ? 0x8a4a24 : 0xa86a34)), box(0.05, 0.6, 0.05, -0.42, 0.3, 0, 0x2a2624), box(0.05, 0.6, 0.05, 0.42, 0.3, 0, 0x2a2624), box(1.4, 0.06, 0.28, 0, 0.42, 1.0, WOOD, 0.2), box(0.06, 0.4, 0.22, -0.6, 0.2, 1.0, DARK), box(0.06, 0.4, 0.22, 0.6, 0.2, 1.0, DARK), mast(0.6, -0.45, 2.3)]), own: cloth(0.25, 2.25, -0.4, 1.25) },
  ];
}
/** Colours of the parasols and of the kiosks. */
export const STALL_PAINT = [0xf2c230, 0xd8382c, 0x2f6fb5, 0x3f8f4a, 0xe87a22, 0xe9e4d6, 0x47b0a8];
