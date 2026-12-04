// TENZA NEW YEAR 2027 — LIMITED EDITION (pure rules, no three.js).
//
// A premium board on four wheels made for the New Year 2027: black carbon,
// gold, blue and champagne LEDs, golden fireworks (the designer's model:
// public/models/tenza-new-year-2027.glb). Sold in the TENZA Stores for
// 2 027 $ until the end of the New Year celebrations (6 January 2027); after
// that it can only be had at the summit of the Mont Givré, for 200 000 $.
import { MT_FLANK, MT_PLATEAU, MT_TOP } from './mountain';

/** Id of the board in HOVERBOARD_MODELS. */
export const NY_ID = 18;
/** Price in the TENZA Stores while the edition is on sale ($, before tax as every board). */
export const NY_PRICE = 2027;
/** Price at the summit of the Mont Givré, once the edition is over ($, all included). */
export const NY_SUMMIT_PRICE = 200_000;
/** The edition is on sale in the stores until this moment (local time): the end of 6 January 2027. */
export const NY_END = new Date(2027, 0, 7, 0, 0, 0);

/** On sale in the TENZA Stores now? */
export const nyOnSale = (now: Date = new Date()): boolean => now.getTime() < NY_END.getTime();

/**
 * Where the board is sold at the summit (world): a lit stand on the plateau,
 * across from the chalet, its board turning on a pedestal. `heading`: the way
 * its sign faces (towards the middle of the plateau).
 */
export const NY_SUMMIT_STAND = (() => {
  const u = MT_FLANK.u, n = MT_FLANK.n;
  const x = MT_PLATEAU.x + u.x * 10 + n.x * 24, z = MT_PLATEAU.z + u.z * 10 + n.z * 24;
  return { x, z, y: MT_TOP, heading: Math.atan2(MT_PLATEAU.x - x, MT_PLATEAU.z - z) };
})();
/** How near the stand the rider must be to buy (m). */
export const NY_STAND_REACH = 5;
export const nearSummitStand = (x: number, z: number) => Math.hypot(x - NY_SUMMIT_STAND.x, z - NY_SUMMIT_STAND.z) <= NY_STAND_REACH;

/** The designer's model is drawn this much larger in the game (a bigger, more present board). */
export const NY_SCALE = 1.4;
/**
 * Height of the board's origin above the ground (its deck 7 cm above the
 * origin, as on every board): in the file the deck's top is 20 cm up and the
 * wheels reach 1.2 cm below its origin, both scaled by NY_SCALE.
 */
export const NY_HEIGHT = (0.2 + 0.012) * NY_SCALE - 0.07;

/** The celebration (first time the board is equipped, or bought at the summit): how long it lasts (s). */
export const NY_CELEBRATION = 3.6;
