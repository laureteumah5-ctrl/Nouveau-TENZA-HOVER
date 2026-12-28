// The city's gas stations (Station TENZA): four blocks of their own (no
// building of the city there). Cars of the street turn in, stop at a pump,
// their driver gets out, fills up (the hose from the pump to the car), gets
// back in and the car drives off into the street on the other side.
//
// Local frame of a station: origin at its block centre on the slab, quarter
// turns `dir` as the TENZA Stores (data/store toWorld). Cars come along the
// street on the local +x side, going +z, turn right into one of the two pump
// lanes (going -x under the canopy), stop beside an island, and leave by a
// right turn into the street on the -x side (going -z). The shop at the back
// (-z), the price sign at the +x +z corner.
//
// In the districts (Quartier des Cèdres, Les Érables: `loop`), the same
// station beside an avenue: the cars come along it as above, but once served
// they go round the back (two right turns) and return to the avenue on the
// same side, upstream (-z). The shop stands on the other side, at +z.
// Pure data (no three.js): the builder, the traffic, the NPCs, the maps and the tests use it.
import { toLocal, toWorld, type TenzaStoreDef } from './store';
import { ER_GAS_LOCAL, erWorld } from './erables';
import { RES_GAS_LOCAL, resWorld } from './residential';

export interface GasStationDef {
  id: string;
  name: string;
  /** Centre of its block, quarter turns of its local frame. */
  x: number;
  z: number;
  dir: 0 | 1 | 2 | 3;
  /** Beside an avenue of a district: in and out on the same side. Its kerb and the middle of the lane next to it (local x). */
  loop?: { kerb: number; lane: number };
}

export const CITY_GAS_STATIONS: GasStationDef[] = [
  { id: 'GAS-1', name: 'Station TENZA · Centre-Est', x: 150, z: 30, dir: 0 },
  { id: 'GAS-2', name: 'Station TENZA · Centre-Ouest', x: -150, z: -30, dir: 2 },
  { id: 'GAS-3', name: 'Station TENZA · Sud-Ouest', x: -210, z: 210, dir: 1 },
  { id: 'GAS-4', name: 'Station TENZA · Nord-Est', x: 330, z: -150, dir: 3 },
];
/** The ones of the districts. */
export const LOOP_GAS_STATIONS: GasStationDef[] = [
  ...RES_GAS_LOCAL.map((s, i): GasStationDef => ({ id: `GAS-RES-${i + 1}`, name: s.name, ...resWorld(s.x, s.z), dir: 3, loop: { kerb: 19.7, lane: 21.95 } })),
  { id: 'GAS-ER', name: ER_GAS_LOCAL.name, ...erWorld(ER_GAS_LOCAL.x, ER_GAS_LOCAL.z), dir: 0, loop: { kerb: 19, lane: 21.75 } },
];
export const GAS_STATIONS: GasStationDef[] = [...CITY_GAS_STATIONS, ...LOOP_GAS_STATIONS];

// (a station has the fields toWorld / toLocal read: x, z, dir)
export const gasToWorld = (st: GasStationDef, lx: number, lz: number) => toWorld(st as unknown as TenzaStoreDef, lx, lz);
export const gasToLocal = (st: GasStationDef, x: number, z: number) => toLocal(st as unknown as TenzaStoreDef, x, z);
/** Local heading → world heading. */
export const gasHeading = (st: GasStationDef, h: number) => h + (st.dir * Math.PI) / 2;

const near = (a: number, b: number) => Math.abs(a - b) < 1;
/** A gas station's block (no ordinary building is built there). */
export const isGasBlock = (bx: number, bz: number) => CITY_GAS_STATIONS.some((s) => near(s.x, bx) && near(s.z, bz));
/** The station whose block holds this point (kerb included), if any. */
export function gasStationAt(x: number, z: number): GasStationDef | null {
  for (const s of GAS_STATIONS) {
    const h = s.loop ? s.loop.kerb : 18;
    if (Math.abs(x - s.x) <= h && Math.abs(z - s.z) <= h) return s;
  }
  return null;
}

