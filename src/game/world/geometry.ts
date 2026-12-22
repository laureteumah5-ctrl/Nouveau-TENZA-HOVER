// Tiny geometry accumulator: many boxes/quads with world-space UVs are
// appended into flat arrays and turned into ONE BufferGeometry per material
// (per chunk). This replaces thousands of individual meshes.
import * as THREE from 'three';

export class GeometryBucket {
  positions: number[] = [];
  normals: number[] = [];
  uvs: number[] = [];
  colors: number[] | null = null;
  indices: number[] = [];

  constructor(withColors = false) {
    if (withColors) this.colors = [];
  }

  get vertexCount() {
    return this.positions.length / 3;
  }

  /** Quad p0→p1→p2→p3 (counter-clockwise seen from the normal side). */
  quad(
    p0: number[], p1: number[], p2: number[], p3: number[],
    n: number[],
    uv0: number[], uv1: number[], uv2: number[], uv3: number[],
    color?: number[],
  ) {
    const b = this.vertexCount;
    this.positions.push(...p0, ...p1, ...p2, ...p3);
    for (let i = 0; i < 4; i++) this.normals.push(n[0], n[1], n[2]);
    this.uvs.push(...uv0, ...uv1, ...uv2, ...uv3);
    if (this.colors) {
      const c = color || [1, 1, 1];
      for (let i = 0; i < 4; i++) this.colors.push(c[0], c[1], c[2]);
    }
    this.indices.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }

