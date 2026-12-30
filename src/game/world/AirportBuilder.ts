// The two airports in 3D (data/airports.ts): the runway with its markings and
// its lights, the taxiways, the apron, the terminal (glass front, the name
// over it, a canopy at the doors), the tower, the planes at their stands, and
// one that lands or takes off every couple of minutes.
import * as THREE from 'three';
import type { CollisionWorld } from '../engine/CollisionSystem';
import { AIRPORTS, fromTerminal, type Airport, type XZ } from '../../data/airports';
import type { Pose, WorldId } from '../../data/worlds';
import { CITY_HALF, ROAD_HALF } from '../../data/world';
import { Buf } from './HighwayBuilder';
import { createLabelTexture } from './textures';
import { Plane } from '../engine/PlaneModel';
import { Flight } from '../engine/Flight';

/** A colour as the eye sees it (the vertices hold linear light). */
const rgb = (hex: number): [number, number, number] => new THREE.Color(hex).toArray() as [number, number, number];
const C = {
  tar: rgb(0x43474d), taxi: rgb(0x5a5e63), apron: rgb(0x85898c), white: rgb(0xe9edf0), yellow: rgb(0xe8b923), grass: rgb(0x27712e), earth: rgb(0x9a6a45),
  wall: rgb(0xeef1f3), cream: rgb(0xe9dfc8), glass: rgb(0x2c4d63), glassLit: rgb(0x5f8ba6), frame: rgb(0x5b6670), roof: rgb(0x9aa3ab), cyan: rgb(0x18b7d9), dark: rgb(0x20262d), pave: rgb(0xc3c7c9), post: rgb(0xb7bec4), wood: rgb(0x8a6540),
};
/** Seconds between two planes seen from the airport. */
const EVERY = 75;

export class AirportView {
  readonly group = new THREE.Group();
  private lights: THREE.MeshBasicMaterial;
  private parked: Plane[] = [];
  private visitor: Plane;
  private trip: Flight | null = null;
  private wait = 20;
  private out = false;
  readonly a: Airport;

