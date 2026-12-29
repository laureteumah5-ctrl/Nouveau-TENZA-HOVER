// The police officer on foot (Agent Lucas): out of a stopped police car by the
// driver's door, he runs to the rider round the cars and the scenery, stops
// them, has them turn round and puts the handcuffs on; the fine answered, or
// the rider gone, he runs back to his car and gets in. For a check of the papers
// (IdentityCheck) he walks up and stands by them instead. Never a jump. Pure
// logic (tested by scripts/test-police.ts): drawn by OfficerModel.
import { getGroundHeight } from '../../data/world';

interface P { x: number; z: number }
interface Car extends P { heading: number; l?: number; w?: number }
export interface OfficerRider extends P { y: number; heading: number; vx: number; vz: number; mounted: boolean; ragdoll: boolean; hidden: boolean }
/** What he goes round: the cars there, the scenery (pushes a disc out of it, true when it touched). */
export interface OfficerWorld {
  cars(x: number, z: number, r: number): Car[];
  solid(p: P, r: number, y: number): boolean;
}
/**
 * out: getting out of the car; run: after the rider; stop: the rider is
 * stopped (off the board, on their feet); grab: they turn round, he comes
 * behind them; cuff: the arrest; held: done, waiting for the fine's answer;
 * back: to his car; in: getting in. A check: walk: up to the rider; talk: by them.
 */
export type OfficerState = 'out' | 'run' | 'stop' | 'grab' | 'cuff' | 'held' | 'back' | 'in' | 'walk' | 'talk';

/** The arrest (s) and how far behind the rider he stands (m): the designer's two animations go together. */
export const CUFF_SECS = 7.2, CUFF_GAP = 0.7;
/** The handcuffs: taken out, shut on one wrist, then on the other (s from the start of the arrest). */
export const CUFF_SOUNDS = [0.7, 2.3, 4.2];
/** The sounds of the arrest between two moments of it (s). */
export const cuffCues = (from: number, to: number): ('cuffs' | 'click')[] => CUFF_SOUNDS.flatMap((t, i) => (from < t && to >= t ? [i ? 'click' : 'cuffs'] as const : []));
/** He runs a little faster than someone on foot (m/s). */
export const OFFICER_RUN = 5.4;
/** At ease, he walks; for a check he stands there by the rider: to their left, a little ahead (m). */
export const OFFICER_WALK = 1.9, TALK_LEFT = 1.15, TALK_AHEAD = 0.75;
const DOOR_SECS = 0.6, GRAB_SECS = 0.5, BODY = 0.3;
/** Beside the car (m from its middle: to its left, forwards), from inside to outside. */
const SEAT = 0.4, DOOR = 1.38, FRONT = 0.25;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = (k: number) => k * k * (3 - 2 * k);
/** Within `m` of a car's sides. */
function inCar(q: P, c: Car, m: number): boolean {
  const dx = q.x - c.x, dz = q.z - c.z, s = Math.sin(c.heading), k = Math.cos(c.heading);
  return Math.abs(dx * s + dz * k) < (c.l ?? 4.6) / 2 + m && Math.abs(dx * k - dz * s) < (c.w ?? 1.9) / 2 + m;
}

export class PoliceOfficer {
  x = 0;
  y = 0;
  z = 0;
  heading = 0;
  speed = 0;
  /** How far down he still is, getting out or in (m). */
  sink = 0;
  state: OfficerState = 'out';
  /** Since this state began (s). */
  t = 0;
  /** What his right hand holds (world; a card, during a check). */
  grip: { x: number; y: number; z: number } | undefined;
  /** Where the rider is held, from `stop` on. */
  rider: { x: number; z: number; heading: number } | null = null;
  private side: 1 | -1;
  /** The side he goes round something by (0: nothing in his way), and for how long yet (s). */
  private round = 0;
  private roundT = 0;
  private lostT = 0;
  /** The nearest he has been to the rider, and since when no nearer (s). */
  private best = Infinity;
  private bestT = 0;
  /** He could not get to the rider from there (shut in between cars, a long wall): another one's turn. */
  blocked = false;
  private from: { x: number; z: number; heading: number; rh: number } | null = null;
  /** The way they both face for the arrest, how far round the rider he goes for it (rad), in how long (s). */
  private to = { heading: 0, round: 0, secs: GRAB_SECS };

