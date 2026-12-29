// TENZA PILOT for the player's autopilot, and for the NPCs near them (engine/NpcPilots). The usual autopilot (AutopilotSystem)
// keeps the route, the lights, the lanes and the speed not to go over; the model
// holds the steering and the pedals under that speed, behind its guard. Whenever
// the model has nothing sure to say, or the moment is not one it learnt (backing
// off, a lane held for a car, off its line, faster than it ever rode), the usual
// autopilot drives, as without the model.
import type { AutopilotOutput } from '../game/engine/AutopilotSystem';
import type { LanePath } from '../game/engine/RoutePlanner';
import { alone } from './calm';
import { DISTANCE, wantedGap } from './follow';
import { guard, lookout, standing } from './guard';
import type { Mover, PilotBody, PilotSense } from './observation';
import { observeAll } from './observation';
import { Overtake, type Lanes } from './overtake';
import type { PilotAnswer } from './PilotMind';
import { Track } from './track';
import type { BoardParams } from '../game/engine/HoverboardPhysics';

/** Free width on each side of the line (m), as on the lab's city trips. */
const HALF = 1.7;
/** Beyond this the lab never went (m/s). */
const FASTEST = 34;
/** With a free road, the autopilot's pedal is the least it presses: wholly so after this long (s). */
const BOLD = 0.5;
/** Face to face with someone on foot, each waiting for the other: this long (s). */
const POLITE = 6;
/** The pedals follow what is asked within this (s), and rest this long between the throttle and a soft brake (s). */
const FOOT = 0.12, REST = 0.35;
/** With nobody to go round, share of the steering that is the autopilot's: the model swayed about its line for nothing. */
const STEADY = 0.95;
/** The steering follows what is asked within this (s). */
const HAND = 0.1;

/** Somebody standing in the way, a few metres ahead. */
const toGoRound = (o: PilotSense) => o.movers.some((m) => {
  const dx = m.x - o.body.x, dz = m.z - o.body.z, fx = Math.sin(o.body.heading), fz = Math.cos(o.body.heading), ahead = dx * fx + dz * fz;
  return standing(m) && ahead > 0 && ahead < 8 && Math.abs(dx * fz - dz * fx) < 1.8;
});

/** What the autopilot tells of its line, for the model. */
export interface LaneView {
  path: Pick<LanePath, 'pts' | 'vmax' | 'kind' | 'cum' | 'length' | 'free' | 'dest'>;
  /** Metres done along it. */
  at: number;
  /** Where it has to stop for a light or a STOP sign (m along it). */
  stopAt: number | null;
  /** It follows its line plainly: nothing being dodged, no lane held. */
  plain: boolean;
  /** Set speeds (m/s): town, highway. */
  city: number;
  highway: number;
}

export interface CoPilotWorld {
  body: PilotBody;
  params: BoardParams;
  movers: () => readonly Mover[];
  ray: PilotSense['ray'];
  /** Metres to keep behind whoever is in front. */
  distance?: number;
}

export type Driver = 'pilot' | 'usual';

export class CoPilot {
  /** Who drives now, and since the start (s each). */
  driver: Driver = 'usual';
  readonly time = { pilot: 0, usual: 0, guard: 0 };
  private track: Track | null = null;
  private made: LaneView['path'] | null = null;
  private speeds = '';
  private s = 0;
  private lat = 0;
  private lane: LaneView | null = null;
  private last = { drive: 0, steer: 0 };
  private waiting = 0;
  private stuck = 0;
  private back = 0;
  /** 0 … 1: how sure it is that the road is free. */
  private bold = 0;
  /** Where the foot is (-1 … 1), which pedal it pressed last, seconds off both. */
  private foot = 0;
  private pedal = 0;
  private rest = 0;
  /** 1: nobody on foot nor standing near its way; 0: the model has someone to mind. */
  private calm = 0;
  /** Where the steering is. */
  private hand = 0;
  private world: CoPilotWorld | null = null;
  readonly passing = new Overtake();
  /** Told of what the model is shown (ExperienceRecorder, with the player's agreement only). */
  tap: ((out: Float32Array, at: number) => void) | null = null;

  /**
   * `keep`: free metres on each side of the line in a narrow lane (an NPC's
   * half of the hover lane; the lab's narrowest was 1.6): off the line, the
   * plain steering comes back in little by little, all of it at the edge.
   */
  constructor(private keep: number | null = null) {}

  /** The lanes to ask the autopilot for: the player's, or the left one to go past somebody slow (by itself with the model only; the button, always). */
  lanes(dt: number, own: Lanes, top: number, able: boolean): Lanes {
    const { track, lane, world } = this;
    return this.passing.lanes(dt, own, (able || this.passing.byHand) && track && lane && world ? { track, s: this.s, body: world.body, lane, movers: world.movers(), distance: world.distance ?? DISTANCE.usual, top } : null, able);
  }