  constructor(world: WorldId, private ground: (x: number, z: number) => number, collisions: CollisionWorld, shadows: boolean) {
    const a = (this.a = AIRPORTS[world]);
    this.group.name = `airport:${world}`;
    this.lights = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    this.field(shadows, world);
    this.terminal(shadows, world);
    for (const s of [a.stand, ...a.others]) {
      const p = new Plane(shadows);
      p.place(s.x, ground(s.x, s.z) + 0.06, s.z, s.heading);
      p.set(true, s === a.stand, false);
      this.parked.push(p);
      this.group.add(p.group);
    }
    this.visitor = new Plane(shadows);
    this.visitor.group.visible = false;
    this.group.add(this.visitor.group);
    // what one runs into: the terminal (Yaoundé's is among its buildings already), the tower, the planes
    const y = ground(a.door.x, a.door.z), t = a.terminal;
    const solid = (p: Pose, w: number, d: number, top: number) => {
      const s = Math.sin(p.heading), c = Math.cos(p.heading), pts = new Float64Array(8);
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([i, k], n) => {
        pts[n * 2] = p.x + (c * i * w) / 2 + (s * k * d) / 2;
        pts[n * 2 + 1] = p.z - (s * i * w) / 2 + (c * k * d) / 2;
      });
      collisions.addPolygon(pts, top, 'building');
    };
    if (world === 'tenza') solid(t, t.w, t.d, y + t.h);
    else for (const s of [a.stand, ...a.others]) solid(s, 5, 30, ground(s.x, s.z) + 5);
    if (world === 'yaounde') collisions.addCircle(a.tower.x, a.tower.z, 2.4, y + 24, 'building');
  }

  /** What a Buf holds, where it is (its points are counted from the terminal). */
  private put(b: Buf, mat: THREE.Material, shadows = false): THREE.Mesh | null {
    const m = b.mesh(mat, shadows);
    if (m) {
      m.position.set(this.a.terminal.x, 0, this.a.terminal.z);
      this.group.add(m);
    }
    return m;
  }

  /** The runway, the taxiways, the apron, their paint and their lights. */
  private field(shadows: boolean, world: WorldId) {
    const { a, ground } = this, r = a.runway, L = Math.hypot(r.bx - r.ax, r.bz - r.az), ux = (r.bx - r.ax) / L, uz = (r.bz - r.az) / L;
    const b = new Buf(a.terminal.x, a.terminal.z), glow = new Buf(a.terminal.x, a.terminal.z);
    const at = (s: number, o: number, lift: number) => { const x = r.ax + ux * s - uz * o, z = r.az + uz * s + ux * o; return { x, y: ground(x, z) + lift, z }; };
    const strip = (s0: number, s1: number, o0: number, o1: number, c: [number, number, number], lift: number, step = 40) => {
      const n = Math.max(1, Math.ceil((s1 - s0) / step)), P = (o: number) => Array.from({ length: n + 1 }, (_, i) => at(s0 + ((s1 - s0) * i) / n, o, lift));
      b.strip(P(o0), P(o1), c);
    };
    // (its lawn stops at the ring road's west kerb: further east it covered the road)
    if (world === 'tenza') strip(-70, L + 70, -r.half - 60, -CITY_HALF - ROAD_HALF - r.ax, C.grass, 0.03, 200);
    strip(-30, L + 30, -r.half - 4, r.half + 4, C.apron, 0.07);
    strip(0, L, -r.half, r.half, C.tar, 0.1);
    for (const e of [0, 1]) {
      const S = (s: number) => (e ? L - s : s), seg = (s0: number, s1: number, o0: number, o1: number) => strip(Math.min(S(s0), S(s1)), Math.max(S(s0), S(s1)), o0, o1, C.white, 0.13);
      for (let k = 0; k < 6; k++) for (const s of [-1, 1]) seg(8, 38, s * (3 + k * 3), s * (4.7 + k * 3));
      for (const s of [-1, 1]) {
        seg(300, 350, s * 6, s * 13);
        for (let k = 0; k < 3; k++) seg(150, 172, s * (6 + k * 3), s * (7.8 + k * 3));
      }
    }
    for (let s = 80; s < L - 90; s += 60) strip(s, s + 32, -0.45, 0.45, C.white, 0.13);
    for (const s of [-1, 1]) strip(0, L, s * (r.half - 1.6), s * (r.half - 0.8), C.white, 0.13);
    for (let s = 0; s <= L; s += 60) for (const o of [-1, 1]) {
      const p = at(s, o * (r.half + 1.5), 0);
      glow.box(p.x, p.y + 0.15, p.z, 0.35, 0.4, 0.35, 0, s < 30 ? rgb(0x4dff88) : s > L - 330 ? rgb(0xffb43c) : rgb(0xfff1cf));
    }
    // the taxiways: grey, a yellow line in their middle, blue lights
    for (const t of a.taxi) {
      const n: XZ[] = t.p.map((p, i) => {
        const q = t.p[Math.max(0, i - 1)], w = t.p[Math.min(t.p.length - 1, i + 1)], l = Math.hypot(w.x - q.x, w.z - q.z) || 1;
        return { x: -(w.z - q.z) / l, z: (w.x - q.x) / l };
      });
      const line = (o: number, lift: number) => t.p.flatMap((p, i) => {
        const here = { x: p.x + n[i].x * o, z: p.z + n[i].z * o }, w = t.p[i + 1], out = [{ ...here, y: ground(here.x, here.z) + lift }];
        if (w) {
          const m = Math.floor(Math.hypot(w.x - p.x, w.z - p.z) / 40), e = { x: w.x + n[i + 1].x * o, z: w.z + n[i + 1].z * o };
          for (let k = 1; k <= m; k++) {
            const x = here.x + ((e.x - here.x) * k) / (m + 1), z = here.z + ((e.z - here.z) * k) / (m + 1);
            out.push({ x, z, y: ground(x, z) + lift });
          }
        }
        return out;
      });
      b.strip(line(-t.half, 0.08), line(t.half, 0.08), C.taxi);
      b.strip(line(-0.18, 0.14), line(0.18, 0.14), C.yellow);
      for (const s of [-1, 1]) line(s * (t.half + 0.6), 0).forEach((p) => glow.box(p.x, p.y + 0.1, p.z, 0.28, 0.35, 0.28, 0, rgb(0x3a7bff)));
    }
    // the apron
    const pts = a.apron.map((p) => new THREE.Vector2(p.x, p.z));
    for (const f of THREE.ShapeUtils.triangulateShape(pts, [])) {
      const [p, q, w] = f.map((i): [number, number, number] => [a.apron[i].x, ground(a.apron[i].x, a.apron[i].z) + 0.05, a.apron[i].z]);
      b.quad(p, q, w, w, C.apron);
    }
    for (const s of [a.stand, ...a.others]) {
      const f = { x: Math.sin(s.heading), z: Math.cos(s.heading) }, P = (k: number, o: number) => { const x = s.x + f.x * k + f.z * o, z = s.z + f.z * k - f.x * o; return { x, z, y: ground(x, z) + 0.1 }; };
      b.strip([P(-26, -0.15), P(18, -0.15)], [P(-26, 0.15), P(18, 0.15)], C.yellow);
      b.strip([P(17.6, -2), P(18, -2)], [P(17.6, 2), P(18, 2)], C.yellow);
    }
    const m = this.put(b, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }), shadows);
    if (m) m.castShadow = false;
    this.put(glow, this.lights);
  }

  private terminal(shadows: boolean, world: WorldId) {
    const { a, ground } = this, T = a.terminal, b = new Buf(T.x, T.z), glow = new Buf(T.x, T.z), y0 = world === 'tenza' ? 0.3 : ground(a.door.x, a.door.z), yde = world === 'yaounde';
    const wall = yde ? C.cream : C.wall, base = Math.min(...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, k]) => { const p = fromTerminal(a, (i * T.w) / 2, (k * T.d) / 2); return ground(p.x, p.z); }), y0) - 0.6;
    const box = (side: number, out: number, y: number, w: number, h: number, d: number, c: [number, number, number], top = c, B = b) => { const p = fromTerminal(a, side, out); B.box(p.x, y, p.z, w, h, d, T.heading, c, top); };
    box(0, 0, base, T.w, T.h + y0 - base, T.d, wall, C.roof);
    // glass on both long faces, its frames, the wide roof
    for (const s of [1, -1]) {
      const o = s * (T.d / 2 + 0.05);
      box(0, o, y0 + 0.4, T.w - 3, T.h - 2.4, 0.12, C.glass);
      for (let k = -T.w / 2 + 1.5; k <= T.w / 2 - 1.4; k += (T.w - 3) / Math.round(T.w / 4)) box(k, o + s * 0.1, y0 + 0.3, 0.2, T.h - 2.2, 0.16, C.frame);
      for (const h of [3.4, 6.2]) box(0, o + s * 0.1, y0 + h, T.w - 3, 0.18, 0.14, C.frame);
    }
    box(0, 0.8, y0 + T.h, T.w + 3, 0.7, T.d + 5, C.wall, C.roof);
    box(0, 0.8 + (T.d + 5) / 2, y0 + T.h + 0.08, T.w + 3, 0.5, 0.12, C.cyan);
    // the doors, their canopy on posts (high: the camera goes under it), the kerb
    const f = T.d / 2;
    for (const k of [-1.7, 0, 1.7]) box(k, f + 0.22, y0, 1.5, 2.7, 0.1, C.glassLit, C.glassLit, glow);
    box(0, f + 0.24, y0 + 2.75, 6.4, 0.5, 0.16, C.dark);
    box(0, f + 2.6, y0 + 6, Math.min(24, T.w - 8), 0.3, 5, C.wall, C.roof);
    for (const k of [-1, 1]) for (const q of [0.42, 0.16]) box(k * Math.min(24, T.w - 8) * q, f + 4.6, y0 - 0.4, 0.28, 6.4, 0.28, C.post);
    // (Yaoundé: a paved forecourt over the earth, up to the street)
    if (yde) {
      const slab = (side: number, out: number, lift: number) => { const p = fromTerminal(a, side, out); return { ...p, y: ground(p.x, p.z) + lift }; };
      for (let o = f - 0.5; o < f + 5.4; o += 2) for (let k = -30; k < 30; k += 5) {
        const [p, q, r, v] = [slab(k, o, 0.07), slab(k + 5, o, 0.07), slab(k + 5, o + 2, 0.07), slab(k, o + 2, 0.07)].map((c): [number, number, number] => [c.x, c.y, c.z]);
        b.quad(p, q, r, v, (Math.round(k / 5) + Math.round(o / 2)) % 2 ? C.pave : C.apron);
      }
    }
    // the tower
    const t = a.tower, ty = ground(t.x, t.z), H = yde ? 19 : 24;
    b.box(t.x, ty - 0.5, t.z, 3.4, H, 3.4, T.heading, wall);
    b.box(t.x, ty + H - 0.5, t.z, 6.4, 0.5, 6.4, T.heading, C.frame);
    b.box(t.x, ty + H, t.z, 5.6, 2.6, 5.6, T.heading, C.glass);
    b.box(t.x, ty + H + 2.6, t.z, 6.6, 0.5, 6.6, T.heading, C.wall, C.roof);
    b.box(t.x, ty + H + 3.1, t.z, 0.2, 4, 0.2, 0, C.post);
    glow.box(t.x, ty + H + 7, t.z, 0.4, 0.4, 0.4, 0, rgb(0xff3b30));
    if (!yde) {
      // over the ring road to the pier, where the planes are
      b.box(-608.5, 5.4, 30, 43, 3.4, 5, 0, C.wall, C.roof);
      for (const s of [-1, 1]) b.box(-608.5, 6.2, 30 + s * 2.52, 42, 1.7, 0.1, 0, C.glass);
      for (const x of [-590, -621]) b.box(x, 0, 30, 0.9, 5.4, 3.4, 0, C.post);
      b.box(-642, 0, 30, 15, 8.4, 132, 0, C.wall, C.roof);
      for (const s of [-1, 1]) b.box(-642 + s * 7.55, 3.6, 30, 0.1, 3.4, 128, 0, C.glass);
      for (let z = -32; z <= 92; z += 6) b.box(-649.7, 3.5, z, 0.2, 3.6, 0.2, 0, C.frame);
      b.box(-642, 8.4, 30, 17, 0.4, 134, 0, C.cyan, C.roof);
      for (const s of [a.stand, ...a.others]) if (s !== a.stand) b.box(s.x + 15, 3.4, s.z - 6.2, 12, 2.6, 2.6, 0.32, C.frame, C.roof);
    } else {
      // benches and flower tubs in front
      for (const k of [-26, -18, 18, 26]) box(k, f + 1.4, y0 - 0.1, 2.2, 0.5, 0.6, C.wood);
    }
    const m = this.put(b, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.05 }), shadows);
    if (m) m.castShadow = shadows;
    this.put(glow, this.lights);
    // the name, over the doors (and on the side of the planes)
    for (const s of [1, -1]) {
      const tex = createLabelTexture(`✈ ${a.name}`, yde ? 'YDE · Cameroun' : 'TNZ · TENZA AIR', '#38bdf8', 1024, 200);
      const p = fromTerminal(a, 0, s * (T.d / 2 + 2.4) + 0.8), w = Math.min(26, T.w - 6);
      const label = new THREE.Mesh(new THREE.PlaneGeometry(w, (w * 200) / 1024), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }));
      label.position.set(p.x, y0 + T.h + 0.8 + (w * 100) / 1024, p.z);
      label.rotation.y = T.heading + (s > 0 ? 0 : Math.PI);
      this.group.add(label);
    }
  }

  /** `flying`: the player's own trip has the runway. */
  update(dt: number, night: number, flying: boolean) {
    const k = 0.35 + 0.65 * Math.min(1, night * 1.5);
    this.lights.color.setScalar(k);
    this.parked.forEach((p, i) => p.set(true, i === 0, night > 0.4));
    this.parked[0].group.visible = !flying;
    if (flying) {
      this.trip = null;
      this.visitor.group.visible = false;
      return;
    }
    if (!this.trip) {
      this.wait -= dt;
      if (this.wait > 0) return;
      this.wait = EVERY;
      this.out = !this.out;
      const w = this.a.world, o = w === 'tenza' ? 'yaounde' : 'tenza';
      this.trip = this.out ? new Flight(w, o, this.ground) : new Flight(o, w, this.ground);
      this.trip.phase = this.out ? 'takeoff' : 'down1';
    }
    this.trip.update(dt, false);
    const p = this.trip.phase === 'away' ? null : this.trip.plane();
    this.visitor.group.visible = p !== null;
    if (!p) {
      this.trip = null;
      return;
    }
    this.visitor.place(p.x, p.y + 0.1, p.z, p.heading, p.pitch);
    this.visitor.set(p.gear, false, true);
  }
}
