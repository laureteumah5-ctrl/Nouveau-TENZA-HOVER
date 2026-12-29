// The planes of TENZA AIR: a twin-jet of 34 m, white, its tail and its engines
// in the colours of the game, light enough for every device (one mesh, vertex
// colours). Nose towards +z, its wheels on y = 0.
import * as THREE from 'three';

type P = [number, number, number];
const WHITE = 0xf4f7fa, GREY = 0xb8c2cc, DARK = 0x1d2733, CYAN = 0x18b7d9, NAVY = 0x12305a, GLASS = 0x1a2a3c, METAL = 0x8c98a5, TYRE = 0x16181b;

class Shape {
  pos: number[] = [];
  col: number[] = [];
  private c = new THREE.Color();
  tri(a: P, b: P, c: P, hex: number) {
    this.pos.push(...a, ...b, ...c);
    this.c.set(hex);
    for (let i = 0; i < 3; i++) this.col.push(this.c.r, this.c.g, this.c.b);
  }
  quad(a: P, b: P, c: P, d: P, hex: number) {
    this.tri(a, b, c, hex);
    this.tri(a, c, d, hex);
  }
  geo(g: THREE.BufferGeometry, hex: number) {
    const q = g.index ? g.toNonIndexed() : g, p = q.attributes.position;
    this.c.set(hex);
    for (let i = 0; i < p.count; i++) {
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      this.col.push(this.c.r, this.c.g, this.c.b);
    }
  }
  /** A flat wing: its root and its tip (front and back edges), as thick as `t` at the root. `up`: standing (a fin). */
  wing(r0: P, r1: P, t0: P, t1: P, t: number, hex: number, fin = false) {
    const o = (p: P, k: number): P => (fin ? [p[0] + k, p[1], p[2]] : [p[0], p[1] + k, p[2]]), mid = (a: P, b: P): P => [a[0] * 0.65 + b[0] * 0.35, a[1] * 0.65 + b[1] * 0.35, a[2] * 0.65 + b[2] * 0.35];
    const rm = mid(r0, r1), tm = mid(t0, t1);
    for (const s of [1, -1]) {
      const R = o(rm, (s * t) / 2), T = o(tm, (s * t) / 6), f = (a: P, b: P, c: P, d: P) => (s > 0 ? this.quad(a, b, c, d, hex) : this.quad(d, c, b, a, hex));
      f(r0, t0, T, R);
      f(R, T, t1, r1);
    }
  }
  build(smooth = false): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    void smooth;
    g.computeBoundingSphere();
    return g;
  }
}

const R = 1.95, AXIS = 3.35;
/** The fuselage: distance along, radius, height of its middle. */
const RINGS: [number, number, number][] = [[17, 0.06, -0.55], [16.6, 0.5, -0.48], [15.8, 1.0, -0.36], [14.6, 1.46, -0.2], [13, 1.8, -0.06], [11, R, 0], [-7, R, 0], [-10.5, 1.72, 0.18], [-13.5, 1.15, 0.52], [-16, 0.55, 0.92], [-17, 0.18, 1.08]];

