// TENZA PILOT on the player's board: fetches the model the first time it is
// asked for, gives it its seat, and lets it hold the controls of the autopilot
// (ai/CoPilot.ts). Without the model (still coming, not available here), the
// usual autopilot drives alone. In "Auto" mode, so it does off the highway, or on the long trips (PilotTrip.ts).
import { CoPilot, type CoPilotWorld } from '../../ai/CoPilot';
import { Tape, type ExperienceRecorder } from '../../ai/ExperienceRecorder';
import { GiveWay, type PoliceNear, type Rider } from '../../ai/giveWay';
import type { Lanes } from '../../ai/overtake';
import type { PilotMind, PilotSeat } from '../../ai/PilotMind';
import { senseView, type SensorView } from '../../ai/sensors';
import type { Telemetry } from '../../systems/telemetry';
import type { GameState } from '../../types';
import type { AutopilotOutput, AutopilotSystem } from './AutopilotSystem';
import { PilotRoad, PilotTrip, forAi, type AutoBy, type RoadKind, type TripKind } from './PilotTrip';

/** TENZA PILOT comes with the Elite Ultra insurance, and with nothing else. */
export const hasTenzaPilot = (s: Pick<GameState, 'subscriptionTier'>) => s.subscriptionTier === 'elite';

export class PilotRide {
  readonly co = new CoPilot();
  /** Making way for the police (whoever drives, the usual autopilot too). */
  readonly way = new GiveWay();
  private mind: PilotMind | null = null;
  private seat: PilotSeat | null = null;
  private state: 'idle' | 'loading' | 'none' | 'ready' = 'idle';
  private on = false;
  /** "Auto" mode, by the road or by the trip's length; whether the player was told who drives now. */
  private auto: AutoBy | null = null;
  private told = false;
  readonly trip = new PilotTrip();
  private road = new PilotRoad();
  private tape: Tape | null = null;
  /** What it was last given to see, and whether it follows a line there. */
  private world: CoPilotWorld | null = null;
  private onLine = false;

  /** Fetched as soon as it is switched on (not at the first corner). */
  prepare(s: Pick<GameState, 'tenzaPilot' | 'tenzaPilotAuto' | 'tenzaPilotAutoBy' | 'subscriptionTier'>) {
    this.on = Boolean(s.tenzaPilot) && hasTenzaPilot(s);
    const auto = this.on && s.tenzaPilotAuto ? s.tenzaPilotAutoBy ?? 'road' : null;
    if (auto !== this.auto) this.told = false;
    this.auto = auto;
    if (!this.on || this.state !== 'idle') return;
    this.state = 'loading';
    import('../../ai/pilotEngine').then((m) => m.loadPilot()).catch(() => null).then((m) => {
      this.mind = m;
      this.state = m ? 'ready' : 'none';
    });
  }

  /** Keeps its hard moments (the player agreed), or not any more (null). */
  record(rec: ExperienceRecorder | null) {
    if (Boolean(rec) === Boolean(this.tape)) return;
    this.tape = rec && new Tape('pilot', rec);
    this.co.tap = this.tape?.see ?? null;
  }
  /** It hit something, fell, or the player took over while it was driving. */
  mishap(kind: 'hit' | 'fall' | 'takeover') {
    if (this.seat && this.co.driver === 'pilot') this.tape?.keep(kind);
  }

  /** Lanes to ask the autopilot for: the player's own, the left one to go past somebody slow, the right one when the police comes from behind. */
  lanes(dt: number, own: Lanes, top: number, me: Rider, police: readonly PoliceNear[]): Lanes {
    this.way.update(dt, me, police);
    if (this.way.on) {
      this.co.passing.reset();
      return this.way.lanes(own);
    }
    return this.co.lanes(dt, own, top, this.seat !== null && Boolean(this.mind?.alive));
  }

  /** The autopilot has worked out `out`: the model takes the controls in it when it can. */
  drive(dt: number, ap: AutopilotSystem, out: AutopilotOutput, world: CoPilotWorld, dest: { x: number; z: number } | null = null, highway = false) {
    const was = this.kind;
    this.trip.update(dt, Math.hypot(world.body.vx, world.body.vz), dest, out.plan);
    this.road.update(dt, highway);
    if (this.kind !== was) this.told = false;
    // (the "Overtake" button works without the model too: it needs the line and who rides on it)
    if (this.co.passing.byHand) this.co.look(ap.lane, world);
    if (!this.on || !this.mind || out.arrived || out.disengage || (this.auto && !forAi(this.kind))) {
      this.leave();
      return;
    }
    const now = performance.now();
    this.co.look(ap.lane, world);
    this.world = world;
    this.onLine = ap.lane !== null;
    this.seat ??= this.mind.join((o, at) => this.co.observe(o, at));
    void this.mind.update(now);
    const g = this.co.time.guard;
    this.co.steer(dt, out, this.seat.answer(now));
    this.tape?.guard(dt, this.co.time.guard > g);
  }

  /** What "Auto" mode decides by now (the trip's length in the other modes: nobody asks). */
  get kind(): TripKind | RoadKind | null {
    return this.auto === 'road' ? this.road.kind : this.trip.kind;
  }

  /** "Auto" mode: who drives, to be told once each time it changes (null: nothing new to say). */
  news(): { kind: TripKind | RoadKind; km: number } | null {
    const { kind } = this;
    if (!this.auto || this.told || kind === null || kind === 'free' || (forAi(kind) && this.state !== 'ready')) return null;
    this.told = true;
    return { kind, km: (this.trip.length ?? 0) / 1000 };
  }

  /** The "Overtake" button: 0 nothing asked, 1 looking for a gap, 2 going past. */
  get passing() {
    return this.co.passing;
  }

  /** Not riding with the autopilot (any more); `pause`: only for a moment (a fall), it is still the same trip. */
  release(pause = false) {
    this.way.reset();
    this.co.passing.reset();
    if (!pause) {
      this.trip.reset();
      this.road.reset();
      this.told = false;
    }
    this.leave();
  }
  private leave() {
    this.world = null;
    if (!this.seat) return;
    this.seat.leave();
    this.seat = null;
    this.co.reset();
    this.tape?.clear();
  }

  /** What its cameras and sensors see now (the panel of the HUD); null: it is not at work. */
  view(): SensorView | null {
    const { world, co } = this;
    return world && senseView({ body: world.body, movers: world.movers(), ray: world.ray, ...(this.onLine && co.line ? { track: co.line, ...co.place } : {}) });
  }

  /** For the HUD. */
  status(): Telemetry['tenzaPilot'] {
    if (!this.on) return 'off';
    if (this.state !== 'ready' || !this.mind?.alive) return this.state === 'loading' ? 'loading' : 'none';
    return this.co.driver;
  }
}
