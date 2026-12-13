// The homes of the Quartier des Cèdres (pure data, local frame of
// data/residential.ts): lots along the boulevard and the avenues of the
// heart of the district, each with a house and its garage, a lawn, a drive.
// Three kinds: the house (the player's modern two-storey house), the villa
// (the same, larger, with a pool) and the bungalow (its ground floor alone:
// one storey under a flat roof). The garage door is on the left of the front,
// the drive leads to it. About one in six is for sale, from 100 000 $; the
// others are lived in. The builder, the collisions, the HoverHome app, the
// maps and the tests read it.
import { FACING_DIR, type Facing, type House } from './erablesLots';
import { planFloor, planOf } from './homePlan';
import { RES_AVENUE_Z, RES_KERB, RES_LAMPS, RES_STREETS, RES_STREET_TREES, RES_WALK, onResStore, setHomeFloors, type ResStreet } from './residential';

export type HomeKind = 'bungalow' | 'maison' | 'villa';
export interface Rect { x0: number; x1: number; z0: number; z1: number }

export interface ResHome extends House {
  kind: HomeKind;
  /** « 412, avenue des Sapins ». */
  address: string;
  streetName: string;
  price: number;
  forSale: boolean;
  bedrooms: number;
  bathrooms: number;
  /** Living space and land (m²). */
  area: number;
  land: number;
  /** Across the front (house frame: x to the left seen from the street): the middle of the garage door, its width; its front (z). */
  garageX: number;
  garageDoorW: number;
  garageZ: number;
  /** What stands on the lot (local rectangles): the house with its garage; the drive from the pavement to the garage door. */
  boxes: (Rect & { top: number })[];
  drive: Rect;
  /** The pool of a villa (local rectangle), or null. */
  poolRect: Rect | null;
  /** Height of the walls' top (m above the lot). */
  height: number;
}

/** The player's modern house model: its garage door across its front (fractions of its width, x as in the house frame), its height. */
export const MODEL_GARAGE_X = -0.324;
export const MODEL_GARAGE_W = 0.19;
export const MODEL_HEIGHT = 7.1;
/** The bungalow: the top of its roof (m above the lot). */
export const BUNGALOW_HEIGHT = 3.8;
/** Lots: their width along the street, their depth from the pavement; the front garden. */
export const LOT_W = 46;
export const LOT_DEPTH = 52;
export const RES_SETBACK = 10;
/** The cheapest homes cost this much. */
export const MIN_HOME_PRICE = 100_000;
/** Lots of the avenues: between the side streets of the heart of the district, away from the crossings. */
const AVENUE_REACH = 1400;
const CROSS_GAP = 50;

const hash = (a: number, b: number) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const WALLS = [0xf2e8d5, 0xe8d8b8, 0xf5f0e6, 0xd9c7a8, 0xe6d3c0, 0xcfd8d0, 0xf0dcc2, 0xe2e6ea, 0xead9a8, 0xd8b99a];
const ROOFS = [0xa8452f, 0x9c3f2c, 0x5b616b, 0x6b7078, 0x4a4f58, 0x6f4a34, 0x7a5238];
const DOORS = [0x7a2e2e, 0x2f4f6f, 0x3f5f3f, 0x5a3d28, 0x1f2937, 0x8a5a2b];
const round5k = (v: number) => Math.round(v / 5000) * 5000;

/** House frame → local (the same as world/HouseModel's houseToLocal). */
export function homeToLocal(h: { x: number; z: number; facing: Facing }, x: number, z: number): { x: number; z: number } {
  const f = FACING_DIR[h.facing];
  return { x: h.x + f.z * x + f.x * z, z: h.z - f.x * x + f.z * z };
}
const rectOf = (pts: { x: number; z: number }[]): Rect => ({
  x0: Math.min(...pts.map((p) => p.x)), x1: Math.max(...pts.map((p) => p.x)), z0: Math.min(...pts.map((p) => p.z)), z1: Math.max(...pts.map((p) => p.z)),
});
/** A rectangle of the house frame (x across, z towards the street) as a local one. */
const frameRect = (h: { x: number; z: number; facing: Facing }, x0: number, x1: number, z0: number, z1: number) => rectOf([homeToLocal(h, x0, z0), homeToLocal(h, x1, z1)]);

const out: ResHome[] = [];
const lampsNear = (x: number, z: number, r: number) => RES_LAMPS.some((l) => Math.abs(l.x - x) < r && Math.abs(l.z - z) < r);

