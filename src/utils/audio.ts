// Web Audio API Synthesizer with 3D Spatial Audio for TENZA Hover 3D
import { VOLT_X_ID } from '../game/engine/VoltXModel';
import { VoltXVoice } from './voltXSound';
import { RideXVoice } from './rideXSound';
import { RIDE_X_ID } from '../game/engine/RideXModel';

class AudioEngine {
  private ctx: AudioContext | null = null;
  private engineOsc: OscillatorNode | null = null;
  private buzzHighOsc: OscillatorNode | null = null;
  private buzzLfoOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private pannerNode: StereoPannerNode | PannerNode | null = null;
  private isEngineRunning = false;
  /** The TENZA VOLT-X's own voice (voltXSound.ts), in place of the shared hum. */
  private voltX: VoltXVoice | null = null;
  /** The TENZA RIDE-X's hub motors and tyres (rideXSound.ts), in place of the shared hum. */
  private rideX: RideXVoice | null = null;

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

  public startEngine() {
    this.init();
    if (!this.ctx || this.isEngineRunning) return;

    try {
      this.engineOsc = this.ctx.createOscillator(); // Sub-bass magnetic hum
      this.buzzHighOsc = this.ctx.createOscillator(); // High plasma resonance
      this.buzzLfoOsc = this.ctx.createOscillator(); // Magnetic levitation pulse LFO
      
      this.engineGain = this.ctx.createGain();
      this.engineFilter = this.ctx.createBiquadFilter();

      if ('createStereoPanner' in this.ctx) {
        this.pannerNode = this.ctx.createStereoPanner();
      }

      // 1. Base Magnetic Hum (Sine/Saw mix)
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.setValueAtTime(75, this.ctx.currentTime); // 75Hz base magnetic hum

      // 2. High Plasma Resonance (Pulse / Triangle)
      this.buzzHighOsc.type = 'triangle';
      this.buzzHighOsc.frequency.setValueAtTime(420, this.ctx.currentTime); // 420Hz plasma buzz

      // 3. LFO Pulsing Levitation Vibrato
      this.buzzLfoOsc.type = 'sine';
      this.buzzLfoOsc.frequency.setValueAtTime(10, this.ctx.currentTime); // 10Hz levitation pulse rate
      
      const lfoGain = this.ctx.createGain();
      lfoGain.gain.setValueAtTime(25, this.ctx.currentTime);
      this.buzzLfoOsc.connect(lfoGain);
      lfoGain.connect(this.buzzHighOsc.frequency);

      // Lowpass Filter for soft cyberpunk tone
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.setValueAtTime(450, this.ctx.currentTime);

      this.engineGain.gain.setValueAtTime(0.01, this.ctx.currentTime);

      // Routing
      this.engineOsc.connect(this.engineFilter);
      this.buzzHighOsc.connect(this.engineFilter);

      if (this.pannerNode) {
        this.engineFilter.connect(this.pannerNode);
        this.pannerNode.connect(this.engineGain);
      } else {
        this.engineFilter.connect(this.engineGain);
      }

      this.engineGain.connect(this.output());

      this.engineOsc.start();
      this.buzzHighOsc.start();
      this.buzzLfoOsc.start();

      this.isEngineRunning = true;
    } catch {
      // Audio context fallback
    }
  }

