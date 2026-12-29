// The temperature and what it does (pure rules, tested by scripts/test-climate.ts):
//  - each day of the game has its own (drawn from the world: the same for every
//    player of it), it moves by a few degrees every hour, colder at night;
//    never above 15 °C nor below −20 °C;
//  - the water the rain left on the roads turns to ice in the cold (nothing above
//    −1 °C, half a minute at −10 °C), so does the slush, and very cold snow is
//    packed into ice; it melts above zero. The ice lies in sheets (iceAt, the same
//    ones as on the picture: SnowLayer);
//  - freezing rain (the weather 'freezing') glazes everything it touches: the
//    roads, the cars, the boards. A parked board ends up stuck in the ice, its fans
//    blocked: the ice has to be broken before it starts;
//  - the wind of the speed makes it colder still: riding fast in it, one gets cold,
//    shivers, then loses health; it comes back once warmed up.
import type { WeatherType } from '../types';
import { draw, hashSeed } from '../utils/seeded';

export const TEMP_MAX = 15;
export const TEMP_MIN = -20;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

// --- The temperature of the day and the hour -------------------------------------------------

/** Every third day of the game it may snow (day 3, 6, 9…). */
export const isSnowDay = (day: number) => day >= 3 && day % 3 === 0;

/** The middle of a day's temperatures (°C). The first day is mild: one learns to ride before it freezes. */
export function dayTemp(day: number, seed: string): number {
  if (day <= 1) return 8;
  const r = draw(day * 131 + 0x7e3, hashSeed(seed));
  return isSnowDay(day) ? -15 + 12 * r : -12 + 24 * r;
}

/** A few degrees more or less, drawn for each hour. */
const hourTemp = (day: number, hour: number, h: number) => (draw(day * 24 + hour + 0x3a51, h) - 0.5) * 4;

/** The temperature the season gives at that day and hour (0 … 24), whatever falls from the sky. */
export function naturalTemp(day: number, hour: number, seed: string): number {
  const d = Math.max(1, Math.floor(day)), h = clamp(hour, 0, 24), hash = hashSeed(seed);
  // (from the middle of one day to the middle of the next)
  const [a, b, k] = h < 12 ? [Math.max(1, d - 1), d, 0.5 + h / 24] : [d, d + 1, h / 24 - 0.5];
  const mean = dayTemp(a, seed) + (dayTemp(b, seed) - dayTemp(a, seed)) * k;
  const at = Math.floor(h), f = h - at;
  const wobble = hourTemp(d, at, hash) * (1 - f) + (at + 1 < 24 ? hourTemp(d, at + 1, hash) : hourTemp(d + 1, 0, hash)) * f;
  // (warmest at 15:00, coldest twelve hours later)
  return clamp(mean + 3 * Math.cos(((h - 15) / 12) * Math.PI) + wobble, TEMP_MIN, TEMP_MAX);
}

/** The temperature under this sky: rain only falls above zero, snow below it; freezing rain just under. */
export function skyTemp(natural: number, weather: WeatherType): number {
  switch (weather) {
    case 'rain': return Math.max(natural, 1);
    case 'freezing': return clamp(natural, -7, -1);
    case 'snow': return Math.min(natural, -1);
    case 'blizzard': return Math.min(natural, -8);
    default: return natural;
  }
}

/** The air after dt seconds: it follows the sky in about a minute. */
export function airStep(air: number, target: number, dt: number): number {
  const d = target - air, most = 0.35 * dt;
  return air + clamp(d * Math.min(1, dt / 20), -most, most);
}

// --- Ice on the roads ------------------------------------------------------------------------

export interface RoadIce {
  /** How much of the roads is under ice (0 … 1). */
  ice: number;
  /** The film of water lying on them (0 … 1): what freezes. */
  damp: number;
}
export const DRY_ROAD: RoadIce = { ice: 0, damp: 0 };

/** How fast water freezes (0 … 1): not at all above −1 °C, fully from −10 °C. */
export const frostOf = (temp: number) => clamp01((-temp - 1) / 9);