// --- Layout (local) ---------------------------------------------------------------------------
/** The two pump lanes: the cars' centre line (local z), going -x. */
export const GAS_LANES = [-3, 5];
/** Where a car stops in a lane (local x of its centre): 0 = the front stop, 1 = the one behind it. */
export const GAS_STOPS = [-3.6, 3.6];
/** The islands: on the driver's side (+z) of each lane; their length (x) and width. */
export const GAS_ISLAND_OFF = 3;
export const GAS_ISLAND = { x0: -7, x1: 7, w: 1.4 };
export const GAS_ISLANDS_Z = GAS_LANES.map((z) => z + GAS_ISLAND_OFF);
/** A pump stands beside the back of the car stopped there (its filler). */
export const GAS_PUMP_OFF = 1.2;
/** The canopy over the islands and lanes, its posts (on the islands' ends). */
export const GAS_CANOPY = { x0: -9.5, x1: 9.5, z0: -6.5, z1: 10.5, h: 5.2 };
export const GAS_POSTS: { x: number; z: number }[] = GAS_ISLANDS_Z.flatMap((z) => [-6.3, 6.3].map((x) => ({ x, z })));
/** The shop at the back (its door in the middle of the front), the price sign at the corner. */
export const GAS_SHOP = { x0: -11, x1: 3, z0: -14, z1: -8.6, h: 4.2 };
export const GAS_SHOP_DOOR = { x: -4, z: GAS_SHOP.z1 };
export const GAS_SIGN = { x: 12.6, z: 12.6, h: 7.5 };
/** Air pump and ice chest beside the shop. */
export const GAS_AIR = { x: 11.2, z: -11.5 };
export const GAS_ICE = { x: 5.4, z: -12.6 };
/** Where the shop, the air pump and the ice chest stand; `front`: the shop's glass front (z) and the way it looks. */
export interface GasLayout { shop: typeof GAS_SHOP; front: { z: number; face: 1 | -1 }; air: { x: number; z: number }; ice: { x: number; z: number } }
const CITY_LAYOUT: GasLayout = { shop: GAS_SHOP, front: { z: GAS_SHOP.z1, face: 1 }, air: GAS_AIR, ice: GAS_ICE };
const LOOP_LAYOUT: GasLayout = {
  shop: { ...GAS_SHOP, z0: 11.4, z1: 16.4 }, front: { z: 11.4, face: -1 }, air: { x: 7.2, z: 14 }, ice: { x: 4.6, z: 13.6 },
};
export const gasLayout = (st: GasStationDef): GasLayout => (st.loop ? LOOP_LAYOUT : CITY_LAYOUT);
// --- Inside the shop ---------------------------------------------------------------------------
// (u: local x; v: metres in from the glass front)
export const GAS_ROOM = { wall: 0.3, ceiling: 3.2, door: 1 };
export interface GasFurniture { kind: 'shelf' | 'fridge' | 'coffee' | 'till'; u0: number; u1: number; v0: number; v1: number; h: number }
/** What stands in a shop: the shelves in the middle, fridges and the coffee corner at the back, the till on the right. */
export function gasFurniture(st: GasStationDef): GasFurniture[] {
  const S = gasLayout(st).shop, back = S.z1 - S.z0 - GAS_ROOM.wall;
  return [
    { kind: 'shelf', u0: -9.4, u1: -5.8, v0: 1.9, v1: 2.6, h: 1.55 },
    { kind: 'fridge', u0: -10.6, u1: -3.4, v0: back - 0.7, v1: back, h: 2.2 },
    { kind: 'coffee', u0: -2.6, u1: 0.2, v0: back - 0.65, v1: back, h: 0.95 },
    { kind: 'till', u0: 0.5, u1: 1.15, v0: GAS_ROOM.wall, v1: 3, h: 1.05 },
  ];
}
/** A point of a shop → local z of its station. */
export const gasShopZ = (st: GasStationDef, v: number) => { const { front } = gasLayout(st); return front.z - front.face * v; };
/** Behind the till: the one who serves (world, facing the customers). */
export function gasClerk(st: GasStationDef): { x: number; z: number; heading: number } {
  return { ...gasToWorld(st, 1.85, gasShopZ(st, 1.7)), heading: gasHeading(st, -Math.PI / 2) };
}
/** The shop this point is in, if any. */
export function gasShopAt(x: number, z: number): GasStationDef | null {
  const st = gasStationAt(x, z);
  if (!st) return null;
  const p = gasToLocal(st, x, z), S = gasLayout(st).shop;
  return p.x > S.x0 && p.x < S.x1 && p.z > S.z0 && p.z < S.z1 ? st : null;
}
/** Prices on the sign ($ / L). */
export const GAS_PRICES = [
  { key: 'regular', price: 1.72 },
  { key: 'super', price: 1.94 },
  { key: 'diesel', price: 1.86 },
];