  // --- SPATIAL HOVERBOARD LEVITATION BUZZ UPDATE ---
  public updateEngineSpatial(
    boardId: number,
    px: number, py: number, pz: number,
    cx: number, cy: number, cz: number,
    speedKmh: number, maxSpeedKmh: number,
    isMounted: boolean, isRagdoll: boolean,
    floatingHeightCm: number = 10
  ) {
    if (!this.ctx) return;

    if (!isMounted || isRagdoll) {
      if (this.engineGain) {
        this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
      }
      this.voltX?.update(this.ctx.currentTime, { kmh: 0, on: false, pan: 0, attenuation: 0 });
      this.rideX?.update(this.ctx.currentTime, { kmh: 0, on: false, pan: 0, attenuation: 0 });
      return;
    }

    if (!this.isEngineRunning) {
      this.startEngine();
    }

    const { pan, attenuation } = this.getSpatialParams(px, py, pz, cx, cy, cz);

    // The RIDE-X sounds like a board on wheels (rideXSound.ts); the shared hum is silent
    if (boardId === RIDE_X_ID) {
      try {
        this.rideX ??= new RideXVoice(this.ctx, this.output());
        this.rideX.update(this.ctx.currentTime, { kmh: speedKmh, on: true, pan, attenuation });
      } catch {
        // Audio fallback
      }
      this.voltX?.update(this.ctx.currentTime, { kmh: 0, on: false, pan: 0, attenuation: 0 });
      this.engineGain?.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      return;
    }
    this.rideX?.update(this.ctx.currentTime, { kmh: 0, on: false, pan: 0, attenuation: 0 });
    // The VOLT-X sounds like its energy core (voltXSound.ts); the shared hum is silent
    if (boardId === VOLT_X_ID) {
      try {
        this.voltX ??= new VoltXVoice(this.ctx, this.output());
        this.voltX.update(this.ctx.currentTime, { kmh: speedKmh, on: true, pan, attenuation });
      } catch {
        // Audio fallback
      }
      this.engineGain?.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      return;
    }
    this.voltX?.update(this.ctx.currentTime, { kmh: 0, on: false, pan: 0, attenuation: 0 });
      this.rideX?.update(this.ctx.currentTime, { kmh: 0, on: false, pan: 0, attenuation: 0 });

    if (this.pannerNode && 'pan' in this.pannerNode) {
      (this.pannerNode as StereoPannerNode).pan.setTargetAtTime(pan, this.ctx.currentTime, 0.05);
    }

    if (this.engineOsc && this.buzzHighOsc && this.engineGain && this.engineFilter && this.buzzLfoOsc) {
      const speedRatio = Math.min(Math.max(speedKmh / maxSpeedKmh, 0), 1.2);

      // Unique electrical sonic profiles for each board
      const BOARD_PROFILES: Record<number, {
        baseSubFreq: number;
        baseHighFreq: number;
        subType: 'sine' | 'square' | 'sawtooth' | 'triangle';
        highType: 'sine' | 'square' | 'sawtooth' | 'triangle';
        lfoRate: number;
      }> = {
        0: { baseSubFreq: 65, baseHighFreq: 330, subType: 'triangle', highType: 'sine', lfoRate: 6 },
        1: { baseSubFreq: 75, baseHighFreq: 400, subType: 'sawtooth', highType: 'triangle', lfoRate: 10 },
        2: { baseSubFreq: 85, baseHighFreq: 520, subType: 'sawtooth', highType: 'triangle', lfoRate: 14 },
        3: { baseSubFreq: 55, baseHighFreq: 290, subType: 'sawtooth', highType: 'sawtooth', lfoRate: 8 },
        4: { baseSubFreq: 70, baseHighFreq: 450, subType: 'sine', highType: 'triangle', lfoRate: 12 },
        5: { baseSubFreq: 80, baseHighFreq: 580, subType: 'triangle', highType: 'sine', lfoRate: 9 },
        6: { baseSubFreq: 90, baseHighFreq: 680, subType: 'sine', highType: 'square', lfoRate: 15 },
        7: { baseSubFreq: 105, baseHighFreq: 780, subType: 'triangle', highType: 'sawtooth', lfoRate: 11 },
        8: { baseSubFreq: 45, baseHighFreq: 240, subType: 'sine', highType: 'triangle', lfoRate: 5 },
        9: { baseSubFreq: 50, baseHighFreq: 270, subType: 'sawtooth', highType: 'square', lfoRate: 13 },
        10: { baseSubFreq: 95, baseHighFreq: 620, subType: 'triangle', highType: 'triangle', lfoRate: 16 },
        11: { baseSubFreq: 125, baseHighFreq: 980, subType: 'sawtooth', highType: 'square', lfoRate: 24 },
        12: { baseSubFreq: 110, baseHighFreq: 1100, subType: 'sine', highType: 'sawtooth', lfoRate: 28 }, // Ultimate Godmode Infinity
        13: { baseSubFreq: 140, baseHighFreq: 1320, subType: 'triangle', highType: 'square', lfoRate: 32 }, // Apex Hyperion 100K
      };

      const profile = BOARD_PROFILES[boardId] || BOARD_PROFILES[0];

      // Dynamically update oscillator waveforms for electric tones
      if (this.engineOsc.type !== profile.subType) {
        this.engineOsc.type = profile.subType;
      }
      if (this.buzzHighOsc.type !== profile.highType) {
        this.buzzHighOsc.type = profile.highType;
      }

      // Pitch rises with speed and levitation height
      const targetSubFreq = profile.baseSubFreq + speedRatio * 180 + (floatingHeightCm * 1.2);
      const targetHighFreq = profile.baseHighFreq + speedRatio * 550;
      const targetLfoRate = profile.lfoRate + speedRatio * 18; // LFO hum speeds up during sprint
      
      // Volume scales with speed and distance attenuation
      const baseGain = (0.05 + speedRatio * 0.14) * attenuation;
      const targetCutoff = 350 + speedRatio * 2400;

      this.engineOsc.frequency.setTargetAtTime(targetSubFreq, this.ctx.currentTime, 0.05);
      this.buzzHighOsc.frequency.setTargetAtTime(targetHighFreq, this.ctx.currentTime, 0.05);
      this.buzzLfoOsc.frequency.setTargetAtTime(targetLfoRate, this.ctx.currentTime, 0.05);

      this.engineGain.gain.setTargetAtTime(baseGain, this.ctx.currentTime, 0.05);
      this.engineFilter.frequency.setTargetAtTime(targetCutoff, this.ctx.currentTime, 0.05);
    }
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

  public updateWeatherAmbient(weather: 'clear' | 'rain' | 'fog', speedKmh: number) {
    this.init();
    if (!this.ctx) return;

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
      }
    } else if (weather === 'fog') {
      targetRainGain = 0;

      targetWindGain = 0.16 + speedRatio * 0.24;
      targetWindFreq = 320 + speedRatio * 450;

      targetFogGain = 0.08;
    } else {
      // Clear weather
      targetRainGain = 0;

      targetWindGain = speedRatio * 0.18;
      targetWindFreq = 260 + speedRatio * 420;

      targetFogGain = 0;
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
    if (!this.ctx) return;
    try {
      const t = this.ctx.currentTime;
      if (this.engineGain) {
        this.engineGain.gain.setTargetAtTime(0, t, 0.02);
      }
      this.voltX?.update(t, { kmh: 0, on: false, pan: 0, attenuation: 0 });
      this.rideX?.update(t, { kmh: 0, on: false, pan: 0, attenuation: 0 });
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

  /**
   * Short, recognisable two-tone car horn ("tut-tuuut", under 1 s).
   * `pan` -1..1 (left..right of the camera), `volume` from distance.
   */
  public playShortCarHorn(pan: number, volume: number) {
    this.init();
    if (!this.ctx) return;
    try {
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
   * Police siren ("wail": the pitch sweeps up and down), `seconds` long.
   * `pan` -1..1 (left..right of the camera), `volume` from distance.
   */
  public playPoliceSiren(pan: number, volume: number, seconds = 4) {
    this.init();
    if (!this.ctx) return;
    try {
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
}

export const audioEngine = new AudioEngine();

