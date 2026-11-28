// Snow and dirt on a hoverboard (pure rules: the engine, the save, the wash
// stations and the tests use them), and how slippery the ground is.
//
// Snow: it settles on the board while it snows (faster when the board is
// parked or slow: riding fast blows some off), and the spray of a snowy road
// throws more on it; it melts slowly once the snow has stopped (quickly
// indoors). Dirt: the muddy patches of the mountain road and its gravel
// throw earth on the board; only a wash takes it off (a little rain helps).
// Both show on the board (BoardMesh), and the snow makes it a little heavier
// and less sure-footed.

export interface Grime {
  /** 0 clean … 1 covered. */
  snow: number;
  dirt: number;
}
export const CLEAN: Grime = { snow: 0, dirt: 0 };

export interface GrimeEnv {
  /** Snow falling now (0 … 1) and lying on the ground (0 … 1). */
  snowFalling: number;
  snowCover: number;
  /** Rain now (0 … 1). */
  rain: number;
  /** Under the board: packed snow on the road (0 … 1), mud (0 … 1), gravel. */
  roadSnow: number;
  mud: number;
  gravel: boolean;
  speedKmh: number;
  /** Indoors (a TENZA Store): the snow melts fast. */
  indoors: boolean;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** The grime after dt seconds. */
export function grimeStep(g: Grime, dt: number, e: GrimeEnv): Grime {
  const v = Math.abs(e.speedKmh);
  // what the board throws up: nothing standing still, full from 25 km/h
  const spray = Math.min(1, v / 25);
  // falling snow settles: 2.5 min to cover a parked board, half as fast riding fast (blown off)
  const settle = e.indoors ? 0 : e.snowFalling * (1 - 0.5 * Math.min(1, v / 40)) / 150;
  const thrown = (e.roadSnow / 90 + e.snowCover * 0.4 / 240) * spray;
  let snow = g.snow + (settle + thrown) * dt;
  const snowing = e.snowFalling > 0.05 || e.roadSnow > 0.1;
  if (e.indoors) snow -= dt / 90;
  else if (!snowing) snow -= dt / (e.snowCover > 0.3 ? 1200 : 600);
  let dirt = g.dirt + (e.mud / 45 + (e.gravel ? 1 / 500 : 0)) * spray * dt;
  if (e.rain > 0.3 && e.mud === 0) dirt -= (e.rain * dt) / 2400;
  return { snow: clamp01(snow), dirt: clamp01(dirt) };
}

/** A wash: everything off. */
export const washed = (): Grime => ({ snow: 0, dirt: 0 });

/**
 * How well the board holds the ground (1 dry tarmac … ~0.5 packed snow):
 * the snow lying on the ground (`snowCover`), the packed snow of the
 * mountain road, its gravel and mud, the rain; a board under snow holds a
 * little less (its pads are iced up). `wheeled`: the boards on wheels feel
 * it fully; the hovering ones less, the more so the higher they float
 * (`hoverCm`, see hoverExposure).
 */
export function groundGrip(o: { snowCover: number; roadSnow: number; mud: number; gravel: boolean; wet: number; boardSnow?: number; wheeled?: boolean; hoverCm?: number }): number {
  let mu = 1;
  mu = Math.min(mu, 1 - 0.38 * o.snowCover);
  mu = Math.min(mu, 1 - 0.46 * o.roadSnow);
  if (o.gravel) mu = Math.min(mu, 0.8);
  mu = Math.min(mu, 1 - 0.3 * o.mud);
  mu *= 1 - 0.18 * o.wet;
  mu *= 1 - 0.08 * (o.boardSnow ?? 0);
  if (!o.wheeled) mu = 1 - (1 - mu) * hoverExposure(o.hoverCm);
  return Math.max(0.35, mu);
}

/**
 * How much a hovering board feels the ground under it (0 … 1), from how high
 * it floats (cm): the lower the board, the closer its field to the snow and
 * the mud, the more grip it loses (5 cm: all of it; 70 cm and up: 40 %).
 */
export function hoverExposure(hoverCm = 30): number {
  const k = Math.max(0, Math.min(1, (hoverCm - 5) / 65));
  return 1 - 0.6 * k;
}

/** What the grime does to the ride: the snow's weight (kg) and the drag of the dirt (share of top speed lost). */
export function grimeLoad(g: Grime): { extraKg: number; drag: number } {
  return { extraKg: g.snow * 6, drag: g.dirt * 0.04 + g.snow * 0.03 };
}
