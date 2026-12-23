// The residential district at the north end of the A1 Nord (≈ 6 × 6 km):
// a green suburb crossed by a boulevard, avenues and side streets on a wide
// grid. Pure data (no three.js): its streets, the ground, the graph the GPS,
// the autopilot and the cars follow. The builder, the physics, the maps and
// the tests read it.
//
// Local frame: origin at the gate (where the road from the A1 Nord arrives),
// x to the east, z to the south (the world's axes): the district lies north of
// its gate, z from -6000 to 0.
import { RES_GATE, type P2 } from './highway';
import type { ErEdge, ErJunction, JunctionKind } from './erables';

export const RES_NAME = 'Quartier des Cèdres';
export const RES_ROUNDABOUT_NAME = 'Rond-point des Cèdres';
/** The gate (world): the middle of the boulevard where the road from the A1 Nord arrives. */
export const RES: P2 = { x: RES_GATE.x, z: RES_GATE.z };
export const resLocal = (x: number, z: number): P2 => ({ x: x - RES.x, z: z - RES.z });
export const resWorld = (lx: number, lz: number): P2 => ({ x: lx + RES.x, z: lz + RES.z });

/** The hedge round the district (local): nobody goes beyond it; open at the gate only. */
export const RES_BOUNDS = { x0: -3000, x1: 3000, z0: -6000, z1: 0 };
/** Half width of the opening at the gate. */
export const RES_GATE_HALF = 10;
/** Kerb height: pavements, gardens and fields are this much above the streets. */
export const RES_KERB = 0.3;
/**
 * The two small TENZA Stores (local centre; facade as in data/store: 1 = east, 3 = west): on the
 * boulevard, by the crossings of the Avenue des Sapins and the Avenue des Pruches, between the
 * crossing and the first lot, the esplanade flush with the pavement.
 */
export const RES_STORES_LOCAL: { id: string; name: string; x: number; z: number; dir: 1 | 3 }[] = [
  { id: 'TENZA-STORE-11', name: 'TENZA Store Cèdres Sud', x: 22.5, z: -1765, dir: 3 },
  { id: 'TENZA-STORE-12', name: 'TENZA Store Cèdres Nord', x: -22.5, z: -4237, dir: 1 },
];
/** Half size of a store's site (the shop and its esplanade): nothing else is built there. */
export const RES_STORE_HALF = 14;
/** On a store's site (local point), grown by `m`? */
export const onResStore = (x: number, z: number, m = 0): boolean =>
  RES_STORES_LOCAL.some((s) => Math.abs(x - s.x) <= RES_STORE_HALF + m && Math.abs(z - s.z) <= RES_STORE_HALF + m);
/**
 * The TENZA charging stations of the district (local centre, `facing`: yaw of the front, towards
 * the street): on the free corner of a crossing, before it on the right-hand side, off the lots.
 */
export const RES_STATIONS_LOCAL: { id: string; name: string; x: number; z: number; facing: number }[] = [
  { id: 'STATION-RES-1', name: 'Station Porte des Cèdres', x: 15.5, z: -668, facing: -Math.PI / 2 },
  { id: 'STATION-RES-2', name: 'Station des Épinettes', x: -15.5, z: -3020, facing: Math.PI / 2 },
  { id: 'STATION-RES-3', name: 'Station des Hêtres', x: 15.5, z: -5280, facing: -Math.PI / 2 },
  { id: 'STATION-RES-4', name: 'Station des Charmes', x: -1380, z: -1814, facing: 0 },
  { id: 'STATION-RES-5', name: 'Station des Magnolias', x: 1380, z: -4186, facing: Math.PI },
];
/** Radius of a district station's site (its pad, its canopy): nothing else stands there. */
export const DISTRICT_STATION_R = 6;
/** On a charging station's site (local point), grown by `m`? */
export const onResStation = (x: number, z: number, m = 0): boolean =>
  RES_STATIONS_LOCAL.some((s) => Math.hypot(x - s.x, z - s.z) <= DISTRICT_STATION_R + m);
/**
 * The self-service car washes of the district (local centre of the site; three bays opening onto
 * the avenue to the south, as in data/cityWash): on the free corner of a crossing, off the lots.
 */
