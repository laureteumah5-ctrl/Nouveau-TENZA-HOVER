// Self-service wash stations: four in the city, each on a block of its own (no
// building there), four in the Quartier des Cèdres, each on the corner of a
// crossing: a long canopy over three bays opening onto the street to the south
// (+z), a pressure washer between the bays, the TENZA LAVAGE sign. The player
// rides (or walks the board) into a bay and washes the board as at the
// mountain's stations (same price, same time).
// Pure data (no three.js): the builder, the engine, the maps and the tests use it.
import type { WashStation } from './mountain';
import { RES_WASHES_LOCAL, resWorld } from './residential';

/** Height of the site's slab (the pavement, in the city and in the district). */
const SLAB = 0.3;
export interface WashSite { x: number; z: number; name: string }
/** The city's blocks (centres) and their names. */
export const CITY_WASH_SITES: WashSite[] = [
  { x: -270, z: 150, name: 'Lavage TENZA · Ouest' },
  { x: 330, z: 270, name: 'Lavage TENZA · Sud-Est' },
  { x: -90, z: -390, name: 'Lavage TENZA · Nord' },
  { x: -390, z: -210, name: 'Lavage TENZA · Nord-Ouest' },
];
/** The sites of the Quartier des Cèdres (world), on the corners of its crossings. */
export const RES_WASH_SITES: WashSite[] = RES_WASHES_LOCAL.map((s) => ({ name: s.name, ...resWorld(s.x, s.z) }));
/** Bays across the block (x from its centre), how far in from the centre their middle is (z), their size. */
export const CITY_WASH_BAYS = [-5.6, 0, 5.6];
export const CITY_WASH_BAY_Z = 4;
export const CITY_WASH_BAY_W = 4.6;
export const CITY_WASH_BAY_D = 9;
/** The canopy: half its width (x), its depth (z) round the bays, its height. */
export const CITY_WASH_ROOF = { halfW: 8.8, z0: CITY_WASH_BAY_Z - 5, z1: CITY_WASH_BAY_Z + 5, h: 3.8 };

const near = (a: number, b: number) => Math.abs(a - b) < 1;
/** A wash block (no building on it). */
export const isWashBlock = (bx: number, bz: number) => CITY_WASH_SITES.some((s) => near(s.x, bx) && near(s.z, bz));

/** Every bay as a wash station (heading 0: standing along +z, the street behind). */
const bays = (sites: WashSite[], prefix: string): WashStation[] => sites.flatMap((site, k) =>
  CITY_WASH_BAYS.map((bx, i): WashStation => ({
    id: `${prefix}-${k}-${i}`, name: site.name, s: 0, x: site.x + bx, z: site.z + CITY_WASH_BAY_Z, y: SLAB, heading: 0,
    s0: 0, s1: 0, width: 0, city: true,
  })));
export const CITY_WASH_STATIONS: WashStation[] = bays(CITY_WASH_SITES, 'WASH-CITY');
export const RES_WASH_STATIONS: WashStation[] = bays(RES_WASH_SITES, 'WASH-RES');
/** All the bays of the self-service sites, and one bay (the middle one) per site for the maps and the GPS. */
export const SELF_WASH_STATIONS: WashStation[] = [...CITY_WASH_STATIONS, ...RES_WASH_STATIONS];
export const SELF_WASH_MIDDLES: WashStation[] = SELF_WASH_STATIONS.filter((w) => w.id.endsWith('-1'));

/** The canopy's posts of a site (world): the corners and between the bays, front and back. */
export function cityWashPosts(site: { x: number; z: number }): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  for (const x of [-CITY_WASH_ROOF.halfW, -2.8, 2.8, CITY_WASH_ROOF.halfW]) {
    for (const z of [CITY_WASH_ROOF.z0 + 0.3, CITY_WASH_ROOF.z1 - 0.3]) out.push({ x: site.x + x, z: site.z + z });
  }
  return out;
}
/** The pressure washers (world): between the bays, at the back. */
export function cityWashers(site: { x: number; z: number }): { x: number; z: number }[] {
  return [-2.8, 2.8].map((x) => ({ x: site.x + x, z: site.z + CITY_WASH_ROOF.z0 + 1.1 }));
}
