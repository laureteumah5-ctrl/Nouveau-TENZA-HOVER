// Turns of the NPC riders at the city junctions (pure geometry, no Three.js;
// tested in scripts/test-riders.ts).
//
// A rider rides a lane of a street: axis of the street, direction, street
// coordinate and distance right of the direction of travel. At a junction it
// goes straight on or turns right / left into the same lane of the crossing
// street along a smooth curve (quadratic Bézier through the corner of the two
// lane lines). Riders on the kerb half of the lanes turn; those riding the
// other half of the two-way hover lane go straight on. A left turn waits for
// the traffic coming the other way.
import { BLOCK_SIZE, CITY_HALF, ROAD_HALF } from '../../data/world';

export type Axis = 'x' | 'z';
export type TurnKind = 'straight' | 'left' | 'right';
export interface LaneState { axis: Axis; dir: 1 | -1; road: number; laneOff: number }
export interface Mover { x: number; z: number; heading: number; speed: number }
interface V { x: number; z: number }

export interface TurnPath {
  kind: 'left' | 'right';
  s: V;
  p: V;
  e: V;
  /** Along-street coordinate (incoming street) where the curve starts. */
  startS: number;
  /** Lane and along-street coordinate once the curve is done. */
  next: LaneState & { s: number };
}

const fwdOf = (axis: Axis, dir: 1 | -1): V => (axis === 'x' ? { x: dir, z: 0 } : { x: 0, z: dir });
const rightOf = (f: V): V => ({ x: -f.z, z: f.x });

/** World position of a rider at along-street coordinate `s` in lane `l`. */
export function lanePos(l: LaneState, s: number, extraOff = 0): V {
  const o = l.laneOff + extraOff;
  return l.axis === 'x' ? { x: s, z: l.road + l.dir * o } : { x: l.road - l.dir * o, z: s };
}

/** Junction a rider at along-street coordinate `s` rides into next. */
export function nextJunction(l: LaneState, s: number): { ix: number; iz: number; at: number } {
  const at = l.dir > 0 ? Math.ceil((s + 0.5) / BLOCK_SIZE) * BLOCK_SIZE : Math.floor((s - 0.5) / BLOCK_SIZE) * BLOCK_SIZE;
  return l.axis === 'x' ? { ix: at, iz: l.road, at } : { ix: l.road, iz: at, at };
}

/** Ways out of junction (ix, iz) for a rider in lane `l` (streets that go on inside the city). */
export function turnOptions(l: LaneState, ix: number, iz: number): TurnKind[] {
  if (Math.abs(ix) > CITY_HALF || Math.abs(iz) > CITY_HALF) return [];
  const f = fwdOf(l.axis, l.dir);
  const goesOn = (d: V) => Math.abs(ix + d.x * BLOCK_SIZE) <= CITY_HALF && Math.abs(iz + d.z * BLOCK_SIZE) <= CITY_HALF;
  const out: TurnKind[] = [];
  if (goesOn(f)) out.push('straight');
  if (l.laneOff > 0) {
    const r = rightOf(f);
    if (goesOn(r)) out.push('right');
    if (goesOn({ x: -r.x, z: -r.z })) out.push('left');
  }
  return out;
}

/** Curve from lane `l` into the same lane of the crossing street at (ix, iz). */
export function turnPath(l: LaneState, ix: number, iz: number, kind: 'left' | 'right'): TurnPath {
  const f = fwdOf(l.axis, l.dir);
  const r = rightOf(f);
  const g = kind === 'right' ? r : { x: -r.x, z: -r.z }; // direction out of the junction
  const rg = rightOf(g);
  const L = l.laneOff;
  // Corner where the incoming and outgoing lane lines meet
  const p = { x: ix + (r.x + rg.x) * L, z: iz + (r.z + rg.z) * L };
  // Tight curve to the right (kept off the kerb corner: the middle of the
  // curve is d/4 further out than the corner); to the left a wide one across
  // the junction
  const d = kind === 'right' ? Math.max(2.5, Math.min(4.2, 4 * (ROAD_HALF - 0.2 - L))) : 2 * L;
  const s = { x: p.x - f.x * d, z: p.z - f.z * d };
  const e = { x: p.x + g.x * d, z: p.z + g.z * d };
  const axis: Axis = g.x !== 0 ? 'x' : 'z';
  const dir = (g.x !== 0 ? Math.sign(g.x) : Math.sign(g.z)) as 1 | -1;
  return {
    kind, s, p, e,
    startS: l.axis === 'x' ? s.x : s.z,
    next: { axis, dir, road: axis === 'x' ? iz : ix, laneOff: L, s: axis === 'x' ? e.x : e.z },
  };
}

/** Point and tangent of the curve at parameter t (0 … 1). */
export function turnPoint(t: TurnPath, u: number): { x: number; z: number; tx: number; tz: number } {
  const a = (1 - u) * (1 - u), b = 2 * (1 - u) * u, c = u * u;
  return {
    x: a * t.s.x + b * t.p.x + c * t.e.x,
    z: a * t.s.z + b * t.p.z + c * t.e.z,
    tx: 2 * (1 - u) * (t.p.x - t.s.x) + 2 * u * (t.e.x - t.p.x),
    tz: 2 * (1 - u) * (t.p.z - t.s.z) + 2 * u * (t.e.z - t.p.z),
  };
}

/**
 * Left turn: can the rider cut across now? Nobody coming the other way on
 * this street is in the junction or reaches it within about 4 s.
 */
export function leftTurnClear(l: LaneState, ix: number, iz: number, movers: Mover[]): boolean {
  const f = fwdOf(l.axis, l.dir);
  for (const c of movers) {
    if (Math.sin(c.heading) * f.x + Math.cos(c.heading) * f.z > -0.7) continue; // not coming the other way
    const dx = c.x - ix, dz = c.z - iz;
    if (Math.abs(dx * -f.z + dz * f.x) > ROAD_HALF + 1) continue; // not on this street
    const along = dx * f.x + dz * f.z; // > 0: on the far side, coming towards the junction
    if (along < -ROAD_HALF) continue; // already through
    if (along - ROAD_HALF < Math.max(10, c.speed * 4)) return false;
  }
  return true;
}
