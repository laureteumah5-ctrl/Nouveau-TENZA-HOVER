// The worlds of the game: TENZA City (the first one, all its districts) and
// Yaoundé, life size (data/yaounde.ts). Both live in one space, far apart, with
// no road between them: the player goes from one to the other by the menu.
import type { WeatherType } from '../types';
import { YDE, YDE_START, insideYaounde, ydeNearestStreet, ydeReady, ydeStreets } from './yaounde';

export type WorldId = 'tenza' | 'yaounde';
export const WORLDS: readonly WorldId[] = ['tenza', 'yaounde'];
export interface Pose { x: number; z: number; heading: number }

/** The world a place belongs to. */
export const worldAt = (x: number, z: number): WorldId => (insideYaounde(x, z, 2000) ? 'yaounde' : 'tenza');

/** On the right of the street nearest to (x, z), facing along it: where someone is put down in Yaoundé. */
export function ydePose(x: number, z: number): Pose {
  const st = ydeStreets(), n = ydeReady() ? ydeNearestStreet(x, z, 400, true) : null;
  if (!st || !n) return { x, z, heading: 0 };
  const off = Math.max(0.6, st.half[n.e] - 1);
  return { x: n.x - n.dz * off, z: n.z + n.dx * off, heading: Math.atan2(n.dx, n.dz) };
}
/** Where a player arrives in Yaoundé the first time: by the Poste Centrale. */
export const ydeArrival = (): Pose => ydePose(YDE_START.x, YDE_START.z);
/** The Urgences of the Hôpital Central; the Commissariat central's neighbourhood (the Hôtel de Police). */
export const ydeHospital = (): Pose => ydePose(YDE.x - 1179, YDE.z - 1093);
export const ydePolice = (): Pose => ydePose(YDE.x - 1835, YDE.z + 302);

/** The temperature in Yaoundé at that hour: 19 °C before dawn, 29 °C in the afternoon, all year round. */
export const yaoundeTemp = (day: number, hour: number): number => 24 + 5 * Math.cos(((hour - 15) / 12) * Math.PI) + 1.2 * Math.sin(day * 2.4 + 1);
/** The sky over a world: it never snows nor freezes in Yaoundé, the rain falls instead. */
export function skyOver(world: WorldId, weather: WeatherType): WeatherType {
  return world === 'yaounde' && (weather === 'snow' || weather === 'blizzard' || weather === 'freezing') ? 'rain' : weather;
}
