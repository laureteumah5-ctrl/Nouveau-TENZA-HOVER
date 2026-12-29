// One pilot on one scenario of the training lab: the game's own physics and
// collisions (HoverboardPhysics, CollisionWorld), what moves around, the stops,
// the reward and the end of the trip. No picture is drawn: thousands of trips a
// minute. Everything follows from the scenario's seed.
import { HoverboardPhysics, sureBrakes, type BoardParams, type ControlInput } from '../../src/game/engine/HoverboardPhysics';
import { iceAt } from '../../src/systems/Climate';
import { CAR_DIMS } from '../../src/game/engine/CarModels';
import { carSpeedStep, followSpeedCity } from '../../src/game/engine/TrafficSystem';
import { observeAll, type Mover, type PilotSense } from '../../src/ai/observation';
import { alone } from '../../src/ai/calm';
import { DISTANCE, following, keeping, leadOf, wantedGap } from '../../src/ai/follow';
import { guard, standing, TOLERANCE } from '../../src/ai/guard';
import { REWARD } from './reward';
import { boardOf } from './board';
import type { ActorPlan, Scenario } from './scenarios';

/** Time between two decisions (s). */
export const DECISION = 0.1;
/** Seconds to drop back behind someone met too close. */
const SETTLE = 8;
/** Halted this near to a STOP sign (m), it counts. */
const SIGN = 3.5;
/** Looked for this far ahead on the line after a step (m; more with the speed). */
const REACH = 4;
/** Reach of the rider's body (m), as in the game's physics. */
const BODY = 0.55;
export const OUTCOMES = ['running', 'arrived', 'crash', 'hitVehicle', 'hitPerson', 'fell', 'offTrack', 'tooLong'] as const;
export type Outcome = (typeof OUTCOMES)[number];

interface Actor extends Mover { plan: ActorPlan; /** another pilot of the same road */ mate?: LabEnv; s: number; lat: number; v: number; started: boolean; walked: number; /** a walker stepping aside (m along the road) */ aside?: number }
interface StopState { s: number; passed: boolean; red: boolean; since: number; go: boolean; waited: number }

/** Another pilot, as the others see it: a hoverboarder. */
const MATE: ActorPlan = { type: 'rider', s: 0, lat: 0, dir: 1, speed: 0 };

export interface TripStats {
  outcome: Outcome; time: number; progress: number; reds: number; maxLat: number; meanSpeed: number; reward: number; /** share of the time above the posted limit (2 % and 0.1 m/s let pass) */ over: number; /** seconds more than 5 km/h above it */ fast: number; /** share of the decisions where the guard braked */ guard: number;
  /** Seconds behind someone (once there was time to settle), and seconds of them at the distance asked for, or more (10 % let pass); mean of distance / distance asked for. */
  behind: number; kept: number; ratio: number;
  /** Swaying on straight road with nobody to go round (m/s sideways, mean). */ sway: number;
}

export class LabEnv {
  phys!: HoverboardPhysics;
  sc!: Scenario;
  params!: BoardParams;
  actors: Actor[] = [];
  stops: StopState[] = [];
  t = 0;
  s = 0;
  lat = 0;
  outcome: Outcome = 'running';
  reds = 0;
  readonly last = { drive: 0, steer: 0 };
  private paramsAt!: ReturnType<typeof boardOf>;
  /** How icy it is under the board (0 … 1), as the game follows it. */
  under = 0;
  private total = 0;
  private dist = 0;
  /** On straight road, nobody to go round: metres moved sideways, seconds. */
  private side = { way: 0, time: 0 };
  private maxLat = 0;
  private over = 0;
  /** Seconds over the limit by more than what is tolerated (a trip may start too fast: from when it is down to it). */
  private fast = 0;
  private settled = false;
  private near = { since: 0, behind: 0, kept: 0, ratio: 0 };
  hit: Outcome | null = null;
  /** Frames of the game between two decisions: 1 (fastest), up to 6 (a game at 60 images a second). */
  frames = 1;
  /** The game's guard between the pilot and the board (src/ai/guard.ts); how often it braked. */
  guarded = false;
  braked = 0;
  private readonly control: ControlInput = { throttle: 0, brake: 0, steer: 0, jump: false, feetActive: true };

