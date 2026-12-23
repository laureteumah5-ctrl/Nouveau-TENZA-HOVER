// Recorded sounds (the player's MP3s): car horns (cars / vans), the police
// siren, the cars (pulling away, driving, idling in a rest area, rushing
// past), the hum of the -X hoverboards. Read and decoded
// once on first use; the leading silence is cut off so they sound at once.
// Until a sound is ready (or if it cannot be read) the synthesized one plays.

const URLS = {
  hornCarA: new URL('../assets/sounds/horn-car-a.mp3', import.meta.url).href,
  hornCarB: new URL('../assets/sounds/horn-car-b.mp3', import.meta.url).href,
  hornTruck: new URL('../assets/sounds/horn-truck.mp3', import.meta.url).href,
  siren: new URL('../assets/sounds/police-siren.mp3', import.meta.url).href,
  pullAway: new URL('../assets/sounds/car-pull-away.mp3', import.meta.url).href,
  carDrive: new URL('../assets/sounds/car-drive.mp3', import.meta.url).href,
  carIdle: new URL('../assets/sounds/car-idle.mp3', import.meta.url).href,
  carPass: new URL('../assets/sounds/car-pass.mp3', import.meta.url).href,
  hoverX: new URL('../assets/sounds/hoverboard-x.mp3', import.meta.url).href,
  // the fans under the hoverboards (the player's recording, made into a seamless loop)
  hoverFans: new URL('../assets/sounds/hover-fans.mp3', import.meta.url).href,
  // TENZA NEW YEAR 2027: its power-on sound, its startup music, its riding music (read only when that board is used)
  nyPowerOn: new URL('../assets/sounds/tenza-ny-power-on.mp3', import.meta.url).href,
  nyStartup: new URL('../assets/sounds/tenza-ny-startup.mp3', import.meta.url).href,
  nyRiding: new URL('../assets/sounds/tenza-ny-riding.mp3', import.meta.url).href,
  // the weather of the better qualities (CC0 recordings from Freesound, listed in the README; read only once it rains, blows or thunders)
  wxRain: new URL('../assets/sounds/weather-rain.mp3', import.meta.url).href,
  wxVisor: new URL('../assets/sounds/weather-visor.mp3', import.meta.url).href,
  wxWind: new URL('../assets/sounds/weather-wind.mp3', import.meta.url).href,
  wxBlizzard: new URL('../assets/sounds/weather-blizzard.mp3', import.meta.url).href,
  wxThunderA: new URL('../assets/sounds/thunder-close-a.mp3', import.meta.url).href,
  wxThunderB: new URL('../assets/sounds/thunder-close-b.mp3', import.meta.url).href,
  wxThunderFar: new URL('../assets/sounds/thunder-far.mp3', import.meta.url).href,
  // the speed effect (CC0 from Freesound too): a step reached, the cars brushed past
  fxSpeedBoom: new URL('../assets/sounds/speed-boom.mp3', import.meta.url).href,
  fxNearA: new URL('../assets/sounds/near-miss-a.mp3', import.meta.url).href,
  fxNearB: new URL('../assets/sounds/near-miss-b.mp3', import.meta.url).href,
};
export type SampleName = keyof typeof URLS;

/** The loops made to run into themselves: from here (s), for this long (a little of the loop is kept each side, for what an MP3 adds at its ends). */
export const SEAMLESS: Partial<Record<SampleName, { from: number; length: number }>> = {
  wxRain: { from: 0.1, length: 16 }, wxWind: { from: 0.1, length: 17.2 }, wxBlizzard: { from: 0.1, length: 18.5 }, wxVisor: { from: 0.1, length: 16.4 },
};
/** The sounds read only when first needed. */
const onDemand = (n: string) => n.startsWith('ny') || n.startsWith('wx');

/** Horns per vehicle: the cars' two, the vans' (trucks') two (the second car horn is shared, as the player gave three). */
export const HORNS = { car: ['hornCarA', 'hornCarB'], truck: ['hornCarB', 'hornTruck'] } as const satisfies Record<string, readonly SampleName[]>;

/** Leading silence below this level is cut off (keeping 10 ms before the sound). */
const SILENCE = 0.02;

/** The buffer without its leading silence (the same buffer if there is none). */
export function trimLeadingSilence(ctx: BaseAudioContext, buf: AudioBuffer, threshold = SILENCE): AudioBuffer {
  let first = buf.length;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < Math.min(first, d.length); i++) {
      if (Math.abs(d[i]) > threshold) {
        first = i;
        break;
      }
    }
  }
  const start = Math.max(0, first - Math.round(buf.sampleRate * 0.01));
  if (start <= 0 || start >= buf.length) return buf;
  const out = ctx.createBuffer(buf.numberOfChannels, buf.length - start, buf.sampleRate);
  for (let c = 0; c < buf.numberOfChannels; c++) out.copyToChannel(buf.getChannelData(c).subarray(start), c);
  return out;
}

export class SampleBank {
  private ready = new Map<SampleName, AudioBuffer>();
  private asked = new Set<SampleName>();

  constructor(private ctx: AudioContext) {}

  /** Starts reading every sound (so the first horn is not a synthesized one). */
  preload() {
    for (const n of Object.keys(URLS) as SampleName[]) if (!onDemand(n)) this.get(n);
  }
  /** The NEW YEAR board's sounds (read once that board is used). */
  preloadNewYear() {
    for (const n of ['nyPowerOn', 'nyStartup', 'nyRiding'] as SampleName[]) this.get(n);
  }

