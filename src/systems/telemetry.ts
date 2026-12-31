// High-frequency game telemetry (speed, position, energy, balance…) kept out of
// React state: the 3D engine publishes ~20 times per second and only the small
// HUD widgets that need it re-render (the original pushed the whole GameState
// through React 16 times per second).
import type { RoadState } from './Climate';
import type { MetroHud } from '../game/engine/MetroSystem';
import { useSyncExternalStore } from 'react';
import type { SkateTelemetry } from '../data/eskate';
import type { WorldId } from '../data/worlds';
import type { RoadKind, TripKind } from '../game/engine/PilotTrip';

export interface ClimateHud {
  /** The air's and the felt temperature (°C), the wind (km/h). */
  temp: number;
  felt: number;
  wind: number;
  /** How cold the rider is (0 … 1), the ice on the roads, on the board (0 … 1). */
  cold: number;
  roadIce: number;
  boardIce: number;
  road: RoadState;
  /** The ponds carry whoever goes on them. */
  pondIce: boolean;
  /** The day of the shared world (null: one's own). */
  day: number | null;
  /** The world the player is in. */
  world?: WorldId;
}

export interface Telemetry {
  x: number;
  y: number;
  z: number;
  heading: number;
  speedKmh: number;
  /** Top speed the board can really reach now (mode, wear, limp mode, overdrive; 0 when off). */
  maxKmh: number;
  targetKmh: number;
  throttle: number; // -1..1
  balance: number; // -1..1 (normalised by tolerance)
  overdriveEnergy: number; // 0..100
  overdriveActive: boolean;
  batteryKm: number;
  batteryRatio: number;
  rangeKm: number;
  airborne: boolean;
  heightAboveGround: number;
  lateralG: number;
  impactG: number;
  surface: string;
  distanceToBoundary: number;
  nearObstacle: boolean;
  onHighway: boolean;
  fps: number;
  drawCalls: number;
  triangles: number;
  vehicles: number;
  pedestrians: number;
  orbs: number;
  boardX: number;
  boardZ: number;
  ragdoll: boolean;
  mounted: boolean;
  autopilotTargetKmh: number;
  /** The autopilot wants to go but cannot (see AutopilotSystem `blocked`). */
  autopilotBlocked: boolean;
  /** TENZA PILOT: off, being downloaded, not available here, driving, or leaving it to the usual autopilot. */
  /** The autopilot's "Overtake" button: 0 nothing, 1 looking for a gap, 2 going past. */
  passing: 0 | 1 | 2;
  tenzaPilot: 'off' | 'loading' | 'none' | 'pilot' | 'usual';
  /** What decides who drives in "Auto" mode (engine/PilotTrip.ts), and the trip's length (km) with a destination; null: not riding, or not known yet. */
  pilotTrip: TripKind | RoadKind | null;
  pilotTripKm: number;
  /** Autopilot sensors, front / right / rear / left: gap (m) to the nearest thing, -1 when clear; + someone on foot there. */
  apSensors: number[];
  apSensorPeople: boolean[];
  /** Blind spots left / right: 0 clear, 1 a vehicle there, 2 there and the autopilot waits / went back to its lane. */
  blindSpots: number[];
  navNextTurn: 'left' | 'right' | 'straight' | 'arrive' | null;
  navDistToTurn: number;
  navRemaining: number;
  limpMode: boolean;
  /** A red light ahead of the rider ("ATTENTION : FEU ROUGE"). */
  redLight?: boolean;
  /** Lane keeping (J): status key ('' when off) and lane held ('' when none). */
  laneKeepStatus: string;
  laneKeepLane: string;
  /** Turn asked for / being taken with lane keeping ('left' | 'right' | ''). */
  laneKeepTurn: string;
  /** Regenerative braking giving energy back right now; total given back this session (% of the battery). */
  regenActive: boolean;
  regenPct: number;
  /** TENZA E-SKATE: what its X-REMOTE shows (null: another board). */
  skate?: SkateTelemetry | null;
  /** Visiting a home for sale: the seconds left (null: not visiting). */
  homeVisitLeft?: number | null;
  /** In the metro: the station, the next trains, the one ridden (null: not down there). */
  metro?: MetroHud | null;
  /** The temperature, the road and the cold (systems/Climate). */
  climate?: ClimateHud | null;
  /** The police after the rider, or a radar ahead (null: neither). */
  police?: { stars: number; fine: number; seen: boolean; across: boolean; searching: boolean; arrest: number; radar: { dist: number; limit: number } | null;
    /** They no longer look as described: other clothes or another board (1), both (2). Too slow for the motorway (told). */
    disguise: 0 | 1 | 2; slow: boolean } | null;
  /** A police film is on: the check (its step, what can be answered, the seconds left for it), a chase that begins, the arrest. */
  cinema?: CinemaHud | null;
}

export interface CinemaHud {
  kind: 'check' | 'chase' | 'arrest';
  phase?: import('../game/engine/IdentityCheck').CheckPhase;
  left?: number | null;
  give?: boolean;
  leave?: boolean;
  fine?: number;
  photo?: boolean;
  /** Asked for this; the stars leaving would bring. */
  why?: 'slow' | 'chase';
  risk?: number;
  /** Arrested: 0 … 1 (1: held). */
  arrest?: number;
}

const initial: Telemetry = {
  x: 0, y: 0, z: 0, heading: 0, speedKmh: 0, maxKmh: 0, targetKmh: 0, throttle: 0, balance: 0, overdriveEnergy: 100, overdriveActive: false,
  batteryKm: 0, batteryRatio: 1, rangeKm: 0, airborne: false, heightAboveGround: 0, lateralG: 0, impactG: 1, surface: 'road',
  distanceToBoundary: 200, nearObstacle: false, onHighway: false, fps: 0, drawCalls: 0, triangles: 0, vehicles: 0, pedestrians: 0, orbs: 0,
  boardX: 0, boardZ: 0, ragdoll: false, mounted: true, autopilotTargetKmh: 0, autopilotBlocked: false, passing: 0, tenzaPilot: 'off', pilotTrip: null, pilotTripKm: 0, apSensors: [-1, -1, -1, -1], apSensorPeople: [false, false, false, false], blindSpots: [0, 0], navNextTurn: null, navDistToTurn: 0, navRemaining: 0, limpMode: false,
  laneKeepStatus: '', laneKeepLane: '', laneKeepTurn: '', regenActive: false, regenPct: 0,
};

let current: Telemetry = initial;
const listeners = new Set<() => void>();

export const telemetryStore = {
  get(): Telemetry {
    return current;
  },
  publish(next: Partial<Telemetry>) {
    current = { ...current, ...next };
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export function useTelemetry(): Telemetry {
  return useSyncExternalStore(telemetryStore.subscribe, telemetryStore.get, telemetryStore.get);
}
