// Charging / service stations and points of interest.
// Positions are shared by the 3D world, the physics, the minimap and the big map.
import { TENZA_STORES } from './store';
import { IC, REST, REST_AREAS, restHeadingTo, restPoint } from './highway';
import { ERABLES } from './erables';
import { DISTRICT_STATIONS } from './districtStations';
import { MT_PLATEAU, WASH_STATIONS, mtFrame } from './mountain';
import { SELF_WASH_MIDDLES } from './cityWash';
import { GAS_STATIONS, gasToWorld } from './gasStations';

export interface ChargingStationDef {
  id: string;
  name: string;
  x: number;
  z: number;
  /** city = plaza station, highway = rest area, district = station of the Cèdres, Les Érables or the Mont Givré (districtStations.ts), curb = kerbside post along a street (see curbChargers.ts), store = in a TENZA Store (data/store.ts). */
  type: 'city' | 'highway' | 'district' | 'curb' | 'store';
  /** Maximum power offered by the terminal (kW). */
  maxKw: number;
  /** Kerbside posts, rest areas and district stations: yaw of the front (towards the road); kerbside posts: the street they stand on. */
  facing?: number;
  street?: string;
}

// City stations sit at the centre of a plaza block (block centres are 30 + 60k).
// Highway stations are the rest areas of the A1 (data/highway.ts).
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
  // Rest areas of the A1 (km 5, 11 and 15) and of the A1 Nord (km 12), one on each side: in front of the kiosk
  ...REST_AREAS.map((r): ChargingStationDef => {
    const p = restPoint(r, 0, REST.stationW), axis = restPoint(r, 0, 0);
    return {
      id: `STATION-HW-${r.north ? 'N' : ''}${r.km}${r.side > 0 ? 'A' : 'B'}`, name: `${r.name} · ${restHeadingTo(r)}`,
      x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10, type: 'highway', maxKw: 500,
      // (its terminals face the car park, towards the highway)
      facing: Math.atan2(axis.x - p.x, axis.z - p.z),
    };
  }),
  // The Cèdres, Les Érables, the Mont Givré
  ...DISTRICT_STATIONS,
];

/** Radius (m) inside which the player can interact with a station. */
export const STATION_INTERACT_RADIUS = 7;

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
  { id: 'gate-e', name: 'Porte Est', x: 600, z: 0, kind: 'ramp' },
  { id: 'interchange', name: 'Échangeur A1', x: IC.x, z: IC.z, kind: 'ramp' },
  { id: 'erables', name: 'Les Érables', x: ERABLES.x, z: ERABLES.z, kind: 'district' },
  ...TENZA_STORES.map((s): LandmarkDef => ({ id: s.id, name: s.name, x: s.x, z: s.z, kind: 'store' })),
  // the mountain road: its start, the summit, its wash stations
  { id: 'route-mont-givre', name: 'Route du Mont Givré', x: mtFrame(300).x, z: mtFrame(300).z, kind: 'ramp' },
  { id: 'mont-givre', name: 'Sommet du Mont Givré (1 950 m)', x: MT_PLATEAU.x, z: MT_PLATEAU.z, kind: 'park' },
  ...WASH_STATIONS.map((w): LandmarkDef => ({ id: w.id, name: w.name, x: w.x, z: w.z, kind: 'ramp' })),
  // (the wash stations of the city and of the Quartier des Cèdres: one landmark each, at the middle bay)
  ...SELF_WASH_MIDDLES.map((w): LandmarkDef => ({ id: w.id.slice(0, -2), name: w.name, x: w.x, z: w.z + 6, kind: 'ramp' })),
  // (the gas stations: at the price sign, by the street)
  ...GAS_STATIONS.map((g): LandmarkDef => ({ id: g.id, name: g.name, ...gasToWorld(g, 15, 6), kind: 'ramp' })),
];
