// Speed limits of the world, shown on the round signs along the roads (see
// world/SpeedSignBuilder): town streets and the ring road 50 km/h, highway
// ramps 70 km/h, the highway 130 km/h, rest areas 30 km/h. The autopilot and
// the cruise control take them only when the rider asks (key N / "Vitesse
// limite" button); otherwise they keep the speed the rider set.
import { CITY_HALF, HW_INNER, HW_OUTER, HW_RAMP_HALF_WIDTH, isOnHighwayZone } from './world';
import { CHARGING_STATIONS } from './stations';

export const LIMIT_CITY = 50;
export const LIMIT_RAMP = 70;
export const LIMIT_HIGHWAY = 130;
export const LIMIT_REST = 30;

const REST_AREAS = CHARGING_STATIONS.filter((s) => s.type === 'highway');

/** Speed limit (km/h) where (x, z) is. */
export function speedLimitAt(x: number, z: number): number {
  if (!isOnHighwayZone(x, z)) return LIMIT_CITY;
  const ax = Math.abs(x), az = Math.abs(z);
  // Rest areas: beyond the outer edge of the highway, around their station
  if ((ax > HW_OUTER || az > HW_OUTER) && REST_AREAS.some((s) => Math.hypot(s.x - x, s.z - z) < 75)) return LIMIT_REST;
  // Ramps: the middle of each side, between the ring road and the highway
  const nearAxis = (ax < HW_RAMP_HALF_WIDTH + 2 && az < HW_INNER && az > CITY_HALF) || (az < HW_RAMP_HALF_WIDTH + 2 && ax < HW_INNER && ax > CITY_HALF);
  if (nearAxis) return LIMIT_RAMP;
  return LIMIT_HIGHWAY;
}
