// Web Audio API Synthesizer with 3D Spatial Audio for TENZA Hover 3D
import { VOLT_X_ID } from '../game/engine/VoltXModel';
import { VoltXVoice } from './voltXSound';
import { RideXVoice } from './rideXSound';
import { HoverVoice } from './hoverSound';
import { HORNS, HoverXSampleVoice, LoopVoice, SampleBank } from './soundSamples';
import { RIDE_X_ID } from '../game/engine/RideXModel';

class AudioEngine {
  private ctx: AudioContext | null = null;
  /** The classic boards' electric levitation drive (hoverSound.ts). */
  private hover: HoverVoice | null = null;
  /** The TENZA VOLT-X's own voice (voltXSound.ts), in place of the shared hum. */
  private voltX: VoltXVoice | null = null;
  /** The TENZA RIDE-X's hub motors and tyres (rideXSound.ts), in place of the shared hum. */
  private rideX: RideXVoice | null = null;
  /** The recorded sounds (soundSamples.ts) and the -X boards' recorded hum. */
  private samples: SampleBank | null = null;
  private hoverX: HoverXSampleVoice | null = null;
  /** The police siren of the cars driving near the rider (the nearest one). */
  private trafficSiren: LoopVoice | null = null;
  private trafficEngine: LoopVoice | null = null;
  private idleCars: LoopVoice | null = null;

  private chargingOsc: OscillatorNode | null = null;
  private chargingGain: GainNode | null = null;
  private isChargingAudioRunning = false;

  private lastFootstepTime = 0;
  private stepFootToggle = false;

  private unlocked = false;
  private masterGain: GainNode | null = null;
  private masterVolume = 0.8;
  private sfxVolume = 0.9;
  private lastImpactTime = 0;

  /**
   * Browsers refuse to start audio before a user gesture: nothing is created
   * until the first click / key press (the original spammed console warnings
   * every frame).
   */
  public unlock() {
    this.unlocked = true;
    this.init();
  }

  /** App in the background (phone): every sound stops; back in front it starts again. */
  public setBackground(hidden: boolean) {
    if (!this.ctx) return;
    try {
      if (hidden) this.ctx.suspend().catch(() => undefined);
      else if (this.unlocked) this.ctx.resume().catch(() => undefined);
    } catch {
      // ignore
    }
  }

  /** Level of the sound effects (general volume × effects volume). */
  public get sfxLevel(): number {
    return this.masterVolume * this.sfxVolume;
  }

  public setVolumes(master: number, sfx: number) {
    this.masterVolume = Math.max(0, Math.min(1, master));
    this.sfxVolume = Math.max(0, Math.min(1, sfx));
    if (this.masterGain && this.ctx) this.masterGain.gain.setTargetAtTime(this.masterVolume * this.sfxVolume, this.ctx.currentTime, 0.05);
  }

  private output(): AudioNode {
    if (!this.ctx) throw new Error('audio not initialised');
    if (!this.masterGain) {
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVolume * this.sfxVolume;
      this.masterGain.connect(this.ctx.destination);
    }
    return this.masterGain;
  }