  /** Where the board is on the line, and the line itself. */
  get place() {
    return { s: this.s, lat: this.lat };
  }
  get line() {
    return this.track;
  }

  reset() {
    this.track = this.made = this.lane = this.world = null;
    this.waiting = this.stuck = this.back = this.bold = this.foot = this.pedal = this.rest = this.calm = this.hand = 0;
    this.last = { drive: 0, steer: 0 };
    this.driver = 'usual';
    this.passing.reset();
  }

  /** Where things are this frame; before the model is asked. */
  look(lane: LaneView | null, world: CoPilotWorld) {
    this.world = world;
    this.lane = lane;
    if (!lane) return;
    const speeds = `${lane.city.toFixed(1)},${lane.highway.toFixed(1)}`;
    if (this.made !== lane.path || this.speeds !== speeds) {
      const { path } = lane;
      if (path.pts.length < 2 || path.length < 3) {
        this.track = null;
        return;
      }
      // (speeds: the road's, and never over what the player set)
      this.track = new Track(path.pts, HALF, lane.city, path.kind);
      const t = this.track;
      let j = 1;
      for (let i = 0; i < t.n; i++) {
        while (j < path.cum.length - 1 && path.cum[j] < i) j++;
        const set = path.kind[j] === 'highway' ? lane.highway : lane.city;
        // (the 0 at the destination is the end of the track, not a limit)
        t.limit[i] = Math.min(set, path.vmax[j] > 0.5 ? path.vmax[j] : set);
      }
      this.made = path;
      this.speeds = speeds;
    }
    const t = this.track!, pos = t.project(world.body.x, world.body.z, lane.at, 12, 15);
    this.s = pos.s;
    this.lat = pos.lat;
  }

  private sense(): PilotSense | null {
    const { track, lane, world } = this;
    if (!track || !lane || !world) return null;
    return {
      body: world.body, params: world.params, track, s: this.s, lat: this.lat, stopAt: lane.stopAt, final: !lane.path.free && lane.path.dest !== null,
      last: this.last, movers: world.movers(), ray: world.ray, distance: world.distance,
    };
  }

  /** For the model's seat: writes what the board sees; false: not a moment for the model. */
  observe(out: Float32Array, at: number): boolean {
    const o = this.fit() ? this.sense() : null;
    if (!o) return false;
    observeAll(o, out, at);
    this.tap?.(out, at);
    return true;
  }

  /** Is this a moment it learnt? */
  private fit(): boolean {
    const { lane, world } = this;
    if (!lane || !world || !this.track || !lane.plain) return false;
    const b = world.body, q = this.track.at(this.s);
    const v = Math.hypot(b.vx, b.vz);
    return !b.airborne && v < FASTEST && Math.abs(this.lat) < HALF && Math.sin(b.heading) * q.hx + Math.cos(b.heading) * q.hz > 0.5;
  }

  /** Nobody on or near our way for the next seconds; somebody well ahead going our way does not count, out of the distance to keep. */
  private free(o: PilotSense): boolean {
    const b = o.body, v = Math.hypot(b.vx, b.vz), far = 14 + 2 * v, keep = wantedGap(o.distance ?? DISTANCE.usual, v);
    return !o.movers.some((m) => {
      if (Math.hypot(m.x - b.x, m.z - b.z) > Math.max(far, keep) + m.hl) return false;
      const p = o.track.project(m.x, m.z, o.s, 10, far + keep);
      if (p.s < o.s - 2 || Math.abs(p.lat - o.lat) > 3 + m.hw) return false;
      const q = o.track.at(p.s), along = m.speed * (Math.sin(m.heading) * q.hx + Math.cos(m.heading) * q.hz);
      // (a rider going our way is followed like a car)
      return (m.hw < 0.6 && along < 2.5) || along < v - 4 || p.s - m.hl - 0.6 - o.s < keep;
    });
  }

  /** The foot: never from the throttle to a light touch of the brake and back at once. A real braking (`now`: the autopilot's too) is not held back. */
  private smooth(dt: number, want: number, now: boolean): number {
    const side = want > 0.05 ? 1 : want < -0.05 ? -1 : 0;
    if (side && side !== this.pedal && want > -0.35 && !now) {
      this.rest += dt;
      if (this.rest < REST && this.pedal) want = 0;
      else {
        this.pedal = side;
        this.rest = 0;
      }
    } else {
      this.rest = 0;
      if (side) this.pedal = side;
    }
    this.foot += (want - this.foot) * (want < -0.35 || (now && want < this.foot) ? 1 : Math.min(1, dt / FOOT));
    return this.foot;
  }