let shared: { body: THREE.BufferGeometry; gear: THREE.BufferGeometry; stairs: THREE.BufferGeometry } | null = null;
function shapes() {
  if (shared) return shared;
  const b = new Shape(), n = 20;
  const ring = (i: number, k: number): P => {
    const a = (k / n) * Math.PI * 2, [z, r, y] = RINGS[i];
    return [Math.sin(a) * r, AXIS + y + Math.cos(a) * r, z];
  };
  const fus = new THREE.BufferGeometry(), idx: number[] = [], fp: number[] = [], fc: number[] = [], c = new THREE.Color();
  RINGS.forEach((_, i) => {
    for (let k = 0; k <= n; k++) {
      const p = ring(i, k);
      fp.push(...p);
      // (white above, a pale grey belly)
      c.set(Math.cos((k / n) * Math.PI * 2) < -0.62 ? GREY : WHITE);
      fc.push(c.r, c.g, c.b);
      if (i && k < n) {
        const q = i * (n + 1) + k, o = q - n - 1;
        idx.push(o, o + 1, q, q, o + 1, q + 1);
      }
    }
  });
  fus.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
  fus.setAttribute('color', new THREE.Float32BufferAttribute(fc, 3));
  fus.setIndex(idx);
  fus.computeVertexNormals();
  // windows, the band of colour, the windscreen, the doors
  for (const s of [-1, 1]) {
    const at = (a: number, z: number, o = 0.02): P => [s * Math.sin(a) * (R + o), AXIS + Math.cos(a) * (R + o), z];
    const patch = (a0: number, a1: number, z0: number, z1: number, hex: number, o = 0.02) => (s > 0 ? b.quad(at(a0, z0, o), at(a1, z0, o), at(a1, z1, o), at(a0, z1, o), hex) : b.quad(at(a0, z1, o), at(a1, z1, o), at(a1, z0, o), at(a0, z0, o), hex));
    patch(1.62, 1.72, -7, 11, CYAN);
    patch(1.74, 1.79, -7, 11, NAVY);
    for (let z = -6.6; z < 9.4; z += 0.86) patch(1.2, 1.36, z, z + 0.42, GLASS);
    patch(1.02, 1.9, 9.9, 10.9, s > 0 ? 0xdfe6ec : 0xe6ebf0, 0.03);
    patch(1.02, 1.05, 9.9, 10.9, DARK, 0.04);
    // the cockpit's windows
    const wp = (a: number, i: number, k: number): P => {
      const [z0, r0, y0] = RINGS[i], [z1, r1, y1] = RINGS[i + 1], z = z0 + (z1 - z0) * k, r = r0 + (r1 - r0) * k + 0.025, y = y0 + (y1 - y0) * k;
      return [s * Math.sin(a) * r, AXIS + y + Math.cos(a) * r, z];
    };
    for (const [a0, a1] of [[0.06, 0.55], [0.6, 1.1]]) {
      const q: P[] = [wp(a0, 2, 0.3), wp(a1, 2, 0.45), wp(a1, 3, 0.5), wp(a0, 3, 0.25)];
      if (s > 0) b.quad(q[0], q[1], q[2], q[3], GLASS);
      else b.quad(q[3], q[2], q[1], q[0], GLASS);
    }
    // wings, their upturned tips, the tail plane
    const X = (x: number, y: number, z: number): P => [s * x, y, z];
    const w = (r0: P, r1: P, t0: P, t1: P, t: number, hex: number) => (s > 0 ? b.wing(r0, r1, t0, t1, t, hex) : b.wing(t0, t1, r0, r1, t, hex));
    w(X(1.2, 2.5, 5), X(1.2, 2.5, -2.4), X(16, 3.55, -3.4), X(16, 3.55, -5), 0.75, 0xd6dde4);
    b.wing(X(16, 3.5, -3.5), X(16, 3.5, -5), X(16.5, 5.5, -5.2), X(16.5, 5.5, -6), 0.12, CYAN, true);
    w(X(0.4, 4.4, -12.6), X(0.4, 4.4, -15.6), X(6, 4.8, -15.2), X(6, 4.8, -16.7), 0.35, 0xd6dde4);
    // the engine
    b.geo(new THREE.CylinderGeometry(0.98, 0.72, 3.6, 14, 1, true).rotateX(Math.PI / 2).translate(s * 5.4, 1.75, 3), NAVY);
    b.geo(new THREE.TorusGeometry(0.93, 0.09, 6, 14).translate(s * 5.4, 1.75, 4.8), METAL);
    b.geo(new THREE.CircleGeometry(0.9, 14).translate(s * 5.4, 1.75, 4.55), DARK);
    b.geo(new THREE.CircleGeometry(0.7, 12).rotateY(Math.PI).translate(s * 5.4, 1.75, 1.22), DARK);
    b.quad(X(5.3, 2.5, 3.6), X(5.5, 2.5, 3.6), X(5.5, 2.9, 0.4), X(5.3, 2.9, 0.4), GREY);
  }
  // the fin, in the colours
  b.wing([0, 4.7, -10.6], [0, 4.6, -15.8], [0, 10.4, -15], [0, 10.4, -17.2], 0.42, CYAN, true);
  b.wing([0, 6.8, -12.35], [0, 6.75, -16.3], [0, 7.7, -13], [0, 7.7, -16.6], 0.46, NAVY, true);
  const B = b.build();
  const body = joined(fus.toNonIndexed(), B);
  const g = new Shape();
  for (const [x, z] of [[0, 12.2], [2.7, -0.6], [-2.7, -0.6]]) {
    g.geo(new THREE.BoxGeometry(0.16, 1.3, 0.16).translate(x, 1.1, z), METAL);
    for (const k of [-0.24, 0.24]) g.geo(new THREE.CylinderGeometry(0.5, 0.5, 0.28, 12).rotateZ(Math.PI / 2).translate(x + k, 0.5, z), TYRE);
  }
  // the stairs against the front door (on its left, +x)
  const st = new Shape(), steps = 13, z0 = 10.4;
  for (let i = 0; i < steps; i++) st.geo(new THREE.BoxGeometry(0.4, 0.08, 1.4).translate(2.2 + ((steps - i - 0.5) / steps) * 4.9, ((i + 1) / steps) * 2.5, z0), METAL);
  for (const k of [-0.75, 0.75]) {
    st.quad([7.1, 0.05, z0 + k], [2.1, 2.45, z0 + k], [2.1, 2.7, z0 + k], [7.1, 0.3, z0 + k], CYAN);
    st.quad([7.1, 0.3, z0 + k], [2.1, 2.7, z0 + k], [2.1, 2.45, z0 + k], [7.1, 0.05, z0 + k], CYAN);
    st.quad([7.1, 1.05, z0 + k], [2.1, 3.45, z0 + k], [2.1, 3.52, z0 + k], [7.1, 1.12, z0 + k], WHITE);
    st.quad([7.1, 1.12, z0 + k], [2.1, 3.52, z0 + k], [2.1, 3.45, z0 + k], [7.1, 1.05, z0 + k], WHITE);
    for (let i = 0; i < 5; i++) st.geo(new THREE.BoxGeometry(0.05, 0.95, 0.05).translate(7 - i * 1.2, 0.6 + i * 0.57, z0 + k), WHITE);
  }
  // (the door, open: dark inside)
  st.geo(new THREE.BoxGeometry(0.06, 2, 1).translate(1.98, 3.55, z0), DARK);
  st.geo(new THREE.BoxGeometry(1.1, 0.35, 1.8).translate(4.6, 0.5, z0), DARK);
  return (shared = { body, gear: g.build(), stairs: st.build() });
}
function joined(a: THREE.BufferGeometry, b: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'color']) {
    const p = a.attributes[k].array as Float32Array, q = b.attributes[k].array as Float32Array, all = new Float32Array(p.length + q.length);
    all.set(p);
    all.set(q, p.length);
    g.setAttribute(k, new THREE.BufferAttribute(all, 3));
  }
  g.computeBoundingSphere();
  return g;
}

