// TENZA PILOT for the NPC hoverboarders near the player: a real board (the
// game's physics, HoverboardPhysics) under their feet and the shared model at
// the controls, one seat each in the same session as the player's. The NPC's
// own rules (PedestrianSystem) still say where they go, how fast at most and
// where to stop; the model drives under them, behind its guard, as it does for
// the player (ai/CoPilot.ts). Far away, on weak devices, for anything it never
// learnt (a wash, a kerbside post, a lane change…) or when it gets nowhere, the
// NPC rides the way it always did.
import { CoPilot, type LaneView } from '../../ai/CoPilot';
import { Tape, type ExperienceRecorder } from '../../ai/ExperienceRecorder';
import { DISTANCE } from '../../ai/follow';
import type { Mover } from '../../ai/observation';
import type { PilotMind, PilotSeat } from '../../ai/PilotMind';
import { HOVERBOARD_MODELS } from '../../data/hoverboards';
import { createDefaultGameState } from '../../systems/SaveSystem';
import { DRIVE_MODES, getEffectiveStats, getGameplayModifiers } from '../../utils/stats';
import { boardParams } from './boardParams';
import type { CollisionWorld } from './CollisionSystem';
import { HoverboardPhysics, holdThrottle, steerSpeedFactor, type BoardParams, type ControlInput, type StepEvents } from './HoverboardPhysics';
import { lanePos, turnPoint, type LaneState, type TurnPath } from './RiderNav';

/** Nearer than this to the player (m) an NPC may get the model; further than FAR it gives it back. */
export const NPC_PILOT_NEAR = 75;
const FAR = 95;
/** Seconds without getting anywhere (told to go) before the usual riding takes over, and for how long. */
const STUCK = 3;
const REST = 12;
/** Metres off their line where the plain steering has it all back (the hover lane's halves are narrow). */
const KEEP = 0.55;
/** Line drawn behind the rider and ahead (m). */
const BEHIND = 12;
const AHEAD = 130;

/** What this needs of an NPC (PedestrianSystem's). */
export interface PilotedRider extends LaneState {
  id: number; x: number; z: number; s: number; heading: number; v: number; boardId: number; cruise: number;
  turn: TurnPath | null; tu: number; planPath: TurnPath | null; hurryT?: number;
}
/** What their rules want now: speed (m/s), metres to where they have to stop (null: nowhere). */
export interface RiderOrder { target: number; stop: number | null; turnSpeed: number; hurry: number }

const paramsOf = new Map<number, (v: number) => BoardParams>();
/** A board of the shop, new, in standard mode, on a dry road. */
function boardAt(id: number): (v: number) => BoardParams {
  let f = paramsOf.get(id);
  if (!f) {
    const s = { ...createDefaultGameState(), equippedHoverboardId: id, equippedAccessoryIds: [] };
    const board = HOVERBOARD_MODELS.find((b) => b.id === id) ?? HOVERBOARD_MODELS[0], mods = getGameplayModifiers(s);
    const maxSpeed = (getEffectiveStats(s).totalMaxSpeed / 3.6) * DRIVE_MODES.standard.topSpeedMult, ratedHover = Math.max(0.03, ((board.floatingHeightCm ?? 10) * mods.hoverHeightMult) / 100);
    f = (speed) => boardParams({
      board, mode: DRIVE_MODES.standard, mods, maxSpeed, skate: null, overdrive: false, mu: 1, rainGrip: 1, fogGrip: 1, fixedHeight: null, ratedHover, speed,
      extraKg: 0, gyro: true, antiFall: false, health: 100, levitation: 100,
    });
    paramsOf.set(id, f);
  }
  return f;
}

export class NpcRide {
  readonly body: HoverboardPhysics;
  readonly co = new CoPilot(KEEP);
  /** Seconds it has been told to go and did not. */
  stuck = 0;
  private seat: PilotSeat;
  tape: Tape | null = null;
  private lane: LaneView | null = null;
  private key = '';
  private at = BEHIND;
  private paramsAt: (v: number) => BoardParams;
  private readonly control: ControlInput = { throttle: 0, brake: 0, steer: 0, jump: false, feetActive: true };

  constructor(p: PilotedRider, private mind: PilotMind, private world: CollisionWorld) {
    this.paramsAt = boardAt(p.boardId);
    this.body = new HoverboardPhysics(world);
    const b = this.body;
    b.teleport(p.x, p.z, p.heading);
    // (exactly where they were, at the speed they had)
    b.x = p.x;
    b.z = p.z;
    b.vx = Math.sin(p.heading) * p.v;
    b.vz = Math.cos(p.heading) * p.v;
    this.seat = mind.join((o, i) => this.co.observe(o, i));
  }
  /** Keeps its hard moments (the player agreed), or not any more (null). */
  record(rec: ExperienceRecorder | null) {
    if (Boolean(rec) === Boolean(this.tape)) return;
    this.tape = rec && new Tape('npc', rec);
    this.co.tap = this.tape?.see ?? null;
  }
  leave() {
    this.seat.leave();
  }

