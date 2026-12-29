import type { QualityMode } from '../../types';

export interface QualityProfile {
  pixelRatioCap: number;
  shadows: boolean;
  shadowMapSize: number;
  shadowRange: number;
  /** Camera far plane / fog end (m). */
  viewDistance: number;
  /** Distance under which small street props / rooftop details are drawn. */
  detailDistance: number;
  trafficMultiplier: number;
  pedestrianMultiplier: number;
  /** NPC hoverboarders near the player on the real physics, driven by TENZA PILOT (0: none, nothing downloaded for them). */
  npcPilots: number;
  dynamicLights: number;
  /** Raindrops, their rings on the ground, snowflakes; bolts of lightning drawn; puddles on the roads (0 … 1). */
  rainParticles: number;
  rainRings: number;
  snowParticles: number;
  lightningBolts: boolean;
  puddles: number;
  // The ground that answers (GroundPhysics): for HIGH and ULTRA; a small part of it on standard, nothing at all below.
  /** Tracks in the snow round the rider (cells across the map, 0: none), how wide it reaches (m); ripples in the puddles (cells, 0: none). */
  trackMap: number;
  trackSpan: number;
  rippleMap: number;
  /** Glitter of the fresh snow (0 … 1); grains of snow and drops of water in the air at most. */
  snowGlints: number;
  sprayGrains: number;
  /** Cells of the moving water along the pond (0: painted, still). */
  waterCells: number;
  trailParticles: number;
  /** Segments of the Supporter Pack light trail (0: off). */
  supporterTrail: number;
  antialias: boolean;
  farSkyline: boolean;
}

export const QUALITY_PROFILES: Record<QualityMode, QualityProfile> = {
  // Phones: lighter than light (no shadows, no antialias, short view, fewer people and cars)
  mobile: {
    pixelRatioCap: 1,
    shadows: false,
    shadowMapSize: 512,
    shadowRange: 50,
    viewDistance: 400,
    detailDistance: 120,
    trafficMultiplier: 0.4,
    pedestrianMultiplier: 0.4,
    npcPilots: 0,
    dynamicLights: 1,
    rainParticles: 400,
    rainRings: 0,
    snowParticles: 350,
    lightningBolts: false,
    puddles: 0,
    trackMap: 0,
    trackSpan: 0,
    rippleMap: 0,
    snowGlints: 0,
    sprayGrains: 0,
    waterCells: 0,
    trailParticles: 80,
    supporterTrail: 0,
    antialias: false,
    farSkyline: false,
  },
  light: {
    pixelRatioCap: 1,
    shadows: false,
    shadowMapSize: 512,
    shadowRange: 60,
    viewDistance: 520,
    detailDistance: 160,
    trafficMultiplier: 0.6,
    pedestrianMultiplier: 0.5,
    npcPilots: 0,
    dynamicLights: 2,
    rainParticles: 1300,
    rainRings: 120,
    snowParticles: 900,
    lightningBolts: false,
    puddles: 0,
    trackMap: 0,
    trackSpan: 0,
    rippleMap: 0,
    snowGlints: 0,
    sprayGrains: 0,
    waterCells: 0,
    trailParticles: 120,
    supporterTrail: 12,
    antialias: false,
    farSkyline: false,
  },
  standard: {
    pixelRatioCap: 1.25,
    shadows: true,
    shadowMapSize: 1024,
    shadowRange: 70,
    viewDistance: 750,
    detailDistance: 240,
    trafficMultiplier: 1,
    pedestrianMultiplier: 1,
    npcPilots: 8,
    dynamicLights: 4,
    rainParticles: 5500,
    rainRings: 420,
    snowParticles: 2200,
    lightningBolts: true,
    puddles: 0.8,
    trackMap: 384,
    trackSpan: 26,
    rippleMap: 0,
    snowGlints: 0,
    sprayGrains: 260,
    waterCells: 0,
    trailParticles: 200,
    supporterTrail: 24,
    antialias: true,
    farSkyline: true,
  },
  high: {
    pixelRatioCap: 1.5,
    shadows: true,
    shadowMapSize: 2048,
    shadowRange: 90,
    viewDistance: 1000,
    detailDistance: 340,
    trafficMultiplier: 1.4,
    pedestrianMultiplier: 1.4,
    npcPilots: 12,
    dynamicLights: 6,
    rainParticles: 9000,
    rainRings: 600,
    snowParticles: 5000,
    lightningBolts: true,
    puddles: 1,
    trackMap: 1024,
    trackSpan: 52,
    rippleMap: 512,
    snowGlints: 1,
    sprayGrains: 2200,
    waterCells: 110,
    trailParticles: 260,
    supporterTrail: 32,
    antialias: true,
    farSkyline: true,
  },
  ultra: {
    pixelRatioCap: 2,
    shadows: true,
    shadowMapSize: 4096,
    shadowRange: 120,
    viewDistance: 1400,
    detailDistance: 480,
    trafficMultiplier: 1.8,
    pedestrianMultiplier: 1.8,
    npcPilots: 16,
    dynamicLights: 8,
    rainParticles: 12000,
    rainRings: 900,
    snowParticles: 9000,
    lightningBolts: true,
    puddles: 1,
    trackMap: 1536,
    trackSpan: 66,
    rippleMap: 768,
    snowGlints: 1,
    sprayGrains: 4200,
    waterCells: 160,
    trailParticles: 320,
    supporterTrail: 32,
    antialias: true,
    farSkyline: true,
  },
};

