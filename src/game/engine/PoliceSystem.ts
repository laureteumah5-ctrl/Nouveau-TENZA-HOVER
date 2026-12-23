// The police after the rider: what it sees (speeding past a radar or near a
// police car, hits), the stars (systems/Wanted), and the cars that chase.
// A car on its beat near the offence takes up the chase; others arrive by the
// road behind the rider, one per star. At five stars every police car on duty
// round there drops its beat and joins in, and more arrive. They follow the rider's own way (its
// trail, so they pass wherever it passed), straight at the rider once near and
// in view, round the cars in their way; the rider stopped, they surround it:
// held a few seconds, it is arrested. The cars themselves belong to the
// traffic (drawn, solid, on the maps, seen by the autopilot and the NPCs).
import { passesRadar, radarAhead, radarsNear, type Radar } from '../../data/radars';
import { speedLimitAt } from '../../data/speedLimits';
import { MAX_STARS, commit, fromMemory, isKnown, isSpeeding, noWanted, patrolGone, spotted, tickWanted, toMemory, type Offence, type Wanted, type WantedMemory } from '../../systems/Wanted';
import { planRoute, pickRoamTarget } from './RoutePlanner';
import type { PoliceCar } from './TrafficSystem';

interface P { x: number; z: number }
/** What the police needs of the traffic (TrafficSystem; a stand-in in the tests). */
export interface PoliceTraffic {
  policeOnBeat(x: number, z: number, r: number): PoliceCar[];
  chaseWith(id: number): boolean;
  chaseSpawn(x: number, y: number, z: number, heading: number, speed: number): number;
  chaseCar(id: number): PoliceCar | null;
  chaseMove(id: number, x: number, z: number, heading: number, speed: number, siren: boolean): void;
  chaseSiren(id: number): void;
  chaseEnd(id: number, how: 'join' | 'gone'): boolean;
  getNearby(x: number, z: number, r: number): { x: number; z: number; heading: number; speed: number }[];
}
export interface PoliceRider {
  x: number; y: number; z: number; heading: number; vx: number; vz: number;
  mounted: boolean; ragdoll: boolean;
  /** Dead, in a shop or a house, in a test drive…: not chased, not seen. */
  hidden: boolean;
  /** The autopilot drives (its bumps are not the rider's offences). */
  autopilot: boolean;
}
export type PoliceEvent =
  | { type: 'offence'; offence: Offence; stars: number; fine: number; kmh?: number; limit?: number; radar?: Radar }
  | { type: 'lost'; returns: number }
  | { type: 'patrol' }
  /** Five stars: every police car on duty joins the chase. */
  | { type: 'all' }
  | { type: 'spotted'; stars: number }
  | { type: 'over' }
  | { type: 'arrested'; fine: number; stars: number; offences: Wanted['offences'] };

type Mode = 'chase' | 'search' | 'leave';
interface Unit {
  id: number;
  mode: Mode;
  /** Where it is on the rider's trail (running number), -1: not on it yet. */
  ti: number;
  route: P[] | null;
  ri: number;
  replan: number;
  /** Since it changed mode (s); time stopped, or far behind (s). */
  t: number;
  stuck: number;
  far: number;
  /** It has been near the rider (until then it is on its way, however far). */
  near: boolean;
}

