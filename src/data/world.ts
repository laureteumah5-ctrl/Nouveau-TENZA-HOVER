// Single source of truth for the world layout.
// Used by the 3D world builders, physics (ground/collisions), traffic,
// pedestrians, the minimap and the big map so they always agree.

import { METRO, inMetro } from './metro';
import { CHARGING_STATIONS, NPC_SPOTS } from './stations';
import { isStoreBlock, isTrackBlock } from './store';
import { isLotBlock } from './parking';
import { isWashBlock } from './cityWash';
import { isGasBlock } from './gasStations';
import { isDepotBlock } from './plowDepot';
import { isHospitalBlock } from './hospital';
import { isPoliceBlock } from './police';
import { isAirportBlock } from './airports';
import { ACCESS_HALF, highwayEdgeDistance, insideHighwayArea, onOuterRoad, outerGroundHeight } from './highway';
import { ERABLES, ER_BOUNDS, erablesGroundHeight, insideErables } from './erables';
import { insideResidential, residentialEdgeDistance, residentialGroundHeight } from './residential';
import { insideYaounde, yaoundeEdgeDistance, yaoundeGroundHeight, ydeStreetAt } from './yaounde';
import { DAKAR, dakarEdgeDistance, dakarGroundHeight, dakarLandAt, insideDakar } from './dakar';
import './residentialLots';
import { MT_LENGTH, inMountainFree, mountainEdgeDistance, mountainFreeEdgeDistance, mountainGroundHeight, mountainLandHeight, mountainSurface, onMountain } from './mountain';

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

// The A1 highway (data/highway.ts) leaves from the city's east gate: the
// access road carries on from the Boulevard Tenza (z = 0) to the interchange.
/** Fence along the city edge: the countryside round the city is off limits; open at the east gate. */
export const CITY_FENCE = CITY_HALF + ROAD_HALF + 14; // 626
export { HW_HALF_WIDTH, HW_LANE_OFFSETS } from './highway';

/** The whole world fits in this box (the city, the highway and the A1 Nord, the residential district, Les Érables, the mountain road; Yaoundé far to the east). */
/** TENZA City and its districts (the first world), for its map. */
export const TENZA_BOX = { x0: -9200, x1: 15600, z0: -26200, z1: 12300 };
export const WORLD_BOUNDS = { minX: -92000, maxX: 36600, minZ: -26200, maxZ: 12300 };
void MT_LENGTH;

/** store / track / parking: a TENZA Store, its test track (data/store.ts) and its car park (data/parking.ts). */
export type District = 'downtown' | 'midtown' | 'residential' | 'park' | 'plaza' | 'store' | 'track' | 'parking' | 'wash' | 'depot' | 'hospital' | 'police' | 'gas' | 'airport';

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
  if (isWashBlock(bx, bz)) return 'wash';
  if (isDepotBlock(bx, bz)) return 'depot';
  if (isHospitalBlock(bx, bz)) return 'hospital';
  if (isPoliceBlock(bx, bz)) return 'police';
  if (isAirportBlock(bx, bz)) return 'airport';
  if (isGasBlock(bx, bz)) return 'gas';
  if (isParkBlock(bx, bz)) return 'park';
  if (isPlazaBlock(bx, bz)) return 'plaza';
  const d = Math.max(Math.abs(bx), Math.abs(bz));
  if (d < 200) return 'downtown';
  if (d < 400) return 'midtown';
  return 'residential';
}

export type Zone = 'city' | 'highway' | 'erables' | 'mountain' | 'residential' | 'yaounde' | 'dakar';

/** Inside the city's fence (the grid of streets)? */
export function isInCityArea(x: number, z: number): boolean {
  return Math.abs(x) <= CITY_FENCE && Math.abs(z) <= CITY_FENCE;
}

/** Where a point is: the city, Les Érables, or the highway and its roads in between. */
export function zoneAt(x: number, z: number): Zone {
  // (the metro runs under the streets: it is the city's)
  if (isInCityArea(x, z) || inMetro(x, z)) return 'city';
  if (insideDakar(x, z)) return 'dakar';
  if (insideYaounde(x, z)) return 'yaounde';
  if (insideErables(x, z)) return 'erables';
  if (insideResidential(x, z)) return 'residential';
  if (onMountain(x, z, 2)) return 'mountain';
  // (off the road on the mountain, outside the highway's fence)
  return inMountainFree(x, z) && !insideHighwayArea(x, z) ? 'mountain' : 'highway';
}

/** Out of the city on the highway's side: the highway, its slip roads, the access road, the rest areas. */
export function isOnHighwayZone(x: number, z: number): boolean {
  return zoneAt(x, z) === 'highway';
}

/** A place a rider can be: the city, the fenced highway and its roads, Les Érables, the mountain road. */
export function isInsideWorld(x: number, z: number): boolean {
  return (insideDakar(x, z) && dakarLandAt(x, z)) || insideYaounde(x, z) || isInCityArea(x, z) || inMetro(x, z) || insideErables(x, z) || insideResidential(x, z) || insideHighwayArea(x, z) || onMountain(x, z) || inMountainFree(x, z);
}