  reset(sc: Scenario) {
    this.sc = sc;
    this.phys = new HoverboardPhysics(sc.world);
    // (the only draw of the physics: where its little wobble starts)
    (this.phys as unknown as { noiseT: number }).noiseT = sc.seed % 100;
    this.paramsAt = boardOf(sc.board, sc.ground);
    const from = sc.start.s ?? 0, q = sc.track.at(from);
    const h = Math.atan2(q.hx, q.hz) - sc.start.turn;
    this.phys.teleport(q.x - q.hz * sc.start.lat, q.z + q.hx * sc.start.lat, h);
    this.phys.vx = Math.sin(h) * sc.start.speed;
    this.phys.vz = Math.cos(h) * sc.start.speed;
    this.side = { way: 0, time: 0 };
    this.t = this.total = this.dist = this.maxLat = this.over = this.fast = this.reds = this.braked = 0;
    this.near = { since: 0, behind: 0, kept: 0, ratio: 0 };
    this.outcome = 'running';
    this.hit = null;
    this.settled = false;
    this.last.drive = this.last.steer = 0;
    this.under = iceAt(sc.ground.ice ?? 0, this.phys.x, this.phys.z);
    this.params = this.paramsAt(sc.start.speed, this.under);
    this.actors = sc.actors.map((plan) => {
      const d = plan.size ? { l: plan.size[0], w: plan.size[1] } : plan.type === 'car' ? CAR_DIMS.sedan : null;
      const a: Actor = { plan, s: plan.s, lat: plan.lat, v: plan.type === 'walker' ? 0 : plan.s < 0 ? Math.min(plan.speed, sc.start.speed) : plan.speed, started: plan.type !== 'walker', walked: 0, x: 0, z: 0, heading: 0, speed: 0, hl: d ? d.l / 2 : 0.45, hw: d ? d.w / 2 : 0.35 };
      this.place(a);
      return a;
    });
    this.stops = sc.stops.map((l) => ({ s: l.s, passed: l.s < from, red: !l.red || l.red(0), since: 0, go: false, waited: 0 }));
    const pos = sc.track.project(this.phys.x, this.phys.z, from);
    this.s = pos.s;
    this.lat = pos.lat;
  }

  /** The other pilots of the road, where they are now. */
  meet(all: Iterable<LabEnv>) {
    this.actors.length = this.sc.actors.length;
    for (const e of all) {
      if (e === this) continue;
      const b = e.phys, v = b.forwardSpeed;
      this.actors.push({ plan: MATE, mate: e, s: 0, lat: 0, v, started: true, walked: 0, x: b.x, z: b.z, heading: b.heading, speed: v, hl: 0.45, hw: 0.35 });
    }
  }

  private place(a: Actor) {
    const { plan } = a;
    const q = this.sc.track.at(Math.max(0, a.s));
    const back = (a.s < 0 ? a.s : 0) + (a.aside ?? 0); // (behind the start: straight on before it)
    a.x = q.x - q.hz * a.lat + q.hx * back;
    a.z = q.z + q.hx * a.lat + q.hz * back;
    // walkers go across, the others along
    a.heading = plan.type === 'walker' ? Math.atan2(-q.hz * plan.dir, q.hx * plan.dir) : Math.atan2(q.hx * plan.dir, q.hz * plan.dir);
    a.speed = a.v;
  }

