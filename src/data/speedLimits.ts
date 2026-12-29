// Speed limits of the world, shown on the round signs along the roads (see
// world/SpeedSignBuilder): town streets and the ring road 50 km/h; the access
// road, the direct slip roads and the way down to Les Érables 70 km/h, the
// loops of the interchange 50 km/h; the highway 110 km/h in its right lane
// (from 6 km/h) and 220 km/h in its left lane (from 110 km/h); rest areas and Les
// Érables 30 km/h; the Quartier des Cèdres 50 km/h on its boulevard, 40 km/h
// in its other streets. The autopilot and the cruise control take them only when
// the rider asks (key N / "Vitesse limite" button); otherwise they keep the
// speed the rider set.
import { isInCityArea } from './world';
import { HW_FAST_LIMIT, HW_LIMIT, outerMinSpeed, outerSpeedLimit } from './highway';
import { ER_LIMIT, insideErables } from './erables';
import { RES, RES_LIMIT, RES_LIMIT_MAIN, RES_STREETS, insideResidential, streetRect } from './residential';
import { insideYaounde, yaoundeLimit } from './yaounde';
import { MT_HAIRPIN_LIMIT, MT_LIMIT, inHairpin, mtProject, onMountain } from './mountain';

export const LIMIT_CITY = 50;
export const LIMIT_RAMP = 70;
export const LIMIT_LOOP = 50;
export const LIMIT_HIGHWAY = HW_LIMIT;
export const LIMIT_HIGHWAY_FAST = HW_FAST_LIMIT;
export const LIMIT_REST = 30;
export const LIMIT_ERABLES = ER_LIMIT;
export const LIMIT_RESIDENTIAL_MAIN = RES_LIMIT_MAIN;
export const LIMIT_RESIDENTIAL = RES_LIMIT;
const BOULEVARD = streetRect(RES_STREETS.find((st) => st.main)!, 3);

/** The slowest one may go (km/h) where (x, z) is: on the highway, 110 in the left lane, 6 in the right one; else 0. */
export function minSpeedAt(x: number, z: number): number {
  if (insideYaounde(x, z) || isInCityArea(x, z) || insideErables(x, z) || insideResidential(x, z) || onMountain(x, z, 2)) return 0;
  return outerMinSpeed(x, z);
}

/** Speed limit (km/h) where (x, z) is (`y`: the rider's height, on the bridge over the highway or under it). */
export function speedLimitAt(x: number, z: number, y?: number): number {
  if (isInCityArea(x, z)) return LIMIT_CITY;
  if (insideYaounde(x, z)) return yaoundeLimit(x, z);
  if (insideErables(x, z)) return LIMIT_ERABLES;
  if (insideResidential(x, z)) {
    // (the boulevard, its crossings with the avenues included: 50)
    const lx = x - RES.x, lz = z - RES.z;
    return lx >= BOULEVARD.x0 && lx <= BOULEVARD.x1 && lz >= BOULEVARD.z0 && lz <= BOULEVARD.z1 ? LIMIT_RESIDENTIAL_MAIN : LIMIT_RESIDENTIAL;
  }
  if (onMountain(x, z, 2)) {
    // the mountain road: 70, 40 through the hairpins
    const h = mtProject(x, z, 30);
    return h && inHairpin(h.s, 40) ? MT_HAIRPIN_LIMIT : MT_LIMIT;
  }
  return outerSpeedLimit(x, z, y) ?? LIMIT_RAMP;
}
