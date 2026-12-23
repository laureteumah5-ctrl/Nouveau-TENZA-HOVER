// Les Érables: the residential neighbourhood at the end of the A1 highway, a
// quiet green suburb unlike the city. Pure data (no three.js): its streets,
// the ground, the plots and houses, the places (park, school, church, market
// square, sports field), what stands along the streets. The builder, the
// physics, the residents, the maps and the tests read it.
//
// Local frame: origin at the middle of the central roundabout, x to the east,
// z to the south (the world's axes: every house is square with them, so
// their colliders are plain boxes). The entrance arch is at (0, -190), where
// the road down from the highway arrives.
import { ERABLES_GATE, type P2 } from './highway';

/** The middle of the central roundabout (world). */
export const ERABLES: P2 = { x: ERABLES_GATE.x, z: ERABLES_GATE.z + 190 };
export const erLocal = (x: number, z: number): P2 => ({ x: x - ERABLES.x, z: z - ERABLES.z });
export const erWorld = (lx: number, lz: number): P2 => ({ x: lx + ERABLES.x, z: lz + ERABLES.z });

/** The hedge round the neighbourhood (local): nobody goes beyond it; open at the arch only. */
export const ER_BOUNDS = { x0: -300, x1: 520, z0: -190, z1: 205 };
/**
 * The east quarter (Les Peupliers), added past the loop: Rue des Tilleuls
 * goes on to Rue des Ormes, two blocks of houses between Rue des Peupliers
 * and Rue des Ormes, the neighbourhood's small TENZA Store on the southern one.
 */
export const ER_EAST = { x0: 300, x1: 520 };
/** Centre of the small TENZA Store (local): its esplanade on the pavement of Rue des Tilleuls, the shop behind it. */
export const ER_STORE_LOCAL = { x: 440, z: 22 };
/** What the store and its esplanade take (local): no house, tree nor lamp there. */
export const ER_STORE_AREA = { x0: 440 - 15, x1: 440 + 15, z0: 22 - 15, z1: 22 + 15 };
/** The gas station (local centre of its site, 34 m wide): on the right of the avenue as one arrives, between the arch and Rue des Lilas. */
export const ER_GAS_LOCAL = { name: 'Station TENZA · Les Érables', x: -24.5, z: -129 };
export const ER_GAS_HALF = 17;
/** The TENZA charging stations (local centre, `facing`: yaw of the front, towards the street): by the avenue near the arch, and on Rue des Peupliers. */
export const ER_STATIONS_LOCAL: { id: string; name: string; x: number; z: number; facing: number }[] = [
  { id: 'STATION-ER-1', name: 'Station des Érables', x: -16, z: -156, facing: Math.PI / 2 },
  { id: 'STATION-ER-2', name: 'Station des Peupliers', x: 414, z: -50, facing: -Math.PI / 2 },
];
/** Kerb height: pavements, gardens and squares are this much above the streets (as in the city). */
export const ER_KERB = 0.3;
/** Pavements along the streets (m). */
export const ER_WALK = 2;
export const ER_LIMIT = 30;

export interface Street {
  id: string;
  name: string;
  /** Ends of its centre line (local), along x or along z; half width of the roadway. */
  a: P2;
  b: P2;
  half: number;
  /** The main street (wider, a centre line). */
  main?: boolean;
  /** Ends in a turning circle at b (a cul-de-sac). */
  bulb?: boolean;
}

