// The airports: one in each main town, none in the districts. TENZA City's
// on the west side (its terminal on a block of the city, its runway beyond the
// ring road); Yaoundé's where it really is, in the town (runway 03/21, the
// aprons and the terminal of the open maps). One goes from a world to the other
// only from there, by plane (engine/Flight, components/FlightOverlay).
// Pure data (no three.js).
import { YDE, YDE_APRON, YDE_RUNWAY } from './yaounde';
import { DKR, DKR_APRON, DKR_RUNWAY, DKR_TERMINAL } from './dakar';
import type { Pose, WorldId } from './worlds';

export interface XZ { x: number; z: number }
export interface Airport {
  id: string;
  world: WorldId;
  name: string;
  /** The three letters on the tickets. */
  code: string;
  /** The terminal: its middle, the way its front faces, along the front, in depth, its height. */
  terminal: Pose & { w: number; d: number; h: number };
  /** Its doors; where one comes out. */
  door: XZ;
  exit: Pose;
  /** The player's plane at the stand (nose this way), the other planes' stands. */
  stand: Pose;
  others: Pose[];
  runway: { ax: number; az: number; bx: number; bz: number; half: number };
  apron: XZ[];
  taxi: { p: XZ[]; half: number }[];
  tower: XZ;
  /** The ways of the travellers, from the street to the doors. */
  walks: XZ[][];
}

/** The block of TENZA City where its terminal is (no building of the city there). */
export const AIRPORT_BLOCK = { x: -570, z: 30 };
export const isAirportBlock = (bx: number, bz: number) => Math.abs(bx - AIRPORT_BLOCK.x) < 1 && Math.abs(bz - AIRPORT_BLOCK.z) < 1;
/** The land its runway takes west of the city: none of the suburbs' towers there. */
export const inAirfield = (x: number, z: number, margin = 0) => x > -1300 - margin && x < -626 + margin && Math.abs(z) < 1150 + margin;

/** Off the terminal's middle: `side` along its front (to the right, looking at it from the street), `out` in front of it. */
export function fromTerminal(a: Pick<Airport, 'terminal'>, side: number, out: number): XZ {
  const { x, z, heading } = a.terminal, s = Math.sin(heading), c = Math.cos(heading);
  return { x: x + s * out + c * side, z: z + c * out - s * side };
}

const TZ_T = { x: -575, z: 30, heading: Math.PI / 2, w: 34, d: 24, h: 11 };
const TENZA: Airport = {
  id: 'AIR-TENZA', world: 'tenza', name: 'Aéroport TENZA City', code: 'TNZ',
  terminal: TZ_T,
  door: { x: -563, z: 30 },
  exit: { x: -556.5, z: 30, heading: Math.PI / 2 },
  stand: { x: -672, z: 30, heading: Math.PI / 2 },
  others: [{ x: -672, z: -22, heading: Math.PI / 2 }, { x: -672, z: 82, heading: Math.PI / 2 }],
  runway: { ax: -840, az: 900, bx: -840, bz: -900, half: 22.5 },
  apron: [{ x: -632, z: -70 }, { x: -632, z: 130 }, { x: -738, z: 130 }, { x: -738, z: -70 }],
  taxi: [{ p: [{ x: -755, z: 840 }, { x: -755, z: -840 }], half: 9 }, { p: [{ x: -755, z: 840 }, { x: -840, z: 840 }], half: 9 }, { p: [{ x: -755, z: -840 }, { x: -840, z: -840 }], half: 9 }, { p: [{ x: -755, z: 30 }, { x: -840, z: 30 }], half: 9 }, { p: [{ x: -738, z: 95 }, { x: -755, z: 95 }], half: 10 }, { p: [{ x: -738, z: -35 }, { x: -755, z: -35 }], half: 10 }],
  tower: { x: -652, z: 124 },
  walks: [
    [{ x: -553.5, z: 12.5 }, { x: -555, z: 25 }, { x: -562.4, z: 29 }],
    [{ x: -553.5, z: 47.5 }, { x: -555, z: 35 }, { x: -562.4, z: 31 }],
  ],
};

