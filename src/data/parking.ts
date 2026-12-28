// TENZA Store car parks: each store has one on the block beside it (the
// store's local (+60, 0) block, turned like the store). On the street side,
// two groups of hoverboard bays with their lit rails and two charging posts
// (the rider's board snaps into a free bay when they step off there); behind,
// two rows of car bays round an aisle, some of them taken by parked cars; at
// the back a planted strip with lamps; a P sign with the TENZA logo at the
// corner nearest the store. Pure data (no three.js): the builder, the
// physics, the NPCs, the maps and the tests use it.
//
// Local frame of a car park: origin at its block centre on the slab, axes as
// its store's (+z = towards the street in front of the store).
import { CITY_STORES, TENZA_STORES, toLocal, toWorld, trackBlock, type TenzaStoreDef } from './store';

export interface TenzaLotDef {
  id: string;
  name: string;
  store: TenzaStoreDef;
  /** Centre of its block, and the store's quarter turns (see TenzaStoreDef). */
  x: number;
  z: number;
  dir: 0 | 1 | 2 | 3;
}

/** The car park's block is this far along the store's local +x. */
export const LOT_OFFSET = 60;

export const TENZA_LOTS: TenzaLotDef[] = CITY_STORES.map((st) => {
  const c = toWorld(st, LOT_OFFSET, 0);
  return { id: `${st.id}-P`, name: `Parking ${st.name}`, store: st, x: c.x, z: c.z, dir: st.dir };
});

// (a car park has the fields toWorld / toLocal read: x, z, dir)
export const lotToWorld = (lot: TenzaLotDef, lx: number, lz: number) => toWorld(lot as unknown as TenzaStoreDef, lx, lz);
export const lotToLocal = (lot: TenzaLotDef, x: number, z: number) => toLocal(lot as unknown as TenzaStoreDef, x, z);
/** Local heading → world heading. */
export const lotHeading = (lot: TenzaLotDef, h: number) => h + (lot.dir * Math.PI) / 2;

const near = (a: number, b: number) => Math.abs(a - b) < 1;
/** A car park's block (no ordinary building is built there). */
export const isLotBlock = (bx: number, bz: number) => TENZA_LOTS.some((l) => near(l.x, bx) && near(l.z, bz));
export const lotOfBlock = (bx: number, bz: number) => TENZA_LOTS.find((l) => near(l.x, bx) && near(l.z, bz)) ?? null;

/** The car park whose block holds this point (kerb included), if any. */
export function lotAt(x: number, z: number): TenzaLotDef | null {
  for (const l of TENZA_LOTS) if (Math.abs(x - l.x) <= 18 && Math.abs(z - l.z) <= 18) return l;
  return null;
}

/** TENZA's own ground (stores, their car parks and test tracks) is heated: neither snow nor ice stays on it. */
export const heatedAt = (x: number, z: number): boolean =>
  lotAt(x, z) !== null || TENZA_STORES.some((s) => Math.max(Math.abs(x - s.x), Math.abs(z - s.z)) <= (s.mini ? 9 : 15)) || CITY_STORES.some((s) => {
    const b = trackBlock(s);
    return Math.abs(x - b.x) <= 15 && Math.abs(z - b.z) <= 15;
  });

