// TENZA VOLT-X: its own sound, following its energy core like its lights do
// (VoltXModel.ts), instead of the hum every other board shares:
// - the core: a clean electric hum (fundamental, octave, fifth, sub-octave) pulsing
//   at the core's own beat (faster with the energy), its pitch rising with
//   the speed;
// - 0–20 km/h: just that hum, soft;
// - 20–40 km/h: the energy rises, a motor whine climbs with the speed;
// - 40–55 km/h: plasma overload, crackling and shimmering on top, as the
//   energy trail streams behind the board;
// - accelerating opens the sound up (like the side lights follow the push);
// - crossing 20 km/h then 40 km/h, a charge-up then an ignition mark the
//   new energy level; dropping back below 40, a short power-down.
// Every parameter is scheduled at an explicit time, so the same voice plays
// live (AudioEngine) or renders offline (the demo / checks).
import { voltXEnergy, voltXTrail } from '../game/engine/VoltXModel';

export interface VoltXSoundState {
  /** Board speed (km/h). */
  kmh: number;
  /** Riding and powered (else the voice fades out). */
  on: boolean;
  /** Stereo position (-1 … 1) and loudness from the distance (AudioEngine's spatial model). */
  pan: number;
  attenuation: number;
}

/** Energy levels: 1 below 20 km/h, 2 from 20, 3 from 40 (3 km/h of hysteresis going down). */
export function voltXStage(kmh: number, current: number): number {
  const k = Math.abs(kmh);
  if (k >= 40 || (current === 3 && k > 37)) return 3;
  if (k >= 20 || (current >= 2 && k > 17)) return 2;
  return 1;
}

const CORE_HZ = 96;

export class VoltXVoice {
  private out: GainNode;
  private panner: StereoPannerNode;
  private coreOsc: OscillatorNode[];
  private coreFilter: BiquadFilterNode;
  private corePulse: GainNode;
  private pulseLfo: OscillatorNode;
  private pulseDepth: GainNode;
  private whineOsc: OscillatorNode[];
  private whineGain: GainNode;
  private vibrato: OscillatorNode;
  private vibratoDepth: GainNode[];
  private plasmaFilter: BiquadFilterNode;
  private plasmaGain: GainNode;
  private shimmerOsc: OscillatorNode[];
  private shimmerGain: GainNode;
  private noise: AudioBuffer;
  private energy = 0;
  private push = 0;
  private lastKmh = 0;
  private lastT = -1;
  private stage = 1;
  private lastCue = -10;