export interface RoadIceEnv {
  temp: number;
  /** Rain falling, freezing rain falling (0 … 1). */
  rain: number;
  freezing: number;
  snowCover: number;
  slush: number;
  /** Snowplows at work nearby: they salt the roads. */
  plows: number;
}

export function roadIceStep(r: RoadIce, dt: number, e: RoadIceEnv): RoadIce {
  const frost = frostOf(e.temp), thaw = clamp01(e.temp / 8);
  let { ice, damp } = r;
  // the water: left by the rain and by the snow that melts; it dries slowly, the slower the colder
  if (e.rain > 0.1 && e.freezing < 0.1) damp = Math.min(1, damp + (dt * e.rain) / 20);
  else damp = Math.max(0, damp - dt / (e.temp > 0 ? 240 : 900));
  if (e.temp > 0 && e.snowCover > 0.05) damp = Math.max(damp, Math.min(0.7, damp + dt / 60));
  // it freezes: half a minute at −10 °C, minutes just under zero
  const froze = Math.min(damp, (dt * frost) / 30);
  damp -= froze;
  ice = Math.min(1, ice + froze);
  // the snow: its slush sets hard, very cold it is polished by the tyres
  const packed = e.snowCover * clamp01(1.1 * e.slush + 0.55 * clamp01((-e.temp - 6) / 6));
  if (ice < packed) ice = Math.min(packed, ice + (dt * frost) / 80);
  // freezing rain: a sheet of ice in under a minute
  ice = Math.min(1, ice + (dt * e.freezing) / 45);
  // it melts above zero; worn by the traffic, melted by the plows' salt
  if (e.temp > 0) {
    const gone = Math.min(ice, (dt * (0.15 + thaw)) / 45);
    ice -= gone;
    damp = Math.min(1, damp + gone * 0.6);
  }
  ice = Math.max(0, ice - (e.freezing > 0.1 ? 0 : dt * (1 / 900 + (e.plows > 0 ? 0.004 * (e.temp > -14 ? 1 : 0.3) : 0))));
  return { ice, damp };
}

// The sheets of ice: a pattern that repeats every ICE_TILE m, the same for the
// picture (a small texture) and for what slides on it. Its values are spread evenly:
// `ice` of the ground is covered when ice × 100 % of the roads are.
export const ICE_TILE = 96;
export const ICE_N = 128;
let pattern: Uint8Array | null = null;
export function icePattern(): Uint8Array {
  if (pattern) return pattern;
  const n = ICE_N, v = new Float32Array(n * n);
  // (smooth noise on grids that close on themselves)
  for (const [cells, k, s] of [[10, 0.6, 1], [24, 0.3, 2], [52, 0.1, 3]] as const) {
    const g = (x: number, y: number) => draw(((y + cells) % cells) * cells + ((x + cells) % cells) + s * 7919, 0x1ce);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = (i / n) * cells, y = (j / n) * cells, x0 = Math.floor(x), y0 = Math.floor(y);
        const fx = x - x0, fy = y - y0, a = fx * fx * (3 - 2 * fx), b = fy * fy * (3 - 2 * fy);
        v[j * n + i] += k * ((g(x0, y0) * (1 - a) + g(x0 + 1, y0) * a) * (1 - b) + (g(x0, y0 + 1) * (1 - a) + g(x0 + 1, y0 + 1) * a) * b);
      }
    }
  }
  const order = Array.from(v.keys()).sort((a, b) => v[a] - v[b]);
  pattern = new Uint8Array(n * n);
  order.forEach((at, rank) => { pattern![at] = Math.round((rank / (n * n - 1)) * 255); });
  return pattern;
}

/** The pattern at a point (0 … 1), between its cells as a graphics card reads them. */
export function icePatternAt(x: number, z: number): number {
  const p = icePattern(), n = ICE_N;
  const u = (x / ICE_TILE) * n - 0.5, w = (z / ICE_TILE) * n - 0.5, i = Math.floor(u), j = Math.floor(w), a = u - i, b = w - j;
  const at = (q: number, r: number) => p[(((r % n) + n) % n) * n + (((q % n) + n) % n)] / 255;
  return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
}

