// The player's agreement to help TENZA PILOT learn (settings › « Aider la TENZA
// Pilote », off until they turn it on) and what it allows: a few seconds of
// riding (ai/experience.ts), kept in memory, sent a few at a time to the game's
// server. No agreement: nothing recorded, nothing sent. Turned off: what was
// waiting is forgotten at once. Nothing here says who plays, where or when.
import { ExperienceRecorder } from '../ai/ExperienceRecorder';
import { EXP_FRAME, EXP_VERSION, toInts, type Experience, type PackedExperience } from '../ai/experience';
import { OBS_VERSION } from '../ai/observation';
import { cloudServer, forgetCloudServer } from './CloudAccounts';

/** At most this many a day from a device. */
export const EXP_PER_DAY = 60;
/** Sent together at most, waiting at most, and how long the first one waits (ms). */
export const EXP_BATCH = 8;
const WAITING = 16;
const DELAY = 90_000;
const RETRY = 10 * 60_000;
const DAY_KEY = 'tenza.pilotData.day';

export type ExperiencesState = 'off' | 'on' | 'full' | 'closed' | 'saver';

async function gzip(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
}
export async function pack(e: Experience): Promise<PackedExperience> {
  const ints = toInts(e.frames), z = await gzip(new Uint8Array(ints.buffer as ArrayBuffer));
  let s = '';
  for (const b of z) s += String.fromCharCode(b);
  return { v: EXP_VERSION, obs: OBS_VERSION, who: e.who, kind: e.kind, n: e.frames.length / EXP_FRAME, data: btoa(s) };
}

const today = () => new Date().toISOString().slice(0, 10);
function sentToday(): number {
  try {
    const [d, n] = (localStorage.getItem(DAY_KEY) ?? '').split(':');
    return d === today() ? Number(n) || 0 : 0;
  } catch {
    return 0;
  }
}

class Experiences {
  private agreed = false;
  private rec: ExperienceRecorder | null = null;
  private waiting: Experience[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private flying: AbortController | null = null;
  /** The server takes none (no lasting storage there): not asked again before the next visit. */
  private closed = false;
  sent = 0;

  /** Every frame: the recorder when the player agreed (and there is somewhere to send to), else null. */
  recorder(agreed: boolean): ExperienceRecorder | null {
    if (agreed !== this.agreed) this.agree(agreed);
    return this.rec;
  }
  private agree(on: boolean) {
    this.agreed = on;
    if (!on) {
      this.stop();
      return;
    }
    if (this.state() === 'on') this.rec = new ExperienceRecorder((e) => this.take(e));
  }
  /** Forgets everything not sent yet, and lets go of what is being sent. */
  private stop() {
    this.rec = null;
    this.waiting = [];
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.flying?.abort();
    this.flying = null;
  }

  state(): ExperiencesState {
    if (!this.agreed) return 'off';
    if (this.closed || typeof CompressionStream === 'undefined') return 'closed';
    if ((globalThis.navigator as { connection?: { saveData?: boolean } } | undefined)?.connection?.saveData) return 'saver';
    return sentToday() >= EXP_PER_DAY ? 'full' : 'on';
  }
  /** For the settings and the tests. */
  status() {
    return { state: this.state(), waiting: this.waiting.length, sent: this.sent, today: sentToday(), seen: this.rec ? { ...this.rec.seen } : null };
  }

  private take(e: Experience) {
    this.waiting.push(e);
    // (too many: an ordinary good ride goes first, then the oldest)
    if (this.waiting.length > WAITING) this.waiting.splice(Math.max(0, this.waiting.findIndex((x) => x.kind === 'good')), 1);
    this.later(this.waiting.length >= EXP_BATCH ? 0 : DELAY);
  }
  private later(ms: number) {
    if (this.flying || (this.timer && ms > 0)) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, ms);
  }

  /** Sends what is waiting. */
  async flush(): Promise<void> {
    if (!this.agreed || this.flying || !this.waiting.length) return;
    const left = EXP_PER_DAY - sentToday();
    if (left <= 0) {
      this.stop();
      return;
    }
    const batch = this.waiting.slice(0, Math.min(EXP_BATCH, left)), go = (this.flying = new AbortController());
    let wait = RETRY;
    try {
      const base = await cloudServer(), body = JSON.stringify({ experiences: await Promise.all(batch.map(pack)) });
      // (turned off meanwhile: nothing leaves)
      if (go.signal.aborted || base === null) return;
      const r = await fetch(`${base}/api/experiences`, { method: 'POST', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', headers: { 'Content-Type': 'application/json' }, body, signal: go.signal });
      if (r.status === 503 || r.status === 404) {
        this.closed = true;
        this.stop();
        return;
      }
      if (r.ok || r.status === 400) {
        this.waiting = this.waiting.filter((e) => !batch.includes(e));
        wait = DELAY;
      }
      if (r.ok) {
        this.sent += batch.length;
        try {
          localStorage.setItem(DAY_KEY, `${today()}:${sentToday() + batch.length}`);
        } catch {
          // (no storage here: the server has its own limit)
        }
        if (sentToday() >= EXP_PER_DAY) this.stop();
      }
    } catch {
      if (!go.signal.aborted) forgetCloudServer();
    } finally {
      if (this.flying === go) {
        this.flying = null;
        if (this.waiting.length) this.later(this.waiting.length >= EXP_BATCH && wait === DELAY ? 0 : wait);
      }
    }
  }
}

export const experiences = new Experiences();
