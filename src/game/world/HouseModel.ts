// The houses of Les Érables as triangles (pure: no three.js, so the tests can
// check every one of them). A house is made of closed solids (each one
// watertight, its faces turned outwards): a plinth, the walls with their
// gables, a roof of real thickness with an overhang (two slopes, or four),
// a chimney that comes out through it, an attached garage, a porch, a door
// step; doors and windows are thin boxes set on the walls (never two faces in
// the same plane: nothing flickers).
//
// Local frame of a house: x across its front (towards the left of someone
// looking at it from the street), y up from the ground, z towards the street.
import { FACING_DIR, GARAGE_BACK, GARAGE_DEPTH, GARAGE_HEIGHT, type House } from '../../data/erablesLots';

export type RGB = [number, number, number];
const rgb = (hex: number): RGB => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
const shade = (c: RGB, k: number): RGB => [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)];
type V = [number, number, number];

export interface Solid { name: string; from: number; count: number }
/** Triangles: 9 numbers a triangle in `pos`, a colour a vertex in `col`; `solids`: the closed pieces, by range of triangles. */
export interface TriSet { pos: number[]; col: number[]; solids: Solid[] }

const TRIM = rgb(0xf8fafc), PLINTH = rgb(0x8b8f96), GLASS = rgb(0x334a5e), LIT = rgb(0xffd98a), STEP = rgb(0xb9bcc2), GARAGE_DOOR = rgb(0xdfe3e8), DARK = rgb(0x3b4048);

class Shape {
  set: TriSet = { pos: [], col: [], solids: [] };
  private start = 0;
  private c: V = [0, 0, 0];
  /** Starts a closed piece: `centre` is a point inside it (faces are turned away from it). */
  begin(centre: V) {
    this.start = this.set.pos.length / 9;
    this.c = centre;
  }
  end(name: string) {
    this.set.solids.push({ name, from: this.start, count: this.set.pos.length / 9 - this.start });
  }
  /** `hint`: the way out of the piece there (for the hollow sides, where "away from the middle" is not it). */
  tri(a: V, b: V, c: V, color: RGB, hint?: V) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const out = hint ? nx * hint[0] + ny * hint[1] + nz * hint[2] : nx * (a[0] - this.c[0]) + ny * (a[1] - this.c[1]) + nz * (a[2] - this.c[2]);
    const t = out >= 0 ? [a, b, c] : [a, c, b];
    for (const p of t) {
      this.set.pos.push(p[0], p[1], p[2]);
      this.set.col.push(color[0], color[1], color[2]);
    }
  }
  quad(a: V, b: V, c: V, d: V, color: RGB, hint?: V) {
    this.tri(a, b, c, color, hint);
    this.tri(a, c, d, color, hint);
  }
  /** A box, as a closed piece of its own. */
  box(name: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: RGB, top: RGB = color) {
    this.begin([(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2]);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], color);
    this.quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], color);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color);
    this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], top);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color);
    this.end(name);
  }
}

/** Sizes of the roof of a house: overhangs, thickness, height of the ridge above the walls. */
export function roofOf(h: House) {
  const over = 0.5, gable = 0.4, thick = 0.16;
  const rise = Math.round(h.d * 0.3 * 10) / 10;
  return { over, gable, thick, rise, eave: h.d / 2 + over, wallTop: h.storeys * h.storey, ridge: h.storeys * h.storey + rise };
}

interface Opening { x: number; y: number; w: number; h: number }
/** Windows of the front of a house (upstairs and down), and of its back. */
export function windowsOf(h: House): { front: Opening[]; back: Opening[]; side: Opening[] } {
  const front: Opening[] = [], back: Opening[] = [], side: Opening[] = [];
  const wx = Math.round(h.w * 0.31 * 10) / 10;
  for (let s = 0; s < h.storeys; s++) {
    const y = s * h.storey + 1.0;
    for (const x of s === 0 ? [-wx, wx] : [-wx, 0, wx]) front.push({ x, y, w: 1.3, h: 1.3 });
    for (const x of [-wx, wx]) back.push({ x, y, w: 1.3, h: 1.3 });
    side.push({ x: 0, y, w: 1.1, h: 1.3 });
  }
  back.push({ x: 0, y: 1.0, w: 1.6, h: 1.3 });
  return { front, back, side };
}

/**
 * The triangles of a house in its own frame. `detail` false: the walls, the
 * roof and the garage only (houses seen from afar). `body`: what is always
 * the same; `glass`: the windows that stay dark; `lit`: those lit in the evening.
 */