// --- Layout (local) ---------------------------------------------------------------------------
/** The asphalt: |x|, |z| ≤ LOT_HALF (the pavement ring round it is the city's). */
export const LOT_HALF = 14;
/** Hoverboard bays: two groups of 7 on the street side, nose towards the street (room to walk between the boards). */
export const BOARD_BAY = { w: 1.6, l: 2.6, z: 10.9 };
export const BOARD_BAYS: { x: number; z: number }[] = [];
for (const s of [-1, 1]) for (let i = 0; i < 7; i++) BOARD_BAYS.push({ x: s * (3.4 + i * BOARD_BAY.w), z: BOARD_BAY.z });
/** A lit hoop in front of each board's nose: its two posts are this far from the bay's middle. */
export const BOARD_HOOP_Z = 12.55;
export const BOARD_HOOP_HALF = 0.35;
/** Charging posts, one at the inner end of each group (reached from the bays and the walkway). */
export const LOT_POSTS: { x: number; z: number }[] = [{ x: -2.05, z: 12.55 }, { x: 2.05, z: 12.55 }];
/** The walkway between the two groups, from the pavement down to the aisle. */
export const WALKWAY_HALF = 1.8;
/** Car bays (2.6 × 5.2 m): row A nose to the street (the middle two left for the walkway), row B nose to the back. */
export const CAR_BAY = { w: 2.6, l: 5.2 };
export const CAR_ROW_A_Z = 4.4;
export const CAR_ROW_B_Z = -6.8;
/** The aisle between the rows (its centre line, along x), and where cars leave it (the +x side). */
export const AISLE = { z0: -4.2, z1: 1.8, z: -1.2 };
export interface CarBay {
  x: number;
  z: number;
  /** Local heading of a car parked there: 0 = nose to the street (+z), π = nose to the back. */
  h: number;
}
export const CAR_BAYS: CarBay[] = [];
for (let i = 0; i < 10; i++) {
  const x = -11.7 + i * CAR_BAY.w;
  if (i !== 4 && i !== 5) CAR_BAYS.push({ x, z: CAR_ROW_A_Z, h: 0 });
}
for (let i = 0; i < 10; i++) CAR_BAYS.push({ x: -11.7 + i * CAR_BAY.w, z: CAR_ROW_B_Z, h: Math.PI });
/** Lamps (two heads each), trees of the back strip, the P sign. */
export const LOT_LAMPS: { x: number; z: number }[] = [{ x: -7.8, z: 7.4 }, { x: 7.8, z: 7.4 }, { x: -7.8, z: -10.6 }, { x: 7.8, z: -10.6 }];
export const LOT_TREES: { x: number; z: number }[] = [{ x: -11.7, z: -12 }, { x: -3.9, z: -12 }, { x: 3.9, z: -12 }, { x: 11.7, z: -12 }];
export const LOT_SIGN = { x: -13.2, z: 13.2 };
/** Pavement ring of the block (walkers' path), as in the city. */
const RING = 15.4;

// --- What is parked there --------------------------------------------------------------------
/** Car types (CarModels' CarType) and the paints of the cars parked by the city's people. */
export type LotCarType = 'taxi' | 'police' | 'sedan' | 'suv' | 'van';
export const LOT_PAINTS = [
  0xf8fafc, 0x0f172a, 0x94a3b8, 0x475569, 0xdc2626, 0x1d4ed8, 0x0e7490, 0x15803d, 0xd6c7a8, 0xea580c, 0x7c3aed, 0x9f1239, 0xfacc15, 0x334155,
];

/** Deterministic hash in [0, 1) (data/world's hash2: not imported, world.ts reads this file). */
function h2(a: number, b: number, seed: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7 + seed * 74.7) * 43758.5453123;
  return s - Math.floor(s);
}

export interface ParkedCar {
  bay: number;
  type: LotCarType;
  paint: number;
}

const carCache = new Map<string, ParkedCar[]>();
/** The cars parked in a car park (the same in every game: from its position). */
export function parkedCars(lot: TenzaLotDef): ParkedCar[] {
  let list = carCache.get(lot.id);
  if (list) return list;
  list = [];
  for (let i = 0; i < CAR_BAYS.length; i++) {
    if (h2(lot.x, lot.z, 300 + i) > 0.68) continue;
    const r = h2(lot.x, lot.z, 330 + i);
    const type: LotCarType = r < 0.46 ? 'sedan' : r < 0.76 ? 'suv' : r < 0.88 ? 'van' : r < 0.97 ? 'taxi' : 'police';
    const paint = type === 'taxi' ? 0xfacc15 : type === 'police' ? 0x1d4ed8 : LOT_PAINTS[Math.floor(h2(lot.x, lot.z, 360 + i) * LOT_PAINTS.length) % LOT_PAINTS.length];
    list.push({ bay: i, type, paint });
  }
  carCache.set(lot.id, list);
  return list;
}

/** Bays where the city's people left their boards (indices into BOARD_BAYS), and a number to pick each board. */
export function parkedBoards(lot: TenzaLotDef): { bay: number; pick: number }[] {
  const out: { bay: number; pick: number }[] = [];
  for (let i = 0; i < BOARD_BAYS.length; i++) if (h2(lot.x, lot.z, 400 + i) < 0.3) out.push({ bay: i, pick: h2(lot.x, lot.z, 430 + i) });
  return out;
}

/** World pose of a car bay (heading of the car parked there). */
export function carBayPose(lot: TenzaLotDef, i: number): { x: number; z: number; heading: number } {
  const b = CAR_BAYS[i];
  const p = lotToWorld(lot, b.x, b.z);
  return { x: p.x, z: p.z, heading: lotHeading(lot, b.h) };
}

