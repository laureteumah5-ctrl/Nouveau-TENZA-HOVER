// The home's TV: the YouTube video chosen on the remote (the TV window), and
// where the 3D TV's screen is on the page (its 4 corners, CSS px), written by
// the engine each frame. The YouTube player is laid behind the game's canvas,
// fitted to those corners; the canvas is see-through only on the screen.
import type { YoutubeVideo } from '../systems/youtube';

/** The player's own size (CSS px): fitted to the screen by a perspective transform. */
export const TV_PLAYER_W = 1280, TV_PLAYER_H = 720;

export type Pt = [number, number];
/** Top left, top right, bottom right, bottom left (CSS px). */
export type Corners = [Pt, Pt, Pt, Pt];

let video: YoutubeVideo | null = null;
let corners: Corners | null = null;
let watchToken = 0;
const videoListeners = new Set<() => void>();
const frameListeners = new Set<() => void>();

export const homeTvScreen = {
  /** The video on the TV (null: the TV is off). */
  get video(): YoutubeVideo | null {
    return video;
  },
  get on(): boolean {
    return video !== null;
  },
  /** Bumped each time a video is started (the engine frames the TV then). */
  get watchToken(): number {
    return watchToken;
  },
  setVideo(v: YoutubeVideo | null) {
    if (v === video || (v && video && v.id === video.id && v.start === video.start)) return;
    video = v;
    if (v) watchToken++;
    else corners = null;
    videoListeners.forEach((l) => l());
  },
  /** The screen on the page now (null: not in view). */
  get corners(): Corners | null {
    return corners;
  },
  setCorners(c: Corners | null) {
    corners = c;
    frameListeners.forEach((l) => l());
  },
  onVideo(l: () => void): () => void {
    videoListeners.add(l);
    return () => videoListeners.delete(l);
  },
  onFrame(l: () => void): () => void {
    frameListeners.add(l);
    return () => frameListeners.delete(l);
  },
};

// --- the perspective transform: the player's rectangle onto 4 points ---

type M3 = number[];
const adj = (m: M3): M3 => [
  m[4] * m[8] - m[5] * m[7], m[2] * m[7] - m[1] * m[8], m[1] * m[5] - m[2] * m[4],
  m[5] * m[6] - m[3] * m[8], m[0] * m[8] - m[2] * m[6], m[2] * m[3] - m[0] * m[5],
  m[3] * m[7] - m[4] * m[6], m[1] * m[6] - m[0] * m[7], m[0] * m[4] - m[1] * m[3],
];
const mul = (a: M3, b: M3): M3 => {
  const c: M3 = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    let s = 0;
    for (let k = 0; k < 3; k++) s += a[3 * i + k] * b[3 * k + j];
    c[3 * i + j] = s;
  }
  return c;
};
const mulV = (m: M3, v: number[]) => [0, 1, 2].map((i) => m[3 * i] * v[0] + m[3 * i + 1] * v[1] + m[3 * i + 2] * v[2]);
/** The projective map sending the unit points (1,0,0) (0,1,0) (0,0,1) (1,1,1) to the 4 points. */
const basis = (p: Pt[]): M3 => {
  const m: M3 = [p[0][0], p[1][0], p[2][0], p[0][1], p[1][1], p[2][1], 1, 1, 1];
  const v = mulV(adj(m), [p[3][0], p[3][1], 1]);
  return mul(m, [v[0], 0, 0, 0, v[1], 0, 0, 0, v[2]]);
};

/** The CSS `matrix3d` mapping the rectangle (0,0)–(w,h) onto the corners (TL, TR, BR, BL); null if degenerate. */
export function rectToQuad(w: number, h: number, c: Corners): string | null {
  const src: Pt[] = [[0, 0], [w, 0], [0, h], [w, h]];
  const dst: Pt[] = [c[0], c[1], c[3], c[2]];
  const t = mul(basis(dst), adj(basis(src)));
  if (!t.every(Number.isFinite) || Math.abs(t[8]) < 1e-12) return null;
  const n = t.map((x) => x / t[8]);
  // (3×3 homography → column-major 4×4, z untouched)
  return `matrix3d(${[n[0], n[3], 0, n[6], n[1], n[4], 0, n[7], 0, 0, 1, 0, n[2], n[5], 0, n[8]].map((x) => +x.toFixed(9)).join(',')})`;
}

/** Where (x, y) of the player's rectangle lands under that transform (tests). */
export function applyQuad(w: number, h: number, c: Corners, x: number, y: number): Pt {
  const src: Pt[] = [[0, 0], [w, 0], [0, h], [w, h]];
  const dst: Pt[] = [c[0], c[1], c[3], c[2]];
  const t = mul(basis(dst), adj(basis(src)));
  const r = mulV(t, [x, y, 1]);
  return [r[0] / r[2], r[1] / r[2]];
}
