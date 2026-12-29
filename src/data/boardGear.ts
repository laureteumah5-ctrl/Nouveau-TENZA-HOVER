// Objects screwed on the boards (the « Personnaliser » menu): the catalogue,
// what is kept of each one placed (a short code, the same in the save and
// between players), how it stands on the deck or on the edge, where the
// rider's feet and legs are, and the 3 s of the screwing. Pure rules, no
// three.js: the engine (BoardGear), the menu and the tests read them.
import type { GameState } from '../types';

export type GearId = 'light' | 'rear' | 'basket' | 'bell' | 'flag' | 'mirror' | 'bottle' | 'speaker' | 'bumper' | 'grip' | 'antenna' | 'screen' | 'blades' | 'turbo' | 'battery' | 'wing';

/** What a part changes on the board (shares: 0.08 = +8 %). */
export interface GearFx {
  speed?: number;
  accel?: number;
  range?: number;
  steer?: number;
  /** Harder to throw off balance. */
  balance?: number;
  /** What the ice, the snow lying on the road, take away: that much less. */
  ice?: number;
  snow?: number;
}

export interface GearModel {
  id: GearId;
  /** One letter for the save and the network: never changed, never given to another object. */
  code: string;
  /** Before tax, in game dollars. */
  price: number;
  /** Where it can be screwed. */
  on: 'top' | 'edge' | 'both';
  /** The plate under it (m): all of it on the board. */
  base: { w: number; d: number };
  /** The room it takes above its plate (m), centred on it: width, height, depth. */
  size: { w: number; h: number; d: number };
  /** Which way it looks at first: the nose, the tail, or away from the edge. */
  looks: 'nose' | 'tail' | 'out';
  /** Its screws on the plate (x, z), 2 to 4. */
  screws: readonly (readonly [number, number])[];
  /** A part that makes the board better (none: for the looks). */
  fx?: GearFx;
}

const four = (x: number, z: number) => [[-x, -z], [x, -z], [x, z], [-x, z]] as const;
const two = (x: number, z = 0) => [[-x, -z], [x, z]] as const;

export const GEAR: readonly GearModel[] = [
  { id: 'light', code: 'a', price: 25, on: 'both', base: { w: 0.11, d: 0.07 }, size: { w: 0.12, h: 0.12, d: 0.12 }, looks: 'nose', screws: two(0.043) },
  { id: 'rear', code: 'b', price: 18, on: 'both', base: { w: 0.13, d: 0.05 }, size: { w: 0.13, h: 0.08, d: 0.06 }, looks: 'tail', screws: two(0.053) },
  { id: 'basket', code: 'c', price: 45, on: 'top', base: { w: 0.22, d: 0.18 }, size: { w: 0.275, h: 0.19, d: 0.245 }, looks: 'nose', screws: four(0.085, 0.065) },
  { id: 'bell', code: 'd', price: 12, on: 'both', base: { w: 0.08, d: 0.08 }, size: { w: 0.11, h: 0.08, d: 0.1 }, looks: 'nose', screws: two(0.03, 0.03) },
  { id: 'flag', code: 'e', price: 20, on: 'both', base: { w: 0.08, d: 0.08 }, size: { w: 0.08, h: 0.68, d: 0.08 }, looks: 'nose', screws: four(0.029, 0.029) },
  { id: 'mirror', code: 'f', price: 22, on: 'both', base: { w: 0.075, d: 0.065 }, size: { w: 0.17, h: 0.29, d: 0.08 }, looks: 'nose', screws: two(0.027, 0.02) },
  { id: 'bottle', code: 'g', price: 15, on: 'both', base: { w: 0.1, d: 0.1 }, size: { w: 0.1, h: 0.25, d: 0.11 }, looks: 'nose', screws: four(0.039, 0.039) },
  { id: 'speaker', code: 'h', price: 60, on: 'both', base: { w: 0.2, d: 0.08 }, size: { w: 0.2, h: 0.125, d: 0.1 }, looks: 'out', screws: two(0.09) },
  { id: 'bumper', code: 'i', price: 35, on: 'edge', base: { w: 0.26, d: 0.03 }, size: { w: 0.28, h: 0.055, d: 0.07 }, looks: 'out', screws: two(0.09) },
  { id: 'grip', code: 'j', price: 28, on: 'both', base: { w: 0.19, d: 0.045 }, size: { w: 0.2, h: 0.08, d: 0.05 }, looks: 'out', screws: two(0.08) },
  { id: 'antenna', code: 'k', price: 10, on: 'both', base: { w: 0.065, d: 0.065 }, size: { w: 0.065, h: 0.5, d: 0.065 }, looks: 'nose', screws: two(0.022, 0.022) },
  { id: 'screen', code: 'l', price: 55, on: 'top', base: { w: 0.26, d: 0.05 }, size: { w: 0.3, h: 0.25, d: 0.13 }, looks: 'nose', screws: two(0.115) },
  // the parts that make the board better
  { id: 'blades', code: 'm', price: 140, on: 'edge', base: { w: 0.17, d: 0.04 }, size: { w: 0.2, h: 0.05, d: 0.09 }, looks: 'out', screws: two(0.07), fx: { ice: 0.55, snow: 0.3, steer: 0.05 } },
  { id: 'turbo', code: 'n', price: 350, on: 'both', base: { w: 0.09, d: 0.13 }, size: { w: 0.11, h: 0.125, d: 0.2 }, looks: 'tail', screws: four(0.036, 0.055), fx: { speed: 0.08, accel: 0.12 } },
  { id: 'battery', code: 'o', price: 260, on: 'top', base: { w: 0.19, d: 0.11 }, size: { w: 0.19, h: 0.085, d: 0.11 }, looks: 'nose', screws: four(0.086, 0.046), fx: { range: 0.2 } },
  { id: 'wing', code: 'p', price: 180, on: 'both', base: { w: 0.16, d: 0.05 }, size: { w: 0.28, h: 0.13, d: 0.1 }, looks: 'nose', screws: two(0.068), fx: { steer: 0.12, balance: 0.2 } },
];

