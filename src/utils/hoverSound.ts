// The classic hoverboards (every board but the -X line, which has its own
// voltXSound.ts / rideXSound.ts): an electric levitation drive that sounds
// like real power electronics rather than a synth tone:
// - the levitation coils: a mains-like magnetic hum (fundamental + 2nd and 3rd
//   harmonics), slightly unsteady, a soft pulse as the field holds the deck up;
// - the inverter: a thin whine whose pitch climbs with the speed, with a
//   switching harmonic on top, louder under load (speeding up);
// - the coils' electric buzz: band-passed noise chopped at twice the hum
//   (the "zzz" of a transformer), stronger under load;
// - sparks: short random crackles, more frequent at speed and under load;
// - air: a rush of wind growing with the speed;
// - switched on: the drive spools up with a zap; off, it winds down.
// Each board has its own pitch and character (`hoverProfile`), the fastest
// ones higher and harsher. Every parameter is scheduled at an explicit time.

export interface HoverSoundState {
  /** Board speed (km/h) and its top speed. */
  kmh: number;
  maxKmh: number;
  /** Riding and powered (else the voice fades out). */
  on: boolean;
  /** Stereo position (-1 … 1) and loudness from the distance (AudioEngine's spatial model). */
  pan: number;
  attenuation: number;
  /** Levitation height (cm): a higher float hums a little higher. */
  floatCm?: number;
}

export interface HoverProfile {
  /** Coil hum fundamental (Hz). */
  humHz: number;
  /** Inverter whine at rest and at top speed (Hz). */
  whineLow: number;
  whineHigh: number;
  /** How much electric buzz and sparks (0…1). */
  grit: number;
  /** Levitation pulse (Hz). */
  pulseHz: number;
}

/** Each classic board's voice: higher, faster and harsher up the range. */
export function hoverProfile(boardId: number): HoverProfile {
  const i = Math.max(0, Math.min(13, Math.round(boardId) || 0));
  const r = i / 13;
  return {
    humHz: [50, 55, 60, 50, 60, 66, 72, 80, 45, 48, 75, 90, 100, 110][i],
    whineLow: 380 + r * 520,
    whineHigh: 1900 + r * 2600,
    grit: 0.25 + r * 0.6,
    pulseHz: 3 + (i % 5) * 0.8 + r * 3,
  };
}

/** Pitch of the inverter whine (Hz) at this share of the top speed. */
export function hoverWhineHz(p: HoverProfile, speedRatio: number): number {
  const s = Math.max(0, Math.min(1.2, speedRatio));
  // rises fast at first, then flattens (like a motor drive's carrier)
  return p.whineLow + (p.whineHigh - p.whineLow) * Math.sqrt(s);
}

function noiseBuffer(c: BaseAudioContext, seconds: number, seed0: number, brown: boolean) {
  const b = c.createBuffer(1, Math.floor(c.sampleRate * seconds), c.sampleRate);
  const d = b.getChannelData(0);
  let seed = seed0, last = 0;
  for (let i = 0; i < d.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const w = seed / 0x3fffffff - 1;
    if (brown) {
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.5;
    } else d[i] = w;
  }
  return b;
}

export class HoverVoice {
  private out: GainNode;
  private panner: StereoPannerNode;
  private hum: OscillatorNode[];
  private humGain: GainNode;
  private humFilter: BiquadFilterNode;
  private pulse: OscillatorNode;
  private pulseDepth: GainNode;
  private whine: OscillatorNode[];
  private whineGain: GainNode;
  private buzzFilter: BiquadFilterNode;
  private buzzGain: GainNode;
  private buzzChop: OscillatorNode;
  private airFilter: BiquadFilterNode;
  private airGain: GainNode;
  private sparkNoise: AudioBuffer;
  private profile: HoverProfile = hoverProfile(0);
  private boardId = -1;
  private lastKmh = 0;
  private lastT = -1;
  private load = 0;
  private wasOn = false;
  private nextSpark = 0;
  /** Sparks scheduled so far (checks). */
  sparks = 0;

