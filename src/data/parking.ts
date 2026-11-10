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
import { TENZA_STORES, toLocal, toWorld, type TenzaStoreDef } from './store';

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

export const TENZA_LOTS: TenzaLotDef[] = TENZA_STORES.map((st) => {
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