  /** The autopilot's answer `ap`, with the model's in it when it can be (dt in s). */
  steer(dt: number, ap: Pick<AutopilotOutput, 'control' | 'targetKmh'>, answer: PilotAnswer | null) {
    const usual = ap.control.throttle - ap.control.brake;
    const o = answer && this.fit() ? this.sense() : null;
    // (back to the model only after a second of calm: no wavering between the two)
    this.back = o ? this.back + dt : 0;
    if (!o || this.back < (this.time.pilot > 0 ? 1 : 0.2)) {
      this.driver = 'usual';
      this.time.usual += dt;
      const plain = { drive: Math.max(-1, Math.min(1, usual)), steer: ap.control.steer };
      // (an NPC's plain steering looks at nothing by itself: the guard does; the player's autopilot does: a last look at what its curve goes onto)
      const all = this.sense(), g = all ? (this.keep !== null ? guard : lookout)(all, plain) : null;
      if (g?.why) {
        ap.control.throttle = Math.max(0, g.drive);
        ap.control.brake = Math.max(0, -g.drive);
        this.time.guard += dt;
      }
      this.last = g ? { drive: g.drive, steer: g.steer } : plain;
      this.foot = this.last.drive;
      this.hand = this.last.steer;
      return;
    }
    const target = ap.targetKmh / 3.6, v = Math.max(0, o.body.vx * Math.sin(o.body.heading) + o.body.vz * Math.cos(o.body.heading));
    let drive = answer!.drive;
    // Never faster than the autopilot would: its brakes count, and its speed (told to stay: it stays)
    // (coming to that speed, its pedal counts more and more: no jumping from one to the other; still gathering speed, its aim climbs with the board: not held back by it)
    // (under it already, a brake still pressed is only the autopilot catching up with a board it does not hold; braking already: a wider margin, no wavering)
    const brakes = ap.control.brake > 0.04 && v > target - (this.foot < -0.02 ? 1.2 : 0.4);
    if (brakes || target < 0.05) drive = Math.min(drive, usual);
    else drive = Math.min(drive, drive + (Math.min(drive, usual) - drive) * Math.max(0, Math.min(1, (v - target + (o.track.limitAt(o.s) - v > 0.1 && usual >= 0 ? 0 : 0.3)) / 0.4)));
    const clear = target > 1.2 && !brakes && this.free(o);
    // Told to go and staying there: the autopilot pulls away (at once when nobody is near)
    this.waiting = target > 1.2 && v < 0.6 && drive < 0.1 ? this.waiting + dt : Math.max(0, this.waiting - dt * 3);
    if (this.waiting > (clear ? 0.3 : 1.2)) drive = usual;
    // (the player only: the NPCs have their own manners) Told to stay for long with no light nor STOP sign: someone waits for us as we wait for them; gently on, if the guard lets it
    this.stuck = this.keep === null && target < 0.05 && v < 0.6 && (o.stopAt === null || o.stopAt - o.s > 6) && (!o.final || o.track.length - o.s > 8) ? this.stuck + dt : 0;
    if (this.stuck > POLITE) drive = 0.35;
    // A free road: as bold as the autopilot (alone, the model dawdled, and did not hold the speed the player chose)
    this.bold = clear ? Math.min(1, this.bold + dt / BOLD) : 0;
    if (usual > drive) drive += (usual - drive) * this.bold;
    let steer = answer!.steer;
    this.calm = Math.max(0, Math.min(1, this.calm + (alone(o) ? dt * 1.5 : -dt * 5)));
    steer += (ap.control.steer - steer) * STEADY * this.calm;
    // (the player's, standing where it is told to stay: as the autopilot stands. The model turned the board on the spot, across its lane; only somebody to go round is its business)
    if (this.keep === null && target < 0.05 && v < 0.3 && this.stuck <= POLITE && !toGoRound(o)) steer = ap.control.steer;
    // (a hand, not a switch: the model answers ten times a second)
    steer = this.hand += (steer - this.hand) * Math.min(1, dt / HAND);
    if (this.keep !== null) steer += (ap.control.steer - steer) * Math.max(0, Math.min(1, (Math.abs(this.lat) - 0.15) / (this.keep - 0.15)));
    const g = guard(o, { drive: this.smooth(dt, drive, brakes && usual < -0.15), steer });
    // (the guard's foot is quicker)
    if (g.drive < this.foot) this.foot = g.drive;
    if (g.why && g.why !== 'speed') this.time.guard += dt;
    ap.control.throttle = g.drive > 0.02 ? g.drive : 0;
    ap.control.brake = g.drive < -0.02 ? -g.drive : 0;
    ap.control.steer = g.steer;
    this.last = { drive: g.drive, steer: g.steer };
    this.driver = 'pilot';
    this.time.pilot += dt;
  }
}
