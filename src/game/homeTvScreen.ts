// The home's TV: the YouTube video chosen on the remote (the TV window), and
// where the 3D TV's screen is on the page (its 4 corners, CSS px), written by
// the engine each frame. The YouTube player is laid behind the game's canvas,
// fitted to those corners; the canvas is see-through only on the screen.
import type { YoutubeVideo } from '../systems/youtube';

/** A video on the TV, with what the browser knew of it. */
export interface TvItem extends YoutubeVideo {
  title?: string;
  channel?: string;
}

/** What the player last told (YouTube's embedded player, best effort). */
export interface TvPlayerState {
  /** -1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued. */
  state: number;
  time: number;
  duration: number;
  volume: number;
  muted: boolean;
}

/** A command for the player (functions of YouTube's player API). */
export interface TvCommand {
  func: 'playVideo' | 'pauseVideo' | 'seekTo' | 'setVolume' | 'mute' | 'unMute';
  args: (number | boolean)[];
}

/** The player's own size (CSS px): fitted to the screen by a perspective transform. */
export const TV_PLAYER_W = 1280, TV_PLAYER_H = 720;

export type Pt = [number, number];
/** Top left, top right, bottom right, bottom left (CSS px). */
export type Corners = [Pt, Pt, Pt, Pt];

let video: TvItem | null = null;
let queue: TvItem[] = [];
/** Watching another player's TV (online, at their home): their name; the remote only sets the sound then. */
let shared: string | null = null;
let index = -1;
let player: TvPlayerState = { state: -1, time: 0, duration: 0, volume: 100, muted: false };
const playerListeners = new Set<() => void>();
const commandListeners = new Set<(c: TvCommand) => void>();
const ACCOUNT_KEY = 'tenza-tv-account';
let account = (() => {
  try {
    return localStorage.getItem(ACCOUNT_KEY) === '1';
  } catch {
    return false;
  }
})();
let corners: Corners | null = null;
let watchToken = 0;
const videoListeners = new Set<() => void>();
const frameListeners = new Set<() => void>();

export const homeTvScreen = {
  /** The video on the TV (null: the TV is off). */
  get video(): TvItem | null {
    return video;
  },
  get on(): boolean {
    return video !== null;
  },
  /** Bumped each time a video is started (the engine frames the TV then). */
  get watchToken(): number {
    return watchToken;
  },
  /** The view frames the TV now (the video already on). */
  frame() {
    if (video) watchToken++;
  },
  /** `frame`: the view frames the TV (not when another player's TV comes on by itself). */
  setVideo(v: TvItem | null, frame = true) {
    if (v === video || (v && video && v.id === video.id && v.start === video.start)) return;
    video = v;
    player = { ...player, state: -1, time: 0, duration: 0 };
    if (!v) shared = null;
    if (v) {
      if (frame) watchToken++;
      index = queue.findIndex((q) => q.id === v.id);
    } else {
      corners = null;
      queue = [];
      index = -1;
    }
    videoListeners.forEach((l) => l());
    playerListeners.forEach((l) => l());
  },
  /** The player uses the YouTube account of this browser (youtube.com player) rather than the private one. */
  get account(): boolean {
    return account;
  },
  setAccount(on: boolean) {
    if (on === account) return;
    account = on;
    try {
      localStorage.setItem(ACCOUNT_KEY, on ? '1' : '0');
    } catch {
      // (not kept: private window)
    }
    videoListeners.forEach((l) => l());
  },
  /** Plays list[i]; the other videos of the list follow (next / previous). */
  playFrom(list: TvItem[], i: number, opts: { shared?: string | null; frame?: boolean } = {}) {
    shared = opts.shared ?? null;
    queue = list.slice(0, 60);
    const v = queue[i];
    if (!v) return;
    if (video?.id === v.id) {
      index = i;
      videoListeners.forEach((l) => l());
      return;
    }
    this.setVideo(v, opts.frame ?? true);
  },
  /** Another player's TV watched with them (their name), or null: my own. */
  get shared(): string | null {
    return shared;
  },
  get queue(): readonly TvItem[] {
    return queue;
  },
  get index(): number {
    return index;
  },
  get hasNext(): boolean {
    return index >= 0 && index < queue.length - 1;
  },
  get hasPrev(): boolean {
    return index > 0;
  },
  /** The next video of the list (false at its end). */
  next(): boolean {
    if (!this.hasNext) return false;
    this.setVideo(queue[index + 1]);
    return true;
  },
  /** The previous one; past its first seconds, back to the start of this one. */
  prev(): boolean {
    if (video && player.time > 5) {
      this.command({ func: 'seekTo', args: [0, true] });
      return true;
    }
    if (!this.hasPrev) return false;
    this.setVideo(queue[index - 1]);
    return true;
  },
  get player(): TvPlayerState {
    return player;
  },
  /** Written by the player layer from YouTube's messages. */
  setPlayer(p: Partial<TvPlayerState>) {
    const nx = { ...player, ...p };
    if (nx.state === player.state && nx.time === player.time && nx.duration === player.duration && nx.volume === player.volume && nx.muted === player.muted) return;
    const ended = nx.state === 0 && player.state !== 0;
    player = nx;
    playerListeners.forEach((l) => l());
    // (the end of a video: the next one of the list)
    if (ended) this.next();
  },
  onPlayer(l: () => void): () => void {
    playerListeners.add(l);
    return () => playerListeners.delete(l);
  },
  /** Remote buttons → the player. */
  command(c: TvCommand) {
    if (!video) return;
    // (told at once: the button shows it before the player answers)
    if (c.func === 'playVideo') this.setPlayer({ state: 1 });
    else if (c.func === 'pauseVideo') this.setPlayer({ state: 2 });
    else if (c.func === 'setVolume') this.setPlayer({ volume: Number(c.args[0]), muted: false });
    else if (c.func === 'mute') this.setPlayer({ muted: true });
    else if (c.func === 'unMute') this.setPlayer({ muted: false });
    else if (c.func === 'seekTo') this.setPlayer({ time: Number(c.args[0]) });
    commandListeners.forEach((l) => l(c));
  },
  onCommand(l: (c: TvCommand) => void): () => void {
    commandListeners.add(l);
    return () => commandListeners.delete(l);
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
