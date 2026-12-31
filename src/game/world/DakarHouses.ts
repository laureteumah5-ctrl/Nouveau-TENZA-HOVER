// Dakar's houses: walls with shuttered windows and doors, flat roofs behind a low wall, and close by the
// things that stick out (balconies, awnings, water tanks, dishes, stair heads). Materials are layered:
// paint, plaster stains, the sand blown against the foot of the walls.
import * as THREE from 'three';
import type { DakarTileData } from '../../data/dakar';

const FLOOR = 3.2;
const PARAPET = 0.9;
/** White, ochre, sand, pink, pale blue, terracotta, cream. */
const WALLS = [0xf1ece0, 0xe2b96f, 0xd8c4a0, 0xdc9f8d, 0xb9cdd8, 0xc47a56, 0xefe3c2].map((c) => new THREE.Color(c));
const TRIM = [0x2f7f86, 0x2d5d9a, 0x3f7a4a, 0x8a4a32, 0x6b6f72].map((c) => new THREE.Color(c));

type Ring = [number, number][];
const pick = <T,>(list: T[], p: Ring, k: number): T => list[Math.abs(p[0][0] * 7 + p[0][1] * 13 + k * 31) % list.length];

// --- Textures ---------------------------------------------------------------------------------------
/** One bay of one floor (3.2 × 3.2 m), white so that the wall's colour tints it. */
function bayTexture(ground: boolean): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f7f5f0';
  g.fillRect(0, 0, 128, 128);
  // plaster grain
  for (let i = 0; i < 700; i++) {
    g.fillStyle = `rgba(90,70,45,${0.02 + ((i * 37) % 10) / 200})`;
    g.fillRect((i * 53) % 128, (i * 97) % 128, 2, 2);
  }
  const rect = (x: number, y: number, w: number, h: number, fill: string) => { g.fillStyle = fill; g.fillRect(x, y, w, h); };
  if (ground) {
    // a metal door and a small barred window
    rect(16, 36, 44, 92, '#8f8a80'); rect(20, 40, 36, 88, '#356d78');
    for (let x = 24; x < 56; x += 8) rect(x, 40, 2, 88, '#27525a');
    rect(48, 82, 4, 4, '#e8d27a');
    rect(76, 46, 36, 34, '#8f8a80'); rect(79, 49, 30, 28, '#33424c');
    for (let x = 84; x < 108; x += 7) rect(x, 49, 2, 28, '#c9c4b8');
    rect(0, 112, 128, 16, 'rgba(120,95,60,0.18)');
  } else {
    rect(38, 28, 52, 64, '#b7b1a5'); rect(42, 32, 44, 56, '#3c4a55');
    rect(62, 32, 4, 56, '#d9d5cb'); rect(42, 56, 44, 3, '#d9d5cb');
    rect(46, 36, 10, 16, 'rgba(190,220,240,0.35)');
    for (const x of [24, 90]) {
      rect(x, 30, 14, 60, '#3b7f88');
      for (let y = 34; y < 88; y += 6) rect(x + 1, y, 12, 2, '#2a5c63');
    }
    rect(34, 92, 60, 5, '#c9c3b6'); rect(36, 97, 56, 4, 'rgba(0,0,0,0.18)');
  }
  rect(0, 0, 128, 5, '#d6d1c6');
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** The layers added over the paint in the shader: stains in the plaster, sand at the foot of the walls. */
export function layered<T extends THREE.MeshStandardMaterial>(m: T, sand: boolean): T {
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLayerPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLayerPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vLayerPos;
float layerHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float layerNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(layerHash(i), layerHash(i + vec2(1.0, 0.0)), f.x), mix(layerHash(i + vec2(0.0, 1.0)), layerHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float patchy = layerNoise(vLayerPos.xz * 0.23 + vLayerPos.y * 0.31) * 0.65 + layerNoise(vLayerPos.xz * 1.7 + vLayerPos.y * 2.3) * 0.35;
diffuseColor.rgb *= 0.86 + patchy * 0.24;
${sand ? 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.52, 0.36, 0.2), (1.0 - smoothstep(0.1, 1.5, vLayerPos.y - patchy * 0.6)) * 0.55);' : ''}`);
  };
  m.customProgramCacheKey = () => `dakar-layers-${sand}`;
  return m;
}

