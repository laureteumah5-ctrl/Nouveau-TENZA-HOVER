// NPC hoverboarders on the Route du Mont Givré: they ride up and down the
// mountain road on its paved shoulder (beside the cars' lane), slow down in
// the hairpins and on the snow, get white with snow up high (and brown in the
// muddy patches lower down), and now and then stop at a wash station to clean
// their board. The same riders in the Quartier des Cèdres: along the kerb of
// its streets, stopping at the STOP signs, and into a bay of its self-service
// washes. Simple instanced figures (a board, a crouched rider), only near the player.
import type { Tread } from './GroundPhysics';
import * as THREE from 'three';
import { NET_LINKS, linkPoint, linksFrom, nearestOnNet, type NetLink } from './OuterNet';
import { MT_HALF, MT_START, WASH_BAY_OFF, WASH_STATIONS, mtProject, mudAt, onMountain, roadSnowAt, type WashStation } from '../../data/mountain';
import { getGroundHeight } from '../../data/world';
import { bendSpeed } from './NpcSpeeds';
import { HURRY_KMH, HURRY_SEC, RIDER_HEAR_RANGE } from './PedestrianSystem';
import { insideResidential } from '../../data/residential';
import { RES_WASH_DRIVES, RES_WASH_LANE_Z, RES_WASH_RIDER_Z, riderTurnX, riderWashIn, riderWashOut, type WashDrive } from '../../data/washDrive';
import { advanceRun, runDistTo, runLeft, runPose, startRun, type PathRun } from './PathRun';

/** How far right of the centre line they ride: on the paved shoulder, clear of the cars. */
export const RIDER_OFF = MT_HALF + 0.75;
const MAX = 8;
const DRAW = 320;
/** Riders round the player in the Quartier des Cèdres; how far right of their lane's middle they ride (beside the kerb). */
const RES_RIDERS = 5;
const RES_OFF = RES_WASH_LANE_Z - RES_WASH_RIDER_Z;

interface Rider {
  id: number;
  deckColor: THREE.Color;
  link: NetLink;
  along: number;
  speed: number;
  cruise: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  pitch: number;
  /** Jacket and board colours. */
  jacket: THREE.Color;
  led: THREE.Color;
  snow: number;
  dirt: number;
  appear: number;
  vanish: number;
  wash?: { st: WashStation; at: number; phase: 'in' | 'wash' | 'out'; k: number; t: number };
  washed: Set<string>;
  /** At a wash of the Quartier des Cèdres: on its way to a bay ('ride'), in, washing, out. */
  bay?: { st: WashDrive; bay: number; at: number; phase: 'ride' | 'in' | 'wash' | 'out'; run?: PathRun; hold: number; go?: boolean; t: number; held: number };
  /** The lane after this one; seconds stood at its STOP sign. */
  next?: NetLink;
  stopT: number;
  sway: number;
  /** Honked at from behind: seconds since they started to hurry. */
  hurryT?: number;
}

const JACKETS = [0xef4444, 0x2563eb, 0x16a34a, 0xf59e0b, 0x7c3aed, 0x0ea5e9, 0xf8fafc, 0x111827, 0xdb2777];
const LEDS = [0x22d3ee, 0xa855f7, 0x22c55e, 0xf97316, 0xef4444, 0x38bdf8];

export class MountainRiders {
  readonly group = new THREE.Group();
  private riders: Rider[] = [];
  private snowCap: THREE.InstancedMesh;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private sv = new THREE.Vector3();
  /** Snow falling now (0 … 1). */
  snowFalling = 0;
  /** How many riders there are (tests, debug). */
  get count(): number {
    return this.riders.length;
  }

