// TENZA NOËL 2026: the designer's flying Christmas hoverboard (Blender:
// build_tenza_noel_2026.py → public/models/tenza-noel-2026.glb, its "TM"
// textures: engraved snowflakes plus Christmas motifs — fir and holly
// sprigs, gold stars, baubles, a gold gift-ribbon line, mini garlands, candy
// canes). Full size: 1.80 × 0.60 m, 0.12 m thick; two lift fans underneath.

/** Id of the board in HOVERBOARD_MODELS. */
export const NOEL_ID = 19;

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
