// Where the city's buildings stand on their blocks (the ground floor of what
// CityBuilder builds, same rules and same hashes) and their doors: points on
// the facades that face a street, where the people of the city go in and come
// out. Pure data (no three.js): the NPCs and the tests use it.
//
// Keep in step with CityBuilder's "Content of the block" (downtown, midtown,
// residential): a footprint here is the box of a building's lowest volume.
import { getDistrict, hash2 } from './world';
import { LOOP_BOXES, LOOP_STYLES } from './loopBoxes';

/** A building's ground floor: centre and size (w along x, d along z). */
export interface Footprint {
  cx: number;
  cz: number;
  w: number;
  d: number;
  /** A house or a row house (a home), or a tower / office / shop building. */
  home: boolean;
}

/** A door on a facade: the point on the wall, the way out (unit normal), the block. */
export interface Door {
  x: number;
  z: number;
  nx: number;
  nz: number;
  bx: number;
  bz: number;
  home: boolean;
}

/** A volume of a real building of the Loop: middle (world), size, foot and height above the pavement. */
export interface LoopBox { cx: number; cz: number; w: number; d: number; from: number; h: number; style: (typeof LOOP_STYLES)[number] }
export const WILLIS = { x: -210, z: 150, name: 'Willis Tower', top: 221 };
// Its nine tubes (north first), as high as the real ones stop: 50, 66, 90 floors and the roof (half size)
const WILLIS_TUBES = [104, 184, 135, 221, 221, 184, 135, 184, 104];

/**
 * The city's 8 x 8 blocks in the middle are the Loop, the centre of Chicago
 * (real buildings, half as high, one real block on each block: loopBoxes.ts).
 * null: elsewhere, or a place of the game stands there (store, station, park…).
 */
export function loopBuildings(bx: number, bz: number): LoopBox[] | null {
  const l = LOOP_BOXES[`${bx},${bz}`], d = getDistrict(bx, bz);
  if (!l || (d !== 'downtown' && d !== 'midtown')) return null;
  if (bx === WILLIS.x && bz === WILLIS.z) {
    const t = 26 / 3, low = 104;
    return [
      { cx: bx, cz: bz, w: 26, d: 26, from: 0, h: low, style: 'steel' },
      ...WILLIS_TUBES.flatMap((h, i): LoopBox[] => (h > low ? [{ cx: bx + ((i % 3) - 1) * t, cz: bz + (Math.floor(i / 3) - 1) * t, w: t, d: t, from: low, h: h - low, style: 'steel' }] : [])),
    ];
  }
  return l.map(([x, z, w, d_, h, s]) => ({ cx: bx + x, cz: bz + z, w, d: d_, from: 0, h, style: LOOP_STYLES[s] }));
}

/** Footprints of the buildings of block (bx, bz) (none on parks, plazas, stores…). */
export function blockFootprints(bx: number, bz: number): Footprint[] {
  const district = getDistrict(bx, bz);
  const r = hash2(bx, bz, 1);
  const r2 = hash2(bx, bz, 2);
  const out: Footprint[] = [];
  const loop = loopBuildings(bx, bz);
  if (loop) return loop.filter((b) => !b.from).map(({ cx, cz, w, d }) => ({ cx, cz, w, d, home: false }));
  const add = (cx: number, cz: number, w: number, d: number, home = false) => out.push({ cx, cz, w, d, home });
  if (district === 'downtown') {
    if (r < 0.35) add(bx, bz, 22 + r2 * 6, 22 + hash2(bx, bz, 4) * 6);
    else if (r < 0.6) add(bx, bz, 28, 28);
    else if (r < 0.8) {
      add(bx - 7, bz, 13, 26);
      add(bx + 7, bz, 13, 26);
    } else add(bx, bz, 26, 26);
  } else if (district === 'midtown') {
    if (r < 0.55) add(bx, bz, 26, 26);
    else if (r < 0.82) {
      const n = r2 > 0.5 ? 3 : 2;
      const w = 28 / n;
      for (let i = 0; i < n; i++) add(bx - 14 + w * (i + 0.5), bz, w - 0.6, 26);
    } else add(bx, bz, 24, 24);
  } else if (district === 'residential') {
    const distC = Math.max(Math.abs(bx), Math.abs(bz));
    if (distC > 470 && r < 0.5) {
      // detached houses with their gardens
      for (const [dx, dz] of [[-7, -7], [7, -7], [-7, 7], [7, 7]]) add(bx + dx, bz + dz, 9, 9, true);
    } else {
      // brownstone rows along two opposite streets
      const alongX = r2 > 0.5;
      for (const side of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          const off = -10.5 + i * 7;
          add(alongX ? bx + off : bx + side * 8.5, alongX ? bz + side * 8.5 : bz + off, alongX ? 6.8 : 11, alongX ? 11 : 6.8, true);
        }
      }
    }
  }
  return out;
}

/** Faces this far (m) or more from the block centre face a street (the others are back walls). */
const OUTER_FACE = 11;

/**
 * Doors of block (bx, bz): on every facade that faces a street, in its
 * middle (and a quarter of the way from each end on the long ones).
 */
export function blockDoors(bx: number, bz: number): Door[] {
  const out: Door[] = [];
  const all = blockFootprints(bx, bz);
  for (const f of all) {
    const faces: [number, number, number, number, number][] = [
      // centre of the face (x, z), outward normal, length
      [f.cx, f.cz + f.d / 2, 0, 1, f.w],
      [f.cx, f.cz - f.d / 2, 0, -1, f.w],
      [f.cx + f.w / 2, f.cz, 1, 0, f.d],
      [f.cx - f.w / 2, f.cz, -1, 0, f.d],
    ];
    for (const [x, z, nx, nz, len] of faces) {
      const out_ = nx !== 0 ? (x - bx) * nx : (z - bz) * nz;
      if (out_ < OUTER_FACE) continue;
      const along = len >= 20 ? [-len / 4, 0, len / 4] : [0];
      // (a narrow face, or another building in front of it: no door)
      const open = (x_: number, z_: number) => !all.some((o) => o !== f && Math.abs(x_ - o.cx) < o.w / 2 + 0.6 && Math.abs(z_ - o.cz) < o.d / 2 + 0.6);
      if (len < 3) continue;
      for (const a of along) if (open(x + nz * a + nx * 0.7, z + nx * a + nz * 0.7)) out.push({ x: x + nz * a, z: z + nx * a, nx, nz, bx, bz, home: f.home });
    }
  }
  return out;
}

const doorCache = new Map<string, Door[]>();
/** blockDoors, remembered (the layout never changes). */
export function doorsOf(bx: number, bz: number): Door[] {
  const key = `${bx},${bz}`;
  let d = doorCache.get(key);
  if (!d) doorCache.set(key, (d = blockDoors(bx, bz)));
  return d;
}
