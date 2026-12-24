// Records experiences in the game, once the player agreed (systems/experiences.ts):
// the player's own riding in the city, and the hard moments of TENZA PILOT, for
// the player or for an NPC. Always the last few seconds, in memory; most are
// forgotten, the ones that teach something are handed over, a few at most.
import { EXP_FRAME, EXP_MAX, EXP_MIN, EXP_RATE, verdictOn, type ExpKind, type ExpRefusal, type ExpWho, type Experience } from './experience';
import { OBS_SIZE } from './observation';
import { AFTER, asSeenByPilot, type RiddenMoment } from './riddenLine';

/** At least this long (s) between two of a kind. */
const GAP: Record<ExpKind, number> = { good: 40, avoided: 8, hit: 4, fall: 4, guard: 25, takeover: 8, stuck: 30 };
/** At most this many in a row, then one a minute. */
const BURST = 10;
const REFILL = 60;
/** After a hit or a fall, the riding that follows is no example (s). */
const SHAKEN = 4;

/** What the model saw and answered, for one it drives: hooked on CoPilot.tap. */
export class Tape {
  private rows: Float32Array[] = [];
  private at = -Infinity;
  /** `guarded`: seconds the guard has been braking in this moment; `calm`: seconds since. */
  private guarded = 0;
  private calm = 0;
  constructor(readonly who: ExpWho, private rec: ExperienceRecorder) {}

  see = (o: Float32Array, at: number) => {
    const t = this.rec.time;
    if (this.rec.paused || t - this.at > 2.5 / EXP_RATE) this.clear();
    this.at = t;
    const row = new Float32Array(EXP_FRAME);
    row.set(o.subarray(at, at + OBS_SIZE));
    // (an observation holds the answer to the one before)
    const before = this.rows[this.rows.length - 1];
    if (before) before.set([row[14], row[15]], OBS_SIZE);
    this.rows.push(row);
    if (this.rows.length > EXP_MAX + 1) this.rows.shift();
  };
  /** Each frame: the guard is braking (or not). Told of once it is over. */
  guard(dt: number, braking: boolean) {
    if (braking) {
      this.guarded += dt;
      this.calm = 0;
    } else if (this.guarded > 0 && (this.calm += dt) > 1) {
      if (this.guarded > 0.4) this.keep('guard');
      this.guarded = this.calm = 0;
    }
  }
  /** Something happened: the last seconds are worth keeping. */
  keep(kind: ExpKind) {
    const rows = this.rows.slice(0, -1);
    if (rows.length >= EXP_MIN) {
      const f = new Float32Array(rows.length * EXP_FRAME);
      rows.forEach((r, i) => f.set(r, i * EXP_FRAME));
      this.rec.offer({ who: this.who, kind, frames: f });
    }
    this.clear();
  }
  clear() {
    this.rows = [];
    this.guarded = this.calm = 0;
  }
}

export class ExperienceRecorder {
  /** Game time (s). */
  time = 0;
  /** Another player is near: nothing is kept (they were not asked). */
  paused = false;
  /** Figures (settings, tests). */
  readonly seen: Record<ExpKind, number> = { good: 0, avoided: 0, hit: 0, fall: 0, guard: 0, takeover: 0, stuck: 0 };
  private ride: RiddenMoment[] = [];
  private next = 0;
  private since: Partial<Record<ExpKind, number>> = {};
  private left = BURST;
  private shaken = 0;

  /** The player rides by themselves where it can be looked at (this frame). */
  riding = false;

  /** `refused`: a lesson, asked for by the player (systems/experiences.ts): everything they ride is looked at, and what is no example is told why. */
  constructor(private emit: (e: Experience) => void, private refused?: (why: ExpRefusal) => void) {}

  /** Every frame, first. */
  tick(dt: number, someoneNear: boolean) {
    this.time += dt;
    this.left = Math.min(BURST, this.left + dt / REFILL);
    this.shaken = Math.max(0, this.shaken - dt);
    this.paused = someoneNear;
    if (someoneNear) this.ride = [];
  }

  /** The player rides by themselves: looked at ten times a second only (`moment` is asked for then). Null: not a ride to look at. */
  player(moment: (() => RiddenMoment) | null) {
    this.riding = moment !== null && !this.paused;
    if (!moment || this.paused) {
      this.ride = [];
      return;
    }
    if (this.time < this.next) return;
    // (a pause, or put back somewhere else: another ride)
    if (this.time - this.next > 2.5 / EXP_RATE) this.ride = [];
    this.next = Math.max(this.next + 1 / EXP_RATE, this.time + 0.5 / EXP_RATE);
    const m = moment(), last = this.ride[this.ride.length - 1];
    if (last && Math.hypot(m.body.x - last.body.x, m.body.z - last.body.z) > 15) this.ride = [];
    this.ride.push(m);
    if (this.ride.length < EXP_MAX + AFTER) return;
    // Ten seconds, eight of them kept: an example, or nothing
    if (!this.shaken && this.may('good')) {
      const f = asSeenByPilot(this.ride), kind = f && verdictOn(f);
      if (kind === 'good' || kind === 'avoided') this.offer({ who: 'player', kind, frames: f! });
      else this.refused?.(kind || 'lane');
    }
    // (a lesson: each second is counted once)
    this.ride = this.ride.slice(this.refused ? EXP_MAX : EXP_MAX / 2);
  }
  /** The player riding by themselves hit something or fell. */
  mishap(kind: 'hit' | 'fall') {
    this.shaken = SHAKEN;
    const ride = this.ride;
    this.ride = [];
    if (ride.length < EXP_MIN || !this.may(kind)) return;
    const f = asSeenByPilot(ride.slice(-EXP_MAX), true);
    if (f) this.offer({ who: 'player', kind, frames: f });
  }

  private may(kind: ExpKind) {
    if (this.refused && (kind === 'good' || kind === 'avoided')) return true;
    return this.left >= 1 && this.time - (this.since[kind] ?? -Infinity) >= GAP[kind];
  }
  offer(e: Experience) {
    if (!this.may(e.kind)) return;
    this.left = Math.max(0, this.left - 1);
    this.since[e.kind] = this.time;
    this.seen[e.kind]++;
    this.emit(e);
  }
}