export interface HouseMaterials {
  upper: THREE.MeshStandardMaterial;
  ground: THREE.MeshStandardMaterial;
  plain: THREE.MeshStandardMaterial;
  detail: THREE.MeshStandardMaterial;
}

export function houseMaterials(): HouseMaterials {
  const wall = (map: THREE.Texture | null) =>
    layered(new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }), true);
  return {
    upper: wall(bayTexture(false)), ground: wall(bayTexture(true)), plain: wall(null),
    detail: new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0.1 }),
  };
}

// --- Walls and roofs ----------------------------------------------------------------------------------
class Soup {
  pos: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  tri(a: number[], b: number[], c: number[], color: THREE.Color, ua = [0, 0], ub = [0, 0], uc = [0, 0]) {
    this.pos.push(...a, ...b, ...c);
    this.uv.push(...ua, ...ub, ...uc);
    for (let i = 0; i < 3; i++) this.col.push(color.r, color.g, color.b);
  }
  /** An upright strip of wall from a to b, between two heights, `u` bays and `v` floors of texture. */
  wall(a: THREE.Vector2, b: THREE.Vector2, y0: number, y1: number, color: THREE.Color, u = 1, v = 1) {
    this.tri([a.x, y0, a.y], [b.x, y0, b.y], [a.x, y1, a.y], color, [0, 0], [u, 0], [0, v]);
    this.tri([b.x, y0, b.y], [b.x, y1, b.y], [a.x, y1, a.y], color, [u, 0], [u, v], [0, v]);
  }
  mesh(material: THREE.Material): THREE.Mesh | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return new THREE.Mesh(g, material);
  }
}

export function houseShells(data: DakarTileData, m: HouseMaterials): THREE.Mesh[] {
  const upper = new Soup(), ground = new Soup(), plain = new Soup();
  for (const [height, , raw] of data.buildings) {
    if (raw.length < 3) continue;
    const p = raw.map(([x, z]) => new THREE.Vector2(x / 10, z / 10));
    const top = height / 10, floors = Math.max(1, Math.round(top / FLOOR)), first = Math.min(top, FLOOR);
    const color = pick(WALLS, raw, 0), trim = pick(TRIM, raw, 1);
    const coping = color.clone().lerp(trim, 0.55), roof = color.clone().multiplyScalar(0.62);
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length], bays = Math.max(1, Math.round(a.distanceTo(b) / FLOOR));
      // (a wall too short for a window stays plain)
      if (a.distanceTo(b) < 2.2) plain.wall(a, b, 0.05, top, color);
      else {
        ground.wall(a, b, 0.05, first, color, bays, 1);
        if (floors > 1) upper.wall(a, b, first, top, color, bays, floors - 1);
      }
      // the low wall round the roof, and its painted edge
      plain.wall(a, b, top, top + PARAPET, color);
      plain.wall(a, b, top + PARAPET, top + PARAPET + 0.12, coping);
    }
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(p, [])) {
      plain.tri([p[a].x, top + 0.02, p[a].y], [p[b].x, top + 0.02, p[b].y], [p[c].x, top + 0.02, p[c].y], roof);
    }
  }
  return [upper.mesh(m.upper), ground.mesh(m.ground), plain.mesh(m.plain)].filter((x): x is THREE.Mesh => x !== null);
}

// --- What sticks out (close by only) ------------------------------------------------------------------
interface Item { x: number; y: number; z: number; turn: number; sx: number; sy: number; sz: number; color: THREE.Color }

const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const tankGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 14);
const dishGeo = new THREE.SphereGeometry(0.5, 14, 6, 0, Math.PI * 2, 0, Math.PI / 3);
const BLACK_TANK = new THREE.Color(0x2b2d2f), BLUE_TANK = new THREE.Color(0x23609c), WHITE = new THREE.Color(0xe9e7e0), RAIL = new THREE.Color(0x3a3f43);