/** Top speed of the police by stars (km/h). */
export const POLICE_KMH = [60, 120, 145, 170, 200, 240];
/** Five stars: the cars on duty called from this far (m), those there at least, the most of them (all in all). */
export const ALL_REACH = 700, ALL_CARS = 8, MAX_CARS = 14;
/** Trail: a point every STEP m, this many kept. */
const STEP = 2.5, TRAIL = 260;
/** Cars arrive this far behind on the trail (m). */
const ARRIVE = 125;
/** The police sees this far (m): chasing, on its beat; the speed it can judge from its beat. */
export const SEE_CHASE = 90, SEE_BEAT = 60, SEE_SPEED = 45, SEE_KNOWN = 24;
/** Held this long (s), stopped by a police car: arrested. */
export const ARREST_TIME = 3;
const ARREST_REACH = 8.5;
const ACC = 7, BRAKE = 12, LAT = 10;
/** Behind a rider who brakes hard: harder still (m/s²). */
const BRAKE_HARD = 20;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** How deep a car is in another (m, 0: clear), each one three discs in a row. */
export function carsOverlap(a: { x: number; z: number; heading: number }, b: { x: number; z: number; heading: number }): number {
  if (Math.abs(a.x - b.x) > 5.5 || Math.abs(a.z - b.z) > 5.5) return 0;
  const as = Math.sin(a.heading), ac = Math.cos(a.heading), bs = Math.sin(b.heading), bc = Math.cos(b.heading);
  let deep = 0;
  for (const i of [-1.35, 0, 1.35]) for (const j of [-1.35, 0, 1.35]) deep = Math.max(deep, 1.9 - Math.hypot(a.x + as * i - b.x - bs * j, a.z + ac * i - b.z - bc * j));
  return deep;
}

export class PoliceSystem {
  wanted: Wanted = noWanted();
  units: Unit[] = [];
  events: PoliceEvent[] = [];
  /** Being arrested: 0 … 1. */
  arrest = 0;
  /** The police sees the rider now. */
  seen = false;
  /** Radars and police on (Settings). */
  enabled = true;
  /** The radar just passed too fast (it flashes): which, and since when (s). */
  flash: { radar: Radar; t: number } | null = null;
  private trail: { x: number; y: number; z: number }[] = [];
  /** Running number of trail[0]. */
  private base = 0;
  private last: P | null = null;
  private speedT = 0;
  private callT = 0;
  private sirenT = 0;
  private hitT = 0;

  /** `clear`: nothing solid between two points at the height of a car's roof. */
  constructor(private traffic: PoliceTraffic, private clear: (a: P, b: P, y: number) => boolean, private rnd: () => number = Math.random) {}

  /** From a save (or another account's). */
  restore(m: WantedMemory | null | undefined) {
    this.reset();
    this.wanted = fromMemory(m, this.rnd);
  }
  get memory(): WantedMemory | null {
    return toMemory(this.wanted);
  }
  /** Nothing owed any more (paid, or the police turned off): the cars go. */
  reset() {
    this.wanted = noWanted();
    this.arrest = 0;
    this.speedT = 0;
    for (const u of this.units) this.leave(u);
  }
  get stars() {
    return this.wanted.stars;
  }
  /** A patrol looks for the rider (no star yet). */
  get searching() {
    return this.units.some((u) => u.mode === 'search');
  }
  /** Its cars after the rider (the maps). */
  positions(): P[] {
    return this.units.filter((u) => u.mode !== 'leave').map((u) => this.traffic.chaseCar(u.id)).filter((c): c is PoliceCar => c !== null).map((c) => ({ x: c.x, z: c.z }));
  }
  drain(): PoliceEvent[] {
    if (!this.events.length) return this.events;
    const e = this.events;
    this.events = [];
    return e;
  }

  /** The rider ran into something (the rider's own speed, m/s; `id`: the police car hit). */
  hit(what: 'vehicle' | 'police' | 'person', impact: number, rider: PoliceRider) {
    const own = Math.hypot(rider.vx, rider.vz);
    if (!this.enabled || rider.hidden || rider.autopilot || this.hitT > 0 || impact < 2.5 || own < 1) return;
    this.hitT = 2.5;
    this.offend(what);
  }