export const RES_WASHES_LOCAL: { name: string; x: number; z: number }[] = [
  { name: 'Lavage des Mélèzes', x: 1371, z: -724.2 },
  // (the speed limit sign of the pavement falls between two bays)
  { name: 'Lavage des Sapins', x: -31.2, z: -1824.2 },
  // (the street lamp of its pavement falls between two bays)
  { name: 'Lavage des Épinettes', x: 27.8, z: -3024.2 },
  { name: 'Lavage des Hêtres', x: -31.2, z: -5324.2 },
];
/** Half size of a wash's site (its concrete apron): nothing else stands there. */
export const RES_WASH_HALF = 17;
/** The two police stations of the district (local centre of the site, as big as a wash's; front to the avenue, to the south). */
export const RES_POLICE_LOCAL: { name: string; x: number; z: number }[] = [
  { name: 'Police TENZA · Cèdres Sud', x: 30.4, z: -1824.2 },
  { name: 'Police TENZA · Cèdres Nord', x: 30.4, z: -4224.2 },
];
/** The gas stations of the district (local centre of the site, as big as a wash's), on the north side of an avenue: the cars going west turn in. */
export const RES_GAS_LOCAL: { name: string; x: number; z: number }[] = [
  { name: 'Station TENZA · Sapins', x: 1366, z: -1824.2 },
  { name: 'Station TENZA · Épinettes', x: -42, z: -3024.2 },
  { name: 'Station TENZA · Pruches', x: -1365, z: -4224.2 },
];
/** On a wash's, a police station's or a gas station's site (local point), grown by `m`? */
export const onResWash = (x: number, z: number, m = 0): boolean =>
  [...RES_WASHES_LOCAL, ...RES_POLICE_LOCAL, ...RES_GAS_LOCAL].some((s) => Math.abs(x - s.x) <= RES_WASH_HALF + m && Math.abs(z - s.z) <= RES_WASH_HALF + m);
/** Pavements along the streets (m). */
export const RES_WALK = 2.5;
/** Speed limits (km/h): the boulevard, the other streets. */
export const RES_LIMIT_MAIN = 50;
export const RES_LIMIT = 40;

export interface ResStreet {
  id: string;
  name: string;
  /** Ends of its centre line (local), along x or along z; half width of the roadway. */
  a: P2;
  b: P2;
  half: number;
  /** The boulevard (wider, a centre line, the right of way). */
  main?: boolean;
  /** An avenue (the right of way over the side streets). */
  avenue?: boolean;
}

/** The grid: avenues (east-west) and side streets (north-south) meet the boulevard and each other here. */
export const RES_AVENUE_Z = [-700, -1800, -3000, -4200, -5300];
export const RES_SIDE_X = [-2700, -1400, 1400, 2700];
const X_ALL = [-2700, -1400, 0, 1400, 2700];
const Z_FIRST = RES_AVENUE_Z[0], Z_LAST = RES_AVENUE_Z[RES_AVENUE_Z.length - 1];

const AVENUES: [string, string][] = [
  ['melezes', 'Avenue des Mélèzes'], ['sapins', 'Avenue des Sapins'], ['epinettes', 'Avenue des Épinettes'],
  ['pruches', 'Avenue des Pruches'], ['hetres', 'Avenue des Hêtres'],
];
const SIDES: [string, string][] = [
  ['aulnes', 'Chemin des Aulnes'], ['charmes', 'Rue des Charmes'], ['magnolias', 'Rue des Magnolias'], ['genevriers', 'Chemin des Genévriers'],
];

export const RES_STREETS: ResStreet[] = [
  { id: 'cedres', name: 'Boulevard des Cèdres', a: { x: 0, z: 0 }, b: { x: 0, z: Z_LAST }, half: 6, main: true },
  ...AVENUES.map(([id, name], i): ResStreet => ({ id, name, a: { x: X_ALL[0], z: RES_AVENUE_Z[i] }, b: { x: X_ALL[X_ALL.length - 1], z: RES_AVENUE_Z[i] }, half: 4.5, avenue: true })),
  ...SIDES.map(([id, name], i): ResStreet => ({ id, name, a: { x: RES_SIDE_X[i], z: Z_FIRST }, b: { x: RES_SIDE_X[i], z: Z_LAST }, half: 4.5 })),
];