export function houseShape(h: House, detail = true): { body: TriSet; glass: TriSet; lit: TriSet } {
  const S = new Shape(), G = new Shape(), L = new Shape();
  const wall = rgb(h.wall), roofC = rgb(h.roofColor), doorC = rgb(h.door);
  const hw = h.w / 2, hd = h.d / 2;
  const R = roofOf(h), H = R.wallTop;

  if (detail) S.box('plinth', -hw - 0.06, hw + 0.06, 0, 0.3, -hd - 0.06, hd + 0.06, PLINTH);
  S.box('walls', -hw, hw, 0, H, -hd, hd, wall);

  if (h.roof === 'gable') {
    // The ridge runs across the front. Under each end of the roof the wall goes on up as a gable.
    const e = R.eave, g = hw + R.gable, t = R.thick;
    const slope = R.rise / e;
    // (the gable: from the walls' top to just under the roof)
    const gy = (z: number) => H + R.rise - Math.abs(z) * slope - t - 0.01;
    S.begin([0, H + 0.2, 0]);
    for (const x of [-hw, hw]) S.tri([x, H, -hd], [x, H, hd], [x, gy(0), 0], wall);
    S.quad([-hw, H, -hd], [hw, H, -hd], [hw, gy(0), 0], [-hw, gy(0), 0], wall);
    S.quad([-hw, H, hd], [hw, H, hd], [hw, gy(0), 0], [-hw, gy(0), 0], wall);
    S.quad([-hw, H, -hd], [hw, H, -hd], [hw, H, hd], [-hw, H, hd], wall);
    S.end('gables');
    // The roof: two slopes of real thickness, overhanging the walls all round
    const top = H + R.rise, low = H + R.rise - e * slope; // (low: the eaves' top edge, level with the walls' top)
    S.begin([0, top - t - 0.3, 0]);
    for (const sg of [-1, 1]) {
      S.quad([-g, low, sg * e], [g, low, sg * e], [g, top, 0], [-g, top, 0], roofC, [0, 1, 0]);
      S.quad([-g, low - t, sg * e], [g, low - t, sg * e], [g, top - t, 0], [-g, top - t, 0], shade(roofC, 0.7), [0, -1, 0]);
      S.quad([-g, low, sg * e], [g, low, sg * e], [g, low - t, sg * e], [-g, low - t, sg * e], TRIM, [0, 0, sg]);
      for (const x of [-g, g]) S.quad([x, low, sg * e], [x, top, 0], [x, top - t, 0], [x, low - t, sg * e], TRIM, [x, 0, 0]);
    }
    S.end('roof');
  } else {
    // Four slopes down from a short ridge; its flat underside sits on the walls
    const ex = hw + R.over, ez = R.eave, rl = Math.max(0.5, hw - hd);
    const top = H + R.rise;
    S.begin([0, H + R.rise * 0.3, 0]);
    S.quad([-ex, H, -ez], [ex, H, -ez], [ex, H, ez], [-ex, H, ez], shade(roofC, 0.7));
    for (const sg of [-1, 1]) {
      S.quad([-ex, H, sg * ez], [ex, H, sg * ez], [rl, top, 0], [-rl, top, 0], roofC);
      S.tri([sg * ex, H, -ez], [sg * ex, H, ez], [sg * rl, top, 0], shade(roofC, 0.92));
    }
    S.end('roof');
  }

  // The garage, beside the house and a little behind its front, under a flat roof
  const gx0 = h.garageSide > 0 ? hw : -hw - h.garageW, gx1 = gx0 + h.garageW;
  const gz1 = hd - GARAGE_BACK, gz0 = gz1 - GARAGE_DEPTH;
  S.box('garage', gx0, gx1, 0, GARAGE_HEIGHT, gz0, gz1, shade(wall, 0.96));
  S.box('garage roof', gx0 - 0.2, gx1 + 0.2, GARAGE_HEIGHT, GARAGE_HEIGHT + 0.18, gz0 - 0.2, gz1 + 0.25, shade(roofC, 0.85));
  if (!detail) return { body: S.set, glass: G.set, lit: L.set };

  // Garage door, with its panels
  const gm = (gx0 + gx1) / 2;
  S.box('garage door', gm - 1.4, gm + 1.4, 0, 2.1, gz1, gz1 + 0.05, GARAGE_DOOR);
  for (const y of [0.55, 1.05, 1.55]) S.box('garage door line', gm - 1.36, gm + 1.36, y, y + 0.04, gz1 + 0.05, gz1 + 0.065, DARK);

  // Chimney: from inside the roof to above the ridge
  if (h.chimney) {
    const cx = hw * 0.45, cz = -hd * 0.25;
    S.box('chimney', cx - 0.4, cx + 0.4, H - 0.2, R.ridge + 0.75, cz - 0.4, cz + 0.4, shade(wall, 0.82));
    S.box('chimney cap', cx - 0.5, cx + 0.5, R.ridge + 0.75, R.ridge + 0.87, cz - 0.5, cz + 0.5, DARK);
  }

  // Front door, its frame and its step; a porch over it
  S.box('door frame', -0.62, 0.62, 0.3, 2.47, hd, hd + 0.04, TRIM);
  S.box('door', -0.5, 0.5, 0.3, 2.35, hd + 0.04, hd + 0.08, doorC);
  S.box('door handle', 0.3, 0.38, 1.28, 1.36, hd + 0.08, hd + 0.13, rgb(0xd4af37));
  S.box('step', -0.95, 0.95, 0, 0.3, hd + 0.06, hd + 1.0, STEP);
  if (h.porch) {
    S.box('porch roof', -1.5, 1.5, 2.6, 2.74, hd, hd + 1.5, shade(roofC, 0.9));
    for (const x of [-1.38, 1.26]) S.box('porch post', x, x + 0.12, 0.3, 2.6, hd + 1.3, hd + 1.42, TRIM);
  }

  // Windows: a white frame on the wall, the pane on it, a sill under it
  const W = windowsOf(h);
  let n = 0;
  const win = (o: Opening, at: 'front' | 'back' | 'left' | 'right') => {
    const lit = h.lit && (h.id * 7 + n++) % 3 !== 0;
    const pane = lit ? L : G, paneC = lit ? LIT : GLASS;
    const f = 0.08, x0 = o.x - o.w / 2, x1 = o.x + o.w / 2, y0 = o.y, y1 = o.y + o.h;
    if (at === 'front' || at === 'back') {
      const s = at === 'front' ? 1 : -1, z = s * hd;
      const zz = (a: number, b: number): [number, number] => (s > 0 ? [z + a, z + b] : [z - b, z - a]);
      S.box('window frame', x0 - f, x1 + f, y0 - f, y1 + f, ...zz(0, 0.04), TRIM);
      pane.box('window', x0, x1, y0, y1, ...zz(0.04, 0.06), paneC);
      S.box('glazing bar', o.x - 0.025, o.x + 0.025, y0, y1, ...zz(0.06, 0.075), TRIM);
      S.box('sill', x0 - 0.14, x1 + 0.14, y0 - f - 0.07, y0 - f, ...zz(0, 0.14), STEP);
    } else {
      const s = at === 'right' ? 1 : -1, x = s * hw;
      const xx = (a: number, b: number): [number, number] => (s > 0 ? [x + a, x + b] : [x - b, x - a]);
      S.box('window frame', ...xx(0, 0.04), y0 - f, y1 + f, x0 - f, x1 + f, TRIM);
      pane.box('window', ...xx(0.04, 0.06), y0, y1, x0, x1, paneC);
      S.box('glazing bar', ...xx(0.06, 0.075), y0, y1, o.x - 0.025, o.x + 0.025, TRIM);
      S.box('sill', ...xx(0, 0.14), y0 - f - 0.07, y0 - f, x0 - 0.14, x1 + 0.14, STEP);
    }
  };
  for (const o of W.front) win(o, 'front');
  for (const o of W.back) win(o, 'back');
  // (the side away from the garage on every floor; above the garage upstairs)
  for (const o of W.side) {
    win(o, h.garageSide > 0 ? 'left' : 'right');
    if (o.y > GARAGE_HEIGHT + 0.5) win(o, h.garageSide > 0 ? 'right' : 'left');
  }
  return { body: S.set, glass: G.set, lit: L.set };
}

/** A point of a house's own frame in the neighbourhood's frame (x east, z south; y from the ground of its plot). */
export function houseToLocal(h: House, x: number, y: number, z: number): [number, number, number] {
  const f = FACING_DIR[h.facing];
  // x across the front: f turned a quarter (so that x, y, z stay right-handed)
  return [h.x + f.z * x + f.x * z, y, h.z - f.x * x + f.z * z];
}
