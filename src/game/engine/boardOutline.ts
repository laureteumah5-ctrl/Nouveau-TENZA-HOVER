// The shape of a board seen from above, whatever its model: the edge of its deck,
// all round, and how high that edge is. The ice hangs from it (IceShell).
import * as THREE from 'three';

export interface EdgePoint { x: number; y: number; z: number }
const SLICES = 36;

/** `parts`: the board's meshes, each with its place in the board's frame. Points all round, a closed line; none: no mesh. */
export function boardOutline(parts: { geometry: THREE.BufferGeometry; at: THREE.Matrix4 }[]): EdgePoint[] {
  const v = new THREE.Vector3(), pts: Float32Array[] = [];
  let z0 = Infinity, z1 = -Infinity;
  for (const p of parts) {
    const pos = p.geometry.getAttribute('position');
    const q = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(p.at).toArray(q, i * 3);
      z0 = Math.min(z0, v.z);
      z1 = Math.max(z1, v.z);
    }
    pts.push(q);
  }
  if (!(z1 > z0)) return [];
  const h = (z1 - z0) / SLICES;
  // (the widest on each side of every slice, across each triangle's edges)
  const lo = Array.from({ length: SLICES }, () => ({ x: Infinity, y: 0 })), hi = Array.from({ length: SLICES }, () => ({ x: -Infinity, y: 0 }));
  parts.forEach((p, k) => {
    const q = pts[k], index = p.geometry.getIndex(), n = index ? index.count : q.length / 3;
    for (let i = 0; i + 2 < n; i += 3) for (let e = 0; e < 3; e++) {
      const a = (index ? index.getX(i + e) : i + e) * 3, b = (index ? index.getX(i + ((e + 1) % 3)) : i + ((e + 1) % 3)) * 3;
      const steps = Math.max(1, Math.ceil(Math.abs(q[b + 2] - q[a + 2]) / (h * 0.5)));
      for (let s = 0; s < steps; s++) {
        const t = s / steps, x = q[a] + (q[b] - q[a]) * t, y = q[a + 1] + (q[b + 1] - q[a + 1]) * t, z = q[a + 2] + (q[b + 2] - q[a + 2]) * t;
        const j = Math.min(SLICES - 1, Math.max(0, Math.floor((z - z0) / h)));
        if (!(x === x && z === z)) continue; // (a broken point in a model)
        if (x < lo[j].x) lo[j] = { x, y };
        if (x > hi[j].x) hi[j] = { x, y };
      }
    }
  });
  const out: EdgePoint[] = [], full = lo.map((l, j) => j).filter((j) => lo[j].x <= hi[j].x);
  // (the first and last slices on the very ends)
  const at = (j: number) => (j === full[0] ? z0 : j === full[full.length - 1] ? z1 : z0 + (j + 0.5) * h);
  for (const j of full) out.push({ x: hi[j].x, y: hi[j].y, z: at(j) });
  for (const j of full.slice().reverse()) out.push({ x: lo[j].x, y: lo[j].y, z: at(j) });
  return out;
}

/** The point `share` (0..1) of the way round the outline. */
export function along(edge: EdgePoint[], share: number): EdgePoint {
  const len = edge.map((p, i) => Math.hypot(edge[(i + 1) % edge.length].x - p.x, edge[(i + 1) % edge.length].z - p.z));
  let d = (share - Math.floor(share)) * len.reduce((a, b) => a + b, 0), i = 0;
  while (i < len.length - 1 && d > len[i]) d -= len[i++];
  const a = edge[i], b = edge[(i + 1) % edge.length], t = len[i] ? Math.min(1, d / len[i]) : 0;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
}
