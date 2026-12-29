// Les Érables: its plots, houses and places (pure data, local frame of
// data/erables.ts: x east, z south, origin at the central roundabout).
// 59 detached houses, each on its plot with a lawn, a drive and a letter box;
// a school, a church, a market square with a café and a grocery, a park with
// a playground, a sports field. The builder, the collisions, the residents,
// the maps and the tests read it.
import { BULB_R, ER_BOUNDS, ER_EDGES, ER_KERB, ER_WALK, STREETS, onStreet, type Street } from './erables';
import type { P2 } from './highway';
import { POND_TREES, inPondPark } from './pondPark';

/** Way a house faces (towards its street): 0 north (-z), 1 east (+x), 2 south (+z), 3 west (-x). */
export type Facing = 0 | 1 | 2 | 3;
export const FACING_DIR: P2[] = [{ x: 0, z: -1 }, { x: 1, z: 0 }, { x: 0, z: 1 }, { x: -1, z: 0 }];

export type RoofStyle = 'gable' | 'hip';
export interface House {
  id: number;
  /** Street it is on and its number there. */
  street: string;
  number: number;
  /** Middle of the main body (local), the way it faces. */
  x: number;
  z: number;
  facing: Facing;
  /** Main body: width along the street, depth, storeys (1 or 2), height of a storey. */
  w: number;
  d: number;
  storeys: 1 | 2;
  storey: number;
  roof: RoofStyle;
  /** Colours: walls, roof (red, grey or brown tiles), door, trim. */
  wall: number;
  roofColor: number;
  door: number;
  /** Attached garage on one side (-1: left seen from the street, 1: right), its width. */
  garageSide: -1 | 1;
  garageW: number;
  porch: boolean;
  chimney: boolean;
  /** In the garden. */
  fence: boolean;
  hedge: boolean;
  flowers: boolean;
  swing: boolean;
  pool: boolean;
  /** Lit windows in the evening. */
  lit: boolean;
  /** The plot: its rectangle (local, axis-aligned). */
  lot: { x0: number; x1: number; z0: number; z1: number };
}

/** Front of the houses from the pavement's back edge (their front garden). */
export const SETBACK = 7.5;
/** Garages: their depth, how far their front stands behind the house's, their height. */
export const GARAGE_DEPTH = 6;
export const GARAGE_BACK = 1.2;
export const GARAGE_HEIGHT = 2.6;
const hash = (a: number, b: number) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const WALLS = [0xf2e8d5, 0xe8d8b8, 0xf5f0e6, 0xd9c7a8, 0xe6d3c0, 0xcfd8d0, 0xf0dcc2, 0xe2e6ea, 0xead9a8, 0xd8b99a];
const ROOFS = [0xa8452f, 0x9c3f2c, 0xb5533a, 0x5b616b, 0x6b7078, 0x4a4f58, 0x6f4a34, 0x7a5238, 0x5e3f2e];
const DOORS = [0x7a2e2e, 0x2f4f6f, 0x3f5f3f, 0x5a3d28, 0x1f2937, 0x8a5a2b];

const out: House[] = [];
const numbers = new Map<string, number>();
/** A row of houses along a street: their middles, all facing the same way. */
function row(street: string, facing: Facing, spots: [number, number][], lotW: number) {
  for (const [x, z] of spots) {
    const id = out.length;
    const r = (k: number) => hash(id + 1, k);
    const storeys: 1 | 2 = r(1) < 0.55 ? 2 : 1;
    const w = Math.round((8.5 + r(2) * 2.5) * 2) / 2, d = Math.round((7 + r(3) * 1.5) * 2) / 2;
    const n = (numbers.get(street) ?? 0) + 1;
    numbers.set(street, n);
    const f = FACING_DIR[facing];
    // the plot: lotW along the street, from the pavement's back edge to 10 m behind the house
    const along = facing === 0 || facing === 2;
    const front = SETBACK + d / 2, back = d / 2 + 10;
    const a0 = (along ? x : z) - lotW / 2, a1 = (along ? x : z) + lotW / 2;
    const c = along ? z : x, s = along ? f.z : f.x;
    const b0 = Math.min(c + s * front, c - s * back), b1 = Math.max(c + s * front, c - s * back);
    out.push({
      id, street, number: n * 2 - (facing === 0 || facing === 3 ? 1 : 0), x, z, facing, w, d, storeys, storey: 2.7,
      roof: r(4) < 0.68 ? 'gable' : 'hip',
      wall: WALLS[Math.floor(r(5) * WALLS.length)], roofColor: ROOFS[Math.floor(r(6) * ROOFS.length)], door: DOORS[Math.floor(r(7) * DOORS.length)],
      garageSide: r(8) < 0.5 ? -1 : 1, garageW: 4.2, porch: r(9) < 0.6, chimney: r(10) < 0.7,
      fence: r(11) < 0.45, hedge: r(12) < 0.4, flowers: r(13) < 0.6, swing: r(14) < 0.22, pool: r(15) < 0.16, lit: r(16) < 0.6,
      lot: along ? { x0: a0, x1: a1, z0: b0, z1: b1 } : { x0: b0, x1: b1, z0: a0, z1: a1 },
    });
    // (never beyond the hedge round the neighbourhood)
    const L = out[out.length - 1].lot;
    L.x0 = Math.max(L.x0, ER_BOUNDS.x0 + 1.5);
    L.x1 = Math.min(L.x1, ER_BOUNDS.x1 - 1.5);
    L.z0 = Math.max(L.z0, ER_BOUNDS.z0 + 1.5);
    L.z1 = Math.min(L.z1, ER_BOUNDS.z1 - 1.5);
  }
}