/** Streets on the grid (the avenue, the cross streets, the lanes and the cul-de-sacs). */
export const STREETS: Street[] = [
  { id: 'erables', name: 'Avenue des Érables', a: { x: 0, z: -190 }, b: { x: 0, z: 100 }, half: 5.5, main: true },
  { id: 'lilas', name: 'Rue des Lilas', a: { x: -200, z: -100 }, b: { x: 200, z: -100 }, half: 3.5 },
  { id: 'tilleuls', name: 'Rue des Tilleuls', a: { x: -200, z: 0 }, b: { x: 520, z: 0 }, half: 3.5 },
  { id: 'bouleaux', name: 'Rue des Bouleaux', a: { x: -200, z: 100 }, b: { x: 200, z: 100 }, half: 3.5 },
  { id: 'saules', name: 'Allée des Saules', a: { x: -200, z: -100 }, b: { x: -200, z: 100 }, half: 3.5 },
  { id: 'cerisiers', name: 'Allée des Cerisiers', a: { x: -120, z: -100 }, b: { x: -120, z: 100 }, half: 3.5 },
  { id: 'noisetiers', name: 'Allée des Noisetiers', a: { x: 120, z: -100 }, b: { x: 120, z: 100 }, half: 3.5 },
  { id: 'pinsons', name: 'Impasse des Pinsons', a: { x: -200, z: -50 }, b: { x: -262, z: -50 }, half: 3.2, bulb: true },
  { id: 'roitelets', name: 'Impasse des Roitelets', a: { x: -200, z: 50 }, b: { x: -262, z: 50 }, half: 3.2, bulb: true },
  { id: 'ruisseau', name: 'Impasse du Ruisseau', a: { x: 120, z: -100 }, b: { x: 120, z: -160 }, half: 3.2, bulb: true },
  // the east quarter
  { id: 'peupliers', name: 'Rue des Peupliers', a: { x: 400, z: -100 }, b: { x: 400, z: 100 }, half: 3.5 },
  { id: 'ormes', name: 'Rue des Ormes', a: { x: 480, z: -100 }, b: { x: 480, z: 100 }, half: 3.5 },
  { id: 'chenes', name: 'Allée des Chênes', a: { x: 400, z: -100 }, b: { x: 480, z: -100 }, half: 3.5 },
  { id: 'frenes', name: 'Allée des Frênes', a: { x: 400, z: 100 }, b: { x: 480, z: 100 }, half: 3.5 },
];
/** Turning circle at the end of a cul-de-sac (radius of its roadway). */
export const BULB_R = 9;
/** The central roundabout: radius of the ring's middle, half width of the ring, radius of its island. */
export const ER_ROUNDABOUT = { r: 13.5, half: 4, island: 9.5 };
/** The loop on the east side (Boucle des Mésanges): half a circle from Rue des Lilas round to Rue des Bouleaux. */
export const ER_LOOP = { name: 'Boucle des Mésanges', cx: 200, cz: 0, r: 100, half: 3.5 };

const inRect = (x: number, z: number, s: Street, grow = 0) => {
  const x0 = Math.min(s.a.x, s.b.x) - (s.a.x === s.b.x ? s.half + grow : 0), x1 = Math.max(s.a.x, s.b.x) + (s.a.x === s.b.x ? s.half + grow : 0);
  const z0 = Math.min(s.a.z, s.b.z) - (s.a.z === s.b.z ? s.half + grow : 0), z1 = Math.max(s.a.z, s.b.z) + (s.a.z === s.b.z ? s.half + grow : 0);
  return x >= x0 && x <= x1 && z >= z0 && z <= z1;
};

/**
 * On a roadway of the neighbourhood (local point)? `grow` widens every
 * roadway (grow = ER_WALK: on a street or its pavement).
 */
export function onStreet(x: number, z: number, grow = 0): boolean {
  const d0 = Math.hypot(x, z);
  // the roundabout: its ring (the island in the middle is a raised bed)
  if (d0 <= ER_ROUNDABOUT.r + ER_ROUNDABOUT.half + grow) return d0 >= ER_ROUNDABOUT.island - grow;
  for (const s of STREETS) {
    if (inRect(x, z, s, grow)) return true;
    if (s.bulb && Math.hypot(x - s.b.x, z - s.b.z) <= BULB_R + grow) return true;
  }
  if (x >= ER_LOOP.cx) {
    const d = Math.hypot(x - ER_LOOP.cx, z - ER_LOOP.cz);
    if (Math.abs(d - ER_LOOP.r) <= ER_LOOP.half + grow) return true;
  }
  return false;
}