/** Each street runs on past its end junctions by this much (the half width of the street it meets there): no notch at a corner. */
export const RES_END = 4.5;
/** The rectangle of a street's roadway (local), grown by `grow` on its sides (and its ends). */
export function streetRect(s: ResStreet, grow = 0): { x0: number; x1: number; z0: number; z1: number } {
  const alongX = s.a.z === s.b.z;
  const w = s.half + grow;
  // (the boulevard starts at the gate itself)
  const e0 = (p: P2) => grow + (p.x === 0 && p.z === 0 ? 0 : RES_END);
  const lo = alongX ? (s.a.x < s.b.x ? s.a : s.b) : (s.a.z < s.b.z ? s.a : s.b), hi = lo === s.a ? s.b : s.a;
  return {
    x0: alongX ? lo.x - e0(lo) : s.a.x - w, x1: alongX ? hi.x + e0(hi) : s.a.x + w,
    z0: alongX ? s.a.z - w : lo.z - e0(lo), z1: alongX ? s.a.z + w : hi.z + e0(hi),
  };
}
/** The roundabout at the first crossing of the boulevard (local centre; radius of the ring's middle, half width of the ring, radius of its island). */
export const RES_ROUNDABOUT = { x: 0, z: RES_AVENUE_Z[0], r: 16, half: 5, island: 11 };
/** Lanes stop this far from its centre. */
export const RES_ROUNDABOUT_BOX = RES_ROUNDABOUT.r + RES_ROUNDABOUT.half + 3;
const RECTS = RES_STREETS.map((s) => streetRect(s));
const WALKS = RES_STREETS.map((s) => streetRect(s, RES_WALK));
const inR = (x: number, z: number, r: { x0: number; x1: number; z0: number; z1: number }) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

/** On a roadway of the district (local point)? `grow` widens every roadway (grow = RES_WALK: on a street or its pavement). */
export function onResStreet(x: number, z: number, grow = 0): boolean {
  // the roundabout: its ring (the island in the middle is a raised bed)
  const d0 = Math.hypot(x - RES_ROUNDABOUT.x, z - RES_ROUNDABOUT.z);
  if (d0 <= RES_ROUNDABOUT.r + RES_ROUNDABOUT.half + grow) return d0 >= RES_ROUNDABOUT.island - grow;
  if (grow === 0) {
    for (const r of RECTS) if (inR(x, z, r)) return true;
    return false;
  }
  if (grow === RES_WALK) {
    for (const r of WALKS) if (inR(x, z, r)) return true;
    return false;
  }
  for (const s of RES_STREETS) if (inR(x, z, streetRect(s, grow))) return true;
  return false;
}

/** Inside the hedge of the district (world point)? */
export function insideResidential(x: number, z: number, margin = 0): boolean {
  const lx = x - RES.x, lz = z - RES.z;
  return lx >= RES_BOUNDS.x0 - margin && lx <= RES_BOUNDS.x1 + margin && lz >= RES_BOUNDS.z0 - margin && lz <= RES_BOUNDS.z1 + margin;
}

/** Distance (m) from a world point to the district (0 inside its hedge). */
export function residentialDistance(x: number, z: number): number {
  const lx = x - RES.x, lz = z - RES.z;
  return Math.hypot(Math.max(RES_BOUNDS.x0 - lx, 0, lx - RES_BOUNDS.x1), Math.max(RES_BOUNDS.z0 - lz, 0, lz - RES_BOUNDS.z1));
}

/** Distance (m) from a world point inside the district to its hedge (the gate left open). */
export function residentialEdgeDistance(x: number, z: number): number {
  const lx = x - RES.x, lz = z - RES.z;
  const south = Math.abs(lx) <= RES_GATE_HALF ? Infinity : RES_BOUNDS.z1 - lz;
  return Math.min(lx - RES_BOUNDS.x0, RES_BOUNDS.x1 - lx, lz - RES_BOUNDS.z0, south);
}

/** Height of the ground at a world point of the district: the streets at 0, everything else a kerb higher; in a house, its floors (`y`: where one is). */
export function residentialGroundHeight(x: number, z: number, y?: number): number {
  if (onResStreet(x - RES.x, z - RES.z)) return 0;
  // (a house: its floors, set by data/residentialLots; the upper floor for whoever is up there)
  const f = homeFloor?.(x - RES.x, z - RES.z, y === undefined ? undefined : y - RES_KERB);
  return RES_KERB + (f ?? 0);
}
let homeFloor: ((x: number, z: number, y?: number) => number | null) | null = null;
/** The floors of the houses (local point, height above the lot → the floor's height above the lot, null off them): set by data/residentialLots. */
export function setHomeFloors(f: (x: number, z: number, y?: number) => number | null) {
  homeFloor = f;
}

