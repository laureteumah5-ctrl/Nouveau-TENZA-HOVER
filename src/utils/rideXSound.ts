// TENZA RIDE-X: a self-balancing board on two wheels sounds like one, not like
// the levitation hum the other boards share:
// - the hub motors: a thin electric whine whose pitch climbs with the speed
//   (two motors, a hair apart), louder while speeding up;
// - the tyres: a soft rumble of their tread on the road, growing with the speed;
// - switched on: the two short beeps of a self-balancing board.
// Every parameter is scheduled at an explicit time (like voltXSound.ts).

export interface RideXSoundState {
  /** Board speed (km/h). */
  kmh: number;
  /** Riding and powered (else the voice fades out). */
  on: boolean;
  /** Stereo position (-1 … 1) and loudness from the distance (AudioEngine's spatial model). */
  pan: number;
  attenuation: number;
}

/** Pitch of the hub motors' whine at this speed (Hz). */
export function rideXWhineHz(kmh: number): number {
  return 180 + 62 * Math.min(18, Math.abs(kmh));
}

export class RideXVoice {
  private out: GainNode;
  private panner: StereoPannerNode;
  private motor: OscillatorNode[];
  private motorGain: GainNode;
  private rumbleFilter: BiquadFilterNode;
  private rumbleGain: GainNode;
  private lastKmh = 0;
  private lastT = -1;
  private push = 0;
  private wasOn = false;

  constructor(private ctx: BaseAudioContext, destination: AudioNode) {
    const c = ctx;
    this.out = c.createGain();
    this.out.gain.value = 0;
    this.panner = c.createStereoPanner();
    this.out.connect(this.panner);
    this.panner.connect(destination);

    // Hub motors: two triangle waves a few hertz apart (a faint beating), band-limited
    const bp = c.createBiquadFilter();
    bp.type = 'lowpass';
    bp.frequency.value = 2400;
    this.motorGain = c.createGain();
    this.motorGain.gain.value = 0;
    this.motor = [0, 1].map(() => {
      const o = c.createOscillator();
      o.type = 'triangle';
      o.connect(bp);
      return o;
    });
    bp.connect(this.motorGain);
    this.motorGain.connect(this.out);

    // Tyres: brown-ish noise, low-passed
    const noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = noise.getChannelData(0);
    let seed = 777, last = 0;
    for (let i = 0; i < d.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      last = (last + 0.04 * ((seed / 0x3fffffff) - 1)) / 1.04;
      d[i] = last * 3.5;
    }
    const src = c.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    this.rumbleFilter = c.createBiquadFilter();
    this.rumbleFilter.type = 'lowpass';
    this.rumbleFilter.frequency.value = 300;
    this.rumbleGain = c.createGain();
    this.rumbleGain.gain.value = 0;
    src.connect(this.rumbleFilter);
    this.rumbleFilter.connect(this.rumbleGain);
    this.rumbleGain.connect(this.out);

    for (const o of this.motor) o.start();
    src.start();
  }

  /** The voice at time `t` (s, on the context's clock). */
  update(t: number, s: RideXSoundState) {
    const dt = this.lastT < 0 ? 0 : Math.min(0.1, Math.max(0, t - this.lastT));
    this.lastT = t;
    const kmh = Math.abs(s.kmh);
    const accel = dt > 0 ? (kmh - this.lastKmh) / dt : 0;
    this.lastKmh = kmh;
    this.push += ((s.on ? Math.max(0, Math.min(1, accel / 6)) : 0) - this.push) * Math.min(1, dt * 6);
    const k = 0.06;
    if (s.on && !this.wasOn) this.beeps(t);
    this.wasOn = s.on;

    this.panner.pan.setTargetAtTime(s.pan, t, 0.05);
    this.out.gain.setTargetAtTime(s.on ? Math.min(2.5, s.attenuation) * 0.6 : 0, t, s.on ? 0.06 : 0.12);

    const f = rideXWhineHz(kmh);
    this.motor[0].frequency.setTargetAtTime(f, t, k);
    this.motor[1].frequency.setTargetAtTime(f * 1.006 + 1.5, t, k);
    const moving = Math.min(1, kmh / 4);
    this.motorGain.gain.setTargetAtTime(0.008 + 0.05 * moving + 0.05 * this.push, t, k);

    this.rumbleFilter.frequency.setTargetAtTime(180 + 30 * kmh, t, k);
    this.rumbleGain.gain.setTargetAtTime(0.16 * Math.min(1, kmh / 12), t, k);
  }

  /** Switched on: two short beeps. */
  private beeps(t: number) {
    for (const at of [0, 0.16]) {
      const o = this.ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = 2100;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + at);
      g.gain.exponentialRampToValueAtTime(0.05, t + at + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.09);
      o.connect(g);
      g.connect(this.out);
      o.start(t + at);
      o.stop(t + at + 0.12);
    }
  }
}
