// The streets of Dakar as meshes (no textures): the sand at their edges, the
// pavement and the black-and-white kerbs of the avenues, the asphalt with round
// bends, the lane lines. Each layer lies a little above the one before, so at a
// junction the crossing street's asphalt covers the other's kerbs by itself.
import * as THREE from 'three';
import type { DakarTileData } from '../../data/dakar';

export type DakarRoadLayer = 'sand' | 'pavement' | 'kerbDark' | 'kerbLight' | 'paved' | 'dirt' | 'line';
const Y: Record<DakarRoadLayer, number> = { sand: 0.03, pavement: 0.045, kerbDark: 0.06, kerbLight: 0.06, dirt: 0.07, paved: 0.08, line: 0.095 };
const COLOR: Record<DakarRoadLayer, number> = { sand: 0xb49a70, pavement: 0xa89c8c, kerbDark: 0x1d1e1f, kerbLight: 0xe6e2d6, paved: 0x383a3a, dirt: 0x957a5d, line: 0xe9e6da };
export const DAKAR_ROAD_LAYERS = Object.keys(Y) as DakarRoadLayer[];

export function dakarRoadMaterials(): Record<DakarRoadLayer, THREE.MeshStandardMaterial> {
  return Object.fromEntries(DAKAR_ROAD_LAYERS.map((k, i) => [k, new THREE.MeshStandardMaterial({
    color: COLOR[k], roughness: 0.96, polygonOffset: true, polygonOffsetFactor: -Y[k] * 40, polygonOffsetUnits: -i,
  })])) as Record<DakarRoadLayer, THREE.MeshStandardMaterial>;
}

/** A flat band beside the line (ax, az) → (bx, bz), from `from` to `to` metres to its right, facing up. */
function band(out: number[], y: number, ax: number, az: number, bx: number, bz: number, nx: number, nz: number, a: number, b: number) {
  const from = Math.min(a, b), to = Math.max(a, b);
  const x0 = ax + nx * from, z0 = az + nz * from, x1 = ax + nx * to, z1 = az + nz * to;
  const x2 = bx + nx * from, z2 = bz + nz * from, x3 = bx + nx * to, z3 = bz + nz * to;
  out.push(x0, y, z0, x1, y, z1, x2, y, z2, x2, y, z2, x1, y, z1, x3, y, z3);
}

/** A round end, so that the pieces of a bend join. */
function disc(out: number[], y: number, x: number, z: number, r: number) {
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2, b = ((k + 1) / 8) * Math.PI * 2;
    out.push(x, y, z, x + Math.cos(b) * r, y, z + Math.sin(b) * r, x + Math.cos(a) * r, y, z + Math.sin(a) * r);
  }
}

/** The positions of each layer for a tile (local metres of the city). */
export function dakarRoadPositions(data: Pick<DakarTileData, 'roads'>): Record<DakarRoadLayer, number[]> {
  const L = Object.fromEntries(DAKAR_ROAD_LAYERS.map((k) => [k, [] as number[]])) as Record<DakarRoadLayer, number[]>;
  for (const [kind, flags, , width, points] of data.roads) {
    const paved = Boolean(flags & 1), half = width / 20, top: DakarRoadLayer = paved ? 'paved' : 'dirt';
    // (avenues and main streets: pavements and kerbs; footpaths: only their surface)
    const avenue = paved && kind <= 4, walk = paved && kind <= 5, lined = walk && half >= 2.7;
    let run = 0;
    for (let i = 0; i < points.length; i++) {
      const bx = points[i][0] / 10, bz = points[i][1] / 10;
      disc(L[top], Y[top], bx, bz, half);
      if (!i) continue;
      const ax = points[i - 1][0] / 10, az = points[i - 1][1] / 10, length = Math.hypot(bx - ax, bz - az);
      if (length < 1) continue;
      const dx = (bx - ax) / length, dz = (bz - az) / length, nx = -dz, nz = dx;
      band(L[top], Y[top], ax, az, bx, bz, nx, nz, -half, half);
      if (kind <= 5) for (const s of [1, -1]) band(L.sand, Y.sand, ax, az, bx, bz, nx, nz, s * (half - 0.1), s * (half + (walk ? 3.2 : 1.1)));
      if (walk) for (const s of [1, -1]) band(L.pavement, Y.pavement, ax, az, bx, bz, nx, nz, s * (half + 0.3), s * (half + 2.2));
      // the kerbs' blocks (1 m black, 1 m white) and the dashes (3 m, then 4 m), counted along the whole street
      const piece = (from: number, to: number, f: (x0: number, z0: number, x1: number, z1: number) => void) => f(ax + dx * from, az + dz * from, ax + dx * to, az + dz * to);
      if (avenue) for (let at = -(run % 2); at < length; at += 1) {
        const from = Math.max(0, at), to = Math.min(length, at + 1);
        if (to - from < 0.05) continue;
        const layer = Math.floor((run + from + 0.01)) % 2 ? 'kerbLight' : 'kerbDark';
        piece(from, to, (x0, z0, x1, z1) => { for (const s of [1, -1]) band(L[layer], Y[layer], x0, z0, x1, z1, nx, nz, s * (half - 0.02), s * (half + 0.3)); });
      }
      if (lined) for (let at = -(run % 7); at < length; at += 7) {
        const from = Math.max(0, at), to = Math.min(length, at + 3);
        if (to - from > 0.3) piece(from, to, (x0, z0, x1, z1) => band(L.line, Y.line, x0, z0, x1, z1, nx, nz, -0.08, 0.08));
      }
      if (paved && kind <= 2) for (const s of [1, -1]) band(L.line, Y.line, ax, az, bx, bz, nx, nz, s * (half - 0.42), s * (half - 0.3));
      run += length;
    }
  }
  return L;
}