export function houseDetails(data: DakarTileData, m: HouseMaterials): THREE.InstancedMesh[] {
  const boxes: Item[] = [], tanks: Item[] = [], dishes: Item[] = [];
  for (const [height, , raw] of data.buildings) {
    if (raw.length < 3) continue;
    const p = raw.map(([x, z]) => new THREE.Vector2(x / 10, z / 10));
    const top = height / 10, floors = Math.max(1, Math.round(top / FLOOR));
    const color = pick(WALLS, raw, 0), trim = pick(TRIM, raw, 1), seed = Math.abs(raw[0][0] + raw[0][1] * 3);
    const cx = p.reduce((s, q) => s + q.x, 0) / p.length, cz = p.reduce((s, q) => s + q.y, 0) / p.length;
    // the longest wall is the front
    let at = 0;
    for (let i = 1; i < p.length; i++) if (p[i].distanceTo(p[(i + 1) % p.length]) > p[at].distanceTo(p[(at + 1) % p.length])) at = i;
    const a = p[at], b = p[(at + 1) % p.length], len = a.distanceTo(b);
    if (len >= 4) {
      const mx = (a.x + b.x) / 2, mz = (a.y + b.y) / 2;
      let nx = -(b.y - a.y) / len, nz = (b.x - a.x) / len;
      if ((mx + nx - cx) ** 2 + (mz + nz - cz) ** 2 < (mx - cx) ** 2 + (mz - cz) ** 2) { nx = -nx; nz = -nz; }
      const turn = Math.atan2(nx, nz);
      const put = (out: number, y: number, sx: number, sy: number, sz: number, c: THREE.Color) =>
        boxes.push({ x: mx + nx * out, y, z: mz + nz * out, turn, sx, sy, sz, color: c });
      // an awning over the door, balconies above
      if (seed % 3 !== 0) put(0.45, 2.75, Math.min(len - 0.6, 3.6), 0.09, 0.9, trim);
      for (let f = 1; f < Math.min(floors, 5); f++) {
        if ((seed + f) % 2) continue;
        const w = Math.min(len - 1, 4.2), y = f * FLOOR;
        put(0.48, y + 0.06, w, 0.14, 0.96, color);
        put(0.93, y + 1.0, w, 0.07, 0.06, RAIL);
        for (let k = 0; k <= 8; k++) {
          const o = -w / 2 + (w * k) / 8;
          boxes.push({ x: mx + nx * 0.93 + nz * o, y: y + 0.56, z: mz + nz * 0.93 - nx * o, turn, sx: 0.04, sy: 0.9, sz: 0.04, color: RAIL });
        }
      }
      // on the roof: the stair head, a water tank, a dish
      if (floors > 1 && len > 6) boxes.push({ x: cx, y: top + 1.2, z: cz, turn, sx: 2.4, sy: 2.4, sz: 2.2, color });
      if (seed % 4 < 2) tanks.push({ x: cx + nz * 2, y: top + 0.75, z: cz - nx * 2, turn: 0, sx: 1.1, sy: 1.4, sz: 1.1, color: seed % 3 ? BLACK_TANK : BLUE_TANK });
      if (seed % 5 < 2) dishes.push({ x: cx - nz * 1.6, y: top + 1.0, z: cz + nx * 1.6, turn: seed % 7, sx: 1.2, sy: 1.2, sz: 1.2, color: WHITE });
    }
  }
  const dummy = new THREE.Object3D();
  const instanced = (geo: THREE.BufferGeometry, items: Item[], tilt: number) => {
    if (!items.length) return null;
    const mesh = new THREE.InstancedMesh(geo, m.detail, items.length);
    items.forEach((it, i) => {
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(tilt, it.turn, 0, 'YXZ');
      dummy.scale.set(it.sx, it.sy, it.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, it.color);
    });
    mesh.computeBoundingSphere();
    return mesh;
  };
  return [instanced(boxGeo, boxes, 0), instanced(tankGeo, tanks, 0), instanced(dishGeo, dishes, 2.1)].filter((x) => x !== null);
}
