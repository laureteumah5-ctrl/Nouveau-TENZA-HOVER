// Horns (K): mine and the other players', coming out of the boards. They play
// on the same Web Audio context as the board music (its listener is the
// camera, see hoverboardAudioPlayer), each placed on its board with a panner
// that follows it; the classic horn is synthesised, the others are the sound
// files of data/horns (from where their sound starts, levelled). The shop
// plays them unplaced (preview before buying).
//
// A horn sounds as long as it is held (press … release): the classic one
// goes "tu-tuuuut" until let go, a sound file plays to its end and starts
// again while still held. A short press plays the whole sound, as before.
import { getHorn, type HornModel } from '../data/horns';
import { gameTrackUrl } from '../data/music';
import { audioEngine } from './audio';
import { hoverboardAudioPlayer } from './hoverboardAudioPlayer';

interface Clip {
  audio: HTMLAudioElement;
  node: MediaElementAudioSourceNode;
  gain: GainNode;
  panner: PannerNode | null;
  /** Where the sound starts and ends in the file (s): it stops (or starts again, held) there, however late it started. */
  start: number;
  end: number;
  /** Bumped at each honk: a fade-out from an earlier one leaves a new one alone. */
  play: number;
  used: number;
  /** Still held: it starts again at its end. `first`: in its first play (a release lets it finish). */
  held: boolean;
  first: boolean;
  /** When it was pressed (performance.now(), for MAX_HOLD). */
  pressed: number;
}

/** The classic horn while it sounds (held: no end yet). */
interface Synth {
  out: GainNode;
  oscs: OscillatorNode[];
  panner: PannerNode | null;
  /** Context time it started, its peak level, when it ends (Infinity while held). */
  start: number;
  peak: number;
  until: number;
  pressed: number;
}

interface Where {
  x: number;
  y: number;
  z: number;
}

/** Sound files kept ready (players × horns). */
const KEEP = 12;
/** Who plays the shop's previews. */
const PREVIEW = 'preview';
/** A horn held longer than this (s) lets go by itself (a key or a message lost). */
export const MAX_HOLD = 20;
/** The classic horn: "tu" then "tut" (s from its start); held, the "tut" lasts until let go. */
const TU_END = 0.17;
const TUT_START = 0.24;
const TUT_MIN_END = 0.62;

function makePanner(ctx: AudioContext): PannerNode {
  const p = ctx.createPanner();
  // As the board music, a little louder close by (a horn carries)
  p.panningModel = 'equalpower';
  p.distanceModel = 'inverse';
  p.refDistance = 10;
  p.maxDistance = 400;
  p.rolloffFactor = 1.1;
  return p;
}

function place(p: PannerNode, at: Where, t: number) {
  if (p.positionX) {
    p.positionX.setTargetAtTime(at.x, t, 0.03);
    p.positionY.setTargetAtTime(at.y + 0.3, t, 0.03);
    p.positionZ.setTargetAtTime(at.z, t, 0.03);
  } else p.setPosition(at.x, at.y + 0.3, at.z);
}

class HornPlayer {
  private clips = new Map<string, Clip>();
  /** Classic horns sounding, per player. */
  private synths = new Map<string, Synth>();

  /**
   * `who` honks with the horn `id` from its board at `at` (null: not placed,
   * full volume): a short press, the whole sound once. Honking again
   * restarts the sound.
   */
  honk(who: string, id: string | null | undefined, at: Where | null): HornModel | null {
    const h = this.press(who, id, at);
    this.release(who);
    return h;
  }

  /** `who` presses its horn: it sounds until `release` (MAX_HOLD at most). */
  press(who: string, id: string | null | undefined, at: Where | null): HornModel | null {
    const ctx = hoverboardAudioPlayer.sharedContext();
    if (!ctx) return null;
    if (ctx.state === 'suspended') ctx.resume().catch(() => undefined);
    const h = getHorn(id);
    const level = audioEngine.sfxLevel * h.gain;
    if (!h.file) {
      this.silenceClips(who, null);
      this.synth(ctx, who, at, level);
      return h;
    }
    const c = this.get(ctx, who, h, at !== null);
    if (!c) return null;
    // One horn at a time per player
    this.silenceClips(who, c);
    this.endSynth(who, true);
    const t = ctx.currentTime;
    c.used = c.pressed = performance.now();
    c.play++;
    c.held = true;
    c.first = true;
    c.gain.gain.cancelScheduledValues(t);
    c.gain.gain.setValueAtTime(level, t);
    if (c.panner && at) place(c.panner, at, t);
    try {
      c.audio.currentTime = h.start;
    } catch {
      // not loaded yet: it starts from the beginning
    }
    c.audio.play().catch(() => undefined);
    return h;
  }

  /**
   * `who` lets go of its horn: the classic one ends its "tut" (a short press
   * still sounds "tu-tut"), a sound file in its first play finishes it, one
   * already playing again fades out.
   */
  release(who: string) {
    this.endSynth(who, false);
    const ctx = hoverboardAudioPlayer.sharedContext();
    for (const [k, c] of this.clips) {
      if (!k.startsWith(`${who}:`) || !c.held) continue;
      c.held = false;
      if (!c.first && !c.audio.paused && ctx) this.fadeOut(ctx, c, 0.025);
    }
  }