export const MAX_DYNAMIC_LIGHTS = 8;

/**
 * The look of each quality, beyond what is drawn: how textures hold up seen
 * at a slant, how soft the shadows are, and on HIGH and ULTRA a picture
 * worked over after it is drawn (bright lamps, neons, headlights and the sun
 * glow; colours and a vignette like a camera's). MOBILE and LIGHT stay plain
 * and quick, STANDARD as it always was.
 */
export interface QualityLook {
  /** Samples of a texture seen at a slant, for those that do not set their own (1: none); at most (0: what the device can). */
  anisotropy: number;
  maxAnisotropy: number;
  /** The glow round what is brighter than white (0: no picture worked over at all). */
  bloom: number;
  bloomRadius: number;
  /** At night, brighter than this on the screen (0 … 1) glows (by day: only near white, and less). */
  bloomThreshold: number;
  /** Size of the glow's own picture, against the screen's (cheaper smaller). */
  bloomScale: number;
  /** Colour grading: saturation and contrast (1: unchanged), the corners darkened (0 … 1). */
  saturation: number;
  contrast: number;
  vignette: number;
  /** Antialiasing samples of the worked-over picture (0: none). */
  samples: number;
}

export const QUALITY_LOOKS: Record<QualityMode, QualityLook> = {
  mobile: { anisotropy: 1, maxAnisotropy: 1, bloom: 0, bloomRadius: 0, bloomThreshold: 1, bloomScale: 0, saturation: 1, contrast: 1, vignette: 0, samples: 0 },
  light: { anisotropy: 1, maxAnisotropy: 2, bloom: 0, bloomRadius: 0, bloomThreshold: 1, bloomScale: 0, saturation: 1, contrast: 1, vignette: 0, samples: 0 },
  standard: { anisotropy: 1, maxAnisotropy: 0, bloom: 0, bloomRadius: 0, bloomThreshold: 1, bloomScale: 0, saturation: 1, contrast: 1, vignette: 0, samples: 0 },
  high: { anisotropy: 8, maxAnisotropy: 0, bloom: 0.85, bloomRadius: 0.45, bloomThreshold: 0.7, bloomScale: 0.5, saturation: 1.06, contrast: 1.04, vignette: 0.18, samples: 4 },
  ultra: { anisotropy: 16, maxAnisotropy: 0, bloom: 0.8, bloomRadius: 0.6, bloomThreshold: 0.72, bloomScale: 1, saturation: 1.1, contrast: 1.07, vignette: 0.26, samples: 4 },
};

export function getQualityLook(mode: QualityMode | undefined): QualityLook {
  return QUALITY_LOOKS[mode || 'standard'] || QUALITY_LOOKS.standard;
}

export function getQualityProfile(mode: QualityMode | undefined): QualityProfile {
  return QUALITY_PROFILES[mode || 'standard'] || QUALITY_PROFILES.standard;
}

/** Quality picked on a phone / tablet the first time (until the player chooses one). */
export function touchDefaultQuality(phone: boolean): QualityMode {
  return phone ? 'light' : 'standard';
}

/** The qualities from the lightest up. */
export const QUALITY_ORDER: readonly QualityMode[] = ['mobile', 'light', 'standard', 'high', 'ultra'];

/** The next lighter quality (null: already the lightest). */
export function lowerQuality(mode: QualityMode): QualityMode | null {
  const i = QUALITY_ORDER.indexOf(mode);
  return i > 0 ? QUALITY_ORDER[i - 1] : null;
}

/** What a computer can show, from what the browser says of it (first launch, until the player picks a quality). */
export interface HardwareHint {
  /** Logical processors, memory (GB: Chrome rounds it, at most 8), the graphics renderer's name. */
  cores?: number;
  memoryGb?: number;
  gpu?: string;
}

/**
 * The quality to start a weak computer with (null: the usual one): a
 * software renderer or a 2-core / 2 GB machine gets the mobile profile; 4
 * cores and 4 GB or less, or Intel HD / UHD graphics, the light one.
 */