/** Pump of a stop (local). */
export function gasPump(lane: number, stop: number): { x: number; z: number } {
  return { x: GAS_STOPS[stop] + GAS_PUMP_OFF, z: GAS_ISLANDS_Z[lane] };
}

/** World pose of a car stopped there (going local -x). */
export function gasStopPose(st: GasStationDef, lane: number, stop: number): { x: number; z: number; heading: number } {
  const p = gasToWorld(st, GAS_STOPS[stop], GAS_LANES[lane]);
  return { x: p.x, z: p.z, heading: gasHeading(st, -Math.PI / 2) };
}

/**
 * The driver's walk (local points), for a car `w` wide and `l` long: from
 * its door (front left, the island's side) round to the filler at the back
 * where they stand facing it, the pump beside them.
 */
export function gasDriverWalk(lane: number, stop: number, w: number, l: number): { pts: { x: number; z: number }[]; face: { x: number; z: number } } {
  const x = GAS_STOPS[stop], z = GAS_LANES[lane];
  const side = z + w / 2 + 0.45;
  const door = { x: x - l * 0.08, z: side };
  const stand = { x: x + l * 0.3, z: side + 0.1 };
  return { pts: [door, { x: (door.x + stand.x) / 2, z: side + 0.2 }, stand], face: gasFiller(lane, stop, w, l) };
}

/** The car's filler (local): its left side, near the back. */
export function gasFiller(lane: number, stop: number, w: number, l: number): { x: number; z: number } {
  return { x: GAS_STOPS[stop] + l * 0.32, z: GAS_LANES[lane] + w / 2 };
}

// --- Driving in and out ---------------------------------------------------------------------
/** The streets either side: the lane the cars come along (+x side, going +z) and the one they leave by (-x side, going -z). */
export const GAS_IN_LANE_X = 23;
export const GAS_OUT_LANE_X = -23;
/** Radius of the right turns. */
export const GAS_TURN_R = 5.8;
/** A car of the street this far along its lane (local z) may turn in. */
export const GAS_TRIGGER = { z0: -21, z1: -13 };
/** Where a car waits for a gap before pulling out (its centre: its nose short of the pavement, left to the walkers). */
export const GAS_HOLD_X = -12.2;

/** Where the cars of a district's station come back to the avenue (local z). */
export const GAS_LOOP_OUT_Z = -14.2;
/** Round the back: where the cars start turning (past the island's end), the radius; the turn into the avenue; where they wait (their nose short of the pavement). */
const LOOP = { x: -7.6, r: 4.3, out: 5, hold: 14 };

/** From the lane of the street (+x side) to stop `stop` of lane `lane` (local points of the car's centre). */
export function gasArrivePath(lane: number, stop: number, laneX = GAS_IN_LANE_X): { x: number; z: number }[] {
  const z = GAS_LANES[lane], r = GAS_TURN_R;
  const pts: { x: number; z: number }[] = [{ x: laneX, z: GAS_TRIGGER.z0 }, { x: laneX, z: z - r }];
  for (let k = 1; k <= 8; k++) {
    const a = (k / 8) * (Math.PI / 2);
    pts.push({ x: laneX - r + r * Math.cos(a), z: z - r + r * Math.sin(a) });
  }
  pts.push({ x: GAS_STOPS[stop], z });
  return pts;
}