  constructor(private ctx: BaseAudioContext, destination: AudioNode) {
    const c = ctx;
    this.out = c.createGain();
    this.out.gain.value = 0;
    this.panner = c.createStereoPanner();
    this.out.connect(this.panner);
    this.panner.connect(destination);

    // One second of white noise, looped (plasma crackle, ignition whoosh)
    this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = this.noise.getChannelData(0);
    let seed = 12345;
    for (let i = 0; i < d.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      d[i] = (seed / 0x3fffffff) - 1;
    }

    // Core hum: fundamental, octave, fifth, sub-octave → lowpass → pulse (the octave
    // and fifth keep it audible on small speakers)
    this.coreFilter = c.createBiquadFilter();
    this.coreFilter.type = 'lowpass';
    this.coreFilter.Q.value = 2.2;
    this.corePulse = c.createGain();
    this.coreOsc = ([['sine', 1, 0.55], ['triangle', 2, 0.3], ['triangle', 1.5, 0.22], ['sine', 0.5, 0.4]] as [OscillatorType, number, number][]).map(([type, ratio, level]) => {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = CORE_HZ * ratio;
      const g = c.createGain();
      g.gain.value = level;
      o.connect(g);
      g.connect(this.coreFilter);
      return o;
    });
    this.coreFilter.connect(this.corePulse);
    this.corePulse.connect(this.out);
    this.pulseLfo = c.createOscillator();
    this.pulseLfo.frequency.value = 4;
    this.pulseDepth = c.createGain();
    this.pulseDepth.gain.value = 0.2;
    this.pulseLfo.connect(this.pulseDepth);
    this.pulseDepth.connect(this.corePulse.gain);

    // Energy whine: a sine and its octave (slightly detuned), with a light vibrato
    this.whineGain = c.createGain();
    this.whineGain.gain.value = 0;
    this.whineGain.connect(this.out);
    this.vibrato = c.createOscillator();
    this.vibrato.frequency.value = 5.5;
    this.vibratoDepth = [];
    this.whineOsc = ([['sine', 0.75], ['triangle', 0.25]] as [OscillatorType, number][]).map(([type, level]) => {
      const o = c.createOscillator();
      o.type = type;
      const g = c.createGain();
      g.gain.value = level;
      o.connect(g);
      g.connect(this.whineGain);
      const vd = c.createGain();
      this.vibrato.connect(vd);
      vd.connect(o.frequency);
      this.vibratoDepth.push(vd);
      return o;
    });

    // Plasma overload: band-passed crackling noise and a high detuned shimmer
    const crackle = c.createBufferSource();
    crackle.buffer = this.noise;
    crackle.loop = true;
    this.plasmaFilter = c.createBiquadFilter();
    this.plasmaFilter.type = 'bandpass';
    this.plasmaFilter.Q.value = 3.5;
    const flicker = c.createGain();
    flicker.gain.value = 0.6;
    const flickerLfo = c.createOscillator();
    flickerLfo.type = 'square';
    flickerLfo.frequency.value = 23;
    const flickerDepth = c.createGain();
    flickerDepth.gain.value = 0.4;
    flickerLfo.connect(flickerDepth);
    flickerDepth.connect(flicker.gain);
    this.plasmaGain = c.createGain();
    this.plasmaGain.gain.value = 0;
    crackle.connect(this.plasmaFilter);
    this.plasmaFilter.connect(flicker);
    flicker.connect(this.plasmaGain);
    this.plasmaGain.connect(this.out);
    const shimmerHp = c.createBiquadFilter();
    shimmerHp.type = 'highpass';
    shimmerHp.frequency.value = 2200;
    this.shimmerGain = c.createGain();
    this.shimmerGain.gain.value = 0;
    this.shimmerOsc = [0, 1].map(() => {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.connect(shimmerHp);
      return o;
    });
    shimmerHp.connect(this.shimmerGain);
    this.shimmerGain.connect(this.out);

    for (const o of [...this.coreOsc, this.pulseLfo, this.vibrato, ...this.whineOsc, flickerLfo, ...this.shimmerOsc]) o.start();
    crackle.start();
  }