  /**
   * Vertical wall quads around an axis-aligned box, UVs in metres / tile size.
   * y0..y1 vertical extent. uOffset shifts the texture so buildings differ.
   */
  boxSides(cx: number, cz: number, w: number, d: number, y0: number, y1: number, tileW: number, tileH: number, uOffset = 0, vOffset = 0, color?: number[]) {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    const v0 = vOffset + y0 / tileH, v1 = vOffset + y1 / tileH;
    const uw = w / tileW, ud = d / tileW;
    // +Z face
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [uOffset, v0], [uOffset + uw, v0], [uOffset + uw, v1], [uOffset, v1], color);
    // -Z face
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [uOffset, v0], [uOffset + uw, v0], [uOffset + uw, v1], [uOffset, v1], color);
    // +X face
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [uOffset, v0], [uOffset + ud, v0], [uOffset + ud, v1], [uOffset, v1], color);
    // -X face
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [uOffset, v0], [uOffset + ud, v0], [uOffset + ud, v1], [uOffset, v1], color);
  }

  /** Horizontal top face (roof / slab top), UV in metres / tile. */
  top(cx: number, cz: number, w: number, d: number, y: number, tile = 8, color?: number[]) {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0], [x0 / tile, z1 / tile], [x1 / tile, z1 / tile], [x1 / tile, z0 / tile], [x0 / tile, z0 / tile], color);
  }

  /** Solid box (sides + top) with the same material on every face. */
  box(cx: number, y0: number, cz: number, w: number, h: number, d: number, tile = 4, color?: number[]) {
    this.boxSides(cx, cz, w, d, y0, y0 + h, tile, tile, 0, 0, color);
    this.top(cx, cz, w, d, y0 + h, tile, color);
  }

  /** Gable roof along X (ridge parallel to X). */
  gableRoof(cx: number, cz: number, w: number, d: number, y: number, h: number, alongX: boolean, color?: number[]) {
    const tile = 4;
    if (alongX) {
      const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
      const slope = Math.hypot(d / 2, h);
      const ny = (d / 2) / slope, nz = h / slope;
      this.quad([x0, y, z1], [x1, y, z1], [x1, y + h, cz], [x0, y + h, cz], [0, ny, nz], [0, 0], [w / tile, 0], [w / tile, slope / tile], [0, slope / tile], color);
      this.quad([x1, y, z0], [x0, y, z0], [x0, y + h, cz], [x1, y + h, cz], [0, ny, -nz], [0, 0], [w / tile, 0], [w / tile, slope / tile], [0, slope / tile], color);
      // gables (triangles as degenerate quads)
      this.quad([x0, y, z0], [x0, y, z1], [x0, y + h, cz], [x0, y + h, cz], [-1, 0, 0], [0, 0], [d / tile, 0], [d / 2 / tile, h / tile], [d / 2 / tile, h / tile], color);
      this.quad([x1, y, z1], [x1, y, z0], [x1, y + h, cz], [x1, y + h, cz], [1, 0, 0], [0, 0], [d / tile, 0], [d / 2 / tile, h / tile], [d / 2 / tile, h / tile], color);
    } else {
      const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
      const slope = Math.hypot(w / 2, h);
      const ny = (w / 2) / slope, nx = h / slope;
      this.quad([x1, y, z1], [x1, y, z0], [cx, y + h, z0], [cx, y + h, z1], [nx, ny, 0], [0, 0], [d / tile, 0], [d / tile, slope / tile], [0, slope / tile], color);
      this.quad([x0, y, z0], [x0, y, z1], [cx, y + h, z1], [cx, y + h, z0], [-nx, ny, 0], [0, 0], [d / tile, 0], [d / tile, slope / tile], [0, slope / tile], color);
      this.quad([x0, y, z1], [x1, y, z1], [cx, y + h, z1], [cx, y + h, z1], [0, 0, 1], [0, 0], [w / tile, 0], [w / 2 / tile, h / tile], [w / 2 / tile, h / tile], color);
      this.quad([x1, y, z0], [x0, y, z0], [cx, y + h, z0], [cx, y + h, z0], [0, 0, -1], [0, 0], [w / tile, 0], [w / 2 / tile, h / tile], [w / 2 / tile, h / tile], color);
    }
  }

  /**
   * Wall of given half-thickness extruded along a 2D polyline (guard rails,
   * barriers, curved median). Sides + top.
   */
  wallAlong(points: { x: number; z: number }[], halfT: number, y0: number, y1: number, tile = 4, color?: number[]) {
    let acc = 0;
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1];
      const dx = b.x - a.x, dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1e-6;
      const nx = -dz / len, nz = dx / len; // left normal
      const u0 = acc / tile, u1 = (acc + len) / tile;
      acc += len;
      const la = [a.x + nx * halfT, a.z + nz * halfT], lb = [b.x + nx * halfT, b.z + nz * halfT];
      const ra = [a.x - nx * halfT, a.z - nz * halfT], rb = [b.x - nx * halfT, b.z - nz * halfT];
      const v0 = y0 / tile, v1 = y1 / tile;
      // left side (normal +n)
      this.quad([la[0], y0, la[1]], [lb[0], y0, lb[1]], [lb[0], y1, lb[1]], [la[0], y1, la[1]], [nx, 0, nz], [u0, v0], [u1, v0], [u1, v1], [u0, v1], color);
      // right side (normal -n)
      this.quad([rb[0], y0, rb[1]], [ra[0], y0, ra[1]], [ra[0], y1, ra[1]], [rb[0], y1, rb[1]], [-nx, 0, -nz], [u1, v0], [u0, v0], [u0, v1], [u1, v1], color);
      // top
      this.quad([la[0], y1, la[1]], [lb[0], y1, lb[1]], [rb[0], y1, rb[1]], [ra[0], y1, ra[1]], [0, 1, 0], [u0, 0.1], [u1, 0.1], [u1, 0], [u0, 0], color);
    }
  }

  /** Flat ribbon (road surface) along a polyline, UV u across 0..1, v along in metres/tileLen. */
  ribbon(points: { x: number; z: number }[], halfW: number, y: number, tileLen: number) {
    let acc = 0;
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1];
      const dx = b.x - a.x, dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1e-6;
      // Use averaged normals at joints for a seamless curve
      const n0 = this.jointNormal(points, i);
      const n1 = this.jointNormal(points, i + 1);
      const v0 = acc / tileLen, v1 = (acc + len) / tileLen;
      acc += len;
      const la = [a.x + n0[0] * halfW, a.z + n0[1] * halfW], ra = [a.x - n0[0] * halfW, a.z - n0[1] * halfW];
      const lb = [b.x + n1[0] * halfW, b.z + n1[1] * halfW], rb = [b.x - n1[0] * halfW, b.z - n1[1] * halfW];
      this.quad([la[0], y, la[1]], [lb[0], y, lb[1]], [rb[0], y, rb[1]], [ra[0], y, ra[1]], [0, 1, 0], [0, v0], [0, v1], [1, v1], [1, v0]);
    }
  }

  private jointNormal(points: { x: number; z: number }[], i: number): [number, number] {
    const p = points[Math.max(0, i - 1)], q = points[Math.min(points.length - 1, i + 1)];
    const dx = q.x - p.x, dz = q.z - p.z;
    const len = Math.hypot(dx, dz) || 1e-6;
    return [-dz / len, dx / len];
  }

  toGeometry(): THREE.BufferGeometry | null {
    if (this.indices.length === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    if (this.colors) g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    const idx = this.vertexCount > 65535 ? new THREE.Uint32BufferAttribute(this.indices, 1) : new THREE.Uint16BufferAttribute(this.indices, 1);
    g.setIndex(idx);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

/** Builds an InstancedMesh from a list of matrices (and optional colors). */
export function makeInstanced(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  matrices: THREE.Matrix4[],
  colors?: THREE.Color[],
  opts: { castShadow?: boolean; receiveShadow?: boolean } = {},
): THREE.InstancedMesh | null {
  if (matrices.length === 0) return null;
  const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
  for (let i = 0; i < matrices.length; i++) mesh.setMatrixAt(i, matrices[i]);
  if (colors) for (let i = 0; i < colors.length; i++) mesh.setColorAt(i, colors[i]);
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = Boolean(opts.castShadow);
  mesh.receiveShadow = Boolean(opts.receiveShadow);
  mesh.computeBoundingSphere();
  return mesh;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

export function composeMatrix(x: number, y: number, z: number, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0): THREE.Matrix4 {
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  _p.set(x, y, z);
  _s.set(sx, sy, sz);
  return new THREE.Matrix4().compose(_p, _q, _s);
}

export function setInstanceTransform(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, ry = 0, s = 1, rx = 0, rz = 0) {
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  _p.set(x, y, z);
  _s.set(s, s, s);
  _m.compose(_p, _q, _s);
  mesh.setMatrixAt(i, _m);
}

/** Merges non-indexed copies of several geometries (position/normal/uv). */
export function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
    const nonIndexed = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  let count = 0;
  for (const g of nonIndexed) count += g.attributes.position.count;
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  let o = 0;
  for (const g of nonIndexed) {
    pos.set(g.attributes.position.array as Float32Array, o * 3);
    nor.set(g.attributes.normal.array as Float32Array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array as Float32Array, o * 2);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.computeBoundingSphere();
  return out;
}

/**
 * The direct children of `parent` that share one of these materials and never
 * move on their own, joined into one mesh per material (fewer draw calls).
 */
export function joinStill(parent: THREE.Object3D, mats: THREE.Material[]) {
  for (const mat of mats) {
    const list = parent.children.filter((o): o is THREE.Mesh => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).material === mat && !o.children.length);
    if (list.length < 2) continue;
    const mesh = new THREE.Mesh(mergeParts(list.map((o) => {
      o.updateMatrix();
      return o.geometry.clone().applyMatrix4(o.matrix);
    })), mat);
    mesh.castShadow = list.some((o) => o.castShadow);
    mesh.receiveShadow = list[0].receiveShadow;
    parent.remove(...list);
    parent.add(mesh);
  }
}

/**
 * mergeParts by area (squares of `cell` m): things all over the city stay a
 * few meshes, and those out of the picture are not drawn.
 */
export function mergeByArea(parts: THREE.BufferGeometry[], cell = 280): THREE.BufferGeometry[] {
  const areas = new Map<string, THREE.BufferGeometry[]>();
  for (const g of parts) {
    if (!g.boundingSphere) g.computeBoundingSphere();
    const c = g.boundingSphere!.center, key = `${Math.floor(c.x / cell)},${Math.floor(c.z / cell)}`;
    const list = areas.get(key);
    if (list) list.push(g);
    else areas.set(key, [g]);
  }
  return [...areas.values()].map(mergeParts);
}