/** Name of the street at a world point (its roadway or pavement), null elsewhere. */
export function resStreetNameAt(x: number, z: number): string | null {
  const lx = x - RES.x, lz = z - RES.z;
  if (Math.hypot(lx - RES_ROUNDABOUT.x, lz - RES_ROUNDABOUT.z) <= RES_ROUNDABOUT.r + RES_ROUNDABOUT.half + RES_WALK) return RES_ROUNDABOUT_NAME;
  // (the boulevard first: it runs through the avenues' crossings)
  for (let i = 0; i < RES_STREETS.length; i++) if (inR(lx, lz, WALKS[i])) return RES_STREETS[i].name;
  return null;
}

/** Name of a street of the district by its id. */
export const resStreetName = (id: string): string => RES_STREETS.find((s) => s.id === id)?.name ?? '';

// ---------------------------------------------------------------------------------------------
// The streets as a graph (same shape as Les Érables': junctions and the stretches between them)
// ---------------------------------------------------------------------------------------------
const BOX_MAIN = 10, BOX = 7.5;
const jid = (x: number, z: number) => `Q${x}_${z}`;
export const RES_JUNCTIONS: ErJunction[] = [
  { id: 'QG', x: 0, z: 0, kind: 'gate' as JunctionKind, box: 0 },
  ...RES_AVENUE_Z.flatMap((z) => X_ALL.map((x): ErJunction => (x === RES_ROUNDABOUT.x && z === RES_ROUNDABOUT.z
    ? { id: jid(x, z), x, z, kind: 'roundabout', box: RES_ROUNDABOUT_BOX }
    : { id: jid(x, z), x, z, kind: 'cross', box: x === 0 ? BOX_MAIN : BOX }))),
];
export const resJunction = (id: string): ErJunction => RES_JUNCTIONS.find((j) => j.id === id)!;

function edges(): ErEdge[] {
  const out: ErEdge[] = [];
  const add = (a: string, b: string, street: string, stopA = false, stopB = false) => {
    const A = resJunction(a), B = resJunction(b), st = RES_STREETS.find((s) => s.id === street)!;
    out.push({ id: `${a}-${b}`, street, a, b, pts: [{ x: A.x, z: A.z }, { x: B.x, z: B.z }], half: st.half, lane: st.half / 2, stopA, stopB });
  };
  // the boulevard: the right of way everywhere
  add('QG', jid(0, RES_AVENUE_Z[0]), 'cedres');
  for (let i = 0; i + 1 < RES_AVENUE_Z.length; i++) add(jid(0, RES_AVENUE_Z[i]), jid(0, RES_AVENUE_Z[i + 1]), 'cedres');
  // the avenues: STOP before the boulevard
  RES_AVENUE_Z.forEach((z, i) => {
    for (let k = 0; k + 1 < X_ALL.length; k++) {
      const x0 = X_ALL[k], x1 = X_ALL[k + 1];
      // (no STOP at the roundabout: one gives way to those on the ring)
      add(jid(x0, z), jid(x1, z), AVENUES[i][0], x0 === 0 && i > 0, x1 === 0 && i > 0);
    }
  });
  // the side streets: STOP before the avenues (not at the corners of the grid, where they just turn)
  RES_SIDE_X.forEach((x, i) => {
    for (let k = 0; k + 1 < RES_AVENUE_Z.length; k++) {
      const z0 = RES_AVENUE_Z[k], z1 = RES_AVENUE_Z[k + 1];
      const corner = (z: number) => Math.abs(x) === 2700 && (z === Z_FIRST || z === Z_LAST);
      add(jid(x, z0), jid(x, z1), SIDES[i][0], !corner(z0), !corner(z1));
    }
  });
  return out;
}
export const RES_EDGES: ErEdge[] = edges();

// ---------------------------------------------------------------------------------------------
// What stands along the streets (local positions; the builder draws them, the collision world gets them)
// ---------------------------------------------------------------------------------------------
const hash = (a: number, b: number) => {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - Math.floor(v);
};
/** Near a junction (its box and the crossing), or the roundabout? */
function nearJunction(x: number, z: number, reach: number): boolean {
  for (const j of RES_JUNCTIONS) if (Math.abs(x - j.x) < j.box + reach && Math.abs(z - j.z) < j.box + reach) return true;
  return false;
}
/** Off every roadway and pavement by at least `gap` (local)? */
export function clearOfStreets(x: number, z: number, gap: number): boolean {
  return !onResStreet(x, z, RES_WALK + gap);
}

