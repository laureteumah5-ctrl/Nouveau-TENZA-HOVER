// Weather of the world: a new random weather every 30 min (on the clock:
// hh:00 and hh:30). Drawn from the time slot and the world, so every game in
// the same shared world gets the same weather at the same time — and a new
// host taking over carries on with the same draw.
import type { WeatherType } from '../types';
import { isSnowDay, naturalTemp, skyTemp } from '../systems/Climate';
import { draw, hashSeed } from './seeded';

export const WEATHER_PERIOD_MS = 30 * 60 * 1000;

/** Number of the 30-min slot at this time. */
export const weatherSlot = (now = Date.now()) => Math.floor(now / WEATHER_PERIOD_MS);

/** Time (ms) until the next change. */
export const msToNextWeather = (now = Date.now()) => WEATHER_PERIOD_MS - (now % WEATHER_PERIOD_MS);

// Clear most of the time, then rain, then fog (snow: only on snow days, see nextWeather)
const WEIGHTS: [WeatherType, number][] = [['clear', 0.5], ['rain', 0.3], ['fog', 0.2]];

function pick(r: number, exclude: WeatherType | null): WeatherType {
  const list = WEIGHTS.filter(([w]) => w !== exclude);
  const total = list.reduce((n, [, p]) => n + p, 0);
  let x = r * total;
  for (const [w, p] of list) {
    if (x < p) return w;
    x -= p;
  }
  return list[list.length - 1][0];
}

// The weathers follow one another from a fixed start (1 Jan 2026), each one
// drawn among those different from the one before: the same chain for every
// game of the world, and it really changes every 30 min. Kept per world.
const EPOCH_SLOT = weatherSlot(Date.UTC(2026, 0, 1));
const chains = new Map<string, { hash: number; list: WeatherType[] }>();

/** Weather of a 30-min slot in a world (never the same as the slot before). */
export function scheduledWeather(slot: number, seed: string): WeatherType {
  let c = chains.get(seed);
  if (!c) {
    if (chains.size > 16) chains.clear();
    const hash = hashSeed(seed);
    c = { hash, list: [pick(draw(EPOCH_SLOT, hash), null)] };
    chains.set(seed, c);
  }
  // (a clock set before 2026, or decades ahead: drawn on its own)
  if (slot < EPOCH_SLOT || slot - EPOCH_SLOT > 400_000) return pick(draw(slot, c.hash), null);
  while (EPOCH_SLOT + c.list.length <= slot) {
    const k = EPOCH_SLOT + c.list.length;
    c.list.push(pick(draw(k, c.hash), c.list[c.list.length - 1]));
  }
  return c.list[slot - EPOCH_SLOT];
}

// Snow can fall every third day of the game (day 3, 6, 9…), never on the others.
export { isSnowDay };
/** On a snow day: chances that a change of weather brings snow, and that it snows from the morning. */
export const SNOW_CHANCE = 0.55;
/** Share of those snowfalls that are a blizzard (heavy snow on a strong wind: the snowplows go out). */
export const BLIZZARD_SHARE = 0.3;
/** A blizzard lasts a whole day: 24 hours of the game from when it began. */
export const BLIZZARD_HOURS = 24;
/** Hours of the game since day 1, 0:00 (the clock of the blizzard). */
export const gameHour = (day: number, hour: number) => (Math.max(1, day) - 1) * 24 + hour;
/** Is the blizzard that began at `since` (game hour) over, on that day at that hour? */
export const blizzardOver = (since: number, day: number, hour: number) => gameHour(day, hour) - since >= BLIZZARD_HOURS;
/** The sky once a blizzard is over: snow if it is still a snow day, else clear. */
export const afterBlizzard = (day: number): WeatherType => (isSnowDay(day) ? 'snow' : 'clear');
/** Below zero, the share of the rains that fall as freezing rain. */
export const FREEZING_SHARE = 0.65;
/** Snow or a blizzard. */
export const isSnowy = (w: WeatherType | string) => w === 'snow' || w === 'blizzard';

