// TENZA PILOT for the player's autopilot, and for the NPCs near them (engine/NpcPilots). The usual autopilot (AutopilotSystem)
// keeps the route, the lights, the lanes and the speed not to go over; the model
// holds the steering and the pedals under that speed, behind its guard. Whenever
// the model has nothing sure to say, or the moment is not one it learnt (backing
// off, a lane held for a car, off its line, faster than it ever rode), the usual
// autopilot drives, as without the model.
import type { AutopilotOutput } from '../game/engine/AutopilotSystem';
import type { LanePath } from '../game/engine/RoutePlanner';
import { guard } from './guard';
import type { Mover, PilotBody, PilotSense } from './observation';
import { observeAll } from './observation';
import type { PilotAnswer } from './PilotMind';
import { Track } from './track';
import type { BoardParams } from '../game/engine/HoverboardPhysics';

/** Free width on each side of the line (m), as on the lab's city trips. */
const HALF = 1.7;
/** Beyond this the lab never went (m/s). */
const FASTEST = 34;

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
  private back = 0;
  private world: CoPilotWorld | null = null;
  /** Told of what the model is shown (ExperienceRecorder, with the player's agreement only). */
  tap: ((out: Float32Array, at: number) => void) | null = null;

  /**
   * `keep`: free metres on each side of the line in a narrow lane (an NPC's
   * half of the hover lane; the lab's narrowest was 1.6): off the line, the
   * plain steering comes back in little by little, all of it at the edge.
   */
  constructor(private keep: number | null = null) {}

  /** Where the board is on the line, and the line itself. */
  get place() {
    return { s: this.s, lat: this.lat };
  }
  get line() {
    return this.track;
  }

  reset() {
    this.track = this.made = this.lane = this.world = null;
    this.waiting = this.back = 0;
    this.last = { drive: 0, steer: 0 };
    this.driver = 'usual';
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
      // (an NPC's plain steering looks at nothing by itself: the guard does)
      const all = this.keep !== null ? this.sense() : null, g = all ? guard(all, plain) : null;
      if (g?.why) {
        ap.control.throttle = Math.max(0, g.drive);
        ap.control.brake = Math.max(0, -g.drive);
        this.time.guard += dt;
      }
      this.last = g ? { drive: g.drive, steer: g.steer } : plain;
      return;
    }
    const target = ap.targetKmh / 3.6, v = Math.max(0, o.body.vx * Math.sin(o.body.heading) + o.body.vz * Math.cos(o.body.heading));
    let drive = answer!.drive;
    // Never faster than the autopilot would: its brakes count, and its speed (told to stay: it stays)
    if (ap.control.brake > 0.04 || v > target + 0.3 || target < 0.05) drive = Math.min(drive, usual);
    // Told to go and staying there: the autopilot pulls away
    this.waiting = target > 1.2 && v < 0.6 && drive < 0.1 ? this.waiting + dt : Math.max(0, this.waiting - dt * 3);
    if (this.waiting > 1.2) drive = usual;
    let steer = answer!.steer;
    if (this.keep !== null) steer += (ap.control.steer - steer) * Math.max(0, Math.min(1, (Math.abs(this.lat) - 0.15) / (this.keep - 0.15)));
    const g = guard(o, { drive, steer });
    if (g.why) this.time.guard += dt;
    ap.control.throttle = g.drive > 0.02 ? g.drive : 0;
    ap.control.brake = g.drive < -0.02 ? -g.drive : 0;
    ap.control.steer = g.steer;
    this.last = { drive: g.drive, steer: g.steer };
    this.driver = 'pilot';
    this.time.pilot += dt;
  }
}