/** World pose of a hoverboard bay (nose to the street, like the stores' racks). */
export function boardBayPose(lot: TenzaLotDef, i: number): { x: number; z: number; heading: number } {
  const b = BOARD_BAYS[i];
  const p = lotToWorld(lot, b.x, b.z);
  return { x: p.x, z: p.z, heading: lotHeading(lot, 0) };
}

/** On the hoverboard bays of a car park (the street side, pavement included): where riding up offers to park. */
export function atLotBays(lot: TenzaLotDef, x: number, z: number): boolean {
  const l = lotToLocal(lot, x, z);
  return Math.abs(l.x) <= LOT_HALF + 0.5 && l.z >= BOARD_BAY.z - BOARD_BAY.l && l.z <= 18;
}

/** Stepping off this near (m) to a free hoverboard bay: the board goes into it. */
export const BAY_REACH = 4.5;

/**
 * The free hoverboard bay nearest to (x, z) in a car park (world pose), or
 * null when none is within reach; `taken` holds bays already in use.
 */
export function nearestFreeBay(lot: TenzaLotDef, x: number, z: number, taken: ReadonlySet<number> = new Set(), reach = BAY_REACH): { bay: number; x: number; z: number; heading: number } | null {
  const l = lotToLocal(lot, x, z);
  let best = -1, bd = reach;
  BOARD_BAYS.forEach((b, i) => {
    if (taken.has(i)) return;
    const d = Math.hypot(b.x - l.x, b.z - l.z);
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  if (best < 0) return null;
  return { bay: best, ...boardBayPose(lot, best) };
}

/** The bays the city's boards take (parkedBoards), for nearestFreeBay. */
export function takenBays(lot: TenzaLotDef): Set<number> {
  return new Set(parkedBoards(lot).map((b) => b.bay));
}

// --- Ways through (walkers) ---------------------------------------------------------------------
/** Where walkers leave / join the pavement ring: the walkway's end on the street side (local). */
export const LOT_GATE = { x: 0, z: RING };

/** Walking from the pavement to the driver's door of the car in bay i (local points). */
export function walkToCar(i: number): { x: number; z: number }[] {
  const b = CAR_BAYS[i];
  // the driver's door: on the car's left (nose +z: +x side; nose -z: -x side), a little ahead of its middle
  const side = b.h === 0 ? 1 : -1;
  const doorX = b.x + side * (CAR_BAY.w / 2);
  const doorZ = b.z + (b.h === 0 ? 0.3 : -0.3);
  const aisleZ = b.h === 0 ? AISLE.z1 - 0.8 : AISLE.z;
  return [{ x: LOT_GATE.x, z: LOT_GATE.z }, { x: 0, z: aisleZ }, { x: doorX, z: aisleZ }, { x: doorX, z: doorZ }];
}

/** Walking from the pavement to the side of the board in hoverboard bay i (local points). */
export function walkToBoard(i: number): { x: number; z: number }[] {
  const b = BOARD_BAYS[i];
  const side = b.x > 0 ? -1 : 1; // on the walkway's side of the board, between it and the next one
  const x = b.x + (side * BOARD_BAY.w) / 2;
  return [{ x: LOT_GATE.x, z: LOT_GATE.z }, { x: 0, z: BOARD_HOOP_Z + 0.9 }, { x, z: BOARD_HOOP_Z + 0.9 }, { x, z: b.z }];
}

// --- Driving off (a driver got in) -----------------------------------------------------------
/** The street on the car park's +x side: its centre line (local x) and the lane the cars join (outer lane, see world's LANE_OUTER_CENTER). */
export const EXIT_ROAD_X = 30;
export const EXIT_LANE_X = EXIT_ROAD_X - 7;
/** Where a car waits for a gap before pulling out (local x of its centre, its nose at the kerb). */
export const EXIT_HOLD_X = 15.2;
/** Cars keep to the right in the aisle: going out on this side of its middle, coming in on the other. */
export const AISLE_HALF_LINE = 1.3;

/**
 * The way out of car bay i (local points of the car's centre): backing out
 * into the aisle (the car's back first, its nose ending towards the way
 * out), along the aisle, across the pavement, a right turn into the near lane
 * of the street and a few metres along it. `rev`: metres driven in reverse;
 * `hold`: the point where it waits for a gap in the traffic.
 */
export function leavePath(i: number): { pts: { x: number; z: number }[]; rev: number; hold: number } {
  const b = CAR_BAYS[i];
  // (the right half of the aisle going out, towards +x; the back row backs out to the middle
  // of the aisle only, clear of the cars facing it, and moves over pulling away)
  const az = AISLE.z + AISLE_HALF_LINE;
  const zr = b.h === 0 ? az : AISLE.z;
  const ex = Math.max(b.x - 4.2, -12.6);
  const pts: { x: number; z: number }[] = [];
  const N = 10;
  for (let k = 0; k <= N; k++) {
    const t = k / N, u = 1 - t;
    pts.push({ x: u * u * b.x + 2 * u * t * b.x + t * t * ex, z: u * u * b.z + 2 * u * t * zr + t * t * zr });
  }
  let rev = 0;
  for (let k = 1; k < pts.length; k++) rev += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].z - pts[k - 1].z);
  if (zr !== az) pts.push({ x: ex + 5, z: az });
  pts.push({ x: EXIT_HOLD_X, z: az });
  const hold = pts.length - 1;
  // the right turn: a quarter circle into the lane (radius = from the hold line's x to the lane)
  const r = EXIT_LANE_X - (EXIT_HOLD_X + 2);
  pts.push({ x: EXIT_HOLD_X + 2, z: az });
  for (let k = 1; k <= 6; k++) {
    const a = (k / 6) * (Math.PI / 2);
    pts.push({ x: EXIT_HOLD_X + 2 + r * Math.sin(a), z: az + r - r * Math.cos(a) });
  }
  pts.push({ x: EXIT_LANE_X, z: az + r + 4.5 });
  return { pts, rev, hold };
}

