// The park round the pond of Les Érables (Étang des Mésanges): a path all round
// the water, the ways in from the streets, benches, lanterns, a bandstand,
// picnic tables, trees, flower beds and reeds. Positions local to the
// neighbourhood (see erables.ts). Drawn by ErablesBuilder, walked by ErablesLife.

/** The middle of the pond. */
export const POND_AT = { x: 240, z: 44 };
/** The pond's outline, as painted (radius along the angle; flattened along z). */
export const POND_FLAT = 0.8;
export const pondRadius = (a: number): number => 14 + Math.sin(a * 3) * 1.6;

export interface Spot { x: number; z: number }
/** A piece of furniture and the way it faces (heading: 0 looks towards +z). */
export interface Seat extends Spot { h: number }

/** The path round the water: how far its middle stands from the shore, half its width. */
export const POND_PATH = { off: 4.2, half: 1.3 };
/** A point `off` metres out from the shore, along the angle `a`. */
export const shoreAt = (a: number, off: number): Spot => {
  const r = pondRadius(a);
  return { x: POND_AT.x + Math.cos(a) * (r + off), z: POND_AT.z + Math.sin(a) * (r * POND_FLAT + off) };
};
/** Heading from a point to the middle of the water. */
const toWater = (p: Spot) => Math.atan2(POND_AT.x - p.x, POND_AT.z - p.z);
const facingWater = (a: number, off: number): Seat => {
  const p = shoreAt(a, off);
  return { ...p, h: toWater(p) };
};

export const POND_RING: Spot[] = Array.from({ length: 48 }, (_, i) => shoreAt((i / 48) * Math.PI * 2, POND_PATH.off));

/** The bandstand on the west side, its eight posts. */
export const BANDSTAND = { x: 211, z: 44, r: 3.4, h: 3.1 };
export const BANDSTAND_POSTS: Spot[] = Array.from({ length: 8 }, (_, i) => {
  const a = ((i + 0.5) / 8) * Math.PI * 2;
  return { x: BANDSTAND.x + Math.cos(a) * BANDSTAND.r, z: BANDSTAND.z + Math.sin(a) * BANDSTAND.r };
});

/** The ways in: from Rue des Tilleuls (north), from the loop (south, east), and to the bandstand. */
export const POND_WAYS: { x0: number; x1: number; z0: number; z1: number }[] = [
  { x0: POND_AT.x - 1.3, x1: POND_AT.x + 1.3, z0: 5.5, z1: shoreAt(-Math.PI / 2, POND_PATH.off).z },
  { x0: POND_AT.x - 1.3, x1: POND_AT.x + 1.3, z0: shoreAt(Math.PI / 2, POND_PATH.off).z, z1: 85.5 },
  { x0: shoreAt(0, POND_PATH.off).x, x1: 283.6, z0: POND_AT.z - 1.3, z1: POND_AT.z + 1.3 },
  { x0: BANDSTAND.x + 2.6, x1: shoreAt(Math.PI, POND_PATH.off).x, z0: POND_AT.z - 1.3, z1: POND_AT.z + 1.3 },
];

/** Benches on the outer side of the path, turned to the water. */
export const POND_BENCHES: Seat[] = [0.42, 0.98, 2.12, 2.7, 3.62, 4.2, 5.22, 5.85].map((a) => facingWater(a, 6.3));
/** Lanterns: between the benches, and along the ways in. */
export const POND_LANTERNS: Spot[] = [
  ...[0.7, 1.35, 1.8, 2.42, 3.92, 4.48, 4.95, 5.53].map((a) => shoreAt(a, 6.2)),
  { x: 242, z: 15 }, { x: 238, z: 72 }, { x: 273, z: 46 }, { x: 216.4, z: 46 },
];
/** Picnic tables, in the grass (the way their long side lies). */
export const POND_TABLES: Seat[] = [{ x: 215, z: 62, h: 0.4 }, { x: 222, z: 67.5, h: -0.5 }, { x: 216, z: 25, h: 1.1 }];
/** Round flower beds, where the ways meet the path. */
export const POND_BEDS: (Spot & { r: number })[] = [{ x: 235.4, z: 21.5, r: 1.5 }, { x: 244.6, z: 21.5, r: 1.5 }, { x: 266, z: 39.6, r: 1.4 }, { x: 266, z: 48.4, r: 1.4 }];
/** Reeds and rocks at the edge of the water, away from where one looks from the benches. */
export const POND_REEDS: Spot[] = [0.05, 0.16, 1.5, 1.62, 1.74, 3.0, 3.12, 3.26, 4.66, 4.78].map((a) => shoreAt(a, -0.25));
export const POND_ROCKS: (Spot & { r: number })[] = [0.3, 1.2, 1.95, 2.5, 3.45, 4.35, 5.05, 5.7].map((a, i) => ({ ...shoreAt(a, 0.55), r: 0.32 + (i % 3) * 0.12 }));
export const POND_SIGN: Seat = { x: 244.4, z: 10, h: Math.PI };

/** Trees of the park (`k`: size). */
export const POND_TREES: (Spot & { k: number })[] = [
  ...[0.24, 0.84, 1.18, 2.0, 2.56, 3.86, 4.32, 5.1, 5.7].map((a, i) => ({ ...shoreAt(a, 9.6 + (i % 3) * 1.1), k: 0.95 + (i % 4) * 0.12 })),
  { x: 230, z: 12, k: 0.9 }, { x: 250.5, z: 12.5, k: 1.0 }, { x: 206, z: 34, k: 1.1 }, { x: 206, z: 54, k: 1.0 }, { x: 210, z: 70, k: 1.15 },
];

/** Something of the park stands within `m` of a point (paths, water, furniture)? */
export function inPondPark(x: number, z: number, m = 0): boolean {
  const a = Math.atan2(z - POND_AT.z, x - POND_AT.x);
  const q = shoreAt(a, 8 + m);
  if (Math.hypot(x - POND_AT.x, z - POND_AT.z) < Math.hypot(q.x - POND_AT.x, q.z - POND_AT.z)) return true;
  if (POND_WAYS.some((w) => x > w.x0 - m && x < w.x1 + m && z > w.z0 - m && z < w.z1 + m)) return true;
  if (Math.hypot(x - BANDSTAND.x, z - BANDSTAND.z) < BANDSTAND.r + 0.6 + m) return true;
  return [...POND_TABLES, ...POND_BEDS, POND_SIGN].some((p) => Math.hypot(x - p.x, z - p.z) < 1.8 + m);
}
