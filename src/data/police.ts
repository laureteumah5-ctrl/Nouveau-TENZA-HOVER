// TENZA Police: the stations (three in the city, each on a block of its own;
// one in Les Érables, two in the Quartier des Cèdres), their patrol cars parked
// in front, the door where one pays what one owes. Pure data (no three.js):
// the builder, the engine, the maps and the tests use it.
import { ERABLES } from './erables';
import { RES, RES_POLICE_LOCAL } from './residential';

export interface PoliceStation {
  id: string;
  name: string;
  /** Centre of the site, and the way its front faces (0: +z, π/2: +x). */
  x: number;
  z: number;
  facing: number;
  zone: 'city' | 'erables' | 'residential';
  /** A small post (Les Érables): half the size. */
  small?: boolean;
}

export const POLICE_STATIONS: PoliceStation[] = [
  { id: 'POLICE-CENTRE', name: 'Police TENZA · Centre', x: 90, z: 30, facing: 0, zone: 'city' },
  { id: 'POLICE-NE', name: 'Police TENZA · Nord-Est', x: 330, z: -210, facing: 0, zone: 'city' },
  { id: 'POLICE-SO', name: 'Police TENZA · Sud-Ouest', x: -390, z: 270, facing: 0, zone: 'city' },
  { id: 'POLICE-ER', name: 'Poste de police des Érables', x: ERABLES.x + 136, z: ERABLES.z - 46, facing: -Math.PI / 2, zone: 'erables', small: true },
  ...RES_POLICE_LOCAL.map((s, i): PoliceStation => ({ id: `POLICE-RES-${i + 1}`, name: s.name, x: RES.x + s.x, z: RES.z + s.z, facing: 0, zone: 'residential' })),
];

/** The building (local frame: x to its left hand seen from the street, z towards the street), its height; the whole site is ±`half`. */
export interface PolicePlan { half: number; x0: number; x1: number; z0: number; z1: number; h: number; bays: number[]; bayZ: number }
const BIG: PolicePlan = { half: 17, x0: -13, x1: 13, z0: -16, z1: -4, h: 8.4, bays: [-11, -7, 7, 11], bayZ: 7 };
const SMALL: PolicePlan = { half: 9, x0: -7, x1: 7, z0: -8, z1: -0.5, h: 4.6, bays: [-5.6, 5.6], bayZ: 4.6 };
export const policePlan = (st: PoliceStation): PolicePlan => (st.small ? SMALL : BIG);

/** A local point of a station's site → world. */
export const policeWorld = (st: PoliceStation, lx: number, lz: number) => {
  const c = Math.cos(st.facing), s = Math.sin(st.facing);
  return { x: st.x + lx * c + lz * s, z: st.z - lx * s + lz * c };
};
const near = (a: number, b: number) => Math.abs(a - b) < 1;
/** A police station's block in the city (no building of the city on it). */
export const isPoliceBlock = (bx: number, bz: number) => POLICE_STATIONS.some((s) => s.zone === 'city' && near(s.x, bx) && near(s.z, bz));
/** The entrance (world): the middle of the front. */
export const policeDoor = (st: PoliceStation) => policeWorld(st, 0, policePlan(st).z1);
/** Where one comes out, facing the street. */
export const policeExit = (st: PoliceStation) => ({ ...policeWorld(st, 0, policePlan(st).z1 + 4), heading: st.facing });
/** The patrol cars parked in front (their nose to the street). */
export const policeCars = (st: PoliceStation) => policePlan(st).bays.map((x) => ({ ...policeWorld(st, x, policePlan(st).bayZ), heading: st.facing }));
/** At a station's entrance (on foot or stopped on the board, in front of the doors), or null. */
export function policeStationAt(x: number, z: number, reach = 4.5): PoliceStation | null {
  for (const s of POLICE_STATIONS) {
    if (Math.abs(s.x - x) > 30 || Math.abs(s.z - z) > 30) continue;
    const d = policeWorld(s, 0, policePlan(s).z1 + 1.5);
    if (Math.hypot(d.x - x, d.z - z) < reach) return s;
  }
  return null;
}
/** The station nearest to a point. */
export const nearestPoliceStation = (x: number, z: number): PoliceStation =>
  POLICE_STATIONS.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a));