/** How soft the edge of a sheet is (in the pattern's scale). */
export const ICE_EDGE = 0.1;
/** How icy it is at a point (0 … 1) when `ice` of the roads are under it. */
export function iceAt(ice: number, x: number, z: number): number {
  if (ice <= 0.02) return 0;
  const t = 1 - ice * (1 + ICE_EDGE);
  return clamp01((icePatternAt(x, z) - t) / ICE_EDGE);
}

/** The iciest one may meet on roads with that much ice (0 … 1). */
export const iceWorst = (ice: number): number => (ice <= 0.02 ? 0 : clamp01((ice * (1 + ICE_EDGE)) / ICE_EDGE));

/** How the roads are, in a word (the weather app, the HUD). */
export type RoadState = 'dry' | 'wet' | 'snow' | 'ice';
export const roadState = (o: { ice: number; snow: number; water: number; wet: number }): RoadState =>
  o.ice > 0.25 ? 'ice' : o.snow > 0.25 ? 'snow' : o.water > 0.2 || o.wet > 0.4 ? 'wet' : 'dry';

// --- Ponds, pools, fountains -------------------------------------------------------------------

/** From this much ice, the water carries whoever goes on it. */
export const WATER_BEARS = 0.6;
/** The ice on still water after dt seconds: it takes about two minutes at −10 °C, starts at −4 °C, melts above zero. */
export function waterIceStep(ice: number, dt: number, temp: number): number {
  if (temp > 0) return Math.max(0, ice - (dt * (0.2 + temp / 8)) / 90);
  return Math.min(1, ice + (dt * clamp01((-temp - 3) / 7)) / 110);
}

// --- Ice on the boards and the vehicles --------------------------------------------------------

/** From this much ice on it, a board is stuck: its fans no longer turn. */
export const BOARD_STUCK = 0.5;
/** What one blow takes off (below BOARD_STUCK the rest falls off by itself). */
export const ICE_BLOW = 0.15;
/** Left outside, the ice goes on: layer on layer (1 = one layer), each one that many seconds of a full freezing rain. */
export const ICE_LAYERS = 4;
export const LAYER_SEC = 100;
/** A board ridden never has more than this: its fans throw the ice off. */
export const RIDDEN_ICE = 0.28;

export interface BoardIceEnv {
  freezing: number;
  temp: number;
  /** Under a roof, or in the metro. */
  sheltered: boolean;
  /** Ridden: its fans turn, and their warmth keeps them free. */
  running: boolean;
}
export function boardIceStep(ice: number, dt: number, e: BoardIceEnv): number {
  if (e.freezing > 0.1 && !e.sheltered) {
    const most = e.running ? RIDDEN_ICE : ICE_LAYERS;
    if (ice < most) return Math.min(most, ice + (dt * e.freezing) / (e.running ? 120 : ice < 1 ? 70 : LAYER_SEC));
    return e.running ? Math.max(most, ice - dt / 20) : ice;
  }
  const warm = e.sheltered ? 0.5 : e.temp > 0 ? 0.2 + e.temp / 15 : 0;
  return Math.max(0, ice - dt * (warm / 40 + (e.running ? 1 / 120 : 0)));
}
/** The blows still needed to free a board: 4 for one layer, 24 for the thickest ice. */
export const blowsLeft = (ice: number) => (ice < BOARD_STUCK ? 0 : Math.floor((ice - BOARD_STUCK) / ICE_BLOW + 1e-6) + 1);
/** How many layers of ice are on it. */
export const iceLayers = (ice: number) => Math.ceil(ice - 1e-6);
/** Called from afar, how long it takes to warm itself free (s). */
export const DEFROST_SEC = 22;
export const defrostTime = (ice: number) => Math.max(5, Math.round((ice * DEFROST_SEC) / 5) * 5);
/** After a blow. */
export const strikeIce = (ice: number) => { const left = ice - ICE_BLOW; return left < BOARD_STUCK - 1e-6 ? 0 : left; };

