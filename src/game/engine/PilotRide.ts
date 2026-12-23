// TENZA PILOT on the player's board: fetches the model the first time it is
// asked for, gives it its seat, and lets it hold the controls of the autopilot
// (ai/CoPilot.ts). Without the model (still coming, not available here), the
// usual autopilot drives alone.
import { CoPilot, type CoPilotWorld } from '../../ai/CoPilot';
import type { PilotMind, PilotSeat } from '../../ai/PilotMind';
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

  /** The autopilot has worked out `out`: the model takes the controls in it when it can. */
  drive(dt: number, ap: AutopilotSystem, out: AutopilotOutput, world: CoPilotWorld) {
    if (!this.on || !this.mind || out.arrived || out.disengage) {
      this.release();
      return;
    }
    const now = performance.now();
    this.co.look(ap.lane, world);
    this.seat ??= this.mind.join((o, at) => this.co.observe(o, at));
    void this.mind.update(now);
    this.co.steer(dt, out, this.seat.answer(now));
  }

  /** Not riding with the autopilot (any more). */
  release() {
    if (!this.seat) return;
    this.seat.leave();
    this.seat = null;
    this.co.reset();
  }

  /** For the HUD. */
  status(): Telemetry['tenzaPilot'] {
    if (!this.on) return 'off';
    if (this.state !== 'ready' || !this.mind?.alive) return this.state === 'loading' ? 'loading' : 'none';
    return this.co.driver;
  }
}