/**
 * The way in to car bay i (local points of the car's centre), for a car of
 * the street's near lane (going +z, the car park on its right): from 18 m
 * before the driveway, a right turn across the pavement, along the aisle and
 * nose first into the bay. `start`: the lane's local z where it leaves it.
 */
export function arrivePath(i: number): { pts: { x: number; z: number }[]; start: number } {
  const b = CAR_BAYS[i];
  // (the right half of the aisle coming in, towards -x)
  const az = AISLE.z - AISLE_HALF_LINE;
  const r = EXIT_LANE_X - (EXIT_HOLD_X + 2);
  const start = az - r - 18;
  const pts: { x: number; z: number }[] = [{ x: EXIT_LANE_X, z: start }, { x: EXIT_LANE_X, z: az - r }];
  for (let k = 1; k <= 6; k++) {
    const a = (k / 6) * (Math.PI / 2);
    pts.push({ x: EXIT_LANE_X - r + r * Math.cos(a), z: az - r + r * Math.sin(a) });
  }
  // along the aisle, then a curve into the bay (left for row A, right for row B)
  const ex = Math.min(b.x + 4.2, EXIT_HOLD_X);
  pts.push({ x: ex, z: az });
  const N = 10;
  for (let k = 1; k <= N; k++) {
    const t = k / N, u = 1 - t;
    pts.push({ x: u * u * ex + 2 * u * t * b.x + t * t * b.x, z: u * u * az + 2 * u * t * az + t * t * b.z });
  }
  return { pts, start };
}

/** Every point of a walk inside the car park keeps off the cars, boards, posts and lamps (tests). */
export function lotWalkClear(pts: { x: number; z: number }[], skipCarBay = -1): boolean {
  const step = 0.25;
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1], b = pts[k];
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step));
    for (let j = 0; j <= n; j++) {
      const x = a.x + ((b.x - a.x) * j) / n, z = a.z + ((b.z - a.z) * j) / n;
      for (let i = 0; i < CAR_BAYS.length; i++) {
        if (i === skipCarBay) continue;
        const c = CAR_BAYS[i];
        if (Math.abs(x - c.x) < 1.15 && Math.abs(z - c.z) < 2.5) return false;
      }
      for (const p of [...LOT_POSTS, ...LOT_LAMPS]) if (Math.hypot(x - p.x, z - p.z) < 0.4) return false;
      for (const bb of BOARD_BAYS) {
        if (Math.abs(x - bb.x) < 0.5 && Math.abs(z - bb.z) < 1.2) return false;
        for (const s of [-1, 1]) if (Math.hypot(x - (bb.x + s * BOARD_HOOP_HALF), z - BOARD_HOOP_Z) < 0.3) return false;
      }
    }
  }
  return true;
}