const BY_ID = new Map(GEAR.map((g) => [g.id, g]));
const BY_CODE = new Map(GEAR.map((g) => [g.code, g]));
export const gearModel = (id: GearId): GearModel => BY_ID.get(id)!;
/** Its key among the customisations bought (GameRules: kept for good, for every board). */
export const gearKey = (id: GearId) => `gear_${id}`;
export const isGearKey = (k: string) => k.startsWith('gear_') && BY_ID.has(k.slice(5) as GearId);

/** Objects on one board at most (one of each). */
export const GEAR_MAX = 6;
/** Turned by steps of 30°. */
export const TURNS = 12;
export const TURN = (Math.PI * 2) / TURNS;

/** One object on a board, in the board's own frame (x across, y up, z towards the nose; m). */
export interface PlacedGear {
  id: GearId;
  /** Middle of its plate: on the deck's top, or on the edge. */
  p: [number, number, number];
  /** The surface's normal there: up on the deck, outwards on the edge. */
  n: [number, number, number];
  /** Turned by so many twelfths of a turn (0 … TURNS - 1). */
  r: number;
}

/** Screwed on the edge (standing on a small bracket), not on the top. */
export const onEdge = (g: Pick<PlacedGear, 'n'>) => g.n[1] < 0.7;

// --- The code: 12 characters each ---------------------------------------------------------------
// letter of the object, x y z (mm), its normal (octahedral), its turn.
const A64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const ONE = 12;
/** Bounds of a place on a board (m): the longest is 2.4 m, the widest 1.5 m. */
const LIMIT = [0.85, 0.4, 1.35] as const;
const LOWEST = -0.2;
const put = (v: number) => A64[(v >> 6) & 63] + A64[v & 63];
const get = (s: string, i: number) => A64.indexOf(s[i]) * 64 + A64.indexOf(s[i + 1]);
const mm = (v: number) => Math.round(v * 1000);

function octa(n: readonly number[]): [number, number] {
  const s = Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2]) || 1;
  let u = n[0] / s, v = n[2] / s;
  if (n[1] < 0) [u, v] = [(1 - Math.abs(v)) * (u < 0 ? -1 : 1), (1 - Math.abs(u)) * (v < 0 ? -1 : 1)];
  return [Math.round(u * 2000), Math.round(v * 2000)];
}
function unocta(a: number, b: number): [number, number, number] {
  let u = a / 2000, v = b / 2000;
  const y = 1 - Math.abs(u) - Math.abs(v);
  if (y < 0) [u, v] = [(1 - Math.abs(v)) * (u < 0 ? -1 : 1), (1 - Math.abs(u)) * (v < 0 ? -1 : 1)];
  const l = Math.hypot(u, y, v) || 1;
  return [u / l, y / l, v / l];
}

