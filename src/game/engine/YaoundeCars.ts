// The vehicles of Yaoundé, made in code: the old Japanese saloon (nearly every
// shared taxi, painted yellow, and many private cars), the minibus, the pickup,
// the lorry, and the motorcycle taxi, its rider alone or with one or two
// people behind. Same pieces as the city's cars (paint in the car's colour,
// glass, trim, lights), so CarModels draws them the same way: wheels, blinkers,
// wipers, rain. Made the first time one is drawn.
// No brand is shown: only the shapes everyone knows there.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ACCENT, HAIR, PANTS, SHIRT, SHOE, SKIN, SOLE, footShape, forearmShape, headShape, helmetShape, shinShape, thighShape, torsoShape, upperArmShape, type HairShape } from './PeopleShapes';
import { BodyPose } from './PeopleModels';
import { YDE_CAR_DIMS, YDE_WHEELS, isMoto, type YdeCarType } from './YaoundeFleet';


// --- Tools ---------------------------------------------------------------------------------

type V2 = [z: number, y: number];
const col = new THREE.Color();
/** Fixed colour on every point. */
function tint(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  col.set(hex);
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
/** Position, normal (and colour) only, one triangle list. */
function plain(g: THREE.BufferGeometry, color = false): THREE.BufferGeometry {
  const s = g.index ? g.toNonIndexed() : g;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', s.attributes.position);
  out.setAttribute('normal', s.attributes.normal);
  if (color) out.setAttribute('color', s.attributes.color);
  return out;
}
const join = (parts: THREE.BufferGeometry[], color = false): THREE.BufferGeometry => {
  const g = mergeVertices(mergeGeometries(parts.map((p) => plain(p, color)))!, 1e-4);
  g.computeBoundingSphere();
  return g;
};
const box = (w: number, h: number, d: number, x: number, y: number, z: number, rx = 0) => new THREE.BoxGeometry(w, h, d).rotateX(rx).translate(x, y, z);
const both = (f: (side: 1 | -1) => THREE.BufferGeometry) => [f(1), f(-1)];
/** A bar between two points. */
function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, n = 6): THREE.BufferGeometry {
  const d = b.clone().sub(a);
  return new THREE.CylinderGeometry(r, r, d.length(), n)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()))
    .translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** A shape seen from the side (z, y), as wide as `w`, its edges rounded; `arches`: wheel openings cut in its lower edge. */
function side(pts: V2[], w: number, bevel: number, arches: { z: number; r: number; y: number }[] = []): THREE.BufferGeometry {
  const s = new THREE.Shape();
  // (from the front lower corner back along the bottom, the arches on the way, then round over the top)
  s.moveTo(pts[0][0], pts[0][1]);
  for (const a of arches) {
    const h = pts[0][1] - a.y, dz = Math.sqrt(Math.max(0, a.r * a.r - h * h)), t = Math.asin(h / a.r);
    s.lineTo(a.z + dz, pts[0][1]);
    s.absarc(a.z, a.y, a.r, t, Math.PI - t, false);
  }
  for (const p of pts.slice(1)) s.lineTo(p[0], p[1]);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: w - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 10, steps: 1 });
  g.translate(0, 0, -(w - 2 * bevel) / 2).rotateY(-Math.PI / 2);
  g.deleteAttribute('uv');
  return g;
}
/** A flat pane (corners z, y) on a side of the car, x = `x`. */
function pane(pts: V2[], x: number, sideOf: 1 | -1): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), tri = THREE.ShapeUtils.triangulateShape(pts.map((p) => new THREE.Vector2(p[0], p[1])), []);
  const out: number[] = [];
  for (const t of tri) for (const i of sideOf > 0 ? [t[0], t[2], t[1]] : t) out.push(sideOf * x, pts[i][1], pts[i][0]);
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  g.computeVertexNormals();
  // (outwards, whichever way the corners were given)
  if (g.attributes.normal.getX(0) * sideOf < 0) {
    for (let i = 0; i < out.length; i += 9) for (let k = 0; k < 3; k++) [out[i + k], out[i + 3 + k]] = [out[i + 3 + k], out[i + k]];
    g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
    g.computeVertexNormals();
  }
  return g;
}
/** A pane across the car, from (z0, y0) half width w0 up to (z1, y1) half width w1; `front`: seen from the front. */
function across(z0: number, y0: number, w0: number, z1: number, y1: number, w1: number, front: boolean): THREE.BufferGeometry {
  const a = [-w0, y0, z0], b = [w0, y0, z0], c = [w1, y1, z1], d = [-w1, y1, z1], g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute((front ? [a, b, c, a, c, d] : [b, a, d, b, d, c]).flat(), 3));
  g.computeVertexNormals();
  return g;
}
/** Bends every piece alike: narrower towards the roof and the two ends. */
function bend(g: THREE.BufferGeometry, k: { belt: number; roof: number; in: number; ends: number; l: number }): THREE.BufferGeometry {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), z = Math.abs(p.getZ(i)) / (k.l / 2);
    const up = Math.max(0, Math.min(1, (y - k.belt) / (k.roof - k.belt)));
    p.setX(i, p.getX(i) * (1 - k.in * up) * (1 - k.ends * Math.max(0, z - 0.72) / 0.28));
  }
  return g;
}

