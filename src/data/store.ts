// TENZA Stores: the brand's own shops in the city, the only place where the
// shop is (boards, accessories, chargers, customisation, the rider's looks).
// Each has its workshop counter (a full service station), its charging
// corner and, on the block behind it, a test track. Shared by the 3D world,
// the physics, the maps, the phone and the tests (no three.js here).
//
// Every store is the same building turned a quarter turn at a time, so its
// colliders stay axis-aligned boxes. Local frame of a store: origin at its
// block centre on the slab (y = 0 is the pavement), +z = out of the facade
// (the entrance), +x = on the right of someone facing the back wall.
import type { ChargingStationDef } from './stations';
import { HOVERBOARD_MODELS } from './hoverboards';
import { ER_STORE_LOCAL, erWorld } from './erables';
import { RES_STORES_LOCAL, resWorld } from './residential';

export interface TenzaStoreDef {
  id: string;
  name: string;
  /** Centre of its block (block centres are 30 + 60k). */
  x: number;
  z: number;
  /** Quarter turns of the facade: 0 = towards +z (south), 1 = +x (east), 2 = -z (north), 3 = -x (west). */
  dir: 0 | 1 | 2 | 3;
  /**
   * A small neighbourhood store (Les Érables, the Quartier des Cèdres): the same shop and its racks,
   * but no test track behind it and no car park beside it (not on the city's
   * block grid: x, z are its own centre).
   */
  mini?: boolean;
}

/** Block size (data/world: BLOCK_SIZE; not imported, world.ts reads this file). */
const BLOCK = 60;

// Each store faces the busiest street next to it; its test track is on the
// block right behind it.
export const TENZA_STORES: TenzaStoreDef[] = [
  { id: 'TENZA-STORE-01', name: 'TENZA Store Downtown', x: 30, z: -30, dir: 0 },
  { id: 'TENZA-STORE-02', name: 'TENZA Store Nord', x: 30, z: -330, dir: 3 },
  { id: 'TENZA-STORE-03', name: 'TENZA Store Sud', x: -30, z: 330, dir: 1 },
  { id: 'TENZA-STORE-04', name: 'TENZA Store Est', x: 330, z: -30, dir: 0 },
  { id: 'TENZA-STORE-05', name: 'TENZA Store Ouest', x: -330, z: 30, dir: 2 },
  { id: 'TENZA-STORE-06', name: 'TENZA Store Nord-Est', x: 330, z: -330, dir: 0 },
  { id: 'TENZA-STORE-07', name: 'TENZA Store Nord-Ouest', x: -330, z: -330, dir: 0 },
  { id: 'TENZA-STORE-08', name: 'TENZA Store Sud-Est', x: 270, z: 390, dir: 2 },
  { id: 'TENZA-STORE-09', name: 'TENZA Store Sud-Ouest', x: -270, z: 390, dir: 2 },
  // Les Érables, east quarter: on Rue des Tilleuls, between Rue des Peupliers and Rue des Ormes, facing north
  { id: 'TENZA-STORE-10', name: 'TENZA Store Les Érables', ...erWorld(ER_STORE_LOCAL.x, ER_STORE_LOCAL.z), dir: 2, mini: true },
  // Quartier des Cèdres: two small ones on the boulevard
  ...RES_STORES_LOCAL.map((s): TenzaStoreDef => ({ id: s.id, name: s.name, ...resWorld(s.x, s.z), dir: s.dir, mini: true })),
];
/** Stores with a test track and a car park (the city's). */
export const CITY_STORES = TENZA_STORES.filter((s) => !s.mini);
/** A store with a test track (the small neighbourhood store has none). */
export const hasTestTrack = (st: TenzaStoreDef | undefined | null): boolean => Boolean(st && !st.mini);

export const getStore = (id: string | null | undefined): TenzaStoreDef | undefined => TENZA_STORES.find((s) => s.id === id);

// --- Frames ----------------------------------------------------------------------------------
const COS = [1, 0, -1, 0];
const SIN = [0, 1, 0, -1];

/** Yaw of the store (rotation about y taking local +z to the facade's direction). */
export const storeYaw = (st: TenzaStoreDef) => (st.dir * Math.PI) / 2;

/** Local point of a store → world (x, z). */
export function toWorld(st: TenzaStoreDef, lx: number, lz: number): { x: number; z: number } {
  const c = COS[st.dir], s = SIN[st.dir];
  return { x: st.x + lx * c + lz * s, z: st.z - lx * s + lz * c };
}