export class Plane {
  readonly group = new THREE.Group();
  private gear: THREE.Mesh;
  private stairs: THREE.Mesh;
  private lights: THREE.Points;
  constructor(shadows: boolean) {
    const S = shapes(), mat = (Plane.mat ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.12 }));
    const add = (g: THREE.BufferGeometry, name: string) => {
      const m = new THREE.Mesh(g, mat);
      m.name = name;
      m.castShadow = shadows;
      this.group.add(m);
      return m;
    };
    add(S.body, 'plane');
    this.gear = add(S.gear, 'plane:gear');
    this.stairs = add(S.stairs, 'plane:stairs');
    this.stairs.visible = false;
    // wing tips (red on the left, green on the right), tail, belly: they blink
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([16.4, 3.8, -4.4, -16.4, 3.8, -4.4, 0, 10.5, -16.8, 0, 1.3, 1, 0, 2.2, 15.4], 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute([1, 0.1, 0.1, 0.1, 1, 0.3, 1, 1, 1, 1, 0.15, 0.1, 1, 0.97, 0.85], 3));
    this.lights = new THREE.Points(g, (Plane.glow ??= new THREE.PointsMaterial({ vertexColors: true, size: 0.9, transparent: true, depthWrite: false, toneMapped: false })));
    this.group.add(this.lights);
  }
  private static mat: THREE.MeshStandardMaterial | null = null;
  private static glow: THREE.PointsMaterial | null = null;
  place(x: number, y: number, z: number, heading: number, pitch = 0) {
    this.group.position.set(x, y, z);
    this.group.rotation.set(-pitch, heading, 0, 'YXZ');
  }
  set(gear: boolean, stairs: boolean, lights: boolean) {
    this.gear.visible = gear;
    this.stairs.visible = stairs;
    this.lights.visible = lights;
  }
}