/**
 * From a stop to the street on the -x side (local points): straight on
 * under the canopy, the kerb (`hold`: where it waits for a gap), a right
 * turn into the lane going -z and a few metres along it. In a district
 * (`laneX`: the avenue's lane): round the back, along the -z side to the
 * kerb, a right turn into the lane going +z.
 */
export function gasLeavePath(lane: number, stop: number, laneX?: number): { pts: { x: number; z: number }[]; hold: number } {
  const z = GAS_LANES[lane], r = GAS_TURN_R;
  if (laneX !== undefined) {
    const { x, r: k, out: R, hold } = LOOP, out = GAS_LOOP_OUT_Z;
    /** A quarter turn to the right round (cx, cz), from heading h0. */
    const right = (cx: number, cz: number, rad: number, h0: number) => Array.from({ length: 9 }, (_, i) => {
      const h = h0 - (i / 8) * (Math.PI / 2);
      return { x: cx + rad * Math.cos(h), z: cz - rad * Math.sin(h) };
    });
    const Q = Math.PI / 2;
    const way = [{ x: GAS_STOPS[stop], z }, ...right(x, z - k, k, -Q), ...right(x, out + k, k, -2 * Q), { x: hold, z: out }];
    return { pts: [...way, ...right(laneX - R, out + R, R, -3 * Q), { x: laneX, z: out + R + 3 }], hold: way.length - 1 };
  }
  const pts: { x: number; z: number }[] = [{ x: GAS_STOPS[stop], z }, { x: GAS_HOLD_X, z }];
  const hold = 1;
  const x0 = GAS_OUT_LANE_X + r;
  pts.push({ x: x0, z });
  for (let k = 1; k <= 8; k++) {
    const a = (k / 8) * (Math.PI / 2);
    pts.push({ x: x0 - r * Math.sin(a), z: z - r + r * Math.cos(a) });
  }
  // (never past the stop line of the junction ahead)
  pts.push({ x: GAS_OUT_LANE_X, z: Math.max(z - r - 4.5, -10.8) });
  return { pts, hold };
}

/** The driveways: the kerb dropped over this width outside the slab (the cars go up and down it). */
export const GAS_RAMP = 1.3;
/** Height of a car at this point of a station (0 in the street, `slab` on it and on the pavement, the driveways' slope in between). */
export function gasCarHeight(x: number, z: number, slab: number): number {
  for (const s of GAS_STATIONS) {
    const m = Math.max(Math.abs(x - s.x), Math.abs(z - s.z));
    if (s.loop) {
      if (m > 22) continue;
      return slab * Math.max(0, Math.min(1, (s.loop.kerb + GAS_RAMP - gasToLocal(s, x, z).x) / GAS_RAMP));
    }
    if (m < 18 + GAS_RAMP) return slab * Math.min(1, (18 + GAS_RAMP - m) / GAS_RAMP);
  }
  return 0;
}

/** Seconds stopped at the pump (the driver out, filling up, back in), from a number in [0, 1). */
export const fuelTime = (r: number) => 20 + r * 16;
/** The one of a car, from its id (the same in every game of a shared world). */
export function fuelTimeOf(id: number): number {
  const s = Math.sin(id * 91.7 + 4.1) * 43758.5453;
  return fuelTime(s - Math.floor(s));
}