  /** The side of the car he can get out on (1: its left, the driver's; null: neither). */
  static door(car: Car & { y: number }, world: OfficerWorld): 1 | -1 | null {
    const others = world.cars(car.x, car.z, 7).filter((o) => Math.hypot(o.x - car.x, o.z - car.z) > 0.5);
    const ok = (side: 1 | -1) => {
      const q = PoliceOfficer.beside(car, side, DOOR);
      return !world.solid({ ...q }, BODY, car.y + 0.4) && !others.some((o) => inCar(q, o, BODY));
    };
    return ok(1) ? 1 : ok(-1) ? -1 : null;
  }
  private static beside(car: Car, side: number, k: number): P {
    const s = Math.sin(car.heading), c = Math.cos(car.heading);
    return { x: car.x + c * side * k + s * FRONT, z: car.z - s * side * k + c * FRONT };
  }

  /** `calm`: out for a check, not to arrest anyone. */
  constructor(readonly unit: number, car: Car & { y: number }, side: 1 | -1, public calm = false) {
    this.side = side;
    Object.assign(this, PoliceOfficer.beside(car, side, SEAT));
    this.y = car.y;
    this.sink = 0.55;
    this.heading = car.heading + (side * Math.PI) / 2;
  }

  /** The rider can't move any more. */
  get holding(): boolean {
    return this.rider !== null;
  }
  /** For the other players online (PlayerPresence.of). */
  get shared(): number[] {
    return [this.x, this.y - this.sink, this.z, this.heading, this.speed, this.rider && this.state !== 'stop' ? 1 : 0, this.cuffT ?? -1];
  }
  /** Time into the arrest (s), null before. */
  get cuffT(): number | null {
    return this.state === 'cuff' ? this.t : this.state === 'held' ? CUFF_SECS : null;
  }

  private set(s: OfficerState) {
    this.state = s;
    this.t = 0;
  }
  /** By the rider, for a check. */
  get talking(): boolean {
    return this.state === 'talk';
  }
  /** After all, the rider is to be arrested (or is running away): no more walking. */
  after() {
    this.calm = false;
    this.again = true;
    this.best = Infinity;
    this.bestT = this.lostT = 0;
    this.set('run');
  }
  /** The rider is free: back to the car. */
  release() {
    this.rider = null;
    this.again = false;
    if (this.state !== 'back' && this.state !== 'in') this.set('back');
  }