export function encodeGear(list: readonly PlacedGear[]): string {
  let out = '';
  for (const g of list) {
    const o = octa(g.n);
    out += gearModel(g.id).code + g.p.map((v) => put(mm(v) + 2048)).join('') + o.map((v) => put(v + 2048)).join('') + A64[((Math.round(g.r) % TURNS) + TURNS) % TURNS];
  }
  return out;
}

/**
 * The objects in a code from a save or from another player: only known ones,
 * one of each, GEAR_MAX at most, within the size of a board; the rest is left out.
 */
export function decodeGear(v: unknown): PlacedGear[] {
  if (typeof v !== 'string' || v.length > ONE * 40) return [];
  const out: PlacedGear[] = [];
  for (let i = 0; i + ONE <= v.length && out.length < GEAR_MAX; i += ONE) {
    const s = v.slice(i, i + ONE), m = BY_CODE.get(s[0]);
    if (!m || !/^[A-Za-z0-9_-]+$/.test(s) || out.some((g) => g.id === m.id)) continue;
    const p = [1, 3, 5].map((k) => (get(s, k) - 2048) / 1000) as [number, number, number];
    const a = get(s, 7) - 2048, b = get(s, 9) - 2048, r = A64.indexOf(s[11]);
    if (Math.abs(p[0]) > LIMIT[0] || p[1] > LIMIT[1] || p[1] < LOWEST || Math.abs(p[2]) > LIMIT[2] || Math.abs(a) > 2000 || Math.abs(b) > 2000 || r >= TURNS) continue;
    const n = unocta(a, b);
    // (never under a board, nor on a face it cannot hold on)
    if (n[1] < -0.35 || (onEdge({ n }) ? m.on === 'top' : m.on === 'edge')) continue;
    out.push({ id: m.id, p, n, r });
  }
  return out;
}
/** The same code, cleaned (undefined: nothing on the board). */
export const cleanGear = (v: unknown): string | undefined => encodeGear(decodeGear(v)) || undefined;

/** As it will be kept: to the millimetre (what is shown is exactly what is saved). */
export const settled = (g: PlacedGear): PlacedGear => decodeGear(encodeGear([g]))[0] ?? g;

/** What is on a board of the player. */
export function gearOf(s: Pick<GameState, 'boardCustomizations' | 'customization' | 'equippedHoverboardId'>, board = s.equippedHoverboardId): PlacedGear[] {
  const c = s.boardCustomizations?.[board] ?? (board === s.equippedHoverboardId ? s.customization : undefined);
  return decodeGear(c?.gear);
}

const NO_FX: Readonly<Required<GearFx>> = { speed: 0, accel: 0, range: 0, steer: 0, balance: 0, ice: 0, snow: 0 };
const fxOf = new Map<string, Readonly<Required<GearFx>>>();
/** What the parts in a code change together (read every frame: worked out once per code). */
export function gearFx(code: string | undefined): Readonly<Required<GearFx>> {
  if (!code) return NO_FX;
  let fx = fxOf.get(code);
  if (!fx) {
    const sum = { ...NO_FX };
    for (const g of decodeGear(code)) for (const [k, v] of Object.entries(gearModel(g.id).fx ?? {})) sum[k as keyof GearFx] += v as number;
    if (fxOf.size > 60) fxOf.clear();
    fxOf.set(code, (fx = sum));
  }
  return fx;
}

// --- How it stands --------------------------------------------------------------------------------
type V3 = [number, number, number];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** The bracket's shelf: how far below its top the edge is held (m), its thickness, and the gap to the edge. */
export const SHELF = { up: 0.014, thick: 0.007, gap: 0.01 } as const;

export interface GearFrame {
  /** Middle of the plate's underside. */
  o: V3;
  /** Its own axes: x (its left, looking forwards), y up, z where it looks. */
  x: V3; y: V3; z: V3;
  /** On the edge: outwards (level), and how far the shelf comes out (m). */
  out: V3 | null;
  reach: number;
}