  private init() {
    if (!this.unlocked) return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.samples = new SampleBank(this.ctx);
      this.samples.preload();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => undefined);
    }
  }

  /** Collision thud, louder and lower for harder impacts (0..1). */
  public playImpact(intensity: number) {
    this.init();
    if (!this.ctx) return;
    const now = performance.now();
    if (now - this.lastImpactTime < 120) return;
    this.lastImpactTime = now;
    try {
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(140 - intensity * 70, t);
      osc.frequency.exponentialRampToValueAtTime(35, t + 0.25);
      gain.gain.setValueAtTime(0.15 + intensity * 0.35, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      osc.connect(gain);
      gain.connect(this.output());
      osc.start(t);
      osc.stop(t + 0.32);
      const noise = this.getNoiseBuffer();
      if (noise) {
        const src = this.ctx.createBufferSource();
        src.buffer = noise;
        const f = this.ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = 900 + intensity * 1500;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.12 + intensity * 0.25, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
        src.connect(f);
        f.connect(g);
        g.connect(this.output());
        src.start(t);
        src.stop(t + 0.2);
      }
    } catch {
      // ignore
    }
  }

  public playJump() {
    this.init();
    if (!this.ctx) return;
    try {
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(260, t);
      osc.frequency.exponentialRampToValueAtTime(720, t + 0.18);
      gain.gain.setValueAtTime(0.12, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(gain);
      gain.connect(this.output());
      osc.start(t);
      osc.stop(t + 0.24);
    } catch {
      // ignore
    }
  }

  /** Someone or something falls in the water. */
  /** A short burst of noise through a band: [when, frequency, loudness, length, sharpness]. */
  private crackle(parts: readonly (readonly [number, number, number, number, number])[]) {
    this.init();
    const noise = this.ctx && this.getNoiseBuffer();
    if (!this.ctx || !noise) return;
    const t = this.ctx.currentTime;
    for (const [at, freq, vol, len, q] of parts) {
      const src = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
      src.buffer = noise;
      f.type = 'bandpass';
      f.Q.value = q;
      f.frequency.value = freq;
      g.gain.setValueAtTime(vol, t + at);
      g.gain.exponentialRampToValueAtTime(0.0006, t + at + len);
      src.connect(f);
      f.connect(g);
      g.connect(this.output());
      src.start(t + at, Math.random());
      src.stop(t + at + len + 0.03);
    }
  }
  /** A blow on the ice of the board: the knock, the crack; `last`: it gives way, the bits ring on the ground. */
  public playIceHit(last: boolean) {
    try {
      const parts: [number, number, number, number, number][] = [[0.18, 240, 1.1, 0.09, 1.2], [0.18, 2600, 0.75, 0.05, 2.5], [0.2, 5200, 0.5, 0.12, 3]];
      for (let i = 0; i < (last ? 16 : 5); i++) parts.push([0.22 + Math.random() * (last ? 0.55 : 0.2), 3200 + Math.random() * 5200, (last ? 0.5 : 0.3) * (0.4 + Math.random() * 0.6), 0.03 + Math.random() * 0.08, 14]);
      if (last) parts.push([0.2, 900, 0.9, 0.3, 0.8]);
      this.crackle(parts);
    } catch {
      // ignore
    }
  }
  /**
   * An object screwed on the board: it lands on the deck, a screw turned in (or
   * out) for `seconds` with an electric screwdriver, the « clic » once it is tight.
   */
  public playScrewing(kind: 'land' | 'screw' | 'click', seconds = 0.4) {
    try {
      if (kind === 'land') this.crackle([[0, 190, 5, 0.16, 1], [0, 1300, 3, 0.07, 1.6]]);
      else if (kind === 'click') this.crackle([[0, 3300, 9, 0.05, 2.2], [0.05, 1900, 9, 0.1, 2], [0.055, 380, 8, 0.16, 1.2]]);
      else {
        this.screwMotor(seconds);
        // (the clutch once the screw is tight: quick hard knocks)
        const parts: [number, number, number, number, number][] = [[0, 1500, 0.9, 0.035, 2]];
        for (let at = seconds * 0.74; at < seconds; at += 0.026) parts.push([at, 2100, 3, 0.022, 2]);
        this.crackle(parts);
      }
    } catch {
      // ignore
    }
  }
  /** The motor of the electric screwdriver: it spins up, works harder as the screw goes in, stops short. */
  private screwMotor(seconds: number) {
    this.init();
    if (!this.ctx) return;
    const t = this.ctx.currentTime, out = this.ctx.createGain(), f = this.ctx.createBiquadFilter(), end = t + seconds;
    f.type = 'lowpass';
    f.frequency.value = 3200;
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(0.26, t + 0.05);
    out.gain.setValueAtTime(0.26, Math.max(t + 0.06, end - 0.06));
    out.gain.exponentialRampToValueAtTime(0.0006, end);
    // (the motor, its gears an octave and a bit above)
    for (const [type, k, vol] of [['sawtooth', 1, 0.8], ['square', 2.52, 0.28]] as const) {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(110 * k, t);
      o.frequency.exponentialRampToValueAtTime(330 * k, t + Math.min(0.12, seconds * 0.3));
      o.frequency.linearRampToValueAtTime(265 * k, t + seconds * 0.74);
      o.frequency.linearRampToValueAtTime(190 * k, end);
      g.gain.value = vol;
      o.connect(g);
      g.connect(f);
      o.start(t);
      o.stop(end + 0.02);
    }
    f.connect(out);
    out.connect(this.output());
  }
  /** The fans that try to turn, stuck in the ice: a hum that strains, clicks. */
  public playFanJam() {
    this.init();
    if (!this.ctx) return;
    try {
      const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain(), f = this.ctx.createBiquadFilter();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(46, t);
      for (let i = 0; i < 4; i++) {
        o.frequency.linearRampToValueAtTime(92, t + 0.12 + i * 0.2);
        o.frequency.linearRampToValueAtTime(48, t + 0.2 + i * 0.2);
      }
      f.type = 'lowpass';
      f.frequency.value = 700;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.22, t + 0.06);
      g.gain.exponentialRampToValueAtTime(0.0006, t + 0.95);
      o.connect(f);
      f.connect(g);
      g.connect(this.output());
      o.start(t);
      o.stop(t + 1);
      this.crackle([0.14, 0.34, 0.54, 0.74].map((at) => [at, 1900, 0.35, 0.04, 6] as const));
    } catch {
      // ignore
    }
  }
  private lastTeeth = 0;
  /** The teeth chattering: bursts of small dry knocks, the closer together the colder. */
  public updateTeeth(k: number) {
    const now = performance.now();
    if (now < this.lastTeeth) return;
    this.lastTeeth = now + 1500 + Math.random() * 3200 * (1.4 - k);
    try {
      const n = 5 + Math.round(Math.random() * 5 * (0.5 + k));
      this.crackle(Array.from({ length: n }, (_, i) => [i * 0.062 + Math.random() * 0.012, 2300 + Math.random() * 500, 0.1 + 0.12 * k, 0.018, 7] as const));
    } catch {
      // ignore
    }
  }

  public playSplash(power: number) {
    this.init();
    if (!this.ctx) return;
    try {
      const noise = this.getNoiseBuffer();
      if (!noise) return;
      const t = this.ctx.currentTime, long = 0.45 + 0.5 * power;
      // (the slap, then the drops falling back)
      for (const [at, freq, vol, len] of [[0, 900, 0.5, long * 0.5], [0.09, 3200, 0.22, long]] as const) {
        const src = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
        src.buffer = noise;
        f.type = 'bandpass';
        f.Q.value = 0.7;
        f.frequency.setValueAtTime(freq * 1.4, t + at);
        f.frequency.exponentialRampToValueAtTime(freq * 0.5, t + at + len);
        g.gain.setValueAtTime(0.0001, t + at);
        g.gain.exponentialRampToValueAtTime(vol * (0.25 + 0.75 * power), t + at + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0008, t + at + len);
        src.connect(f);
        f.connect(g);
        g.connect(this.output());
        src.start(t + at, Math.random());
        src.stop(t + at + len + 0.05);
      }
    } catch {
      // ignore
    }
  }

  public playLanding(intensity: number) {
    this.playImpact(Math.min(1, intensity * 0.7));
  }

  // Calculate 3D Pan (-1 to 1) and Volume Attenuation based on distance
  private getSpatialParams(px: number, py: number, pz: number, cx: number, cy: number, cz: number) {
    const dx = px - cx;
    const dy = py - cy;
    const dz = pz - cz;
    const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);

    // Pan: normalize X offset relative to distance
    const pan = Math.max(-1, Math.min(1, dx / Math.max(distance, 1)));
    
    // Physical Attenuation: 1.0 at normal camera distance (7m), louder when very close (up to 2.5x),
    // and falling off smoothly with distance to simulate authentic spatial audio.
    const referenceDistance = 7.0;
    const attenuation = Math.max(0.01, Math.min(2.5, referenceDistance / Math.max(distance, 0.5)));

    return { pan, attenuation, distance };
  }

  // --- SPATIAL HOVERBOARD DRIVE SOUND ---
  /** The board under the rider: the -X line has its own voices, the classic boards share the electric drive (hoverSound.ts). */
  public updateEngineSpatial(
    boardId: number,
    px: number, py: number, pz: number,
    cx: number, cy: number, cz: number,
    speedKmh: number, maxSpeedKmh: number,
    isMounted: boolean, isRagdoll: boolean,
    floatingHeightCm: number = 10
  ) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const off = { kmh: 0, on: false, pan: 0, attenuation: 0 };
    const on = isMounted && !isRagdoll;
    const { pan, attenuation } = on ? this.getSpatialParams(px, py, pz, cx, cy, cz) : { pan: 0, attenuation: 0 };
    const live = { kmh: speedKmh, on: true, pan, attenuation };
    const xLine = boardId === RIDE_X_ID || boardId === VOLT_X_ID;
    try {
      if (xLine && this.samples) this.hoverX ??= new HoverXSampleVoice(this.ctx, this.samples, this.output());
      // (the -X boards' own synthesized voices until the recording is ready)
      const recorded = Boolean(this.hoverX?.ready);
      if (on && boardId === RIDE_X_ID && !recorded) this.rideX ??= new RideXVoice(this.ctx, this.output());
      if (on && boardId === VOLT_X_ID && !recorded) this.voltX ??= new VoltXVoice(this.ctx, this.output());
      if (on && !xLine) this.hover ??= new HoverVoice(this.ctx, this.output());
    } catch {
      // Audio fallback
    }
    const recorded = Boolean(this.hoverX?.ready);
    this.hoverX?.update(t, { ...(on && xLine ? live : off), maxKmh: maxSpeedKmh });
    this.rideX?.update(t, on && boardId === RIDE_X_ID && !recorded ? live : off);
    this.voltX?.update(t, on && boardId === VOLT_X_ID && !recorded ? live : off);
    const classic = on && boardId !== RIDE_X_ID && boardId !== VOLT_X_ID;
    this.hover?.update(t, boardId, { ...(classic ? live : off), maxKmh: maxSpeedKmh, floatCm: floatingHeightCm });
  }

  /** Classic boards' sparks so far (checks). */
  public get hoverSparks(): number {
    return this.hover?.sparks ?? 0;
  }

  // --- SPATIAL FOOTSTEP ON PAVEMENT SOUND EFFECT ---
  public playFootstepOnPavement(
    px: number, py: number, pz: number,
    cx: number, cy: number, cz: number,
    speedMetersSec: number
  ) {
    this.init();
    if (!this.ctx) return;

    const now = performance.now();
    // Step interval depends on walking/running speed (320ms for run, 500ms for walk)
    const interval = Math.max(280, 520 - speedMetersSec * 45);
    if (now - this.lastFootstepTime < interval) return;

    this.lastFootstepTime = now;
    this.stepFootToggle = !this.stepFootToggle;

    const { pan, attenuation } = this.getSpatialParams(px, py, pz, cx, cy, cz);

    try {
      const currentTime = this.ctx.currentTime;

      // 1. High-frequency pavement shoe heel crunch (filtered noise)
      const bufferSize = this.ctx.sampleRate * 0.04; // 40ms noise burst
      const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const output = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }

      const noiseSource = this.ctx.createBufferSource();
      noiseSource.buffer = buffer;

      const noiseFilter = this.ctx.createBiquadFilter();
      noiseFilter.type = 'bandpass';
      // Slight pitch alternation between left and right foot
      const centerFreq = this.stepFootToggle ? 2800 : 3100;
      noiseFilter.frequency.setValueAtTime(centerFreq, currentTime);
      noiseFilter.Q.setValueAtTime(3.0, currentTime);

      const noiseGain = this.ctx.createGain();
      const vol = 0.12 * attenuation;
      noiseGain.gain.setValueAtTime(vol, currentTime);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, currentTime + 0.04);

      // 2. Low pavement impact thud (Sine pop)
      const thudOsc = this.ctx.createOscillator();
      const thudGain = this.ctx.createGain();
      thudOsc.type = 'sine';
      const startFreq = this.stepFootToggle ? 140 : 125;
      thudOsc.frequency.setValueAtTime(startFreq, currentTime);
      thudOsc.frequency.exponentialRampToValueAtTime(35, currentTime + 0.06);

      thudGain.gain.setValueAtTime(0.18 * attenuation, currentTime);
      thudGain.gain.exponentialRampToValueAtTime(0.001, currentTime + 0.06);

      // Panner for 3D placement
      let panner: StereoPannerNode | null = null;
      if ('createStereoPanner' in this.ctx) {
        panner = this.ctx.createStereoPanner();
        panner.pan.setValueAtTime(pan, currentTime);
      }

      // Connect noise and thud to panner and destination
      if (panner) {
        noiseSource.connect(noiseFilter);
        noiseFilter.connect(noiseGain);
        noiseGain.connect(panner);

        thudOsc.connect(thudGain);
        thudGain.connect(panner);

        panner.connect(this.output());
      } else {
        noiseSource.connect(noiseFilter);
        noiseFilter.connect(noiseGain);
        noiseGain.connect(this.output());

        thudOsc.connect(thudGain);
        thudGain.connect(this.output());
      }

      noiseSource.start(currentTime);
      thudOsc.start(currentTime);
      thudOsc.stop(currentTime + 0.06);
    } catch {
      // Audio error fallback
    }
  }

  // --- ELECTRIC CHARGING SOUND EFFECT ---
  public updateChargingSound(isCharging: boolean, px: number, py: number, pz: number, cx: number, cy: number, cz: number) {
    this.init();
    if (!this.ctx) return;

    if (!isCharging) {
      if (this.chargingGain) {
        this.chargingGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
      }
      this.isChargingAudioRunning = false;
      return;
    }

    if (!this.isChargingAudioRunning) {
      try {
        this.chargingOsc = this.ctx.createOscillator();
        this.chargingGain = this.ctx.createGain();

        this.chargingOsc.type = 'triangle';
        this.chargingOsc.frequency.setValueAtTime(180, this.ctx.currentTime); // High-voltage charge hum

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(800, this.ctx.currentTime);

        this.chargingGain.gain.setValueAtTime(0.15, this.ctx.currentTime);

        this.chargingOsc.connect(filter);
        filter.connect(this.chargingGain);
        this.chargingGain.connect(this.output());

        this.chargingOsc.start();
        this.isChargingAudioRunning = true;
      } catch {
        // Fallback
      }
    }

    const { attenuation } = this.getSpatialParams(px, py, pz, cx, cy, cz);

    if (this.chargingGain) {
      this.chargingGain.gain.setTargetAtTime(0.15 * attenuation, this.ctx.currentTime, 0.05);
    }
  }

  /** Sheet metal: a car running into something (`volume` 0 … 1). */
  public playCarCrash(volume: number) {
    this.init();
    if (!this.ctx || volume < 0.02) return;
    const t = this.ctx.currentTime, len = 0.45;
    const buf = this.ctx.createBuffer(1, Math.ceil(this.ctx.sampleRate * len), this.ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp((-9 * i) / d.length);
    const src = this.ctx.createBufferSource(), band = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    src.buffer = buf;
    band.type = 'bandpass';
    band.frequency.setValueAtTime(1400, t);
    band.frequency.exponentialRampToValueAtTime(260, t + len);
    band.Q.value = 0.8;
    g.gain.value = 0.75 * Math.min(1, volume);
    src.connect(band).connect(g).connect(this.output());
    src.start(t);
    // the body's thump under it
    const osc = this.ctx.createOscillator(), og = this.ctx.createGain();
    osc.frequency.setValueAtTime(95, t);
    osc.frequency.exponentialRampToValueAtTime(38, t + 0.22);
    og.gain.setValueAtTime(0.5 * Math.min(1, volume), t);
    og.gain.exponentialRampToValueAtTime(0.005, t + 0.25);
    osc.connect(og).connect(this.output());
    osc.start(t);
    osc.stop(t + 0.26);
  }

  public playFallSound() {
    this.init();
    if (!this.ctx) return;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'square';
    osc.frequency.setValueAtTime(150, this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(30, this.ctx.currentTime + 0.4);

    gain.gain.setValueAtTime(0.3, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.4);

    osc.connect(gain);
    gain.connect(this.output());

    osc.start();
    osc.stop(this.ctx.currentTime + 0.4);
  }

  public playCollectibleSound() {
    this.init();
    if (!this.ctx) return;

    const notes = [523.25, 659.25, 783.99, 1046.50]; // C5, E5, G5, C6
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, this.ctx.currentTime + idx * 0.06);

      gain.gain.setValueAtTime(0.15, this.ctx.currentTime + idx * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + idx * 0.06 + 0.2);

      osc.connect(gain);
      gain.connect(this.output());

      osc.start(this.ctx.currentTime + idx * 0.06);
      osc.stop(this.ctx.currentTime + idx * 0.06 + 0.2);
    });
  }

  public playPurchaseSound() {
    this.init();
    if (!this.ctx) return;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(440, this.ctx.currentTime);
    osc.frequency.setValueAtTime(880, this.ctx.currentTime + 0.1);

    gain.gain.setValueAtTime(0.2, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.3);

    osc.connect(gain);
    gain.connect(this.output());

    osc.start();
    osc.stop(this.ctx.currentTime + 0.3);
  }

  /**
   * TENZA E-SKATE: power-on (a rising electric whine as the LEDs come on,
   * then two bright notes: BOARD READY), and power-off (falling).
   */
  public playSkatePower(kind: 'boot' | 'ready' | 'off') {
    this.init();
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    const note = (f0: number, f1: number, at: number, dur: number, type: OscillatorType, peak: number) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f0, t0 + at);
      osc.frequency.exponentialRampToValueAtTime(f1, t0 + at + dur);
      gain.gain.setValueAtTime(0.0001, t0 + at);
      gain.gain.exponentialRampToValueAtTime(peak, t0 + at + Math.min(0.05, dur / 3));
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur);
      osc.connect(gain);
      gain.connect(this.output());
      osc.start(t0 + at);
      osc.stop(t0 + at + dur + 0.02);
    };
    if (kind === 'boot') {
      note(140, 1100, 0, 1.3, 'sawtooth', 0.035);
      note(280, 2200, 0.05, 1.25, 'sine', 0.05);
    } else if (kind === 'ready') {
      note(1320, 1320, 0, 0.12, 'triangle', 0.16);
      note(1760, 1760, 0.13, 0.22, 'triangle', 0.16);
    } else {
      note(1200, 120, 0, 0.8, 'sine', 0.07);
    }
  }

  /** Golden fireworks (TENZA NEW YEAR 2027): whistling rockets, then their bursts and crackles. */
  public playFireworks(rockets = 7) {
    this.init();
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    const noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.9), ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2.2);
    for (let i = 0; i < rockets; i++) {
      const at = t0 + i * 0.32 + Math.random() * 0.08;
      // the whistle going up
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(900 + Math.random() * 300, at);
      o.frequency.exponentialRampToValueAtTime(2600 + Math.random() * 600, at + 0.75);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.025, at + 0.1);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.78);
      o.connect(g);
      g.connect(this.output());
      o.start(at);
      o.stop(at + 0.8);
      // the burst: a thump, then the crackle
      const b = ctx.createBufferSource(), f = ctx.createBiquadFilter(), bg = ctx.createGain();
      b.buffer = noise;
      f.type = 'lowpass';
      f.frequency.setValueAtTime(2400, at + 0.8);
      f.frequency.exponentialRampToValueAtTime(400, at + 1.6);
      bg.gain.setValueAtTime(0.32, at + 0.8);
      bg.gain.exponentialRampToValueAtTime(0.0001, at + 1.7);
      b.connect(f);
      f.connect(bg);
      bg.connect(this.output());
      b.start(at + 0.8);
      for (let k = 0; k < 6; k++) {
        const c = ctx.createBufferSource(), cg = ctx.createGain(), hp = ctx.createBiquadFilter();
        c.buffer = noise;
        hp.type = 'highpass';
        hp.frequency.value = 3000;
        const ct = at + 1.0 + k * 0.09 + Math.random() * 0.05;
        cg.gain.setValueAtTime(0.06, ct);
        cg.gain.exponentialRampToValueAtTime(0.0001, ct + 0.05);
        c.connect(hp);
        hp.connect(cg);
        cg.connect(this.output());
        c.start(ct, Math.random() * 0.3, 0.06);
      }
    }
  }

  /** A few quick notes going up (the speed effect): `root` in Hz, bell-like. */
  private riff(root: number, steps: readonly number[], gain: number, pan = 0) {
    const ctx = this.ctx!, t0 = ctx.currentTime + 0.02;
    const out = ctx.createStereoPanner();
    out.pan.value = pan;
    out.connect(this.output());
    steps.forEach((st, i) => {
      const t = t0 + i * 0.075, f = root * Math.pow(2, st / 12), last = i === steps.length - 1, len = last ? 0.7 : 0.22;
      for (const [mult, type, g0] of [[1, 'triangle', 1], [2.01, 'sine', 0.35]] as const) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = type;
        o.frequency.value = f * mult;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(gain * g0, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + len);
        o.connect(g);
        g.connect(out);
        o.start(t);
        o.stop(t + len + 0.02);
      }
    });
    window.setTimeout(() => out.disconnect(), 2500);
  }

  /** A step of speed reached (1 … 5): a deep blow, and notes higher and longer at each step. */
  public playSpeedTier(tier: number, volume = 1) {
    this.init();
    if (!this.ctx) return;
    this.samples?.play('fxSpeedBoom', this.output(), (0.55 + tier * 0.06) * volume, 0, { rate: 1.08 - tier * 0.03 });
    const n = Math.max(1, Math.min(5, tier));
    // (pentatonic: always in tune with itself)
    this.riff(392 * Math.pow(2, ((n - 1) * 2) / 12), [0, 4, 7, 12, 16, 19].slice(0, 2 + n), 0.07 * volume);
  }

  /** A car brushed past, on its side; one after the other, the note climbs. */
  public playNearMiss(side: number, combo: number) {
    this.init();
    if (!this.ctx) return;
    this.samples?.play(combo % 2 ? 'fxNearA' : 'fxNearB', this.output(), 0.6, side * 0.8, { rate: 0.95 + Math.random() * 0.12 });
    const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
    this.riff(523.25, [scale[Math.min(scale.length - 1, Math.max(0, combo - 1))]], 0.08, side * 0.4);
  }

  public playChime() {
    this.init();
    if (!this.ctx) return;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(600, this.ctx.currentTime);
    gain.gain.setValueAtTime(0.15, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.5);

    osc.connect(gain);
    gain.connect(this.output());

    osc.start();
    osc.stop(this.ctx.currentTime + 0.5);
  }

  /** A home's doorbell: ding-dong (two soft bell notes, generated). */
  public playDoorbell(volume = 0.8) {
    this.init();
    if (!this.ctx || volume <= 0) return;
    const t0 = this.ctx.currentTime;
    const bell = (freq: number, at: number) => {
      for (const [mul, peak] of [[1, 0.22], [2.76, 0.05], [5.4, 0.02]] as const) {
        const osc = this.ctx!.createOscillator();
        const gain = this.ctx!.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * mul, t0 + at);
        gain.gain.setValueAtTime(0.0001, t0 + at);
        gain.gain.exponentialRampToValueAtTime(peak * volume, t0 + at + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 1.3);
        osc.connect(gain);
        gain.connect(this.output());
        osc.start(t0 + at);
        osc.stop(t0 + at + 1.35);
      }
    };
    bell(659.25, 0);
    bell(523.25, 0.45);
  }

  /** The in-game phone's notification sounds (short, generated): chime, ping, pop, bell. */
  public playPhoneNotif(kind: 'chime' | 'ping' | 'pop' | 'bell', volume = 0.7) {
    this.init();
    if (!this.ctx || volume <= 0) return;
    const t0 = this.ctx.currentTime;
    const note = (freq: number, at: number, dur: number, type: OscillatorType, peak: number) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0 + at);
      if (kind === 'pop') osc.frequency.exponentialRampToValueAtTime(freq * 0.45, t0 + at + dur);
      gain.gain.setValueAtTime(0.0001, t0 + at);
      gain.gain.exponentialRampToValueAtTime(peak * volume, t0 + at + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur);
      osc.connect(gain);
      gain.connect(this.output());
      osc.start(t0 + at);
      osc.stop(t0 + at + dur + 0.02);
    };
    try {
      if (kind === 'chime') {
        note(880, 0, 0.35, 'sine', 0.16);
        note(1318.5, 0.12, 0.45, 'sine', 0.13);
      } else if (kind === 'ping') {
        note(1760, 0, 0.25, 'triangle', 0.12);
      } else if (kind === 'pop') {
        note(620, 0, 0.12, 'sine', 0.22);
      } else {
        note(1046.5, 0, 0.9, 'sine', 0.14);
        note(2093, 0, 0.6, 'sine', 0.05);
        note(1568, 0.02, 0.7, 'sine', 0.05);
      }
    } catch {
      // Audio unavailable
    }
  }

  /** A TENZA Store's till: a click of the drawer, then two bright bells (« ka-ching »). */
  public playCashRegister() {
    this.init();
    if (!this.ctx) return;
    try {
      const t0 = this.ctx.currentTime;
      const noise = this.getNoiseBuffer();
      if (noise) {
        const src = this.ctx.createBufferSource();
        src.buffer = noise;
        const f = this.ctx.createBiquadFilter();
        f.type = 'bandpass';
        f.frequency.value = 3200;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.18, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.06);
        src.connect(f);
        f.connect(g);
        g.connect(this.output());
        src.start(t0);
        src.stop(t0 + 0.07);
      }
      for (const [freq, at] of [[2093, 0.06], [2637, 0.13]] as [number, number][]) {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t0 + at);
        gain.gain.setValueAtTime(0.0001, t0 + at);
        gain.gain.exponentialRampToValueAtTime(0.16, t0 + at + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.7);
        osc.connect(gain);
        gain.connect(this.output());
        osc.start(t0 + at);
        osc.stop(t0 + at + 0.72);
      }
    } catch {
      // Audio unavailable
    }
  }

  private storePad: { gain: GainNode; oscs: OscillatorNode[] } | null = null;
  private storeLevel = 0;

  private metroAir: { gain: GainNode; lp: BiquadFilterNode; src: AudioBufferSourceNode } | null = null;
  /** The metro: the air of the tunnel, the rumble of a train the faster it runs (m/s); 0: silent. */
  public updateMetroAmbient(level: number, speed: number) {
    if (level <= 0 && !this.metroAir) return;
    this.init();
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (!this.metroAir) {
      const buffer = this.getNoiseBuffer();
      if (!buffer) return;
      const src = this.ctx.createBufferSource(), lp = this.ctx.createBiquadFilter(), gain = this.ctx.createGain();
      src.buffer = buffer;
      src.loop = true;
      lp.type = 'lowpass';
      lp.frequency.value = 160;
      gain.gain.value = 0;
      src.connect(lp).connect(gain).connect(this.output());
      src.start();
      this.metroAir = { gain, lp, src };
    }
    const k = Math.min(1, speed / 17);
    this.metroAir.gain.gain.setTargetAtTime(level * (0.05 + 0.4 * k), t, 0.12);
    this.metroAir.lp.frequency.setTargetAtTime(150 + 420 * k, t, 0.15);
    if (level <= 0) {
      // (the way up: it dies away, then the sound is freed)
      const a = this.metroAir;
      this.metroAir = null;
      a.gain.gain.setTargetAtTime(0, t, 0.12);
      a.src.stop(t + 1);
    }
  }

  /** A train's doors: two notes up as they open, three down before they shut. */
  public playMetroDoors(open: boolean) {
    this.init();
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    (open ? [659.25, 880] : [783.99, 659.25, 523.25]).forEach((f, i) => {
      const o = this.ctx!.createOscillator(), g = this.ctx!.createGain(), at = t0 + i * 0.17;
      o.type = 'sine';
      o.frequency.value = f;
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.1, at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.45);
      o.connect(g).connect(this.output());
      o.start(at);
      o.stop(at + 0.5);
    });
  }

  /** The police officer: his car's door, the handcuffs taken out (a rattle), shut on a wrist (a ratchet, a click). */
  public playPoliceCue(kind: 'door' | 'cuffs' | 'click', volume = 1) {
    this.init();
    if (!this.ctx || volume <= 0) return;
    const ctx = this.ctx, t0 = ctx.currentTime;
    const knock = (freq: number, at: number, dur: number, peak: number, type: OscillatorType) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t0 + at);
      o.frequency.exponentialRampToValueAtTime(freq * 0.55, t0 + at + dur);
      g.gain.setValueAtTime(peak * volume, t0 + at);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur);
      o.connect(g).connect(this.output());
      o.start(t0 + at);
      o.stop(t0 + at + dur + 0.02);
    };
    const tick = (freq: number, at: number, dur: number, peak: number) => {
      const b = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
      const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      n.buffer = b;
      f.type = 'bandpass';
      f.frequency.value = freq;
      f.Q.value = 5;
      g.gain.value = peak * volume;
      n.connect(f).connect(g).connect(this.output());
      n.start(t0 + at);
    };
    if (kind === 'door') {
      tick(900, 0, 0.05, 0.5);
      knock(130, 0.36, 0.16, 0.32, 'sine');
      tick(420, 0.36, 0.09, 0.7);
    } else if (kind === 'cuffs') [0, 0.07, 0.16, 0.22, 0.34].forEach((at, i) => tick(3400 + i * 420, at, 0.05, 0.6));
    else {
      for (let i = 0; i < 6; i++) tick(4200, i * 0.032, 0.02, 0.6);
      tick(2600, 0.24, 0.06, 1);
      knock(1900, 0.24, 0.06, 0.05, 'square');
    }
  }

  /** The metro's gates: the card read (two short beeps), the flaps opening. */
  public playMetroTicket() {
    this.init();
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    [1567.98, 2093].forEach((f, i) => {
      const o = this.ctx!.createOscillator(), g = this.ctx!.createGain(), at = t0 + i * 0.11;
      o.type = 'square';
      o.frequency.value = f;
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.045, at + 0.005);
      g.gain.setValueAtTime(0.045, at + 0.07);
      g.gain.linearRampToValueAtTime(0, at + 0.09);
      o.connect(g).connect(this.output());
      o.start(at);
      o.stop(at + 0.1);
    });
  }

  /**
   * The soft music inside a TENZA Store: a slow chord, `level` 0 (silent, outside
   * or the rider's own music playing) … 1 (inside); it fades in and out.
   */
  public updateStoreAmbient(level: number) {
    const l = Math.max(0, Math.min(1, level));
    if (l === 0 && !this.storePad) return;
    this.init();
    if (!this.ctx) return;
    try {
      if (!this.storePad) {
        const gain = this.ctx.createGain();
        gain.gain.value = 0;
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 900;
        lp.connect(gain);
        gain.connect(this.output());
        const oscs = [261.63, 329.63, 392, 493.88, 130.81].map((f, i) => {
          const o = this.ctx!.createOscillator();
          o.type = i === 4 ? 'sine' : 'triangle';
          o.frequency.value = f;
          o.detune.value = (i - 2) * 4;
          const g = this.ctx!.createGain();
          g.gain.value = i === 4 ? 0.5 : 0.22;
          // a slow swell on each voice
          const lfo = this.ctx!.createOscillator();
          lfo.frequency.value = 0.07 + i * 0.03;
          const lg = this.ctx!.createGain();
          lg.gain.value = 0.12;
          lfo.connect(lg);
          lg.connect(g.gain);
          lfo.start();
          o.connect(g);
          g.connect(lp);
          o.start();
          return o;
        });
        this.storePad = { gain, oscs };
      }
      if (Math.abs(l - this.storeLevel) > 0.01) {
        this.storeLevel = l;
        this.storePad.gain.gain.setTargetAtTime(l * 0.06, this.ctx.currentTime, 0.6);
      }
      if (l === 0) {
        const pad = this.storePad;
        this.storePad = null;
        this.storeLevel = 0;
        const end = this.ctx.currentTime + 3;
        pad.oscs.forEach((o) => o.stop(end));
      }
    } catch {
      // Audio unavailable
    }
  }

  // --- Les Érables: a calm, warm pad and birdsong (by day) -------------------------------------
  private erablesPad: { gain: GainNode; oscs: OscillatorNode[] } | null = null;
  private erablesLevel = 0;
  private nextBird = 0;
  /** level 0 … 1: how much in the neighbourhood; `day` 0 (night) … 1: the birds sing by day. */
  public updateErablesAmbient(level: number, day = 1) {
    const l = Math.max(0, Math.min(1, level));
    if (l === 0 && !this.erablesPad) return;
    this.init();
    if (!this.ctx) return;
    try {
      const ctx = this.ctx;
      if (!this.erablesPad) {
        const gain = ctx.createGain();
        gain.gain.value = 0;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 700;
        lp.connect(gain);
        gain.connect(this.output());
        // F major with an added ninth, low and slow
        const oscs = [174.61, 220, 261.63, 392, 87.31].map((f, i) => {
          const o = ctx.createOscillator();
          o.type = i === 4 ? 'sine' : 'triangle';
          o.frequency.value = f;
          o.detune.value = (i - 2) * 3;
          const g = ctx.createGain();
          g.gain.value = i === 4 ? 0.45 : 0.2;
          const lfo = ctx.createOscillator();
          lfo.frequency.value = 0.05 + i * 0.021;
          const lg = ctx.createGain();
          lg.gain.value = 0.11;
          lfo.connect(lg);
          lg.connect(g.gain);
          lfo.start();
          o.connect(g);
          g.connect(lp);
          o.start();
          return o;
        });
        this.erablesPad = { gain, oscs };
        this.nextBird = ctx.currentTime + 1;
      }
      if (Math.abs(l - this.erablesLevel) > 0.01) {
        this.erablesLevel = l;
        this.erablesPad.gain.gain.setTargetAtTime(l * 0.05, ctx.currentTime, 0.8);
      }
      // A bird now and then: a few quick notes sliding up or down, from one side or the other
      if (l > 0.2 && day > 0.3 && ctx.currentTime >= this.nextBird) {
        this.nextBird = ctx.currentTime + 0.7 + Math.random() * 3.2 / Math.max(0.3, day);
        const pan = ctx.createStereoPanner();
        pan.pan.value = Math.random() * 1.6 - 0.8;
        const out = ctx.createGain();
        out.gain.value = l * day * (0.012 + Math.random() * 0.014);
        pan.connect(out);
        out.connect(this.output());
        const base = 2400 + Math.random() * 2200, notes = 2 + Math.floor(Math.random() * 5);
        let t = ctx.currentTime + 0.02;
        for (let i = 0; i < notes; i++) {
          const o = ctx.createOscillator(), g = ctx.createGain();
          const f = base * (0.85 + Math.random() * 0.4), len = 0.05 + Math.random() * 0.09;
          o.type = 'sine';
          o.frequency.setValueAtTime(f, t);
          o.frequency.exponentialRampToValueAtTime(f * (Math.random() < 0.5 ? 1.35 : 0.75), t + len);
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(1, t + 0.012);
          g.gain.linearRampToValueAtTime(0, t + len);
          o.connect(g);
          g.connect(pan);
          o.start(t);
          o.stop(t + len + 0.02);
          t += len + 0.03 + Math.random() * 0.07;
        }
      }
      if (l === 0) {
        const pad = this.erablesPad;
        this.erablesPad = null;
        this.erablesLevel = 0;
        pad.oscs.forEach((o) => o.stop(ctx.currentTime + 3));
      }
    } catch {
      // Audio unavailable
    }
  }

  /** A speed radar flashing: two dry clicks (its shutter). */
  public playRadarFlash() {
    this.init();
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const [at, f] of [[0, 3200], [0.09, 2400], [0.24, 3400]] as const) {
      const osc = this.ctx.createOscillator(), gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(f, t + at);
      osc.frequency.exponentialRampToValueAtTime(180, t + at + 0.04);
      gain.gain.setValueAtTime(0.13, t + at);
      gain.gain.exponentialRampToValueAtTime(0.001, t + at + 0.06);
      osc.connect(gain);
      gain.connect(this.output());
      osc.start(t + at);
      osc.stop(t + at + 0.07);
    }
  }

  public playBuzzer() {
    this.init();
    if (!this.ctx) return;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(120, this.ctx.currentTime);
    gain.gain.setValueAtTime(0.2, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.25);

    osc.connect(gain);
    gain.connect(this.output());

    osc.start();
    osc.stop(this.ctx.currentTime + 0.25);
  }

  public playOverdriveSound() {
    this.init();
    if (!this.ctx) return;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(300, this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1200, this.ctx.currentTime + 0.3);

    gain.gain.setValueAtTime(0.25, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.35);

    osc.connect(gain);
    gain.connect(this.output());

    osc.start();
    osc.stop(this.ctx.currentTime + 0.35);
  }

  /** A plane: its engines at the stand, the take-off (a long rise, then away), the landing (the wheels, the brakes). */
  public playPlane(what: 'idle' | 'takeoff' | 'land') {
    this.init();
    if (!this.ctx) return;
    const now = this.ctx.currentTime, len = what === 'idle' ? 5 : what === 'takeoff' ? 9 : 6.5;
    const src = this.ctx.createBufferSource(), buf = this.ctx.createBuffer(1, this.ctx.sampleRate * 2, this.ctx.sampleRate), d = buf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < d.length; i++) {
      b = 0.96 * b + 0.04 * (Math.random() * 2 - 1);
      d[i] = b * 3.2;
    }
    src.buffer = buf;
    src.loop = true;
    const low = this.ctx.createBiquadFilter(), gain = this.ctx.createGain(), whine = this.ctx.createOscillator(), wg = this.ctx.createGain();
    low.type = 'lowpass';
    whine.type = 'sine';
    const f = low.frequency, g = gain.gain, w = whine.frequency;
    g.setValueAtTime(0.0001, now);
    if (what === 'takeoff') {
      f.setValueAtTime(260, now);
      f.linearRampToValueAtTime(1500, now + 3.2);
      f.linearRampToValueAtTime(320, now + len);
      g.exponentialRampToValueAtTime(0.42, now + 3);
      w.setValueAtTime(420, now);
      w.linearRampToValueAtTime(980, now + 3);
      w.linearRampToValueAtTime(700, now + len);
    } else if (what === 'land') {
      f.setValueAtTime(500, now);
      f.linearRampToValueAtTime(900, now + 3);
      f.linearRampToValueAtTime(1300, now + 4.2);
      f.linearRampToValueAtTime(240, now + len);
      g.exponentialRampToValueAtTime(0.3, now + 3);
      w.setValueAtTime(620, now);
      w.linearRampToValueAtTime(380, now + len);
    } else {
      f.setValueAtTime(420, now);
      g.exponentialRampToValueAtTime(0.13, now + 0.8);
      w.setValueAtTime(460, now);
    }
    g.setValueAtTime(what === 'idle' ? 0.13 : what === 'takeoff' ? 0.42 : 0.3, now + len - 2.4);
    g.exponentialRampToValueAtTime(0.0001, now + len);
    wg.gain.value = 0.045;
    src.connect(low);
    low.connect(gain);
    whine.connect(wg);
    wg.connect(gain);
    gain.connect(this.output());
    src.start(now);
    whine.start(now);
    src.stop(now + len);
    whine.stop(now + len);
    if (what === 'land') {
      // the wheels touch
      const o = this.ctx.createOscillator(), og = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(900, now + 3);
      o.frequency.exponentialRampToValueAtTime(260, now + 3.35);
      og.gain.setValueAtTime(0.0001, now + 2.99);
      og.gain.exponentialRampToValueAtTime(0.16, now + 3.03);
      og.gain.exponentialRampToValueAtTime(0.0001, now + 3.4);
      o.connect(og);
      og.connect(this.output());
      o.start(now + 2.99);
      o.stop(now + 3.45);
    }
  }
  /** The camera jumps a step up (or down), as a breath of air. */
  public playFlightStep(up: boolean) {
    this.init();
    if (!this.ctx) return;
    const now = this.ctx.currentTime, src = this.ctx.createBufferSource(), buf = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    src.buffer = buf;
    const band = this.ctx.createBiquadFilter(), gain = this.ctx.createGain();
    band.type = 'bandpass';
    band.Q.value = 0.9;
    band.frequency.setValueAtTime(up ? 300 : 2400, now);
    band.frequency.exponentialRampToValueAtTime(up ? 2400 : 300, now + 0.55);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.36, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.8);
    src.connect(band);
    band.connect(gain);
    gain.connect(this.output());
    src.start(now);
    src.stop(now + 0.85);
  }

  public playTeleportSound() {
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(200, now);
    osc1.frequency.exponentialRampToValueAtTime(1800, now + 0.35);

    osc2.type = 'sawtooth';
    osc2.frequency.setValueAtTime(400, now);
    osc2.frequency.exponentialRampToValueAtTime(2400, now + 0.35);

    gain.gain.setValueAtTime(0.3, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(this.output());

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.4);
    osc2.stop(now + 0.4);
  }

  public playAutopilotStart() {
    this.init();
    if (!this.ctx) return;

    try {
      const now = this.ctx.currentTime;
      // Futuristic 4-tone ascending chord: A4 (440Hz) -> C#5 (554.37Hz) -> E5 (659.25Hz) + High Shimmer A5 (880Hz)
      const freqs = [440, 554.37, 659.25, 880];
      freqs.forEach((f, i) => {
        const osc = this.ctx!.createOscillator();
        const gain = this.ctx!.createGain();
        const filter = this.ctx!.createBiquadFilter();

        osc.type = i === 3 ? 'sine' : 'triangle';
        const startTime = now + i * 0.07;
        osc.frequency.setValueAtTime(f, startTime);
        osc.frequency.exponentialRampToValueAtTime(f * 1.05, startTime + 0.15);

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(1800, startTime);

        gain.gain.setValueAtTime(0.18, startTime);
        gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.22);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx!.destination);

        osc.start(startTime);
        osc.stop(startTime + 0.22);
      });
    } catch {
      // Audio context fallback
    }
  }

  /** Blind spot taken while the autopilot wanted to move over: one short warning beep. */
  public playBlindSpotBeep() {
    this.init();
    if (!this.ctx) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(760, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.14, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
      osc.connect(gain);
      gain.connect(this.output());
      osc.start(now);
      osc.stop(now + 0.22);
    } catch {
      // audio unavailable
    }
  }

  /** Autopilot blocked: two high / low warning beeps, like a driving-assist alert. */
  public playAutopilotAlert() {
    this.init();
    if (!this.ctx) return;
    try {
      const now = this.ctx.currentTime;
      [0, 0.22, 0.44].forEach((delay, i) => {
        const osc = this.ctx!.createOscillator();
        const gain = this.ctx!.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(i % 2 ? 660 : 990, now + delay);
        gain.gain.setValueAtTime(0.0001, now + delay);
        gain.gain.exponentialRampToValueAtTime(0.13, now + delay + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + 0.18);
        osc.connect(gain);
        gain.connect(this.output());
        osc.start(now + delay);
        osc.stop(now + delay + 0.2);
      });
    } catch {
      // audio unavailable
    }
  }

  public playAutopilotStop() {
    this.init();
    if (!this.ctx) return;

    try {
      const now = this.ctx.currentTime;
      // Futuristic 3-tone descending chime: E5 (659.25Hz) -> C#5 (554.37Hz) -> A4 (440Hz -> 220Hz glide)
      const tones = [
        { freq: 659.25, delay: 0.0 },
        { freq: 554.37, delay: 0.08 },
        { freq: 440.0, delay: 0.16, glideTo: 220.0 },
      ];

      tones.forEach((t) => {
        const osc = this.ctx!.createOscillator();
        const gain = this.ctx!.createGain();
        const filter = this.ctx!.createBiquadFilter();

        osc.type = 'sawtooth';
        const startTime = now + t.delay;
        osc.frequency.setValueAtTime(t.freq, startTime);
        if (t.glideTo) {
          osc.frequency.exponentialRampToValueAtTime(t.glideTo, startTime + 0.3);
        }

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(1200, startTime);

        gain.gain.setValueAtTime(0.2, startTime);
        gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.32);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx!.destination);

        osc.start(startTime);
        osc.stop(startTime + 0.32);
      });
    } catch {
      // Audio context fallback
    }
  }

  // --- SUBTLE HAPTIC-LIKE GAME SAVED SOUND EFFECT ---
  public playSaveHaptic() {
    this.init();
    if (!this.ctx) return;

    try {
      // Hardware haptic vibration pulse if supported on browser/mobile
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate([15, 30, 20]);
        } catch {
          // Ignore vibration restrictions
        }
      }

      const t = this.ctx.currentTime;

      // First micro-tap: Low sub-frequency tactile thud (150Hz -> 80Hz)
      const osc1 = this.ctx.createOscillator();
      const gain1 = this.ctx.createGain();
      const filter1 = this.ctx.createBiquadFilter();

      osc1.type = 'triangle';
      osc1.frequency.setValueAtTime(150, t);
      osc1.frequency.exponentialRampToValueAtTime(80, t + 0.04);

      filter1.type = 'lowpass';
      filter1.frequency.setValueAtTime(500, t);

      gain1.gain.setValueAtTime(0.12, t);
      gain1.gain.exponentialRampToValueAtTime(0.001, t + 0.04);

      osc1.connect(filter1);
      filter1.connect(gain1);
      gain1.connect(this.output());

      osc1.start(t);
      osc1.stop(t + 0.04);

      // Second micro-tap 40ms later: Crisp cybernetic haptic pulse (520Hz -> 780Hz)
      const t2 = t + 0.04;
      const osc2 = this.ctx.createOscillator();
      const gain2 = this.ctx.createGain();
      const filter2 = this.ctx.createBiquadFilter();

      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(520, t2);
      osc2.frequency.exponentialRampToValueAtTime(780, t2 + 0.045);

      filter2.type = 'bandpass';
      filter2.frequency.setValueAtTime(1200, t2);

      gain2.gain.setValueAtTime(0.08, t2);
      gain2.gain.exponentialRampToValueAtTime(0.001, t2 + 0.045);

      osc2.connect(filter2);
      filter2.connect(gain2);
      gain2.connect(this.output());

      osc2.start(t2);
      osc2.stop(t2 + 0.045);
    } catch {
      // Audio context fallback
    }
  }

  // --- VOICE RECOGNITION AUDIO CUES ---
  public playVoiceListeningStart() {
    this.init();
    if (!this.ctx) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, now); // D5
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.12); // A5
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(gain);
      gain.connect(this.output());
      osc.start(now);
      osc.stop(now + 0.18);
    } catch {
      // Fallback
    }
  }

  public playVoiceCommandSuccess() {
    this.init();
    if (!this.ctx) return;
    try {
      const now = this.ctx.currentTime;
      // High bright futuristic double-chirp (880Hz -> 1320Hz)
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(783.99, now); // G5
      osc1.frequency.setValueAtTime(1046.50, now + 0.08); // C6

      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(1174.66, now); // D6
      osc2.frequency.setValueAtTime(1567.98, now + 0.08); // G6

      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(this.output());

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 0.25);
      osc2.stop(now + 0.25);
    } catch {
      // Fallback
    }
  }

  public playVoiceCommandError() {
    this.init();
    if (!this.ctx) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(250, now);
      osc.frequency.exponentialRampToValueAtTime(140, now + 0.15);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.connect(gain);
      gain.connect(this.output());
      osc.start(now);
      osc.stop(now + 0.2);
    } catch {
      // Fallback
    }
  }

  private lastBatteryWarningTime = 0;
  public playBatteryWarningBeep(batteryRatio: number) {
    if (batteryRatio >= 0.20) return;
    this.init();
    if (!this.ctx) return;

    const now = performance.now();
    // Interval decreases as battery drops: e.g. 1100ms at 20%, 200ms at 0%
    const interval = Math.max(200, 1100 * (batteryRatio / 0.2));
    if (now - this.lastBatteryWarningTime < interval) return;
    this.lastBatteryWarningTime = now;

    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      // Pitch rises as battery gets lower: 880Hz at 20% to 1760Hz near 0%
      const freq = 880 + (1 - batteryRatio / 0.2) * 880;
      osc.frequency.setValueAtTime(freq, this.ctx.currentTime);

      gain.gain.setValueAtTime(0.14, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.12);

      osc.connect(gain);
      gain.connect(this.output());

      osc.start();
      osc.stop(this.ctx.currentTime + 0.12);
    } catch {
      // Audio error fallback
    }
  }

  // --- DYNAMIC AMBIENT WEATHER SOUND SYSTEM ---
  private weatherRainSource: AudioBufferSourceNode | null = null;
  private weatherRainFilter: BiquadFilterNode | null = null;
  private weatherRainGain: GainNode | null = null;

  private weatherWindSource: AudioBufferSourceNode | null = null;
  private weatherWindFilter: BiquadFilterNode | null = null;
  private weatherWindGain: GainNode | null = null;
  private weatherWindLfo: OscillatorNode | null = null;
  private weatherWindLfoGain: GainNode | null = null;

  private weatherFogOsc: OscillatorNode | null = null;
  private weatherFogFilter: BiquadFilterNode | null = null;
  private weatherFogGain: GainNode | null = null;

  private isWeatherAudioRunning = false;
  private noiseBuffer: AudioBuffer | null = null;
  private lastDropletTime = 0;

  private getNoiseBuffer(): AudioBuffer | null {
    if (!this.ctx) return null;
    if (!this.noiseBuffer) {
      const sampleRate = this.ctx.sampleRate;
      const bufferSize = sampleRate * 2; // 2 seconds of pink noise
      const buffer = this.ctx.createBuffer(2, bufferSize, sampleRate);

      for (let channel = 0; channel < 2; channel++) {
        const data = buffer.getChannelData(channel);
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < bufferSize; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
          b6 = white * 0.115926;
        }
      }
      this.noiseBuffer = buffer;
    }
    return this.noiseBuffer;
  }

  private startWeatherAudio() {
    this.init();
    if (!this.ctx || this.isWeatherAudioRunning) return;

    try {
      const noise = this.getNoiseBuffer();
      if (!noise) return;

      const t = this.ctx.currentTime;

      // 1. Rain Loop (Lowpass filtered stereo noise)
      this.weatherRainSource = this.ctx.createBufferSource();
      this.weatherRainSource.buffer = noise;
      this.weatherRainSource.loop = true;

      this.weatherRainFilter = this.ctx.createBiquadFilter();
      this.weatherRainFilter.type = 'lowpass';
      this.weatherRainFilter.frequency.setValueAtTime(1200, t);

      this.weatherRainGain = this.ctx.createGain();
      this.weatherRainGain.gain.setValueAtTime(0, t);

      this.weatherRainSource.connect(this.weatherRainFilter);
      this.weatherRainFilter.connect(this.weatherRainGain);
      this.weatherRainGain.connect(this.output());

      this.weatherRainSource.start(t);

      // 2. Wind Loop (Bandpass filtered noise with LFO gusting frequency sweep)
      this.weatherWindSource = this.ctx.createBufferSource();
      this.weatherWindSource.buffer = noise;
      this.weatherWindSource.loop = true;

      this.weatherWindFilter = this.ctx.createBiquadFilter();
      this.weatherWindFilter.type = 'bandpass';
      this.weatherWindFilter.frequency.setValueAtTime(400, t);
      this.weatherWindFilter.Q.setValueAtTime(2.2, t);

      this.weatherWindGain = this.ctx.createGain();
      this.weatherWindGain.gain.setValueAtTime(0, t);

      this.weatherWindLfo = this.ctx.createOscillator();
      this.weatherWindLfo.type = 'sine';
      this.weatherWindLfo.frequency.setValueAtTime(0.2, t);

      this.weatherWindLfoGain = this.ctx.createGain();
      this.weatherWindLfoGain.gain.setValueAtTime(180, t);

      this.weatherWindLfo.connect(this.weatherWindLfoGain);
      this.weatherWindLfoGain.connect(this.weatherWindFilter.frequency);

      this.weatherWindSource.connect(this.weatherWindFilter);
      this.weatherWindFilter.connect(this.weatherWindGain);
      this.weatherWindGain.connect(this.output());

      this.weatherWindSource.start(t);
      this.weatherWindLfo.start(t);

      // 3. Fog Atmospheric Drone
      this.weatherFogOsc = this.ctx.createOscillator();
      this.weatherFogOsc.type = 'sawtooth';
      this.weatherFogOsc.frequency.setValueAtTime(140, t);

      this.weatherFogFilter = this.ctx.createBiquadFilter();
      this.weatherFogFilter.type = 'lowpass';
      this.weatherFogFilter.frequency.setValueAtTime(200, t);

      this.weatherFogGain = this.ctx.createGain();
      this.weatherFogGain.gain.setValueAtTime(0, t);

      this.weatherFogOsc.connect(this.weatherFogFilter);
      this.weatherFogFilter.connect(this.weatherFogGain);
      this.weatherFogGain.connect(this.output());

      this.weatherFogOsc.start(t);

      this.isWeatherAudioRunning = true;
    } catch {
      // Audio error fallback
    }
  }

  private playDropletTap() {
    if (!this.ctx) return;
    try {
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'sine';
      const pitch = 1800 + Math.random() * 1600;
      osc.frequency.setValueAtTime(pitch, t);
      osc.frequency.exponentialRampToValueAtTime(pitch * 0.4, t + 0.02);

      gain.gain.setValueAtTime(0.025 + Math.random() * 0.035, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.02);

      let panner: StereoPannerNode | null = null;
      if ('createStereoPanner' in this.ctx) {
        panner = this.ctx.createStereoPanner();
        panner.pan.setValueAtTime(Math.random() * 2 - 1, t);
      }

      if (panner) {
        osc.connect(gain);
        gain.connect(panner);
        panner.connect(this.output());
      } else {
        osc.connect(gain);
        gain.connect(this.output());
      }

      osc.start(t);
      osc.stop(t + 0.025);
    } catch {
      // Ignore audio error
    }
  }

  /** The recorded weather (the better qualities): rain, drops on the visor, wind, blizzard; heard through one filter (muffled under a roof). */
  private wx: { bus: BiquadFilterNode; rain: LoopVoice; visor: LoopVoice; wind: LoopVoice; blizzard: LoopVoice } | null = null;
  private lastClose: 'wxThunderA' | 'wxThunderB' = 'wxThunderB';

  /** The recorded weather's own way out: everything of it goes through the filter. */
  private weatherBus() {
    if (!this.ctx || !this.samples) return null;
    if (!this.wx) {
      const bus = this.ctx.createBiquadFilter();
      bus.type = 'lowpass';
      bus.frequency.value = 20000;
      bus.connect(this.output());
      const v = (n: 'wxRain' | 'wxVisor' | 'wxWind' | 'wxBlizzard') => new LoopVoice(this.ctx!, this.samples!, n, bus);
      this.wx = { bus, rain: v('wxRain'), visor: v('wxVisor'), wind: v('wxWind'), blizzard: v('wxBlizzard') };
    }
    return this.wx;
  }

  /**
   * The thunder of a strike `dist` metres away, now (the engine waits for the
   * sound to come): a crack close by, a long roll from afar; `pan` its side.
   */
  public playThunder(dist: number, pan: number, indoor: boolean) {
    this.init();
    if (!this.ctx || !this.samples) return;
    const wx = this.weatherBus();
    if (!wx) return;
    const close = dist < 420, name = close ? (this.lastClose = this.lastClose === 'wxThunderA' ? 'wxThunderB' : 'wxThunderA') : 'wxThunderFar';
    const gain = (close ? 1.15 - 0.55 * (dist / 420) : Math.max(0.3, 0.95 - dist / 4200)) * (indoor ? 0.6 : 1);
    this.samples.play(name, wx.bus, gain, pan * 0.6, { rate: 0.9 + Math.random() * 0.16 });
  }

  /**
   * The sound of the weather. `now` (the better qualities): how hard it rains,
   * the wind's gusts, the blizzard (0 … 1), under a roof or not, in first
   * person (the drops on the visor): the recordings then play instead of the
   * synthesized rain and wind (which stay until they are read).
   */
  public updateWeatherAmbient(sky: 'clear' | 'rain' | 'fog' | 'snow' | 'blizzard' | 'freezing', speedKmh: number, now?: { rain: number; gust: number; blizzard: number; indoor: boolean; visor: boolean }) {
    this.init();
    if (!this.ctx) return;
    // (snow: muffled, like fog; a blizzard: the same, with a howling wind)
    // (freezing rain: rain, with the ticks of its ice)
    const weather = sky === 'snow' || sky === 'blizzard' ? 'fog' : sky === 'freezing' ? 'rain' : sky;

    if (!this.isWeatherAudioRunning) {
      this.startWeatherAudio();
    }

    if (!this.isWeatherAudioRunning) return;

    const t = this.ctx.currentTime;
    const speedRatio = Math.min(Math.max(speedKmh / 100, 0), 1.5);

    let targetRainGain = 0;
    let targetRainFreq = 1200;

    let targetWindGain = 0;
    let targetWindFreq = 300;

    let targetFogGain = 0;

    if (weather === 'rain') {
      targetRainGain = 0.22;
      targetRainFreq = 1200 + speedRatio * 1800;

      targetWindGain = 0.08 + speedRatio * 0.22;
      targetWindFreq = 380 + speedRatio * 500;

      targetFogGain = 0;

      const nowMs = performance.now();
      if (nowMs - this.lastDropletTime > (60 + Math.random() * 110)) {
        this.lastDropletTime = nowMs;
        this.playDropletTap();
        if (sky === 'freezing' && !now?.indoor) this.crackle([0, 0.03, 0.05].map((at) => [at + Math.random() * 0.04, 4200 + Math.random() * 4200, 0.05 + Math.random() * 0.05, 0.02, 16] as const));
      }
    } else if (weather === 'fog') {
      targetRainGain = 0;

      targetWindGain = 0.16 + speedRatio * 0.24;
      targetWindFreq = 320 + speedRatio * 450;

      targetFogGain = 0.08;
      if (sky === 'blizzard') {
        targetWindGain = 0.34 + speedRatio * 0.2;
        targetWindFreq = 420 + Math.sin(t * 0.7) * 120 + speedRatio * 400;
      }
    } else {
      // Clear weather
      targetRainGain = 0;

      targetWindGain = speedRatio * 0.18;
      targetWindFreq = 260 + speedRatio * 420;

      targetFogGain = 0;
    }

    const wx = now && (now.rain > 0.02 || now.gust > 0.02 || this.wx) ? this.weatherBus() : this.wx;
    if (wx && this.samples) {
      const n = now ?? { rain: 0, gust: 0, blizzard: 0, indoor: false, visor: false };
      const wet = n.rain > 0.02, blow = n.gust > 0.02, storm = n.blizzard > 0.02;
      const side = Math.sin(t * 0.23) * 0.35;
      wx.bus.frequency.setTargetAtTime(n.indoor ? 520 : 20000, t, 0.25);
      wx.rain.update(t, { on: wet, gain: 0.28 + 1.05 * n.rain, pan: 0, rate: 0.96 + 0.1 * n.rain });
      wx.visor.update(t, { on: wet && n.visor && !n.indoor, gain: (0.35 + 0.9 * n.rain) * (1 + 0.5 * speedRatio), pan: 0, rate: 1 + 0.25 * speedRatio });
      wx.wind.update(t, { on: blow, gain: n.gust * (0.75 + 0.5 * speedRatio), pan: side, rate: 0.92 + 0.2 * n.gust });
      wx.blizzard.update(t, { on: storm, gain: n.blizzard * (0.5 + 0.85 * n.gust), pan: -side, rate: 0.94 + 0.14 * n.gust });
      // (the thunder is read as soon as it rains: ready for the first strike)
      if (wet) for (const s of ['wxThunderA', 'wxThunderB', 'wxThunderFar'] as const) this.samples.get(s);
      if (wet && this.samples.get('wxRain')) targetRainGain = 0;
      if ((blow && this.samples.get('wxWind')) || (storm && this.samples.get('wxBlizzard'))) targetWindGain = speedRatio * 0.16;
    }

    if (this.weatherRainGain && this.weatherRainFilter) {
      this.weatherRainGain.gain.setTargetAtTime(targetRainGain, t, 0.3);
      this.weatherRainFilter.frequency.setTargetAtTime(targetRainFreq, t, 0.3);
    }

    if (this.weatherWindGain && this.weatherWindFilter) {
      this.weatherWindGain.gain.setTargetAtTime(targetWindGain, t, 0.3);
      this.weatherWindFilter.frequency.setTargetAtTime(targetWindFreq, t, 0.3);
    }

    if (this.weatherFogGain) {
      this.weatherFogGain.gain.setTargetAtTime(targetFogGain, t, 0.3);
    }
  }

  // Immediately mute/stop all active game audio loops (engine, weather, charging)
  public stopAllGameSounds() {
    this.updateStoreAmbient(0);
    this.updateErablesAmbient(0);
    this.updateMetroAmbient(0, 0);
    if (!this.ctx) return;
    try {
      const t = this.ctx.currentTime;
      this.hover?.update(t, -1, { kmh: 0, maxKmh: 10, on: false, pan: 0, attenuation: 0 });
      this.voltX?.update(t, { kmh: 0, on: false, pan: 0, attenuation: 0 });
      this.rideX?.update(t, { kmh: 0, on: false, pan: 0, attenuation: 0 });
      this.hoverX?.update(t, { kmh: 0, on: false, pan: 0, attenuation: 0, maxKmh: 10 });
      this.trafficSiren?.update(t, { on: false, gain: 0, pan: 0 });
      this.trafficEngine?.update(t, { on: false, gain: 0, pan: 0 });
      this.idleCars?.update(t, { on: false, gain: 0, pan: 0 });
      if (this.wx) for (const v of [this.wx.rain, this.wx.visor, this.wx.wind, this.wx.blizzard]) v.update(t, { on: false, gain: 0, pan: 0 });
      if (this.chargingGain) {
        this.chargingGain.gain.setTargetAtTime(0, t, 0.02);
        this.isChargingAudioRunning = false;
      }
      if (this.weatherRainGain) {
        this.weatherRainGain.gain.setTargetAtTime(0, t, 0.02);
      }
      if (this.weatherWindGain) {
        this.weatherWindGain.gain.setTargetAtTime(0, t, 0.02);
      }
      if (this.weatherFogGain) {
        this.weatherFogGain.gain.setTargetAtTime(0, t, 0.02);
      }
    } catch {
      // Audio fallback
    }
  }

  // Spatial 3D Car Horn (Honks for 5 seconds from the vehicle position)
  public playSpatialCarHorn(carX: number, carY: number, carZ: number, playerX: number, playerY: number, playerZ: number, durationSec = 5.0) {
    this.init();
    if (!this.ctx) return;

    try {
      const t = this.ctx.currentTime;
      const { pan, attenuation } = this.getSpatialParams(carX, carY, carZ, playerX, playerY, playerZ);

      // Dual-tone harmonic horn frequencies (classic NYC American car horn: F4 + A4 / ~349Hz + ~440Hz)
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const oscSub = this.ctx.createOscillator();

      osc1.type = 'sawtooth';
      osc1.frequency.setValueAtTime(349, t); // F4
      osc1.frequency.linearRampToValueAtTime(353, t + durationSec);

      osc2.type = 'sawtooth';
      osc2.frequency.setValueAtTime(440, t); // A4
      osc2.frequency.linearRampToValueAtTime(444, t + durationSec);

      oscSub.type = 'triangle';
      oscSub.frequency.setValueAtTime(175, t); // Sub harmonic warmth

      // Filter to simulate car body resonance
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(800, t);
      filter.Q.setValueAtTime(1.8, t);

      // Master horn gain
      const hornGain = this.ctx.createGain();
      const baseVol = Math.min(0.45 * attenuation, 0.65);

      // Realistic angry 5-second honk rhythm:
      // Pattern: [0.0s - 0.7s: Honk 1] -> [0.85s - 1.6s: Honk 2] -> [1.8s - 3.4s: LONG ANGRY HONK] -> [3.6s - 4.3s: Honk 4] -> [4.45s - 5.0s: Final Honk]
      hornGain.gain.setValueAtTime(0.001, t);

      // Honk 1 (0.0s -> 0.7s)
      hornGain.gain.setValueAtTime(baseVol, t + 0.02);
      hornGain.gain.setValueAtTime(baseVol, t + 0.68);
      hornGain.gain.setValueAtTime(0.001, t + 0.72);

      // Honk 2 (0.85s -> 1.55s)
      hornGain.gain.setValueAtTime(baseVol, t + 0.85);
      hornGain.gain.setValueAtTime(baseVol, t + 1.50);
      hornGain.gain.setValueAtTime(0.001, t + 1.55);

      // Long angry blast (1.75s -> 3.35s)
      hornGain.gain.setValueAtTime(baseVol * 1.1, t + 1.75);
      hornGain.gain.setValueAtTime(baseVol * 1.1, t + 3.30);
      hornGain.gain.setValueAtTime(0.001, t + 3.38);

      // Honk 4 (3.55s -> 4.25s)
      hornGain.gain.setValueAtTime(baseVol, t + 3.55);
      hornGain.gain.setValueAtTime(baseVol, t + 4.20);
      hornGain.gain.setValueAtTime(0.001, t + 4.25);

      // Final short blast (4.45s -> 5.0s)
      hornGain.gain.setValueAtTime(baseVol, t + 4.45);
      hornGain.gain.setValueAtTime(baseVol, t + 4.95);
      hornGain.gain.exponentialRampToValueAtTime(0.0001, t + 5.0);

      // Panner Node for 3D Spatial Position
      let panner: StereoPannerNode | null = null;
      if ('createStereoPanner' in this.ctx) {
        panner = this.ctx.createStereoPanner();
        panner.pan.setValueAtTime(pan, t);
      }

      // Connect nodes
      osc1.connect(filter);
      osc2.connect(filter);
      oscSub.connect(filter);
      filter.connect(hornGain);

      if (panner) {
        hornGain.connect(panner);
        panner.connect(this.output());
      } else {
        hornGain.connect(this.output());
      }

      osc1.start(t);
      osc2.start(t);
      oscSub.start(t);

      osc1.stop(t + durationSec + 0.1);
      osc2.stop(t + durationSec + 0.1);
      oscSub.stop(t + durationSec + 0.1);
    } catch {
      // Audio fallback
    }
  }

  /** The hoots of Yaoundé's streets: a motorcycle's thin one, a taxi's two short ones looking for a passenger. */
  private hoot(pan: number, volume: number, who: 'moto' | 'taxi') {
    try {
      const ctx = this.ctx!, t = ctx.currentTime, out = ctx.createGain(), base = Math.max(0.015, Math.min(0.2, 0.17 * volume));
      const beeps = who === 'moto' ? (Math.random() < 0.5 ? [[0, 0.13]] : [[0, 0.09], [0.15, 0.12]]) : [[0, 0.08], [0.17, 0.1]];
      out.gain.setValueAtTime(0.0001, t);
      for (const [at, long] of beeps) {
        out.gain.setValueAtTime(0.0001, t + at);
        out.gain.exponentialRampToValueAtTime(base, t + at + 0.012);
        out.gain.setValueAtTime(base, t + at + long);
        out.gain.exponentialRampToValueAtTime(0.0001, t + at + long + 0.03);
      }
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = who === 'moto' ? 2100 : 1300;
      filter.Q.value = 0.7;
      const end = beeps[beeps.length - 1], k = 0.95 + Math.random() * 0.12;
      for (const f of who === 'moto' ? [610, 618] : [420, 505]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f * k;
        o.connect(filter);
        o.start(t);
        o.stop(t + end[0] + end[1] + 0.05);
      }
      filter.connect(out);
      if ('createStereoPanner' in ctx) {
        const p = ctx.createStereoPanner();
        p.pan.value = Math.max(-1, Math.min(1, pan));
        out.connect(p);
        p.connect(this.output());
      } else out.connect(this.output());
    } catch {
      // Audio unavailable
    }
  }

  /**
   * Short, recognisable two-tone car horn ("tut-tuuut", under 1 s).
   * `pan` -1..1 (left..right of the camera), `volume` from distance.
   */
  public playShortCarHorn(pan: number, volume: number, vehicle: 'car' | 'truck' | 'moto' | 'taxi' = 'car') {
    this.init();
    if (!this.ctx) return;
    if (vehicle === 'moto' || vehicle === 'taxi') {
      this.hoot(pan, volume, vehicle);
      return;
    }
    try {
      // The recorded horns: the cars' two, the vans' (trucks') two
      const pick = HORNS[vehicle][Math.floor(Math.random() * HORNS[vehicle].length)];
      if (this.samples?.play(pick, this.output(), Math.max(0.03, Math.min(0.6, 0.5 * volume)), pan)) return;
      const t = this.ctx.currentTime;
      const out = this.ctx.createGain();
      const base = Math.max(0.02, Math.min(0.32, 0.28 * volume));
      out.gain.setValueAtTime(0.0001, t);
      // Blast 1: 0.00–0.20 s, blast 2: 0.30–0.80 s
      out.gain.exponentialRampToValueAtTime(base, t + 0.02);
      out.gain.setValueAtTime(base, t + 0.18);
      out.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      out.gain.setValueAtTime(0.0001, t + 0.3);
      out.gain.exponentialRampToValueAtTime(base, t + 0.32);
      out.gain.setValueAtTime(base, t + 0.74);
      out.gain.exponentialRampToValueAtTime(0.0001, t + 0.82);
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1800, t);
      const oscs = [392, 494].map((f) => {
        const o = this.ctx!.createOscillator();
        o.type = 'square';
        o.frequency.setValueAtTime(f, t);
        o.connect(filter);
        o.start(t);
        o.stop(t + 0.86);
        return o;
      });
      void oscs;
      filter.connect(out);
      if ('createStereoPanner' in this.ctx) {
        const p = this.ctx.createStereoPanner();
        p.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), t);
        out.connect(p);
        p.connect(this.output());
      } else {
        out.connect(this.output());
      }
    } catch {
      // Audio unavailable
    }
  }

  /**
   * Every car driving near the rider sounds the police siren: one looped
   * siren that follows the nearest such car (`on` false: it fades out).
   * `pan` -1..1, `volume` from its distance.
   */
  public updateTrafficSiren(on: boolean, pan: number, volume: number) {
    if (!this.ctx || !this.samples) return;
    try {
      if (on) this.trafficSiren ??= new LoopVoice(this.ctx, this.samples, 'siren', this.output());
      this.trafficSiren?.update(this.ctx.currentTime, { on, gain: Math.min(0.45, 0.36 * volume), pan });
    } catch {
      // Audio unavailable
    }
  }

  /**
   * A car pulling away after a light, a stop or out of a car park (the whole
   * recording; it is a quiet one, so well up). `pan` -1..1, `volume` from
   * distance. Nothing until it is read.
   */
  public playCarPullAway(pan: number, volume: number) {
    this.init();
    if (!this.ctx) return;
    try {
      this.samples?.play('pullAway', this.output(), Math.max(0.05, Math.min(1.6, 1.5 * volume)), pan);
    } catch {
      // Audio unavailable
    }
  }

  /**
   * The engine of the nearest car driving near the rider: the recording
   * looped, a little higher the faster the car goes (`on` false: it fades out).
   */
  public updateTrafficEngine(on: boolean, pan: number, volume: number, rate = 1) {
    if (!this.ctx || !this.samples) return;
    try {
      if (on) this.trafficEngine ??= new LoopVoice(this.ctx, this.samples, 'carDrive', this.output());
      this.trafficEngine?.update(this.ctx.currentTime, { on, gain: Math.min(0.34, 0.3 * volume), pan, rate });
    } catch {
      // Audio unavailable
    }
  }

  /** The cars parked in a rest area, their engines ticking over: heard right next to them. */
  /** The fans under the rider's board: the player's recording, looped, faster and louder with their speed. */
  private fan: LoopVoice | null = null;
  /**
   * `rate`: the fans' speed (rad/s, 0 = no fans: silent); `volume` 0…1 from the
   * camera's distance; `pan` -1…1.
   */
  public updateFanWhir(rate: number, volume: number, pan = 0) {
    if (!this.ctx || !this.samples) return;
    try {
      const on = rate > 0.2 && volume > 0.01;
      if (on) this.fan ??= new LoopVoice(this.ctx, this.samples, 'hoverFans', this.output());
      // idle (2.5 rad/s) a low, slow murmur; riding (~14) the recording as it is; flat out (~90) higher and fuller
      const k = Math.min(1, rate / 90);
      this.fan?.update(this.ctx.currentTime, {
        on,
        gain: Math.min(1.2, (0.25 + 0.75 * Math.sqrt(Math.min(1, rate / 14))) * (0.8 + 0.4 * k) * volume),
        pan,
        rate: Math.max(0.6, Math.min(1.6, 0.72 + rate / 50)),
      });
    } catch {
      // Audio unavailable
    }
  }

  public updateIdleCars(on: boolean, pan: number, volume: number) {
    if (!this.ctx || !this.samples) return;
    try {
      if (on) this.idleCars ??= new LoopVoice(this.ctx, this.samples, 'carIdle', this.output());
      this.idleCars?.update(this.ctx.currentTime, { on, gain: Math.min(1.5, 1.5 * volume), pan });
    } catch {
      // Audio unavailable
    }
  }

  /** A car and the rider rushing past each other: the swoosh. */
  public playCarPass(pan: number, volume: number) {
    this.init();
    if (!this.ctx) return;
    try {
      this.samples?.play('carPass', this.output(), Math.max(0.05, Math.min(0.5, 0.5 * volume)), pan);
    } catch {
      // Audio unavailable
    }
  }

  /**
   * Police siren ("wail": the pitch sweeps up and down), `seconds` long.
   * `pan` -1..1 (left..right of the camera), `volume` from distance.
   */
  public playPoliceSiren(pan: number, volume: number, seconds = 4) {
    this.init();
    if (!this.ctx) return;
    try {
      // The recorded siren, looped for the time asked
      if (this.samples?.play('siren', this.output(), Math.max(0.03, Math.min(0.5, 0.42 * volume)), pan, { loop: true, duration: seconds })) return;
      const t = this.ctx.currentTime;
      const out = this.ctx.createGain();
      const base = Math.max(0.02, Math.min(0.22, 0.2 * volume));
      out.gain.setValueAtTime(0.0001, t);
      out.gain.exponentialRampToValueAtTime(base, t + 0.08);
      out.gain.setValueAtTime(base, t + seconds - 0.3);
      out.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2600, t);
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      // Two-tone sweep 650 → 1350 Hz, one cycle every second
      osc.frequency.setValueAtTime(650, t);
      for (let k = 0; k < seconds; k++) {
        osc.frequency.linearRampToValueAtTime(1350, t + k + 0.5);
        osc.frequency.linearRampToValueAtTime(650, t + k + 1);
      }
      osc.connect(filter);
      osc.start(t);
      osc.stop(t + seconds + 0.05);
      filter.connect(out);
      if ('createStereoPanner' in this.ctx) {
        const p = this.ctx.createStereoPanner();
        p.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), t);
        out.connect(p);
        p.connect(this.output());
      } else {
        out.connect(this.output());
      }
    } catch {
      // Audio unavailable
    }
  }

  // Alias methods for UI & Game interactions
  public playNotification() {
    this.playChime();
  }

  public playError() {
    this.playBuzzer();
  }

  public playPurchaseSuccess() {
    this.playPurchaseSound();
  }

  public playButton() {
    this.playChime();
  }

  public playCrash() {
    this.playFallSound();
  }

  // --- TENZA NEW YEAR 2027 ---------------------------------------------------------------------
  private nyRiding: LoopVoice | null = null;
  /** Read the NEW YEAR board's sounds now (it is equipped). */
  preloadNewYear() {
    this.samples?.preloadNewYear();
  }
  /** The board switched on: its startup sound. */
  playNewYearPowerOn() {
    if (!this.ctx || !this.samples) return;
    this.samples.play('nyPowerOn', this.output(), 0.75, 0);
  }
  /** Its celebration (first time equipped, bought at the summit): the cinematic startup music. */
  playNewYearStartup() {
    if (!this.ctx || !this.samples) return;
    this.samples.play('nyStartup', this.output(), 0.7, 0);
  }
  /** Its music while riding it (faded in and out). */
  updateNewYearRiding(on: boolean, gain = 0.32) {
    if (!this.ctx || !this.samples) return;
    if (on) this.nyRiding ??= new LoopVoice(this.ctx, this.samples, 'nyRiding', this.output());
    this.nyRiding?.update(this.ctx.currentTime, { on, gain, pan: 0 });
  }
}

export const audioEngine = new AudioEngine();