  moveActors(h: number) {
    const me = this.s;
    for (const a of this.actors) {
      const p = a.plan;
      if (a.mate) {
        a.x += Math.sin(a.heading) * a.v * h;
        a.z += Math.cos(a.heading) * a.v * h;
        continue;
      }
      if (p.type === 'walker') {
        if (!a.started && p.s - me < p.trigger! && p.s > me) a.started = true;
        if (a.started && a.walked < (p.walk ?? Math.abs(p.lat) * 2 + 1)) {
          // (as in the game: a slow step while someone is right in front, PedestrianSystem.blockerAhead)
          const near = this.inFront(a) !== null;
          a.v = near ? p.speed * 0.2 : p.speed;
          // (and aside, away from them: past somebody standing there, not into them. 0.9 m in the game, and here bodies are 0.3 m wider)
          const q = this.sc.track.at(Math.max(0, a.s)), at = (this.phys.x - a.x) * q.hx + (this.phys.z - a.z) * q.hz, side = a.aside ?? 0;
          a.aside = near ? Math.max(-1.2, Math.min(1.2, side - (Math.sign(at) || 1) * h * 2)) : Math.hypot(this.phys.x - a.x, this.phys.z - a.z) < 1.9 ? side : side * Math.exp(-h * 1.5); // (still beside them: not back yet)
          a.lat += p.dir * a.v * h;
          a.walked += a.v * h;
        } else a.v = 0;
      } else {
        // A driver: its own speed, sudden braking at times, never into who is in front
        let want = Math.min(p.speed, this.sc.track.speedAt(Math.max(0, a.s), 2.2) || p.speed);
        if (p.siren) want = Math.min(p.speed, Math.sqrt(12 / Math.max(0.001, Math.abs(this.sc.track.curvature(Math.max(0, a.s))))));
        if (p.brakeAt !== undefined && this.t > p.brakeAt && this.t < p.brakeAt + p.brakeFor!) want = 0;
        let gap = Infinity;
        for (const b of this.actors) {
          if (b === a || !b.started || Math.abs(b.lat - a.lat) > 1.6) continue;
          const d = (b.s - a.s) * p.dir - b.hl - a.hl;
          if (d > -1 && d < gap) gap = d;
        }
        if (p.siren === true) {
          // (over to the left of whoever it catches up with, then back)
          const d = me - a.s, by = d > -9 && d < 14 + a.v * 1.5 ? Math.min(-1.2, this.lat - 2.6) : 0;
          a.lat += Math.max(-2.2 * h, Math.min(2.2 * h, by - a.lat));
        }
        if (Math.abs(this.lat - a.lat) < 1.9) {
          const d = (me - a.s) * p.dir - a.hl - 0.6;
          if (d > -1 && d < gap) gap = d;
        }
        if (p.dir > 0) for (const l of this.stops) if (l.red && !l.passed && l.s > a.s + a.hl) gap = Math.min(gap, l.s - a.s - a.hl + 1.5);
        want = Math.min(want, Math.sqrt((p.siren ? this.phys.speed ** 2 : 0) + 2 * 3 * Math.max(0, gap - 2.5)));
        const hard = gap < 6 ? 8 : p.brakeAt !== undefined && want === 0 ? 6 : 4;
        // Whoever is in front of its nose, on this road or on one that crosses it: the game's own rule (TrafficSystem)
        const seen = this.inFront(a), v = a.v;
        a.v += Math.max(-hard * h, Math.min(2.5 * h, want - a.v));
        if (seen !== null && !(p.siren && this.lat - a.lat > 1.9)) a.v = Math.min(a.v, carSpeedStep(v, followSpeedCity(want, a.hl * 2, v, seen, Math.max(0, this.phys.vx * Math.sin(a.heading) + this.phys.vz * Math.cos(a.heading))), h));
        a.v = Math.max(0, a.v);
        a.s += a.v * p.dir * h;
      }
      this.place(a);
    }
  }

  /** Metres to the rider straight ahead of a driver (TrafficSystem.gapAhead) or of someone on foot, or null: nobody there. */
  private inFront(a: Actor): number | null {
    const dx = this.phys.x - a.x, dz = this.phys.z - a.z, fx = Math.sin(a.heading), fz = Math.cos(a.heading);
    const ahead = dx * fx + dz * fz;
    const [reach, side] = a.plan.type === 'car' ? [30, 2.4] : a.plan.type === 'rider' ? [12, 0.95] : [3.5, 1.2];
    if (ahead > 0 && ahead < reach && Math.abs(-dx * fz + dz * fx) < side) return ahead;
    // (round a bend: along the curve it drives)
    if (a.plan.type === 'walker' || Math.hypot(dx, dz) > reach) return null;
    for (let d = 1.6; d < reach; d += 1.6) {
      const q = this.sc.track.at(Math.max(0, a.s + d * a.plan.dir));
      if (Math.hypot(this.phys.x - (q.x - q.hz * a.lat), this.phys.z - (q.z + q.hx * a.lat)) < side) return d;
    }
    return null;
  }

