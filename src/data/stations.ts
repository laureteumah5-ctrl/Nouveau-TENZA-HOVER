// Charging / service stations and points of interest.
// Positions are shared by the 3D world, the physics, the minimap and the big map.
import { TENZA_STORES } from './store';

export interface ChargingStationDef {
  id: string;
  name: string;
  x: number;
  z: number;
  /** city = plaza station, highway = rest area, curb = kerbside post along a street (see curbChargers.ts), store = in a TENZA Store (data/store.ts). */
  type: 'city' | 'highway' | 'curb' | 'store';
  /** Maximum power offered by the terminal (kW). */
  maxKw: number;
  /** Kerbside posts: yaw of the front (towards the road) and the street they stand on. */
  facing?: number;
  street?: string;
}

// City stations sit at the centre of a plaza block (block centres are 30 + 60k).
// Highway stations are rest areas just outside the outer guard rail.
export const CHARGING_STATIONS: ChargingStationDef[] = [
  { id: 'STATION-NEO-01', name: 'Station Royale Central', x: 30, z: 30, type: 'city', maxKw: 350 },
  { id: 'STATION-NEO-02', name: 'Station Ouest Cyber', x: -150, z: 210, type: 'city', maxKw: 150 },
  { id: 'STATION-NEO-03', name: 'Station Est Orbitale', x: 270, z: -150, type: 'city', maxKw: 150 },
  { id: 'STATION-NEO-04', name: 'Station Nord Horizon', x: -270, z: -270, type: 'city', maxKw: 150 },
  { id: 'STATION-NEO-05', name: 'Station Sud-Est Stadium', x: 330, z: 330, type: 'city', maxKw: 350 },
  { id: 'STATION-NEO-06', name: 'Station Sud-Ouest Cyberport', x: -330, z: 270, type: 'city', maxKw: 150 },
  { id: 'STATION-NEO-07', name: 'Station Nord-Ouest Industrielle', x: -90, z: -330, type: 'city', maxKw: 150 },
  { id: 'STATION-NEO-08', name: 'Station Nord-Est Hyperion', x: 210, z: -330, type: 'city', maxKw: 150 },
  { id: 'STATION-NEO-09', name: 'Station Ouest Park Expressway', x: -330, z: -30, type: 'city', maxKw: 150 },
  { id: 'STATION-NEO-10', name: 'Station Est Galaxy Ring', x: 390, z: -210, type: 'city', maxKw: 150 },
  { id: 'STATION-NEO-11', name: 'Station Sud-Ouest Megacity', x: -390, z: 390, type: 'city', maxKw: 150 },
  { id: 'STATION-NEO-12', name: 'Station Sud Boulevard', x: 30, z: 450, type: 'city', maxKw: 350 },
  { id: 'STATION-NEO-13', name: 'Station Nord Skyway', x: 30, z: -450, type: 'city', maxKw: 350 },
  // Rest areas: 19 m outside the highway's outer edge (HW_OUTER = 1314 in data/world)
  { id: 'STATION-HW-N', name: 'Aire T3 Hypercharger Nord', x: -200, z: -1333, type: 'highway', maxKw: 500 },
  { id: 'STATION-HW-E', name: 'Aire T3 Hypercharger Est', x: 1333, z: 200, type: 'highway', maxKw: 500 },
  { id: 'STATION-HW-S', name: 'Aire T3 Hypercharger Sud', x: 200, z: 1333, type: 'highway', maxKw: 500 },
  { id: 'STATION-HW-W', name: 'Aire T3 Hypercharger Ouest', x: -1333, z: -200, type: 'highway', maxKw: 500 },
];

/** Radius (m) inside which the player can interact with a station. */
export const STATION_INTERACT_RADIUS = 7;
/** Opening in the outer highway guard rail in front of each rest area. */
export const REST_AREA_HALF_GAP = 26;

export function getStationById(id: string | undefined | null): ChargingStationDef | undefined {
  if (!id) return undefined;
  return CHARGING_STATIONS.find((s) => s.id === id);
}

export function findNearestStation(x: number, z: number): { station: ChargingStationDef; dist: number } {
  let best = CHARGING_STATIONS[0];
  let bestD = Infinity;
  for (const s of CHARGING_STATIONS) {
    const d = Math.hypot(s.x - x, s.z - z);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return { station: best, dist: bestD };
}

/** Plaza blocks where the story NPCs stand (see data/npcs.ts). */
export const NPC_SPOTS: { id: string; x: number; z: number }[] = [
  { id: 'kaelen', x: -30, z: 30 },
  { id: 'nova', x: 150, z: 90 },
  { id: 'lyra', x: -150, z: -150 },
  { id: 'sora', x: 210, z: -210 },
  { id: 'riku', x: 390, z: 330 },
];

export interface LandmarkDef {
  id: string;
  name: string;
  x: number;
  z: number;
  kind: 'district' | 'park' | 'ramp' | 'store';
}

export const LANDMARKS: LandmarkDef[] = [
  { id: 'downtown', name: 'Downtown', x: 0, z: 0, kind: 'district' },
  { id: 'midtown-n', name: 'Midtown Nord', x: 0, z: 300, kind: 'district' },
  { id: 'midtown-s', name: 'Midtown Sud', x: 0, z: -300, kind: 'district' },
  { id: 'brooklyn', name: 'Quartier Résidentiel Est', x: 480, z: 0, kind: 'district' },
  { id: 'queens', name: 'Quartier Résidentiel Ouest', x: -480, z: 0, kind: 'district' },
  { id: 'park-c', name: 'Central Park', x: 0, z: 0, kind: 'park' },
  { id: 'ramp-n', name: 'Bretelle Nord', x: 0, z: 600, kind: 'ramp' },
  { id: 'ramp-e', name: 'Bretelle Est', x: 600, z: 0, kind: 'ramp' },
  { id: 'ramp-s', name: 'Bretelle Sud', x: 0, z: -600, kind: 'ramp' },
  { id: 'ramp-w', name: 'Bretelle Ouest', x: -600, z: 0, kind: 'ramp' },
  ...TENZA_STORES.map((s): LandmarkDef => ({ id: s.id, name: s.name, x: s.x, z: s.z, kind: 'store' })),
];
