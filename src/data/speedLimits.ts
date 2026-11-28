// Speed limits of the world, shown on the round signs along the roads (see
// world/SpeedSignBuilder): town streets and the ring road 50 km/h; the access
// road, the direct slip roads and the way down to Les Érables 70 km/h, the
// loops of the interchange 50 km/h; the highway 110 km/h; rest areas and Les
// Érables 30 km/h. The autopilot and the cruise control take them only when
// the rider asks (key N / "Vitesse limite" button); otherwise they keep the
// speed the rider set.
import { isInCityArea } from './world';
import { HW_LIMIT, outerSpeedLimit } from './highway';
import { ER_LIMIT, insideErables } from './erables';
import { MT_HAIRPIN_LIMIT, MT_LIMIT, inHairpin, mtProject, onMountain } from './mountain';

export const LIMIT_CITY = 50;
export const LIMIT_RAMP = 70;
export const LIMIT_LOOP = 50;
export const LIMIT_HIGHWAY = HW_LIMIT;
export const LIMIT_REST = 30;
export const LIMIT_ERABLES = ER_LIMIT;

/** Speed limit (km/h) where (x, z) is (`y`: the rider's height, on the bridge over the highway or under it). */
export function speedLimitAt(x: number, z: number, y?: number): number {
  if (isInCityArea(x, z)) return LIMIT_CITY;
  if (insideErables(x, z)) return LIMIT_ERABLES;
  if (onMountain(x, z, 2)) {
    // the mountain road: 70, 40 through the hairpins
    const h = mtProject(x, z, 30);
    return h && inHairpin(h.s, 40) ? MT_HAIRPIN_LIMIT : MT_LIMIT;
  }
  return outerSpeedLimit(x, z, y) ?? LIMIT_RAMP;
}
