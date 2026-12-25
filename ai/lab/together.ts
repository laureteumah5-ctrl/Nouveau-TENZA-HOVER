// Several pilots on the same road: each one is a full pilot (its own board, its
// own speed), and what the others meet. They follow each other, wait at the same
// lights, come the other way, and go round the same people standing there.
import { CollisionWorld } from '../../src/game/engine/CollisionSystem';
import { Track } from '../../src/ai/track';
import { BOARD_IDS, DRY, boardOf, type LabBoard } from './board';
import { DECISION, type LabEnv, type TripStats } from './LabEnv';
import { Rng } from './rng';
import { DISTANCES, Pen, TOGETHER, crossesItself, sideOf, type ActorPlan, type Scenario, type StopLine } from './scenarios';

/** Pilots on one road at most; pilots of a road of the exam. */
export const SEATS = 6, EXAM_SEATS = 4;
/** After that many trips, a road closes: the next ones find a new one. */
const TRIPS = 18;

export class Road {
  readonly riders = new Set<LabEnv>();
  joined = 0;
  /** Seconds since it opened: the clock of its lights. */
  private t = 0;
  private readonly limit: number;
  private readonly half: number;
  private readonly lanes: Track[];
  private readonly lights: { at: { x: number; z: number }; way: number; red: (t: number) => boolean }[] = [];
  private readonly people: { x: number; z: number }[] = [];
  private readonly world = new CollisionWorld();

  constructor(readonly seed: number, readonly hard: number) {
    const r = new Rng(seed * 31 + 14);
    this.limit = r.pick(hard < 0.35 ? [20, 30, 40, 50] : [30, 40, 50, 70, 90]) / 3.6;
    this.half = r.range(1.8, 2.8);
    const len = Math.min(700, 90 + this.limit * r.range(14, 26)), apart = 2 * this.half + r.range(0.3, 1.6);
    let mine: Track;
    // (never one that comes back onto itself: the two ways would cross)
    do {
      const pen = new Pen(r);
      pen.straight(r.range(20, 40));
      for (let left = len; left > 0;) {
        const before = pen.pts.length;
        if (r.chance(0.5)) pen.bend(r.range(120, 25) * (1 - 0.4 * hard) + 16, r.sign() * r.range(0.2, 0.9));
        else pen.straight(r.range(15, 50));
        for (let i = before; i < pen.pts.length; i++) left -= Math.hypot(pen.pts[i].x - pen.pts[i - 1].x, pen.pts[i].z - pen.pts[i - 1].z);
      }
      mine = new Track(pen.pts, this.half, this.limit);
    } while (crossesItself(mine, apart + 2 * this.half + 3));
    const back = Array.from({ length: Math.floor(mine.length / 2) + 1 }, (_, i) => sideOf(mine, i * 2, -apart)).reverse();
    this.lanes = [mine, new Track(back, this.half, this.limit)];
    this.lanes.forEach((lane, way) => {
      if (r.chance(0.6)) for (let s = r.range(50, 120); s < lane.length - 20; s += r.range(80, 180)) {
        const cycle = r.range(14, 26), red = cycle * r.range(0.35, 0.6), off = r.range(0, cycle);
        this.lights.push({ at: lane.at(s), way, red: (t) => (t + off) % cycle < red });
      }
      // Someone standing in the lane: always room to go round them on the inside of it
      if (r.chance(0.5)) for (let s = r.range(60, 120); s < lane.length - 25; s += r.range(70, 160)) {
        const p = sideOf(lane, s, r.range(Math.max(0.2, 2 - this.half), this.half + 0.2) * r.sign());
        // (never two across from each other, nor one where the others queue for a light: no way through there)
        const clear = (q: { x: number; z: number }, d: number) => Math.hypot(q.x - p.x, q.z - p.z) > d;
        if (this.people.every((q) => clear(q, 10)) && this.lights.every((l) => l.way !== way || clear(l.at, 30))) this.people.push(p);
      }
    });
  }

