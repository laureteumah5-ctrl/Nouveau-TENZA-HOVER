// The waters of the world: the pond of Les Érables, the pools behind the houses,
// the fountains. Where they are, their shape, how deep, and where their surface
// stands. The pond can be ridden on (the boards float over it) and waded into.
import { ERABLES, ER_KERB } from './erables';
import { HOUSES, PLACES } from './erablesLots';
import { RES, RES_KERB } from './residential';
import { RES_HOMES, homeToLocal } from './residentialLots';
import { CITY_HALF, isParkBlock, PARK_HEIGHT } from './world';

export type WaterKind = 'pond' | 'pool' | 'fountain';
export interface WaterBody {
  id: string;
  kind: WaterKind;
  x: number;
  z: number;
  /** The surface at rest (world height, m), as it is painted. */
  y: number;
  /** Half sizes (m, along the world's x and z). */
  hx: number;
  hz: number;
  depth: number;
  /** Radius of what stands in the middle (a fountain's column). */
  core: number;
  /** Fountains: the ring where the water of the upper bowl falls (radius, height above the surface). */
  fall?: { r: number; h: number };
}

/** The pond's outline, as painted (radius along the angle; flattened along z). */
export const POND_FLAT = 0.8;
export const pondRadius = (a: number): number => 14 + Math.sin(a * 3) * 1.6;

const pondArea = PLACES.find((p) => p.kind === 'pond')!.area;
export const POND: WaterBody = {
  id: 'pond', kind: 'pond', x: ERABLES.x + (pondArea.x0 + pondArea.x1) / 2, z: ERABLES.z + (pondArea.z0 + pondArea.z1) / 2,
  y: ER_KERB + 0.04, hx: 15.8, hz: 15.8 * POND_FLAT, depth: 0.7, core: 0,
};

/** Distance to the shore (m) at a point of the body's own frame: positive over the water. */
export function shoreOf(b: WaterBody, x: number, z: number): number {
  if (b.kind === 'pond') {
    const q = z / POND_FLAT;
    return (pondRadius(Math.atan2(q, x)) - Math.hypot(x, q)) * 0.9;
  }
  if (b.kind === 'pool') return Math.min(b.hx - Math.abs(x), b.hz - Math.abs(z));
  const r = Math.hypot(x, z);
  return Math.min(b.hx - r, r - b.core);
}

/** Depth of the pond under a world point (m): 0 on the shore and elsewhere, deeper towards the middle. */
export function pondDepth(x: number, z: number): number {
  const dx = x - POND.x, dz = z - POND.z;
  if (Math.abs(dx) > POND.hx || Math.abs(dz) > POND.hz) return 0;
  const d = shoreOf(POND, dx, dz);
  if (d <= 0) return 0;
  const t = Math.min(1, d / 5);
  return POND.depth * t * t * (3 - 2 * t);
}

const bodies: WaterBody[] = [POND];
for (let x = -CITY_HALF + 30; x < CITY_HALF; x += 60) {
  for (let z = -CITY_HALF + 30; z < CITY_HALF; z += 60) {
    if (isParkBlock(x, z)) bodies.push({ id: `park${x},${z}`, kind: 'fountain', x, z, y: PARK_HEIGHT + 0.72, hx: 2.9, hz: 2.9, depth: 0.5, core: 0.62, fall: { r: 1.24, h: 1.58 } });
  }
}
bodies.push({ id: 'market', kind: 'fountain', x: ERABLES.x, z: ERABLES.z + 130, y: ER_KERB + 0.45, hx: 3, hz: 3, depth: 0.35, core: 0.3, fall: { r: 0.42, h: 1.3 } });
for (const h of HOUSES) {
  if (!h.pool) continue;
  const mx = h.garageSide * (h.w / 2) * 0.2, mz = -h.d / 2 - 5 - 0.3;
  const p = homeToLocal(h, mx, mz), across = h.facing === 0 || h.facing === 2;
  bodies.push({ id: `er${h.id}`, kind: 'pool', x: ERABLES.x + p.x, z: ERABLES.z + p.z, y: ER_KERB + 0.32, hx: across ? 2.9 : 1.7, hz: across ? 1.7 : 2.9, depth: 1.2, core: 0 });
}
for (const h of RES_HOMES) {
  const p = h.poolRect;
  if (p) bodies.push({ id: `res${h.id}`, kind: 'pool', x: RES.x + (p.x0 + p.x1) / 2, z: RES.z + (p.z0 + p.z1) / 2, y: RES_KERB + 0.32, hx: (p.x1 - p.x0) / 2, hz: (p.z1 - p.z0) / 2, depth: 1.5, core: 0 });
}
export const WATERS: readonly WaterBody[] = bodies;

/** The water nearest to a point, within `reach` m of its edge (null: none). */
export function nearestWater(x: number, z: number, reach: number): WaterBody | null {
  let best: WaterBody | null = null, bd = reach;
  for (const b of WATERS) {
    const d = Math.hypot(b.x - x, b.z - z) - Math.max(b.hx, b.hz);
    if (d < bd) {
      bd = d;
      best = b;
    }
  }
  return best;
}
