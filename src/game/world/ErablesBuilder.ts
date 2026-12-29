// Les Érables in 3D (data/erables.ts, data/erablesLots.ts): the streets with
// their kerbs and pavements, 59 houses (world/HouseModel.ts) in their gardens,
// the school, the church, the market square, the park, the sports field, what
// stands along the streets, the hedge round it all and the arch at its gate.
//
// Collisions are there from the start. What is seen is built when the rider
// comes near and freed when far; the houses are drawn in full within ~170 m
// and as plain walls and roofs beyond (by groups of neighbours).
import * as THREE from 'three';
import { addSnowLayer } from '../engine/SnowLayer';
import {
  BULB_R, ERABLES, ER_BOUNDS, ER_EDGES, ER_JUNCTIONS, ER_KERB, ER_ROUNDABOUT, ER_WALK, STREETS, erStreetName, onStreet,
} from '../../data/erables';
import {
  BENCHES, FACING_DIR, GARAGE_BACK, HOUSES, PLACES, PLAYGROUND, erablesLamps, erablesTrees, garageRect, houseBoxes, place, type House, type Rect,
} from '../../data/erablesLots';
export { erablesLamps, erablesTrees };
import { ER_ALL_JUNCTIONS, MT_EDGE_DEF } from '../../data/mountain';
import {
  BANDSTAND, BANDSTAND_POSTS, POND_AT, POND_BEDS, POND_BENCHES, POND_LANTERNS, POND_PATH, POND_REEDS, POND_ROCKS, POND_SIGN, POND_TABLES, POND_WAYS, shoreAt,
} from '../../data/pondPark';
import { CollisionWorld } from '../engine/CollisionSystem';
import { Buf, rgb, type RGB } from './HighwayBuilder';
import { houseShape, houseToLocal, type TriSet } from './HouseModel';
import { CHURCH_TEXTURES, DOG_TEXTURE, HOUSE_GLASS, loadErablesModels, modelTexture, type ErablesModels, type HouseMesh } from './ErablesModels';
import { composeMatrix, makeInstanced } from './geometry';
import { PLATE_STEP, ROAD_SIGNS, STOP_DISTRICT } from './roadSigns';
import { createAsphaltTexture, createLabelTexture, createRoadSignTexture, createStopSignTexture } from './textures';

export interface ErablesBuildResult {
  group: THREE.Group;
  lightHeads: THREE.Vector3[];
  /** The ground of the neighbourhood (it whitens under the snow). */
  groundMaterials: THREE.MeshStandardMaterial[];
  /** Night: 0 (day) … 1; lights the windows and the lamps. Builds / frees with the distance. */
  update(x: number, z: number, viewDistance: number, night: number): void;
  /** The residents' dogs and the water of the gardeners' hoses (world positions), every frame. */
  setLife(dogs: { x: number; y: number; z: number; heading: number; phase: number }[], jets: { x: number; y: number; z: number; heading: number }[]): void;
  built(): boolean;
}

const K = ER_KERB;
const C = {
  asphalt: rgb(0x2a2d33), walk: rgb(0x9a958a), kerb: rgb(0x77736a), grass: rgb(0x3d7a2c), lawn: rgb(0x468a30), drive: rgb(0xc9c2b3), line: rgb(0xeeeeea),
  hedge: rgb(0x2f6b34), fence: rgb(0xf3efe6), wood: rgb(0x8b6b4a), stone: rgb(0xb7ab98), water: rgb(0x4aa3c7), sand: rgb(0xe3cf9a), paving: rgb(0xd8c9a8),
  pole: rgb(0x3b4048), red: rgb(0xc2452f), yellow: rgb(0xe9c34a), white: rgb(0xf7f5ef), brick: rgb(0xb5674a), slate: rgb(0x5b616b), bin: rgb(0x2f6b4a),
  pitch: rgb(0x3a8030), pitch2: rgb(0x449038), metal: rgb(0x9ca3af), blue: rgb(0x3b6ea5), awning: rgb(0xc2452f), awning2: rgb(0x2f7a5a),
};
/** Height of the park's lanterns (m). */
const LANTERN = 3.1;
const FLOWERS = [0xe84a5f, 0xf7c948, 0xb565d9, 0xf58ac0, 0xffffff];
const CARS = [0x9b2f2f, 0x2f4f7f, 0xd9d9d9, 0x3a3f47, 0x8a8f96, 0x2f6b4a, 0xc9a13a, 0xf2efe8];
const hash = (a: number, b: number) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** Cars parked on the drives (local middle, heading, colour). */
export function erablesParkedCars(): { x: number; z: number; h: number; color: number; box: Rect }[] {
  const out: { x: number; z: number; h: number; color: number; box: Rect }[] = [];
  for (const h of HOUSES) {
    if (hash(h.id, 41) > 0.55) continue;
    const f = FACING_DIR[h.facing], g = garageRect(h);
    const gx = (g.x0 + g.x1) / 2, gz = (g.z0 + g.z1) / 2;
    const x = gx + f.x * 6.4, z = gz + f.z * 6.4;
    const along = h.facing === 0 || h.facing === 2;
    out.push({ x, z, h: Math.atan2(f.x, f.z), color: CARS[Math.floor(hash(h.id, 42) * CARS.length)], box: along ? { x0: x - 0.95, x1: x + 0.95, z0: z - 2.15, z1: z + 2.15 } : { x0: x - 2.15, x1: x + 2.15, z0: z - 0.95, z1: z + 0.95 } });
  }
  return out;
}
/** Footprint of the modelled house of a plot (local): the body and the garage side by side, at the body's depth. */
export function modelRect(h: House): Rect {
  const W = h.w + h.garageW, cx = (h.garageSide * h.garageW) / 2;
  const a = houseToLocal(h, cx - W / 2, 0, -h.d / 2), b = houseToLocal(h, cx + W / 2, 0, h.d / 2);
  return { x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), z0: Math.min(a[2], b[2]), z1: Math.max(a[2], b[2]) };
}
const CLADDING = [0x2b2e34, 0x3a3f47, 0x4b3a30, 0x24343d, 0x5a5148, 0x1f2937];
export const LIT_GLASS = rgb(0xffd98a);
/** Colours of the house model's materials for one house (see HOUSE_MATERIALS): its own walls and cladding. */
export function housePaint(h: House): RGB[] {
  return [rgb(CLADDING[Math.floor(hash(h.id, 61) * CLADDING.length)]), rgb(h.wall), rgb(0x16181b), rgb(0x8a5a36), rgb(0x5b5e63), rgb(0x8a8d91), rgb(0x6b4a2e), rgb(0x3d5a70), rgb(0xa6a29c)];
}
function disposeGroup(g: THREE.Object3D) {
  g.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
}
/** Fence or hedge round a plot: its two sides and its back (local segments). */
function plotEdges(h: House): [number, number, number, number][] {
  const L = h.lot, i = 0.35;
  const x0 = L.x0 + i, x1 = L.x1 - i, z0 = L.z0 + i, z1 = L.z1 - i;
  const sides: Record<number, [number, number, number, number][]> = {
    0: [[x0, z0 + 2, x0, z1], [x0, z1, x1, z1], [x1, z1, x1, z0 + 2]],
    2: [[x0, z1 - 2, x0, z0], [x0, z0, x1, z0], [x1, z0, x1, z1 - 2]],
    1: [[x1 - 2, z0, x0, z0], [x0, z0, x0, z1], [x0, z1, x1 - 2, z1]],
    3: [[x0 + 2, z0, x1, z0], [x1, z0, x1, z1], [x1, z1, x0 + 2, z1]],
  };
  return sides[h.facing];
}
/** The hedge round the neighbourhood, open at the arch (local polylines). */
const GATE_HALF = 9;
/** Half the opening in the hedge on the east side (the mountain road). */
const EAST_HALF = 6;
function boundary(): { x: number; z: number }[][] {
  const b = ER_BOUNDS;
  // (open at the arch, and in the east where Rue des Tilleuls goes on as the Route du Mont Givré)
  return [
    [{ x: b.x1, z: EAST_HALF }, { x: b.x1, z: b.z1 }, { x: b.x0, z: b.z1 }, { x: b.x0, z: b.z0 }, { x: -GATE_HALF, z: b.z0 }],
    [{ x: GATE_HALF, z: b.z0 }, { x: b.x1, z: b.z0 }, { x: b.x1, z: -EAST_HALF }],
  ];
}