  private offend(o: Offence, over = 0, more: { kmh?: number; limit?: number; radar?: Radar } = {}) {
    const { fine, stars } = this.wanted;
    this.wanted = commit(this.wanted, o, over);
    this.events.push({ type: 'offence', offence: o, stars: this.wanted.stars, fine: this.wanted.fine - fine, ...more });
    if (stars < MAX_STARS && this.wanted.stars === MAX_STARS) this.events.push({ type: 'all' });
    // those looking for the rider have found it; a car near takes up the chase at once
    for (const u of this.units) if (u.mode === 'search') this.setMode(u, 'chase');
    this.callT = Math.min(this.callT, 0.4);
  }

  private setMode(u: Unit, m: Mode) {
    u.mode = m;
    u.t = 0;
    u.stuck = 0;
    u.route = null;
    u.replan = 0;
  }
  private leave(u: Unit) {
    if (u.mode !== 'leave') this.setMode(u, 'leave');
  }

  /** The rider seen from (x, z) within `r` m. */
  private sees(c: { x: number; z: number; y: number }, p: PoliceRider, r: number): boolean {
    const d = Math.hypot(c.x - p.x, c.z - p.z);
    if (d > r || Math.abs(c.y - p.y) > 12) return false;
    return d < 10 || this.clear(c, p, p.y + 2);
  }

  update(dt: number, p: PoliceRider) {
    this.hitT = Math.max(0, this.hitT - dt);
    if (this.flash && (this.flash.t += dt) > 0.6) this.flash = null;
    if (!this.enabled && (isKnown(this.wanted) || this.units.some((u) => u.mode !== 'leave'))) this.reset();
    this.track(p);
    if (this.enabled && !p.hidden) this.watch(dt, p);
    if (this.enabled) this.step(dt, p);
    this.drive(dt, p);
  }

  /** The rider's trail (cleared when it is taken elsewhere). */
  private track(p: PoliceRider) {
    const e = this.trail[this.trail.length - 1];
    const d = e ? Math.hypot(e.x - p.x, e.z - p.z) : Infinity;
    if (d > 60) {
      this.base += this.trail.length;
      this.trail = [{ x: p.x, y: p.y, z: p.z }];
      for (const u of this.units) u.ti = -1;
      this.last = null;
      return;
    }
    if (d < STEP) return;
    // (one point per STEP however far one frame went)
    for (let k = STEP; k <= d; k += STEP) this.trail.push({ x: e.x + ((p.x - e.x) * k) / d, y: p.y, z: e.z + ((p.z - e.z) * k) / d });
    while (this.trail.length > TRAIL) {
      this.trail.shift();
      this.base++;
    }
  }

  /** Radars, and the speed near a police car. */
  private watch(dt: number, p: PoliceRider) {
    const from = this.last;
    this.last = { x: p.x, z: p.z };
    if (!p.mounted || p.ragdoll) {
      this.speedT = 0;
      return;
    }
    const kmh = Math.hypot(p.vx, p.vz) * 3.6, limit = speedLimitAt(p.x, p.z, p.y);
    if (!isSpeeding(kmh, limit)) {
      this.speedT = 0;
      return;
    }
    if (from && Math.hypot(from.x - p.x, from.z - p.z) < 60) {
      for (const r of radarsNear(p.x, p.z)) {
        if (!passesRadar(r, from.x, from.z, p.x, p.z, p.y)) continue;
        this.flash = { radar: r, t: 0 };
        this.offend('radar', kmh - limit, { kmh, limit, radar: r });
        return;
      }
    }
    // (chased already: only the radars count the speed)
    if (this.wanted.stars > 0) return;
    const cop = this.traffic.policeOnBeat(p.x, p.z, SEE_SPEED).find((c) => this.sees(c, p, SEE_SPEED));
    this.speedT = cop ? this.speedT + dt : 0;
    if (this.speedT > 0.9) {
      this.speedT = 0;
      this.offend('speed', kmh - limit, { kmh, limit });
    }
  }