/** World point → the store's local frame. */
export function toLocal(st: TenzaStoreDef, x: number, z: number): { x: number; z: number } {
  const c = COS[st.dir], s = SIN[st.dir];
  const dx = x - st.x, dz = z - st.z;
  return { x: dx * c - dz * s, z: dx * s + dz * c };
}

/** Local heading (0 = towards +z, the facade) → world heading (forward = (sin h, cos h)). */
export const toWorldHeading = (st: TenzaStoreDef, h: number) => h + storeYaw(st);
export const toLocalHeading = (st: TenzaStoreDef, h: number) => h - storeYaw(st);

/** A local box → its world box (stays axis-aligned: quarter turns). */
export function worldBox(st: TenzaStoreDef, x0: number, x1: number, z0: number, z1: number): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const a = toWorld(st, x0, z0), b = toWorld(st, x1, z1);
  return { minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x), minZ: Math.min(a.z, b.z), maxZ: Math.max(a.z, b.z) };
}

// --- The building ----------------------------------------------------------------------------
/** Outer faces (local): 26 m wide, 21 m deep, 8 m high. */
export const STORE_X = 13;
export const STORE_BACK = -13.8;
export const STORE_FRONT = 7.2;
export const STORE_H = 8;
export const WALL_T = 0.3;
/** Inside faces of the walls. */
export const IN_X = STORE_X - WALL_T;
export const IN_BACK = STORE_BACK + WALL_T;
export const IN_FRONT = STORE_FRONT - WALL_T;
/** The 4 m sliding door in the middle of the facade, and how near (m) a rider on foot opens it. */
export const DOOR_HALF = 2;
export const DOOR_OPEN_DIST = 3;
export const CEILING_Y = 7.4;
/** Built in detail within this distance (m), freed beyond the other one; the building is always there. */
export const INTERIOR_BUILD_DIST = 120;
export const INTERIOR_FREE_DIST = 200;

/** Inside the building (walls excluded)? */
export function insideStoreLocal(lx: number, lz: number, margin = 0): boolean {
  return Math.abs(lx) < IN_X - margin && lz > IN_BACK + margin && lz < IN_FRONT - margin;
}

/** The store whose inside holds this point, if any. */
export function storeAt(x: number, z: number): TenzaStoreDef | null {
  for (const st of TENZA_STORES) {
    if (Math.abs(x - st.x) > 16 || Math.abs(z - st.z) > 16) continue;
    const l = toLocal(st, x, z);
    if (insideStoreLocal(l.x, l.z)) return st;
  }
  return null;
}

/** The nearest store (straight line to its block centre). */
export function nearestStore(x: number, z: number): { store: TenzaStoreDef; dist: number } {
  let best = TENZA_STORES[0], bd = Infinity;
  for (const st of TENZA_STORES) {
    const d = Math.hypot(st.x - x, st.z - z);
    if (d < bd) {
      bd = d;
      best = st;
    }
  }
  return { store: best, dist: bd };
}

/** In front of the entrance, on the esplanade: where « Aller au TENZA Store » leads. */
export function storeWaypoint(st: TenzaStoreDef): { x: number; z: number; name: string } {
  const p = toWorld(st, 0, 11);
  return { x: p.x, z: p.z, name: st.name };
}

/** Where a rider back from the test track (or out of the shop) stands: before the door, facing it. */
export function storeFront(st: TenzaStoreDef): { x: number; z: number; heading: number } {
  const p = toWorld(st, 0, 8.6);
  return { x: p.x, z: p.z, heading: toWorldHeading(st, Math.PI) };
}

// --- Blocks ----------------------------------------------------------------------------------
/** Block centre of the test track (right behind the store). */
export function trackBlock(st: TenzaStoreDef): { x: number; z: number } {
  return toWorld(st, 0, -BLOCK);
}

const near = (a: number, b: number) => Math.abs(a - b) < 1;
/** A store's block (no ordinary building is built there). */
export const isStoreBlock = (bx: number, bz: number) => TENZA_STORES.some((s) => near(s.x, bx) && near(s.z, bz));
/** A test track's block. */
export const isTrackBlock = (bx: number, bz: number) => CITY_STORES.some((s) => {
  const t = trackBlock(s);
  return near(t.x, bx) && near(t.z, bz);
});

// --- Hoverboard parking (racks before the entrance) -------------------------------------------
/** Rack slots (local): boards side by side, nose towards the street. */
export const RACK_SLOTS: { x: number; z: number }[] = [];
for (const side of [-1, 1]) for (let i = 0; i < 4; i++) RACK_SLOTS.push({ x: side * (5.4 + i * 1.4), z: 10.3 });
/** Stepping off within this distance (m) of a rack: the board goes onto it. */
export const RACK_REACH = 6;