export function weakHardwareQuality(h: HardwareHint): QualityMode | null {
  const gpu = (h.gpu || '').toLowerCase();
  if (/swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic/.test(gpu)) return 'mobile';
  const cores = h.cores ?? 8, mem = h.memoryGb ?? 8;
  if (cores <= 2 || mem <= 2) return 'mobile';
  if ((cores <= 4 && mem <= 4) || /intel.*\b(u?hd)\b.*graphics|intel\(r\) (u?hd)/.test(gpu)) return 'light';
  return null;
}

/** The quality of a first launch: the usual one of this kind of device, or a lighter one if its hardware is weak. */
export function deviceQuality(usual: QualityMode, h: HardwareHint): QualityMode {
  const weak = weakHardwareQuality(h);
  return weak && QUALITY_ORDER.indexOf(weak) < QUALITY_ORDER.indexOf(usual) ? weak : usual;
}

/**
 * Still too slow once the resolution is at its lowest: under 26 fps for 5 s
 * (after 8 s to settle at each change, shaders compiling) the quality goes
 * down a step. Hardly playable (under 14 fps): down a step without waiting for
 * the resolution. Fed the measured fps once a second.
 */
export class AutoQuality {
  static readonly LOW_FPS = 26;
  static readonly VERY_LOW_FPS = 14;
  static readonly HOLD_S = 5;
  static readonly SETTLE_S = 8;
  private low = 0;
  private settle = AutoQuality.SETTLE_S;

  /** One second measured at `fps` (`atFloor`: the resolution cannot go lower); true: go down a step. */
  sample(fps: number, seconds: number, atFloor: boolean): boolean {
    if (this.settle > 0) {
      this.settle -= seconds;
      this.low = 0;
      return false;
    }
    if (fps < AutoQuality.VERY_LOW_FPS || (fps < AutoQuality.LOW_FPS && atFloor)) this.low += seconds;
    else this.low = 0;
    if (this.low >= AutoQuality.HOLD_S) {
      this.low = 0;
      this.settle = AutoQuality.SETTLE_S;
      return true;
    }
    return false;
  }

  /** A new quality (or the game resumed): wait for it to settle. */
  reset() {
    this.low = 0;
    this.settle = AutoQuality.SETTLE_S;
  }
}

/**
 * Dynamic resolution (every device): under 40 fps for 3 s the pixel ratio
 * drops a step (down to 0.6, or 0.5 on a large window; two steps at a time,
 * and at once, under 20 fps); over 55 fps for 3 s it climbs back, up to the
 * quality's own. Fed the measured fps once a second.
 */
export class DynamicResolution {
  static readonly LOW_FPS = 40;
  static readonly HIGH_FPS = 55;
  static readonly HOLD_S = 3;
  static readonly STEP = 0.125;
  static readonly VERY_LOW_FPS = 20;
  static readonly MIN = 0.6;
  /** The window tall enough (px) for half the resolution to still look fine. */
  static readonly TALL = 700;
  private min = DynamicResolution.MIN;
  ratio: number;
  private low = 0;
  private high = 0;

  constructor(private max: number) {
    this.ratio = max;
  }

  /** The resolution is as low as it goes. */
  get atFloor(): boolean {
    return this.ratio <= Math.min(this.max, this.min) + 1e-6;
  }

  /** The ratio the quality allows (device pixel ratio, capped): back to it, or (`keep`) no higher than now. */
  reset(max: number, keep = false) {
    this.max = max;
    this.ratio = keep ? Math.min(max, this.ratio) : max;
    this.low = this.high = 0;
  }

  /** The window's height (px): how low the resolution may go. */
  setHeight(px: number) {
    this.min = px >= DynamicResolution.TALL ? 0.5 : DynamicResolution.MIN;
  }

  /** One second measured at `fps`; returns true when the ratio changed. */
  sample(fps: number, seconds = 1): boolean {
    if (fps < DynamicResolution.LOW_FPS) {
      this.low += seconds;
      this.high = 0;
    } else if (fps > DynamicResolution.HIGH_FPS) {
      this.high += seconds;
      this.low = 0;
    } else this.low = this.high = 0;
    const floor = Math.min(this.max, this.min), verySlow = fps < DynamicResolution.VERY_LOW_FPS;
    if ((this.low >= DynamicResolution.HOLD_S || (verySlow && this.low >= 2)) && this.ratio > floor) {
      this.ratio = Math.max(floor, this.ratio - DynamicResolution.STEP * (verySlow ? 2 : 1));
      this.low = 0;
      return true;
    }
    if (this.high >= DynamicResolution.HOLD_S && this.ratio < this.max) {
      this.ratio = Math.min(this.max, this.ratio + DynamicResolution.STEP);
      this.high = 0;
      return true;
    }
    return false;
  }
}