  /** The stars and the police's memory go by; the cars called. */
  private step(dt: number, p: PoliceRider) {
    const w = this.wanted;
    const cars = this.units.map((u) => ({ u, c: this.traffic.chaseCar(u.id) }));
    this.units = this.units.filter((_, i) => cars[i].c);
    this.seen = false;
    if (!p.hidden && isKnown(w)) {
      this.seen = cars.some(({ u, c }) => c !== null && u.mode !== 'leave' && this.sees(c, p, u.mode === 'chase' ? SEE_CHASE : 45))
        || this.traffic.policeOnBeat(p.x, p.z, w.stars ? SEE_BEAT : SEE_KNOWN).some((c) => this.sees(c, p, w.stars ? SEE_BEAT : SEE_KNOWN));
    }
    if (w.stars === 0 && w.returns > 0 && this.seen) {
      // recognised: the stars are back
      this.wanted = spotted(w);
      for (const u of this.units) if (u.mode === 'search') this.setMode(u, 'chase');
      this.events.push({ type: 'spotted', stars: this.wanted.stars });
      if (this.wanted.stars === MAX_STARS) this.events.push({ type: 'all' });
      this.callT = 0;
      return;
    }
    const r = tickWanted(w, dt, this.seen, this.rnd);
    this.wanted = r.w;
    if (r.event === 'lost') {
      for (const u of this.units) this.leave(u);
      this.events.push(this.wanted.returns ? { type: 'lost', returns: this.wanted.returns } : { type: 'over' });
    } else if (r.event === 'flee') this.events.push({ type: 'offence', offence: 'flee', stars: this.wanted.stars, fine: this.wanted.fine - w.fine });
    else if (r.event === 'patrol') {
      if (this.call(p, 'search')) this.events.push({ type: 'patrol' });
      else this.wanted = { ...this.wanted, returnIn: 8 }; // (nowhere to come from yet)
    }
    // the patrol looks around a while, then gives up this time
    const s = this.units.find((u) => u.mode === 'search');
    if (s && s.t > 50) {
      this.leave(s);
      this.wanted = patrolGone(this.wanted, this.rnd);
      if (!this.wanted.returns) this.events.push({ type: 'over' });
    }
    if (this.wanted.stars > 0) {
      this.callT -= dt;
      const n = this.units.filter((u) => u.mode === 'chase').length;
      if (this.callT <= 0 && !p.hidden) {
        const all = this.wanted.stars === MAX_STARS;
        this.callT = n === 0 ? 2.5 : all ? 3 : 6;
        if (all) this.callAll(p);
        if (n < (all ? ALL_CARS : this.wanted.stars)) this.call(p, 'chase');
      }
      this.hold(dt, p);
    } else this.arrest = 0;
  }

  /** Stopped (or down) with a police car right there: arrested after a few seconds. */
  private hold(dt: number, p: PoliceRider) {
    const v = Math.hypot(p.vx, p.vz);
    const near = !p.hidden && this.units.some((u) => {
      const c = u.mode === 'chase' ? this.traffic.chaseCar(u.id) : null;
      return c !== null && Math.abs(c.y - p.y) < 4 && Math.hypot(c.x - p.x, c.z - p.z) < (p.mounted || p.ragdoll ? ARREST_REACH : 6);
    });
    const held = near && (v < 1.4 || p.ragdoll || (!p.mounted && v < 2.2));
    this.arrest = Math.max(0, Math.min(1, this.arrest + (held ? dt / ARREST_TIME : -dt / 1.5)));
    if (this.arrest < 1) return;
    const { fine, stars, offences } = this.wanted;
    this.reset();
    this.events.push({ type: 'arrested', fine, stars, offences });
  }

  private add(id: number, mode: Mode, ti: number, route: P[] | null): true {
    this.units.push({ id, mode, ti, route, ri: 0, replan: route ? 4 : 0, t: 0, stuck: 0, far: 0, near: false });
    return true;
  }

  /** Five stars: every police car on duty round there drops its beat. */
  private callAll(p: PoliceRider) {
    for (const c of this.traffic.policeOnBeat(p.x, p.z, ALL_REACH)) {
      if (this.units.length >= MAX_CARS) return;
      if (this.traffic.chaseWith(c.id)) this.add(c.id, 'chase', -1, null);
    }
  }

