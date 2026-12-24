// TENZA PILOT on the player's board: fetches the model the first time it is
// asked for, gives it its seat, and lets it hold the controls of the autopilot
// (ai/CoPilot.ts). Without the model (still coming, not available here), the
// usual autopilot drives alone.
import { CoPilot, type CoPilotWorld } from '../../ai/CoPilot';
import { Tape, type ExperienceRecorder } from '../../ai/ExperienceRecorder';
import type { Lanes } from '../../ai/overtake';
import type { PilotMind, PilotSeat } from '../../ai/PilotMind';
import { senseView, type SensorView } from '../../ai/sensors';
import type { Telemetry } from '../../systems/telemetry';
import type { GameState } from '../../types';
import type { AutopilotOutput, AutopilotSystem } from './AutopilotSystem';

/** TENZA PILOT comes with the Elite Ultra insurance, and with nothing else. */
export const hasTenzaPilot = (s: Pick<GameState, 'subscriptionTier'>) => s.subscriptionTier === 'elite';

export class PilotRide {
  readonly co = new CoPilot();
  private mind: PilotMind | null = null;
  private seat: PilotSeat | null = null;
  private state: 'idle' | 'loading' | 'none' | 'ready' = 'idle';
  private on = false;
  private tape: Tape | null = null;
  /** What it was last given to see, and whether it follows a line there. */
  private world: CoPilotWorld | null = null;
  private onLine = false;

  /** Fetched as soon as it is switched on (not at the first corner). */
  prepare(s: Pick<GameState, 'tenzaPilot' | 'subscriptionTier'>) {
    this.on = Boolean(s.tenzaPilot) && hasTenzaPilot(s);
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

  /** Lanes to ask the autopilot for: the player's own, or the left one to go past somebody slow. */
  lanes(dt: number, own: Lanes, top: number): Lanes {
    return this.co.lanes(dt, own, top, this.seat !== null && Boolean(this.mind?.alive));
  }

  /** The autopilot has worked out `out`: the model takes the controls in it when it can. */
  drive(dt: number, ap: AutopilotSystem, out: AutopilotOutput, world: CoPilotWorld) {
    if (!this.on || !this.mind || out.arrived || out.disengage) {
      this.release();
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

  /** Not riding with the autopilot (any more). */
  release() {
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