  constructor(private ctx: BaseAudioContext, destination: AudioNode) {
    const c = ctx;
    this.out = c.createGain();
    this.out.gain.value = 0;
    this.panner = c.createStereoPanner();
    this.out.connect(this.panner);
    this.panner.connect(destination);

    // Coil hum: fundamental (sawtooth, rich), 2nd and 3rd harmonics, a hair detuned
    this.humFilter = c.createBiquadFilter();
    this.humFilter.type = 'lowpass';
    this.humFilter.frequency.value = 700;
    this.humFilter.Q.value = 0.9;
    this.humGain = c.createGain();
    this.humGain.gain.value = 0;
    this.hum = (['sawtooth', 'sine', 'triangle'] as OscillatorType[]).map((type, i) => {
      const o = c.createOscillator();
      o.type = type;
      const g = c.createGain();
      g.gain.value = [0.55, 0.35, 0.18][i];
      o.connect(g);
      g.connect(this.humFilter);
      return o;
    });
    // the levitation pulse: a slow swell of the hum
    const humAmp = c.createGain();
    humAmp.gain.value = 1;
    this.pulse = c.createOscillator();
    this.pulse.type = 'sine';
    this.pulseDepth = c.createGain();
    this.pulseDepth.gain.value = 0.18;
    this.pulse.connect(this.pulseDepth);
    this.pulseDepth.connect(humAmp.gain);
    this.humFilter.connect(humAmp);
    humAmp.connect(this.humGain);
    this.humGain.connect(this.out);

    // Inverter whine: the carrier and a switching harmonic
    const whineFilter = c.createBiquadFilter();
    whineFilter.type = 'bandpass';
    whineFilter.frequency.value = 2500;
    whineFilter.Q.value = 0.4;
    this.whineGain = c.createGain();
    this.whineGain.gain.value = 0;
    this.whine = [0, 1].map((i) => {
      const o = c.createOscillator();
      o.type = i ? 'square' : 'sine';
      const g = c.createGain();
      g.gain.value = i ? 0.12 : 0.8;
      o.connect(g);
      g.connect(whineFilter);
      return o;
    });
    whineFilter.connect(this.whineGain);
    this.whineGain.connect(this.out);

    // Electric buzz: white noise in a band, chopped at twice the hum
    const white = c.createBufferSource();
    white.buffer = noiseBuffer(c, 2, 4242, false);
    white.loop = true;
    this.buzzFilter = c.createBiquadFilter();
    this.buzzFilter.type = 'bandpass';
    this.buzzFilter.frequency.value = 3800;
    this.buzzFilter.Q.value = 1.4;
    const chopped = c.createGain();
    chopped.gain.value = 0;
    this.buzzChop = c.createOscillator();
    this.buzzChop.type = 'square';
    const chopDepth = c.createGain();
    chopDepth.gain.value = 0.5;
    this.buzzChop.connect(chopDepth);
    chopDepth.connect(chopped.gain);
    // (square -1…1 × 0.5 around 0.5: on / off)
    const bias = c.createConstantSource();
    bias.offset.value = 0.5;
    bias.connect(chopped.gain);
    this.buzzGain = c.createGain();
    this.buzzGain.gain.value = 0;
    white.connect(this.buzzFilter);
    this.buzzFilter.connect(chopped);
    chopped.connect(this.buzzGain);
    this.buzzGain.connect(this.out);

    // Air rush
    const brown = c.createBufferSource();
    brown.buffer = noiseBuffer(c, 2, 909, true);
    brown.loop = true;
    this.airFilter = c.createBiquadFilter();
    this.airFilter.type = 'lowpass';
    this.airFilter.frequency.value = 400;
    this.airGain = c.createGain();
    this.airGain.gain.value = 0;
    brown.connect(this.airFilter);
    this.airFilter.connect(this.airGain);
    this.airGain.connect(this.out);

    this.sparkNoise = noiseBuffer(c, 0.05, 31337, false);

    for (const o of [...this.hum, ...this.whine, this.pulse, this.buzzChop]) o.start();
    bias.start();
    white.start();
    brown.start();
  }