  /** One more car: one on its beat near, else one arriving by the road behind the rider. */
  private call(p: PoliceRider, mode: Mode): boolean {
    const add = (id: number, ti: number, route: P[] | null) => this.add(id, mode, ti, route);
    for (const u of this.units) {
      // (one leaving, still near: back at it)
      const c = u.mode === 'leave' ? this.traffic.chaseCar(u.id) : null;
      if (c && Math.hypot(c.x - p.x, c.z - p.z) < 120) {
        this.setMode(u, mode);
        u.ti = -1;
        return true;
      }
    }
    for (const c of this.traffic.policeOnBeat(p.x, p.z, mode === 'chase' ? 130 : 220)) if (Math.abs(c.y - p.y) < 15 && this.traffic.chaseWith(c.id)) return add(c.id, -1, null);
    const n = this.trail.length, v = Math.min(POLICE_KMH[Math.max(1, this.wanted.stars)] / 3.6, Math.hypot(p.vx, p.vz) + 4);
    // on the trail, far enough back and out of the way of what is there
    for (let i = n - 1 - Math.round(ARRIVE / STEP); i >= 2; i -= 6) {
      const a = this.trail[i], b = this.trail[i + 2];
      if (Math.hypot(a.x - p.x, a.z - p.z) < 70 || this.traffic.getNearby(a.x, a.z, 9).length) continue;
      const id = this.traffic.chaseSpawn(a.x, a.y, a.z, Math.atan2(b.x - a.x, b.z - a.z), mode === 'chase' ? v : 10);
      return id > 0 && add(id, this.base + i, null);
    }
    // no way behind yet (the rider has hardly moved): by the streets, from a hundred metres away
    for (let k = 0; k < 6; k++) {
      const a = this.rnd() * Math.PI * 2, t = pickRoamTarget({ x: p.x, z: p.z, heading: a }, this.rnd);
      const path = planRoute({ x: p.x, z: p.z, heading: a }, t);
      if (!path) continue;
      const i = path.cum.findIndex((d) => d > 100);
      if (i < 3) continue;
      const q = path.pts[i], from = path.pts[i - 2], h = Math.atan2(from.x - q.x, from.z - q.z);
      if (Math.hypot(q.x - p.x, q.z - p.z) < 60 || this.traffic.getNearby(q.x, q.z, 9).length) continue;
      const id = this.traffic.chaseSpawn(q.x, p.y, q.z, h, 8);
      if (!id) return false;
      const back = planRoute({ x: q.x, z: q.z, heading: h }, { x: p.x, z: p.z });
      return add(id, -1, back?.pts ?? path.pts.slice(0, i).reverse());
    }
    return false;
  }