interface Parts { paint: THREE.BufferGeometry[]; glass: THREE.BufferGeometry[]; trim: THREE.BufferGeometry[]; lights: THREE.BufferGeometry[] }
const HEAD = 0xfff6e0, TAIL = 0xb4160f, RUBBER = 0x17181a, GREY = 0x3a3d40, CHROME = 0xa8acb0, PLATE = 0xe9a21a;
/** Head and tail lamps, plates (the country's are orange) and bumpers. */
function ends(P: Parts, o: { l: number; w: number; front: number; rear: number; lamp: [w: number, h: number]; tail: [w: number, h: number]; bump: number; bumper?: number }) {
  const z = o.l / 2;
  P.lights.push(...both((s) => tint(box(o.lamp[0], o.lamp[1], 0.05, s * (o.w / 2 - o.lamp[0] / 2 - 0.1), o.front, z - 0.02), HEAD)));
  P.lights.push(...both((s) => tint(box(o.tail[0], o.tail[1], 0.05, s * (o.w / 2 - o.tail[0] / 2 - 0.08), o.rear, -z + 0.02), TAIL)));
  P.trim.push(tint(box(o.w * 0.93, 0.17, 0.13, 0, o.bump, z - 0.01), o.bumper ?? GREY), tint(box(o.w * 0.93, 0.17, 0.13, 0, o.bump, -z + 0.01), o.bumper ?? GREY));
  P.trim.push(tint(box(0.46, 0.11, 0.02, 0, o.bump + 0.01, z + 0.06), PLATE), tint(box(0.46, 0.11, 0.02, 0, o.bump + 0.01, -z - 0.06), PLATE));
}
/** Dark inside of the wheel openings, under the floor. */
const under = (P: Parts, w: number, y0: number, y1: number, z0: number, z1: number) => P.trim.push(tint(box(w, y1 - y0, z1 - z0, 0, (y0 + y1) / 2, (z0 + z1) / 2), 0x0c0d0e));

// --- The vehicles --------------------------------------------------------------------------

function corolla(): Parts {
  const P: Parts = { paint: [], glass: [], trim: [], lights: [] }, W = YDE_WHEELS.corolla, w = 1.68;
  const K = { belt: 0.86, roof: 1.38, in: 0.2, ends: 0.09, l: 4.3 }, B = (g: THREE.BufferGeometry) => bend(g, K);
  P.paint.push(B(side([
    [2.08, 0.27], [-2.1, 0.27], [-2.13, 0.5], [-2.12, 0.86], [-2.05, 0.93], [-1.55, 0.95], [0.86, 0.9], [1.4, 0.83], [1.98, 0.71], [2.12, 0.62], [2.13, 0.4],
  ], w, 0.05, [{ z: W.front, r: 0.36, y: W.r }, { z: W.rear, r: 0.36, y: W.r }])));
  P.paint.push(B(side([[0.98, 0.86], [-1.72, 0.9], [-1.18, 1.32], [-1.02, 1.375], [-0.5, 1.395], [0.02, 1.375], [0.2, 1.32]], w - 0.02, 0.045)));
  const x = (w - 0.02) / 2 + 0.006;
  for (const s of [1, -1] as const) {
    P.glass.push(B(pane([[0.8, 0.94], [-0.36, 0.95], [-0.36, 1.31], [0.16, 1.31]], x, s)), B(pane([[-0.44, 0.95], [-1.14, 0.97], [-1.02, 1.31], [-0.44, 1.31]], x, s)), B(pane([[-1.2, 0.97], [-1.5, 0.98], [-1.1, 1.29]], x, s)));
    // the doors' edges, handles, mirrors, a rubbing strip
    for (const z of [0.86, -0.4, -1.16]) P.trim.push(tint(B(box(0.012, 0.52, 0.014, s * (w / 2), 0.63, z)), 0x101112));
    for (const z of [-0.24, -1.02]) P.trim.push(tint(B(box(0.02, 0.03, 0.15, s * (w / 2), 0.8, z)), 0x151617));
    P.trim.push(tint(B(box(0.02, 0.05, 2.1, s * (w / 2 + 0.002), 0.55, 0.05)), 0x1d1f21));
    P.trim.push(tint(box(0.16, 0.11, 0.08, s * 0.85, 0.96, 0.78), 0x1a1b1d));
  }
  const n = new THREE.Vector3(0, 0.78, 0.46).normalize().multiplyScalar(0.012);
  P.glass.push(across(0.93 + n.z, 0.93, 0.68, 0.24 + n.z, 1.32 + n.y, 0.6, true), across(-1.62 - n.z, 0.97, 0.66, -1.2 - n.z, 1.31 + n.y, 0.58, false));
  ends(P, { l: 4.24, w: 1.6, front: 0.62, rear: 0.76, lamp: [0.36, 0.14], tail: [0.34, 0.16], bump: 0.42 });
  P.trim.push(tint(box(0.62, 0.11, 0.05, 0, 0.62, 2.1), 0x141516), tint(box(0.6, 0.014, 0.03, 0, 0.62, 2.13), CHROME));
  // (inside: seats and a dashboard, seen through the glass' edge as dark)
  under(P, 1.3, 0.2, 0.72, -1.9, 1.9);
  P.trim.push(tint(new THREE.CylinderGeometry(0.03, 0.03, 0.2, 8).rotateX(Math.PI / 2).translate(-0.5, 0.25, -2.12), 0x55585b));
  return P;
}

