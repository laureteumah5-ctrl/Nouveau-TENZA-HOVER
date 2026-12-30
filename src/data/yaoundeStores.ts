// The fifty TENZA Stores of Yaoundé: small street shops on free plots
// (scripts/yaounde/stores.ts). The shop opens at the door; no walking in.
// Pure data (no three.js).
import { YDE_STORE_ROWS } from './yaoundeStoreRows';
import { YDE_STORE_D, YDE_STORE_W } from './yaoundeStoreSize';
export * from './yaoundeStoreSize';

export interface YdeStore {
  id: string;
  name: string;
  /** Its middle; y: its floor. */
  x: number;
  y: number;
  z: number;
  /** The way its front faces (the street). */
  facing: number;
  /** In front of its door. */
  door: { x: number; z: number };
}

export const YDE_STORES: YdeStore[] = YDE_STORE_ROWS.map(([x, y, z, facing, street], i) => ({
  id: `YDE-S${i + 1}`, name: `TENZA Store ${street || `Yaoundé ${i + 1}`}`, x, y, z, facing,
  door: { x: x + Math.sin(facing) * (YDE_STORE_D / 2 + 1), z: z + Math.cos(facing) * (YDE_STORE_D / 2 + 1) },
}));

/** The store whose door is within reach (null: none). */
export const ydeStoreAt = (x: number, z: number, reach = 3.2): YdeStore | null => YDE_STORES.find((s) => Math.abs(s.door.x - x) < reach && Math.abs(s.door.z - z) < reach && Math.hypot(s.door.x - x, s.door.z - z) < reach) ?? null;

/** The four corners of its walls (x, z pairs). */
export function ydeStoreCorners(s: YdeStore, margin = 0): Float64Array {
  const sin = Math.sin(s.facing), cos = Math.cos(s.facing), w = YDE_STORE_W / 2 + margin, d = YDE_STORE_D / 2 + margin;
  return new Float64Array([[-w, -d], [w, -d], [w, d], [-w, d]].flatMap(([u, v]) => [s.x + u * cos + v * sin, s.z - u * sin + v * cos]));
}