/** The snowfall drawn for this number: a blizzard now and then, else snow. */
const snowfall = (n: number, seed: string): WeatherType => (draw(n + 0xb112, hashSeed(seed)) < BLIZZARD_SHARE ? 'blizzard' : 'snow');

/**
 * The weather to switch to at a new slot: the world's draw, or, when the sky
 * already shows it (weather set by hand, a save from another time…), another
 * one drawn the same way — the weather changes every time, but a blizzard,
 * which lasts its whole day (see blizzardOver). `day`: the day of the game;
 * on a snow day the change may bring snow or a blizzard instead, and snow
 * may turn into a blizzard. A rain drawn while it is below zero (`hour`: the
 * hour of that day) is mostly a freezing rain.
 */
export function nextWeather(slot: number, seed: string, current: WeatherType, day = 1, hour = 12): WeatherType {
  if (current === 'blizzard') return 'blizzard';
  if (isSnowDay(day)) {
    const r = draw(slot + 0x51f1, hashSeed(seed));
    if (!isSnowy(current) && r < SNOW_CHANCE) return snowfall(slot, seed);
    if (current === 'snow' && r < 0.25) return 'blizzard';
  }
  // (from one kind of rain to the other is no change of weather)
  const same = current === 'freezing' ? 'rain' : current;
  let w = scheduledWeather(slot, seed);
  if (w === same) w = pick(draw(slot + 0x5bd1, hashSeed(seed)), same);
  return w === 'rain' && naturalTemp(day, hour, seed) < 0 && draw(slot + 0x1cee, hashSeed(seed)) < FREEZING_SHARE ? 'freezing' : w;
}

/**
 * The weather as a new day of the game begins: snow (or a blizzard) on some
 * snow days (the same for every game of the world), and it stops when a snow
 * day is over. null: the sky stays as it is.
 */
export function weatherAtDawn(day: number, seed: string, current: WeatherType): WeatherType | null {
  if (current === 'blizzard') return null; // (it lasts its 24 hours, see blizzardOver)
  if (isSnowDay(day)) return !isSnowy(current) && draw(day * 7919, hashSeed(seed)) < SNOW_CHANCE ? snowfall(day * 7919, seed) : null;
  return isSnowy(current) ? 'clear' : null;
}

/** One hour of the game, in real time (ms). */
export const GAME_HOUR_MS = 50_000;
export interface HourAhead { day: number; hour: number; weather: WeatherType; temp: number; /** Its weather slot (weatherSlot). */ slot: number }
/**
 * What the coming hours of the game should be: the weather changes on the
 * clock's half hours (`auto`), at dawn on snow days, and a blizzard ends after
 * its day. (Anyone may still change the weather by hand before.)
 */
export function forecast(o: { day: number; hour: number; weather: WeatherType; since?: number; seed: string; hours: number; auto: boolean; now?: number }): HourAhead[] {
  const now = o.now ?? Date.now(), out: HourAhead[] = [];
  let { day, weather } = o, slot = weatherSlot(now), since = o.since ?? gameHour(o.day, o.hour);
  for (let i = 1; i <= o.hours; i++) {
    const at = Math.floor(o.hour) + i, d = o.day + Math.floor(at / 24), hour = at % 24;
    const was = weather;
    if (d !== day) {
      day = d;
      if (o.auto || isSnowy(weather)) weather = weatherAtDawn(day, o.seed, weather) ?? weather;
    }
    const s = weatherSlot(now + (at - o.hour) * GAME_HOUR_MS);
    if (s !== slot) {
      slot = s;
      if (o.auto) weather = nextWeather(s, o.seed, weather, day, hour);
    }
    if (weather === 'blizzard' && was !== 'blizzard') since = gameHour(day, hour);
    if (weather === 'blizzard' && blizzardOver(since, day, hour)) weather = afterBlizzard(day);
    out.push({ day, hour, weather, temp: skyTemp(naturalTemp(day, hour, o.seed), weather), slot });
  }
  return out;
}
