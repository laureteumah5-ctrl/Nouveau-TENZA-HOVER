// The player's agreement to help TENZA PILOT learn (settings › « Aider la TENZA
// Pilote », off until they turn it on) and what it allows: a few seconds of
// riding (ai/experience.ts), kept in memory, sent a few at a time to the game's
// server. No agreement: nothing recorded, nothing sent. Turned off: what was
// waiting is forgotten at once. Nothing here says who plays, where or when.
// Or a lesson, that they start themselves (TENZA app › « Apprendre à l'IA »): it
// stays on the device until they have seen what it holds, then give it or erase it.
import { ExperienceRecorder } from '../ai/ExperienceRecorder';
import { EXP_FRAME, EXP_VERSION, toInts, type ExpRefusal, type Experience, type PackedExperience } from '../ai/experience';
import { OBS_VERSION } from '../ai/observation';
import { cloudServer, forgetCloudServer } from './CloudAccounts';

/** At most this many a day from a device. */
export const EXP_PER_DAY = 60;
/** Sent together at most, waiting at most, and how long the first one waits (ms). */
export const EXP_BATCH = 8;
const WAITING = 16;
const DELAY = 90_000;
const RETRY = 10 * 60_000;
/** A lesson given, and no answer: tried again soon, a few times. */
const GIFT_RETRY = 15_000;
const GIFT_TRIES = 4;
const DAY_KEY = 'tenza.pilotData.day';

/** A lesson: at most this many moments, and this long (s of riding). */
export const LESSON_MAX = 24;
export const LESSON_TIME = 300;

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

/** The lesson as the player sees it. `sending`: given, on its way; `thanks`: arrived; `lost`: it could not be taken. */
export interface Lesson {
  stage: 'riding' | 'done' | 'sending' | 'thanks' | 'lost';
  good: number; avoided: number; hard: number; refused: Partial<Record<ExpRefusal, number>>;
  /** Seconds of riding looked at; is it being looked at right now; is another player too near? */ seconds: number; looking: boolean; near: boolean;
  max: number;
  /** Moments of it the server has taken. */ kept: number;
}

