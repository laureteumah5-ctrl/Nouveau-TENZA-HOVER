// The people of Les Érables (pure: no three.js). Residents walk along the
// pavements — some with their dog —, children run round the playground,
// gardeners water their front garden. They are drawn by the pedestrians'
// renderer (people) and by the neighbourhood's builder (dogs, water).
// In the evening the children and the gardeners have gone in.
import { ERABLES, ER_EDGES, ER_JUNCTIONS, ER_KERB, erablesDistance, onStreet } from '../../data/erables';
import { FACING_DIR, HOUSES, PLAYGROUND, inBuilding } from '../../data/erablesLots';
import { POND_RING } from '../../data/pondPark';

export interface LocalPerson {
  id: number;
  /** World position and heading. */
  x: number;
  y: number;
  z: number;
  heading: number;
  /** Walking cycle (rad), jogging or walking, moving or standing. */
  phase: number;
  jog: boolean;
  moving: boolean;
  /** What they are doing (the label over them, as over the city's people). */
  role?: 'walker' | 'kid' | 'gardener' | 'driver' | 'officer' | 'clerk' | 'metro' | 'metroRide' | 'metroOut';
  /** A driver filling up: the arm reaching to the car (GasLife). */
  reach?: boolean;
  /** An officer filling up: where the nozzle is held (world). */
  grip?: { x: number; y: number; z: number };
  /** Drawn elsewhere (Agent Lucas, by OfficerModel): not by the people's renderer. */
  hidden?: boolean;
}
export interface LocalDog { x: number; y: number; z: number; heading: number; phase: number }
export interface WaterJet { x: number; y: number; z: number; heading: number }

interface Walker { p: LocalPerson; path: { x: number; z: number }[]; i: number; t: number; dir: 1 | -1; speed: number; wait: number; dog: LocalDog | null }
interface Kid { p: LocalPerson; r: number; a: number; w: number; cx: number; cz: number }
interface Gardener { p: LocalPerson; base: number; jet: WaterJet }

const hash = (a: number, b: number) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** Pavement lines: along each street, one on each side, between its junctions (local points). */
export function pavementPaths(): { x: number; z: number }[][] {
  const out: { x: number; z: number }[][] = [];
  for (const e of ER_EDGES) {
    const A = ER_JUNCTIONS.find((j) => j.id === e.a)!, B = ER_JUNCTIONS.find((j) => j.id === e.b)!;
    for (const side of [1, -1]) {
      const line: { x: number; z: number }[] = [];
      let acc = 0;
      const total = e.pts.reduce((s, p, i) => (i ? s + Math.hypot(p.x - e.pts[i - 1].x, p.z - e.pts[i - 1].z) : 0), 0);
      for (let i = 1; i < e.pts.length; i++) {
        const a = e.pts[i - 1], b = e.pts[i];
        const l = Math.hypot(b.x - a.x, b.z - a.z) || 1, o = side * (e.half + 1);
        for (let d = 0; d <= l; d += 2) {
          const along = acc + d;
          if (along < A.box + 3 || along > total - B.box - 3) continue;
          const x = a.x + ((b.x - a.x) * d) / l - ((b.z - a.z) / l) * o, z = a.z + ((b.z - a.z) * d) / l + ((b.x - a.x) / l) * o;
          if (!onStreet(x, z, 0.3) && !inBuilding(x, z, 0.5)) line.push({ x, z });
        }
        acc += l;
      }
      if (line.length > 6) out.push(line);
    }
  }
  return out;
}

export class ErablesLife {
  people: LocalPerson[] = [];
  dogs: LocalDog[] = [];
  jets: WaterJet[] = [];
  private walkers: Walker[] = [];
  private kids: Kid[] = [];
  private gardeners: Gardener[] = [];
  private active = false;