function minibus(): Parts {
  const P: Parts = { paint: [], glass: [], trim: [], lights: [] }, W = YDE_WHEELS.minibus, w = 1.72;
  const K = { belt: 1.05, roof: 2.02, in: 0.1, ends: 0.05, l: 4.9 }, B = (g: THREE.BufferGeometry) => bend(g, K);
  P.paint.push(B(side([
    [2.4, 0.33], [-2.4, 0.33], [-2.43, 0.6], [-2.4, 1.1], [-2.28, 1.9], [-2.1, 2.0], [-0.5, 2.03], [1.35, 1.99], [1.56, 1.92], [2.18, 1.12], [2.36, 1.0], [2.43, 0.8],
  ], w, 0.06, [{ z: W.front, r: 0.4, y: W.r }, { z: W.rear, r: 0.4, y: W.r }])));
  const x = w / 2 + 0.006;
  for (const s of [1, -1] as const) {
    P.glass.push(B(pane([[1.95, 1.14], [1.02, 1.12], [1.02, 1.76], [1.5, 1.76]], x, s)));
    for (const [a, b] of [[0.94, -0.02], [-0.1, -1.06], [-1.14, -2.12]]) P.glass.push(B(pane([[a, 1.14], [b, 1.14], [b, 1.76], [a, 1.76]], x, s)));
    for (const z of [0.98, -0.06, s > 0 ? -1.1 : 1.0]) P.trim.push(tint(B(box(0.012, 1.35, 0.014, s * (w / 2 + 0.002), 1.1, z)), 0x1a1b1c));
    P.trim.push(tint(B(box(0.02, 0.05, 4.3, s * (w / 2 + 0.002), 0.78, 0)), 0x2468a8), tint(box(0.16, 0.24, 0.09, s * 0.98, 1.32, 1.98), 0x1a1b1d));
  }
  P.glass.push(across(2.19, 1.15, 0.74, 1.6, 1.9, 0.68, true), across(-2.43, 1.2, 0.7, -2.31, 1.8, 0.66, false));
  ends(P, { l: 4.88, w: 1.66, front: 0.78, rear: 0.86, lamp: [0.3, 0.18], tail: [0.13, 0.36], bump: 0.46 });
  P.trim.push(tint(box(0.8, 0.12, 0.05, 0, 0.8, 2.42), 0x17181a));
  // the roof rack and what it carries: bags, a tarpaulin, plantains
  const rack = 2.1;
  for (const s of [1, -1]) P.trim.push(tint(rod(v3(s * 0.66, rack, 1.1), v3(s * 0.66, rack, -2.1), 0.018, 5), 0x606366));
  for (const z of [1.1, 0.3, -0.5, -1.3, -2.1]) P.trim.push(tint(rod(v3(-0.66, rack, z), v3(0.66, rack, z), 0.015, 5), 0x606366));
  P.trim.push(tint(box(0.75, 0.3, 0.55, -0.2, rack + 0.16, -0.2), 0x30527a), tint(box(0.5, 0.24, 0.7, 0.35, rack + 0.13, -1.0), 0x8a6a42), tint(box(0.9, 0.34, 0.6, -0.1, rack + 0.18, -1.75), 0x4c6b3a), tint(box(0.42, 0.2, 0.42, 0.35, rack + 0.11, 0.2), 0xb0392e));
  under(P, 1.34, 0.24, 0.85, -2.2, 2.2);
  return P;
}

function pickup(): Parts {
  const P: Parts = { paint: [], glass: [], trim: [], lights: [] }, W = YDE_WHEELS.pickup, w = 1.76;
  const K = { belt: 1.1, roof: 1.72, in: 0.15, ends: 0.05, l: 5 }, B = (g: THREE.BufferGeometry) => bend(g, K);
  P.paint.push(B(side([
    [2.42, 0.45], [-2.44, 0.45], [-2.46, 1.0], [-2.44, 1.06], [0.95, 1.08], [1.5, 1.05], [2.3, 0.96], [2.45, 0.86],
  ], w, 0.05, [{ z: W.front, r: 0.46, y: W.r }, { z: W.rear, r: 0.46, y: W.r }])));
  // the double cab
  P.paint.push(B(side([[1.12, 1.04], [-0.95, 1.04], [-0.86, 1.62], [-0.72, 1.7], [-0.1, 1.735], [0.42, 1.7], [0.58, 1.64]], w - 0.04, 0.05)));
  const x = (w - 0.04) / 2 + 0.006;
  for (const s of [1, -1] as const) {
    P.glass.push(B(pane([[0.98, 1.13], [0.12, 1.13], [0.12, 1.6], [0.54, 1.6]], x, s)), B(pane([[0.04, 1.13], [-0.8, 1.13], [-0.74, 1.6], [0.04, 1.6]], x, s)));
    for (const z of [1.05, 0.08, -0.86]) P.trim.push(tint(B(box(0.012, 0.56, 0.014, s * (w / 2), 0.8, z)), 0x101112));
    P.trim.push(tint(box(0.17, 0.16, 0.09, s * 0.93, 1.17, 0.92), 0x1a1b1d), tint(box(0.07, 0.04, 2.0, s * (w / 2 - 0.01), 0.42, 0.05), 0x2a2c2e));
  }
  P.glass.push(across(1.12, 1.12, 0.72, 0.62, 1.64, 0.63, true), across(-0.962, 1.16, 0.68, -0.89, 1.6, 0.62, false));
  ends(P, { l: 4.9, w: 1.72, front: 0.82, rear: 0.84, lamp: [0.32, 0.17], tail: [0.13, 0.3], bump: 0.58 });
  P.trim.push(tint(box(0.74, 0.18, 0.05, 0, 0.82, 2.44), 0x17181a), tint(box(0.7, 0.02, 0.03, 0, 0.82, 2.47), CHROME));
  // the tray: dark inside, its load
  P.trim.push(tint(box(1.5, 0.02, 1.4, 0, 1.085, -1.72), 0x1b1c1e), tint(box(0.6, 0.3, 0.8, -0.35, 1.22, -1.9), 0xa88b5e), tint(box(0.55, 0.24, 0.6, 0.35, 1.19, -1.5), 0x8d7a57), tint(new THREE.CylinderGeometry(0.2, 0.2, 0.42, 10).translate(0.38, 1.29, -2.1), 0x2468a8));
  under(P, 1.4, 0.34, 0.9, -2.2, 2.2);
  return P;
}

