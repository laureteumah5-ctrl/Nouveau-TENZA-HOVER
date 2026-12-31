// The fifty TENZA Stores of Yaoundé and the fifty of Dakar: small street shops
// on free plots (scripts/yaounde/stores.ts [dakar]). The shop opens at the door; no walking in.
// Pure data (no three.js).
import { YDE_STORE_ROWS } from './yaoundeStoreRows';
import { DKR_STORE_ROWS } from './dakarStoreRows';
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

const stores = (rows: typeof YDE_STORE_ROWS, tag: string, town: string): YdeStore[] => rows.map(([x, y, z, facing, street], i) => ({
  id: `${tag}-S${i + 1}`, name: `TENZA Store ${street || `${town} ${i + 1}`}`, x, y, z, facing,
  door: { x: x + Math.sin(facing) * (YDE_STORE_D / 2 + 1), z: z + Math.cos(facing) * (YDE_STORE_D / 2 + 1) },
}));
export const YDE_STORES: YdeStore[] = stores(YDE_STORE_ROWS, 'YDE', 'Yaoundé');
export const DKR_STORES: YdeStore[] = stores(DKR_STORE_ROWS, 'DKR', 'Dakar');
const ALL = [...YDE_STORES, ...DKR_STORES];

/** The store whose door is within reach (null: none). */
export const ydeStoreAt = (x: number, z: number, reach = 3.2): YdeStore | null => ALL.find((s) => Math.abs(s.door.x - x) < reach && Math.abs(s.door.z - z) < reach && Math.hypot(s.door.x - x, s.door.z - z) < reach) ?? null;

/** The four corners of its walls (x, z pairs). */
export function ydeStoreCorners(s: YdeStore, margin = 0): Float64Array {
  const sin = Math.sin(s.facing), cos = Math.cos(s.facing), w = YDE_STORE_W / 2 + margin, d = YDE_STORE_D / 2 + margin;
  return new Float64Array([[-w, -d], [w, -d], [w, d], [-w, d]].flatMap(([u, v]) => [s.x + u * cos + v * sin, s.z - u * sin + v * cos]));
}