  private silenceClips(who: string, keep: Clip | null) {
    for (const [k, o] of this.clips) {
      if (o === keep || !k.startsWith(`${who}:`)) continue;
      o.held = false;
      if (!o.audio.paused) o.audio.pause();
    }
  }

  /** A short fade, then the file stops (unless pressed again meanwhile). */
  private fadeOut(ctx: AudioContext, c: Clip, tc: number) {
    const play = c.play;
    c.gain.gain.cancelScheduledValues(ctx.currentTime);
    c.gain.gain.setTargetAtTime(0, ctx.currentTime, tc);
    window.setTimeout(() => {
      if (c.play === play) c.audio.pause();
    }, tc * 5000);
  }

  /** The end of a play of a sound file: again if still held, else it stops. */
  private atEnd(ctx: AudioContext, c: Clip) {
    if (c.held && performance.now() - c.pressed < MAX_HOLD * 1000) {
      c.first = false;
      try {
        c.audio.currentTime = c.start;
      } catch {
        // cannot seek: let it run
      }
      if (c.audio.paused) c.audio.play().catch(() => undefined);
      return;
    }
    c.held = false;
    if (!c.audio.paused) this.fadeOut(ctx, c, 0.03);
  }

  /** Gets the sound file of a horn ready (the board's horn: no wait at the first honk). */
  prepare(who: string, id: string | null | undefined, placed = true) {
    const h = getHorn(id);
    if (!h.file) return;
    const ctx = hoverboardAudioPlayer.sharedContext();
    if (ctx) this.get(ctx, who, h, placed);
  }

  private get(ctx: AudioContext, who: string, h: HornModel, placed: boolean): Clip | null {
    const key = `${who}:${h.id}`;
    let c = this.clips.get(key);
    if (!c) {
      c = this.clip(ctx, h, placed) ?? undefined;
      if (!c) return null;
      this.clips.set(key, c);
      this.trim();
    }
    return c;
  }

  /** The shop: hear a horn before buying it (another preview stops this one). */
  preview(id: string): HornModel | null {
    this.stop(PREVIEW);
    return this.honk(PREVIEW, id, null);
  }

  /** Silences the horns of `who` (a preview, a player who left). */
  stop(who: string) {
    for (const [k, c] of this.clips) {
      if (!k.startsWith(`${who}:`)) continue;
      c.play++;
      c.held = false;
      c.audio.pause();
    }
    this.endSynth(who, true);
  }

  /**
   * Keeps the horns of `who` on its board while they sound (every frame):
   * a held sound file starts again right at its end, a horn held too long
   * lets go.
   */
  follow(who: string, at: Where) {
    const ctx = hoverboardAudioPlayer.sharedContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    for (const [k, c] of this.clips) {
      if (c.audio.paused || !k.startsWith(`${who}:`)) continue;
      if (c.panner) place(c.panner, at, t);
      if (c.held && c.audio.currentTime >= c.end) this.atEnd(ctx, c);
    }
    const s = this.synths.get(who);
    if (s?.panner && t < s.until) place(s.panner, at, t);
    if (s?.until === Infinity && performance.now() - s.pressed > MAX_HOLD * 1000) this.endSynth(who, false);
  }

  /** The sound files in use and where they are (tests). */
  clipStates() {
    return [...this.clips.entries()].map(([key, c]) => ({ key, paused: c.audio.paused, time: c.audio.currentTime, ready: c.audio.readyState, error: c.audio.error?.code ?? null, src: c.audio.src }));
  }

  /** Is a horn of another player sounding (tests)? */
  anyOther(): boolean {
    const ctx = hoverboardAudioPlayer.sharedContext();
    for (const [k, c] of this.clips) if (!k.startsWith('me:') && !k.startsWith(`${PREVIEW}:`) && !c.audio.paused) return true;
    for (const [k, s] of this.synths) if (k !== 'me' && k !== PREVIEW && ctx && ctx.currentTime < s.until) return true;
    return false;
  }

  /** Is a horn of `who` sounding (tests)? */
  sounding(who: string): boolean {
    for (const [k, c] of this.clips) if (k.startsWith(`${who}:`) && !c.audio.paused) return true;
    const s = this.synths.get(who);
    const ctx = hoverboardAudioPlayer.sharedContext();
    return Boolean(s && ctx && ctx.currentTime < s.until);
  }

  private clip(ctx: AudioContext, h: HornModel, placed: boolean): Clip | null {
    try {
      const audio = new Audio();
      audio.crossOrigin = 'anonymous';
      audio.preload = 'auto';
      audio.src = gameTrackUrl(h.file!);
      const node = ctx.createMediaElementSource(audio);
      const gain = ctx.createGain();
      gain.gain.value = 0;
      node.connect(gain);
      const panner = placed ? makePanner(ctx) : null;
      if (panner) {
        gain.connect(panner);
        panner.connect(ctx.destination);
      } else gain.connect(ctx.destination);
      const c: Clip = { audio, node, gain, panner, start: h.start, end: h.end, play: 0, used: performance.now(), held: false, first: false, pressed: 0 };
      // Where the sound ends (by the sound's own clock): again if still held,
      // else it stops (a short fade, no click)
      audio.addEventListener('timeupdate', () => {
        if (!audio.paused && audio.currentTime >= c.end) this.atEnd(ctx, c);
      });
      audio.addEventListener('ended', () => {
        if (c.held) this.atEnd(ctx, c);
      });
      return c;
    } catch {
      return null;
    }
  }