function lorry(): Parts {
  const P: Parts = { paint: [], glass: [], trim: [], lights: [] }, W = YDE_WHEELS.lorry, w = 2.2;
  // the cab
  P.paint.push(side([[3.52, 0.62], [1.95, 0.62], [1.92, 2.62], [2.02, 2.72], [3.22, 2.72], [3.4, 2.6], [3.56, 1.62], [3.58, 1.3]], w, 0.07, [{ z: W.front, r: 0.6, y: W.r }]));
  const x = w / 2 + 0.006;
  for (const s of [1, -1] as const) {
    P.glass.push(pane([[3.36, 1.66], [2.3, 1.66], [2.3, 2.4], [3.24, 2.4]], x, s));
    P.trim.push(tint(box(0.014, 1.7, 0.016, s * (w / 2 + 0.002), 1.6, 2.2), 0x101112), tint(box(0.1, 0.42, 0.16, s * 1.26, 1.95, 3.42), 0x17181a), tint(box(0.24, 0.05, 0.4, s * 1.0, 0.55, 2.9), 0x2a2c2e));
  }
  P.glass.push(across(3.572, 1.62, 0.98, 3.42, 2.5, 0.94, true));
  // the chassis, the tipper's body (its ribs), its load of sand
  P.trim.push(tint(box(0.8, 0.22, 6.4, 0, 0.78, -0.1), 0x1c1d1f));
  const floor = 1.05, top = 2.15, zf = 1.8, zr = -3.55;
  P.paint.push(box(2.3, 0.1, zf - zr, 0, floor, (zf + zr) / 2), ...both((s) => box(0.06, top - floor, zf - zr, s * 1.13, (top + floor) / 2, (zf + zr) / 2)), box(2.3, top - floor + 0.25, 0.07, 0, (top + floor) / 2 + 0.12, zf), box(2.3, top - floor, 0.06, 0, (top + floor) / 2, zr));
  for (const s of [1, -1]) for (let k = 0; k < 6; k++) P.paint.push(box(0.05, top - floor, 0.09, s * 1.17, (top + floor) / 2, zr + 0.25 + k * 0.98));
  const sand = new THREE.SphereGeometry(1, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.08, 0.42, 2.55).translate(0, top - 0.22, (zf + zr) / 2);
  P.trim.push(tint(sand, 0xb08a58));
  P.lights.push(...both((s) => tint(box(0.28, 0.2, 0.05, s * 0.86, 0.94, 3.57), HEAD)), ...both((s) => tint(box(0.24, 0.13, 0.05, s * 0.95, 0.78, zr - 0.03), TAIL)));
  P.trim.push(tint(box(2.16, 0.3, 0.16, 0, 0.64, 3.52), GREY), tint(box(1.3, 0.34, 0.04, 0, 1.24, 3.58), 0x17181a), tint(box(2.1, 0.1, 0.1, 0, 0.66, zr + 0.02), 0x2a2c2e));
  P.trim.push(tint(box(0.5, 0.12, 0.02, 0, 0.62, 3.61), PLATE), tint(box(0.5, 0.12, 0.02, 0, 0.8, zr - 0.04), PLATE));
  P.trim.push(...both((s) => tint(new THREE.CylinderGeometry(0.24, 0.24, 0.8, 10).rotateX(Math.PI / 2).translate(s * 0.86, 0.75, 0.6), 0x3c4044)));
  return P;
}

// --- The motorcycles, and those on them -----------------------------------------------------