  /** The voice of board `boardId` at time `t` (s, on the context's clock). */
  update(t: number, boardId: number, s: HoverSoundState) {
    if (boardId !== this.boardId) {
      this.boardId = boardId;
      this.profile = hoverProfile(boardId);
    }
    const p = this.profile;
    const dt = this.lastT < 0 ? 0 : Math.min(0.1, Math.max(0, t - this.lastT));
    this.lastT = t;
    const kmh = Math.abs(s.kmh);
    const ratio = Math.min(1.2, kmh / Math.max(5, s.maxKmh));
    const accel = dt > 0 ? (kmh - this.lastKmh) / dt : 0;
    this.lastKmh = kmh;
    // load: speeding up (relative to the board's pace), easing off slowly
    const push = s.on ? Math.max(0, Math.min(1, accel / Math.max(2, s.maxKmh * 0.12))) : 0;
    this.load += (push - this.load) * Math.min(1, dt * (push > this.load ? 8 : 2.5));
    const k = 0.05;

    if (s.on && !this.wasOn) this.spoolUp(t);
    if (!s.on && this.wasOn) this.windDown(t);
    this.wasOn = s.on;

    this.panner.pan.setTargetAtTime(s.pan, t, 0.05);
    this.out.gain.setTargetAtTime(s.on ? Math.min(2.5, s.attenuation) * 0.55 : 0, t, s.on ? 0.08 : 0.25);

    // Coil hum: steady pitch (it is the field, not the motor), a touch higher with the float and the load
    const hz = p.humHz * (1 + (s.floatCm ?? 10) * 0.002 + this.load * 0.03);
    this.hum[0].frequency.setTargetAtTime(hz, t, k);
    this.hum[1].frequency.setTargetAtTime(hz * 2 + 0.7, t, k);
    this.hum[2].frequency.setTargetAtTime(hz * 3 - 0.9, t, k);
    this.humFilter.frequency.setTargetAtTime(500 + ratio * 900 + this.load * 600, t, k);
    this.humGain.gain.setTargetAtTime(0.11 + ratio * 0.05 + this.load * 0.05, t, k);
    this.pulse.frequency.setTargetAtTime(p.pulseHz * (1 + ratio * 0.6), t, k);
    this.pulseDepth.gain.setTargetAtTime(0.22 - ratio * 0.12, t, k);

    // Inverter whine
    const w = hoverWhineHz(p, ratio);
    this.whine[0].frequency.setTargetAtTime(w, t, k);
    this.whine[1].frequency.setTargetAtTime(w * 1.5, t, k);
    this.whineGain.gain.setTargetAtTime((0.006 + 0.035 * Math.min(1, ratio * 1.4) + 0.05 * this.load) * (0.7 + p.grit * 0.5), t, k);

    // Coil buzz
    this.buzzChop.frequency.setTargetAtTime(hz * 2, t, k);
    this.buzzFilter.frequency.setTargetAtTime(2800 + ratio * 2200 + p.grit * 1200, t, k);
    this.buzzGain.gain.setTargetAtTime(p.grit * (0.012 + 0.02 * ratio + 0.06 * this.load), t, k);

    // Air
    this.airFilter.frequency.setTargetAtTime(250 + kmh * 9, t, 0.1);
    this.airGain.gain.setTargetAtTime(0.22 * Math.min(1, ratio * 1.1) * Math.min(1, kmh / 8), t, 0.1);

    // Sparks: a few per second at speed, more under load
    if (s.on && dt > 0) {
      const rate = p.grit * (0.3 + ratio * 2 + this.load * 5);
      if (t >= this.nextSpark) {
        if (this.nextSpark > 0) this.spark(t, 0.4 + this.load * 0.6);
        // next one after an exponential wait (a deterministic pseudo-random draw)
        const u = ((Math.sin(t * 12.9898 + this.sparks * 78.233) * 43758.5453) % 1 + 1) % 1;
        this.nextSpark = t + Math.min(6, -Math.log(1 - u * 0.98) / Math.max(0.05, rate));
      }
    }
  }

  /** A short electric crackle. */
  private spark(t: number, level: number) {
    const c = this.ctx;
    this.sparks++;
    const src = c.createBufferSource();
    src.buffer = this.sparkNoise;
    src.playbackRate.value = 0.7 + (this.sparks % 5) * 0.15;
    const hp = c.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2200 + (this.sparks % 3) * 900;
    const g = c.createGain();
    const len = 0.012 + (this.sparks % 4) * 0.006;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05 * level * (0.6 + this.profile.grit), t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(hp);
    hp.connect(g);
    g.connect(this.out);
    src.start(t);
    src.stop(t + len + 0.01);
  }

  /** Switched on: the drive spools up from a low growl to its hum, with a zap. */
  private spoolUp(t: number) {
    const c = this.ctx;
    const p = this.profile;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(p.humHz * 0.5, t);
    o.frequency.exponentialRampToValueAtTime(p.whineLow * 2, t + 0.55);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(300, t);
    lp.frequency.exponentialRampToValueAtTime(3000, t + 0.55);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.07, t + 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    o.connect(lp);
    lp.connect(g);
    g.connect(this.out);
    o.start(t);
    o.stop(t + 0.75);
    this.spark(t + 0.05, 1);
    this.spark(t + 0.12, 0.7);
  }

  /** Switched off: the hum winds down. */
  private windDown(t: number) {
    const c = this.ctx;
    const p = this.profile;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(p.humHz * 2, t);
    o.frequency.exponentialRampToValueAtTime(p.humHz * 0.4, t + 0.6);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 600;
    const g = c.createGain();
    g.gain.setValueAtTime(0.05, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);
    o.connect(lp);
    lp.connect(g);
    // straight out: the main output is fading at the same time
    g.connect(this.panner);
    o.start(t);
    o.stop(t + 0.7);
  }
}
