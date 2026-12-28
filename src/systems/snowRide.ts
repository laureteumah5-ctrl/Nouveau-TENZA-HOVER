// Riding in the snow. The board presses on it: fresh snow gives way until it
// pushes back as hard as the board weighs, brakes the board that ploughs through
// it, and lets it plane on top once it is fast. What has been pressed stays
// pressed: a second pass on the same line sinks less and is faster, until the
// falling snow has filled the track again.
// Adapted from the ball of wobble-fx/snow (MIT, © 2026 dxu, docs/licences/wobble-fx.txt).
// On a dry road none of this does anything (the autopilots' physics is unchanged).

import { hoverExposure } from './Grime';

/** Deepest fresh snow (m): once the ground is white, and what a long fall or a blizzard piles on top. */
const WHITE_M = 0.09;
const PILED_M = 0.21;
/** Most of the top speed that deep fresh snow takes. */
export const MOST_SNOW_DRAG = 0.22;
/** Speed (m/s) at which the board planes on the snow. */
const PLANING = 14;
const GRAVITY = 9.8;
const CELL = 0.5;
/** Pressed cells remembered (about 1 km of track). */
const REMEMBERED = 2400;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Depth (m) of the snow lying: `cover` whitens the ground (0..1), `deep` piles up on it (0..1). */
export const snowDepthM = (cover: number, deep: number): number => WHITE_M * clamp01(cover) + PILED_M * clamp01(deep);

/** Share of the snow under it that a board still presses at rest: wheels cut through it, a high cushion spreads its weight. */
export const pressShare = (wheeled: boolean, hoverCm: number): number => (wheeled ? 0.82 : Math.max(0.2, Math.min(0.6, 0.62 - 0.014 * hoverCm)));

export interface SnowRideInput {
  x: number;
  z: number;
  speed: number;
  /** Fresh snow here (m). */
  depth: number;
  wheeled: boolean;
  hoverCm: number;
  /** Snow falling (0..1) and wind (m/s): they fill the tracks. */
  falling: number;
  wind: number;
  /** In the air: nothing presses. */
  airborne: boolean;
}

export interface SnowRideState {
  /** Share of the top speed lost (0..MOST_SNOW_DRAG). */
  drag: number;
  /** How deep the board has sunk (m). */
  sink: number;
  /** Fresh snow left under it (0: an old track, 1: untouched). */
  fresh: number;
  /** How far the snow holds the board up above its usual height (m; it drops into the tracks). */
  lift: number;
}

export class SnowRide {
  sink = 0;
  private sinkV = 0;
  /** Cell → [how pressed, when] ; the oldest first. */
  private pressed = new Map<number, { p: number; t: number }>();
  private t = 0;
  /** The cell under the board now, how pressed it was when it came on it, and what it will leave there. */
  private on: { k: number; x: number; z: number; was: number; leaves: number } | null = null;

  private key(x: number, z: number) {
    return Math.floor(x / CELL) * 1e6 + Math.floor(z / CELL);
  }

  /** How pressed the snow is at a point (0 fresh … 1 packed). */
  pressedAt(x: number, z: number): number {
    return this.pressed.get(this.key(x, z))?.p ?? 0;
  }

  /** Remembers a track pressed there (the player's, and what else rolls by). */
  press(x: number, z: number, how: number) {
    const k = this.key(x, z);
    if (!(how > 0)) return;
    const had = this.pressed.get(k)?.p ?? 0;
    if (how <= had) return;
    this.pressed.delete(k);
    this.pressed.set(k, { p: clamp01(how), t: this.t });
    if (this.pressed.size > REMEMBERED) this.pressed.delete(this.pressed.keys().next().value!);
  }

  get remembered() {
    return this.pressed.size;
  }

  step(dt: number, o: SnowRideInput): SnowRideState {
    this.t += dt;
    if (o.depth < 0.004) {
      this.sink = this.sinkV = 0;
      if (this.pressed.size) this.pressed.clear();
      this.on = null;
      return { drag: 0, sink: 0, fresh: 0, lift: 0 };
    }
    // (the falling snow and the wind fill the tracks: a few minutes, faster in a storm)
    const fill = dt * (0.004 * clamp01(o.falling) + 0.0009 * Math.max(0, o.wind - 3));
    if (fill > 0) for (const [k, c] of this.pressed) if ((c.p -= fill) <= 0.02) this.pressed.delete(k);
    // (what it presses counts from its next pass: it does not ride on its own track of now)
    const k = this.key(o.x, o.z);
    if (this.on?.k !== k) {
      if (this.on) this.press(this.on.x, this.on.z, this.on.leaves);
      this.on = { k, x: o.x, z: o.z, was: this.pressedAt(o.x, o.z), leaves: 0 };
    }
    const pressed = this.on.was, fresh = 1 - pressed;
    // the faster, the more it planes on top
    const plane = 1 / (1 + (o.speed / PLANING) ** 2);
    const rest = Math.max(0.002, o.depth * pressShare(o.wheeled, o.hoverCm) * (0.35 + 0.65 * plane) * (0.3 + 0.7 * fresh));
    // the snow pushes back as the square of how deep the board is in it
    for (let left = Math.min(dt, 0.25); left > 0; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120);
      const push = o.airborne ? 0 : GRAVITY - GRAVITY * Math.min(9, (this.sink / rest) ** 2);
      this.sinkV += ((o.airborne ? -4 * this.sink : push) - 14 * this.sinkV) * h;
      this.sink = Math.max(0, this.sink + this.sinkV * h);
      if (this.sink === 0 && this.sinkV < 0) this.sinkV = 0;
    }
    this.sink = Math.min(this.sink, o.depth);
    // (a board that floats clear of the ground leaves its mark, but nothing holds it back)
    const drag = o.airborne ? 0 : Math.min(MOST_SNOW_DRAG, this.sink * (0.25 + 1.55 * fresh)) * (o.wheeled ? 1 : hoverExposure(o.hoverCm));
    // (the cushion rests on the snow it has not pressed down)
    const lift = o.wheeled || o.airborne ? 0 : Math.max(0, o.depth * (0.25 + 0.75 * fresh) - this.sink) * 0.45;
    if (!o.airborne) this.on.leaves = Math.min(1, 0.45 + pressed * 0.5 + 0.35 * (o.wheeled ? 1 : 1 - o.hoverCm / 60));
    return { drag, sink: this.sink, fresh, lift };
  }
}