// Where a row stands back from its street: the roadway's half width, the pavement, the front garden, half the deepest house
const back = (half: number) => half + ER_WALK + SETBACK + 4.3;
const B = back(3.5), BA = back(5.5);
// The three inner blocks with houses (the fourth, south-east, is the park): four on the outer cross
// street, three on Rue des Tilleuls (the corner by the roundabout is a small green), one on each side street
for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1]] as const) {
  const outer = sz < 0 ? 'lilas' : 'bouleaux', side = sx < 0 ? 'cerisiers' : 'noisetiers';
  row(outer, sz < 0 ? 0 : 2, [23, 49, 75, 101].map((x): [number, number] => [sx * x, sz * (100 - B)]), 26);
  row('tilleuls', sz < 0 ? 2 : 0, [49, 75, 101].map((x): [number, number] => [sx * x, sz * B]), 26);
  row(side, sx < 0 ? 3 : 1, [[sx * (120 - B), sz * 50]], 26);
  row('erables', sx < 0 ? 1 : 3, [[sx * BA, sz * 50]], 26);
}
// West of Allée des Cerisiers and east of Allée des Noisetiers: two on each cross street
for (const sz of [-1, 1] as const) {
  const outer = sz < 0 ? 'lilas' : 'bouleaux';
  row(outer, sz < 0 ? 0 : 2, [[-176, sz * (100 - B)], [-146, sz * (100 - B)], [146, sz * (100 - B)], [176, sz * (100 - B)]], 28);
  row('tilleuls', sz < 0 ? 2 : 0, [[-176, sz * B], [-146, sz * B], [146, sz * B], [176, sz * B]], 28);
}
// South of Rue des Bouleaux, on both sides of the market square
row('bouleaux', 0, [-180, -150, -120, -90, 90, 120, 150, 180].map((x): [number, number] => [x, 100 + B]), 28);
// The cul-de-sacs: one on each side, one at the end of the two western ones
const BC = back(3.2);
for (const z of [-50, 50]) {
  const name = z < 0 ? 'pinsons' : 'roitelets';
  row(name, 2, [[-230, z - BC]], 30);
  row(name, 0, [[-230, z + BC]], 30);
  row(name, 1, [[-262 - BULB_R - ER_WALK - SETBACK - 4.3, z]], 24);
}
row('ruisseau', 3, [[120 + BC, -134]], 30);
row('ruisseau', 1, [[120 - BC, -134]], 30);

// The east quarter (Les Peupliers): along Rue des Tilleuls past the loop, the
// west side of Rue des Peupliers, the two blocks up to Rue des Ormes (the
// southern one holds the TENZA Store, its houses on Allée des Frênes), north
// of Allée des Chênes, south of Allée des Frênes and the east side of Rue des Ormes
row('tilleuls', 2, [[330, -B], [360, -B]], 28);
row('tilleuls', 0, [[330, B], [360, B]], 28);
row('peupliers', 1, [[400 - B, -74], [400 - B, -46], [400 - B, 46], [400 - B, 74]], 26);
row('chenes', 2, [[425, -100 - B], [455, -100 - B]], 28);
row('chenes', 0, [[425, -100 + B], [455, -100 + B]], 28);
row('tilleuls', 2, [[425, -B], [455, -B]], 28);
row('frenes', 2, [[425, 100 - B], [455, 100 - B]], 28);
row('frenes', 0, [[425, 100 + B], [455, 100 + B]], 28);
row('ormes', 3, [[480 + B, -74], [480 + B, -47], [480 + B, -20], [480 + B, 20], [480 + B, 47], [480 + B, 74]], 26);