interface Who { body: 'f' | 'm'; skin: number; shirt: number | null; pants: number; hair: number; head: HairShape; helmet?: number; long?: boolean; accent?: number }
/** Someone sitting: one geometry in their colours; what is in the paint's colour (shirt: null) apart. */
function sitting(P: Parts, w: Who, pose: (b: BodyPose) => void, at: THREE.Vector3, size = 1) {
  const b = new BodyPose();
  pose(b);
  const chan: Record<number, number> = { [SKIN]: w.skin, [SHIRT]: w.shirt ?? 0xffffff, [PANTS]: w.pants, [HAIR]: w.hair, [SOLE]: 0x1a1a1a, [ACCENT]: w.accent ?? 0xe8e4d8, [SHOE]: 0x2a1c12 };
  const M = new THREE.Matrix4().makeScale(size, size, size).setPosition(at);
  const put = (g: THREE.BufferGeometry, m: THREE.Matrix4) => {
    const s = g.toNonIndexed(), ch = s.attributes.chan, shade = s.attributes.color, own: number[][] = [[], []], colours: number[] = [];
    for (let i = 0; i < ch.count; i += 3) {
      const paint = w.shirt === null && ch.getX(i) === SHIRT ? 1 : 0;
      own[paint].push(i, i + 1, i + 2);
      if (!paint) {
        for (let k = 0; k < 3; k++) {
          col.set(chan[ch.getX(i + k)] ?? 0xffffff);
          const f = shade ? shade.getX(i + k) : 1;
          colours.push(col.r * f, col.g * f, col.b * f);
        }
      }
    }
    const m2 = M.clone().multiply(m);
    own.forEach((list, k) => {
      if (!list.length) return;
      const o = new THREE.BufferGeometry();
      for (const name of ['position', 'normal']) {
        const a = s.attributes[name], out = new Float32Array(list.length * 3);
        list.forEach((i, j) => out.set([a.getX(i), a.getY(i), a.getZ(i)], j * 3));
        o.setAttribute(name, new THREE.BufferAttribute(out, 3));
      }
      if (!k) o.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
      o.applyMatrix4(m2);
      (k ? P.paint : P.trim).push(o);
    });
  };
  put(torsoShape(w.body), b.torso);
  put(headShape(w.head, true), b.head);
  if (w.helmet !== undefined) {
    const h = helmetShape(true).toNonIndexed().applyMatrix4(M.clone().multiply(b.head));
    P.trim.push(tint(h, w.helmet));
  }
  for (let i = 0; i < 2; i++) {
    const m = i === 0;
    put(upperArmShape(Boolean(w.long), m, true), b.uarm[i]);
    put(forearmShape(Boolean(w.long), m, true), b.farm[i]);
    put(thighShape(m, true), b.thigh[i]);
    put(shinShape(m, true), b.shin[i]);
    put(footShape(m, true), b.foot[i]);
  }
}
/** The rider: upright, hands on the bars, feet on the pegs. */
function driving(b: BodyPose) {
  b.setBody(0, 0.88, -0.06, 0.12);
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1;
    b.leg(i, v3(s * 0.2, 0.36, 0.1), 0, v3(s * 0.45, 0.3, 1));
    b.arm(i, v3(s * 0.33, 1.06, 0.36), v3(s * 0.7, -0.6, -0.3));
  }
}
/** Behind the rider: astride, hands on their knees or on the rider. */
const behind = (z: number) => (b: BodyPose) => {
  b.setBody(0, 0.93, z, 0.04);
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1;
    b.leg(i, v3(s * 0.23, 0.4, z + 0.18), 0, v3(s * 0.6, 0.3, 1));
    b.arm(i, v3(s * 0.2, 1.08, z + 0.34), v3(s * 0.7, -0.7, -0.2));
  }
};