  /** Lets go of the sound files not used for the longest time. */
  private trim() {
    if (this.clips.size <= KEEP) return;
    const old = [...this.clips.entries()].filter(([, c]) => c.audio.paused).sort((a, b) => a[1].used - b[1].used);
    for (const [k, c] of old.slice(0, this.clips.size - KEEP)) {
      this.clips.delete(k);
      try {
        c.node.disconnect();
        c.gain.disconnect();
        c.panner?.disconnect();
        c.audio.removeAttribute('src');
        c.audio.load();
      } catch {
        // already gone
      }
    }
  }

  /**
   * The board's own horn: two bright notes, "tu" then "tut" (0.62 s), the
   * "tut" lasting as long as the horn is held (see endSynth).
   */
  private synth(ctx: AudioContext, who: string, at: Where | null, level: number) {
    this.endSynth(who, true);
    try {
      const t = ctx.currentTime + 0.01;
      const out = ctx.createGain();
      out.gain.value = 0;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2600;
      lp.Q.value = 0.8;
      const oscs: OscillatorNode[] = [];
      for (const [f, type] of [[587, 'square'], [740, 'sawtooth']] as [number, OscillatorType][]) {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.value = f;
        o.connect(lp);
        o.start(t);
        oscs.push(o);
      }
      lp.connect(out);
      const peak = 0.16 * level;
      const g = out.gain;
      g.setValueAtTime(0.0001, t);
      g.exponentialRampToValueAtTime(peak, t + 0.012);
      g.setValueAtTime(peak, t + TU_END - 0.03);
      g.exponentialRampToValueAtTime(0.0001, t + TU_END);
      g.setValueAtTime(0.0001, t + TUT_START);
      g.exponentialRampToValueAtTime(peak, t + TUT_START + 0.012);
      let panner: PannerNode | null = null;
      if (at) {
        panner = makePanner(ctx);
        place(panner, at, ctx.currentTime);
        out.connect(panner);
        panner.connect(ctx.destination);
      } else out.connect(ctx.destination);
      this.synths.set(who, { out, oscs, panner, start: t, peak, until: Infinity, pressed: performance.now() });
    } catch {
      // no sound
    }
  }

  /**
   * Ends the classic horn of `who`: let go (the "tut" ends now, not before
   * 0.62 s) or cut (`now`: another horn, a player who left).
   */
  private endSynth(who: string, now: boolean) {
    const s = this.synths.get(who);
    const ctx = hoverboardAudioPlayer.sharedContext();
    if (!s || !ctx || s.until !== Infinity) {
      if (s && now && ctx && ctx.currentTime < s.until) this.cut(ctx, s, ctx.currentTime);
      return;
    }
    const t = ctx.currentTime;
    const g = s.out.gain;
    if (now) {
      this.cut(ctx, s, t);
      return;
    }
    const end = s.start + TUT_MIN_END;
    if (t < end - 0.04) {
      // a short press: the "tut" of the tap, as before
      g.setValueAtTime(s.peak, end - 0.03);
      g.exponentialRampToValueAtTime(0.0001, end);
      this.finish(s, end);
    } else this.cut(ctx, s, t);
  }

  private cut(ctx: AudioContext, s: Synth, t: number) {
    const g = s.out.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(Math.max(0.0001, g.value), t);
    g.exponentialRampToValueAtTime(0.0001, t + 0.04);
    this.finish(s, t + 0.04);
  }

  private finish(s: Synth, end: number) {
    s.until = end;
    const ctx = hoverboardAudioPlayer.sharedContext();
    for (const o of s.oscs) {
      try {
        o.stop(end + 0.05);
      } catch {
        // already stopped
      }
    }
    window.setTimeout(() => {
      s.out.disconnect();
      s.panner?.disconnect();
    }, Math.max(0, (end - (ctx?.currentTime ?? end)) * 1000) + 300);
  }
}

export const hornPlayer = new HornPlayer();

// Test hooks (automated browser tests): is a horn of `who` sounding ('me', a player's key)? The sound files in use.
if (typeof window !== 'undefined') {
  (window as unknown as { __TENZA_HORN__?: (who: string) => boolean }).__TENZA_HORN__ = (who) => hornPlayer.sounding(who);
  (window as unknown as { __TENZA_HORN_CLIPS__?: () => unknown }).__TENZA_HORN_CLIPS__ = () => hornPlayer.clipStates();
  (window as unknown as { __TENZA_HORN_ANY__?: () => boolean }).__TENZA_HORN_ANY__ = () => hornPlayer.anyOther();
}
