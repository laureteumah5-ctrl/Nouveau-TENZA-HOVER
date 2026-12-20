// How loud the hoverboard's music is at a distance (the Web Audio panner's
// inverse model, also used for the players it cannot go through).
/** The board's music: full up to REF m, then inverse distance (the panner's model), no quieter past MAX m. */
export const MUSIC_REF_M = 8;
export const MUSIC_MAX_M = 400;
export const MUSIC_ROLLOFF = 1.1;
export function distanceGain(d: number): number {
  const x = Math.min(Math.max(d, MUSIC_REF_M), MUSIC_MAX_M);
  return MUSIC_REF_M / (MUSIC_REF_M + MUSIC_ROLLOFF * (x - MUSIC_REF_M));
}