  constructor(seed = 1) {
    const paths = pavementPaths();
    let id = 9000;
    for (let i = 0; i < 16; i++) {
      const path = paths[Math.floor(hash(i, seed) * paths.length)];
      const k = Math.floor(hash(i, seed + 1) * (path.length - 1));
      const p: LocalPerson = { id: id++, x: 0, y: ER_KERB, z: 0, heading: 0, phase: hash(i, 3) * 6, jog: false, moving: true, role: 'walker' };
      const dog = i % 4 === 0 ? { x: 0, y: ER_KERB, z: 0, heading: 0, phase: 0 } : null;
      // (everyone at their own pace: 3.4 to 5.6 km/h)
      this.walkers.push({ p, path, i: k, t: 0, dir: hash(i, seed + 2) < 0.5 ? 1 : -1, speed: 0.95 + hash(i, seed + 4) * 0.6, wait: 0, dog });
    }
    // people strolling round the pond (one with a dog), for as long as they like
    const ring = [...POND_RING, POND_RING[0]];
    for (let i = 0; i < 4; i++) {
      const p: LocalPerson = { id: id++, x: 0, y: ER_KERB, z: 0, heading: 0, phase: hash(i, 13) * 6, jog: false, moving: true, role: 'walker' };
      this.walkers.push({ p, path: ring, i: i * 12, t: 0, dir: i % 2 ? 1 : -1, speed: 0.9 + hash(i, seed + 14) * 0.4, wait: 0, dog: i === 1 ? { x: 0, y: ER_KERB, z: 0, heading: 0, phase: 0 } : null });
    }
    for (let i = 0; i < 4; i++) {
      const p: LocalPerson = { id: id++, x: 0, y: ER_KERB, z: 0, heading: 0, phase: 0, jog: true, moving: true, role: 'kid' };
      this.kids.push({ p, r: 4.5 + i * 1.3, a: i * 1.7, w: (i % 2 ? -1 : 1) * (0.45 - i * 0.05), cx: PLAYGROUND.x + (i % 2 ? 2 : -3), cz: PLAYGROUND.z - 4 + (i > 1 ? 3 : 0) });
    }
    for (const h of HOUSES.filter((q) => q.flowers).filter((_, i) => i % 5 === 0).slice(0, 6)) {
      const f = FACING_DIR[h.facing], l = { x: f.z, z: -f.x };
      const x = h.x + f.x * (h.d / 2 + 3) - l.x * h.garageSide * 2.2, z = h.z + f.z * (h.d / 2 + 3) - l.z * h.garageSide * 2.2;
      const base = Math.atan2(-f.x, -f.z) + 0.5 * h.garageSide;
      const p: LocalPerson = { id: id++, x: x + ERABLES.x, y: ER_KERB, z: z + ERABLES.z, heading: base, phase: 0, jog: false, moving: false, role: 'gardener' };
      this.gardeners.push({ p, base, jet: { x: 0, y: ER_KERB + 1.05, z: 0, heading: base } });
    }
    for (const w of this.walkers) this.place(w);
  }

  private place(w: Walker) {
    const a = w.path[w.i], b = w.path[Math.max(0, Math.min(w.path.length - 1, w.i + w.dir))];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    w.p.x = a.x + (b.x - a.x) * w.t + ERABLES.x;
    w.p.z = a.z + (b.z - a.z) * w.t + ERABLES.z;
    if (w.wait <= 0) w.p.heading = Math.atan2(b.x - a.x, b.z - a.z);
    if (w.dog) {
      // the dog trots a step ahead, on the side away from the road
      const fx = Math.sin(w.p.heading), fz = Math.cos(w.p.heading);
      w.dog.x = w.p.x + fx * 1.1 + fz * 0.5;
      w.dog.z = w.p.z + fz * 1.1 - fx * 0.5;
      w.dog.heading = w.p.heading;
    }
    void l;
  }

  /** `night` 0 … 1; (px, pz): the player (nobody is moved when far from the neighbourhood). */
  update(dt: number, time: number, px: number, pz: number, night: number) {
    this.active = erablesDistance(px, pz) < 420;
    this.people.length = this.dogs.length = this.jets.length = 0;
    if (!this.active) return;
    const evening = night > 0.55;
    this.walkers.forEach((w, k) => {
      if (evening && k % 3 !== 0) return; // most have gone home
      if (w.wait > 0) {
        w.wait -= dt;
        w.p.moving = false;
      } else {
        // steps aside for nobody, but stops for the player right in front
        const dx = px - w.p.x, dz = pz - w.p.z;
        const ahead = dx * Math.sin(w.p.heading) + dz * Math.cos(w.p.heading);
        const blocked = ahead > 0 && ahead < 1.6 && Math.hypot(dx, dz) < 1.8;
        w.p.moving = !blocked;
        if (!blocked) {
          const a = w.path[w.i], b = w.path[w.i + w.dir];
          if (!b && w.path[0] === w.path[w.path.length - 1]) {
            w.i = w.dir > 0 ? 0 : w.path.length - 1; // all the way round: once more
          } else if (!b) {
            w.dir = (w.dir * -1) as 1 | -1;
            w.wait = 1 + hash(k, time) * 3;
          } else {
            const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
            w.t += (w.speed * dt) / l;
            w.p.phase += w.speed * dt * 2.2;
            if (w.dog) w.dog.phase += w.speed * dt * 9;
            if (w.t >= 1) {
              w.t -= 1;
              w.i += w.dir;
            }
          }
        }
      }
      if (w.path[w.i + w.dir]) this.place(w);
      this.people.push(w.p);
      if (w.dog) this.dogs.push(w.dog);
    });
    if (evening) return;
    for (const k of this.kids) {
      k.a += k.w * dt;
      // (now and then they turn round and run the other way)
      if (Math.sin(time * 0.31 + k.r) > 0.985) k.w = -k.w;
      k.p.x = k.cx + Math.cos(k.a) * k.r + ERABLES.x;
      k.p.z = k.cz + Math.sin(k.a) * k.r + ERABLES.z;
      k.p.heading = Math.atan2(-Math.sin(k.a) * Math.sign(k.w), Math.cos(k.a) * Math.sign(k.w));
      k.p.phase += Math.abs(k.w) * k.r * dt * 2.6;
      this.people.push(k.p);
    }
    for (const g of this.gardeners) {
      g.p.heading = g.base + Math.sin(time * 0.5 + g.base * 3) * 0.6;
      g.jet.x = g.p.x + Math.sin(g.p.heading) * 0.45;
      g.jet.z = g.p.z + Math.cos(g.p.heading) * 0.45;
      g.jet.heading = g.p.heading;
      this.people.push(g.p);
      this.jets.push(g.jet);
    }
  }
}
