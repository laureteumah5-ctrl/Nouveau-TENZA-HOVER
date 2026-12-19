// The painted skies (public/sky, 2048 × 1024 panoramas; 1024 × 512 on light
// devices): morning, midday, evening. Pure: which one shows at which game
// hour (tested by scripts/test-skybox.ts); the drawing is in
// game/engine/Environment.ts.
//  - Automatic: morning 5 h – 11 h 59, midday 12 h – 17 h 59, evening
//    18 h – 4 h 59 (crossfades of one game hour, ~50 s, round 5 h, 12 h, 18 h);
//    at night the evening sky stays faint behind the stars.
//  - Morning / Midday / Evening: that sky at any hour (darker at night).
//  - Classic: the game's former sky (a gradient, no picture).

export type SkyboxId = 'matin' | 'midi' | 'soir';
export type SkyboxMode = 'auto' | SkyboxId | 'classic';
export const SKYBOX_IDS: SkyboxId[] = ['matin', 'midi', 'soir'];
export const SKYBOX_MODES: SkyboxMode[] = ['auto', 'matin', 'midi', 'soir', 'classic'];

/** Where the horizon is in each picture (from the bottom, 0 … 1): the neon streaks. */
export const SKYBOX_HORIZON: Record<SkyboxId, number> = { matin: 0.21, midi: 0.19, soir: 0.14 };

export const skyboxUrl = (id: SkyboxId, light: boolean) => `sky/skybox-${id}${light ? '-1k' : ''}.jpg`;

export const isSkyboxMode = (v: unknown): v is SkyboxMode => typeof v === 'string' && (SKYBOX_MODES as string[]).includes(v);

export interface SkyboxWeights {
  /** How much of each picture (summing to 1). */
  w: Record<SkyboxId, number>;
  /** How much the pictures cover the classic sky (0 … 1). */
  amount: number;
  /** How bright they are: 1 by day (the sunset included), dimmed at night. */
  light: number;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** How much of the pictures the automatic sky shows at this hour: all day, faint at night. */
export const NIGHT_AMOUNT = 0.35;
/** The pictures at night: this bright. */
export const NIGHT_LIGHT = 0.28;
function dayLight(h: number): number {
  return NIGHT_LIGHT + (1 - NIGHT_LIGHT) * Math.min(smooth(4.6, 5.8, h), 1 - smooth(19.4, 20.8, h));
}
function dayAmount(h: number): number {
  const rise = smooth(4.8, 6.2, h);
  const set = 1 - smooth(19.6, 20.8, h);
  return NIGHT_AMOUNT + (1 - NIGHT_AMOUNT) * Math.min(rise, set);
}

export function skyboxWeights(hour: number, mode: SkyboxMode): SkyboxWeights {
  const h = ((hour % 24) + 24) % 24;
  if (mode === 'classic') return { w: { matin: 0, midi: 0, soir: 0 }, amount: 0, light: 1 };
  if (mode !== 'auto') return { w: { matin: mode === 'matin' ? 1 : 0, midi: mode === 'midi' ? 1 : 0, soir: mode === 'soir' ? 1 : 0 }, amount: 1, light: dayLight(h) };
  // (one game hour of crossfade, centred on 5 h, 12 h and 18 h)
  const toMorning = smooth(4.5, 5.5, h);
  const toMidday = smooth(11.5, 12.5, h);
  const toEvening = smooth(17.5, 18.5, h);
  let matin = 0, midi = 0, soir = 0;
  if (h < 11.5) {
    matin = toMorning;
    soir = 1 - toMorning;
  } else if (h < 17.5) {
    midi = toMidday;
    matin = 1 - toMidday;
  } else {
    soir = toEvening;
    midi = 1 - toEvening;
  }
  return { w: { matin, midi, soir }, amount: dayAmount(h), light: dayLight(h) };
}

/** Which sky the automatic mode is on at this hour (for the settings' label). */
export function skyboxAt(hour: number): SkyboxId {
  const { w } = skyboxWeights(hour, 'auto');
  return SKYBOX_IDS.reduce((a, b) => (w[b] > w[a] ? b : a));
}
