// Single source of truth for the world layout.
// Used by the 3D world builders, physics (ground/collisions), traffic,
// pedestrians, the minimap and the big map so they always agree.

import { CHARGING_STATIONS, NPC_SPOTS } from './stations';
import { isStoreBlock, isTrackBlock } from './store';
import { isLotBlock } from './parking';

export const CITY_SIZE = 1200;
export const CITY_HALF = CITY_SIZE / 2; // 600
export const BLOCK_SIZE = 60;
export const ROAD_WIDTH = 24;
export const ROAD_HALF = ROAD_WIDTH / 2; // 12
export const BLOCK_INNER = BLOCK_SIZE - ROAD_WIDTH; // 36
export const BLOCK_INNER_HALF = BLOCK_INNER / 2; // 18
export const SIDEWALK_HEIGHT = 0.3;
export const PARK_HEIGHT = 0.25;
export const BUILDING_SETBACK = 4; // sidewalk width between curb and facade
export const LOT_HALF = BLOCK_INNER_HALF - BUILDING_SETBACK; // 14

// Road cross-section (distance from road centre line)
export const LANE_INNER_CENTER = 2.6;
export const LANE_OUTER_CENTER = 7.0;
export const HOVER_LANE_CENTER = 10.6;
export const LANE_DIVIDER = 4.8;
export const HOVER_LANE_EDGE = 9.3;

// Road centre lines are at every multiple of BLOCK_SIZE between -600 and 600.
export const ROAD_INDEX_MIN = -10;
export const ROAD_INDEX_MAX = 10;
export const ROAD_COORDS: number[] = [];
for (let k = ROAD_INDEX_MIN; k <= ROAD_INDEX_MAX; k++) ROAD_COORDS.push(k * BLOCK_SIZE);

// Block centres
export const BLOCK_COORDS: number[] = [];
for (let c = -CITY_HALF + BLOCK_SIZE / 2; c < CITY_HALF; c += BLOCK_SIZE) BLOCK_COORDS.push(c);

// Perimeter highway (square ring with rounded corners). Its ring is 1.3 km
// out (a 9.8 km loop, it was 640 m and 5 km): the ramps from the city edge
// are 660 m long roads across the countryside. The corners are wide (350 m
// radius) so the fastest boards take them flat out.
export const HW_RADIUS = 1300; // centre line (median)
export const HW_HALF_WIDTH = 14; // carriageway from 1286 to 1314
export const HW_INNER = HW_RADIUS - HW_HALF_WIDTH; // 1286
export const HW_OUTER = HW_RADIUS + HW_HALF_WIDTH; // 1314
export const HW_CORNER_RADIUS = 350;
export const HW_CORNER_CENTER = HW_RADIUS - HW_CORNER_RADIUS; // 950
/** Fence along the city edge (where the ring used to run): the countryside between it and the ring is off limits. */
export const CITY_FENCE = CITY_HALF + ROAD_HALF + 14; // 626
export const HW_LANE_OFFSETS = [3.6, 9.6]; // lane centres from median, outer carriageway (+s direction)
export const HW_RAMP_HALF_GAP = 22; // median/inner rail opening at ramps
export const HW_RAMP_HALF_WIDTH = 12;
export const HW_RAMP_CITY_END = 540;

export const WORLD_LIMIT = HW_RADIUS + 60; // 1360

/** store / track / parking: a TENZA Store, its test track (data/store.ts) and its car park (data/parking.ts). */
export type District = 'downtown' | 'midtown' | 'residential' | 'park' | 'plaza' | 'store' | 'track' | 'parking';

export function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

/** Distance from the nearest city road centre line along one axis. */
export function distToRoadAxis(v: number): number {
  const r = Math.round(v / BLOCK_SIZE) * BLOCK_SIZE;
  return Math.abs(v - r);
}

export function nearestRoadCoord(v: number): number {
  return Math.max(-CITY_HALF, Math.min(CITY_HALF, Math.round(v / BLOCK_SIZE) * BLOCK_SIZE));
}

export function blockCenterOf(v: number): number {
  return Math.floor(v / BLOCK_SIZE) * BLOCK_SIZE + BLOCK_SIZE / 2;
}

export function isInsideCity(x: number, z: number): boolean {
  return Math.abs(x) <= CITY_HALF + ROAD_HALF && Math.abs(z) <= CITY_HALF + ROAD_HALF;
}

export function isOnCityRoad(x: number, z: number): boolean {
  if (!isInsideCity(x, z)) return false;
  return distToRoadAxis(x) <= ROAD_HALF || distToRoadAxis(z) <= ROAD_HALF;
}

/** Deterministic hash in [0, 1) for integer-ish coordinates. */
export function hash2(a: number, b: number, seed = 0): number {
  const s = Math.sin(a * 127.1 + b * 311.7 + seed * 74.7) * 43758.5453123;
  return s - Math.floor(s);
}

/** Park / plaza blocks are decided here so every system agrees. */
const PARK_BLOCKS = new Set<string>([
  '90,90', '-90,90', '90,-90', '-90,-90',
  '270,270', '-270,270', '270,-270', '-270,-270',
  '-450,150', '450,-150', '150,450', '-150,-450',
]);

export function blockKey(bx: number, bz: number): string {
  return `${bx},${bz}`;
}

export function isParkBlock(bx: number, bz: number): boolean {
  return PARK_BLOCKS.has(blockKey(bx, bz));
}

