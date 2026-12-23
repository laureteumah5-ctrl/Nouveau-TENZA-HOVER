// The pilot at work in the game: one model, one session, for everyone it
// drives (the player's autopilot and the NPCs). Each takes a seat; ten times a
// second what all of them see goes through the model together (one batch) and
// each gets its answer. It only answers: the weights never change here.
// Nothing sure to say (too old, not a number, the model failing): null, and
// whoever asked drives the way the game always did.
import { ACT_SIZE, LAYOUTS, OBS_FULL } from './observation';

/** Runs the model on `n` observations in a row: `n` × ACT_SIZE answers. */
export interface PilotEngine {
  run(observations: Float32Array, n: number): Promise<Float32Array>;
}
/** Written with the model by ai/train/export.py. */
export interface PilotCard { version: number; obsVersion: number; obsSize: number; parameters: number; bytes: number; sha256: string; /** Taken out of the game, and why (ai/learn/book.ts): nobody rides with it. */ stopped?: string }

/** Between two decisions (ms), as in the lab. */
export const DECIDE_EVERY = 100;
/** An answer is good for this long after what it was based on was seen (ms). */
export const ANSWER_LIFE = 350;
/** Failures in a row before the model is left alone for good. */
const GIVE_UP = 3;

export interface PilotAnswer { drive: number; steer: number }

/** Why this model cannot run in this game (null: it can). */
export function unfit(card: PilotCard): string | null {
  if (LAYOUTS[card.obsVersion] !== card.obsSize) return `made for observation v${card.obsVersion} (${card.obsSize} numbers), the game has ${Object.entries(LAYOUTS).map(([v, n]) => `v${v} (${n})`).join(', ')}`;
  return null;
}

export class PilotSeat {
  /** Last answer, and when what it was based on was seen. */
  last: PilotAnswer | null = null;
  seenAt = -Infinity;
  /** `observe`: writes what this one sees (observation.ts) at `at`; false: nothing to decide now. */
  constructor(readonly observe: (out: Float32Array, at: number) => boolean, private mind: PilotMind) {}
  /** What to do now (ms, the mind's clock), or null: drive the usual way. */
  answer(now: number): PilotAnswer | null {
    return this.mind.alive && this.last && now - this.seenAt <= ANSWER_LIFE && now >= this.seenAt ? this.last : null;
  }
  leave() {
    this.last = null;
    this.mind.remove(this);
  }
}

export class PilotMind {
  private seats = new Set<PilotSeat>();
  private batch: Float32Array;
  private readonly row = new Float32Array(OBS_FULL);
  private busy = false;
  private next = -Infinity;
  private failures = 0;
  /** Figures (dashboard, tests). */
  readonly stats = { runs: 0, decisions: 0, failed: 0, lastMs: 0, totalMs: 0, worstMs: 0 };

  constructor(readonly card: PilotCard, private engine: PilotEngine) {
    const why = unfit(card);
    if (why) throw new Error(`pilot v${card.version}: ${why}`);
    this.batch = new Float32Array(16 * card.obsSize);
  }
  get alive() {
    return this.failures < GIVE_UP;
  }
  get seated() {
    return this.seats.size;
  }
  join(observe: PilotSeat['observe']): PilotSeat {
    const s = new PilotSeat(observe, this);
    this.seats.add(s);
    return s;
  }
  remove(s: PilotSeat) {
    this.seats.delete(s);
  }

  /** Every frame (`now` in ms). One run at a time: a slow machine decides less often, it never piles up. */
  update(now: number): Promise<void> | null {
    if (this.busy || !this.alive || !this.seats.size || now < this.next) return null;
    // (kept on the beat; after a pause, from now)
    this.next = now - this.next < DECIDE_EVERY ? this.next + DECIDE_EVERY : now + DECIDE_EVERY;
    // (everyone writes all they see; this pilot reads its own part of it)
    const size = this.card.obsSize;
    if (this.batch.length < this.seats.size * size) this.batch = new Float32Array(this.seats.size * 2 * size);
    const who: PilotSeat[] = [];
    for (const s of this.seats) if (s.observe(this.row, 0)) {
      this.batch.set(size === OBS_FULL ? this.row : this.row.subarray(0, size), who.length * size);
      who.push(s);
    }
    if (!who.length) return null;
    this.busy = true;
    return this.decide(who, now);
  }

  private async decide(who: PilotSeat[], now: number) {
    const t0 = performance.now();
    try {
      const out = await this.engine.run(this.batch.subarray(0, who.length * this.card.obsSize), who.length);
      if (out.length !== who.length * ACT_SIZE) throw new Error(`${out.length} numbers for ${who.length} pilots`);
      who.forEach((s, i) => {
        const drive = out[i * ACT_SIZE], steer = out[i * ACT_SIZE + 1];
        // (gone meanwhile: nothing to tell it)
        if (!this.seats.has(s)) return;
        s.last = Number.isFinite(drive) && Number.isFinite(steer) ? { drive: Math.max(-1, Math.min(1, drive)), steer: Math.max(-1, Math.min(1, steer)) } : null;
        s.seenAt = now;
      });
      this.failures = 0;
      const ms = performance.now() - t0, st = this.stats;
      st.runs++;
      st.decisions += who.length;
      st.lastMs = ms;
      st.totalMs += ms;
      st.worstMs = Math.max(st.worstMs, ms);
    } catch (e) {
      this.failures++;
      this.stats.failed++;
      if (!this.alive) console.warn('TENZA PILOT: the model stopped, back to the usual driving', e);
    } finally {
      this.busy = false;
    }
  }
}