/** Where an object placed on a board stands, and its axes. */
export function gearFrame(g: PlacedGear): GearFrame {
  const m = gearModel(g.id), edge = onEdge(g);
  const out = edge ? norm([g.n[0], 0, g.n[2]]) : null;
  const y: V3 = edge ? [0, 1, 0] : norm(g.n);
  let f: V3 = m.looks === 'tail' ? [0, 0, -1] : m.looks === 'out' && out ? out : [0, 0, 1];
  const a = g.r * TURN, c = Math.cos(a), s = Math.sin(a);
  // level with the surface, then turned about its normal
  const k = f[0] * y[0] + f[1] * y[1] + f[2] * y[2];
  f = norm([f[0] - k * y[0], f[1] - k * y[1], f[2] - k * y[2]]);
  const l = cross(y, f);
  const z: V3 = [f[0] * c + l[0] * s, f[1] * c + l[1] * s, f[2] * c + l[2] * s], x = cross(y, z);
  if (!out) return { o: [...g.p], x, y, z, out: null, reach: 0 };
  // on the edge: far enough out for its plate (however it is turned) to clear the board
  const dx = Math.abs(out[0] * x[0] + out[2] * x[2]), dz = Math.abs(out[0] * z[0] + out[2] * z[2]);
  const half = Math.max(dx * m.size.w + dz * m.size.d, dx * m.base.w + dz * m.base.d) / 2, d = SHELF.gap + half;
  return { o: [g.p[0] + out[0] * d, g.p[1] + SHELF.up, g.p[2] + out[2] * d], x, y, z, out, reach: SHELF.gap + half + (dx * m.base.w + dz * m.base.d) / 2 };
}

/** The room it takes: a box in its own frame, as centre, axes and half sizes. */
export interface GearBox { c: V3; x: V3; y: V3; z: V3; hx: number; hy: number; hz: number }
export function gearBox(g: PlacedGear): GearBox {
  const f = gearFrame(g), s = gearModel(g.id).size, h = s.h / 2;
  return { c: [f.o[0] + f.y[0] * h, f.o[1] + f.y[1] * h, f.o[2] + f.y[2] * h], x: f.x, y: f.y, z: f.z, hx: s.w / 2, hy: h, hz: s.d / 2 };
}
/** The flag's cloth, behind its pole (only the legs mind it: over other objects it just floats). */
function clothBox(f: GearFrame): GearBox {
  const at = (k: 0 | 1 | 2) => f.o[k] + f.y[k] * 0.57 - f.z[k] * 0.14;
  return { c: [at(0), at(1), at(2)], x: f.x, y: f.y, z: f.z, hx: 0.02, hy: 0.09, hz: 0.14 };
}
/** Two boxes touch (separating axes: the three of each; enough for things that stand up). */
export function boxesTouch(a: GearBox, b: GearBox, gap = 0): boolean {
  const d: V3 = [b.c[0] - a.c[0], b.c[1] - a.c[1], b.c[2] - a.c[2]];
  const dot = (p: V3, q: V3) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const reach = (o: GearBox, n: V3) => Math.abs(dot(o.x, n)) * o.hx + Math.abs(dot(o.y, n)) * o.hy + Math.abs(dot(o.z, n)) * o.hz;
  return [a.x, a.y, a.z, b.x, b.y, b.z].every((n) => Math.abs(dot(d, n)) < reach(a, n) + reach(b, n) + gap);
}

/** Is something of `code` over this spot of the deck (x, z, half sizes)? For the phone lying on the board. */
export function gearTakes(code: string): (x: number, z: number, hx: number, hz: number) => boolean {
  const boxes = decodeGear(code).map(gearBox);
  return (x, z, hx, hz) => {
    const spot = boxOf([x, 0.12, z], hx, 0.12, hz);
    return boxes.some((b) => boxesTouch(spot, b, 0.01));
  };
}

// --- The rider: feet and legs (as PilotModel's stances, both ways round) ----------------------------
/** Side-on on the deck, or facing the front on two wheels (RIDE-X). */
export type Stance = 'side' | 'front';
/** (RIDE_X_ID, written here: its file brings three.js along) */
const FACING_BOARD = 15;
export const stanceOf = (board: number): Stance => (board === FACING_BOARD ? 'front' : 'side');
/** The soles stand this high above the board's origin (every deck). */
export const SOLES = 0.07;
/** Under each foot (board's frame): middle |x|, |z|, half sizes, the shoe and a little room. */
const FEET = { side: { x: 0, z: 0.45, hx: 0.2, hz: 0.085 }, front: { x: 0.196, z: 0, hx: 0.08, hz: 0.2 } } as const;
const boxOf = (c: V3, hx: number, hy: number, hz: number): GearBox => ({ c, x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], hx, hy, hz });
export function feetBoxes(st: Stance, deck = SOLES): GearBox[] {
  const f = FEET[st];
  // (down to the deck: the HOVERBOARD-X's is lower than the soles)
  const top = SOLES + 0.15, low = Math.min(SOLES - 0.03, deck);
  return [-1, 1].map((s) => boxOf([s * f.x, (top + low) / 2, s * f.z], f.hx, (top - low) / 2, f.hz));
}