/** Inside the hedge of Les Érables (world point)? */
export function insideErables(x: number, z: number, margin = 0): boolean {
  const lx = x - ERABLES.x, lz = z - ERABLES.z;
  return lx >= ER_BOUNDS.x0 - margin && lx <= ER_BOUNDS.x1 + margin && lz >= ER_BOUNDS.z0 - margin && lz <= ER_BOUNDS.z1 + margin;
}

/** Distance (m) from a world point to Les Érables (0 inside its hedge). */
export function erablesDistance(x: number, z: number): number {
  const lx = x - ERABLES.x, lz = z - ERABLES.z;
  return Math.hypot(Math.max(ER_BOUNDS.x0 - lx, 0, lx - ER_BOUNDS.x1), Math.max(ER_BOUNDS.z0 - lz, 0, lz - ER_BOUNDS.z1));
}

/** Height of the ground at a world point of Les Érables: the streets at 0, everything else a kerb higher. */
export function erablesGroundHeight(x: number, z: number): number {
  return onStreet(x - ERABLES.x, z - ERABLES.z) ? 0 : ER_KERB;
}

/** Name of the street at a world point (its roadway or pavement), null elsewhere. */
export function streetNameAt(x: number, z: number): string | null {
  const lx = x - ERABLES.x, lz = z - ERABLES.z;
  if (Math.hypot(lx, lz) <= ER_ROUNDABOUT.r + ER_ROUNDABOUT.half + ER_WALK) return 'Rond-point des Érables';
  for (const s of STREETS) if (inRect(lx, lz, s, ER_WALK) || (s.bulb && Math.hypot(lx - s.b.x, lz - s.b.z) <= BULB_R + ER_WALK)) return s.name;
  if (lx >= ER_LOOP.cx && Math.abs(Math.hypot(lx - ER_LOOP.cx, lz - ER_LOOP.cz) - ER_LOOP.r) <= ER_LOOP.half + ER_WALK) return ER_LOOP.name;
  return null;
}

// ---------------------------------------------------------------------------------------------
// The streets as a graph: junctions and the stretches of street between them (the GPS, the
// autopilot, the cars and the residents follow it)
// ---------------------------------------------------------------------------------------------
export type JunctionKind = 'cross' | 'roundabout' | 'bulb' | 'gate';
export interface ErJunction {
  id: string;
  /** Local position. */
  x: number;
  z: number;
  kind: JunctionKind;
  /** Lanes stop this far from its centre (the turns are made inside). */
  box: number;
}
export interface ErEdge {
  id: string;
  /** Street it belongs to (STREETS id, or 'mesanges' for the loop), the junctions at its ends. */
  street: string;
  a: string;
  b: string;
  /** Centre line from a to b (local). */
  pts: P2[];
  /** Half width of the roadway, and where the middle of a lane is (right of the centre line). */
  half: number;
  lane: number;
  /** STOP sign for traffic arriving at a / at b. */
  stopA: boolean;
  stopB: boolean;
}

const JDEF: [string, number, number, JunctionKind?][] = [
  ['G', 0, -190, 'gate'], ['J1', 0, -100], ['RB', 0, 0, 'roundabout'], ['J2', 0, 100],
  ['L1', -200, -100], ['L2', -120, -100], ['L3', 120, -100],
  ['T1', -200, 0], ['T2', -120, 0], ['T4', 120, 0], ['T5', 300, 0],
  ['B1', -200, 100], ['B2', -120, 100], ['B4', 120, 100],
  ['S1', -200, -50], ['S2', -200, 50],
  ['P', -262, -50, 'bulb'], ['R', -262, 50, 'bulb'], ['U', 120, -160, 'bulb'],
  // the east quarter
  ['E1', 400, 0], ['E2', 480, 0], ['P1', 400, -100], ['P2', 400, 100], ['O1', 480, -100], ['O2', 480, 100],
];
/** Lanes end this far from a plain junction's centre, a roundabout's, a turning circle's. */
const BOX_CROSS = 7, BOX_AVENUE = 8.5, BOX_BULB = 11;
export const ER_ROUNDABOUT_BOX = ER_ROUNDABOUT.r + ER_ROUNDABOUT.half + 3;
export const ER_JUNCTIONS: ErJunction[] = JDEF.map(([id, x, z, kind = 'cross']) => ({
  id, x, z, kind,
  box: kind === 'gate' ? 0 : kind === 'roundabout' ? ER_ROUNDABOUT_BOX : kind === 'bulb' ? BOX_BULB : x === 0 ? BOX_AVENUE : BOX_CROSS,
}));
export const erJunction = (id: string): ErJunction => ER_JUNCTIONS.find((j) => j.id === id)!;

