// The worlds of the game: TENZA City (the first one, all its districts) and
// Yaoundé, life size (data/yaounde.ts). Both live in one space, far apart, with
// no road between them: the player goes from one to the other by the menu.
import type { WeatherType } from '../types';
import { draw, hashSeed } from '../utils/seeded';
import { scheduledWeather, weatherSlot } from '../utils/weatherSchedule';
import { YDE, YDE_START, insideYaounde, ydeNearestStreet, ydeReady, ydeStreets } from './yaounde';
import { DKR, DKR_START, insideDakar } from './dakar';

export type WorldId = 'tenza' | 'yaounde' | 'dakar';
export const WORLDS: readonly WorldId[] = ['tenza', 'yaounde', 'dakar'];
/** Dakar is still being made: open on the admins' test page (/test) only. */
export const dakarOpen = (): boolean => typeof window !== 'undefined' && window.location?.pathname.replace(/\/+$/, '') === '/test';
export const openWorlds = (): WorldId[] => WORLDS.filter((w) => w !== 'dakar' || dakarOpen());
export interface Pose { x: number; z: number; heading: number }

/** The world a place belongs to. */
export const worldAt = (x: number, z: number): WorldId => (insideDakar(x, z, 2000) ? 'dakar' : insideYaounde(x, z, 2000) ? 'yaounde' : 'tenza');

/** On the right of the street nearest to (x, z), facing along it: where someone is put down in Yaoundé. */
export function ydePose(x: number, z: number): Pose {
  const st = ydeStreets(), n = ydeReady() ? ydeNearestStreet(x, z, 400, true) : null;
  if (!st || !n) return { x, z, heading: 0 };
  const off = Math.max(0.6, st.half[n.e] - 1);
  return { x: n.x - n.dz * off, z: n.z + n.dx * off, heading: Math.atan2(n.dx, n.dz) };
}
/** Where a player arrives in Yaoundé the first time: by the Poste Centrale. */
export const ydeArrival = (): Pose => ydePose(YDE_START.x, YDE_START.z);
/** The first place in Dakar: the Place de l'Indépendance. */
export const dakarArrival = (): Pose => ({ ...DKR_START });
/** The Urgences of the Hôpital Central; the Commissariat central's neighbourhood (the Hôtel de Police). */
export const ydeHospital = (): Pose => ydePose(YDE.x - 1179, YDE.z - 1093);
export const ydePolice = (): Pose => ydePose(YDE.x - 1835, YDE.z + 302);
export const dakarHospital = (): Pose => ({ x: DKR.x - 4700, z: DKR.z - 3000, heading: 0 });
export const dakarPolice = (): Pose => ({ x: DKR.x - 5100, z: DKR.z - 2700, heading: 0 });

// --- Yaoundé's weather ------------------------------------------------------------------------
/** Yaoundé's temperatures: never under 20 °C at night nor over 40 °C in the afternoon. */
export const YDE_TEMP_MIN = 20;
export const YDE_TEMP_MAX = 40;
export const DKR_TEMP_MIN = 20;
export const DKR_TEMP_MAX = 30;
/** The weathers of Yaoundé: a clear sky, rain or fog (never snow nor ice). */
export const YDE_WEATHERS: readonly WeatherType[] = ['clear', 'rain', 'fog'];
/** A day's temperatures in Yaoundé (°C): its middle and how far the afternoon is above it, drawn for each day of the game. */
const ydeDay = (day: number): [number, number] => {
  const d = Math.max(1, Math.floor(day)), h = hashSeed('yaounde');
  return [26 + 7 * draw(d * 211 + 0x9de, h), 4 + 3 * draw(d * 97 + 0x5e1, h)];
};
/**
 * The temperature in Yaoundé that day, at that hour, under that sky: warmest at
 * 15:00, coolest before dawn, a little cooler in the rain; always 20 … 40 °C.
 */
export function yaoundeTemp(day: number, hour: number, weather: WeatherType = 'clear'): number {
  const d = Math.max(1, Math.floor(day)), hr = Math.max(0, Math.min(24, hour));
  // (from the middle of one day to the middle of the next: no jump at midnight)
  const [a, b, k] = hr < 12 ? [Math.max(1, d - 1), d, 0.5 + hr / 24] : [d, d + 1, hr / 24 - 0.5];
  const [ma, sa] = ydeDay(a), [mb, sb] = ydeDay(b);
  const t = ma + (mb - ma) * k + (sa + (sb - sa) * k) * Math.cos(((hr - 15) / 12) * Math.PI) - (weather === 'rain' ? 3 : weather === 'fog' ? 1 : 0);
  return Math.max(YDE_TEMP_MIN, Math.min(YDE_TEMP_MAX, t));
}

const dakarDay = (day: number): [number, number] => {
  const d = Math.max(1, Math.floor(day)), h = hashSeed('dakar');
  return [25 + 2.5 * draw(d * 211 + 0x9de, h), 1.8 + 1.2 * draw(d * 97 + 0x5e1, h)];
};

export function dakarTemp(day: number, hour: number, weather: WeatherType = 'clear'): number {
  const d = Math.max(1, Math.floor(day)), hr = Math.max(0, Math.min(24, hour));
  const [a, b, k] = hr < 12 ? [Math.max(1, d - 1), d, 0.5 + hr / 24] : [d, d + 1, hr / 24 - 0.5];
  const [ma, sa] = dakarDay(a), [mb, sb] = dakarDay(b);
  const t = ma + (mb - ma) * k + (sa + (sb - sa) * k) * Math.cos(((hr - 15) / 12) * Math.PI) - (weather === 'rain' ? 2 : weather === 'fog' ? 1 : 0);
  return Math.max(DKR_TEMP_MIN, Math.min(DKR_TEMP_MAX, t));
}
/**
 * The sky over a world. In Yaoundé, only a clear sky, rain or fog: when TENZA
 * City has snow or ice, Yaoundé has its own weather of that half hour.
 */
export function skyOver(world: WorldId, weather: WeatherType, slot = weatherSlot()): WeatherType {
  if ((world !== 'yaounde' && world !== 'dakar') || YDE_WEATHERS.includes(weather)) return weather;
  return scheduledWeather(slot, 'yaounde');
}