  /** The rider's body against what moves (as TrafficSystem and PedestrianSystem do). */
  touchActors() {
    const b = this.phys;
    for (const a of this.actors) {
      const dx = b.x - a.x, dz = b.z - a.z;
      if (Math.abs(dx) > 6 || Math.abs(dz) > 6) continue;
      const s = Math.sin(a.heading), c = Math.cos(a.heading);
      if (Math.abs(dx * c - dz * s) < a.hw + BODY && Math.abs(dx * s + dz * c) < a.hl + BODY) {
        // (between two pilots: the fault of the one that rides onto the other, not of the one ridden into)
        if (a.mate && b.vx * dx + b.vz * dz > -0.05) continue;
        this.hit ??= a.plan.type === 'walker' ? 'hitPerson' : 'hitVehicle';
        return;
      }
    }
  }

  /** Next line to stop at, or null: red light not yet let go, STOP sign not yet marked. */
  stopAt(): number | null {
    for (const l of this.stops) if (!l.passed && l.red && !l.go) return l.s;
    return null;
  }

  updateStops(dt = DECISION) {
    const v = Math.max(0, this.phys.forwardSpeed);
    this.stops.forEach((l, i) => {
      if (l.passed) return;
      const light = this.sc.stops[i].red;
      const d = l.s - this.s;
      if (light) {
        const red = light(this.t);
        if (red && !l.red) {
          l.since = this.t;
          // Too close to stop when it changes: it goes on through, as with an amber light
          l.go = d < (v * v) / (2 * 0.45 * sureBrakes(this.params)) + v * 0.3;
        }
        if (!red || this.t - l.since > 3) l.go = false;
        l.red = red;
      } else if (d < SIGN && v < 0.5) {
        l.waited += dt;
        if (l.waited > 0.6) l.red = false;
      }
      if (this.s > l.s + 0.3) {
        l.passed = true;
        if (l.red && !l.go) this.reds++;
      }
    });
  }

  /** The ice under the board after dt seconds. */
  slip(dt: number): number {
    const { ice } = this.sc.ground;
    if (ice) this.under += (iceAt(ice, this.phys.x, this.phys.z) - this.under) * Math.min(1, dt * 8);
    return this.under;
  }

