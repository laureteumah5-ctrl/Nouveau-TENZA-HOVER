// Horns (K): mine and the other players', coming out of the boards. They play
// on the same Web Audio context as the board music (its listener is the
// camera, see hoverboardAudioPlayer), each placed on its board with a panner
// that follows it; the classic horn is synthesised, the others are the sound
// files of data/horns (from where their sound starts, levelled). The shop
// plays them unplaced (preview before buying).
import { getHorn, type HornModel } from '../data/horns';
import { gameTrackUrl } from '../data/music';
import { audioEngine } from './audio';
import { hoverboardAudioPlayer } from './hoverboardAudioPlayer';

interface Clip {
  audio: HTMLAudioElement;
  node: MediaElementAudioSourceNode;
  gain: GainNode;
  panner: PannerNode | null;
  /** Where the sound ends in the file (s): it stops there, however late it started. */
  end: number;
  /** Bumped at each honk: a fade-out from an earlier one leaves a new one alone. */
  play: number;
  used: number;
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
  /** Synthesised horns playing: their panner, per player. */
  private synths = new Map<string, { panner: PannerNode | null; until: number }>();

  /**
   * `who` honks with the horn `id` from its board at `at` (null: not placed,
   * full volume). Honking again restarts the sound.
   */
  honk(who: string, id: string | null | undefined, at: Where | null): HornModel | null {
    const ctx = hoverboardAudioPlayer.sharedContext();
    if (!ctx) return null;
    if (ctx.state === 'suspended') ctx.resume().catch(() => undefined);
    const h = getHorn(id);
    const level = audioEngine.sfxLevel * h.gain;
    if (!h.file) {
      this.synth(ctx, who, at, level);
      return h;
    }
    const c = this.get(ctx, who, h, at !== null);
    if (!c) return null;
    // One horn at a time per player
    for (const [k, o] of this.clips) if (o !== c && k.startsWith(`${who}:`) && !o.audio.paused) o.audio.pause();
    const t = ctx.currentTime;
    c.used = performance.now();
    c.play++;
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
      c.audio.pause();
    }
  }

  /** Keeps the horns of `who` on its board while they sound. */
  follow(who: string, at: Where) {
    const ctx = hoverboardAudioPlayer.sharedContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    for (const [k, c] of this.clips) if (c.panner && !c.audio.paused && k.startsWith(`${who}:`)) place(c.panner, at, t);
    const s = this.synths.get(who);
    if (s?.panner && t < s.until) place(s.panner, at, t);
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
      const c: Clip = { audio, node, gain, panner, end: h.end, play: 0, used: performance.now() };
      // Stops where the sound ends (a short fade, no click), by the sound's own clock
      audio.addEventListener('timeupdate', () => {
        if (audio.paused || audio.currentTime < c.end) return;
        const play = c.play;
        gain.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
        window.setTimeout(() => {
          if (c.play === play) audio.pause();
        }, 150);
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

  /** The board's own horn: two bright notes, twice ("tu-tut, tu-tut"). */
  private synth(ctx: AudioContext, who: string, at: Where | null, level: number) {
    try {
      const t = ctx.currentTime + 0.01;
      const out = ctx.createGain();
      out.gain.value = 0;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2600;
      lp.Q.value = 0.8;
      for (const [f, type] of [[587, 'square'], [740, 'sawtooth']] as [number, OscillatorType][]) {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.value = f;
        o.connect(lp);
        o.start(t);
        o.stop(t + 0.72);
      }
      lp.connect(out);
      const peak = 0.16 * level;
      for (const [a, b] of [[0, 0.17], [0.24, 0.62]]) {
        out.gain.setValueAtTime(0.0001, t + a);
        out.gain.exponentialRampToValueAtTime(peak, t + a + 0.012);
        out.gain.setValueAtTime(peak, t + b - 0.03);
        out.gain.exponentialRampToValueAtTime(0.0001, t + b);
      }
      let panner: PannerNode | null = null;
      if (at) {
        panner = makePanner(ctx);
        place(panner, at, ctx.currentTime);
        out.connect(panner);
        panner.connect(ctx.destination);
      } else out.connect(ctx.destination);
      this.synths.set(who, { panner, until: t + 0.72 });
      window.setTimeout(() => {
        out.disconnect();
        panner?.disconnect();
      }, 1000);
    } catch {
      // no sound
    }
  }
}

export const hornPlayer = new HornPlayer();

// Test hooks (automated browser tests): is a horn of `who` sounding ('me', a player's key)? The sound files in use.
if (typeof window !== 'undefined') {
  (window as unknown as { __TENZA_HORN__?: (who: string) => boolean }).__TENZA_HORN__ = (who) => hornPlayer.sounding(who);
  (window as unknown as { __TENZA_HORN_CLIPS__?: () => unknown }).__TENZA_HORN_CLIPS__ = () => hornPlayer.clipStates();
  (window as unknown as { __TENZA_HORN_ANY__?: () => boolean }).__TENZA_HORN_ANY__ = () => hornPlayer.anyOther();
}