/** Distance (m) to the nearest fence or hedge round the world, from a place inside it (the gates left open). */
export function distanceToWorldEdge(x: number, z: number): number {
  if (insideDakar(x, z)) return dakarEdgeDistance(x, z);
  if (insideYaounde(x, z)) return yaoundeEdgeDistance(x, z);
  if (isInCityArea(x, z)) {
    // (the east gate: the Boulevard Tenza carries on as the access road)
    if (x > 0 && Math.abs(z) <= ACCESS_HALF + 2) return CITY_FENCE - Math.abs(z);
    return CITY_FENCE - Math.max(Math.abs(x), Math.abs(z));
  }
  if (inMetro(x, z)) return 100;
  if (insideErables(x, z)) {
    const lx = x - ERABLES.x, lz = z - ERABLES.z;
    const north = Math.abs(lx) <= 12 ? Infinity : lz - ER_BOUNDS.z0; // (the arch)
    const east = Math.abs(lz) <= 6 ? Infinity : ER_BOUNDS.x1 - lx; // (the way out to the mountain road)
    return Math.min(lx - ER_BOUNDS.x0, east, north, ER_BOUNDS.z1 - lz);
  }
  if (insideResidential(x, z)) return residentialEdgeDistance(x, z);
  // (the whole mountain can be ridden, off the road too: its edge is far)
  if (inMountainFree(x, z) && !insideHighwayArea(x, z)) return mountainFreeEdgeDistance(x, z);
  if (onMountain(x, z, 1)) return mountainEdgeDistance(x, z);
  return highwayEdgeDistance(x, z);
}

/**
 * Downward ground probe ("raycast" against the analytic height field of the world).
 * Returns the surface height at (x, z). `y`: the rider's height, to choose
 * between the two levels at the interchange bridge (on the deck, or under it).
 */
export function getGroundHeight(x: number, z: number, y?: number): number {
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
    return 0;
  }
  if (isInCityArea(x, z)) return 0;
  if (insideDakar(x, z)) return dakarGroundHeight(x, z);
  if (insideYaounde(x, z)) return yaoundeGroundHeight(x, z);
  if (inMetro(x, z)) return METRO.y;
  if (insideErables(x, z)) return erablesGroundHeight(x, z);
  if (insideResidential(x, z)) return residentialGroundHeight(x, z, y);
  if (onMountain(x, z, 3)) return mountainGroundHeight(x, z);
  if (inMountainFree(x, z) && !insideHighwayArea(x, z)) return mountainLandHeight(x, z);
  return outerGroundHeight(x, z, y) ?? 0;
}

export interface GroundSurface {
  height: number;
  kind: 'road' | 'sidewalk' | 'park' | 'highway' | 'grass';
}

export function getSurfaceKind(x: number, z: number): GroundSurface['kind'] {
  // (Dakar as Yaoundé: its streets, and the ground beside them; the sea is never ridden)
  if (insideDakar(x, z)) return !dakarLandAt(x, z) ? 'highway' : DAKAR.streetAt(x, z) ? 'road' : 'sidewalk';
  if (isInCityArea(x, z)) {
    const h = getGroundHeight(x, z);
    if (h === SIDEWALK_HEIGHT) return 'sidewalk';
    if (h === PARK_HEIGHT) return 'park';
    return isOnCityRoad(x, z) ? 'road' : 'grass';
  }
  if (insideYaounde(x, z)) return ydeStreetAt(x, z) ? 'road' : 'sidewalk';
  if (inMetro(x, z)) return 'sidewalk';
  if (insideErables(x, z)) return erablesGroundHeight(x, z) === 0 ? 'road' : 'sidewalk';
  if (insideResidential(x, z)) return residentialGroundHeight(x, z) === 0 ? 'road' : 'sidewalk';
  if (onMountain(x, z)) return mountainSurface(x, z).gravel ? 'grass' : 'road';
  return onOuterRoad(x, z) ? 'highway' : 'grass';
}

// Compass convention used everywhere (map, signs, names): north = -z (top of
// the map), east = +x.

// Street names (map labels, kerbside chargers). North-south roads (x = const)
// are avenues, west → east; east-west roads (z = const) are streets, north →
// south. The ring road round the city is the Boulevard Périphérique.
// The Loop: the real streets of the middle of Chicago (cityLots), 4 blocks each way.
const LOOP_AVENUES = ['South Wacker Drive', 'Franklin Street', 'Wells Street', 'LaSalle Street', 'Clark Street', 'Dearborn Street', 'State Street', 'Wabash Avenue', 'Michigan Avenue'];
const LOOP_STREETS = ['West Wacker Drive', 'Lake Street', 'Randolph Street', 'Washington Street', 'Boulevard Tenza', 'Monroe Street', 'Adams Street', 'Jackson Boulevard', 'Van Buren Street'];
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
  if (Math.abs(k) <= 4) return (alongX ? LOOP_STREETS : LOOP_AVENUES)[k + 4];
  if (alongX) return `Rue ${STREET_NAMES[i]}`;
  return `Avenue ${AVENUE_NAMES[i]}`;
}