/** The rack slot nearest to a point in front of a store (world pose), or null when too far. */
export function nearestRackSlot(st: TenzaStoreDef, x: number, z: number, reach = RACK_REACH): { x: number; z: number; heading: number } | null {
  const l = toLocal(st, x, z);
  let best: { x: number; z: number } | null = null, bd = reach;
  for (const s of RACK_SLOTS) {
    const d = Math.hypot(s.x - l.x, s.z - l.z);
    if (d < bd) {
      bd = d;
      best = s;
    }
  }
  if (!best) return null;
  const p = toWorld(st, best.x, best.z);
  return { x: p.x, z: p.z, heading: storeYaw(st) };
}

/** In front of the store (esplanade and pavement): where riding up proposes to park. */
export function atStoreFront(st: TenzaStoreDef, x: number, z: number): boolean {
  const l = toLocal(st, x, z);
  return Math.abs(l.x) < STORE_X + 1 && l.z > STORE_FRONT - 0.2 && l.z < 18;
}

// --- Inside: the displays --------------------------------------------------------------------
/** The four long tables (local centre, 1.4 × 7 m, along z) and their height. */
export const TABLES = [-7.2, -2.4, 2.4, 7.2].map((x) => ({ x, z: -2.5, w: 1.4, d: 7 }));
export const TABLE_H = 0.9;
/** Showcases at the back for the legendary, mythic and ultimate boards: plinth (radius, height). */
export const SHOWCASE_SPOTS = [
  { x: -10.6, z: -12.0 }, { x: -7.4, z: -12.0 }, { x: -10.6, z: -8.9 }, { x: -7.4, z: -8.9 },
  { x: 7.4, z: -12.0 }, { x: 10.6, z: -12.0 }, { x: 10.6, z: -8.9 }, { x: 7.4, z: -8.9 },
];
export const PLINTH_R = 1.05;
export const PLINTH_H = 0.55;

export interface DisplaySlot {
  boardId: number;
  /** Local position of the board (its centre), its yaw and scale (the real model, smaller on the tables). */
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  kind: 'table' | 'showcase';
}

const PREMIUM = new Set(['legendaire', 'mythique', 'ultime']);
/**
 * The holiday showcases, either side of the way in (in every TENZA Store,
 * Les Érables and Nord included): the TENZA NEW YEAR 2027 on the left, the
 * TENZA NOËL 2026 on the right, turned towards the door.
 */
export const FESTIVE_SPOTS = [
  { boardId: 18, x: -7.0, z: 2.9, yaw: Math.PI / 2 + 0.6 },
  { boardId: 19, x: 6.2, z: 2.6, yaw: Math.PI / 2 - 0.6 },
];
const FESTIVE_IDS = new Set(FESTIVE_SPOTS.map((s) => s.boardId));
/** Legendary, mythic and ultimate boards (and the holiday ones) have their own showcase. */
export const isShowcaseBoard = (id: number) => FESTIVE_IDS.has(id) || PREMIUM.has(HOVERBOARD_MODELS.find((b) => b.id === id)?.rarity || '');

/**
 * Where every board of the catalogue is shown: TENZA classics on the first
 * tables then the Hoverboard-X line on the last one, by price; the premium
 * boards on the showcases at the back, by price.
 */
export function displaySlots(): DisplaySlot[] {
  const byPrice = (a: { price: number; id: number }, b: { price: number; id: number }) => a.price - b.price || a.id - b.id;
  const table = HOVERBOARD_MODELS.filter((b) => !PREMIUM.has(b.rarity || '')).sort(byPrice);
  const classic = table.filter((b) => b.category !== 'x');
  const x = table.filter((b) => b.category === 'x');
  const rows: number[][] = [[], [], [], []];
  const per = Math.ceil(classic.length / 3);
  classic.forEach((b, i) => rows[Math.min(2, Math.floor(i / per))].push(b.id));
  x.forEach((b) => rows[3].push(b.id));
  const out: DisplaySlot[] = [];
  rows.forEach((ids, ti) => {
    const t = TABLES[ti];
    const pitch = Math.min(2.4, (t.d - 0.6) / Math.max(1, ids.length));
    ids.forEach((id, i) => {
      out.push({ boardId: id, x: t.x, y: TABLE_H + 0.32, z: t.z + (i - (ids.length - 1) / 2) * pitch, yaw: Math.PI / 2, scale: 0.6, kind: 'table' });
    });
  });
  // the holiday boards (TENZA NEW YEAR 2027, TENZA NOËL 2026): their own showcases by the entrance
  FESTIVE_SPOTS.forEach((sp) => {
    if (HOVERBOARD_MODELS.some((b) => b.id === sp.boardId)) out.push({ boardId: sp.boardId, x: sp.x, y: PLINTH_H + 0.75, z: sp.z, yaw: sp.yaw, scale: 0.8, kind: 'showcase' });
  });
  HOVERBOARD_MODELS.filter((b) => PREMIUM.has(b.rarity || '') && !FESTIVE_IDS.has(b.id)).sort(byPrice).forEach((b, i) => {
    const s = SHOWCASE_SPOTS[i % SHOWCASE_SPOTS.length];
    out.push({ boardId: b.id, x: s.x, y: PLINTH_H + 0.75, z: s.z, yaw: Math.PI / 2 + (s.x < 0 ? -0.5 : 0.5), scale: 0.8, kind: 'showcase' });
  });
  return out;
}
export const DISPLAY_SLOTS = displaySlots();