function moto(type: 'moto' | 'moto2' | 'moto3'): Parts {
  const P: Parts = { paint: [], glass: [], trim: [], lights: [] }, W = YDE_WHEELS[type];
  const tank = { moto: 0xb3261e, moto2: 0x16181c, moto3: 0x1f4f8f }[type], T = (g: THREE.BufferGeometry, c: number) => P.trim.push(tint(g, c));
  // frame, engine, exhaust
  const head = v3(0, 0.84, 0.42), seat = v3(0, 0.72, -0.35);
  T(rod(head, v3(0, 0.36, 0.2), 0.025), 0x1a1b1d);
  T(rod(v3(0, 0.36, 0.2), v3(0, 0.33, -0.22), 0.025), 0x1a1b1d);
  T(rod(head, seat, 0.028), 0x1a1b1d);
  for (const s of [1, -1]) {
    T(rod(v3(s * 0.07, 0.33, -0.2), v3(s * 0.07, W.r, W.rear), 0.02), 0x2a2c2e);
    T(rod(v3(s * 0.09, 0.7, -0.5), v3(s * 0.08, W.r + 0.02, W.rear), 0.022), CHROME);
    T(rod(v3(s * 0.075, 0.92, 0.38), v3(s * 0.065, W.r, W.front), 0.02), CHROME);
    T(rod(v3(s * 0.08, 0.95, 0.36), v3(s * 0.36, 1.06, 0.3), 0.012), CHROME);
    T(rod(v3(s * 0.27, 1.05, 0.32), v3(s * 0.38, 1.06, 0.29), 0.018), RUBBER);
    T(rod(v3(s * 0.24, 1.05, 0.32), v3(s * 0.33, 1.24, 0.3), 0.006, 4), 0x2a2c2e);
    T(new THREE.CylinderGeometry(0.055, 0.055, 0.015, 8).rotateX(Math.PI / 2).translate(s * 0.34, 1.28, 0.3), 0x202224);
    T(rod(v3(s * 0.05, 0.36, 0.1), v3(s * 0.25, 0.34, 0.1), 0.012, 5), 0x2a2c2e);
    T(box(0.03, 0.2, 0.3, s * 0.1, 0.62, -0.25), tank);
    // the bars that protect the legs, usual there
    T(rod(v3(s * 0.03, 0.62, 0.36), v3(s * 0.28, 0.5, 0.36), 0.014, 5), CHROME);
    T(rod(v3(s * 0.28, 0.5, 0.36), v3(s * 0.05, 0.34, 0.24), 0.014, 5), CHROME);
  }
  T(box(0.2, 0.24, 0.3, 0, 0.42, 0.0), 0x5a5e62);
  T(new THREE.CylinderGeometry(0.075, 0.075, 0.2, 10).rotateX(-0.25).translate(0, 0.6, 0.09), 0x4a4d50);
  T(rod(v3(0.1, 0.42, 0.14), v3(0.12, 0.27, -0.1), 0.02), CHROME);
  T(rod(v3(0.12, 0.27, -0.1), v3(0.13, 0.33, -0.78), 0.035, 8), CHROME);
  // tank, seat, mudguards, rack
  T(new THREE.SphereGeometry(1, 12, 8).scale(0.125, 0.115, 0.23).translate(0, 0.82, 0.18), tank);
  T(box(0.23, 0.075, 0.72, 0, 0.785, -0.36), 0x141416);
  T(box(0.2, 0.05, 0.12, 0, 0.8, -0.72), tank);
  const guard = (z: number, a0: number, a1: number) => new THREE.TorusGeometry(W.r + 0.035, 0.045, 5, 10, a1 - a0).rotateZ(a0).rotateY(-Math.PI / 2).translate(0, W.r, z);
  T(guard(W.front, 0.5, 2.5), tank);
  T(guard(W.rear, 0.9, 3.0), 0x1a1b1d);
  T(box(0.24, 0.02, 0.24, 0, 0.8, -0.86), 0x5a5e62);
  T(box(0.17, 0.11, 0.01, 0, 0.55, W.rear - 0.36), PLATE);
  // lamps
  T(new THREE.CylinderGeometry(0.09, 0.07, 0.1, 12).rotateX(Math.PI / 2).translate(0, 0.93, 0.47), 0x1a1b1d);
  P.lights.push(tint(new THREE.CylinderGeometry(0.075, 0.075, 0.02, 12).rotateX(Math.PI / 2).translate(0, 0.93, 0.53), HEAD), tint(box(0.13, 0.06, 0.04, 0, 0.72, -0.96), TAIL));
  // (nothing of glass: a tiny pane on the dials, so every vehicle has the same pieces)
  P.glass.push(new THREE.CircleGeometry(0.04, 8).rotateX(-Math.PI / 2 + 0.6).translate(0, 1.0, 0.36));
  const o = v3(0, 0, -0.1);
  if (type === 'moto') sitting(P, { body: 'm', skin: 0x5a3520, shirt: null, pants: 0x27324a, hair: 0x100c0a, head: 'cap', long: true, accent: 0x1d2230 }, driving, o);
  else if (type === 'moto2') {
    sitting(P, { body: 'm', skin: 0x4a2a18, shirt: null, pants: 0x3a3a34, hair: 0x100c0a, head: 'short', helmet: 0x16181c, long: true }, driving, o);
    sitting(P, { body: 'f', skin: 0x6b4027, shirt: 0xc8462a, pants: 0x1f6a78, hair: 0x120d0b, head: 'bun', accent: 0xf0c030 }, behind(-0.42), o, 0.95);
  } else {
    // three on one bike: the rider moves up, two people behind
    sitting(P, { body: 'm', skin: 0x55321d, shirt: null, pants: 0x20242c, hair: 0x100c0a, head: 'cap', long: true, accent: 0xb3261e }, driving, v3(0, 0, -0.04));
    sitting(P, { body: 'm', skin: 0x4a2a18, shirt: 0xe3dfd2, pants: 0x33405c, hair: 0x100c0a, head: 'short' }, behind(-0.33), v3(0, 0, -0.04), 0.96);
    sitting(P, { body: 'f', skin: 0x6b4027, shirt: 0x7a2f8a, pants: 0xd98a1f, hair: 0x120d0b, head: 'afro' }, behind(-0.62), v3(0, 0.02, -0.06), 0.92);
  }
  return P;
}

// --- Senegal --------------------------------------------------------------------------------

/** Dakar's taxi: the same old saloon, yellow, its four wings black, a sign on the roof. */
function dktaxi(): Parts {
  const P = corolla(), W = YDE_WHEELS.dktaxi;
  for (const s of [1, -1]) {
    for (const z of [W.front, W.rear]) {
      const wing = new THREE.TorusGeometry(W.r + 0.19, 0.13, 6, 14, Math.PI).rotateY(Math.PI / 2).scale(0.2, 1, 1).translate(s * 0.835, W.r, z);
      P.trim.push(tint(wing, 0x101113));
    }
  }
  P.trim.push(tint(box(0.34, 0.11, 0.16, 0, 1.46, -0.4), 0xf5f2e6), tint(box(0.36, 0.025, 0.18, 0, 1.405, -0.4), 0x101113));
  return P;
}