/** Street lamps: every 50 m along each street, on alternate sides, at the outer edge of the pavement; the arm points (cos h, -sin h), over the road. */
export const RES_LAMPS: { x: number; z: number; h: number }[] = (() => {
  const out: { x: number; z: number; h: number }[] = [];
  for (const s of RES_STREETS) {
    const alongX = s.a.z === s.b.z;
    const a0 = alongX ? Math.min(s.a.x, s.b.x) : Math.min(s.a.z, s.b.z), a1 = alongX ? Math.max(s.a.x, s.b.x) : Math.max(s.a.z, s.b.z);
    const off = s.half + RES_WALK - 0.45;
    let k = 0;
    for (let t = a0 + 25; t <= a1 - 10; t += 50, k++) {
      const side = k % 2 ? 1 : -1;
      const x = alongX ? t : s.a.x + side * off, z = alongX ? s.a.z + side * off : t;
      if (nearJunction(x, z, 6)) continue;
      // (its arm over the road: towards (cos h, -sin h), as in Les Érables)
      out.push({ x, z, h: alongX ? (side > 0 ? Math.PI / 2 : -Math.PI / 2) : side > 0 ? Math.PI : 0 });
    }
  }
  return out;
})();

/** Trees along the boulevard and the avenues, on the verge past the pavement, every 24 m on both sides. */
export const RES_STREET_TREES: { x: number; z: number; k: number }[] = (() => {
  const out: { x: number; z: number; k: number }[] = [];
  for (const s of RES_STREETS) {
    if (!s.main && !s.avenue) continue;
    const alongX = s.a.z === s.b.z;
    const a0 = alongX ? Math.min(s.a.x, s.b.x) : Math.min(s.a.z, s.b.z), a1 = alongX ? Math.max(s.a.x, s.b.x) : Math.max(s.a.z, s.b.z);
    const off = s.half + RES_WALK + 2.2;
    for (let t = a0 + 12; t <= a1 - 12; t += 24) {
      for (const side of [-1, 1]) {
        const x = alongX ? t : s.a.x + side * off, z = alongX ? s.a.z + side * off : t;
        if (nearJunction(x, z, 10) || !clearOfStreets(x, z, 1)) continue;
        out.push({ x, z, k: 0.8 + hash(x, z) * 0.45 });
      }
    }
  }
  return out;
})();

/** What the land is at a local point away from the streets: woods, meadow or fields (by large patches). */
export function resLand(x: number, z: number): 'wood' | 'meadow' | 'field' {
  const n = Math.sin(x * 0.0021 + 1.3) * Math.cos(z * 0.0017 - 0.4) + 0.6 * Math.sin((x + z) * 0.0043 + 2.1) + 0.35 * Math.cos((x - z) * 0.0061);
  return n > 0.55 ? 'wood' : n < -0.75 ? 'field' : 'meadow';
}
/** Strip kept free of woods along the streets (for the gardens and the houses to come). */
export const RES_PLOT_DEPTH = 60;
/** Trees of the woods in a square of the district (local, [x0, x0 + size) × [z0, z0 + size)), from a fixed scatter: the same each time. */
export function resWoodTrees(x0: number, z0: number, size: number): { x: number; z: number; k: number; fir: boolean }[] {
  const out: { x: number; z: number; k: number; fir: boolean }[] = [];
  const C = 14;
  for (let gx = Math.floor(x0 / C) * C; gx < x0 + size; gx += C) {
    for (let gz = Math.floor(z0 / C) * C; gz < z0 + size; gz += C) {
      const x = gx + hash(gx, gz) * C, z = gz + hash(gz + 7.7, gx) * C;
      if (x < x0 || x >= x0 + size || z < z0 || z >= z0 + size) continue;
      if (x < RES_BOUNDS.x0 + 8 || x > RES_BOUNDS.x1 - 8 || z < RES_BOUNDS.z0 + 8 || z > RES_BOUNDS.z1 - 8) continue;
      const land = resLand(x, z);
      // (the woods thick, a lone tree now and then in the meadows)
      if (land === 'field' || (land === 'meadow' && hash(gx * 3.1, gz) > 0.06)) continue;
      if (!clearOfStreets(x, z, RES_PLOT_DEPTH)) continue;
      out.push({ x, z, k: 0.75 + hash(gz, gx * 1.7) * 0.7, fir: hash(gx * 0.7, gz * 1.3) < 0.55 });
    }
  }
  return out;
}