/** Shin and thigh of both legs, standing to deeply bent, facing either way: segments with their radius. */
const LEGS: Record<Stance, { a: V3; b: V3; r: number }[]> = { side: [], front: [] };
for (const st of ['side', 'front'] as const) {
  const shin = 0.42, thigh = 0.42;
  for (const bend of [0, 0.07, 0.14, 0.21]) for (const way of [1, -1]) for (const leg of [1, -1]) {
    // (the rider's own frame: feet, hips, and the side the knees bend to)
    const ankle: V3 = st === 'side' ? [-0.06 * way, 0.09 + SOLES, 0.45 * leg] : [0.196 * leg, 0.09 + SOLES, 0.02 * way];
    const hip: V3 = st === 'side' ? [0, 0.765 + SOLES - bend, 0.11 * leg] : [0.115 * leg, 0.9 + SOLES - bend, 0];
    const to: V3 = st === 'side' ? [way, 0, 0] : [0, 0, way];
    const d: V3 = [hip[0] - ankle[0], hip[1] - ankle[1], hip[2] - ankle[2]], len = Math.min(Math.hypot(...d), shin + thigh - 0.002), u = norm(d);
    const along = (shin * shin + len * len - thigh * thigh) / (2 * len), off = Math.sqrt(Math.max(0, shin * shin - along * along));
    const k = to[0] * u[0] + to[1] * u[1] + to[2] * u[2], side = norm([to[0] - k * u[0], to[1] - k * u[1], to[2] - k * u[2]]);
    const knee: V3 = [0, 1, 2].map((i) => ankle[i] + u[i] * along + side[i] * off) as V3;
    LEGS[st].push({ a: ankle, b: knee, r: 0.075 }, { a: knee, b: hip, r: 0.1 });
  }
}
/** The box is in the way of the legs (or of the body above them). */
export function touchesLegs(b: GearBox, st: Stance): boolean {
  for (const l of LEGS[st]) for (let i = 0; i <= 8; i++) {
    const t = i / 8, d: V3 = [0, 1, 2].map((k) => l.a[k] + (l.b[k] - l.a[k]) * t - b.c[k]) as V3;
    const q = (n: V3, h: number) => Math.max(0, Math.abs(d[0] * n[0] + d[1] * n[1] + d[2] * n[2]) - h);
    if (Math.hypot(q(b.x, b.hx), q(b.y, b.hy), q(b.z, b.hz)) < l.r) return true;
  }
  return false;
}

// --- Does it fit there ----------------------------------------------------------------------------
/** What the board is like, read from its real 3D model (engine/BoardGear boardSurface). */
export interface BoardSurface {
  /** Usual height of the deck between the two ends. */
  deck: number;
  /** Height of the highest thing at (x, z) and how flat it is (its normal's y), or null beside the board. `exact`: right there, without looking a few mm around. */
  top(x: number, z: number, exact?: boolean): { y: number; flat: number } | null;
  /** From outside at height y, going inwards against (nx, nz): how far the edge is from the plane through (x, z), or null. */
  edge(x: number, y: number, z: number, nx: number, nz: number): number | null;
}

/** ok, or why not: too many, one of them there already, only on top / on the edge, too steep, over the edge, under a foot, against the legs, something in the way, another object. */
export type GearFit = 'ok' | 'full' | 'top' | 'edgeOnly' | 'steep' | 'over' | 'feet' | 'legs' | 'blocked' | 'overlap';

/** A curved deck may leave this much under the plate's corners (m); the plate's rubber fills it. */
const UNEVEN = 0.017;
/** The plates' half widths tried on the edge (m). */
export const PLATE = { w: 0.08, h: 0.036 } as const;

/**
 * May `g` go there? `others`: what is on the board already (without it),
 * `pods`: the cameras of TENZA PILOT on the edge (nothing in front of them).
 */