  /** The road they take: their lane, the bend they are going to take, the street after it. */
  private draw(p: PilotedRider, turnSpeed: number) {
    const t = p.turn ?? p.planPath;
    const key = `${p.axis}${p.dir}${p.road},${p.laneOff},${t ? `${t.kind}${t.startS}` : ''}`;
    if (this.key === key && this.lane && (t || this.lane.path.length - this.co.place.s > 75)) return;
    this.key = key;
    const pts: { x: number; z: number }[] = [], vmax: number[] = [];
    const add = (q: { x: number; z: number }, v = 99) => {
      pts.push({ x: q.x, z: q.z });
      vmax.push(v);
    };
    this.at = BEHIND;
    if (p.turn) {
      const a = turnPoint(p.turn, 0), l = Math.hypot(a.tx, a.tz) || 1;
      add({ x: a.x - (a.tx / l) * BEHIND, z: a.z - (a.tz / l) * BEHIND });
      this.at += p.tu * l;
    } else add(lanePos(p, p.s - p.dir * BEHIND));
    if (t) {
      for (let i = 0; i <= 12; i++) add(turnPoint(t, i / 12), turnSpeed);
      for (const d of [6, 20, 50, 100]) add(lanePos(t.next, t.next.s + t.next.dir * d));
    } else add(lanePos(p, p.s + p.dir * AHEAD));
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
    this.lane = { path: { pts, vmax, cum, kind: pts.map(() => 'lane' as const), length: cum[cum.length - 1], free: true, dest: null }, at: this.at, stopAt: null, plain: true, city: p.cruise, highway: p.cruise };
  }

  /** One frame: the board moves, `p.v` becomes its speed along the road. */
  step(p: PilotedRider, dt: number, now: number, o: RiderOrder, movers: readonly Mover[], after?: () => void): StepEvents {
    this.draw(p, o.turnSpeed);
    const b = this.body, c = this.control, lane = this.lane!, params = this.paramsAt(b.speed);
    lane.at = this.at;
    lane.city = lane.highway = p.cruise + o.hurry;
    this.co.look(lane, { body: b, params, movers: () => movers, distance: DISTANCE.npc, ray: (dx, dz, reach, r = 0.4, x = b.x, z = b.z) => this.world.castRay(x, z, dx, dz, reach, r, b.y + 0.1) });
    const { s } = this.co.place, track = this.co.line!;
    this.at = s;
    // (short of the line: past it, their rules no longer see the light)
    lane.stopAt = o.stop === null ? null : s + o.stop - 0.7;
    // The plain way to follow the line at the wanted speed: what the model answers to, and who drives when it has nothing to say
    const v = Math.max(0, b.forwardSpeed), q = track.at(s + 2.5 + v * 0.45);
    const dx = q.x - b.x, dz = q.z - b.z, d2 = dx * dx + dz * dz || 1;
    const left = dx * Math.cos(b.heading) - dz * Math.sin(b.heading); // (+ to the left, as the heading)
    c.steer = Math.max(-1, Math.min(1, -((2 * Math.max(1, v) * left) / d2) / Math.max(0.2, params.steerRate * steerSpeedFactor(v))));
    const a = (o.target - v) * 2.4;
    c.throttle = a > 0 ? Math.min(1, a / params.accel + holdThrottle(v, params.accel, params.maxSpeed)) : 0;
    c.brake = a < -0.2 ? Math.min(1, -a / params.brakeDecel) : 0;
    const g = this.co.time.guard;
    this.co.steer(dt, { control: c, targetKmh: o.target * 3.6 }, this.seat.answer(now));
    this.tape?.guard(dt, this.co.time.guard > g);
    // (standing at a light: the board stays in line)
    if (v < 0.25 && c.throttle === 0) c.steer = 0;
    const ev = b.stepMounted(dt, c, params, true, after);
    const h = track.at(s);
    p.v = Math.max(0, b.vx * h.hx + b.vz * h.hz);
    this.stuck = o.target > 1 && p.v < 0.3 ? this.stuck + dt : 0;
    return ev;
  }
}