// (the real terminal: 70 × 28 m, between Rue 8.056 and the apron)
const YT = { x: YDE.x - 64.1, z: YDE.z + 3060.2, heading: Math.atan2(-0.9147, -0.4041), w: 70.5, d: 27.7, h: 10 };
const at = (side: number, out: number) => fromTerminal({ terminal: YT }, side, out);
const Y = (p: [number, number]) => ({ x: YDE.x + p[0], z: YDE.z + p[1] });
const YAOUNDE: Airport = {
  id: 'AIR-YDE', world: 'yaounde', name: 'Aéroport de Yaoundé-Ville', code: 'YDE',
  terminal: YT,
  door: at(0, YT.d / 2),
  exit: { ...at(0, 20.5), heading: YT.heading },
  stand: { ...at(-6, -64), heading: YT.heading },
  others: [{ ...at(-52, -66), heading: YT.heading }, { ...at(-104, -66), heading: YT.heading }],
  runway: { ax: YDE.x + YDE_RUNWAY.ax, az: YDE.z + YDE_RUNWAY.az, bx: YDE.x + YDE_RUNWAY.bx, bz: YDE.z + YDE_RUNWAY.bz, half: YDE_RUNWAY.half },
  apron: YDE_APRON.map(Y),
  taxi: [
    { p: ([[-14, 3152], [0, 3128], [17, 3123], [32, 3128], [89, 3155], [104, 3171], [110, 3202]] as [number, number][]).map(Y), half: 8 },
    { p: ([[24, 3111], [86, 2968], [132, 2858], [152, 2830], [177, 2832], [220, 2854], [242, 2879], [245, 2898]] as [number, number][]).map(Y), half: 8 },
    { p: ([[220, 2854], [249, 2854], [271, 2841]] as [number, number][]).map(Y), half: 8 },
  ],
  tower: at(48, -4),
  walks: [
    [at(30, 17), at(12, 17.5), at(1.5, 14.6)],
    [at(-32, 17), at(-13, 17.5), at(-1.5, 14.6)],
  ],
};

// (the real terminal of Léopold-Sédar-Senghor, Yoff: 172 × 46 m, its front to the north, the apron and runway 03/21 behind)
const DT = { x: DKR.x + DKR_TERMINAL.x, z: DKR.z + DKR_TERMINAL.z, heading: DKR_TERMINAL.heading, w: DKR_TERMINAL.w, d: DKR_TERMINAL.d, h: 16 };
const dAt = (side: number, out: number) => fromTerminal({ terminal: DT }, side, out);
const D = (p: [number, number]) => ({ x: DKR.x + p[0], z: DKR.z + p[1] });
const DAKAR: Airport = {
  id: 'AIR-DKR', world: 'dakar', name: 'Aéroport Léopold-Sédar-Senghor', code: 'DKR',
  terminal: DT,
  door: dAt(0, DT.d / 2),
  exit: { ...dAt(0, 22), heading: DT.heading },
  stand: { ...dAt(-10, -80), heading: DT.heading },
  others: [{ ...dAt(-62, -82), heading: DT.heading }, { ...dAt(40, -82), heading: DT.heading }],
  runway: { ax: DKR.x + DKR_RUNWAY.ax, az: DKR.z + DKR_RUNWAY.az, bx: DKR.x + DKR_RUNWAY.bx, bz: DKR.z + DKR_RUNWAY.bz, half: DKR_RUNWAY.half },
  apron: DKR_APRON.map(D),
  taxi: [
    { p: ([[-9200, -2575], [-8880, -2585], [-8545, -2595]] as [number, number][]).map(D), half: 11 },
    { p: ([[-10000, -2700], [-9500, -2540], [-9200, -2575]] as [number, number][]).map(D), half: 9 },
  ],
  tower: dAt(115, -10),
  walks: [
    [dAt(34, 18), dAt(14, 18.5), dAt(1.5, DT.d / 2 + 0.9)],
    [dAt(-34, 18), dAt(-14, 18.5), dAt(-1.5, DT.d / 2 + 0.9)],
  ],
};
export const AIRPORTS: Record<WorldId, Airport> = { tenza: TENZA, yaounde: YAOUNDE, dakar: DAKAR };
/** Approximate one-way ticket prices in game currency, based on the requested NYC routes. */
export const PLANE_FARES: Record<WorldId, number> = { tenza: 250, yaounde: 850, dakar: 500 };
export function planeFare(from: WorldId, to: WorldId): number {
  if (from === to) return 0;
  if (from === 'tenza') return PLANE_FARES[to];
  if (to === 'tenza') return PLANE_FARES[from];
  return Math.round((PLANE_FARES[from] + PLANE_FARES[to]) / 2);
}
/** How far from the doors one can still take the plane (m). */
export const AIRPORT_REACH = 11;
/** The airport whose doors are within reach (null: none). */
export function airportAt(x: number, z: number, reach = AIRPORT_REACH): Airport | null {
  for (const a of Object.values(AIRPORTS)) if (Math.hypot(x - a.door.x, z - a.door.z) < reach) return a;
  return null;
}