  get open(): boolean {
    return this.riders.size < SEATS && this.joined < TRIPS;
  }

  /** Puts a pilot on the road, where there is room for it; false: nowhere, for now. */
  join(env: LabEnv, distance?: number): boolean {
    const k = this.joined, r = new Rng(this.seed * 97 + k * 13 + 5);
    const board: LabBoard = { id: r.pick(BOARD_IDS), mode: r.pick(['eco', 'standard', 'standard', 'sport'] as const), gyro: r.chance(0.9), accessories: [] };
    const p0 = boardOf(board, DRY)(5);
    // (each rides at the speed its player chose, up to the limit)
    const speed = this.limit * r.range(0.5, 1), ref = Math.max(1.5, Math.min(speed, p0.maxSpeed));
    for (let tries = 0; tries < 12; tries++) {
      const way = r.chance(0.7) ? 0 : 1, lane = this.lanes[way], s = r.range(0, tries < 6 ? 0.35 : 0.6) * lane.length, v = r.chance(0.5) ? 0 : ref * r.range(0.1, 0.7);
      const q = lane.at(s), free = (d: number) => (p: { x: number; z: number }) => Math.hypot(p.x - q.x, p.z - q.z) > d;
      const room = 9 + v * v / 5;
      if (!this.people.every(free(room + 4))) continue;
      if (![...this.riders].every((e) => free(Math.max(room, 9 + e.phys.speed ** 2 / 5))(e.phys))) continue;
      const track = new Track(Array.from({ length: Math.floor(lane.length) + 1 }, (_, i) => lane.at(i)), this.half, speed);
      const since = this.t, stops: StopLine[] = this.lights.filter((l) => l.way === way).map((l) => ({ s: track.project(l.at.x, l.at.z, 0, 0, track.length).s, red: (t) => l.red(since + t) }));
      const actors = this.people.map((p): ActorPlan => {
        const at = track.project(p.x, p.z, 0, 0, track.length);
        return { type: 'walker', s: at.s, lat: at.lat, dir: 1, speed: 0, trigger: 0 };
      });
      const left = track.length - s;
      const sc: Scenario = {
        kind: TOGETHER, seed: this.seed, hard: this.hard, distance: distance ?? DISTANCES[(this.seed + k) % DISTANCES.length], track, world: this.world, board, ground: DRY, actors, stops,
        start: { s, lat: r.range(-0.4, 0.4), turn: r.range(-1, 1) * 0.1, speed: v },
        // (the slowest of them may be in front all the way)
        time: 40 + (2.2 * left) / Math.max(1.5, Math.min(2.5, p0.maxSpeed), 0.5 * ref) + 24 * stops.length + 6 * actors.length, clock: 0,
      };
      env.reset(sc);
      this.joined++;
      this.riders.add(env);
      return true;
    }
    return false;
  }

  leave(env: LabEnv) {
    this.riders.delete(env);
  }

  /** Shows each pilot where the others are now. Between two decisions they go on as they do (LabEnv.moveActors). */
  meet() {
    for (const e of this.riders) e.meet(this.riders);
  }

  /** A decision has gone by for everyone. */
  tick() {
    this.t += DECISION;
  }
}

/** One road of the exam from beginning to end, the same pilot at every board. */
export function roadTrip(seed: number, hard: number, drive: (e: LabEnv) => { drive: number; steer: number }, envs: LabEnv[], distance?: number): (TripStats & { ok: boolean })[] {
  const road = new Road(seed, hard), on = envs.filter((e) => road.join(e, distance));
  road.meet();
  while (road.riders.size) {
    const now = [...road.riders].map((e) => ({ e, a: drive(e) }));
    for (const { e, a } of now) e.step(a.drive, a.steer);
    for (const { e } of now) if (e.outcome !== 'running') road.leave(e);
    road.tick();
    road.meet();
  }
  return on.map((e) => ({ ...e.stats(), ok: e.success }));
}