/** One home: on street `st`, `t` along it (its axis coordinate), on side `sg` of it. */
function home(st: ResStreet, t: number, sg: 1 | -1) {
  const id = out.length;
  const r = (k: number) => hash(id + 11.3, k + t * 0.001);
  const alongX = st.a.z === st.b.z;
  // the way it faces: towards the street
  const facing: Facing = alongX ? (sg < 0 ? 2 : 0) : sg < 0 ? 1 : 3;
  const kr = r(1), kind: HomeKind = kr < 0.45 ? 'bungalow' : kr < 0.86 ? 'maison' : 'villa';
  // (big enough to walk in: rooms of 3 to 6 m, a garage for a few boards)
  const w = kind === 'bungalow' ? Math.round((12.5 + r(2) * 2.5) * 2) / 2 : kind === 'maison' ? Math.round((12.5 + r(2) * 1.5) * 2) / 2 : Math.round((15 + r(2) * 2) * 2) / 2;
  const garageW = 4.6;
  const d = kind === 'bungalow' ? Math.round((10.5 + r(3) * 1.5) * 2) / 2 : kind === 'maison' ? Math.round((9.5 + r(3) * 1) * 2) / 2 : Math.round((10.5 + r(3) * 1) * 2) / 2;
  const edge = st.half + RES_WALK;
  const off = edge + RES_SETBACK + d / 2;
  const x = alongX ? t : st.a.x + sg * off, z = alongX ? st.a.z + sg * off : t;
  const garageSide: 1 | -1 = r(4) < 0.5 ? -1 : 1;
  const base = {
    id, street: st.id, number: 0, x, z, facing, w, d, storeys: (kind === 'bungalow' ? 1 : 2) as 1 | 2, storey: 2.7,
    roof: (r(5) < 0.6 ? 'gable' : 'hip') as House['roof'], wall: WALLS[Math.floor(r(6) * WALLS.length)], roofColor: ROOFS[Math.floor(r(7) * ROOFS.length)],
    door: DOORS[Math.floor(r(8) * DOORS.length)], garageSide, garageW, porch: r(9) < 0.6, chimney: r(10) < 0.6,
    fence: false, hedge: kind === 'villa' || r(11) < 0.25, flowers: r(12) < 0.65, swing: r(13) < 0.2, pool: kind === 'villa' || (kind === 'maison' && r(14) < 0.22), lit: r(15) < 0.7,
  };
  // the garage door: on the left of the front (the bungalow: at the end of its body; the modern house: where the model has it)
  const W = w + garageW;
  const garageX = kind === 'bungalow' ? -W / 2 + garageW / 2 : MODEL_GARAGE_X * W;
  const garageZ = d / 2;
  const garageDoorW = kind === 'bungalow' ? 3 : MODEL_GARAGE_W * W;
  const front = RES_SETBACK + d / 2;
  const lotA = frameRect(base, -LOT_W / 2, LOT_W / 2, front - LOT_DEPTH, front);
  const lot = { x0: lotA.x0, x1: lotA.x1, z0: lotA.z0, z1: lotA.z1 };
  const h = { ...base, lot } as House;
  const boxes = [{ ...frameRect(base, -W / 2, W / 2, -d / 2, d / 2), top: RES_KERB + (kind === 'bungalow' ? BUNGALOW_HEIGHT + 0.8 : MODEL_HEIGHT * (kind === 'villa' ? 1.08 : 1) + 0.5) }];
  const drive = frameRect(base, garageX - 1.7, garageX + 1.7, garageZ, front);
  const poolRect = base.pool ? frameRect(base, -2.9 + (kind === 'villa' ? 0 : W * 0.15), 2.9 + (kind === 'villa' ? 0 : W * 0.15), -d / 2 - 12, -d / 2 - 7.5) : null;
  // price: the kind, its size, the boulevard and the first blocks from the gate dearer, the pool
  const raw = kind === 'bungalow' ? 100_000 + r(16) * 55_000 : kind === 'maison' ? 185_000 + r(16) * 115_000 : 390_000 + r(16) * 230_000;
  const price = Math.max(MIN_HOME_PRICE, round5k(raw * (st.main ? 1.06 : 1) * (z > -1500 ? 1.04 : 1) + (base.pool && kind !== 'villa' ? 25_000 : 0)));
  const bedrooms = kind === 'bungalow' ? 2 + Math.floor(r(17) * 2) : kind === 'maison' ? 3 + Math.floor(r(17) * 2) : 4 + Math.floor(r(17) * 3);
  const bathrooms = kind === 'bungalow' ? 1 : kind === 'maison' ? 2 : 3 + Math.floor(r(18) * 2);
  const area = Math.round(w * d * h.storeys + (kind === 'villa' ? 40 : 0));
  // the street's number: even on one side, odd on the other, growing from where the street starts
  const t0 = alongX ? Math.min(st.a.x, st.b.x) : -Math.max(st.a.z, st.b.z);
  const along = alongX ? t - t0 : -t - t0;
  const number = Math.max(1, Math.round(along / 10)) * 2 + (sg < 0 ? 1 : 0);
  const streetName = st.name;
  out.push({
    ...h, number, kind, address: `${number}, ${streetName.charAt(0).toLowerCase()}${streetName.slice(1)}`, streetName, price, forSale: r(19) < 0.17,
    bedrooms, bathrooms, area, land: LOT_W * LOT_DEPTH, garageX, garageDoorW, garageZ, boxes, drive, poolRect, height: kind === 'bungalow' ? BUNGALOW_HEIGHT : MODEL_HEIGHT,
  });
}