export const HOUSES: House[] = out;

/** The main body of a house and its garage as rectangles (local, axis-aligned): what stops the board. */
export function houseBoxes(h: House): { x0: number; x1: number; z0: number; z1: number; top: number }[] {
  const along = h.facing === 0 || h.facing === 2;
  const hw = (along ? h.w : h.d) / 2, hd = (along ? h.d : h.w) / 2;
  const body = { x0: h.x - hw, x1: h.x + hw, z0: h.z - hd, z1: h.z + hd, top: ER_KERB + h.storeys * h.storey + 3 };
  const g = garageRect(h);
  return [body, { ...g, top: ER_KERB + 3.2 }];
}
/** The garage beside a house (set 1.2 m back from its front), local rectangle. */
export function garageRect(h: House): { x0: number; x1: number; z0: number; z1: number } {
  const f = FACING_DIR[h.facing];
  // left of someone looking at the house from the street: the street's direction turned
  const lx = f.z, lz = -f.x;
  const side = h.garageSide, gd = GARAGE_DEPTH;
  // beside the house, its front GARAGE_BACK behind the house's
  const k = (h.d - gd) / 2 - GARAGE_BACK;
  const cx = h.x + lx * side * (h.w / 2 + h.garageW / 2) + f.x * k;
  const cz = h.z + lz * side * (h.w / 2 + h.garageW / 2) + f.z * k;
  const along = h.facing === 0 || h.facing === 2;
  const hw = (along ? h.garageW : gd) / 2, hd = (along ? gd : h.garageW) / 2;
  return { x0: cx - hw, x1: cx + hw, z0: cz - hd, z1: cz + hd };
}

// --- Places --------------------------------------------------------------------------------------
export interface Rect { x0: number; x1: number; z0: number; z1: number }
export interface Place { id: string; name: string; kind: 'school' | 'church' | 'cafe' | 'grocery' | 'park' | 'square' | 'field' | 'pond'; area: Rect; building?: Rect & { h: number }; facing?: Facing }
export const PLACES: Place[] = [
  { id: 'school', name: 'École des Érables', kind: 'school', area: { x0: -192, x1: -46, z0: -186, z1: -108 }, building: { x0: -132, x1: -84, z0: -162, z1: -144, h: 7.2 }, facing: 2 },
  { id: 'church', name: 'Église Saint-Martin', kind: 'church', area: { x0: 14, x1: 84, z0: -186, z1: -108 }, building: { x0: 42, x1: 54, z0: -166, z1: -138, h: 8 }, facing: 2 },
  { id: 'square', name: 'Place du Marché', kind: 'square', area: { x0: -62, x1: 62, z0: 106, z1: 186 } },
  { id: 'cafe', name: 'Café des Érables', kind: 'cafe', area: { x0: -52, x1: -16, z0: 150, z1: 184 }, building: { x0: -44, x1: -22, z0: 160, z1: 172, h: 4.2 }, facing: 0 },
  { id: 'grocery', name: 'Épicerie du Marché', kind: 'grocery', area: { x0: 16, x1: 52, z0: 150, z1: 184 }, building: { x0: 22, x1: 44, z0: 160, z1: 172, h: 4.2 }, facing: 0 },
  { id: 'park', name: 'Parc des Érables', kind: 'park', area: { x0: 9, x1: 114, z0: 8, z1: 94 } },
  { id: 'field', name: 'Terrain de sport', kind: 'field', area: { x0: 208, x1: 262, z0: -58, z1: -14 } },
  { id: 'pond', name: 'Étang des Mésanges', kind: 'pond', area: { x0: 218, x1: 262, z0: 26, z1: 62 } },
];
export const place = (id: string): Place => PLACES.find((p) => p.id === id)!;

/** The playground in the park: the swings, the slide, the sandpit, the roundabout (local positions). */
export const PLAYGROUND = { x: 78, z: 62, swings: { x: 70, z: 70 }, slide: { x: 86, z: 68 }, sand: { x: 84, z: 54, r: 4 }, spinner: { x: 70, z: 54 } };
/** Benches (local position, the way they face). */
export const BENCHES: { x: number; z: number; facing: Facing }[] = [
  { x: 60, z: 62, facing: 1 }, { x: 96, z: 62, facing: 3 }, { x: 78, z: 44, facing: 2 }, { x: 30, z: 30, facing: 1 }, { x: 40, z: 78, facing: 0 },
  { x: -10, z: 122, facing: 1 }, { x: 10, z: 122, facing: 3 }, { x: -10, z: 140, facing: 1 }, { x: 10, z: 140, facing: 3 },
  { x: 204, z: -36, facing: 1 },
];

