// The road signs' sizes and how their letters are laid out: as large as the
// plate allows, so a rider reads them from afar. Pure (no three.js, no
// canvas): the builders, textures.ts and the tests use it.

/** A sign: its plate (m), its centre above the road (m), its texture (px). */
export interface SignKind { w: number; h: number; up: number; tw: number; th: number }

export const ROAD_SIGNS = {
  /** Highway: over a carriageway, in front of its beam (as low as the bridges: seen under them too). */
  gantry: { w: 16, h: 5, up: 8.8, tw: 832, th: 260 },
  /** On two posts beside a road. */
  panel: { w: 9, h: 3.2, up: 4.6, tw: 640, th: 228 },
  kmPost: { w: 1.7, h: 1, up: 1.75, tw: 256, th: 150 },
  overpass: { w: 11, h: 1.9, up: 0.9, tw: 640, th: 110 },
  tunnel: { w: 18, h: 3.4, up: 9.55, tw: 832, th: 157 },
  rest: { w: 8, h: 1.1, up: 3.9, tw: 720, th: 100 },
  /** Mountain road. */
  mtStart: { w: 6.7, h: 1.85, up: 3.15, tw: 620, th: 171 },
  mtSnow: { w: 5.1, h: 1.5, up: 2.95, tw: 520, th: 153 },
  mtKm: { w: 3.85, h: 1.2, up: 2.8, tw: 420, th: 131 },
  mtHairpin: { w: 2.6, h: 1.05, up: 2.75, tw: 360, th: 145 },
  /** Districts: street names at a crossing (one above the other), a dead end, the arch at the entrance. */
  plate: { w: 3.4, h: 0.6, up: 2.7, tw: 448, th: 79 },
  deadEnd: { w: 3.4, h: 0.95, up: 2.7, tw: 448, th: 125 },
  arch: { w: 15.5, h: 2.1, up: 7.35, tw: 832, th: 113 },
} satisfies Record<string, SignKind>;
/** Between the two plates of a crossing (m). */
export const PLATE_STEP = 0.66;

/** Round and octagonal signs (before the scale of each place): radius of the face, its centre, the top of the pole (m). */
export const SPEED_SIGN = { r: 0.7, y: 2.9, pole: 3.3 };
export const STOP_CITY = { r: 0.8, y: 2.7, pole: 3.2 };
export const STOP_DISTRICT = { r: 0.6, y: 2.5, pole: 2.9 };

/** Letter sizes on their 256 px textures. */
export const SPEED_DIGITS = { two: 138, three: 104 };
export const STOP_LETTERS = 98;

/** Height of a capital (or a digit) for a letter size of 1. */
export const CAP = 0.72;
/** A capital of 1 m is read from about this far (m). */
export const READ_PER_M = 300;
/** Letters may be drawn this much narrower than they are, to be taller. */
const SQUEEZE = 0.86;

export interface FittedText { lines: string[]; px: number }
type Measure = (text: string) => number;

/** Places where a text may be cut in two (never between a number and its unit, nor after an arrow or « km »), and how good each is: best at a « · » or a double space. */
function breaks(text: string): [string, string, number][] {
  const out: [string, string, number][] = [];
  for (let i = 1; i < text.length - 1; i++) {
    if (text[i] !== ' ') continue;
    const a = text.slice(0, i).trim().replace(/ ·$/, ''), b = text.slice(i).trim().replace(/^· /, '');
    if (!a || !b || a === '·' || b === '·') continue;
    if (/\d$/.test(a) && /^(m|km|kW)\b/.test(b)) continue;
    if (/([↗↘↻→←↑]|\bkm)$/.test(a)) continue;
    out.push([a, b, /^( ·|· |  )/.test(text.slice(i)) || /[· ]/.test(text[i - 1]) ? 1 : 0.85]);
  }
  return out;
}

/** The largest letters for a text in w × h: one line, or the best cut in two. `measure`: a text's width for a letter size of 1. */
export function fitSignText(text: string, w: number, h: number, measure: Measure): FittedText {
  const wide = (t: string) => w / Math.max(1e-6, measure(t) * SQUEEZE);
  let best: FittedText = { lines: [text], px: Math.min(h, wide(text)) }, score = best.px * 1.02;
  for (const [a, b, good] of breaks(text)) {
    const px = Math.min(h / 1.95, wide(a), wide(b));
    if (px * good <= score) continue;
    best = { lines: [a, b], px };
    score = px * good;
  }
  return best;
}

export interface SignLayout { title: FittedText & { base: number[] }; sub: (FittedText & { base: number[] }) | null }

/** Clear edge of a plate (px): its border. */
export const signMargin = (h: number) => Math.max(6, Math.round(h * 0.06));

/**
 * A sign's title and subtitle on a w × h texture (px): about 62 % and 38 % of
 * the height, the subtitle taking what a long title leaves; `base`: the lines' baselines.
 */
export function layoutSign(title: string, subtitle: string, w: number, h: number, measure: Measure): SignLayout {
  const m = signMargin(h), W = w - 2 * m - Math.round(h * 0.06), H = h - 2 * m;
  const t = fitSignText(title, W, subtitle ? H * 0.62 : H, measure);
  const tall = (f: FittedText) => f.px * (1 + (f.lines.length - 1) * 0.95);
  const s = subtitle ? fitSignText(subtitle, W, H - tall(t), measure) : null;
  if (s) s.px = Math.min(s.px, t.px * 0.95);
  const gap = (H - tall(t) - (s ? tall(s) : 0)) / (s ? 3 : 2);
  const bases = (f: FittedText, top: number) => f.lines.map((_, i) => top + f.px * (0.5 + CAP / 2 + i * 0.95));
  return {
    title: { ...t, base: bases(t, m + gap) },
    sub: s && { ...s, base: bases(s, m + 2 * gap + tall(t)) },
  };
}

/** A bold sans-serif's usual width (letter size 1), where there is no canvas to measure with. */
export const guessWidth: Measure = (t) => {
  let w = 0;
  for (const c of t) w += c === ' ' || /[.,·’'|]/.test(c) ? 0.3 : /[↗↘↻→←↑]/.test(c) ? 1 : /\d/.test(c) ? 0.56 : c !== c.toLowerCase() ? 0.71 : 0.57;
  return w;
};

/** Height of a sign's capitals (m), and how far they are read from (m): title, subtitle. */
export function signReach(k: SignKind, title: string, subtitle = ''): { title: number; sub: number; readTitle: number; readSub: number } {
  const l = layoutSign(title, subtitle, k.tw, k.th, guessWidth), m = (px: number) => (px * CAP * k.h) / k.th;
  const a = m(l.title.px), b = l.sub ? m(l.sub.px) : 0;
  return { title: a, sub: b, readTitle: a * READ_PER_M, readSub: b * READ_PER_M };
}