  /** `drive` (+ throttle, - brake) and `steer` (+ right), -1 … 1. Returns the reward. */
  step(drive: number, steer: number): number {
    drive = Math.max(-1, Math.min(1, drive));
    steer = Math.max(-1, Math.min(1, steer));
    const c = this.control, tr = this.sc.track, b = this.phys;
    let kept = false;
    if (this.guarded) {
      const g = guard(this.sense(), { drive, steer });
      drive = g.drive;
      // (held at the limit: its speed says so already, not a rescue)
      kept = g.why !== null && g.why !== 'speed';
      if (kept) this.braked++;
    }
    c.throttle = drive > 0.02 ? drive : 0;
    c.brake = drive < -0.02 ? -drive : 0;
    c.steer = steer;
    const dt = DECISION / this.frames;
    this.params = this.paramsAt(b.speed, this.slip(dt));
    const s0 = this.s, reds0 = this.reds;
    let fell = false, impact = 0;
    for (let f = 0; f < this.frames && !this.hit; f++) {
      if (f > 0) this.params = this.paramsAt(b.speed, this.slip(dt));
      // (as many moments as the physics takes: what moves is met at each of them)
      const n = Math.max(1, Math.min(10, Math.max(Math.ceil((b.speed * dt) / 0.6), Math.ceil(dt / 0.02))));
      const ev = b.stepMounted(dt, c, this.params, true, () => {
        this.moveActors(dt / n);
        this.touchActors();
      });
      fell ||= ev.fell || (ev.landingSpeed > 15 && !this.params.fallImmune);
      impact = Math.max(impact, ev.impactSpeed);
    }
    this.t += DECISION;
    // (no further ahead than it can have ridden: where a road folds back, it was taken to be on the other branch, 24 m on)
    const pos = tr.project(b.x, b.z, s0, 8, REACH + b.speed * DECISION * 3);
    const aside = Math.abs(pos.lat - this.lat);
    this.s = pos.s;
    this.lat = pos.lat;
    this.updateStops();

    const v = Math.max(0, b.forwardSpeed), allowed = Math.max(0.8, tr.speedAt(this.s, this.params.steerRate));
    const ref = Math.max(0.8, Math.min(allowed, this.params.maxSpeed));
    const lead = leadOf(this.sense()), want = wantedGap(this.sc.distance ?? DISTANCE.usual, v), behind = lead !== null && following(lead.gap, want);
    const over = Math.max(0, v / allowed - 1.02), share = v / (behind ? Math.min(ref, Math.max(1, lead.speed)) : ref);
    if (behind) this.follow(lead.gap, want, v);
    else this.near.since = 0;
    let r = REWARD.progress * Math.max(-1, Math.min(1, (this.s - s0) / (ref * DECISION)));
    r += REWARD.pace * (v <= allowed ? Math.min(1, share) ** 2 : Math.max(0, 1 - (v / allowed - 1) / 0.05));
    if (behind && v > 0.5) r += REWARD.keep * keeping(lead.gap, want);
    r -= REWARD.overspeed * Math.min(1, over);
    r -= REWARD.offset * Math.min(4, (this.lat / tr.halfWidth) ** 2) + REWARD.centre * Math.min(0.5, Math.abs(this.lat) / tr.halfWidth);
    r -= REWARD.steerJerk * (steer - this.last.steer) ** 2 + REWARD.driveJerk * (drive - this.last.drive) ** 2;
    // (going round someone is no swaying)
    if (v > 2 && Math.abs(tr.curvature(this.s)) < 0.004 && alone(this.sense())) {
      this.side.way += aside;
      this.side.time += DECISION;
      r -= REWARD.sway * Math.min(1, aside / DECISION);
    }
    r -= REWARD.lateral * Math.max(0, Math.abs(b.lateralG) - 0.5);
    r -= REWARD.balance * Math.max(0, Math.abs(b.balance) / this.params.balanceTolerance - 0.4);
    if (kept) r -= REWARD.guard;
    if (v < 0.5 && this.nothingToWaitFor()) r -= REWARD.idle;
    if (this.dangerTime() < 1.6) r -= REWARD.danger;
    r -= REWARD.near * this.nearness();
    this.last.drive = drive;
    this.last.steer = steer;
    this.dist += Math.max(0, this.s - s0);
    this.maxLat = Math.max(this.maxLat, Math.abs(this.lat));
    if (v > tr.limitAt(this.s) * 1.02 + 0.1) this.over += DECISION;
    if (v <= tr.limitAt(this.s) + TOLERANCE) this.settled = true;
    else if (this.settled) this.fast += DECISION;

    if (this.reds > reds0) r += REWARD.ranRed;
    let o: Outcome = 'running';
    if (this.hit) o = this.hit;
    else if (fell) o = 'fell';
    else if (impact > 1.5) o = 'crash';
    else if (Math.abs(this.lat) > tr.halfWidth + 0.8) o = 'offTrack';
    else if (this.s > tr.length - 2.5 && v < 1.2) o = 'arrived';
    else if (this.s >= tr.length - 0.01 && v > 1.2) o = 'offTrack'; // (rode past the destination)
    else if (this.t > this.sc.time) o = 'tooLong';
    if (o !== 'running') r += REWARD[o];
    this.outcome = o;
    this.total += r;
    return r;
  }

  /** Marks of the distance kept. Someone met closer than asked: some seconds to drop back first. */
  private follow(gap: number, want: number, v: number) {
    const n = this.near;
    n.since += DECISION;
    if (n.since < SETTLE || v < 2) return;
    n.behind += DECISION;
    n.ratio += (DECISION * gap) / want;
    if (gap >= 0.9 * want) n.kept += DECISION;
  }