class Experiences {
  private lesson: (Lesson & { rec: ExperienceRecorder; got: Experience[] }) | null = null;
  /** Given by the player at the end of a lesson: sent first, whether they agreed to the rest or not. */
  private given: Experience[] = [];
  private tries = 0;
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
    return this.lesson?.stage === 'riding' ? this.lesson.rec : this.rec;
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
    if (this.given.length && this.lesson?.stage === 'sending') this.lesson.stage = this.lesson.kept ? 'thanks' : 'lost';
    this.given = [];
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.flying?.abort();
    this.flying = null;
  }

  state(): ExperiencesState {
    return this.agreed ? this.room() : 'off';
  }
  /** Could something be sent from here, today? */
  room(): Exclude<ExperiencesState, 'off'> {
    if (this.closed || typeof CompressionStream === 'undefined') return 'closed';
    if ((globalThis.navigator as { connection?: { saveData?: boolean } } | undefined)?.connection?.saveData) return 'saver';
    return sentToday() >= EXP_PER_DAY ? 'full' : 'on';
  }
  /** For the settings and the tests. */
  status() {
    return { state: this.state(), waiting: this.waiting.length, sent: this.sent, today: sentToday(), seen: this.rec ? { ...this.rec.seen } : null };
  }

  // --- A lesson -------------------------------------------------------------------
  /** Does the game's server take them? (Asked before a lesson: nothing is sent.) */
  async ask(): Promise<boolean> {
    try {
      const base = await cloudServer();
      if (base === null) return false;
      const r = await fetch(`${base}/api/experiences/needs`, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (r.status === 503 || r.status === 404) this.closed = true;
      return r.ok;
    } catch {
      forgetCloudServer();
      return false;
    }
  }
  startLesson(): boolean {
    const max = Math.min(LESSON_MAX, EXP_PER_DAY - sentToday() - this.waiting.length);
    if (this.room() !== 'on' || max <= 0 || this.lesson?.stage === 'riding' || this.lesson?.stage === 'sending') return false;
    const l: NonNullable<typeof this.lesson> = {
      stage: 'riding', good: 0, avoided: 0, hard: 0, refused: {}, seconds: 0, looking: false, near: false, max, kept: 0, got: [],
      rec: new ExperienceRecorder((e) => {
        if (l.stage !== 'riding') return;
        // (the pilot's own moments are none of the lesson's)
        if (e.who !== 'player') {
          if (this.agreed) this.take(e);
          return;
        }
        l.got.push(e);
        l[e.kind === 'good' || e.kind === 'avoided' ? e.kind : 'hard']++;
        if (l.got.length >= max) this.endLesson();
      }, (why) => (l.refused[why] = (l.refused[why] ?? 0) + 1)),
    };
    this.lesson = l;
    return true;
  }
  /** Each frame of the game while it goes on. */
  tickLesson(dt: number) {
    const l = this.lesson;
    if (l?.stage !== 'riding') return;
    l.looking = l.rec.riding;
    l.near = l.rec.paused;
    if (l.looking) l.seconds += dt;
    if (l.seconds >= LESSON_TIME) this.endLesson();
  }
  endLesson() {
    if (this.lesson?.stage === 'riding') Object.assign(this.lesson, { stage: 'done', looking: false });
  }
  /** Yes: these ones go to the game's server. */
  giveLesson() {
    const l = this.lesson;
    if (l?.stage !== 'done' || !l.got.length) return;
    l.stage = 'sending';
    this.given = l.got;
    this.tries = 0;
    l.got = [];
    this.later(0);
  }
  /** No (or seen): nothing of it is left here, and what had not gone yet does not go. */
  dropLesson() {
    if (this.given.length) this.flying?.abort();
    this.given = [];
    this.lesson = null;
  }
  lessonNow(): Lesson | null {
    if (!this.lesson) return null;
    const { rec: _rec, got: _got, ...l } = this.lesson;
    return { ...l, refused: { ...l.refused } };
  }

  private take(e: Experience) {
    this.waiting.push(e);
    // (too many: an ordinary good ride goes first, then the oldest)
    if (this.waiting.length > WAITING) this.waiting.splice(Math.max(0, this.waiting.findIndex((x) => x.kind === 'good')), 1);
    this.later(this.waiting.length >= EXP_BATCH ? 0 : DELAY);
  }
  private later(ms: number) {
    if (this.flying || (this.timer && ms > 0 && !this.given.length)) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, ms);
  }

  /** Sends what is waiting. */
  async flush(): Promise<void> {
    const gift = this.given.length > 0;
    if (this.flying || !(gift || (this.agreed && this.waiting.length))) return;
    const left = EXP_PER_DAY - sentToday();
    if (left <= 0) {
      this.stop();
      return;
    }
    const batch = (gift ? this.given : this.waiting).slice(0, Math.min(EXP_BATCH, left)), go = (this.flying = new AbortController());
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
        this.given = this.given.filter((e) => !batch.includes(e));
        wait = DELAY;
      }
      if (r.ok) {
        this.sent += batch.length;
        if (gift && this.lesson) this.lesson.kept += Number(((await r.json().catch(() => null)) as { kept?: number } | null)?.kept) || 0;
        try {
          localStorage.setItem(DAY_KEY, `${today()}:${sentToday() + batch.length}`);
        } catch {
          // (no storage here: the server has its own limit)
        }
        if (sentToday() >= EXP_PER_DAY) this.stop();
      }
      if (gift && !this.given.length && this.lesson?.stage === 'sending') this.lesson.stage = this.lesson.kept ? 'thanks' : 'lost';
    } catch {
      if (!go.signal.aborted) forgetCloudServer();
    } finally {
      if (this.flying === go) {
        this.flying = null;
        if (gift && wait !== DELAY && ++this.tries >= GIFT_TRIES) {
          this.given = [];
          if (this.lesson?.stage === 'sending') this.lesson.stage = 'lost';
        }
        if (this.given.length) this.later(wait === DELAY ? 0 : GIFT_RETRY);
        else if (this.waiting.length) this.later(this.waiting.length >= EXP_BATCH && wait === DELAY ? 0 : wait);
      }
    }
  }
}

export const experiences = new Experiences();