  /** The voice at time `t` (s, on the context's clock). */
  update(t: number, s: VoltXSoundState) {
    const dt = this.lastT < 0 ? 0 : Math.min(0.1, Math.max(0, t - this.lastT));
    this.lastT = t;
    const kmh = Math.abs(s.kmh);
    // Smoothed like the lights: the energy swells and fades; the push follows the acceleration
    this.energy += ((s.on ? voltXEnergy(kmh / 3.6) : 0) - this.energy) * Math.min(1, dt * 4);
    const accel = dt > 0 ? (kmh - this.lastKmh) / dt : 0; // km/h per second
    this.lastKmh = kmh;
    this.push += ((s.on ? Math.max(0, Math.min(1, accel / 10)) : 0) - this.push) * Math.min(1, dt * 6);
    const e = this.energy;
    const trail = s.on ? voltXTrail(kmh / 3.6) : 0;
    const p = this.push;
    const k = 0.06;

    this.panner.pan.setTargetAtTime(s.pan, t, 0.05);
    this.out.gain.setTargetAtTime(s.on ? Math.min(2.5, s.attenuation) * 0.6 : 0, t, s.on ? 0.06 : 0.12);

    // Core: pitch up with the speed, brighter with the energy and the push, pulsing at the core's beat
    const f0 = CORE_HZ * (1 + 0.55 * Math.min(1.2, kmh / 55));
    const ratios = [1, 2, 1.5, 0.5];
    this.coreOsc.forEach((o, i) => o.frequency.setTargetAtTime(f0 * ratios[i], t, k));
    this.coreFilter.frequency.setTargetAtTime(520 + 900 * e + 1700 * p, t, k);
    const coreLevel = 0.2 + 0.32 * e + 0.1 * p;
    this.corePulse.gain.setTargetAtTime(coreLevel, t, k);
    this.pulseDepth.gain.setTargetAtTime(coreLevel * (0.25 + 0.2 * e), t, k);
    this.pulseLfo.frequency.setTargetAtTime(3 + 14 * e, t, k);

    // Whine: from about 20 km/h, climbing with the speed, a little higher while pushing
    const fw = (320 + 23 * kmh) * (1 + 0.05 * p);
    this.whineOsc[0].frequency.setTargetAtTime(fw, t, k);
    this.whineOsc[1].frequency.setTargetAtTime(fw * 2.01, t, k);
    this.vibratoDepth[0].gain.setTargetAtTime(fw * 0.006, t, k);
    this.vibratoDepth[1].gain.setTargetAtTime(fw * 0.012, t, k);
    const rise = Math.max(0, Math.min(1, (e - 0.18) / 0.55));
    this.whineGain.gain.setTargetAtTime(0.004 + 0.085 * rise * rise + 0.035 * p * rise, t, k);

    // Plasma overload: 40–55 km/h, with the energy trail
    this.plasmaFilter.frequency.setTargetAtTime(1600 + 3200 * trail, t, k);
    this.plasmaGain.gain.setTargetAtTime(0.11 * trail, t, k);
    this.shimmerOsc[0].frequency.setTargetAtTime(fw * 2 - 4, t, k);
    this.shimmerOsc[1].frequency.setTargetAtTime(fw * 2 + 4, t, k);
    this.shimmerGain.gain.setTargetAtTime(0.022 * trail, t, k);

    // Energy levels: a cue when the core reaches a new one
    const stage = s.on ? voltXStage(kmh, this.stage) : 1;
    if (stage !== this.stage && t - this.lastCue > 0.6) {
      if (stage > this.stage) {
        if (stage === 2) this.chargeUp(t);
        else this.ignite(t);
      } else if (this.stage === 3) this.powerDown(t);
      this.lastCue = t;
    }
    this.stage = stage;
  }

  /** 20 km/h: the energy rises (a rising sweep and a light ping). */
  private chargeUp(t: number) {
    this.tone(t, 'sine', 440, 1320, 0.22, 0.1, 0.4);
    this.tone(t + 0.16, 'triangle', 1760, 1760, 0, 0.05, 0.5);
  }

  /** 40 km/h: ignition (a whoosh rising through the noise, a two-note chime, a thump). */
  private ignite(t: number) {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 2;
    bp.frequency.setValueAtTime(600, t);
    bp.frequency.exponentialRampToValueAtTime(5200, t + 0.45);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.2, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.out);
    src.start(t);
    src.stop(t + 0.75);
    this.tone(t + 0.05, 'triangle', 1318.5, 1318.5, 0, 0.07, 0.6);
    this.tone(t + 0.13, 'triangle', 1975.5, 1975.5, 0, 0.07, 0.7);
    this.tone(t, 'sine', 70, 42, 0.3, 0.12, 0.35);
  }

  /** Back below 40 km/h: a short power-down. */
  private powerDown(t: number) {
    this.tone(t, 'sine', 900, 480, 0.25, 0.03, 0.3);
  }

  /** A short tone gliding from f1 to f2 over `glide` s, fading out over `decay` s. */
  private tone(t: number, type: OscillatorType, f1: number, f2: number, glide: number, level: number, decay: number) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f1, t);
    if (glide > 0 && f2 !== f1) o.frequency.exponentialRampToValueAtTime(f2, t + glide);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    o.connect(g);
    g.connect(this.out);
    o.start(t);
    o.stop(t + decay + 0.05);
  }
}