/** Who among the NPCs has the model: the nearest ones, `max` at most, one session for all. */
export class NpcPilots<P extends PilotedRider> {
  readonly rides = new Map<P, NpcRide>();
  /** How many at once (0: none, by the graphics quality). */
  max = 0;
  /** Tests: on a machine of any speed. */
  anySpeed = false;
  clock = () => performance.now();
  /** Records their hard moments: only when the player agreed. */
  recorder: ExperienceRecorder | null = null;
  readonly stats = { taken: 0, stuck: 0, far: 0, pilot: 0, usual: 0, guard: 0 };
  private mind: PilotMind | null = null;
  private state: 'idle' | 'loading' | 'none' | 'ready' = 'idle';
  private frame = 1 / 60;
  private check = 0;
  private resting = new Map<number, number>();

  /** Tests: this model instead of the downloaded one. */
  use(mind: PilotMind) {
    this.mind = mind;
    this.state = 'ready';
  }
  get ready() {
    return this.state === 'ready' && Boolean(this.mind?.alive);
  }

  /** Every frame, before the NPCs move: who takes the model, who gives it back. `ok`: a moment for it, `calm`: a good one to start. */
  update(dt: number, world: CollisionWorld | null, riders: () => { p: P; d: number }[], ok: (p: P) => boolean, calm: (p: P) => boolean = () => true) {
    this.frame += (dt - this.frame) * Math.min(1, dt);
    // (under about 25 images a second the machine has better things to do)
    const able = world !== null && this.max > 0 && (this.anySpeed || this.frame < (this.rides.size ? 1 / 22 : 1 / 28));
    if (!able) {
      this.clear();
      return;
    }
    for (const [p, r] of [...this.rides]) if (!ok(p) || r.stuck > STUCK) {
      if (r.stuck > STUCK) {
        this.stats.stuck++;
        r.tape?.keep('stuck');
        this.resting.set(p.id, this.clock() + REST * 1000);
      }
      this.release(p);
    }
    if ((this.check -= dt) <= 0) {
      this.check = 0.4;
      const near = riders(), now = this.clock();
      if (near.length && this.state === 'idle') this.load();
      if (this.ready) {
        const has = new Map(near.map((q) => [q.p, q.d]));
        for (const p of [...this.rides.keys()]) if ((has.get(p) ?? Infinity) > FAR) {
          this.stats.far++;
          this.release(p);
        }
        for (const [id, t] of this.resting) if (t < now) this.resting.delete(id);
        near.sort((a, b) => a.d - b.d);
        for (const { p, d } of near) {
          if (this.rides.size >= this.max || d > NPC_PILOT_NEAR) break;
          if (this.rides.has(p) || this.resting.has(p.id) || !ok(p) || !calm(p)) continue;
          this.rides.set(p, new NpcRide(p, this.mind!, world!));
          this.stats.taken++;
        }
      }
    }
    for (const r of this.rides.values()) r.record(this.recorder);
    if (this.rides.size) void this.mind!.update(this.clock());
  }

  private load() {
    this.state = 'loading';
    // (a visitor who asked to spare their data keeps the usual NPCs)
    if ((globalThis.navigator as { connection?: { saveData?: boolean } } | undefined)?.connection?.saveData) {
      this.state = 'none';
      return;
    }
    import('../../ai/pilotEngine').then((m) => m.loadPilot()).catch(() => null).then((m) => {
      this.mind = m;
      this.state = m ? 'ready' : 'none';
    });
  }

  release(p: P) {
    const r = this.rides.get(p);
    if (!r) return;
    this.stats.pilot += r.co.time.pilot;
    this.stats.usual += r.co.time.usual;
    this.stats.guard += r.co.time.guard;
    r.leave();
    this.rides.delete(p);
    this.onRelease?.(p, r);
  }
  clear() {
    for (const p of [...this.rides.keys()]) this.release(p);
  }
  onRelease: ((p: P, r: NpcRide) => void) | null = null;

  /** Bumps of the riders with the model (the tests and the debug hook read them). */
  readonly hits = { vehicles: 0, things: 0, people: 0 };
  hit(p: P, what: keyof NpcPilots<P>['hits']) {
    const r = this.rides.get(p);
    if (!r) return;
    this.hits[what]++;
    r.tape?.keep('hit');
  }

  /** For the debug hooks. */
  status() {
    let pilot = this.stats.pilot, usual = this.stats.usual, guard = this.stats.guard;
    for (const r of this.rides.values()) {
      pilot += r.co.time.pilot;
      usual += r.co.time.usual;
      guard += r.co.time.guard;
    }
    return { hits: { ...this.hits }, state: this.state, max: this.max, now: this.rides.size, driving: [...this.rides.values()].filter((r) => r.co.driver === 'pilot').length, taken: this.stats.taken, stuck: this.stats.stuck, pilotShare: pilot / Math.max(1e-6, pilot + usual), guardShare: guard / Math.max(1e-6, pilot + usual) };
  }
}