/** A van-based bus, as wide as `w` and as long as `l`, with a row of windows, a rack and its bags. */
function bus(W: { r: number; front: number; rear: number }, l: number, w: number, roof: number, nose: number): { P: Parts; B: (g: THREE.BufferGeometry) => THREE.BufferGeometry } {
  const P: Parts = { paint: [], glass: [], trim: [], lights: [] }, z = l / 2;
  const K = { belt: 1.25, roof, in: 0.07, ends: 0.05, l }, B = (g: THREE.BufferGeometry) => bend(g, K);
  P.paint.push(B(side([
    [z - 0.05, 0.45], [-z, 0.45], [-z - 0.03, 0.8], [-z, 1.5], [-z + 0.12, roof - 0.12], [-z + 0.4, roof], [z - nose - 0.7, roof], [z - nose - 0.4, roof - 0.1], [z - nose, 1.35], [z - 0.12, 1.2], [z, 0.9],
  ], w, 0.07, [{ z: W.front, r: W.r + 0.08, y: W.r }, { z: W.rear, r: W.r + 0.08, y: W.r }])));
  const x = w / 2 + 0.006, first = z - nose - 0.55, step = (first + z - 0.35) / 4;
  for (const s of [1, -1] as const) {
    for (let k = 0; k < 4; k++) {
      const a = first - k * step, b = a - step + 0.12;
      P.glass.push(B(pane([[a, 1.45], [b, 1.45], [b, roof - 0.42], [a, roof - 0.42]], x, s)));
    }
    P.trim.push(tint(box(0.14, 0.26, 0.09, s * (w / 2 + 0.11), 1.55, z - nose - 0.1), 0x1a1b1d));
  }
  P.glass.push(across(z - nose + 0.05, 1.4, w / 2 - 0.14, z - nose - 0.3, roof - 0.3, w / 2 - 0.2, true), across(-z - 0.036, 1.5, 0.6, -z + 0.02, roof - 0.45, 0.58, false));
  ends(P, { l: l - 0.02, w: w - 0.1, front: 0.88, rear: 0.95, lamp: [0.26, 0.2], tail: [0.13, 0.32], bump: 0.55 });
  const rack = roof + 0.09;
  for (const s of [1, -1]) P.trim.push(tint(rod(v3(s * (w / 2 - 0.2), rack, z - nose - 0.8), v3(s * (w / 2 - 0.2), rack, -z + 0.4), 0.022, 5), 0x55585b));
  for (let q = z - nose - 0.8; q > -z + 0.35; q -= 0.75) P.trim.push(tint(rod(v3(-w / 2 + 0.2, rack, q), v3(w / 2 - 0.2, rack, q), 0.018, 5), 0x55585b));
  P.trim.push(tint(box(0.8, 0.34, 0.6, -0.25, rack + 0.18, -0.3), 0x30527a), tint(box(0.55, 0.26, 0.75, 0.38, rack + 0.14, -1.2), 0x8a6a42), tint(box(0.9, 0.3, 0.55, 0, rack + 0.16, -z + 0.9), 0xb0392e));
  under(P, w - 0.45, 0.3, 0.95, -z + 0.2, z - 0.2);
  return { P, B };
}

/** The car rapide: painted in bands and lozenges, its roof and belt blue, someone hanging on at the back. */
function carrapide(): Parts {
  const w = 1.96, roof = 2.42, { P, B } = bus(YDE_WHEELS.carrapide, 5.1, w, roof, 0.55);
  const BLUE = 0x1b5fae, RED = 0xc23b22, WHITE = 0xf3efe2, GREEN = 0x2f8a4c;
  for (const s of [1, -1]) {
    const x = s * (w / 2 + 0.008);
    P.trim.push(tint(B(box(0.012, 0.3, 4.6, x, 1.22, -0.1)), BLUE), tint(B(box(0.012, 0.05, 4.6, x, 1.4, -0.1)), WHITE), tint(B(box(0.012, 0.22, 4.3, x, roof - 0.22, -0.3)), BLUE));
    for (let k = 0; k < 9; k++) {
      const z = 1.7 - k * 0.47;
      P.trim.push(tint(new THREE.BoxGeometry(0.014, 0.16, 0.16).rotateX(Math.PI / 4).translate(s * (w / 2 + 0.018), 1.22, z), k % 3 === 0 ? RED : k % 3 === 1 ? WHITE : GREEN));
      P.trim.push(tint(B(box(0.012, 0.09, 0.09, s * (w / 2 + 0.014), roof - 0.22, z - 0.2)), k & 1 ? WHITE : RED));
    }
  }
  // the painted board over the windscreen, the fringe under it
  P.trim.push(tint(box(1.5, 0.24, 0.07, 0, roof + 0.02, 1.62), BLUE), tint(box(1.1, 0.07, 0.02, 0, roof + 0.02, 1.665), WHITE), tint(box(1.4, 0.05, 0.03, 0, roof - 0.13, 1.66), RED));
  P.trim.push(tint(box(0.9, 0.3, 0.02, 0, 0.9, 2.56), BLUE), tint(box(0.5, 0.06, 0.02, 0, 0.9, 2.575), WHITE));
  // the open door at the back, its step, the apprentice hanging on
  P.trim.push(tint(box(0.8, 1.35, 0.02, 0, 1.3, -2.585), 0x141516), tint(box(1.5, 0.07, 0.3, 0, 0.48, -2.7), 0x2a2c2e));
  sitting(P, { body: 'm', skin: 0x3d2214, shirt: 0x2f8a4c, pants: 0x27324a, hair: 0x100c0a, head: 'cap' }, (b) => {
    b.setBody(0.25, 1.35, -2.72, 0.05);
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1;
      b.leg(i, v3(0.25 + s * 0.14, 0.56, -2.72), 0, v3(0, 0, 1));
      b.arm(i, v3(0.25 + s * 0.3, 1.9, -2.55), v3(s * 0.8, -0.4, -0.4));
    }
  }, v3(0, 0, 0));
  return P;
}

/** The Ndiaga Ndiaye: the long white bus with its blue stripe. */
function ndiaga(): Parts {
  const w = 2.06, { P, B } = bus(YDE_WHEELS.ndiaga, 6.3, w, 2.55, 0.75);
  for (const s of [1, -1]) {
    const x = s * (w / 2 + 0.008);
    P.trim.push(tint(B(box(0.012, 0.2, 5.6, x, 1.22, -0.2)), 0x2468a8), tint(B(box(0.012, 0.05, 5.6, x, 1.05, -0.2)), 0x2468a8));
  }
  P.trim.push(tint(box(1.4, 0.2, 0.06, 0, 2.5, 2.0), 0x2468a8), tint(box(1.0, 0.06, 0.02, 0, 2.5, 2.04), 0xf3efe2));
  return P;
}

