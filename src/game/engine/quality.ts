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
  dynamicLights: number;
  rainParticles: number;
  trailParticles: number;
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
    dynamicLights: 1,
    rainParticles: 400,
    trailParticles: 80,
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
    dynamicLights: 2,
    rainParticles: 900,
    trailParticles: 120,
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
    dynamicLights: 4,
    rainParticles: 1800,
    trailParticles: 200,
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
    dynamicLights: 6,
    rainParticles: 3000,
    trailParticles: 260,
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
    dynamicLights: 8,
    rainParticles: 4500,
    trailParticles: 320,
    antialias: true,
    farSkyline: true,
  },
};

export const MAX_DYNAMIC_LIGHTS = 8;

export function getQualityProfile(mode: QualityMode | undefined): QualityProfile {
  return QUALITY_PROFILES[mode || 'standard'] || QUALITY_PROFILES.standard;
}

/** Quality picked on a phone / tablet the first time (until the player chooses one). */
export function touchDefaultQuality(phone: boolean): QualityMode {
  return phone ? 'light' : 'standard';
}

/**
 * Dynamic resolution (touch devices): under 40 fps for 3 s the pixel ratio
 * drops a step (down to 0.75); over 55 fps for 3 s it climbs back, up to the
 * quality's own. Fed the measured fps once a second.
 */
export class DynamicResolution {
  static readonly LOW_FPS = 40;
  static readonly HIGH_FPS = 55;
  static readonly HOLD_S = 3;
  static readonly STEP = 0.125;
  static readonly MIN = 0.75;
  ratio: number;
  private low = 0;
  private high = 0;

  constructor(private max: number) {
    this.ratio = max;
  }

  /** The ratio the quality allows (device pixel ratio, capped): back to it. */
  reset(max: number) {
    this.max = max;
    this.ratio = max;
    this.low = this.high = 0;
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
    const floor = Math.min(this.max, DynamicResolution.MIN);
    if (this.low >= DynamicResolution.HOLD_S && this.ratio > floor) {
      this.ratio = Math.max(floor, this.ratio - DynamicResolution.STEP);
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
