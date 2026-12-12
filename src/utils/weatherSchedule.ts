// Weather of the world: a new random weather every 30 min (on the clock:
// hh:00 and hh:30). Drawn from the time slot and the world, so every game in
// the same shared world gets the same weather at the same time — and a new
// host taking over carries on with the same draw.
import type { WeatherType } from '../types';

export const WEATHER_PERIOD_MS = 30 * 60 * 1000;

/** Number of the 30-min slot at this time. */
export const weatherSlot = (now = Date.now()) => Math.floor(now / WEATHER_PERIOD_MS);

/** Time (ms) until the next change. */
export const msToNextWeather = (now = Date.now()) => WEATHER_PERIOD_MS - (now % WEATHER_PERIOD_MS);

// Clear most of the time, then rain, then fog (snow: only on snow days, see nextWeather)
const WEIGHTS: [WeatherType, number][] = [['clear', 0.5], ['rain', 0.3], ['fog', 0.2]];

/** Hash of the world's name (the seed of its weather). */
function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Random number in [0, 1) that only depends on the slot and the world. */
function draw(slot: number, seedHash: number): number {
  let h = (seedHash ^ Math.imul(slot | 0, 0x9e3779b1) ^ Math.imul(Math.floor(slot / 4294967296), 0x85ebca6b)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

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

/** Snow can fall every third day of the game (day 3, 6, 9…), never on the others. */
export const isSnowDay = (day: number) => day >= 3 && day % 3 === 0;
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
 * may turn into a blizzard.
 */
export function nextWeather(slot: number, seed: string, current: WeatherType, day = 1): WeatherType {
  if (current === 'blizzard') return 'blizzard';
  if (isSnowDay(day)) {
    const r = draw(slot + 0x51f1, hashSeed(seed));
    if (!isSnowy(current) && r < SNOW_CHANCE) return snowfall(slot, seed);
    if (current === 'snow' && r < 0.25) return 'blizzard';
  }
  const w = scheduledWeather(slot, seed);
  return w !== current ? w : pick(draw(slot + 0x5bd1, hashSeed(seed)), current);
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