  /** The decoded sound, or null while it is being read (or could not be). */
  get(name: SampleName): AudioBuffer | null {
    const b = this.ready.get(name);
    if (b) return b;
    if (!this.asked.has(name)) {
      this.asked.add(name);
      void fetch(URLS[name])
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((a) => this.ctx.decodeAudioData(a))
        .then((buf) => this.ready.set(name, name === 'hoverX' || SEAMLESS[name] ? buf : trimLeadingSilence(this.ctx, buf)))
        .catch(() => undefined);
    }
    return null;
  }

  /**
   * One shot: `offset` / `duration` (s) of the sound, `gain`, panned (-1…1),
   * faded in and out. False if the sound is not ready.
   */
  play(name: SampleName, out: AudioNode, gain: number, pan: number, opts: { offset?: number; duration?: number; loop?: boolean; rate?: number } = {}): boolean {
    const buf = this.get(name);
    if (!buf) return false;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = Boolean(opts.loop);
    if (opts.rate) src.playbackRate.value = opts.rate;
    const offset = Math.min(opts.offset ?? 0, Math.max(0, buf.duration - 0.05));
    const dur = opts.duration ?? (opts.loop ? 4 : buf.duration - offset);
    const g = ctx.createGain();
    const fade = Math.min(0.6, dur * 0.2);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.03);
    g.gain.setValueAtTime(Math.max(0.0002, gain), t + Math.max(0.04, dur - fade));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(g);
    if ('createStereoPanner' in ctx) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p);
      p.connect(out);
    } else g.connect(out);
    src.start(t, offset);
    src.stop(t + dur + 0.05);
    return true;
  }
}

/**
 * The -X hoverboards' hum: the recording looped, its pitch and loudness
 * rising with the speed, silent (and stopped) off the board.
 */
export class HoverXSampleVoice {
  private src: AudioBufferSourceNode | null = null;
  private gain: GainNode;
  private pan: StereoPannerNode | null = null;
  /** The recording is a deep hum (~50 Hz) that phone and laptop speakers hardly play: its mids are lifted. */
  private presence: BiquadFilterNode;

  constructor(private ctx: AudioContext, private bank: SampleBank, out: AudioNode) {
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.presence = ctx.createBiquadFilter();
    this.presence.type = 'peaking';
    this.presence.frequency.value = 900;
    this.presence.Q.value = 0.7;
    this.presence.gain.value = 12;
    this.presence.connect(this.gain);
    if ('createStereoPanner' in ctx) {
      this.pan = ctx.createStereoPanner();
      this.gain.connect(this.pan);
      this.pan.connect(out);
    } else this.gain.connect(out);
  }

  /** Ready to play (the recording is decoded). */
  get ready(): boolean {
    return this.bank.get('hoverX') !== null;
  }

  update(t: number, s: { kmh: number; on: boolean; pan: number; attenuation: number; maxKmh: number }) {
    const buf = this.bank.get('hoverX');
    if (!buf) return;
    const r = Math.max(0, Math.min(1.2, s.kmh / Math.max(20, s.maxKmh)));
    if (s.on && !this.src) {
      this.src = this.ctx.createBufferSource();
      this.src.buffer = buf;
      this.src.loop = true;
      this.src.connect(this.presence);
      this.src.start(t, Math.random() * buf.duration);
    }
    // (the recording peaks at 0.42: well up so it is heard clearly over the city)
    const target = s.on ? Math.min(1.8, (0.95 + 0.75 * r) * Math.min(1.5, s.attenuation)) : 0;
    this.gain.gain.setTargetAtTime(target, t, s.on ? 0.08 : 0.25);
    if (this.src) this.src.playbackRate.setTargetAtTime(0.95 + 0.7 * r, t, 0.15);
    if (this.pan) this.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, s.pan)), t, 0.05);
    if (!s.on && this.src && this.gain.gain.value < 0.002) {
      this.src.stop();
      this.src.disconnect();
      this.src = null;
    }
  }
}

/**
 * A recording looped while `on`, its loudness and side following what it
 * belongs to (the police siren of the nearest car driving near the rider).
 */
export class LoopVoice {
  private src: AudioBufferSourceNode | null = null;
  private gain: GainNode;
  private pan: StereoPannerNode | null = null;

  constructor(private ctx: AudioContext, private bank: SampleBank, private name: SampleName, out: AudioNode) {
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    if ('createStereoPanner' in ctx) {
      this.pan = ctx.createStereoPanner();
      this.gain.connect(this.pan);
      this.pan.connect(out);
    } else this.gain.connect(out);
  }

  update(t: number, s: { on: boolean; gain: number; pan: number; rate?: number }) {
    const buf = this.bank.get(this.name);
    if (!buf) return;
    if (s.on && !this.src) {
      this.src = this.ctx.createBufferSource();
      this.src.buffer = buf;
      this.src.loop = true;
      this.src.connect(this.gain);
      const loop = SEAMLESS[this.name];
      if (loop) {
        this.src.loopStart = loop.from;
        this.src.loopEnd = loop.from + loop.length;
      }
      // (music from its beginning; engines and crowds from anywhere in the loop)
      this.src.start(t, loop ? loop.from + Math.random() * loop.length * 0.95 : this.name === 'siren' || this.name === 'nyRiding' ? 0 : Math.random() * buf.duration);
    }
    if (this.src && s.rate) this.src.playbackRate.setTargetAtTime(s.rate, t, 0.25);
    this.gain.gain.setTargetAtTime(s.on ? Math.max(0, s.gain) : 0, t, s.on ? 0.12 : 0.2);
    if (this.pan) this.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, s.pan)), t, 0.06);
    if (!s.on && this.src && this.gain.gain.value < 0.002) {
      this.src.stop();
      this.src.disconnect();
      this.src = null;
    }
  }
}