// --- The driver at the pump -----------------------------------------------------------------
/** They open the door this long after the car stopped, and drive off this long after getting back in (s). */
const DOOR_T = 1.6;
const DRIVER_SPEED = 1.1;
/** Taking the nozzle, hanging it up again (s). */
const NOZZLE_T = 0.8;
export interface GasDriverState {
  x: number;
  z: number;
  /** Local heading. */
  heading: number;
  moving: boolean;
  /** Metres walked (the steps). */
  walked: number;
  /** The nozzle is in the car: the hose is out, the arm reaching. */
  filling: boolean;
}
/** The driver (local) `t` seconds after their car stopped, `total` before it leaves; null: in the car. */
export function gasDriverState(lane: number, stop: number, w: number, l: number, t: number, total: number): GasDriverState | null {
  const { pts, face } = gasDriverWalk(lane, stop, w, l);
  const seg = pts.slice(1).map((p, i) => Math.hypot(p.x - pts[i].x, p.z - pts[i].z));
  const len = seg.reduce((a, b) => a + b, 0), walk = len / DRIVER_SPEED;
  if (t < DOOR_T || t > total - DOOR_T) return null;
  const there = DOOR_T + walk, back = total - DOOR_T - walk;
  if (t >= there && t <= back) {
    const p = pts[pts.length - 1];
    return { x: p.x, z: p.z, heading: Math.atan2(face.x - p.x, face.z - p.z), moving: false, walked: len, filling: t > there + NOZZLE_T && t < back - NOZZLE_T };
  }
  const out = t < there;
  const d = Math.max(0, Math.min(len, (out ? t - DOOR_T : total - DOOR_T - t) * DRIVER_SPEED));
  let left = d, i = 0;
  while (i < seg.length - 1 && left > seg[i]) left -= seg[i++];
  const a = pts[i], b = pts[i + 1], k = Math.min(1, left / seg[i]);
  const h = Math.atan2(b.x - a.x, b.z - a.z);
  return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, heading: out ? h : h + Math.PI, moving: true, walked: out ? d : 2 * len - d, filling: false };
}

/** The stop a car standing at this point (world) is at, if any. */
export function gasStopAt(x: number, z: number): { st: GasStationDef; lane: number; stop: number } | null {
  const st = gasStationAt(x, z);
  if (!st) return null;
  const p = gasToLocal(st, x, z);
  for (let lane = 0; lane < GAS_LANES.length; lane++) for (let stop = 0; stop < GAS_STOPS.length; stop++) {
    if (Math.abs(p.x - GAS_STOPS[stop]) < 0.8 && Math.abs(p.z - GAS_LANES[lane]) < 0.5) return { st, lane, stop };
  }
  return null;
}

/**
 * Which stop a car turning in takes: the front stop of an empty lane (the
 * stop behind it free too: it drives past it), else the stop behind a car
 * at the front one. `busy(lane, stop)`: a car there or on its way to it.
 * Null when there is no room.
 */
export function pickGasStop(busy: (lane: number, stop: number) => boolean, rnd: number): { lane: number; stop: number } | null {
  const empty = GAS_LANES.map((_, i) => i).filter((i) => !busy(i, 0) && !busy(i, 1));
  if (empty.length) return { lane: empty[Math.floor(rnd * empty.length) % empty.length], stop: 0 };
  const behind = GAS_LANES.map((_, i) => i).filter((i) => busy(i, 0) && !busy(i, 1));
  if (behind.length) return { lane: behind[Math.floor(rnd * behind.length) % behind.length], stop: 1 };
  return null;
}

/** Local boxes that the cars' ways must keep clear of (islands, posts, shop, sign, air pump; tests). */
export function gasObstacles(loop = false): { x0: number; x1: number; z0: number; z1: number }[] {
  const out: { x0: number; x1: number; z0: number; z1: number }[] = [];
  for (const z of GAS_ISLANDS_Z) out.push({ x0: GAS_ISLAND.x0, x1: GAS_ISLAND.x1, z0: z - GAS_ISLAND.w / 2, z1: z + GAS_ISLAND.w / 2 });
  const L = loop ? LOOP_LAYOUT : CITY_LAYOUT;
  out.push({ x0: L.shop.x0, x1: L.shop.x1, z0: L.shop.z0, z1: L.shop.z1 });
  for (const p of [GAS_SIGN, L.air, L.ice]) out.push({ x0: p.x - 0.6, x1: p.x + 0.6, z0: p.z - 0.6, z1: p.z + 0.6 });
  return out;
}
