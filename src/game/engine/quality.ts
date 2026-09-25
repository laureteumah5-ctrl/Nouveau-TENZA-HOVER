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
