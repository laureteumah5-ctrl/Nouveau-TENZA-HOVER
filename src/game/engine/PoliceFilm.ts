// The police films in the game: which one is on (a check of the papers, a chase
// that begins, the arrest), its camera (CinemaCamera), what the board does
// meanwhile (pulled over onto the hard shoulder; riding on by itself as the
// chase begins), the card in the officer's hand, and what the interface shows.
import * as THREE from 'three';
import { HW_HALF_WIDTH, hwFrame, hwPoint, hwProject, type HwProjection } from '../../data/highway';
import type { CinemaHud } from '../../systems/telemetry';
import type { ControlInput } from './HoverboardPhysics';
import type { PoliceSystem } from './PoliceSystem';
import { pursuit } from './LaneKeeper';
import { ChaseOpening, filmFov, chaseShot, checkShot, cinemaPose, type Actor, type CinemaKind, type CinemaPose, type CinemaShot } from './CinemaCamera';

/** Pulled over: this far from the motorway's middle (on the hard shoulder), at this pace till it is there (m/s). */
export const ASIDE = 12.6, ASIDE_PACE = 5;
/** No longer than this to get there (s): stopped where it is. */
const ASIDE_SECS = 12;
const _p = {} as HwProjection;

interface Ridden { x: number; z: number; heading: number; v: number; steerRate: number; brakeDecel: number }
/** The board braked to a stop, over to the hard shoulder first on the motorway (`t`: for how long now; `clear`: the lane on the right is free). */
export function pullAside(c: ControlInput, b: Ridden, t: number, clear = true) {
  c.throttle = c.steer = 0;
  c.jump = false;
  c.feetActive = true;
  const p = hwProject(b.x, b.z, false, _p);
  let far = 0;
  if (p && Math.abs(p.off) < HW_HALF_WIDTH + 0.5 && t < ASIDE_SECS) {
    const way = Math.sign(p.off) || 1, f = hwFrame(p.s);
    if ((Math.sin(b.heading) * f.fx + Math.cos(b.heading) * f.fz) * way > 0.2) {
      far = ASIDE - Math.abs(p.off);
      const ld = Math.max(6.5, b.v * 1.2);
      c.steer = pursuit(b, hwPoint(p.s + way * ld, clear ? way * ASIDE : p.off), b.v, ld, b.steerRate);
    }
  }
  const want = far > 0.7 ? ASIDE_PACE : 0;
  if (b.v > want + 0.4) c.brake = Math.min(1, (want ? 4.5 : 5) / Math.max(1, b.brakeDecel));
  else if (want) c.throttle = 0.4;
  else c.brake = 1;
}
/** Riding on by itself: straight along the road, full on. */
export function rideOn(c: ControlInput, b: Ridden) {
  const p = hwProject(b.x, b.z, false, _p);
  c.throttle = 1;
  c.brake = 0;
  if (!p || Math.abs(p.off) > HW_HALF_WIDTH + 0.5) return;
  const way = Math.sign(p.off) || 1, f = hwFrame(p.s), ld = Math.max(10, b.v * 1.3);
  if ((Math.sin(b.heading) * f.fx + Math.cos(b.heading) * f.fz) * way < 0.2) return;
  c.steer = pursuit(b, hwPoint(p.s + way * ld, p.off), b.v, ld, b.steerRate);
  c.feetActive = true;
}

export interface FilmWorld {
  /** How far one sees from a point towards another at the height `y` (m, at most the way between them). */
  reach(ax: number, az: number, bx: number, bz: number, y: number): number;
  ground(x: number, z: number, y: number): number;
}