  private nothingToWaitFor(): boolean {
    const stop = this.stopAt();
    // A STOP sign only counts when the board halts near it: further back it would wait for ever (candidate 7 did, 1 time in 40)
    const sign = this.stops.findIndex((l) => !l.passed && l.red && !l.go);
    if (stop !== null && !this.sc.stops[sign].red && stop - this.s > SIGN - 0.3 && stop - this.s < 12) return guard(this.sense(), { drive: 0.4, steer: 0 }).why !== 'mover';
    if ((stop !== null && stop - this.s < 5) || this.sc.track.length - this.s < 4) return false;
    const o = this.sense(), why = guard(o, { drive: 1, steer: 0 }).why;
    if (why !== 'mover' || (stop !== null && stop - this.s < 40)) return why === null;
    // Someone standing in the lane, with room to go round them: they may stand there for ever
    const ahead = o.movers.filter((m) => Math.hypot(m.x - o.body.x, m.z - o.body.z) < 9).map((m) => ({ m, at: this.sc.track.project(m.x, m.z, this.s + 4, 8, 12) })).filter((x) => x.at.s > this.s - 0.5);
    const free = this.sc.track.halfWidth - 0.3;
    return ahead.length > 0 && ahead.every(({ m }) => standing(m)) && [1, -1].some((side) => ahead.every(({ at }) => free >= Math.abs(at.lat + side * 1.25) || Math.abs(at.lat) > free + 1.25));
  }

  /** Seconds before touching what is straight ahead, at this speed. */
  private dangerTime(): number {
    const b = this.phys, v = b.forwardSpeed;
    if (v < 1) return Infinity;
    const fx = Math.sin(b.heading), fz = Math.cos(b.heading);
    let t = this.sc.world.castRay(b.x, b.z, fx, fz, v * 1.6, 0.45, b.y + 0.1) / v;
    for (const a of this.actors) {
      const dx = a.x - b.x, dz = a.z - b.z;
      const f = dx * fx + dz * fz, side = Math.abs(-dx * fz + dz * fx);
      if (f < 0 || side > a.hw + 0.7) continue;
      const closing = v - a.v * (Math.sin(a.heading) * fx + Math.cos(a.heading) * fz);
      if (closing > 0.5) t = Math.min(t, Math.max(0, f - a.hl - 0.6) / closing);
    }
    return t;
  }

  /** 0 … 1: how close this ride is about to pass to someone or to a vehicle, if both go on as they do. */
  private nearness(): number {
    const b = this.phys;
    if (b.speed < 1) return 0;
    let worst = 0;
    for (const a of this.actors) {
      const sin = Math.sin(a.heading), cos = Math.cos(a.heading);
      const x = a.x - b.x, z = a.z - b.z, vx = a.v * sin - b.vx, vz = a.v * cos - b.vz, vv = vx * vx + vz * vz;
      if (vv < 0.5) continue;
      const t = Math.max(0, -(x * vx + z * vz) / vv);
      if (t <= 0 || t > 2.5) continue;
      // The gap at the closest moment, from the other's outline
      const cx = x + vx * t, cz = z + vz * t;
      const gap = Math.hypot(Math.max(0, Math.abs(cx * sin + cz * cos) - a.hl), Math.max(0, Math.abs(cx * cos - cz * sin) - a.hw)) - 0.4;
      if (gap < 0.9) worst = Math.max(worst, (1 - Math.max(0, gap) / 0.9) * (1 - t / 2.5));
    }
    return worst;
  }

  private readonly sensed = {} as PilotSense;
  sense(): PilotSense {
    const o = this.sensed, w = this.sc.world, b = this.phys;
    o.body = b;
    o.params = this.params;
    o.track = this.sc.track;
    o.s = this.s;
    o.lat = this.lat;
    o.stopAt = this.stopAt();
    o.final = true;
    o.last = this.last;
    o.movers = this.actors;
    o.distance = this.sc.distance;
    o.ray = (dx, dz, reach, r = 0.4, x = b.x, z = b.z) => w.castRay(x, z, dx, dz, reach, r, b.y + 0.1);
    return o;
  }
  observe(out: Float32Array, at = 0) {
    observeAll(this.sense(), out, at);
  }

  stats(): TripStats {
    return { outcome: this.outcome, time: this.t, progress: Math.min(1, this.s / (this.sc.track.length - 2.5)), reds: this.reds, maxLat: this.maxLat, meanSpeed: this.dist / Math.max(0.1, this.t), reward: this.total, over: this.over / Math.max(DECISION, this.t), fast: this.fast, sway: this.side.way / Math.max(1, this.side.time), guard: this.braked / Math.max(1, this.t / DECISION), behind: this.near.behind, kept: this.near.kept, ratio: this.near.ratio };
  }
  /** Arrived, no red light run: what counts as a success. */
  get success(): boolean {
    return this.outcome === 'arrived' && this.reds === 0;
  }
}