/** The horse cart: a flat wooden tray on two wheels, the driver on its front edge, the horse in the shafts. */
function charrette(): Parts {
  const P: Parts = { paint: [], glass: [], trim: [], lights: [] };
  const T = (g: THREE.BufferGeometry, c: number) => P.trim.push(tint(g, c));
  const WOOD = 0x8a5a30, IRON = 0x2a2c2e, HORSE = 0x6a4128, MANE = 0x1c120c;
  // the tray (its planks in the cart's paint), its boards, its load of sacks
  P.paint.push(box(1.36, 0.08, 1.95, 0, 0.86, -1.25), ...both((s) => box(0.05, 0.2, 1.95, s * 0.68, 0.98, -1.25)), box(1.36, 0.2, 0.05, 0, 0.98, -2.2));
  T(box(0.55, 0.3, 0.75, -0.3, 1.05, -1.75), 0xc9bb93);
  T(box(0.5, 0.28, 0.6, 0.32, 1.04, -1.65), 0xb5a67e);
  T(box(0.6, 0.24, 0.5, 0.0, 1.3, -1.75), 0xd8ceae);
  // two car wheels, the axle
  for (const s of [1, -1]) {
    T(new THREE.TorusGeometry(0.36, 0.075, 7, 16).rotateY(Math.PI / 2).translate(s * 0.82, 0.44, -1.35), 0x141517);
    T(new THREE.CylinderGeometry(0.17, 0.17, 0.09, 10).rotateZ(Math.PI / 2).translate(s * 0.82, 0.44, -1.35), 0x8b9096);
    T(rod(v3(s * 0.4, 0.82, -0.35), v3(s * 0.3, 0.95, 1.35), 0.035), WOOD);
  }
  T(rod(v3(-0.82, 0.44, -1.35), v3(0.82, 0.44, -1.35), 0.04), IRON);
  // the horse: body, neck, head, mane, tail, four legs
  T(new THREE.SphereGeometry(1, 14, 10).scale(0.3, 0.34, 0.7).translate(0, 1.04, 1.2), HORSE);
  T(rod(v3(0, 1.12, 1.65), v3(0, 1.55, 2.02), 0.14, 8), HORSE);
  T(new THREE.BoxGeometry(0.2, 0.22, 0.48).rotateX(0.65).translate(0, 1.52, 2.16), HORSE);
  T(rod(v3(0, 1.28, 1.6), v3(0, 1.7, 1.98), 0.045, 5), MANE);
  for (const s of [1, -1]) {
    T(new THREE.ConeGeometry(0.035, 0.13, 5).translate(s * 0.07, 1.75, 2.02), HORSE);
    for (const z of [0.72, 1.68]) {
      T(rod(v3(s * 0.17, 0.95, z), v3(s * 0.17, 0.48, z + 0.05), 0.065, 6), HORSE);
      T(rod(v3(s * 0.17, 0.48, z + 0.05), v3(s * 0.17, 0.06, z), 0.042, 6), HORSE);
      T(box(0.1, 0.09, 0.13, s * 0.17, 0.045, z + 0.015), MANE);
    }
    T(rod(v3(s * 0.12, 1.5, 2.2), v3(s * 0.28, 1.4, -0.25), 0.008, 4), IRON);
  }
  T(rod(v3(0, 1.14, 0.55), v3(0, 0.6, 0.3), 0.055, 6), MANE);
  T(box(0.66, 0.08, 0.12, 0, 1.3, 1.5), 0xb3261e);
  sitting(P, { body: 'm', skin: 0x3d2214, shirt: 0x3a6ea5, pants: 0x4a4438, hair: 0x100c0a, head: 'cap', long: true }, (b) => {
    b.setBody(0, 1.14, -0.55, 0.12);
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1;
      b.leg(i, v3(s * 0.22, 0.56, -0.12), 0, v3(s * 0.3, 0.6, 1));
      b.arm(i, v3(s * 0.24, 1.36, -0.2), v3(s * 0.7, -0.6, -0.2));
    }
  }, v3(0, 0, 0));
  // (every vehicle has the same pieces: a speck of glass, and the small lamps tied at its ends)
  P.glass.push(new THREE.CircleGeometry(0.01, 6).rotateX(-Math.PI / 2).translate(0, 0.91, -0.9));
  P.lights.push(...both((s) => tint(box(0.08, 0.06, 0.02, s * 0.55, 0.82, -2.24), TAIL)));
  return P;
}

const MAKE: Record<YdeCarType, () => Parts> = { dktaxi, carrapide, ndiaga, charrette, corolla, minibus, pickup, lorry, moto: () => moto('moto'), moto2: () => moto('moto2'), moto3: () => moto('moto3') };

/** The four pieces of a vehicle, facing +z, on the ground. */
export function yaoundeCar(type: YdeCarType): { paint: THREE.BufferGeometry; glass: THREE.BufferGeometry; trim: THREE.BufferGeometry; lights: THREE.BufferGeometry } {
  const P = MAKE[type](), crease = (g: THREE.BufferGeometry) => (isMoto(type) || type === 'charrette' ? g : toCreasedNormals(plain(g), 0.7));
  return { paint: join(P.paint.map(crease)), glass: join(P.glass), trim: join(P.trim, true), lights: join(P.lights, true) };
}
