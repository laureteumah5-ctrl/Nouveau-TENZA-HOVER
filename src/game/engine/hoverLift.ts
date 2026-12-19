// Levitation by speed: every levitating board hovers low when slow and rises
// progressively as it speeds up (the player's, the city's and the mountain's
// riders). Boards on wheels and a board scraping the road are not concerned.

/** Share of the board's rated height at a standstill or walking pace. */
export const HOVER_LOW = 0.5;
/** Share of the rated height at full lift. */
export const HOVER_HIGH = 1.3;
/** Full lift at the board's top speed, or at this speed for faster boards. */
export const HOVER_FULL_KMH = 100;
/** Below this share of that speed the board stays low. */
const SLOW_SHARE = 0.06;

/** Multiplier of the rated hover height for `speed` (m/s) on a board whose top speed is `maxSpeed` (m/s). */
export function hoverLift(speed: number, maxSpeed: number): number {
  const ref = Math.max(1, Math.min(maxSpeed, HOVER_FULL_KMH / 3.6));
  const t = Math.min(1, Math.max(0, (Math.abs(speed) / ref - SLOW_SHARE) / (1 - SLOW_SHARE)));
  const eased = t * t * (3 - 2 * t);
  return HOVER_LOW + (HOVER_HIGH - HOVER_LOW) * eased;
}