export function gearFits(g: PlacedGear, others: readonly PlacedGear[], surface: BoardSurface, st: Stance, pods: readonly GearBox[] = []): GearFit {
  const m = gearModel(g.id), edge = onEdge(g);
  if (others.length >= GEAR_MAX) return 'full';
  if (edge && m.on === 'top') return 'top';
  if (!edge && m.on === 'edge') return 'edgeOnly';
  const f = gearFrame(g), box = gearBox(g);
  const at = (x: number, z: number): V3 => [f.o[0] + f.x[0] * x + f.z[0] * z, f.o[1] + f.x[1] * x + f.z[1] * z, f.o[2] + f.x[2] * x + f.z[2] * z];
  if (edge) {
    if (Math.abs(g.n[1]) > 0.66) return 'steep';
    // the bracket's plate against the edge, the bumper's two arms too
    const o = f.out!, w = Math.max(PLATE.w, m.id === 'bumper' ? 0.2 : 0) / 2;
    for (const k of [-1, 0, 1]) {
      const d = surface.edge(g.p[0] - o[2] * w * k, g.p[1], g.p[2] + o[0] * w * k, o[0], o[2]);
      if (d === null || Math.abs(d) > (m.id === 'bumper' ? 0.045 : 0.03)) return 'over';
    }
  } else {
    if (f.y[1] < 0.8) return 'steep';
    const hw = m.base.w / 2, hd = m.base.d / 2;
    for (const x of [-hw, 0, hw]) for (const z of [-hd, 0, hd]) {
      const c = at(x, z), s = surface.top(c[0], c[2]);
      if (!s || s.y < c[1] - UNEVEN) return 'over';
    }
  }
  // nothing of the board where it stands (fins, screens, wheels, arches)
  for (const x of [-0.92, -0.46, 0, 0.46, 0.92]) for (const z of [-0.92, -0.46, 0, 0.46, 0.92]) {
    const c = at((x * m.size.w) / 2, (z * m.size.d) / 2), s = surface.top(c[0], c[2], edge);
    if (s && s.y > c[1] + (edge ? 0.004 : UNEVEN)) return 'blocked';
  }
  if (feetBoxes(st, surface.deck).some((b) => boxesTouch(box, b))) return 'feet';
  if (touchesLegs(box, st) || (m.id === 'flag' && touchesLegs(clothBox(f), st))) return 'legs';
  if (pods.some((b) => boxesTouch(box, b, 0.004))) return 'blocked';
  if (others.some((q) => boxesTouch(box, gearBox(q), 0.006))) return 'overlap';
  return 'ok';
}

// --- Aiming ------------------------------------------------------------------------------------------
/** What the mouse or the finger points at on the board: the point, the surface's normal, a wheel or a fan. */
export interface AimHit { p: V3; n: V3; turns?: boolean }
/** Lower than this (m, above the board's origin) it is not the deck: a wheel, a truck, a thruster. */
export const deckLow = (f: BoardSurface) => Math.min(0.02, f.deck - 0.035);
const deckAt = (f: BoardSurface, x: number, z: number) => { const t = f.top(x, z); return t && t.y >= deckLow(f) && t.y < 0.35 ? t : null; };