export function buildErables(scene: THREE.Scene, collisions: CollisionWorld, opts: { shadows: boolean; lightPoolMaterial?: THREE.Material; detail?: number }): ErablesBuildResult {
  const group = new THREE.Group();
  group.name = 'erables';
  group.position.set(ERABLES.x, 0, ERABLES.z);
  scene.add(group);
  const W = (x: number, z: number) => ({ x: x + ERABLES.x, z: z + ERABLES.z });
  const lamps = erablesLamps(), trees = erablesTrees(), cars = erablesParkedCars();

  // --- Collisions (always there) -------------------------------------------------------------------
  const box = (r: Rect, top: number, tag: 'building' | 'prop' = 'building') => collisions.addBox(r.x0 + ERABLES.x, r.x1 + ERABLES.x, r.z0 + ERABLES.z, r.z1 + ERABLES.z, top, tag);
  for (const h of HOUSES) {
    for (const b of houseBoxes(h)) box(b, b.top);
    // (the modelled house spans the body and the garage, at the body's depth)
    box(modelRect(h), K + 3.2);
    if (h.fence || h.hedge) for (const [x0, z0, x1, z1] of plotEdges(h)) collisions.addSegment(x0 + ERABLES.x, z0 + ERABLES.z, x1 + ERABLES.x, z1 + ERABLES.z, h.hedge && !h.fence ? 0.4 : 0.12, K + (h.fence ? 0.95 : 1.3), 'prop');
  }
  for (const p of PLACES) if (p.building) box(p.building, K + p.building.h + 4);
  for (const pts of boundary()) collisions.addPolyline(pts.map((p) => W(p.x, p.z)), 0.6, 60, 'barrier');
  for (const sx of [-1, 1]) collisions.addCircle(ERABLES.x + sx * (GATE_HALF + 0.2), ERABLES.z + ER_BOUNDS.z0, 1.0, 60, 'building');
  for (const l of lamps) collisions.addCircle(l.x + ERABLES.x, l.z + ERABLES.z, 0.14, K + 4.6, 'pole');
  for (const t of trees) collisions.addCircle(t.x + ERABLES.x, t.z + ERABLES.z, 0.3, K + 5, 'tree');
  for (const c of cars) box(c.box, K + 1.4, 'prop');
  {
    const f = place('field').area;
    collisions.addPolyline([W(f.x0, f.z0), W(f.x1, f.z0), W(f.x1, f.z1), W(f.x0, f.z1)], 0.1, K + 1.1, 'prop');
    collisions.addCircle(ERABLES.x + POND_AT.x, ERABLES.z + POND_AT.z, 15, K + 0.5, 'water');
    // (the park round it)
    for (const p of BANDSTAND_POSTS) collisions.addCircle(p.x + ERABLES.x, p.z + ERABLES.z, 0.12, K + BANDSTAND.h, 'pole');
    for (const l of POND_LANTERNS) collisions.addCircle(l.x + ERABLES.x, l.z + ERABLES.z, 0.12, K + LANTERN, 'pole');
    for (const b of POND_BENCHES) {
      const cx = Math.cos(b.h) * 0.75, cz = -Math.sin(b.h) * 0.75;
      collisions.addSegment(b.x - cx + ERABLES.x, b.z - cz + ERABLES.z, b.x + cx + ERABLES.x, b.z + cz + ERABLES.z, 0.25, K + 0.95, 'prop');
    }
    for (const t of POND_TABLES) collisions.addCircle(t.x + ERABLES.x, t.z + ERABLES.z, 0.85, K + 0.75, 'prop');
    collisions.addCircle(ERABLES.x, ERABLES.z, ER_ROUNDABOUT.island - 0.3, K + 0.6, 'barrier');
  }
  const lightHeads = [
    ...lamps.map((l) => new THREE.Vector3(l.x + ERABLES.x, K + 4.6, l.z + ERABLES.z)),
    // (their light from higher up, softer on the path)
    ...POND_LANTERNS.map((l) => new THREE.Vector3(l.x + ERABLES.x, K + 5.6, l.z + ERABLES.z)),
  ];

  // --- Materials -------------------------------------------------------------------------------------
  const matte = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const ground = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  const roadMat = new THREE.MeshStandardMaterial({ map: createAsphaltTexture(), roughness: 0.88, metalness: 0.02 });
  const glassMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.3 });
  const litMat = new THREE.MeshStandardMaterial({ color: 0x4a4334, emissive: 0xffc56b, emissiveIntensity: 0, roughness: 0.4 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, emissive: 0xffd9a0, emissiveIntensity: 0 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5b4632, roughness: 1 });
  const crownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true });
  addSnowLayer(crownMat, 1);
  const trunkGeo = new THREE.CylinderGeometry(0.2, 0.3, 2.6, 6).translate(0, 1.3, 0);
  const crownGeo = new THREE.IcosahedronGeometry(2.3, 1).scale(1, 0.95, 1).translate(0, 4.3, 0);
  const signBack = new THREE.MeshStandardMaterial({ color: 0x1e3a2a, roughness: 0.6 });
  let built: THREE.Group | null = null;
  // The player's models (house, church, dog): the neighbourhood is (re)built with them once they are read
  let models: ErablesModels | null = null;
  let modelsAsked = true;
  void loadErablesModels().then((m) => {
    models = m;
    modelsAsked = false;
    if (m && built) {
      group.remove(built);
      disposeGroup(built);
      built = null;
      clusters = [];
    }
    if (m) dogModel(m);
  });
  let clusters: { x: number; z: number; near: THREE.Object3D; far: THREE.Object3D }[] = [];

  /** The player's modern house on the plot of `h`: across the body and the garage, as deep as the body, a storey lower for the bungalows; each house its own walls and cladding. */
  const modelHouse = (h: House, m: HouseMesh, body: { pos: number[]; col: number[] }, glass: { pos: number[]; col: number[] }, lit: { pos: number[]; col: number[] }) => {
    const W = h.w + h.garageW, cx = (h.garageSide * h.garageW) / 2, sy = (h.storeys === 2 ? 6.4 : 4.9) / models!.houseSize[1];
    const paint = housePaint(h);
    for (let t = 0; t < m.mat.length; t++) {
      const k = m.mat[t];
      // (some of the glazing glows in the evening, in the houses where someone is home)
      const dst = k !== HOUSE_GLASS ? body : h.lit && hash(h.id * 3.1 + m.pos[t * 9], m.pos[t * 9 + 1]) < 0.65 ? lit : glass;
      const c = k === HOUSE_GLASS && dst === lit ? LIT_GLASS : paint[k];
      for (let v = 0; v < 3; v++) {
        const i = t * 9 + v * 3;
        const p = houseToLocal(h, cx + m.pos[i] * W, K + m.pos[i + 1] * sy, m.pos[i + 2] * h.d);
        dst.pos.push(p[0], p[1], p[2]);
        dst.col.push(c[0], c[1], c[2]);
      }
    }
  };
  const meshOf = (set: { pos: number[]; col: number[] }, mat: THREE.Material, cast = false): THREE.Mesh | null => {
    if (!set.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(set.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(set.col, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.castShadow = cast && opts.shadows;
    m.receiveShadow = opts.shadows;
    return m;
  };
  /** A sign board with a label (both faces), on a post. */
  const board = (g: THREE.Group, x: number, y: number, z: number, heading: number, w: number, h: number, tex: THREE.Texture, post = true, depth = 0.08) => {
    const s = new THREE.Group();
    s.position.set(x, 0, z);
    s.rotation.y = heading;
    for (const sg of [1, -1]) {
      const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
      face.position.set(0, y, sg * (depth / 2 + 0.01));
      face.rotation.y = sg > 0 ? 0 : Math.PI;
      s.add(face);
    }
    const back = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, h + 0.1, depth), signBack);
    back.position.y = y;
    s.add(back);
    if (post) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.1, y, 0.1), signBack);
      p.position.y = y / 2;
      s.add(p);
    }
    g.add(s);
  };

  const build = (): THREE.Group => {
    const g = new THREE.Group();
    const G = new Buf(0, 0), S = new Buf(0, 0), L = new Buf(0, 0), R = new Buf(0, 0);

    // --- The ground: roadways at 0, everything else a kerb higher (1 m cells, merged into strips) ---
    {
      const b = ER_BOUNDS, nx = b.x1 - b.x0, nz = b.z1 - b.z0;
      const cls = new Uint8Array(nx * nz);
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const x = b.x0 + i + 0.5, z = b.z0 + j + 0.5;
        cls[j * nx + i] = onStreet(x, z) ? 0 : onStreet(x, z, ER_WALK) ? 1 : 2;
      }
      const colors = [C.asphalt, C.walk, C.grass], ys = [0.02, K, K];
      // strips along x, carried on down the rows while they stay the same
      let open = new Map<string, { i0: number; i1: number; c: number; j0: number }>();
      const flush = (r: { i0: number; i1: number; c: number; j0: number }, j1: number) => {
        const x0 = b.x0 + r.i0, x1 = b.x0 + r.i1, z0 = b.z0 + r.j0, z1 = b.z0 + j1, y = ys[r.c];
        // (the roadways: textured asphalt, repeated every 8 m)
        if (r.c === 0) R.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [1, 1, 1], [0, 1, 0], [[x0 / 8, z1 / 8], [x1 / 8, z1 / 8], [x1 / 8, z0 / 8], [x0 / 8, z0 / 8]]);
        else G.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], colors[r.c]);
      };
      for (let j = 0; j <= nz; j++) {
        const next = new Map<string, { i0: number; i1: number; c: number; j0: number }>();
        if (j < nz) {
          let i0 = 0;
          for (let i = 1; i <= nx; i++) {
            if (i < nx && cls[j * nx + i] === cls[j * nx + i0]) continue;
            const key = `${i0}:${i}:${cls[j * nx + i0]}`;
            next.set(key, open.get(key) ?? { i0, i1: i, c: cls[j * nx + i0], j0: j });
            i0 = i;
          }
        }
        for (const [k, r] of open) if (!next.has(k)) flush(r, j);
        open = next;
      }
      // kerb faces between a roadway and what is beside it
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        if (cls[j * nx + i] !== 0) continue;
        const x0 = b.x0 + i, x1 = x0 + 1, z0 = b.z0 + j, z1 = z0 + 1;
        if (i > 0 && cls[j * nx + i - 1] !== 0) G.quad([x0, 0, z0], [x0, 0, z1], [x0, K, z1], [x0, K, z0], C.kerb, [1, 0, 0]);
        if (i < nx - 1 && cls[j * nx + i + 1] !== 0) G.quad([x1, 0, z0], [x1, 0, z1], [x1, K, z1], [x1, K, z0], C.kerb, [-1, 0, 0]);
        if (j > 0 && cls[(j - 1) * nx + i] !== 0) G.quad([x0, 0, z0], [x1, 0, z0], [x1, K, z0], [x0, K, z0], C.kerb, [0, 0, 1]);
        if (j < nz - 1 && cls[(j + 1) * nx + i] !== 0) G.quad([x0, 0, z1], [x1, 0, z1], [x1, K, z1], [x0, K, z1], C.kerb, [0, 0, -1]);
      }
    }
    const flat = (r: Rect, y: number, c: RGB, buf = G) => buf.quad([r.x0, y, r.z1], [r.x1, y, r.z1], [r.x1, y, r.z0], [r.x0, y, r.z0], c);

    // --- Road markings: the avenue's centre line, stop lines, crossings, speed humps ---------------
    for (let z = -186; z < -22; z += 6) flat({ x0: -0.08, x1: 0.08, z0: z, z1: z + 3 }, 0.04, C.line);
    for (let z = 22; z < 92; z += 6) flat({ x0: -0.08, x1: 0.08, z0: z, z1: z + 3 }, 0.04, C.line);
    const stopSpots: { x: number; z: number; h: number }[] = [];
    for (const e of [...ER_EDGES, MT_EDGE_DEF]) {
      for (const end of [0, 1]) {
        if (!(end === 0 ? e.stopA : e.stopB)) continue;
        const j = ER_ALL_JUNCTIONS.find((q) => q.id === (end === 0 ? e.a : e.b))!;
        const p = end === 0 ? e.pts[1] : e.pts[e.pts.length - 2];
        const l = Math.hypot(p.x - j.x, p.z - j.z) || 1, dx = (p.x - j.x) / l, dz = (p.z - j.z) / l;
        // (traffic arrives heading (-dx, -dz), in the lane on its right)
        const rx = dz, rz = -dx, d = j.box - 0.2;
        const cx = j.x + dx * d + rx * e.lane, cz = j.z + dz * d + rz * e.lane;
        S.box(cx, 0.03, cz, e.half - 0.3, 0.012, 0.4, Math.atan2(rx, rz) + Math.PI / 2, C.line);
        // a crossing just behind the line
        for (let k = -2; k <= 2; k++) S.box(j.x + dx * (d + 2.6) + rx * k * 1.3, 0.03, j.z + dz * (d + 2.6) + rz * k * 1.3, 0.6, 0.012, 2.4, Math.atan2(dx, dz), C.line);
        stopSpots.push({ x: j.x + dx * (d + 0.6) + rx * (e.half + 0.9), z: j.z + dz * (d + 0.6) + rz * (e.half + 0.9), h: Math.atan2(dx, dz) });
      }
    }
    for (const [x, z, alongZ, half] of [[0, -150, true, 5.5], [0, -55, true, 5.5], [0, 55, true, 5.5], [-60, 0, false, 3.5], [60, 0, false, 3.5], [-160, -100, false, 3.5], [160, 100, false, 3.5]] as const) {
      // (a low hump painted with arrows: seen and felt by the eye only, the road stays level for the boards)
      S.box(x, 0.02, z, alongZ ? half * 2 - 0.4 : 3, 0.05, alongZ ? 3 : half * 2 - 0.4, 0, rgb(0x3a3d44));
      for (const k of [-0.6, 0, 0.6]) S.box(x + (alongZ ? k * half : 0), 0.071, z + (alongZ ? 0 : k * half), alongZ ? 0.5 : 1.6, 0.004, alongZ ? 1.6 : 0.5, 0, C.yellow);
    }

    // --- Places ----------------------------------------------------------------------------------------
    const windowsRow = (bx: Rect & { h: number }, face: 'z1' | 'z0', y: number, n: number) => {
      const z = face === 'z1' ? bx.z1 : bx.z0, s = face === 'z1' ? 1 : -1;
      for (let i = 0; i < n; i++) {
        const x = bx.x0 + ((i + 0.5) * (bx.x1 - bx.x0)) / n;
        S.box(x, K + y - 0.08, z + s * 0.03, 1.56, 1.56, 0.06, 0, C.white);
        (i % 3 === 1 ? L : S).box(x, K + y, z + s * 0.07, 1.4, 1.4, 0.04, 0, i % 3 === 1 ? C.yellow : rgb(0x334a5e));
      }
    };
    {
      // The school: a long two-storey building under a flat roof, its yard, its name
      const p = place('school'), bd = p.building!;
      const cx = (bd.x0 + bd.x1) / 2, cz = (bd.z0 + bd.z1) / 2;
      flat({ x0: bd.x0 - 8, x1: bd.x1 + 8, z0: bd.z1, z1: bd.z1 + 20 }, K + 0.02, C.paving);
      S.box(cx, K, cz, bd.x1 - bd.x0, bd.h, bd.z1 - bd.z0, 0, C.brick);
      S.box(cx, K + bd.h, cz, bd.x1 - bd.x0 + 1, 0.3, bd.z1 - bd.z0 + 1, 0, C.slate);
      for (const y of [1.2, 4.4]) windowsRow(bd, 'z1', y, 10);
      windowsRow(bd, 'z0', 1.2, 10);
      S.box(cx, K, bd.z1 + 0.06, 2.4, 2.6, 0.12, 0, C.blue);
      S.box(cx, K + 2.7, bd.z1 + 1.2, 5, 0.16, 2.4, 0, C.slate);
      for (const sx of [-1, 1]) S.box(cx + sx * 2.3, K, bd.z1 + 2.2, 0.16, 2.7, 0.16, 0, C.white);
      board(g, cx, K + bd.h - 1.1, bd.z1 + 0.08, 0, 9, 1.2, createLabelTexture('ÉCOLE DES ÉRABLES', '', '#f59e0b', 640, 90), false);
      // (painted games in the yard)
      for (let i = 0; i < 6; i++) flat({ x0: cx + 10 + (i % 2) * 1.1, x1: cx + 11 + (i % 2) * 1.1, z0: bd.z1 + 6 + i, z1: bd.z1 + 7 + i }, K + 0.03, i % 2 ? C.yellow : C.white);
      S.wall([{ x: bd.x0 - 8, y: K, z: bd.z1 + 20 }, { x: cx - 3, y: K, z: bd.z1 + 20 }], 0.05, 0, 1.1, C.metal);
      S.wall([{ x: cx + 3, y: K, z: bd.z1 + 20 }, { x: bd.x1 + 8, y: K, z: bd.z1 + 20 }], 0.05, 0, 1.1, C.metal);
    }
    {
      // The church: a nave under a steep roof, a square tower with a spire at its front, a round window
      const bd = place('church').building!;
      const cx = (bd.x0 + bd.x1) / 2, w = bd.x1 - bd.x0, rise = 5;
      flat({ x0: cx - 9, x1: cx + 9, z0: bd.z1, z1: bd.z1 + 26 }, K + 0.02, C.paving);
      if (models) {
        // the player's stone church, as long as the plot's building, its tower towards the street
        const ch = models.church, k = (bd.z1 - bd.z0 + 5) / ch.size[2];
        for (const part of ch.parts) {
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.BufferAttribute(part.pos, 3));
          geo.setAttribute('uv', new THREE.BufferAttribute(part.uv, 2));
          geo.computeVertexNormals();
          const me = new THREE.Mesh(geo, churchMaterial(part.name));
          me.scale.setScalar(k);
          me.position.set(cx, K, (bd.z0 + bd.z1) / 2 + 2.5);
          me.castShadow = me.receiveShadow = opts.shadows;
          g.add(me);
        }
      } else {
        S.box(cx, K, (bd.z0 + bd.z1) / 2, w, bd.h, bd.z1 - bd.z0, 0, C.stone);
        const y0 = K + bd.h, e = w / 2 + 0.5;
        for (const sg of [-1, 1]) S.quad([cx + sg * e, y0 - 0.3, bd.z0 - 0.5], [cx + sg * e, y0 - 0.3, bd.z1 + 0.5], [cx, y0 + rise, bd.z1 + 0.5], [cx, y0 + rise, bd.z0 - 0.5], C.slate, [sg, 0.5, 0]);
        for (const z of [bd.z0, bd.z1]) S.quad([cx - w / 2, y0, z], [cx + w / 2, y0, z], [cx, y0 + rise - 0.35, z], [cx, y0 + rise - 0.35, z], C.stone, [0, 0, z === bd.z1 ? 1 : -1]);
        S.box(cx, K, bd.z1 + 2.5, 5, 15, 5, 0, C.stone);
        const ty = K + 15;
        for (const [ax, az, bx2, bz2, n] of [[-2.8, 2.8, 2.8, 2.8, [0, 0.3, 1]], [2.8, -2.8, -2.8, -2.8, [0, 0.3, -1]], [2.8, 2.8, 2.8, -2.8, [1, 0.3, 0]], [-2.8, -2.8, -2.8, 2.8, [-1, 0.3, 0]]] as const) {
          S.quad([cx + ax, ty, bd.z1 + 2.5 + az], [cx + bx2, ty, bd.z1 + 2.5 + bz2], [cx, ty + 9, bd.z1 + 2.5], [cx, ty + 9, bd.z1 + 2.5], C.slate, [n[0], n[1], n[2]]);
        }
        S.box(cx, K, bd.z1 + 5.03, 1.8, 3, 0.1, 0, C.wood);
        L.box(cx, K + 9, bd.z1 + 5.03, 1.5, 1.5, 0.08, Math.PI / 4, C.yellow);
        for (const z of [bd.z0 + 5, bd.z0 + 12, bd.z0 + 19]) for (const sg of [-1, 1]) (z === bd.z0 + 12 ? L : S).box(cx + sg * (w / 2 + 0.03), K + 3, z, 0.08, 3.2, 1.1, 0, z === bd.z0 + 12 ? C.yellow : rgb(0x3b5a7a));
      }
      board(g, cx - 12, K + 1.6, bd.z1 + 22, 0, 4.4, 0.9, createLabelTexture('ÉGLISE SAINT-MARTIN', 'salle communale', '#94a3b8', 520, 110));
    }
    {
      // The market square: paving, a fountain, the café and the grocery with their awnings and signs
      const sq = place('square').area;
      flat(sq, K + 0.02, C.paving);
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2, b = ((i + 1) / 16) * Math.PI * 2;
        S.wall([{ x: Math.cos(a) * 3.2, y: K, z: 130 + Math.sin(a) * 3.2 }, { x: Math.cos(b) * 3.2, y: K, z: 130 + Math.sin(b) * 3.2 }], 0.2, 0, 0.6, C.stone);
        S.quad([Math.cos(a) * 3, K + 0.45, 130 + Math.sin(a) * 3], [Math.cos(b) * 3, K + 0.45, 130 + Math.sin(b) * 3], [0, K + 0.45, 130], [0, K + 0.45, 130], C.water);
      }
      S.box(0, K, 130, 0.5, 1.8, 0.5, 0, C.stone);
      for (const id of ['cafe', 'grocery'] as const) {
        const p = place(id), bd = p.building!, cx = (bd.x0 + bd.x1) / 2, cz = (bd.z0 + bd.z1) / 2;
        S.box(cx, K, cz, bd.x1 - bd.x0, bd.h, bd.z1 - bd.z0, 0, id === 'cafe' ? rgb(0xf2e2c4) : rgb(0xe6ead8));
        S.box(cx, K + bd.h, cz, bd.x1 - bd.x0 + 0.8, 0.3, bd.z1 - bd.z0 + 0.8, 0, C.slate);
        // (the front looks north, onto the square)
        L.box(cx, K + 0.5, bd.z0 - 0.04, bd.x1 - bd.x0 - 6, 2.2, 0.06, 0, C.yellow);
        S.box(cx + 8.4, K, bd.z0 - 0.05, 1.2, 2.3, 0.08, 0, C.wood);
        const aw = id === 'cafe' ? C.awning : C.awning2;
        for (let i = 0; i < 8; i++) {
          const x0 = bd.x0 + 1 + (i * (bd.x1 - bd.x0 - 2)) / 8, x1 = x0 + (bd.x1 - bd.x0 - 2) / 8;
          S.quad([x0, K + 3.1, bd.z0], [x1, K + 3.1, bd.z0], [x1, K + 2.5, bd.z0 - 2.2], [x0, K + 2.5, bd.z0 - 2.2], i % 2 ? aw : C.white, [0, 1, -0.3]);
        }
        board(g, cx, K + bd.h - 0.55, bd.z0 - 0.07, Math.PI, 8, 0.8, createLabelTexture(p.name.toUpperCase(), '', id === 'cafe' ? '#f59e0b' : '#22c55e', 640, 70), false);
        if (id === 'cafe') {
          for (let i = 0; i < 4; i++) {
            const tx = bd.x0 + 3 + i * 5, tz = bd.z0 - 5.5;
            S.box(tx, K + 0.7, tz, 0.9, 0.06, 0.9, 0.4, C.white);
            S.box(tx, K, tz, 0.1, 0.7, 0.1, 0, C.pole);
            for (const [ox, oz] of [[-0.9, 0], [0.9, 0]]) S.box(tx + ox, K, tz + oz, 0.42, 0.45, 0.42, 0, C.wood);
          }
        } else {
          for (let i = 0; i < 4; i++) S.box(bd.x0 + 4 + i * 2.2, K, bd.z0 - 1.2, 1.6, 0.8, 1, 0, C.wood, [rgb(0xd9532f), rgb(0xe9c34a), rgb(0x5d9a4a), rgb(0xd97f2f)][i]);
        }
      }
    }
    {
      // The park: paths, a playground (swings, a slide, a sandpit, a roundabout), benches
      const pk = place('park').area, P = PLAYGROUND;
      flat({ x0: 58.9, x1: 61.1, z0: pk.z0 + 9, z1: pk.z1 }, K + 0.02, C.sand);
      flat({ x0: pk.x0 + 9, x1: pk.x1, z0: 48.9, z1: 51.1 }, K + 0.02, C.sand);
      flat({ x0: P.x - 12, x1: P.x + 12, z0: P.z - 12, z1: P.z + 12 }, K + 0.025, rgb(0xc9a877));
      // swings: an A-frame, two seats
      const sw = P.swings;
      for (const sx of [-1.8, 1.8]) for (const sz of [-0.7, 0.7]) S.box(sw.x + sx, K, sw.z + sz, 0.1, 2.4, 0.1, 0, C.red);
      S.box(sw.x, K + 2.35, sw.z, 3.8, 0.1, 0.1, 0, C.red);
      for (const sx of [-0.8, 0.8]) {
        S.box(sw.x + sx, K + 0.55, sw.z, 0.5, 0.05, 0.22, 0, C.wood);
        for (const e of [-0.22, 0.22]) S.box(sw.x + sx + e, K + 0.58, sw.z, 0.02, 1.78, 0.02, 0, C.pole);
      }
      // slide: a tower, a ladder, the chute
      const sl = P.slide;
      S.box(sl.x, K, sl.z, 1.2, 1.7, 1.2, 0, C.blue);
      S.quad([sl.x - 0.35, K + 1.7, sl.z + 0.6], [sl.x + 0.35, K + 1.7, sl.z + 0.6], [sl.x + 0.35, K + 0.15, sl.z + 3.6], [sl.x - 0.35, K + 0.15, sl.z + 3.6], C.yellow, [0, 1, 0.4]);
      S.quad([sl.x - 0.35, K + 1.62, sl.z + 0.6], [sl.x + 0.35, K + 1.62, sl.z + 0.6], [sl.x + 0.35, K + 0.07, sl.z + 3.6], [sl.x - 0.35, K + 0.07, sl.z + 3.6], C.yellow, [0, -1, -0.4]);
      for (let i = 0; i < 5; i++) S.box(sl.x, K + 0.3 + i * 0.3, sl.z - 0.66, 0.7, 0.05, 0.06, 0, C.metal);
      // sandpit and roundabout
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2, b = ((i + 1) / 14) * Math.PI * 2, r = P.sand.r;
        S.quad([P.sand.x + Math.cos(a) * r, K + 0.05, P.sand.z + Math.sin(a) * r], [P.sand.x + Math.cos(b) * r, K + 0.05, P.sand.z + Math.sin(b) * r], [P.sand.x, K + 0.05, P.sand.z], [P.sand.x, K + 0.05, P.sand.z], C.sand);
        S.wall([{ x: P.sand.x + Math.cos(a) * r, y: K, z: P.sand.z + Math.sin(a) * r }, { x: P.sand.x + Math.cos(b) * r, y: K, z: P.sand.z + Math.sin(b) * r }], 0.1, 0, 0.25, C.wood);
      }
      S.box(P.spinner.x, K + 0.3, P.spinner.z, 2.2, 0.08, 2.2, 0.5, C.red);
      S.box(P.spinner.x, K, P.spinner.z, 0.14, 1, 0.14, 0, C.pole);
      for (const a of [0.5, 2.07]) S.box(P.spinner.x, K + 0.9, P.spinner.z, 2, 0.05, 0.05, a, C.yellow);
      board(g, pk.x0 + 14, K + 1.5, pk.z0 + 11, Math.PI / 4, 3.6, 0.8, createLabelTexture('PARC DES ÉRABLES', 'aire de jeux', '#22c55e', 480, 110));
    }
    /** A bench looking along the heading `ry`, its bin beside it. */
    const bench = (x: number, z: number, ry: number, bin = true) => {
      const f = { x: Math.sin(ry), z: Math.cos(ry) };
      S.box(x, K + 0.42, z, 1.8, 0.07, 0.5, ry, C.wood);
      S.box(x - f.x * 0.24, K + 0.5, z - f.z * 0.24, 1.8, 0.5, 0.06, ry, C.wood);
      for (const e of [-0.75, 0.75]) S.box(x + f.z * e, K, z - f.x * e, 0.08, 0.42, 0.45, ry, C.pole);
      if (bin) S.box(x + f.z * 1.5, K, z - f.x * 1.5, 0.45, 0.85, 0.45, 0, C.bin);
    };
    for (const bch of BENCHES) bench(bch.x, bch.z, Math.atan2(FACING_DIR[bch.facing].x, FACING_DIR[bch.facing].z));
    {
      // The sports field: a striped pitch, its lines, two goals, a low fence
      const f = place('field').area, cx = (f.x0 + f.x1) / 2, cz = (f.z0 + f.z1) / 2;
      for (let i = 0; i < 9; i++) flat({ x0: f.x0 + (i * (f.x1 - f.x0)) / 9, x1: f.x0 + ((i + 1) * (f.x1 - f.x0)) / 9, z0: f.z0, z1: f.z1 }, K + 0.02, i % 2 ? C.pitch : C.pitch2);
      const ln = (r: Rect) => flat(r, K + 0.035, C.line);
      ln({ x0: f.x0 + 2, x1: f.x1 - 2, z0: f.z0 + 2, z1: f.z0 + 2.12 });
      ln({ x0: f.x0 + 2, x1: f.x1 - 2, z0: f.z1 - 2.12, z1: f.z1 - 2 });
      ln({ x0: f.x0 + 2, x1: f.x0 + 2.12, z0: f.z0 + 2, z1: f.z1 - 2 });
      ln({ x0: f.x1 - 2.12, x1: f.x1 - 2, z0: f.z0 + 2, z1: f.z1 - 2 });
      ln({ x0: cx - 0.06, x1: cx + 0.06, z0: f.z0 + 2, z1: f.z1 - 2 });
      for (const sx of [-1, 1]) {
        const gx = sx < 0 ? f.x0 + 2 : f.x1 - 2;
        for (const e of [-3, 3]) S.box(gx, K, cz + e, 0.12, 2.2, 0.12, 0, C.white);
        S.box(gx, K + 2.2, cz, 0.12, 0.12, 6.12, 0, C.white);
      }
      const P3 = (x: number, z: number) => ({ x, y: K, z });
      S.wall([P3(f.x0, f.z0), P3(f.x1, f.z0), P3(f.x1, f.z1), P3(f.x0, f.z1)], 0.04, 0.9, 1.0, C.metal);
      for (let x = f.x0; x <= f.x1; x += 6) for (const z of [f.z0, f.z1]) S.box(x, K, z, 0.08, 1, 0.08, 0, C.metal);
      board(g, f.x0 - 2, K + 1.5, f.z1 + 3, Math.PI / 2, 3.4, 0.8, createLabelTexture('TERRAIN DE SPORT', '', '#38bdf8', 480, 90));
      // the pond
      const wx = POND_AT.x, wz = POND_AT.z;
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * Math.PI * 2, b = ((i + 1) / 20) * Math.PI * 2, r = (t: number) => 14 + Math.sin(t * 3) * 1.6;
        G.quad([wx + Math.cos(a) * r(a), K + 0.04, wz + Math.sin(a) * r(a) * 0.8], [wx + Math.cos(b) * r(b), K + 0.04, wz + Math.sin(b) * r(b) * 0.8], [wx, K + 0.04, wz], [wx, K + 0.04, wz], C.water);
      }
    }

    {
      // --- The park round the pond (data/pondPark.ts) ---
      const n = 64, at = (i: number, off: number, y: number): [number, number, number] => {
        const p = shoreAt((i / n) * Math.PI * 2, off);
        return [p.x, y, p.z];
      };
      const strip = (o0: number, o1: number, y: number, c: RGB) => {
        for (let i = 0; i < n; i++) G.quad(at(i, o0, y), at(i, o1, y), at(i + 1, o1, y), at(i + 1, o0, y), c);
      };
      const P = POND_PATH, edge = rgb(0xa8916a);
      // the bank (a strip of sand), the path all round and its borders, the ways in
      strip(-0.2, 0.9, K + 0.03, rgb(0xb9a574));
      for (const r of POND_WAYS) {
        const along = r.x1 - r.x0 > r.z1 - r.z0;
        flat(along ? { ...r, z0: r.z0 - 0.15, z1: r.z1 + 0.15 } : { ...r, x0: r.x0 - 0.15, x1: r.x1 + 0.15 }, K + 0.012, edge);
        flat(r, K + 0.02, C.sand);
      }
      strip(P.off - P.half - 0.15, P.off + P.half + 0.15, K + 0.016, edge);
      strip(P.off - P.half, P.off + P.half, K + 0.024, C.sand);
      for (const b of POND_BENCHES) bench(b.x, b.z, b.h, b === POND_BENCHES[0] || b === POND_BENCHES[3] || b === POND_BENCHES[6]);
      for (const l of POND_LANTERNS) {
        S.box(l.x, K, l.z, 0.3, 0.25, 0.3, 0, C.pole);
        S.box(l.x, K, l.z, 0.1, LANTERN - 0.35, 0.1, 0, C.pole);
        L.box(l.x, K + LANTERN - 0.35, l.z, 0.26, 0.35, 0.26, 0, C.white);
        S.box(l.x, K + LANTERN, l.z, 0.42, 0.08, 0.42, 0, C.pole);
      }
      // the bandstand: its floor, eight posts, a rail (open towards the water), a pointed roof
      const bs = BANDSTAND, rim = (i: number, r: number, y: number): [number, number, number] => {
        const a = ((i + 0.5) / 8) * Math.PI * 2;
        return [bs.x + Math.cos(a) * r, y, bs.z + Math.sin(a) * r];
      };
      for (let i = 0; i < 8; i++) {
        const mid: [number, number, number] = [bs.x, K + 0.03, bs.z];
        G.quad(rim(i, bs.r + 0.4, K + 0.03), rim(i + 1, bs.r + 0.4, K + 0.03), mid, mid, C.paving);
        const p = BANDSTAND_POSTS[i], q = BANDSTAND_POSTS[(i + 1) % 8];
        S.box(p.x, K, p.z, 0.16, bs.h, 0.16, 0, C.white);
        if (i !== 7) S.wall([{ x: p.x, y: K, z: p.z }, { x: q.x, y: K, z: q.z }], 0.03, 0.75, 0.85, C.white);
        const top: [number, number, number] = [bs.x, K + bs.h + 1.9, bs.z], a = ((i + 1) / 8) * Math.PI * 2;
        S.quad(rim(i, bs.r + 0.6, K + bs.h), rim(i + 1, bs.r + 0.6, K + bs.h), top, top, C.awning2, [Math.cos(a), 1, Math.sin(a)]);
        S.quad(rim(i, bs.r + 0.6, K + bs.h - 0.01), rim(i + 1, bs.r + 0.6, K + bs.h - 0.01), [bs.x, K + bs.h - 0.01, bs.z], [bs.x, K + bs.h - 0.01, bs.z], C.white, [0, -1, 0]);
      }
      S.box(bs.x, K + bs.h + 1.8, bs.z, 0.14, 0.5, 0.14, 0, C.yellow);
      // picnic tables: the top, a seat on either side
      for (const t of POND_TABLES) {
        const nx = Math.sin(t.h), nz = Math.cos(t.h);
        S.box(t.x, K + 0.7, t.z, 1.9, 0.06, 0.75, t.h, C.wood);
        for (const e of [-0.65, 0.65]) S.box(t.x + nx * e, K + 0.42, t.z + nz * e, 1.9, 0.05, 0.28, t.h, C.wood);
        for (const e of [-0.7, 0.7]) S.box(t.x + nz * e, K, t.z - nx * e, 0.08, 0.7, 1.3, t.h, rgb(0x6f5238));
      }
      // flower beds: a stone rim, earth, flowers
      for (const b of POND_BEDS) {
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2, c = ((i + 1) / 12) * Math.PI * 2;
          const p = { x: b.x + Math.cos(a) * b.r, z: b.z + Math.sin(a) * b.r }, q = { x: b.x + Math.cos(c) * b.r, z: b.z + Math.sin(c) * b.r };
          S.wall([{ ...p, y: K }, { ...q, y: K }], 0.1, 0, 0.25, C.stone);
          S.quad([p.x, K + 0.18, p.z], [q.x, K + 0.18, q.z], [b.x, K + 0.18, b.z], [b.x, K + 0.18, b.z], rgb(0x4a3626));
        }
        for (let i = 0; i < 22; i++) {
          const a = i * 2.4, r = b.r * 0.85 * Math.sqrt((i + 0.5) / 22);
          S.box(b.x + Math.cos(a) * r, K + 0.18, b.z + Math.sin(a) * r, 0.16, 0.16 + hash(i, b.x) * 0.16, 0.16, a, rgb(0x3f8a3a), rgb(FLOWERS[i % FLOWERS.length]));
        }
      }
      // reeds and rocks along the bank
      for (const s of POND_REEDS) for (let i = 0; i < 9; i++) {
        const x = s.x + (hash(i, s.x) - 0.5) * 1.1, z = s.z + (hash(s.z, i) - 0.5) * 1.1, h = 0.7 + hash(i, s.x + s.z) * 0.8;
        S.box(x, K, z, 0.035, h, 0.035, i, rgb(i % 3 ? 0x5f8f3c : 0x7ba04a));
        if (i % 3 === 0) S.box(x, K + h, z, 0.07, 0.2, 0.07, i, rgb(0x6b4a2e));
      }
      for (const r of POND_ROCKS) {
        S.box(r.x, K - 0.05, r.z, r.r * 2, r.r * 1.1, r.r * 1.5, r.x, rgb(0x8d8b85));
        S.box(r.x + r.r * 0.8, K - 0.05, r.z + r.r * 0.5, r.r * 1.1, r.r * 0.7, r.r, r.z, rgb(0x7c7a74));
      }
      board(g, POND_SIGN.x, K + 1.5, POND_SIGN.z, POND_SIGN.h, 3.6, 0.8, createLabelTexture('ÉTANG DES MÉSANGES', 'parc · promenade', '#38bdf8', 480, 110));
    }

    // --- The hedge round the neighbourhood, the arch at its gate -------------------------------------
    for (const pts of boundary()) S.wall(pts.map((p) => ({ x: p.x, y: K, z: p.z })), 0.7, 0, 2.4, C.hedge);
    for (const sx of [-1, 1]) {
      S.box(sx * (GATE_HALF + 0.2), 0, ER_BOUNDS.z0, 1.6, 6.6, 1.6, 0, C.stone);
      S.box(sx * (GATE_HALF + 0.2), 6.6, ER_BOUNDS.z0, 2, 0.4, 2, 0, C.slate);
    }
    S.box(0, 6.2, ER_BOUNDS.z0, 2 * GATE_HALF + 2, 2.3, 0.9, 0, C.stone);
    S.box(0, 8.5, ER_BOUNDS.z0, 2 * GATE_HALF + 3, 0.3, 1.3, 0, C.slate);
    // (its name stands out of the stone, on both sides)
    board(g, 0, ROAD_SIGNS.arch.up, ER_BOUNDS.z0, 0, ROAD_SIGNS.arch.w, ROAD_SIGNS.arch.h, createRoadSignTexture('LES ÉRABLES', 'bienvenue · zone 30', '#22c55e', ROAD_SIGNS.arch), false, 1);
    for (const sx of [-1, 1]) for (let i = 0; i < 4; i++) {
      const x = sx * (GATE_HALF + 3 + i * 1.1), z = ER_BOUNDS.z0 + 2.2;
      S.box(x, K, z, 0.9, 0.3, 0.9, 0, C.wood, rgb(FLOWERS[(i + (sx > 0 ? 2 : 0)) % FLOWERS.length]));
    }

    // --- Along the streets: lamps, STOP signs, name plates, bikes ---------------------------------------
    for (const l of lamps) {
      S.box(l.x, K, l.z, 0.14, 4.4, 0.14, 0, C.pole);
      S.box(l.x + Math.cos(l.h) * 0.5, K + 4.3, l.z - Math.sin(l.h) * 0.5, 1.2, 0.08, 0.1, l.h, C.pole);
      L.box(l.x + Math.cos(l.h) * 1.0, K + 4.12, l.z - Math.sin(l.h) * 1.0, 0.55, 0.16, 0.4, l.h, C.white);
    }
    if (opts.lightPoolMaterial) {
      const pool = makeInstanced(new THREE.PlaneGeometry(14, 14).rotateX(-Math.PI / 2), opts.lightPoolMaterial, [...lamps.map((l) => composeMatrix(l.x + Math.cos(l.h) * 1.4, K + 0.05, l.z - Math.sin(l.h) * 1.4)), ...POND_LANTERNS.map((l) => composeMatrix(l.x, K + 0.05, l.z, 0, 0.7, 1, 0.7))], undefined, { castShadow: false });
      if (pool) {
        pool.renderOrder = 2;
        g.add(pool);
      }
    }
    {
      const tex = createStopSignTexture();
      const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.15, transparent: true, alphaTest: 0.5 });
      const face = new THREE.CircleGeometry(STOP_DISTRICT.r, 8, Math.PI / 8).translate(0, K + STOP_DISTRICT.y, 0.04);
      const inst = makeInstanced(face, mat, stopSpots.map((s) => composeMatrix(s.x, 0, s.z, s.h)), undefined, { castShadow: false });
      if (inst) g.add(inst);
      for (const s of stopSpots) S.box(s.x, K, s.z, 0.07, STOP_DISTRICT.pole, 0.07, 0, C.metal);
    }
    for (const j of ER_JUNCTIONS) {
      if (j.kind !== 'cross') continue;
      const arms = ER_EDGES.filter((e) => e.a === j.id || e.b === j.id);
      const names = [...new Set(arms.map((e) => erStreetName(e.street)))].slice(0, 2);
      const cx = j.x + (j.box - 1.1), cz = j.z + (j.box - 1.1);
      if (onStreet(cx, cz)) continue;
      names.forEach((n, i) => board(g, cx, K + ROAD_SIGNS.plate.up + i * PLATE_STEP, cz, i ? Math.PI / 2 : 0, ROAD_SIGNS.plate.w, ROAD_SIGNS.plate.h, createRoadSignTexture(n, '', '#e2e8f0', ROAD_SIGNS.plate), i === 0));
    }
    for (const st of STREETS) {
      if (!st.bulb) continue;
      board(g, st.a.x + (st.a.x === st.b.x ? 5.2 : -6), K + ROAD_SIGNS.deadEnd.up, st.a.z + (st.a.x === st.b.x ? -9 : 5.2), st.a.x === st.b.x ? Math.PI / 2 : 0, ROAD_SIGNS.deadEnd.w, ROAD_SIGNS.deadEnd.h, createRoadSignTexture(st.name, 'voie sans issue', '#e2e8f0', ROAD_SIGNS.deadEnd));
    }
    for (const [x, z, ry] of [[-34, 148, 0.2], [20, 148, -0.3], [64, 46, 1.2], [-96, -128, 0.1], [206, -10, 1.5], [36, -112, 0]] as const) {
      // a bike on its stand: two wheels, a frame, a saddle
      const c = Math.cos(ry), s = Math.sin(ry);
      for (const e of [-0.52, 0.52]) S.box(x + s * e, K, z + c * e, 0.05, 0.66, 0.66, ry, C.pole);
      S.box(x, K + 0.5, z, 0.05, 0.06, 1.05, ry, rgb(CARS[Math.floor(hash(x, z) * 4)]));
      S.box(x - s * 0.25, K + 0.56, z - c * 0.25, 0.12, 0.3, 0.22, ry, C.pole);
      S.box(x + s * 0.5, K + 0.55, z + c * 0.5, 0.5, 0.34, 0.04, ry, C.metal);
    }

    // --- Parked cars on the drives: drawn by the traffic, with the city's car models (TrafficSystem) -----------

    // --- Trees ----------------------------------------------------------------------------------------------
    {
      const mats = trees.map((t) => composeMatrix(t.x, K - 0.05, t.z, t.k * 30, t.k, t.k, t.k));
      const tr = makeInstanced(trunkGeo, trunkMat, mats, undefined, { castShadow: false });
      const pal = [0x4f9a3d, 0x5aaa46, 0x6bb850, 0x3f8a3a, 0x7ab648, 0xc9772f];
      const cr = makeInstanced(crownGeo, crownMat, mats, trees.map((t, i) => new THREE.Color(pal[Math.floor(hash(i, 77) * (i % 9 === 0 ? pal.length : pal.length - 1))])), { castShadow: opts.shadows });
      if (tr) g.add(tr);
      if (cr) g.add(cr);
    }

    // --- The houses, by groups of neighbours (full when near, plain walls and roofs from afar) ----------------
    clusters = [];
    const groups = new Map<string, House[]>();
    for (const h of HOUSES) {
      const k = `${Math.round(h.x / 110)},${Math.round(h.z / 110)}`;
      groups.set(k, [...(groups.get(k) ?? []), h]);
    }
    for (const list of groups.values()) {
      const add = (dst: { pos: number[]; col: number[] }, h: House, set: TriSet) => {
        for (let i = 0; i < set.pos.length; i += 3) {
          const p = houseToLocal(h, set.pos[i], set.pos[i + 1] + K, set.pos[i + 2]);
          dst.pos.push(p[0], p[1], p[2]);
          dst.col.push(set.col[i], set.col[i + 1], set.col[i + 2]);
        }
      };
      const nb = { pos: [] as number[], col: [] as number[] }, ng = { pos: [] as number[], col: [] as number[] }, nl = { pos: [] as number[], col: [] as number[] }, fb = { pos: [] as number[], col: [] as number[] };
      const garden = new Buf(0, 0);
      for (const h of list) {
        if (models) {
          modelHouse(h, models.house, nb, ng, nl);
          modelHouse(h, models.houseFar, fb, fb, fb);
        } else {
          const m = houseShape(h, true);
          add(nb, h, m.body);
          add(ng, h, m.glass);
          add(nl, h, m.lit);
          add(fb, h, houseShape(h, false).body);
        }
        gardenOf(h, garden);
      }
      const near = new THREE.Group(), far = new THREE.Group();
      for (const [set, mat, cast] of [[nb, matte, true], [ng, glassMat, false], [nl, litMat, false]] as const) {
        const me = meshOf(set, mat, cast);
        if (me) near.add(me);
      }
      const gm = garden.mesh(matte, opts.shadows);
      if (gm) near.add(gm);
      const fm = meshOf(fb, matte);
      if (fm) far.add(fm);
      far.visible = false;
      g.add(near, far);
      clusters.push({ x: list.reduce((a, h) => a + h.x, 0) / list.length, z: list.reduce((a, h) => a + h.z, 0) / list.length, near, far });
    }

    for (const [buf, mat, cast] of [[G, ground, false], [R, roadMat, false], [S, matte, true]] as const) {
      const me = buf.mesh(mat, opts.shadows);
      if (!me) continue;
      me.castShadow = cast && opts.shadows;
      g.add(me);
    }
    const lm = L.mesh(lampMat);
    if (lm) g.add(lm);
    return g;
  };

  /** What is in a house's garden: the lawn, the drive, the path, the letter box, a fence or a hedge, flowers, a swing, a pool. */
  const gardenOf = (h: House, B: Buf) => {
    const T = (x: number, y: number, z: number): [number, number, number] => houseToLocal(h, x, y + K, z);
    const f = FACING_DIR[h.facing], ry = Math.atan2(f.x, f.z);
    const q = (x0: number, x1: number, z0: number, z1: number, y: number, c: RGB) => B.quad(T(x0, y, z1), T(x1, y, z1), T(x1, y, z0), T(x0, y, z0), c);
    const bx = (x: number, y: number, z: number, w: number, hh: number, d: number, c: RGB, top: RGB = c) => {
      const p = T(x, y, z);
      B.box(p[0], p[1], p[2], w, hh, d, ry, c, top);
    };
    const L = h.lot;
    B.quad([L.x0, K + 0.012, L.z1], [L.x1, K + 0.012, L.z1], [L.x1, K + 0.012, L.z0], [L.x0, K + 0.012, L.z0], [C.lawn[0] * (0.92 + hash(h.id, 3) * 0.14), C.lawn[1] * (0.92 + hash(h.id, 4) * 0.14), C.lawn[2]]);
    const hw = h.w / 2, hd = h.d / 2;
    const front = h.facing === 0 ? h.z - L.z0 : h.facing === 2 ? L.z1 - h.z : h.facing === 1 ? L.x1 - h.x : h.x - L.x0;
    const gm = h.garageSide * (hw + h.garageW / 2);
    q(gm - 1.55, gm + 1.55, hd - GARAGE_BACK, front, 0.03, C.drive);
    q(-0.55, 0.55, hd + 1, front, 0.03, C.paving);
    // letter box by the drive, at the pavement
    const mx = gm - h.garageSide * 2.2;
    bx(mx, 0, front - 0.5, 0.08, 1.0, 0.08, C.pole);
    bx(mx, 1.0, front - 0.5, 0.26, 0.2, 0.42, rgb(h.door));
    bx(mx - 0.6 * h.garageSide, 0, front - 0.7, 0.5, 0.9, 0.5, C.bin);
    if (h.flowers) {
      for (const sx of [-1, 1]) {
        bx(sx * hw * 0.62, 0, hd + 0.5, hw * 0.55, 0.22, 0.6, rgb(0x5a3d28), rgb(FLOWERS[Math.floor(hash(h.id, sx + 20) * FLOWERS.length)]));
      }
    }
    if (h.fence || h.hedge) {
      for (const [x0, z0, x1, z1] of plotEdges(h)) {
        const pts = [{ x: x0, y: K, z: z0 }, { x: x1, y: K, z: z1 }];
        if (h.fence) {
          B.wall(pts, 0.03, 0.25, 0.4, C.fence);
          B.wall(pts, 0.03, 0.65, 0.8, C.fence);
          const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 2));
          for (let i = 0; i <= n; i++) B.box(x0 + ((x1 - x0) * i) / n, K, z0 + ((z1 - z0) * i) / n, 0.1, 0.95, 0.1, 0, C.fence);
        } else B.wall(pts, 0.4, 0, 1.3, C.hedge);
      }
    }
    const backZ = -hd - 5;
    if (h.swing) {
      const sx = -h.garageSide * hw * 0.5;
      for (const e of [-1.1, 1.1]) for (const k of [-0.5, 0.5]) bx(sx + e, 0, backZ + k, 0.08, 2.0, 0.08, C.blue);
      bx(sx, 1.96, backZ, 2.3, 0.08, 0.08, C.blue);
      bx(sx, 0.5, backZ, 0.45, 0.04, 0.2, C.wood);
      for (const e of [-0.2, 0.2]) bx(sx + e, 0.52, backZ, 0.02, 1.44, 0.02, C.pole);
    }
    if (h.pool) {
      const px = h.garageSide * hw * 0.2;
      bx(px, 0, backZ - 0.3, 6.4, 0.3, 3.9, C.white);
      q(px - 2.9, px + 2.9, backZ - 2, backZ + 1.4, 0.32, C.water);
    }
  };

  // Dogs (a body, a head, a tail, four legs) and the gardeners' water: a few instances, moved every frame
  const dogGeo = (() => {
    const b = new Buf(0, 0);
    const fur = rgb(0xb98a5a), dark = rgb(0x6b4a2c);
    b.box(0, 0.28, 0, 0.22, 0.24, 0.62, 0, fur);
    b.box(0, 0.42, 0.36, 0.2, 0.2, 0.24, 0, fur, dark);
    b.box(0, 0.46, -0.36, 0.05, 0.05, 0.2, 0, dark);
    for (const [x, z] of [[-0.08, 0.22], [0.08, 0.22], [-0.08, -0.22], [0.08, -0.22]]) b.box(x, 0, z, 0.06, 0.28, 0.06, 0, dark);
    return b.mesh(matte)!.geometry;
  })();
  const dogMesh = new THREE.InstancedMesh(dogGeo, matte, 6);
  const jetMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.05, 0.05, 2.2).translate(0, 0, 1.1), new THREE.MeshBasicMaterial({ color: 0x9fd8f0, transparent: true, opacity: 0.6 }), 8);
  for (const m of [dogMesh, jetMesh]) {
    m.count = 0;
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(m);
  }
  // The player's dog, once read: one mesh per dog, the pose of its walk changed as it goes
  let dogPoses: THREE.BufferGeometry[] = [];
  const dogBodies: THREE.Mesh[] = [];
  const DOG_LENGTH = 0.85;
  const dogModel = (m: ErablesModels) => {
    const uv = new THREE.BufferAttribute(m.dog.uv, 2), index = new THREE.BufferAttribute(m.dog.index, 1);
    dogPoses = m.dog.frames.map((f) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(f, 3));
      geo.setAttribute('uv', uv);
      geo.setIndex(index);
      geo.computeVertexNormals();
      return geo;
    });
    const mat = new THREE.MeshStandardMaterial({ map: modelTexture(DOG_TEXTURE, false), roughness: 0.85 });
    for (let i = 0; i < 6; i++) {
      const me = new THREE.Mesh(dogPoses[0], mat);
      me.scale.setScalar(DOG_LENGTH);
      me.visible = false;
      me.frustumCulled = false;
      me.castShadow = opts.shadows;
      group.add(me);
      dogBodies.push(me);
    }
  };
  const churchMats = new Map<string, THREE.Material>();
  const churchMaterial = (name: string) => {
    let m = churchMats.get(name);
    if (!m) churchMats.set(name, (m = new THREE.MeshStandardMaterial({ map: CHURCH_TEXTURES[name] ? modelTexture(CHURCH_TEXTURES[name]) : null, color: CHURCH_TEXTURES[name] ? 0xffffff : 0xb7ab98, roughness: 0.92 })));
    addSnowLayer(m as THREE.MeshStandardMaterial, 1);
    return m;
  };
  const setLife: ErablesBuildResult['setLife'] = (dogs, jets) => {
    if (dogBodies.length) {
      dogMesh.count = 0;
      dogBodies.forEach((me, i) => {
        const d = dogs[i];
        me.visible = Boolean(d);
        if (!d) return;
        me.position.set(d.x - ERABLES.x, d.y, d.z - ERABLES.z);
        me.rotation.y = d.heading;
        // (two strides of the recorded walk for a turn of the dog's phase)
        me.geometry = dogPoses[Math.floor((((d.phase / (Math.PI * 2)) % 1) + 1) * dogPoses.length) % dogPoses.length];
      });
    } else {
      dogMesh.count = Math.min(6, dogs.length);
      for (let i = 0; i < dogMesh.count; i++) {
        const d = dogs[i];
        dogMesh.setMatrixAt(i, composeMatrix(d.x - ERABLES.x, d.y + Math.abs(Math.sin(d.phase)) * 0.04, d.z - ERABLES.z, d.heading));
      }
    }
    jetMesh.count = Math.min(8, jets.length);
    for (let i = 0; i < jetMesh.count; i++) {
      const j = jets[i];
      jetMesh.setMatrixAt(i, composeMatrix(j.x - ERABLES.x, j.y, j.z - ERABLES.z, j.heading, 1, 1, 1, 0.42));
    }
    dogMesh.instanceMatrix.needsUpdate = jetMesh.instanceMatrix.needsUpdate = true;
  };

  let lastNight = -1;
  const update = (x: number, z: number, view: number, night: number) => {
    const lx = x - ERABLES.x, lz = z - ERABLES.z;
    const d = Math.hypot(Math.max(ER_BOUNDS.x0 - lx, 0, lx - ER_BOUNDS.x1), Math.max(ER_BOUNDS.z0 - lz, 0, lz - ER_BOUNDS.z1));
    if (!built && !modelsAsked && d < view + 200) {
      built = build();
      group.add(built);
    } else if (built && d > view + 700) {
      group.remove(built);
      built.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry && m.geometry !== trunkGeo && m.geometry !== crownGeo) m.geometry.dispose();
      });
      built = null;
      clusters = [];
    }
    if (!built) return;
    const lod = 170 * Math.max(0.6, opts.detail ?? 1);
    for (const c of clusters) {
      const near = Math.hypot(c.x - lx, c.z - lz) < (c.near.visible ? lod + 25 : lod);
      c.near.visible = near;
      c.far.visible = !near;
    }
    if (Math.abs(night - lastNight) > 0.02) {
      lastNight = night;
      litMat.emissiveIntensity = Math.max(0, (night - 0.25) * 2.2);
      lampMat.emissiveIntensity = Math.max(0, (night - 0.3) * 2.6);
    }
  };
  void BULB_R;
  return { group, lightHeads, groundMaterials: [ground, roadMat, matte], update, setLife, built: () => Boolean(built) };
}