  /** One step; `car`: his (null: it is gone). 'caught': the rider is stopped; 'cuffed': arrested; 'gone': back in the car. */
  update(dt: number, p: OfficerRider, car: (Car & { y: number }) | null, world: OfficerWorld): 'caught' | 'cuffed' | 'gone' | null {
    this.t += dt;
    const dx = p.x - this.x, dz = p.z - this.z, d = Math.hypot(dx, dz), v = Math.hypot(p.vx, p.vz);
    switch (this.state) {
      case 'out':
      case 'in': {
        if (!car) {
          this.sink = 0;
          this.set('back');
          return null;
        }
        const k = Math.min(1, this.t / DOOR_SECS), out = this.state === 'out' ? smooth(k) : 1 - smooth(k);
        // (getting in: from where he stands by the door)
        const seat = PoliceOfficer.beside(car, this.side, SEAT), door = this.state === 'in' && this.from ? this.from : PoliceOfficer.beside(car, this.side, DOOR);
        this.x = seat.x + (door.x - seat.x) * out;
        this.z = seat.z + (door.z - seat.z) * out;
        this.y = getGroundHeight(this.x, this.z, car.y + 0.6);
        this.sink = 0.55 * (1 - out);
        this.speed = 0;
        if (this.state === 'in') this.heading += wrap(car.heading - this.heading) * Math.min(1, dt * 7);
        if (k < 1) return null;
        if (this.state === 'in') return 'gone';
        this.set(this.calm ? 'walk' : 'run');
        return null;
      }
      case 'walk': {
        const s = Math.sin(p.heading), c = Math.cos(p.heading);
        const tx = p.x + c * TALK_LEFT + s * TALK_AHEAD, tz = p.z - s * TALK_LEFT + c * TALK_AHEAD, g = Math.hypot(tx - this.x, tz - this.z);
        // (no nearer than that: something in his way, he speaks from there)
        if (g < 0.2 || (this.t > 7 && d < 3.5)) {
          this.set('talk');
          return null;
        }
        this.walk(dt, tx, tz, g < 0.8 ? 1.1 : OFFICER_WALK, world);
        return null;
      }
      case 'talk':
        this.speed = Math.max(0, this.speed - 6 * dt);
        this.face(dt * 0.5, Math.atan2(dx, dz));
        return null;
      case 'run': {
        // the rider off again (or out of reach): he gives up and goes back to his car
        const lost = p.hidden || Math.abs(p.y - this.y) > 5 || (p.mounted && !p.ragdoll && v > 4 && d > 6) || d > 34;
        this.lostT = lost ? this.lostT + dt : 0;
        if (this.lostT > 0.8) {
          this.lostT = 0;
          this.set('back');
          return null;
        }
        // (no way through: back, someone else tries from another car)
        this.bestT += dt;
        if (d < this.best - 0.25) [this.best, this.bestT] = [d, 0];
        if (this.bestT > 2.5 && v < 2.4) {
          this.blocked = true;
          this.again = false;
          this.set('back');
          return null;
        }
        this.walk(dt, p.x + p.vx * Math.min(0.5, d / 8), p.z + p.vz * Math.min(0.5, d / 8), d < 1.2 ? 1.5 : OFFICER_RUN, world);
        if (!p.hidden && Math.abs(p.y - this.y) < 1.6 && (d < 1.9 && (v < 2.4 || p.ragdoll) || d < 1.25 && v < 5.5)) {
          this.rider = { x: p.x, z: p.z, heading: p.heading };
          this.set('stop');
          return 'caught';
        }
        return null;
      }
      case 'stop': {
        // (off the board, or getting up: he waits beside them)
        this.rider = { x: p.x, z: p.z, heading: p.heading };
        if (d > CUFF_GAP + 0.25) this.walk(dt, p.x, p.z, Math.min(2.4, d * 2), world);
        else {
          this.speed = 0;
          this.face(dt, Math.atan2(dx, dz));
        }
        if (p.ragdoll || p.mounted || this.t < 0.45 || (d > CUFF_GAP + 0.6 && this.t < 2.5)) return null;
        this.from = { x: this.x, z: this.z, heading: this.heading, rh: p.heading };
        this.to = this.standBehind(Math.atan2(dx, dz), world);
        this.set('grab');
        return null;
      }
      case 'grab': {
        // they turn their back to him, he steps up behind them
        const f = this.from!, r = this.rider!, { heading: h, round, secs } = this.to, k = smooth(Math.min(1, this.t / secs));
        r.heading = f.rh + wrap(h - f.rh) * k;
        // (round the rider, never through them)
        const a = h - round * (1 - k), d0 = Math.hypot(r.x - f.x, r.z - f.z), gap = d0 + (CUFF_GAP - d0) * k;
        this.x = r.x - Math.sin(a) * gap;
        this.z = r.z - Math.cos(a) * gap;
        this.heading = f.heading + wrap(h - f.heading) * k;
        this.y = getGroundHeight(this.x, this.z, this.y + 0.6);
        this.speed = 0;
        if (this.t >= secs) {
          r.heading = this.heading = h;
          this.set('cuff');
        }
        return null;
      }
      case 'cuff':
        if (this.t < CUFF_SECS) return null;
        this.set('held');
        return 'cuffed';
      case 'held':
        return null;
      case 'back': {
        // (stopped again right there: at them again)
        if (this.t > 0.3 && car && !p.hidden && v < 1.4 && d < 12 && this.again) {
          this.best = Infinity;
          this.bestT = 0;
          this.set('run');
          return null;
        }
        if (!car) {
          // (no car any more: he walks off, out of the way)
          this.walk(dt, this.x - dx, this.z - dz, 2.2, world);
          return d > 60 || this.t > 20 ? 'gone' : null;
        }
        const door = PoliceOfficer.beside(car, this.side, DOOR), g = Math.hypot(door.x - this.x, door.z - this.z);
        // (something in the way of that door: by the other one)
        if (this.t > 7 && Math.floor(this.t / 7) !== Math.floor((this.t - dt) / 7)) this.side = this.side > 0 ? -1 : 1;
        this.walk(dt, door.x, door.z, this.calm ? OFFICER_WALK : g < 1.2 ? 2 : OFFICER_RUN * 0.8, world);
        if (g < 0.3) {
          this.from = { x: this.x, z: this.z, heading: this.heading, rh: 0 };
          this.set('in');
        }
        return null;
      }
    }
  }
  /** Still after the rider: he turns back if they stop near. */
  again = true;