/** On the edge at height y, seen from `out` (level): the exact point and the way the edge faces there; null if it is not the deck's edge. */
function edgeAt(f: BoardSurface, x: number, y: number, z: number, out: readonly [number, number]): { p: V3; n: V3 } | null {
  let [ox, oz] = out;
  const d = f.edge(x, y, z, ox, oz);
  if (d === null || Math.abs(d) > 0.035) return null;
  // the way it faces: from the edge a little to each side
  const w = 0.035, a = f.edge(x - oz * w, y, z + ox * w, ox, oz), b = f.edge(x + oz * w, y, z - ox * w, ox, oz);
  if (a !== null && b !== null && Math.abs(a - b) < 0.09) {
    const t = Math.atan2(a - b, 2 * w), c = Math.cos(t), s = Math.sin(t);
    [ox, oz] = [ox * c - oz * s, oz * c + ox * s];
  }
  const px = x - out[0] * d, pz = z - out[1] * d, deck = deckAt(f, px - ox * 0.03, pz - oz * 0.03);
  if (!deck || deck.flat < 0.75 || deck.y < y - 0.006 || deck.y > y + 0.11) return null;
  return { p: [px, y, pz], n: [ox, 0, oz] };
}
/** The nearest edge from (x, z), on the deck or beside it, at most `far` m away. */
function nearestEdge(f: BoardSurface, x: number, z: number, far: number): { p: V3; n: V3 } | null {
  const inside = deckAt(f, x, z) !== null, N = 24;
  for (let d = 0.01; d <= far; d += 0.01) for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, dx = Math.sin(a), dz = Math.cos(a), qx = x + dx * d, qz = z + dz * d, t = deckAt(f, qx, qz);
    if ((t !== null) === inside) continue;
    // (just crossed it: the deck's height there, a little under its top)
    const deck = inside ? deckAt(f, qx - dx * 0.03, qz - dz * 0.03) : deckAt(f, qx + dx * 0.02, qz + dz * 0.02);
    if (!deck) continue;
    const s = inside ? 1 : -1, e = edgeAt(f, qx, deck.y - 0.014, qz, [dx * s, dz * s]);
    if (e) return e;
  }
  return null;
}
/** Lying on the deck at (x, z): on the highest points under its plate, along their slope. */
function onTop(id: GearId, r: number, x: number, z: number, y: number, f: BoardSurface): PlacedGear {
  const m = gearModel(id), a = r * TURN, c = Math.cos(a), s = Math.sin(a), pts: V3[] = [];
  for (const i of [-1, 0, 1]) for (const k of [-1, 0, 1]) {
    const u = (i * m.base.w) / 2, v = (k * m.base.d) / 2, dx = u * c + v * s, dz = v * c - u * s, t = f.top(x + dx, z + dz);
    if (t && Math.abs(t.y - y) < 0.05) pts.push([dx, t.y, dz]);
  }
  let n: V3 = [0, 1, 0], h = y;
  if (pts.length >= 5) {
    // the plane through them (least squares), lifted to the highest
    const q = pts.length, mean = [0, 1, 2].map((k) => pts.reduce((l, p) => l + p[k], 0) / q);
    let xx = 1e-9, xz = 0, zz = 1e-9, xy = 0, zy = 0;
    for (const p of pts) {
      const dx = p[0] - mean[0], dy = p[1] - mean[1], dz = p[2] - mean[2];
      xx += dx * dx; xz += dx * dz; zz += dz * dz; xy += dx * dy; zy += dz * dy;
    }
    const det = xx * zz - xz * xz, gx = det > 1e-12 ? (xy * zz - zy * xz) / det : 0, gz = det > 1e-12 ? (zy * xx - xy * xz) / det : 0;
    n = norm([-gx, 1, -gz]);
    h = Math.max(...pts.map((p) => p[1] - gx * p[0] - gz * p[2]));
  }
  return { id, p: [x, h, z], n, r };
}

/** Where the object goes when (x, z) of the deck, or the point met on the board, is aimed at: on the top, or on the edge. */
export function aimGear(id: GearId, r: number, at: AimHit | { x: number; z: number }, f: BoardSurface): PlacedGear {
  const m = gearModel(id);
  if ('p' in at) {
    const [x, y, z] = at.p, l = Math.hypot(at.n[0], at.n[2]);
    if (m.on !== 'top' && !at.turns && at.n[1] < 0.7 && at.n[1] > -0.6 && l > 0.5) {
      const e = edgeAt(f, x, y, z, [at.n[0] / l, at.n[2] / l]);
      if (e) return settled({ id, ...e, r });
    }
    if (m.on === 'edge') {
      const e = nearestEdge(f, x, z, 0.2);
      if (e) return settled({ id, ...e, r });
    }
    return settled(onTop(id, r, x, z, f.top(x, z)?.y ?? y, f));
  }
  // (beside the board: on the edge if it is near)
  const e = m.on === 'top' ? null : nearestEdge(f, at.x, at.z, 0.16);
  return settled(e ? { id, ...e, r } : onTop(id, r, at.x, at.z, f.deck, f));
}