export class PoliceFilm {
  readonly opening = new ChaseOpening();
  kind: CinemaKind | null = null;
  /** A check was just left: the board rides on by itself while its film plays, whatever the player does not press. */
  private going = false;
  private shot: CinemaShot | null = null;
  private shotT = 0;
  private side: 1 | -1 = 1;
  private pose: CinemaPose = { px: 0, py: 0, pz: 0, lx: 0, ly: 0, lz: 0, fov: 50 };
  private readonly cine = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 50, smooth: false, cut: true };
  /** The identity card in the officer's hand. */
  readonly card = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.079, 0.004), new THREE.MeshStandardMaterial({ color: 0xbfeaf5, emissive: 0x0e4a5c, emissiveIntensity: 0.5, roughness: 0.35 }));
  private readonly grip = { x: 0, y: 0, z: 0 };

  constructor(private police: PoliceSystem, private world: FilmWorld) {
    this.card.name = 'id-card';
    this.card.visible = false;
  }

  /** The game's pace (slow motion, playing alone). */
  get pace(): number {
    return this.opening.pace;
  }
  /** Nobody falls, nor is hurt, during these films. */
  get safe(): boolean {
    return this.kind === 'check' || this.kind === 'chase';
  }

  /** One step (`dt`: the game's; the films keep the real pace). */
  update(dt: number, i: { x: number; z: number; speed: number; on: boolean; alone: boolean }) {
    const p = this.police, fled = p.fled;
    p.fled = false;
    let car = Infinity;
    if (p.stars > 0) for (const c of p.positions()) car = Math.min(car, Math.hypot(c.x - i.x, c.z - i.z));
    const was = this.opening.t !== null;
    this.opening.update(dt / this.opening.pace, { stars: p.stars, fled, car, speed: i.speed, on: i.on, alone: i.alone });
    if (this.opening.t !== null && !was) this.going = fled;
    if (this.opening.t === null) this.going = false;
    this.kind = p.check ? 'check' : p.officer?.holding && p.officer.state !== 'back' ? 'arrest' : this.opening.t !== null ? 'chase' : null;
  }

  /** What the board does by itself. */
  drive(c: ControlInput, b: Ridden, clear: () => boolean) {
    const k = this.police.check;
    if (k?.holds) pullAside(c, b, k.phase === 'stop' ? k.t : Infinity, clear());
    // (asked to get off: it stays there unless the player rides away)
    else if (k && c.throttle <= 0) c.brake = 1;
    else if (this.kind === 'chase' && this.going && Math.abs(c.throttle) < 0.01 && c.brake < 0.05) rideOn(c, b);
  }

  /** The camera of the shot (null: the game's own), `cut` when it is another one. */
  camera(dt: number, rider: Actor, mounted: boolean, speed: number, aspect = 16 / 9): { pos: THREE.Vector3; look: THREE.Vector3; fov: number; smooth: boolean; cut: boolean } | null {
    const p = this.police, k = p.check, o = p.officer;
    const shot = this.kind === 'check' && k ? checkShot(k.phase, k.t, speed > 1.5) : this.kind === 'chase' ? chaseShot(this.opening.t ?? 0) : null;
    this.hold(shot !== null && k !== null && (k.phase === 'card' || k.phase === 'face'));
    if (!shot) {
      this.shot = null;
      return null;
    }
    let car: { x: number; y: number; z: number; heading: number } | null = null, best = Infinity;
    for (const c of p.cars()) {
      const d = k ? (c.id === k.unit ? 0 : Infinity) : Math.hypot(c.x - rider.x, c.z - rider.z);
      if (d < best) [car, best] = [c, d];
    }
    const him = o && o.state !== 'out' ? o : null;
    const cut = shot !== this.shot;
    this.shotT = cut ? 0 : this.shotT + dt / this.opening.pace;
    this.shot = shot;
    const q = this.pose;
    if (cut) {
      // on the rider's right (the edge of the road) if one sees from there, else on their left
      let far = -1;
      for (const side of [1, -1] as const) {
        cinemaPose(shot, 0, rider, mounted, car, him, side, q);
        const seen = this.world.reach(q.lx, q.lz, q.px, q.pz, Math.min(q.py, q.ly)) / Math.max(0.1, Math.hypot(q.px - q.lx, q.pz - q.lz));
        if (seen > far + 0.05) [far, this.side] = [seen, side];
      }
    }
    cinemaPose(shot, this.shotT, rider, mounted, car, him, this.side, q);
    // (something in the way all the same: before it)
    const way = Math.hypot(q.px - q.lx, q.pz - q.lz), seen = this.world.reach(q.lx, q.lz, q.px, q.pz, Math.min(q.py, q.ly));
    if (way > 0.5 && seen < way) {
      const s = Math.max(0.6, seen - 0.3) / way;
      q.px = q.lx + (q.px - q.lx) * s;
      q.pz = q.lz + (q.pz - q.lz) * s;
    }
    q.py = Math.max(q.py, this.world.ground(q.px, q.pz, Math.min(q.py, q.ly)) + 0.35);
    const c = this.cine;
    c.pos.set(q.px, q.py, q.pz);
    c.look.set(q.lx, q.ly, q.lz);
    c.fov = filmFov(q.fov, aspect);
    c.cut = cut;
    return c;
  }

  /** The card in his right hand, before his chest, while he reads it. */
  private hold(on: boolean) {
    const o = this.police.officer;
    this.card.visible = on && o !== null;
    if (!o) return;
    if (!on) {
      o.grip = undefined;
      return;
    }
    const s = Math.sin(o.heading), c = Math.cos(o.heading), g = this.grip;
    // (to his right a little, forwards)
    g.x = o.x + s * 0.34 - c * 0.08;
    g.y = o.y + 1.26;
    g.z = o.z + c * 0.34 + s * 0.08;
    o.grip = g;
    this.card.position.set(g.x + s * 0.03, g.y + 0.06, g.z + c * 0.03);
    this.card.rotation.set(-0.75, o.heading, 0, 'YXZ');
  }

  hud(): CinemaHud | null {
    const p = this.police, k = p.check;
    if (this.kind === 'check' && k) return { kind: 'check', phase: k.phase, left: k.left, give: k.canGive, leave: k.canLeave, fine: k.fine, photo: k.photo, why: k.of.why, risk: k.risk };
    return this.kind === 'chase' ? { kind: 'chase' } : this.kind === 'arrest' ? { kind: 'arrest', arrest: p.arrest } : null;
  }
}