  /** Every car after the rider, one step on. */
  private drive(dt: number, p: PoliceRider) {
    this.sirenT -= dt;
    let loud: { id: number; d: number } | null = null;
    const n = this.trail.length, end = this.base + n - 1;
    const rv = Math.hypot(p.vx, p.vz);
    const chasing = this.units.filter((u) => u.mode === 'chase').length;
    let slot = 0;
    for (const u of [...this.units]) {
      const c = this.traffic.chaseCar(u.id);
      if (!c) {
        this.units = this.units.filter((o) => o !== u);
        continue;
      }
      u.t += dt;
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      const drop = () => {
        this.traffic.chaseEnd(u.id, 'gone');
        this.units = this.units.filter((o) => o !== u);
      };
      if (u.mode === 'leave') {
        // (off on its beat again, as soon as it is on a lane)
        if (u.t > 2.5 && Math.floor(u.t * 4) !== Math.floor((u.t - dt) * 4) && this.traffic.chaseEnd(u.id, 'join')) {
          this.units = this.units.filter((o) => o !== u);
          continue;
        }
        if ((u.t > 4 && d > 110) || (u.t > 45 && d > 45) || u.t > 90) {
          drop();
          continue;
        }
      } else {
        // left far behind, or stuck out of sight: gone (another one may arrive nearer)
        // (one called from further away is on its way: a minute to get there)
        u.near ||= d < 200 || u.t > 60;
        u.far = d > 230 && u.near ? u.far + dt : 0;
        u.stuck = c.speed < 0.6 && d > 30 ? u.stuck + dt : 0;
        if (d > (u.near ? 520 : ALL_REACH + 250) || u.far > 5 || (u.stuck > 6 && d > 50)) {
          drop();
          continue;
        }
      }
      const me = slot++;
      const top = (u.mode === 'chase' ? POLICE_KMH[Math.max(1, this.wanted.stars)] : u.mode === 'search' ? 65 : 45) / 3.6;
      const look = 5 + c.speed * 0.42;
      let tx = c.x + Math.sin(c.heading) * 10, tz = c.z + Math.cos(c.heading) * 10, want = 0;
      if (u.mode === 'leave') {
        if (u.t > 2.5) {
          if (!u.route && u.replan <= 0) {
            u.replan = 5;
            u.route = planRoute(c, pickRoamTarget(c, this.rnd))?.pts ?? null;
            u.ri = 0;
          }
          const q = u.route ? this.along(u, u.route, c, look) : null;
          if (q) [tx, tz, want] = [q.x, q.z, top];
        }
      } else {
        const direct = d < 32 && Math.abs(c.y - p.y) < 3 && this.clearWide(c, p);
        if (u.ti >= 0 && u.ti < this.base) u.ti = d < 60 ? -1 : this.base;
        if (direct) {
          // near: right behind the rider, one each side of it; the rider stopped: all round it
          // (more than five: a second ring behind the first, in the gaps)
          const a = p.heading + Math.PI + (rv < 4 ? [0, 1.1, -1.1, 2.3, -2.3][me % 5] + Math.floor(me / 5) * 0.55 : [0, 0.9, -0.9, 0.35, -0.35][me % 5]);
          const r = rv < 4 ? 5.2 + Math.floor(me / 5) * 6 : 6.5 + rv * 0.12 + Math.floor(me / 3) * 5;
          tx = p.x + Math.sin(a) * r + p.vx * 0.35;
          tz = p.z + Math.cos(a) * r + p.vz * 0.35;
          const g = Math.hypot(tx - c.x, tz - c.z);
          const ahead = (tx - c.x) * Math.sin(c.heading) + (tz - c.z) * Math.cos(c.heading);
          want = ahead < 0 && g < 9 ? Math.max(0, rv - 3) : Math.min(top, rv + g * 0.7);
          if (rv < 2 && (g < 1.8 || d < 5)) want = 0;
          u.ti = end;
          u.route = null;
        } else {
          if (u.ti < 0) {
            // to the trail: its nearest point in view, the latest first
            for (let i = n - 1; i >= 0; i -= 3) {
              const q = this.trail[i];
              if (Math.hypot(q.x - c.x, q.z - c.z) < 34 && this.clearWide(c, q)) {
                u.ti = this.base + i;
                u.route = null;
                break;
              }
            }
          }
          if (u.ti >= 0) {
            let i = u.ti - this.base;
            while (i < n - 1 && Math.hypot(this.trail[i].x - c.x, this.trail[i].z - c.z) < look) i++;
            u.ti = this.base + i;
            const q = this.trail[i], left = (n - 1 - i) * STEP + Math.hypot(q.x - c.x, q.z - c.z);
            [tx, tz] = [q.x, q.z];
            want = Math.min(top, u.mode === 'chase' ? rv + Math.max(0, left - 8) * 0.45 : Math.max(0, left - 6) * 0.6);
          } else {
            u.replan -= dt;
            if (u.replan <= 0) {
              u.replan = 3.5;
              u.route = planRoute(c, { x: p.x, z: p.z })?.pts ?? u.route;
              u.ri = 0;
            }
            const q = u.route ? this.along(u, u.route, c, look) : null;
            if (q) [tx, tz, want] = [q.x, q.z, top];
          }
        }
        if (u.mode === 'chase' && (!loud || d < loud.d)) loud = { id: u.id, d };
      }
      if (u.mode === 'leave' && u.replan > 0) u.replan -= dt;
      this.steer(dt, u, c, tx, tz, want, p, d);
    }
    if (loud && chasing && this.sirenT <= 0 && loud.d < 160) {
      this.sirenT = 4.1;
      this.traffic.chaseSiren(loud.id);
    }
  }