/** Something stands there (a house and its garage, a building of a place)? Local point, `m`: margin. */
export function inBuilding(x: number, z: number, m = 0): boolean {
  for (const h of HOUSES) for (const b of houseBoxes(h)) if (x > b.x0 - m && x < b.x1 + m && z > b.z0 - m && z < b.z1 + m) return true;
  for (const p of PLACES) if (p.building && x > p.building.x0 - m && x < p.building.x1 + m && z > p.building.z0 - m && z < p.building.z1 + m) return true;
  return false;
}
/** The house whose plot holds a local point (null: none). */
export function houseAt(x: number, z: number): House | null {
  for (const h of HOUSES) if (x >= h.lot.x0 && x <= h.lot.x1 && z >= h.lot.z0 && z <= h.lot.z1) return h;
  return null;
}
/** Street of a house (its definition), null for the loop. */
export const houseStreet = (h: House): Street | null => STREETS.find((s) => s.id === h.street) ?? null;
void onStreet;

/** Lamp posts: along every street, about every 36 m, on alternate sides (local). */
export function erablesLamps(): { x: number; z: number; h: number }[] {
  const out: { x: number; z: number; h: number }[] = [];
  let k = 0;
  for (const e of ER_EDGES) {
    let acc = 14;
    for (let i = 1; i < e.pts.length; i++) {
      const a = e.pts[i - 1], b = e.pts[i];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      for (; acc < l; acc += 36) {
        const side = k++ % 2 ? 1 : -1, o = side * (e.half + 0.6);
        const x = a.x + ((b.x - a.x) * acc) / l - ((b.z - a.z) / l) * o, z = a.z + ((b.z - a.z) * acc) / l + ((b.x - a.x) / l) * o;
        if (!onStreet(x, z)) out.push({ x, z, h: Math.atan2(b.x - a.x, b.z - a.z) + (side > 0 ? Math.PI : 0) });
      }
      acc -= l;
    }
  }
  return out;
}
/** Trees: one in front of most plots (just behind the pavement), and in the park, the school yard, round the field (local). */
export function erablesTrees(): { x: number; z: number; k: number }[] {
  const out: { x: number; z: number; k: number }[] = [];
  for (const h of HOUSES) {
    if (hash(h.id, 31) < 0.25) continue;
    const f = FACING_DIR[h.facing], l = { x: f.z, z: -f.x };
    const d = h.d / 2 + 5.6, s = -h.garageSide * (h.w / 2 - 0.5);
    out.push({ x: h.x + f.x * d + l.x * s, z: h.z + f.z * d + l.z * s, k: 0.7 + hash(h.id, 32) * 0.35 });
  }
  const scatter = (r: Rect, n: number, seed: number, keep: (x: number, z: number) => boolean) => {
    for (let i = 0; i < n; i++) {
      const x = r.x0 + 3 + hash(i, seed) * (r.x1 - r.x0 - 6), z = r.z0 + 3 + hash(seed, i + 0.5) * (r.z1 - r.z0 - 6);
      if (keep(x, z) && !onStreet(x, z, ER_WALK + 1.5)) out.push({ x, z, k: 0.8 + hash(i, seed + 1) * 0.5 });
    }
  };
  const P = PLAYGROUND;
  scatter(place('park').area, 34, 5, (x, z) => Math.hypot(x - P.x, z - P.z) > 16 && Math.abs(x - 60) > 2.2 && Math.abs(z - 50) > 2.2);
  const sb = place('school').building!, cb = place('church').building!;
  scatter(place('school').area, 16, 6, (x, z) => !(x > sb.x0 - 4 && x < sb.x1 + 4 && z > sb.z0 - 4 && z < sb.z1 + 22));
  scatter(place('church').area, 10, 7, (x, z) => !(x > cb.x0 - 4 && x < cb.x1 + 4 && z > cb.z0 - 4));
  // (the park of the pond has its own trees; a few more behind it)
  out.push(...POND_TREES);
  scatter({ x0: 204, x1: 290, z0: 8, z1: 90 }, 12, 8, (x, z) => Math.hypot(x - 200, z) < 90 && !inPondPark(x, z, 2) && !POND_TREES.some((t) => Math.hypot(t.x - x, t.z - z) < 5));
  scatter({ x0: -58, x1: 58, z0: 110, z1: 150 }, 8, 9, (x) => Math.abs(x) > 14);
  return out;
}