/** Homes along a street between `lo` and `hi` (its axis coordinate), on both sides, clear of the lamps where the drive crosses the pavement. */
function row(st: ResStreet, lo: number, hi: number) {
  const n = Math.floor((hi - lo) / LOT_W);
  if (n < 1) return;
  const start = lo + (hi - lo - n * LOT_W) / 2 + LOT_W / 2;
  const alongX = st.a.z === st.b.z;
  for (const sg of [-1, 1] as const) {
    for (let k = 0; k < n; k++) {
      let t = start + k * LOT_W;
      // (a lamp where the drive would cross the pavement: the house moves a little along)
      const edge = st.half + RES_WALK - 0.45;
      for (const shift of [0, 6, -6, 12, -12]) {
        const tt = t + shift;
        const ok = !lampsNear(alongX ? tt : st.a.x + sg * edge, alongX ? st.a.z + sg * edge : tt, 9);
        if (ok) {
          t = tt;
          break;
        }
      }
      home(st, t, sg);
    }
  }
}

const BOULEVARD = RES_STREETS.find((s) => s.main)!;
{
  // the boulevard (its axis coordinate: z), from the gate to the last avenue, away from the crossings
  const zs = [-60 + CROSS_GAP, ...RES_AVENUE_Z];
  for (let i = 0; i + 1 < zs.length; i++) row(BOULEVARD, zs[i + 1] + CROSS_GAP, zs[i] - CROSS_GAP);
}
for (const st of RES_STREETS.filter((s) => s.avenue)) {
  row(st, -AVENUE_REACH + CROSS_GAP, -CROSS_GAP);
  row(st, CROSS_GAP, AVENUE_REACH - CROSS_GAP);
}

export const RES_HOMES: ResHome[] = out;
export const resHome = (id: number): ResHome | undefined => RES_HOMES[id];
export const RES_HOMES_FOR_SALE = RES_HOMES.filter((h) => h.forSale);

/** The street trees that stay (none on a drive or a house), and a tree or two in the gardens (local). */
export const RES_TREES: { x: number; z: number; k: number }[] = (() => {
  const inR = (x: number, z: number, b: Rect, m: number) => x > b.x0 - m && x < b.x1 + m && z > b.z0 - m && z < b.z1 + m;
  const kept = RES_STREET_TREES.filter((t) => !onResStore(t.x, t.z, 1.5) && !RES_HOMES.some((h) => inR(t.x, t.z, h.drive, 1.2) || h.boxes.some((b) => inR(t.x, t.z, b, 1.5))));
  for (const h of RES_HOMES) {
    const n = hash(h.id, 71) < 0.5 ? 1 : 2;
    for (let i = 0; i < n; i++) {
      const p = homeToLocal(h, (i ? 1 : -1) * (LOT_W / 2 - 4 - hash(h.id, 72 + i) * 6), -h.d / 2 - 15 - hash(h.id, 74 + i) * 12);
      if (h.poolRect && inR(p.x, p.z, h.poolRect, 3)) continue;
      kept.push({ x: p.x, z: p.z, k: 0.8 + hash(h.id, 76 + i) * 0.5 });
    }
  }
  return kept;
})();

// (the lots by cells of 64 m: a point's home found at once)
const CELL = 64;
const grid = new Map<number, ResHome[]>();
for (const h of RES_HOMES) {
  for (let i = Math.floor(h.lot.x0 / CELL); i <= Math.floor(h.lot.x1 / CELL); i++) {
    for (let j = Math.floor(h.lot.z0 / CELL); j <= Math.floor(h.lot.z1 / CELL); j++) {
      const k = (i + 512) * 1024 + (j + 512);
      let l = grid.get(k);
      if (!l) grid.set(k, (l = []));
      l.push(h);
    }
  }
}

/** The home whose lot holds a local point (null: none). */
export function homeAt(x: number, z: number): ResHome | null {
  const l = grid.get((Math.floor(x / CELL) + 512) * 1024 + (Math.floor(z / CELL) + 512));
  if (l) for (const h of l) if (x >= h.lot.x0 && x <= h.lot.x1 && z >= h.lot.z0 && z <= h.lot.z1) return h;
  return null;
}

/** Local → house frame (the inverse of homeToLocal). */
export function localToHome(h: { x: number; z: number; facing: Facing }, x: number, z: number): { x: number; z: number } {
  const f = FACING_DIR[h.facing], dx = x - h.x, dz = z - h.z;
  return { x: f.z * dx - f.x * dz, z: f.x * dx + f.z * dz };
}

/** The floor of a house at a local point, above the lot (null: not on a house, its step or terrace). */
export function homeFloorAt(x: number, z: number): number | null {
  const h = homeAt(x, z);
  if (!h) return null;
  const p = localToHome(h, x, z);
  return planFloor(planOf(h), p.x, p.z);
}
setHomeFloors(homeFloorAt);