  /** The point `look` m ahead on a route. */
  private along(u: Unit, pts: P[], c: P, look: number): P | null {
    if (u.ri === 0) {
      // (from where it is: the nearest point of the start)
      let bd = Infinity;
      for (let i = 0; i < Math.min(pts.length, 60); i++) {
        const d = Math.hypot(pts[i].x - c.x, pts[i].z - c.z);
        if (d < bd) [bd, u.ri] = [d, i];
      }
    }
    while (u.ri < pts.length - 1 && Math.hypot(pts[u.ri].x - c.x, pts[u.ri].z - c.z) < look) u.ri++;
    if (u.ri >= pts.length - 1 && Math.hypot(pts[u.ri].x - c.x, pts[u.ri].z - c.z) < 5) {
      u.route = null;
      return null;
    }
    return pts[u.ri];
  }

  /** Room for a car between two points. */
  private clearWide(a: P, b: P): boolean {
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, ox = (-dz / l) * 0.9, oz = (dx / l) * 0.9;
    return this.clear({ x: a.x + ox, z: a.z + oz }, { x: b.x + ox, z: b.z + oz }, 0.5) && this.clear({ x: a.x - ox, z: a.z - oz }, { x: b.x - ox, z: b.z - oz }, 0.5);
  }

  /** Towards (tx, tz) at `want` m/s: no faster than the bend allows, round the cars in the way, never into the rider. */
  private steer(dt: number, u: Unit, c: PoliceCar, tx: number, tz: number, want: number, p: PoliceRider, d: number) {
    const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
    const reach = 7 + c.speed * 0.9;
    let side = 0, gap = Infinity, gapV = 0;
    for (const o of this.traffic.getNearby(c.x, c.z, reach)) {
      const dx = o.x - c.x, dz = o.z - c.z;
      if (dx * dx + dz * dz < 0.3) continue; // itself
      const a = dx * fx + dz * fz, l = dx * fz - dz * fx; // (+: on its left)
      if (a <= 0 || a > reach || Math.abs(l) > 2.5) continue;
      if (a < gap) {
        gap = a;
        gapV = Math.max(0, o.speed * Math.cos(o.heading - c.heading));
        side = l > 0 ? -1 : 1;
      }
    }
    if (gap < Infinity && want > 0) {
      // over to the freer side (left is (cos h, −sin h))
      tx += fz * side * 3.4;
      tz -= fx * side * 3.4;
      if (gap < 9) want = Math.min(want, gapV + Math.max(0.6, (gap - 5.4) * 1.2));
    }
    const e = wrap(Math.atan2(tx - c.x, tz - c.z) - c.heading), L = Math.max(3, Math.hypot(tx - c.x, tz - c.z));
    const k = Math.min(0.24, (2 * (Math.abs(e) > Math.PI / 2 ? 1 : Math.abs(Math.sin(e)))) / L); // (the tightest a car turns: about 4 m)
    if (k > 0.004) want = Math.min(want, Math.sqrt(LAT / k));
    // the rider right in front: no ramming
    const ax = p.x - c.x, az = p.z - c.z, along = ax * fx + az * fz;
    if (u.mode !== 'leave' && !p.hidden && along > 0 && d < 14 && Math.abs(ax * fz - az * fx) < 1.9) {
      want = Math.min(want, Math.max(0, p.vx * fx + p.vz * fz) + Math.max(0, along - 4.2) * 1.3);
    }
    let brake = BRAKE;
    // coming up to it: always able to stop short of it
    if (u.mode !== 'leave' && !p.hidden && along > 0 && Math.abs(ax * fz - az * fx) < 4 + along * 0.4) {
      want = Math.min(want, Math.max(0, p.vx * fx + p.vz * fz) + Math.sqrt(2 * 6 * Math.max(0, d - 5.2)));
      brake = BRAKE_HARD;
    }
    // another police car ahead: always able to stop short of it
    for (const q of this.units) {
      const o = q === u ? null : this.traffic.chaseCar(q.id);
      if (!o || Math.abs(o.y - c.y) > 3) continue;
      // (crossing its way in a moment: the later one lets the other by)
      if (c.speed > 4 && o.speed > 4 && this.units.indexOf(q) < this.units.indexOf(u) && [0.3, 0.6, 0.9].some((t) => carsOverlap(
        { x: c.x + fx * c.speed * t, z: c.z + fz * c.speed * t, heading: c.heading },
        { x: o.x + Math.sin(o.heading) * o.speed * t, z: o.z + Math.cos(o.heading) * o.speed * t, heading: o.heading }) > 0)) {
        want = Math.min(want, c.speed * 0.5);
        brake = BRAKE_HARD;
      }
      const a = (o.x - c.x) * fx + (o.z - c.z) * fz;
      if (a <= 1 || a > 45 || Math.abs((o.x - c.x) * fz - (o.z - c.z) * fx) > 2.1) continue;
      const free = Math.max(0, o.speed * Math.cos(o.heading - c.heading)) + Math.sqrt(2 * 9 * Math.max(0, a - 5));
      if (free < want) {
        want = free;
        brake = BRAKE_HARD;
      }
    }
    const speed = Math.max(0, want > c.speed ? Math.min(want, c.speed + ACC * dt) : Math.max(want, c.speed - brake * dt));
    // (braking from high speed: no more than the tyres hold)
    const turn = Math.min(Math.abs(e), Math.min(k, (LAT * 1.5) / Math.max(1, speed * speed)) * speed * dt * 1.1 + (speed > 0.5 ? 0.02 * dt : 0));
    const heading = c.heading + Math.sign(e) * turn;
    const to = { x: c.x + Math.sin(heading) * speed * dt, z: c.z + Math.cos(heading) * speed * dt, heading };
    // the other police cars are solid too: it waits rather than go into one; moving fast, they part
    let v = speed;
    for (const q of this.units) {
      const o = q === u ? null : this.traffic.chaseCar(q.id);
      const deep = o && Math.abs(o.y - c.y) < 3 ? carsOverlap(to, o) : 0;
      if (!o || deep <= 0) continue;
      const dx = to.x - o.x, dz = to.z - o.z, l = Math.hypot(dx, dz);
      if (c.speed < 4 && deep > carsOverlap(c, o)) {
        Object.assign(to, { x: c.x, z: c.z, heading: c.heading });
        v = 0;
      } else if (c.speed >= 4) {
        const push = Math.min(deep, 6 * dt) / Math.max(0.1, l);
        to.x += dx * push;
        to.z += dz * push;
        if (dx * fx + dz * fz < 0) v = Math.max(0, Math.min(v, c.speed - BRAKE_HARD * dt));
      }
    }
    this.traffic.chaseMove(u.id, to.x, to.z, to.heading, v, u.mode === 'chase');
  }

  /** The next radar ahead (HUD). */
  radarAhead(p: PoliceRider, range = 250) {
    return this.enabled && p.mounted && !p.hidden ? radarAhead(p.x, p.z, p.y, p.vx, p.vz, range) : null;
  }
}