/** The same place or, if it does not fit there, the nearest one that does within 6 cm. */
export function nearFit(g: PlacedGear, others: readonly PlacedGear[], f: BoardSurface, st: Stance, pods: readonly GearBox[] = []): { g: PlacedGear; fit: GearFit } {
  const fit = gearFits(g, others, f, st, pods);
  if (fit === 'ok' || fit === 'full' || fit === 'top' || fit === 'edgeOnly') return { g, fit };
  for (const d of [0.015, 0.03, 0.045, 0.06]) for (let i = 0; i < (onEdge(g) ? 2 : 12); i++) {
    const a = (i / 12) * Math.PI * 2, k = i ? -d : d;
    let q: PlacedGear;
    if (onEdge(g)) {
      const e = edgeAt(f, g.p[0] - g.n[2] * k, g.p[1], g.p[2] + g.n[0] * k, [g.n[0], g.n[2]]);
      if (!e) continue;
      q = settled({ ...g, ...e });
    } else {
      const x = g.p[0] + Math.sin(a) * d, z = g.p[2] + Math.cos(a) * d, t = f.top(x, z);
      if (!t) continue;
      q = settled(onTop(g.id, g.r, x, z, t.y, f));
    }
    if (gearFits(q, others, f, st, pods) === 'ok') return { g: q, fit: 'ok' };
  }
  return { g, fit };
}

// --- The screwing: about 3 seconds ------------------------------------------------------------------
/** The whole of it, and of taking an object off (s). */
export const SCREW_TIME = 3;
export const UNSCREW_TIME = 1.3;
/** The object comes down until here, the last screw is in there, then the « clic ». */
const DOWN = 0.95, TIGHT = 2.62;
/** How high it starts, how high the screws wait above their holes, the driver's turns per screw. */
const FROM = 0.42, SCREW_UP = 0.02, WINDS = 4.5;

export interface ScrewStep {
  phase: 'down' | 'screw' | 'click' | 'done';
  /** The object above its place (m), its lean on the way down (rad). */
  lift: number;
  lean: number;
  /** Screw being turned (-1: none), how far each is still out (0 … 1), and the turn of that one (rad). */
  screw: number;
  out: number[];
  turn: number;
  /** The screwdriver is there, and pushed on the screw's head (0 … 1, else lifted off it). */
  driver: number;
  /** The « clic »: a short flash and a tap on the object (0 … 1). */
  flash: number;
}
const ease = (t: number) => 1 - (1 - t) ** 3;

/** The screwing at `t` s for an object with `n` screws; at the end everything is exactly in its place. */
export function screwAt(t: number, n: number, into?: ScrewStep): ScrewStep {
  const s = into ?? { phase: 'done', lift: 0, lean: 0, screw: -1, out: [], turn: 0, driver: 0, flash: 0 };
  s.lift = s.lean = s.turn = s.driver = s.flash = 0;
  s.screw = -1;
  s.out.length = n;
  s.out.fill(0);
  if (t >= SCREW_TIME) { s.phase = 'done'; return s; }
  if (t < DOWN) {
    const k = ease(Math.max(0, t) / DOWN);
    s.phase = 'down';
    s.lift = FROM * (1 - k);
    s.lean = Math.sin(k * Math.PI * 2) * 0.16 * (1 - k);
    s.out.fill(1);
    return s;
  }
  if (t < TIGHT) {
    const each = (TIGHT - DOWN) / n, i = Math.min(n - 1, Math.floor((t - DOWN) / each)), k = (t - DOWN - i * each) / each;
    // (each screw: the driver comes on its head, turns it in, lifts off)
    const inK = Math.max(0, Math.min(1, (k - 0.14) / 0.74));
    s.phase = 'screw';
    s.screw = i;
    for (let j = 0; j < n; j++) s.out[j] = j < i ? 0 : j > i ? 1 : 1 - inK;
    s.turn = -inK * WINDS * Math.PI * 2;
    s.driver = k < 0.14 ? k / 0.14 : k > 0.88 ? (1 - k) / 0.12 : 1;
    return s;
  }
  s.phase = 'click';
  s.flash = 1 - (t - TIGHT) / (SCREW_TIME - TIGHT);
  return s;
}
/** Taking it off, at `t` s: the same backwards, quicker (the screws come out together). */
export function unscrewAt(t: number, n: number, into?: ScrewStep): ScrewStep {
  const k = Math.max(0, Math.min(1, t / UNSCREW_TIME)), s = screwAt(SCREW_TIME, n, into);
  if (k >= 1) return s;
  const o = Math.min(1, k / 0.5), up = Math.max(0, (k - 0.5) / 0.5);
  s.phase = up > 0 ? 'down' : 'screw';
  s.out.fill(o);
  s.turn = o * WINDS * Math.PI * 2;
  s.lift = FROM * up * up;
  s.lean = 0.12 * up;
  return s;
}
/** How far a screw stands out when it is not in yet (m). */
export const screwRise = (out: number) => out * SCREW_UP;