/** The film of ice on what stands outside (cars, lamps): 0 … 1. */
export const glazeStep = (glaze: number, dt: number, freezing: number, temp: number): number =>
  freezing > 0.1 ? Math.min(1, glaze + (dt * freezing) / 60) : Math.max(0, glaze - dt * (temp > 0 ? (0.2 + temp / 8) / 40 : 1 / 600));

// --- The cold on the rider -----------------------------------------------------------------------

/** The temperature felt (°C) with the wind of the speed (Environment Canada's formula, from 5 km/h and under 10 °C). */
export function feltTemp(temp: number, windKmh: number): number {
  if (temp > 10 || windKmh < 5) return temp;
  const v = Math.min(windKmh, 160) ** 0.16;
  return Math.min(temp, 13.12 + 0.6215 * temp - 11.37 * v + 0.3965 * temp * v);
}

export interface Chill {
  /** How cold the rider is: 0 warm … 1 frozen. */
  cold: number;
  /** Health lost to the cold (%), that warmth gives back. */
  lost: number;
}
export const WARM: Chill = { cold: 0, lost: 0 };
/** One gets cold under this felt temperature (gloves and a visor push it down). */
export const COLD_BELOW = -12;
/** Shivering from this cold; losing health from that one. */
export const SHIVER_FROM = 0.35;
export const HURT_FROM = 0.75;
/** Slower than this (km/h), or on foot, only a bitter cold (this far under the limit, °C) takes health, half as fast. */
export const COLD_SPEED = 20;
export const BITTER = 5;
/** Dying of cold: told once health is this low (%). At 0: dead, the hospital. */
export const FREEZING_AT = 25;

/** How warm the gear keeps (°C the limit is pushed down): gloves, visors, by rarity (accessories 8 … 13; 17: the Supporter's visor). */
export function gearWarmth(ids: readonly number[] | undefined): number {
  let hands = 0, head = 0;
  for (const id of ids ?? []) {
    if (id >= 11 && id <= 13) hands = Math.max(hands, 2 + (id - 11) * 1.5);
    else if (id >= 8 && id <= 10) head = Math.max(head, 1.5 + (id - 8));
    else if (id === 17) head = Math.max(head, 3.5);
  }
  return hands + head;
}

export interface ColdEnv {
  felt: number;
  speedKmh: number;
  sheltered: boolean;
  /** See gearWarmth. */
  warmth: number;
  health: number;
}
/** The rider after dt seconds, and what it does to their health (%, negative: lost). */
export function coldStep(c: Chill, dt: number, e: ColdEnv): { chill: Chill; health: number } {
  const under = COLD_BELOW - e.warmth - e.felt, fast = e.speedKmh > COLD_SPEED;
  let { cold, lost } = c;
  const hurts = fast || under > BITTER, most = hurts ? 1 : 0.6;
  if (e.sheltered) cold = Math.max(0, cold - dt / 20);
  else if (under > 0 && cold < most) cold = Math.min(most, cold + (dt * Math.min(1, 0.2 + under / 25)) / 75);
  else if (under <= 0 || cold > most) cold = Math.max(under > 0 ? most : 0, cold - dt / 45);
  let health = 0;
  if (cold > HURT_FROM && hurts && !e.sheltered && e.health > 0) {
    health = -Math.min(e.health, dt * (fast ? 1 : 0.5) * (0.06 + 0.16 * clamp01((cold - HURT_FROM) / (1 - HURT_FROM))));
    lost -= health;
  } else if (cold < 0.3 && lost > 0) {
    health = Math.min(lost, dt * 0.35);
    lost -= health;
  }
  return { chill: { cold, lost }, health };
}
/** How much one shivers (0 … 1). */
export const shiverOf = (cold: number) => clamp01((cold - SHIVER_FROM) / 0.4);