/** [a, b, street, STOP at a, STOP at b] */
const EDEF: [string, string, string, boolean?, boolean?][] = [
  ['G', 'J1', 'erables'], ['J1', 'RB', 'erables'], ['RB', 'J2', 'erables', false, true],
  ['L1', 'L2', 'lilas'], ['L2', 'J1', 'lilas', false, true], ['J1', 'L3', 'lilas', true, false], ['L3', 'T5', 'mesanges'],
  ['T1', 'T2', 'tilleuls', true, false], ['T2', 'RB', 'tilleuls'], ['RB', 'T4', 'tilleuls'], ['T4', 'T5', 'tilleuls', false, true],
  ['B1', 'B2', 'bouleaux'], ['B2', 'J2', 'bouleaux'], ['J2', 'B4', 'bouleaux'], ['B4', 'T5', 'mesanges'],
  ['L1', 'S1', 'saules'], ['S1', 'T1', 'saules'], ['T1', 'S2', 'saules'], ['S2', 'B1', 'saules'],
  ['L2', 'T2', 'cerisiers', true, true], ['T2', 'B2', 'cerisiers', true, true],
  ['L3', 'T4', 'noisetiers', true, true], ['T4', 'B4', 'noisetiers', true, true],
  ['S1', 'P', 'pinsons', true, false], ['S2', 'R', 'roitelets', true, false], ['L3', 'U', 'ruisseau', true, false],
  // the east quarter: Rue des Tilleuls has the right of way, the side streets STOP before it
  ['T5', 'E1', 'tilleuls', true, false], ['E1', 'E2', 'tilleuls', false, true],
  ['P1', 'E1', 'peupliers', false, true], ['E1', 'P2', 'peupliers', true, false],
  ['O1', 'E2', 'ormes'], ['E2', 'O2', 'ormes'],
  ['P1', 'O1', 'chenes'], ['P2', 'O2', 'frenes'],
];
export const ER_EDGES: ErEdge[] = EDEF.map(([a, b, street, stopA = false, stopB = false]) => {
  const A = erJunction(a), B = erJunction(b);
  const st = STREETS.find((s) => s.id === street);
  const half = st ? st.half : ER_LOOP.half;
  let pts: P2[];
  if (street === 'mesanges') {
    // along the cross street to the loop's start, then a quarter of the loop round to Rue des Tilleuls
    const north = A.z < 0;
    pts = [{ x: A.x, z: A.z }];
    const n = 24;
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * (Math.PI / 2);
      pts.push({ x: ER_LOOP.cx + ER_LOOP.r * Math.sin(t), z: ER_LOOP.cz + (north ? -1 : 1) * ER_LOOP.r * Math.cos(t) });
    }
  } else {
    pts = [{ x: A.x, z: A.z }, { x: B.x, z: B.z }];
  }
  return { id: `${a}-${b}`, street, a, b, pts, half, lane: half / 2, stopA, stopB };
});

/** Name of a street of the graph (the loop included). */
export const erStreetName = (street: string): string => (street === 'mesanges' ? ER_LOOP.name : street === 'montagne' ? 'Route du Mont Givré' : STREETS.find((s) => s.id === street)?.name ?? '');