// --- Inside: the other places ----------------------------------------------------------------
/** Accessories (and chargers) on the left wall, the studio and the fitting room at the front. */
export const ACCESSORY_WALL = { x: IN_X - 0.4, z0: -6.2, z1: -0.6 };
export const CHARGER_WALL = { x: IN_X - 0.4, z0: -0.2, z1: 3.2 };
export const STUDIO = { x: 9.8, z: 4.4, r: 1.3 };
export const FITTING = { x: -10.8, z: 5.0 };
export const ADVISOR = { x: -3.4, z: 5.2 };
/** The workshop's counter at the back (centre, length) and the zone in front of it. */
export const COUNTER = { x: 0, z: -10.2, w: 9, d: 0.9, h: 1.05 };
export const WORKSHOP_ZONE = { x0: -5.6, x1: 5.6, z0: -9.75, z1: -6.4 };
/** The charging corner along the right wall: four terminals, armchairs. */
export const CHARGE_SPOTS = [-5.2, -3.2, -1.2, 0.8].map((z) => ({ x: IN_X - 0.35, z }));
export const CHARGE_ZONE = { x0: 9.2, x1: IN_X, z0: -6.4, z1: 2 };
/** Armchairs of the charging corner (x, then their z) and the low table between them. */
export const ARMCHAIR_X = 10.6;
export const ARMCHAIRS = [-4.2, -0.2];
/** Power of the charging corner's terminals (kW). */
export const STORE_CHARGE_KW = 350;

export type StorePointId = `board:${number}` | 'accessories' | 'chargers' | 'custom' | 'character' | 'workshop' | 'charge' | 'advisor';
export interface StorePoint {
  id: StorePointId;
  x: number;
  z: number;
  /** How near (m) the rider must be. */
  reach: number;
}

/** Where E does something inside a store (local). */
export const STORE_POINTS: StorePoint[] = [
  ...DISPLAY_SLOTS.map((s): StorePoint => ({ id: `board:${s.boardId}`, x: s.x, z: s.z, reach: s.kind === 'showcase' ? 2.2 : 1.8 })),
  { id: 'accessories', x: -ACCESSORY_WALL.x, z: (ACCESSORY_WALL.z0 + ACCESSORY_WALL.z1) / 2, reach: 2 },
  { id: 'chargers', x: -CHARGER_WALL.x, z: (CHARGER_WALL.z0 + CHARGER_WALL.z1) / 2, reach: 2 },
  { id: 'custom', x: STUDIO.x, z: STUDIO.z, reach: STUDIO.r + 1.8 },
  { id: 'character', x: FITTING.x, z: FITTING.z, reach: 2.2 },
  { id: 'advisor', x: ADVISOR.x, z: ADVISOR.z, reach: 2.2 },
  ...[-3, 0, 3].map((x): StorePoint => ({ id: 'workshop', x, z: COUNTER.z + 1, reach: 1.9 })),
  { id: 'charge', x: CHARGE_SPOTS[1].x - 1, z: (CHARGE_SPOTS[1].z + CHARGE_SPOTS[2].z) / 2, reach: 3 },
];

/** Looking roughly towards a point (±75°) counts; right next to it, any way. */
const FACING_COS = Math.cos((75 * Math.PI) / 180);

/**
 * The store point the rider (local position, local heading) can use: the
 * nearest one within its reach that they look roughly towards.
 */