  constructor(scene: THREE.Scene, shadows: boolean) {
    this.group.name = 'mountain-riders';
    scene.add(this.group);
    const mk = (g: THREE.BufferGeometry, mat: THREE.Material, cast: boolean) => {
      const im = new THREE.InstancedMesh(g, mat, MAX);
      im.count = 0;
      im.frustumCulled = false;
      im.castShadow = cast && shadows;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(im);
      return im;
    };
    this.snowCap = mk(new THREE.BoxGeometry(0.85, 1, 1.9).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0xf8fbff, roughness: 0.95 }), false);
  }

  /** Wash stations' bays along the lane going up (found once). */
  private spots: Map<string, number> | null = null;
  private upLink(): NetLink | undefined {
    return NET_LINKS.find((l) => l.zone === 'mountain' && l.kind === 'lane' && l.len > 1000 && Math.hypot(l.pts[0].x - getStartX(), l.pts[0].z - getStartZ()) < 50);
  }
  private washSpots(): Map<string, number> {
    if (this.spots) return this.spots;
    const m = new Map<string, number>();
    const up = this.upLink();
    if (up) for (const w of WASH_STATIONS) {
      if (w.summit) continue;
      const h = nearestOnNet(w.x, w.z, { reach: 40, filter: (l) => l === up });
      if (h) m.set(w.id, h.along);
    }
    this.spots = m;
    return m;
  }
  /** Riders at a wash station's bay right now. */
  washBusy(): Set<string> {
    const out = new Set<string>();
    for (const r of this.riders) {
      if (r.wash?.phase === 'wash') out.add(r.wash.st.id);
      if (r.bay?.phase === 'wash') out.add(r.bay.st.bays[r.bay.bay].id);
    }
    return out;
  }
  /** One of them is in this wash bay, or on their way to it. */
  bayTaken(bay: string): boolean {
    return this.riders.some((r) => r.bay && r.bay.st.bays[r.bay.bay].id === bay);
  }
  /** Those of the Quartier des Cèdres, as the traffic sees them. */
  moving(): { x: number; z: number; heading: number; speed: number }[] {
    return this.riders.filter((r) => r.link.zone === 'res' && r.vanish <= 0).map((r) => ({ x: r.x, z: r.z, heading: r.heading, speed: r.speed }));
  }
  /** Where their boards go over the ground near a point (tracks in the snow). */
  treads(x: number, z: number, r: number): Tread[] {
    const out: Tread[] = [];
    this.riders.forEach((o, i) => {
      if (o.vanish <= 0 && Math.abs(o.x - x) < r && Math.abs(o.z - z) < r) out.push({ key: `m${i}`, kind: 'board', x: o.x, z: o.z, y: o.y, heading: o.heading, speed: o.speed });
    });
    return out;
  }
  private bayQuery: (bay: string) => boolean = () => false;
  private carsNear: () => { x: number; z: number; heading: number; speed: number }[] = () => [];
  /** The bays with a car in them or coming to them; the cars around. */
  setSources(bay: (bay: string) => boolean, cars: () => { x: number; z: number; heading: number; speed: number }[]) {
    this.bayQuery = bay;
    this.carsNear = cars;
  }

  /** Each wash of the district: the avenue's lane in front of it (going west), where along it a rider turns in for a bay. */
  private resWashes: { st: WashDrive; link: NetLink; at: number[] }[] | null = null;
  private resWashSpots() {
    return (this.resWashes ??= RES_WASH_DRIVES.flatMap((st) => {
      const h = nearestOnNet(st.x, st.z + RES_WASH_LANE_Z, { reach: 3, filter: (l) => l.zone === 'res' && l.kind === 'lane' && l.pts[l.pts.length - 1].x < l.pts[0].x });
      return h ? [{ st, link: h.link, at: st.bays.map((_, i) => h.link.pts[0].x - (st.x + riderTurnX(i))) }] : [];
    }));
  }

  /** A rider in a street of the Quartier des Cèdres round the player: near a wash, most of them set off for it. */
  private spawnRes(px: number, pz: number) {
    const lanes = NET_LINKS.filter((l) => {
      if (l.zone !== 'res' || l.kind !== 'lane' || l.len < 30) return false;
      const a = l.pts[0], b = l.pts[l.pts.length - 1];
      return Math.min(a.x, b.x) - 200 < px && Math.max(a.x, b.x) + 200 > px && Math.min(a.z, b.z) - 200 < pz && Math.max(a.z, b.z) + 200 > pz;
    });
    if (!lanes.length) return;
    const link = lanes[Math.floor(Math.random() * lanes.length)];
    const q = nearestOnNet(px, pz, { reach: 220, filter: (l) => l === link });
    if (!q) return;
    const along = q.along + (Math.random() - 0.5) * 360;
    if (along < 4 || along > link.len - 8) return;
    const p = linkPoint(link, along), d = Math.hypot(p.x - px, p.z - pz);
    if (d < 45 || d > 260 || this.riders.some((r) => Math.hypot(r.x - p.x, r.z - p.z) < 25)) return;
    const cruise = 5.5 + Math.random() * 4;
    this.riders.push({
      id: nextId++, deckColor: new THREE.Color(), link, along, speed: cruise * 0.8, cruise, x: p.x - p.dz * RES_OFF, y: 0, z: p.z + p.dx * RES_OFF,
      heading: Math.atan2(p.dx, p.dz), pitch: 0,
      jacket: new THREE.Color(JACKETS[Math.floor(Math.random() * JACKETS.length)]),
      led: new THREE.Color(LEDS[Math.floor(Math.random() * LEDS.length)]),
      snow: 0, dirt: Math.random() * 0.8, appear: 0, vanish: 0, washed: new Set(), stopT: 0, sway: Math.random() * 6,
    });
  }

  /** The way on at the end of a lane: straight on or a turn, by a wash if the board is dirty; never back but at a dead end. */
  private nextRes(r: Rider): NetLink | undefined {
    const outs = linksFrom(r.link.to).filter((l) => l.zone === 'res');
    const w = outs.map((l) => {
      if (l.turn === 'uturn') return outs.length > 1 ? 0.02 : 1;
      const st = linksFrom(l.to).map((o) => this.resWashSpots().find((s) => s.link === o)).find(Boolean);
      return (l.turn ? 2 : 3) * (st && !r.washed.has(st.st.id) ? 6 : 1);
    });
    let k = Math.random() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < outs.length; i++) if ((k -= w[i]) <= 0) return outs[i];
    return outs[outs.length - 1];
  }

  /** A horn at (x, z): the riders just ahead of it hurry a little, then ease off. Returns how many. */
  hearHorn(x: number, z: number): number {
    let n = 0;
    for (const r of this.riders) {
      const dx = r.x - x, dz = r.z - z, fx = Math.sin(r.heading), fz = Math.cos(r.heading);
      if (r.hurryT !== undefined || r.wash || (r.bay && r.bay.phase !== 'ride') || Math.hypot(dx, dz) > RIDER_HEAR_RANGE) continue;
      if (dx * fx + dz * fz < 0.5 || Math.abs(-dx * fz + dz * fx) > 2.4) continue;
      r.hurryT = 0;
      n++;
    }
    return n;
  }

  /** Their speed on a clear road: their own, more while they hurry, a little less just after. */
  private wanted(r: Rider, dt: number): number {
    if (r.hurryT === undefined) return r.cruise;
    r.hurryT += dt;
    if (r.hurryT < HURRY_SEC) return r.cruise + HURRY_KMH / 3.6;
    if (r.hurryT < HURRY_SEC + 2.5) return r.cruise * 0.8;
    r.hurryT = undefined;
    return r.cruise;
  }

  /** Slower behind (or stopped by) whatever is just ahead: the player, a car, another rider. */
  private behind(r: Rider, target: number, player: { x: number; z: number }, reach = 9): number {
    const fx = Math.sin(r.heading), fz = Math.cos(r.heading);
    const look = (x: number, z: number, v: number, half: number, lat: number) => {
      const dx = x - r.x, dz = z - r.z, a = dx * fx + dz * fz - half;
      if (a <= -half || a > reach || Math.abs(-dx * fz + dz * fx) > lat) return;
      target = Math.min(target, Math.max(0, v + (a - 1.8) * 0.7));
    };
    look(player.x, player.z, 0, 0.5, 0.9);
    for (const c of this.carsNear()) if (Math.abs(c.x - r.x) < 16 && Math.abs(c.z - r.z) < 16) look(c.x, c.z, c.speed * Math.max(0, Math.cos(c.heading - r.heading)), 2.3, 1.3);
    for (const o of this.riders) if (o !== r) look(o.x, o.z, o.speed * Math.max(0, Math.cos(o.heading - r.heading)), 0.8, 0.7);
    return target;
  }

  /** In the streets of the Quartier des Cèdres. */
  private rideRes(r: Rider, dt: number, player: { x: number; z: number }) {
    const B = r.bay;
    if (B && B.phase !== 'ride') {
      this.atBay(r, B, dt, player);
      return;
    }
    r.next ??= this.nextRes(r);
    const want = this.wanted(r, dt);
    let target = r.link.turn ? Math.min(want, 4.5) : want;
    const left = r.link.len - r.along;
    if (r.next?.turn) target = Math.min(target, 4 + left * 0.35);
    if (r.next?.stop && r.link.kind === 'lane') {
      // (a moment at the STOP sign, until no car is in the crossing)
      const c = r.next.stop;
      if (r.stopT < 1 || (r.stopT < 12 && this.carsNear().some((v) => v.speed > 1 && Math.hypot(v.x - c.x, v.z - c.z) < 22 && (c.x - v.x) * Math.sin(v.heading) + (c.z - v.z) * Math.cos(v.heading) > -4))) {
        target = Math.min(target, Math.max(0, (left - 1.2) * 0.6));
        if (left < 2.2 && r.speed < 0.6) r.stopT += dt;
      }
    }
    // a dirty board: into a free bay of the wash it comes by
    const w = this.resWashSpots().find((s) => s.link === r.link);
    if (w && !B && !r.washed.has(w.st.id) && w.at[2] - r.along < 28) {
      r.washed.add(w.st.id);
      const free = w.at.map((_, i) => i).filter((i) => {
        const b = w.st.bays[i];
        return w.at[i] - r.along > 2 + Math.max(0, r.speed - 3) * 1.5 && !this.bayTaken(b.id) && !this.bayQuery(b.id) && Math.hypot(player.x - b.x, player.z - b.z) > 4;
      });
      if (free.length && Math.random() < 0.35 + 0.6 * Math.max(r.snow, r.dirt)) {
        const bay = free[Math.floor(Math.random() * free.length)];
        r.bay = { st: w.st, bay, at: w.at[bay], phase: 'ride', hold: 0, t: 0, held: 0 };
      }
    }
    if (r.bay) {
      const d = r.bay.at - r.along;
      if (d <= 0.1) {
        r.bay.run = startRun([{ x: r.x, z: r.z }, ...riderWashIn(r.bay.st, r.bay.bay).slice(1)]);
        r.bay.phase = 'in';
        return;
      }
      target = Math.min(target, Math.sqrt(9 + 3 * d));
    }
    target = this.behind(r, target, player);
    r.speed += (target - r.speed) * Math.min(1, dt * (target < r.speed ? 3 : 0.9));
    r.along += Math.max(0, r.speed) * dt;
    while (r.along >= r.link.len) {
      const next = r.next ?? this.nextRes(r);
      if (!next) {
        r.vanish = 0.01;
        r.along = r.link.len;
        break;
      }
      r.along -= r.link.len;
      r.link = next;
      r.next = undefined;
      r.stopT = 0;
    }
    const p = linkPoint(r.link, r.along);
    r.x = p.x - p.dz * RES_OFF;
    r.z = p.z + p.dx * RES_OFF;
    r.heading = Math.atan2(p.dx, p.dz);
    r.y = getGroundHeight(r.x, r.z);
  }

  /** Off the avenue: into the bay, washing, round the back and beside the avenue again. */
  private atBay(r: Rider, B: NonNullable<Rider['bay']>, dt: number, player: { x: number; z: number }) {
    if (B.phase === 'wash') {
      r.speed = 0;
      B.t -= dt;
      r.snow = Math.max(0, r.snow - dt * 0.2);
      r.dirt = Math.max(0, r.dirt - dt * 0.2);
      if (B.t > 0) return;
      const out = riderWashOut(B.st, B.bay);
      B.run = startRun([{ x: r.x, z: r.z }, ...out.pts.slice(1)]);
      B.hold = out.hold;
      B.phase = 'out';
    }
    const run = B.run!;
    let target = Math.min(3.2, B.phase === 'in' ? 0.6 + runLeft(run) * 0.7 : 3.2);
    if (B.phase === 'out' && !B.go) {
      const d = runDistTo(run, B.hold), end = run.pts[run.pts.length - 1];
      // (nothing coming along the kerb where they come out)
      if (d < 3) B.go = ![...this.carsNear(), ...this.moving(), { ...player, heading: 0, speed: 0 }].some((c) => Math.abs(c.z - end.z) < 2.6 && Math.hypot(c.x - r.x, c.z - r.z) > 0.1 && c.x - end.x > -5 && c.x - end.x < 14 + c.speed * 3);
      if (!B.go) target = Math.min(target, Math.max(0, (d - 0.3) * 0.8));
    }
    const free = this.behind(r, target, player, 3.5);
    B.held = free < 0.2 && target > 0.5 ? B.held + dt : 0;
    target = B.held > 6 ? 0.8 : free;
    r.speed += (target - r.speed) * Math.min(1, dt * 3);
    const done = advanceRun(run, Math.max(0, r.speed) * dt);
    const q = runPose(run);
    r.x = q.x;
    r.z = q.z;
    const dh = Math.atan2(Math.sin(q.heading - r.heading), Math.cos(q.heading - r.heading));
    r.heading += dh * Math.min(1, dt * 7);
    r.y += (getGroundHeight(r.x, r.z) - r.y) * Math.min(1, dt * 8);
    if (!done) return;
    if (B.phase === 'in') {
      r.heading = Math.PI;
      B.phase = 'wash';
      B.t = 7 + Math.random() * 6;
      return;
    }
    const w = this.resWashSpots().find((s) => s.st === B.st)!;
    r.bay = undefined;
    r.link = w.link;
    r.next = undefined;
    r.along = w.link.pts[0].x - r.x;
    r.stopT = 0;
  }

  private spawn(px: number, pz: number) {
    const lanes = NET_LINKS.filter((l) => l.zone === 'mountain' && l.kind === 'lane' && l.len > 1000);
    if (!lanes.length) return;
    const link = lanes[Math.floor(Math.random() * lanes.length)];
    const q = nearestOnNet(px, pz, { reach: 60, filter: (l) => l === link });
    if (!q) return;
    const along = Math.max(10, Math.min(link.len - 10, q.along + (Math.random() < 0.5 ? -1 : 1) * (90 + Math.random() * 110)));
    const p = linkPoint(link, along);
    if (this.riders.some((r) => Math.hypot(r.x - p.x, r.z - p.z) < 20)) return;
    const y = getGroundHeight(p.x, p.z);
    const cruise = 5 + Math.random() * 6;
    this.riders.push({
      id: nextId++, deckColor: new THREE.Color(),
      link, along, speed: cruise * 0.8, cruise, x: p.x, y, z: p.z, heading: Math.atan2(p.dx, p.dz), pitch: 0,
      jacket: new THREE.Color(JACKETS[Math.floor(Math.random() * JACKETS.length)]),
      led: new THREE.Color(LEDS[Math.floor(Math.random() * LEDS.length)]),
      snow: roadSnowAt(y) * Math.random() * 0.8, dirt: Math.random() * 0.3, appear: 0, vanish: 0, washed: new Set(), stopT: 0, sway: Math.random() * 6,
    });
  }

  update(dt: number, time: number, player: { x: number; z: number }, enabled: boolean) {
    const res = enabled && insideResidential(player.x, player.z, 100);
    if (res && this.riders.length < RES_RIDERS && Math.random() < dt * (this.riders.length < 3 ? 2 : 0.4)) this.spawnRes(player.x, player.z);
    const near = enabled && !res && onMountain(player.x, player.z, 250);
    if (near && this.riders.length < MAX && Math.random() < dt * (this.riders.length < 3 ? 2 : 0.5)) this.spawn(player.x, player.z);
    for (const r of this.riders) {
      if (r.appear < 1) r.appear = Math.min(1, r.appear + dt * 1.5);
      if (Math.hypot(r.x - player.x, r.z - player.z) > DRAW || !(r.link.zone === 'res' ? res : near)) r.vanish = Math.max(r.vanish, 0.01);
      if (r.vanish > 0) {
        r.vanish += dt * 1.5;
        continue;
      }
      if (r.link.zone === 'res') {
        this.rideRes(r, dt, player);
        if (r.bay?.phase !== 'wash') r.snow = Math.min(1, r.snow + (dt * this.snowFalling) / 140);
        continue;
      }
      this.ride(r, dt);
      // snow from the sky and from the snowy road, mud lower down
      const snowRoad = roadSnowAt(r.y);
      const h = mtProject(r.x, r.z, 20);
      r.snow = Math.min(1, r.snow + dt * (this.snowFalling / 140 + snowRoad * 0.006));
      // (the snow stays on the board until it is washed)
      if (h) r.dirt = Math.min(1, r.dirt + dt * mudAt(h.s) * 0.02 * Math.min(1, r.speed / 6));
    }
    this.riders = this.riders.filter((r) => r.vanish < 1);
    this.render(time);
  }

  private ride(r: Rider, dt: number) {
    const W = r.wash;
    let target = this.wanted(r, dt) * (1 - 0.3 * roadSnowAt(r.y));
    // the bends ahead (the hairpins): what a rider leans into
    const a = linkPoint(r.link, r.along);
    let h0 = Math.atan2(a.dx, a.dz);
    for (let d = 6; d <= 36; d += 6) {
      if (r.along + d >= r.link.len) break;
      const b = linkPoint(r.link, r.along + d);
      const h1 = Math.atan2(b.dx, b.dz);
      let dh = Math.abs(h1 - h0);
      if (dh > Math.PI) dh = Math.PI * 2 - dh;
      h0 = h1;
      if (dh > 1e-3) target = Math.min(target, bendSpeed(6 / dh, 1.2) + (d - 6) * 0.2);
    }
    if (W) {
      const toBay = W.at - r.along;
      if (W.phase === 'in') {
        target = Math.max(0, Math.min(target, 0.8 + toBay * 0.35));
        W.k = Math.max(W.k, Math.min(1, 1 - (toBay - 1) / 25));
        if (toBay < 0.4 && r.speed < 0.5) {
          W.phase = 'wash';
          W.t = 6 + Math.random() * 5;
        }
      } else if (W.phase === 'wash') {
        target = 0;
        r.speed = 0;
        W.t -= dt;
        r.snow = Math.max(0, r.snow - dt * 0.2);
        r.dirt = Math.max(0, r.dirt - dt * 0.2);
        if (W.t <= 0) W.phase = 'out';
      } else {
        W.k = Math.max(0, W.k - (Math.max(1, r.speed) * dt) / 20);
        if (W.k <= 0) r.wash = undefined;
      }
    } else {
      // now and then, a snowy or muddy board stops at the next wash station on the way up
      for (const [id, at] of this.washSpots()) {
        if (r.washed.has(id) || at - r.along < 30 || at - r.along > 45) continue;
        r.washed.add(id);
        if (r.link === this.upLink() && Math.random() < 0.2 + 0.7 * Math.max(r.snow, r.dirt)) {
          r.wash = { st: WASH_STATIONS.find((w) => w.id === id)!, at, phase: 'in', k: 0, t: 0 };
        }
      }
    }
    r.speed += (target - r.speed) * Math.min(1, dt * (target < r.speed ? 2.5 : 0.8));
    r.along += Math.max(0, r.speed) * dt;
    while (r.along >= r.link.len) {
      const outs = linksFrom(r.link.to).filter((l) => l.zone === 'mountain');
      if (!outs.length) {
        r.vanish = 0.01;
        r.along = r.link.len;
        break;
      }
      r.along -= r.link.len;
      r.link = outs[0];
      r.washed.clear();
    }
    const p = linkPoint(r.link, r.along);
    const rx = -p.dz, rz = p.dx;
    // on the shoulder (the bulb at the top: on its lane), or moved over into a lay-by
    const k = W ? W.k * W.k * (3 - 2 * W.k) : 0;
    const off = (r.link.kind === 'lane' ? RIDER_OFF - MT_HALF / 2 : 0) + (W ? (WASH_BAY_OFF - RIDER_OFF + 0.8) * k : 0);
    r.x = p.x + rx * off;
    r.z = p.z + rz * off;
    r.heading = Math.atan2(p.dx, p.dz);
    const y = getGroundHeight(r.x, r.z);
    r.pitch = Math.atan2(getGroundHeight(r.x + p.dx * 1.5, r.z + p.dz * 1.5) - getGroundHeight(r.x - p.dx * 1.5, r.z - p.dz * 1.5), 3);
    r.y = y;
  }

  /**
   * What the people renderer draws (PedestrianSystem: the same people, clothes
   * and boards as the city's); here only the snow lying on their boards.
   */
  readonly drawList: { id: number; x: number; y: number; z: number; heading: number; roll: number; speed: number; hover: number; deck: THREE.Color; led: THREE.Color; seed: number; scale: number }[] = [];
  private render(time: number) {
    let n = 0;
    this.drawList.length = 0;
    for (const r of this.riders) {
      if (n >= MAX) break;
      const s = Math.max(0.001, (r.appear < 1 ? r.appear : 1) * (1 - Math.min(1, r.vanish)));
      // (the board's colour: darker with the mud)
      r.deckColor.setRGB(0.9, 0.92, 0.95).lerp(this.c2.setRGB(0.32, 0.24, 0.16), r.dirt * 0.8);
      this.drawList.push({ id: r.id, x: r.x, y: r.y, z: r.z, heading: r.heading, roll: 0, speed: r.speed, hover: RIDER_HOVER, deck: r.deckColor, led: r.led, seed: r.sway, scale: s });
      // snow on the deck, in front of and behind the feet (it stays until the board is washed)
      const bob = Math.sin(time * 4 + r.sway) * 0.03;
      this.q.setFromAxisAngle(_up, r.heading);
      this.m.compose(this.v.set(r.x, r.y + RIDER_HOVER + bob + 0.07 * s, r.z), this.q, this.sv.set(s, (0.01 + 0.07 * r.snow) * s, s));
      if (r.snow < 0.08) this.m.makeScale(0, 0, 0);
      this.snowCap.setMatrixAt(n, this.m);
      n++;
    }
    this.snowCap.count = n;
    this.snowCap.instanceMatrix.needsUpdate = true;
  }
  private c2 = new THREE.Color();
}
const _up = new THREE.Vector3(0, 1, 0);
/** Height of their board above the road (as the city's hoverboarders'). */
const RIDER_HOVER = 0.4;
let nextId = 1;
// (where the mountain road starts: the up lane begins there)
const getStartX = () => MT_START.x;
const getStartZ = () => MT_START.z;
