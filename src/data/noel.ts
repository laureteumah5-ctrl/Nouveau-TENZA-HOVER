// TENZA NOËL 2026: the designer's flying Christmas hoverboard (Blender:
// build_tenza_noel_2026.py → public/models/tenza-noel-2026.glb, its "TM"
// textures: engraved snowflakes plus Christmas motifs — fir and holly
// sprigs, gold stars, baubles, a gold gift-ribbon line, mini garlands, candy
// canes). Full size: 1.80 × 0.60 m, 0.12 m thick; two lift fans underneath.

import { HOLIDAY_END } from './newYear';

/** Id of the board in HOVERBOARD_MODELS. */
export const NOEL_ID = 19;

/**
 * When it is sold: from the week of Christmas (Monday 21 December 2026) at
 * its price (2 026 $) in the TENZA Stores; from 1 January 2027 at
 * NOEL_LATE_PRICE (all included); from HOLIDAY_END no longer sold (a
 * collector's board, HOLIDAY_COLLECTOR_VALUE when sold back).
 */
export const NOEL_SALE_DAY = new Date(2026, 11, 21, 0, 0, 0);
export const NOEL_LATE_DAY = new Date(2027, 0, 1, 0, 0, 0);
export const NOEL_LATE_PRICE = 200_000;
export type NoelPhase = 'soon' | 'sale' | 'late' | 'retired';
export function noelPhase(now: Date = new Date()): NoelPhase {
  const t = now.getTime();
  if (t < NOEL_SALE_DAY.getTime()) return 'soon';
  if (t < NOEL_LATE_DAY.getTime()) return 'sale';
  if (t < HOLIDAY_END.getTime()) return 'late';
  return 'retired';
}

/** The "Motifs de Noël" setting: all of them, half (fewer snowflakes), or the plain lacquer. */
export type NoelMotifs = 'full' | 'light' | 'none';
export const NOEL_MOTIFS: NoelMotifs[] = ['full', 'light', 'none'];
export const DEFAULT_NOEL_MOTIFS: NoelMotifs = 'full';
export const noelMotifsOf = (v: unknown): NoelMotifs => (NOEL_MOTIFS.includes(v as NoelMotifs) ? (v as NoelMotifs) : DEFAULT_NOEL_MOTIFS);

/**
 * The plain lacquer under the motifs (the textures' background, sRGB 0–255,
 * and its roughness 0–255): what the snowflakes taken out by "Légers" and
 * the whole hull with "Sans motifs" show.
 */
export const NOEL_LACQUER = {
  red: { color: [124, 18, 25] as const, rough: 18 },
  green: { color: [17, 58, 36] as const, rough: 23 },
};