  /** Where to stand behind the rider, clear of their board, the cars and the walls: the nearest way round to it. */
  private standBehind(heading: number, world: OfficerWorld): { heading: number; round: number; secs: number } {
    const r = this.rider!, cars = world.cars(r.x, r.z, 7);
    for (let k = 0; k <= 3; k += 0.25) for (const g of k ? [1, -1] : [1]) {
      const h = heading + g * k, q = { x: r.x - Math.sin(h) * CUFF_GAP, z: r.z - Math.cos(h) * CUFF_GAP };
      if (!cars.some((c) => inCar(q, c, BODY)) && !world.solid(q, BODY - 0.05, this.y + 0.4)) return { heading: h, round: g * k, secs: GRAB_SECS + k * 0.35 };
    }
    return { heading, round: 0, secs: GRAB_SECS };
  }

  private face(dt: number, to: number) {
    this.heading += Math.max(-9 * dt, Math.min(9 * dt, wrap(to - this.heading)));
  }

  /** Towards a point at `top` m/s at most, round what is in the way. */
  private walk(dt: number, tx: number, tz: number, top: number, world: OfficerWorld) {
    const d = Math.hypot(tx - this.x, tz - this.z);
    if (d < 0.02) {
      this.speed = 0;
      return;
    }
    const want = Math.atan2(tx - this.x, tz - this.z), look = Math.min(1.5, d), cars = world.cars(this.x, this.z, 7);
    // (`tight`: squeezed in between cars, just the next step, sideways)
    const free = (a: number, tight = false) => (tight ? [0.3, 0.6] : [0.4, 0.95, 1.5]).every((s) => {
      if (s > look + 0.3) return true;
      const m = tight ? BODY - 0.1 : BODY, q = { x: this.x + Math.sin(a) * Math.min(s, look), z: this.z + Math.cos(a) * Math.min(s, look) };
      return !cars.some((c) => inCar(q, c, m)) && !world.solid(q, m, this.y + 0.4);
    });
    // straight on; else round it by the side that turns him least, and by that side till he is past it
    const by = (g: number) => {
      for (const tight of [false, true]) for (let k = tight ? 0 : 0.3; k <= 2.7; k += 0.3) if (free(want + g * k, tight)) return k;
      return Infinity;
    };
    let dir = want, stuck = false;
    this.roundT -= dt;
    if (free(want)) {
      if (this.roundT <= 0) this.round = 0;
    } else {
      let k = this.round ? by(this.round) : Infinity;
      if (k === Infinity) {
        const l = by(1), r = by(-1);
        this.round = l <= r ? 1 : -1;
        k = Math.min(l, r);
      }
      if (k < Infinity) dir = want + this.round * k;
      else stuck = true;
      this.roundT = 0.4;
    }
    this.face(dt, dir);
    const v = Math.min(stuck ? 0.8 : top, Math.max(0.4, d * 5)) * Math.max(0.2, Math.cos(wrap(dir - this.heading)));
    this.speed += Math.max(-14 * dt, Math.min(9 * dt, v - this.speed));
    const step = Math.min(this.speed * dt, d), q = { x: this.x + Math.sin(this.heading) * step, z: this.z + Math.cos(this.heading) * step };
    world.solid(q, BODY - 0.02, this.y + 0.4);
    for (const c of cars) if (inCar(q, c, BODY - 0.06)) {
      // (never into the car: out by its nearest side)
      const s = Math.sin(c.heading), k = Math.cos(c.heading), a = (q.x - c.x) * s + (q.z - c.z) * k, b = (q.x - c.x) * k - (q.z - c.z) * s;
      const da = (c.l ?? 4.6) / 2 + BODY - 0.06 - Math.abs(a), db = (c.w ?? 1.9) / 2 + BODY - 0.06 - Math.abs(b), out = Math.min(da, db, step + 3 * dt);
      if (da < db) {
        q.x += s * Math.sign(a || 1) * out;
        q.z += k * Math.sign(a || 1) * out;
      } else {
        q.x += k * Math.sign(b || 1) * out;
        q.z -= s * Math.sign(b || 1) * out;
      }
    }
    // (pushed out of something as he runs: never faster than a sprint)
    const mx = q.x - this.x, mz = q.z - this.z, k = Math.min(1, (6 * dt) / (Math.hypot(mx, mz) || 1));
    this.x += mx * k;
    this.z += mz * k;
    this.y = getGroundHeight(this.x, this.z, this.y + 0.6);
  }
}