export function pickStorePoint(lx: number, lz: number, heading: number, points: readonly StorePoint[] = STORE_POINTS): StorePoint | null {
  const fx = Math.sin(heading), fz = Math.cos(heading);
  let best: StorePoint | null = null, bd = Infinity;
  for (const p of points) {
    const dx = p.x - lx, dz = p.z - lz;
    const d = Math.hypot(dx, dz);
    if (d > p.reach) continue;
    if (d > 0.6 && (dx * fx + dz * fz) / d < FACING_COS) continue;
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}

/** Where the rider stands in the store: the workshop (service station) or the charging corner. */
export function storeZoneLocal(lx: number, lz: number): 'workshop' | 'charge' | null {
  const inZ = (z: { x0: number; x1: number; z0: number; z1: number }) => lx >= z.x0 && lx <= z.x1 && lz >= z.z0 && lz <= z.z1;
  if (inZ(WORKSHOP_ZONE)) return 'workshop';
  if (inZ(CHARGE_ZONE)) return 'charge';
  return null;
}

/** The charging corner of a store as a charger of the game (charging terminal, VoltMap). */
export const storeChargerId = (st: TenzaStoreDef) => `${st.id}-CHARGE`;

/**
 * The stores in the chargers' list: the workshop (a service station, id =
 * the store's) and the charging corner. Their zones are worked out by
 * storeZoneLocal (their radius is 0 in the chargers' round test).
 */
export const STORE_CHARGERS: ChargingStationDef[] = TENZA_STORES.flatMap((st) => {
  const w = toWorld(st, WORKSHOP_ZONE.x0 / 2 + WORKSHOP_ZONE.x1 / 2, (WORKSHOP_ZONE.z0 + WORKSHOP_ZONE.z1) / 2);
  const c = toWorld(st, (CHARGE_ZONE.x0 + CHARGE_ZONE.x1) / 2, (CHARGE_ZONE.z0 + CHARGE_ZONE.z1) / 2);
  return [
    { id: st.id, name: st.name, x: w.x, z: w.z, type: 'store' as const, maxKw: STORE_CHARGE_KW },
    { id: storeChargerId(st), name: `${st.name} · Recharge`, x: c.x, z: c.z, type: 'store' as const, maxKw: STORE_CHARGE_KW },
  ];
});

// --- The test track (on the block behind) -----------------------------------------------------
/** Track centre line: a rounded square (half size, corner radius) and its width (m), local to its block. */
export const TRACK = { half: 10.4, corner: 5.2, width: 3.6 };
/** The track's zone: its block's lot (leaving it ends a test ride). */
export const TRACK_ZONE_HALF = 14.2;
/** Opening in the outer barrier, on the street side facing the store (local x, half width). */
export const TRACK_GATE_HALF = 1.8;

/** The centre line of the track (local to its block, closed loop), `n` points per corner. */
export function trackCenterLine(n = 6): { x: number; z: number }[] {
  return roundedLoop(TRACK.half, TRACK.corner, n);
}

/** A rounded square loop (half size, corner radius), driven along its +z side towards -x first. */
export function roundedLoop(half: number, corner: number, n = 6): { x: number; z: number }[] {
  const pts: { x: number; z: number }[] = [];
  const c = half - corner;
  // Driven along the front straight towards -x, then round: each corner's
  // centre and the angle (×π) its arc starts at (point = centre + r·(sin a, cos a))
  const corners: [number, number, number][] = [[-c, c, 0], [-c, -c, -0.5], [c, -c, -1], [c, c, -1.5]];
  for (const [cx, cz, a0] of corners) {
    for (let i = 0; i <= n; i++) {
      const a = (a0 - (i / n) * 0.5) * Math.PI;
      pts.push({ x: cx + Math.sin(a) * corner, z: cz + Math.cos(a) * corner });
    }
  }
  pts.push({ ...pts[0] });
  return pts;
}

/** Length of the loop (m). */
export function trackLength(): number {
  const { half, corner } = TRACK;
  return 4 * (2 * (half - corner)) + 2 * Math.PI * corner;
}

/** On the test track's block (where a test ride may go)? */
export function onTrackZone(st: TenzaStoreDef, x: number, z: number): boolean {
  const t = trackBlock(st);
  return Math.abs(x - t.x) <= TRACK_ZONE_HALF && Math.abs(z - t.z) <= TRACK_ZONE_HALF;
}

/** Start of a test ride: on the straight facing the store, heading along it. */
export function trackStart(st: TenzaStoreDef): { x: number; z: number; heading: number } {
  const p = toWorld(st, 0, -BLOCK + TRACK.half);
  return { x: p.x, z: p.z, heading: toWorldHeading(st, -Math.PI / 2) };
}

/** A test ride: 90 s, then 10 minutes of play before trying the same board again. */
export const TEST_DRIVE_SEC = 90;
export const TEST_DRIVE_COOLDOWN_SEC = 600;