export function isPlazaBlock(bx: number, bz: number): boolean {
  for (const s of CHARGING_STATIONS) {
    if (s.type === 'city' && Math.abs(s.x - bx) < 1 && Math.abs(s.z - bz) < 1) return true;
  }
  for (const p of NPC_SPOTS) {
    if (Math.abs(p.x - bx) < 1 && Math.abs(p.z - bz) < 1) return true;
  }
  return false;
}

export function getDistrict(bx: number, bz: number): District {
  if (isStoreBlock(bx, bz)) return 'store';
  if (isTrackBlock(bx, bz)) return 'track';
  if (isLotBlock(bx, bz)) return 'parking';
  if (isParkBlock(bx, bz)) return 'park';
  if (isPlazaBlock(bx, bz)) return 'plaza';
  const d = Math.max(Math.abs(bx), Math.abs(bz));
  if (d < 200) return 'downtown';
  if (d < 400) return 'midtown';
  return 'residential';
}

/**
 * Downward ground probe ("raycast" against the analytic height field of the world).
 * Returns the surface height at (x, z).
 */
export function getGroundHeight(x: number, z: number): number {
  if (Math.abs(x) < CITY_HALF - ROAD_HALF && Math.abs(z) < CITY_HALF - ROAD_HALF) {
    const dx = distToRoadAxis(x);
    const dz = distToRoadAxis(z);
    if (dx > ROAD_HALF && dz > ROAD_HALF) {
      const bx = blockCenterOf(x);
      const bz = blockCenterOf(z);
      if (Math.abs(bx) < CITY_HALF && Math.abs(bz) < CITY_HALF) {
        return isParkBlock(bx, bz) ? PARK_HEIGHT : SIDEWALK_HEIGHT;
      }
    }
  }
  return 0;
}

export interface GroundSurface {
  height: number;
  kind: 'road' | 'sidewalk' | 'park' | 'highway' | 'grass';
}

export function getSurfaceKind(x: number, z: number): GroundSurface['kind'] {
  const h = getGroundHeight(x, z);
  if (h === SIDEWALK_HEIGHT) return 'sidewalk';
  if (h === PARK_HEIGHT) return 'park';
  if (isOnCityRoad(x, z)) return 'road';
  if (isOnHighwaySurface(x, z)) return 'highway';
  return 'grass';
}

export function isOnHighwaySurface(x: number, z: number): boolean {
  const ax = Math.abs(x);
  const az = Math.abs(z);
  if (ax > HW_CORNER_CENTER && az > HW_CORNER_CENTER) {
    const d = Math.hypot(ax - HW_CORNER_CENTER, az - HW_CORNER_CENTER);
    return d >= HW_CORNER_RADIUS - HW_HALF_WIDTH && d <= HW_CORNER_RADIUS + HW_HALF_WIDTH;
  }
  if (ax <= HW_CORNER_CENTER && az >= HW_INNER && az <= HW_OUTER) return true;
  if (az <= HW_CORNER_CENTER && ax >= HW_INNER && ax <= HW_OUTER) return true;
  // Ramps
  if (ax <= HW_RAMP_HALF_WIDTH && az >= HW_RAMP_CITY_END && az <= HW_INNER) return true;
  if (az <= HW_RAMP_HALF_WIDTH && ax >= HW_RAMP_CITY_END && ax <= HW_INNER) return true;
  return false;
}

export function isOnHighwayZone(x: number, z: number): boolean {
  return Math.abs(x) > 612 || Math.abs(z) > 612;
}

// Compass convention used everywhere (map, signs, names): north = -z (top of
// the map), east = +x.
export const RAMPS = [
  { id: 'south', axis: 'z' as const, sign: 1 },
  { id: 'east', axis: 'x' as const, sign: 1 },
  { id: 'north', axis: 'z' as const, sign: -1 },
  { id: 'west', axis: 'x' as const, sign: -1 },
];

// Street names (map labels, kerbside chargers). North-south roads (x = const)
// are avenues, west → east; east-west roads (z = const) are streets, north →
// south. The ring road round the city is the Boulevard Périphérique.
const AVENUE_NAMES = [
  'Néon', 'Orion', 'Pulsar', 'Quantum', 'Aurora', 'Photon', 'Vega', 'Nova', 'Lumen',
  'Centrale',
  'Zénith', 'Helix', 'Sirius', 'Kepler', 'Atlas', 'Titan', 'Nebula', 'Vector', 'Cobalt',
];
const STREET_NAMES = [
  'Horizon', 'Comète', 'Saturne', 'Hélios', 'Cyber', 'Prisme', 'Onyx', 'Rubis', 'Écho',
  'Tenza',
  'Mercure', 'Jade', 'Argon', 'Plasma', 'Opale', 'Iris', 'Nimbus', 'Tesla', 'Fusion',
];

/**
 * Name of the city road whose centre line is at `coord` (a multiple of 60 m);
 * `alongX` = the road runs east-west.
 */
export function streetName(alongX: boolean, coord: number): string {
  const k = Math.round(coord / BLOCK_SIZE);
  if (Math.abs(k) >= ROAD_INDEX_MAX) {
    const side = alongX ? (k > 0 ? 'Sud' : 'Nord') : k > 0 ? 'Est' : 'Ouest';
    return `Boulevard Périphérique ${side}`;
  }
  const i = k + ROAD_INDEX_MAX - 1;
  if (alongX) return k === 0 ? 'Boulevard Tenza' : `Rue ${STREET_NAMES[i]}`;
  return `Avenue ${AVENUE_NAMES[i]}`;
}
