// The TENZA Stores' buildings (data/store.ts), always in the world: a glass
// pavilion with a thin overhanging roof, light matte side and back walls,
// polished stone floor, white ceiling with light strips, the lit TENZA logo
// over the entrance and on every wall, a giant board floating over the roof,
// the 4 m sliding door, the esplanade (paving, benches, trees in planters,
// lit hoverboard racks) and, on the block behind, the test track.
// Every store is the same, turned a quarter turn at a time: their static
// parts are merged by material (a handful of draw calls for all of them),
// the door leaves and the giant boards are instanced. The building is hollow:
// separate colliders for the walls, the glass and the door (closed = solid).
// The detailed inside (boards on display, furniture, people) is StoreInterior.
import * as THREE from 'three';
import {
  ACCESSORY_WALL, ADVISOR, ARMCHAIRS, ARMCHAIR_X, CEILING_Y, CHARGER_WALL, CHARGE_SPOTS, COUNTER, DISPLAY_SLOTS, DOOR_HALF, FITTING, IN_BACK, IN_FRONT, IN_X,
  PLINTH_R, RACK_SLOTS, STORE_BACK, STORE_FRONT, STORE_H, STORE_X, STUDIO, TABLES, TENZA_STORES, TRACK, TRACK_GATE_HALF,
  roundedLoop, storeYaw, toWorld, worldBox, type TenzaStoreDef,
} from '../../data/store';
import { SIDEWALK_HEIGHT } from '../../data/world';
import { CollisionWorld, type ColliderRef } from '../engine/CollisionSystem';
import { GeometryBucket, mergeByArea, mergeParts } from './geometry';
import { tenzaLogoCanvas } from '../../utils/tenzaLogo';

/** Width / height of the logo pictures (tenzaLogoCanvas). */
export const LOGO_W_H = 1.51;

export interface StoreDoor {
  store: TenzaStoreDef;
  /** 0 = closed … 1 = open. */
  open: number;
  /** The collider across the doorway (solid while the door is not open enough). */
  gate: ColliderRef;
}

export interface StoreVisuals {
  group: THREE.Group;
  /** For the dynamic light pool: two points inside each store, behind the glass. */
  anchors: THREE.Vector3[];
  doors: StoreDoor[];
  leafGlass: THREE.InstancedMesh;
  leafFrame: THREE.InstancedMesh;
  giant: THREE.InstancedMesh[];
  giantLed: THREE.MeshBasicMaterial;
  logoMat: THREE.MeshBasicMaterial;
  stripMat: THREE.MeshBasicMaterial;
  floorMat: THREE.MeshStandardMaterial;
  ledMat: THREE.MeshBasicMaterial;
  glassMat: THREE.Material;
  /** The logo picture, shared with the inside. */
  logoTex: THREE.CanvasTexture;
}

/** Local → world placement of a store (its slab top is y = 0 locally). */
export function storeMatrix(st: TenzaStoreDef, out = new THREE.Matrix4()): THREE.Matrix4 {
  return out.makeRotationY(storeYaw(st)).setPosition(st.x, SIDEWALK_HEIGHT, st.z);
}

/** Geometries gathered by material, merged at the end (one mesh per material). */
export class Parts {
  private map = new Map<THREE.Material, THREE.BufferGeometry[]>();
  constructor(private m: THREE.Matrix4 | null = null) {}
  setMatrix(m: THREE.Matrix4 | null) {
    this.m = m;
  }
  add(mat: THREE.Material, g: THREE.BufferGeometry) {
    if (this.m) g.applyMatrix4(this.m);
    let list = this.map.get(mat);
    if (!list) this.map.set(mat, (list = []));
    list.push(g);
    return g;
  }
  box(mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (ry) g.rotateY(ry);
    return this.add(mat, g.translate(x, y, z));
  }
  cyl(mat: THREE.Material, r0: number, r1: number, h: number, x: number, y: number, z: number, seg = 16) {
    return this.add(mat, new THREE.CylinderGeometry(r0, r1, h, seg).translate(x, y, z));
  }
  /** Vertical quad facing +z turned by ry (picture upright). */
  quad(mat: THREE.Material, w: number, h: number, x: number, y: number, z: number, ry = 0) {
    const g = new THREE.PlaneGeometry(w, h);
    if (ry) g.rotateY(ry);
    return this.add(mat, g.translate(x, y, z));
  }
  /** Flat quad on the ground (picture's top towards -z, turned by ry). */
  flat(mat: THREE.Material, w: number, d: number, x: number, y: number, z: number, ry = 0) {
    const g = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);
    if (ry) g.rotateY(ry);
    return this.add(mat, g.translate(x, y, z));
  }
  emit(parent: THREE.Object3D, opts: { shadows?: boolean; order?: Map<THREE.Material, number> } = {}): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const [mat, list] of this.map) {
      const o = opts.order?.get(mat);
      for (const g of mergeByArea(list)) {
        const mesh = new THREE.Mesh(g, mat);
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        mesh.receiveShadow = Boolean(opts.shadows);
        if (o !== undefined) mesh.renderOrder = o;
        mesh.userData.area = true;
        parent.add(mesh);
        out.push(mesh);
      }
      list.forEach((p) => p.dispose());
    }
    this.map.clear();
    return out;
  }
}

/** The logo as a texture (also drawn on the inside's walls, tables and screens). */
export function createLogoTexture(width = 1024): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(tenzaLogoCanvas(width));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function checkerTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const g = c.getContext('2d')!;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 2; x++) {
    g.fillStyle = (x + y) % 2 ? '#0b1220' : '#f8fafc';
    g.fillRect(x * 32, y * 32, 32, 32);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A polyline (local) → world, through the store's matrix. */
function worldLine(st: TenzaStoreDef, pts: { x: number; z: number }[], dz = 0): { x: number; z: number }[] {
  return pts.map((p) => toWorld(st, p.x, p.z + dz));
}

export function buildStores(scene: THREE.Scene, collisions: CollisionWorld, opts: { shadows: boolean; glassTransmission: boolean }): StoreVisuals {
  const group = new THREE.Group();
  group.name = 'tenza-stores';
  scene.add(group);

  // --- Materials --------------------------------------------------------------------------
  const glassMat: THREE.Material = opts.glassTransmission
    ? new THREE.MeshPhysicalMaterial({ color: 0xe6f6ff, metalness: 0, roughness: 0.04, transmission: 0.9, thickness: 0.05, ior: 1.45, side: THREE.DoubleSide })
    : new THREE.MeshStandardMaterial({ color: 0x9fd8ff, metalness: 0.65, roughness: 0.05, transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide });
  const alumMat = new THREE.MeshStandardMaterial({ color: 0xc9cdd3, metalness: 0.85, roughness: 0.35 });
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xeef0f3, roughness: 0.82, metalness: 0.02 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xf5f6f8, roughness: 0.6 });
  const floorMat = new THREE.MeshStandardMaterial({ color: 0xe8e6e1, roughness: 0.22, metalness: 0.05 });
  const ceilingMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, emissive: 0x2a2f36, side: THREE.DoubleSide });
  const stripMat = new THREE.MeshBasicMaterial({ color: 0xf8fbff, toneMapped: false });
  const logoTex = createLogoTexture();
  const logoMat = new THREE.MeshBasicMaterial({ map: logoTex, transparent: true, depthWrite: false, toneMapped: false });
  const signMat = new THREE.MeshStandardMaterial({ color: 0x0b1220, metalness: 0.7, roughness: 0.25 });
  const pavingMat = new THREE.MeshStandardMaterial({ color: 0xd9dde3, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0xb08350, roughness: 0.6 });
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.8 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x2f7a3a, roughness: 0.85 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5b3a1e, roughness: 0.9 });
  const ledMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, toneMapped: false });
  const trackMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.78, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const trackLotMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const barrierMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.5 });
  const grassMat = new THREE.MeshStandardMaterial({ color: 0x3f8a46, roughness: 0.9 });
  const checkerMat = new THREE.MeshBasicMaterial({ map: checkerTexture(), polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const logoFloorMat = new THREE.MeshBasicMaterial({ map: logoTex, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });

  const parts = new Parts();
  const anchors: THREE.Vector3[] = [];
  const doors: StoreDoor[] = [];
  const m = new THREE.Matrix4();
  const logoH = (w: number) => w / LOGO_W_H;

  for (const st of TENZA_STORES) {
    parts.setMatrix(storeMatrix(st, m));
    const depth = STORE_FRONT - STORE_BACK;
    const midZ = (STORE_FRONT + STORE_BACK) / 2;

    // Walls: back and sides (light panels outside, white inside), 0.3 m thick
    parts.box(wallMat, STORE_X * 2, STORE_H, 0.3, 0, STORE_H / 2, STORE_BACK + 0.15);
    for (const s of [-1, 1]) parts.box(wallMat, 0.3, STORE_H, depth, s * (STORE_X - 0.15), STORE_H / 2, midZ);
    // panel seams outside (thin aluminium lines every 3.25 m)
    for (let x = -STORE_X + 3.25; x < STORE_X; x += 3.25) parts.box(alumMat, 0.05, STORE_H - 0.4, 0.04, x, STORE_H / 2, STORE_BACK - 0.01);
    for (const s of [-1, 1]) for (let z = STORE_BACK + 3; z < STORE_FRONT - 1; z += 3) parts.box(alumMat, 0.04, STORE_H - 0.4, 0.05, s * (STORE_X + 0.01), STORE_H / 2, z);

    // Facade: all glass, thin brushed aluminium mullions, the doorway in the middle
    const fz = STORE_FRONT - 0.15;
    const leftW = STORE_X - DOOR_HALF;
    for (const s of [-1, 1]) parts.quad(glassMat, leftW, STORE_H, s * (DOOR_HALF + leftW / 2), STORE_H / 2, fz);
    parts.quad(glassMat, DOOR_HALF * 2, STORE_H - 3.3, 0, 3.3 + (STORE_H - 3.3) / 2, fz);
    for (const x of [-12.9, -10.2, -7.5, -4.8, -2.08, 2.08, 4.8, 7.5, 10.2, 12.9]) parts.box(alumMat, 0.1, STORE_H, 0.22, x, STORE_H / 2, fz);
    parts.box(alumMat, STORE_X * 2, 0.12, 0.24, 0, 3.3, fz);
    parts.box(alumMat, STORE_X * 2, 0.1, 0.24, 0, STORE_H - 0.05, fz);
    for (const s of [-1, 1]) parts.box(alumMat, leftW, 0.08, 0.24, s * (DOOR_HALF + leftW / 2), 0.04, fz);
    // Thin overhanging roof (1.4 m over the entrance) and its aluminium edge
    parts.box(roofMat, STORE_X * 2 + 1.2, 0.3, depth + 2.4, 0, STORE_H + 0.15, midZ + 0.9);
    parts.box(alumMat, STORE_X * 2 + 1.25, 0.08, 0.06, 0, STORE_H + 0.27, STORE_FRONT + 2.12);

    // Inside: polished stone floor, white ceiling with its light strips
    parts.flat(floorMat, IN_X * 2, STORE_FRONT - IN_BACK, 0, 0.012, (STORE_FRONT + IN_BACK) / 2);
    const ceil = new THREE.PlaneGeometry(IN_X * 2, IN_FRONT - IN_BACK).rotateX(Math.PI / 2).translate(0, CEILING_Y, (IN_FRONT + IN_BACK) / 2);
    parts.add(ceilingMat, ceil);
    for (let z = IN_BACK + 1.6; z < IN_FRONT - 0.5; z += 3) parts.box(stripMat, IN_X * 2 - 3, 0.04, 0.22, 0, CEILING_Y - 0.03, z);

    // The logo: lit over the entrance (on a dark glass sign), on the three walls outside,
    // big on the back wall and the sides inside, on the floor at the entrance
    parts.box(signMat, 6.6, 4.3, 0.1, 0, 5.4, STORE_FRONT + 0.05);
    parts.quad(logoMat, 6.2, logoH(6.2), 0, 5.4, STORE_FRONT + 0.11);
    parts.quad(logoMat, 6, logoH(6), 0, 5.2, STORE_BACK - 0.02, Math.PI);
    for (const s of [-1, 1]) {
      parts.quad(logoMat, 6, logoH(6), s * (STORE_X + 0.02), 5.2, midZ - 2, (s * Math.PI) / 2);
      parts.quad(logoMat, 4.2, logoH(4.2), s * (IN_X - 0.02), 5.3, -4, (-s * Math.PI) / 2);
      parts.quad(logoMat, 3.8, logoH(3.8), s * 9, 5.4, IN_BACK + 0.02);
    }
    parts.flat(logoFloorMat, 3.2, logoH(3.2), 0, 0.02, 4.9);

    // The light of the shop for the dynamic light pool (behind the glass)
    for (const lx of [-6, 6]) {
      const p = toWorld(st, lx, 3);
      anchors.push(new THREE.Vector3(p.x, SIDEWALK_HEIGHT + 5.5, p.z));
    }

    // Esplanade: light paving, benches, trees in planters, the lit racks and their logo totems
    parts.flat(pavingMat, 28, 14 - STORE_FRONT, 0, 0.006, (14 + STORE_FRONT) / 2);
    for (const s of [-1, 1]) {
      const bx = s * 11.9, bz = 12.6;
      parts.box(woodMat, 1.8, 0.08, 0.5, bx, 0.45, bz);
      parts.box(woodMat, 1.8, 0.45, 0.06, bx, 0.78, bz - 0.24);
      for (const lx of [-0.75, 0.75]) parts.box(alumMat, 0.06, 0.45, 0.45, bx + lx, 0.22, bz);
      const px = s * 12.3, pz = 8.7;
      parts.box(stoneMat, 1.4, 0.7, 1.4, px, 0.35, pz);
      parts.cyl(trunkMat, 0.1, 0.13, 1.6, px, 1.5, pz, 8);
      parts.add(leafMat, new THREE.IcosahedronGeometry(1.1, 1).translate(px, 2.7, pz));
      // rack: posts between the slots, a rail and its LED strip, a totem with the logo at the end
      const x0 = s * 4.7, x1 = s * 10.3;
      for (let k = 0; k <= 4; k++) parts.cyl(alumMat, 0.05, 0.05, 0.5, s * (4.7 + k * 1.4), 0.25, 10.3, 8);
      parts.box(alumMat, Math.abs(x1 - x0), 0.06, 0.06, (x0 + x1) / 2, 0.5, 10.3);
      parts.box(ledMat, Math.abs(x1 - x0), 0.025, 0.07, (x0 + x1) / 2, 0.545, 10.3);
      parts.box(alumMat, 0.5, 1.8, 0.3, s * 11, 0.9, 10.3);
      for (const f of [-1, 1]) parts.quad(logoMat, 0.46, logoH(0.46), s * 11, 1.45, 10.3 + f * 0.16, f > 0 ? 0 : Math.PI);
    }
    // slot marks on the paving
    for (const slot of RACK_SLOTS) parts.box(ledMat, 0.04, 0.012, 2.3, slot.x + (slot.x > 0 ? 0.62 : -0.62), 0.012, slot.z);

    // The test track, on the block behind (the small neighbourhood store has none)
    let runs: { x: number; z: number }[][] = [];
    let island: { x: number; z: number }[] = [];
    if (!st.mini) {
      const tz = -60;
      parts.flat(trackLotMat, 28, 28, 0, 0.004, tz);
      const center = roundedLoop(TRACK.half, TRACK.corner, 8);
      const surf = new GeometryBucket();
      surf.ribbon(center.map((p) => ({ x: p.x, z: p.z + tz })), TRACK.width / 2, 0.012, 6);
      const sg = surf.toGeometry();
      if (sg) parts.add(trackMat, sg);
      const lit = new GeometryBucket();
      const inner = roundedLoop(TRACK.half - TRACK.width / 2 - 0.1, TRACK.corner - TRACK.width / 2 - 0.1, 8).map((p) => ({ x: p.x, z: p.z + tz }));
      const outer = roundedLoop(TRACK.half + TRACK.width / 2 + 0.1, TRACK.corner + TRACK.width / 2 + 0.1, 8).map((p) => ({ x: p.x, z: p.z + tz }));
      lit.wallAlong(inner, 0.1, 0.0, 0.12);
      lit.wallAlong(outer, 0.1, 0.0, 0.12);
      const lg = lit.toGeometry();
      if (lg) parts.add(ledMat, lg);
      // outer barrier (an opening on the street side facing the store), inner island with the logo
      const wall = roundedLoop(TRACK.half + TRACK.width / 2 + 0.9, TRACK.corner + TRACK.width / 2 + 0.9, 8).map((p) => ({ x: p.x, z: p.z + tz }));
      const gateZ = tz + TRACK.half + TRACK.width / 2 + 0.9;
      const barrier = new GeometryBucket();
      runs = [gateRun(wall, gateZ, TRACK_GATE_HALF)];
      for (const run of runs) barrier.wallAlong(run, 0.15, 0, 0.9);
      const bg = barrier.toGeometry();
      if (bg) parts.add(barrierMat, bg);
      island = roundedLoop(TRACK.half - TRACK.width / 2 - 0.5, Math.max(1, TRACK.corner - TRACK.width / 2 - 0.5), 8).map((p) => ({ x: p.x, z: p.z + tz }));
      const shape = new THREE.Shape(island.map((p) => new THREE.Vector2(p.x, -p.z)));
      parts.add(grassMat, new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2).translate(0, 0.5, 0));
      const rim = new GeometryBucket();
      rim.wallAlong(island, 0.12, 0, 0.5);
      const rg = rim.toGeometry();
      if (rg) parts.add(barrierMat, rg);
      parts.flat(logoFloorMat, 9, logoH(9), 0, 0.53, tz);
      parts.add(checkerMat, new THREE.PlaneGeometry(0.7, TRACK.width).rotateX(-Math.PI / 2).translate(0, 0.016, tz + TRACK.half));
    }

    // --- Colliders (world boxes; the building is hollow) --------------------------------------------
    const box = (x0: number, x1: number, z0: number, z1: number, top: number, tag: 'building' | 'prop') => {
      const b = worldBox(st, x0, x1, z0, z1);
      return collisions.addBox(b.minX, b.maxX, b.minZ, b.maxZ, top, tag);
    };
    const roofTop = SIDEWALK_HEIGHT + STORE_H + 0.3;
    box(-STORE_X, STORE_X, STORE_BACK, STORE_BACK + 0.45, roofTop, 'building');
    for (const s of [-1, 1]) box(s > 0 ? STORE_X - 0.45 : -STORE_X, s > 0 ? STORE_X : -STORE_X + 0.45, STORE_BACK, STORE_FRONT, roofTop, 'building');
    for (const s of [-1, 1]) box(s > 0 ? DOOR_HALF : -STORE_X, s > 0 ? STORE_X : -DOOR_HALF, STORE_FRONT - 0.45, STORE_FRONT, roofTop, 'building');
    const gate = box(-DOOR_HALF, DOOR_HALF, STORE_FRONT - 0.45, STORE_FRONT, SIDEWALK_HEIGHT + 3.3, 'building');
    doors.push({ store: st, open: 0, gate });
    // esplanade: benches, planters, rack posts and totems
    for (const s of [-1, 1]) {
      box(s * 11.9 - 0.95, s * 11.9 + 0.95, 12.3, 12.9, SIDEWALK_HEIGHT + 0.9, 'prop');
      box(s * 12.3 - 0.75, s * 12.3 + 0.75, 7.95, 9.45, SIDEWALK_HEIGHT + 1.1, 'prop');
      box(s * 11 - 0.3, s * 11 + 0.3, 10.1, 10.5, SIDEWALK_HEIGHT + 1.9, 'prop');
      for (let k = 0; k <= 4; k++) {
        const p = toWorld(st, s * (4.7 + k * 1.4), 10.3);
        collisions.addCircle(p.x, p.z, 0.07, SIDEWALK_HEIGHT + 0.55, 'prop');
      }
    }
    // test track: the barrier (high enough to keep a ride in) and the island
    for (const run of runs) collisions.addPolyline(worldLine(st, run), 0.22, SIDEWALK_HEIGHT + 1.6, 'prop');
    if (island.length) collisions.addPolyline(worldLine(st, island), 0.2, SIDEWALK_HEIGHT + 1.6, 'prop');
    // the furniture inside (always there, the detailed inside or not): no walking through, no jumping on
    addInteriorColliders(st, box, collisions);
  }
  const order = new Map<THREE.Material, number>([[glassMat, 3], [logoMat, 4], [logoFloorMat, 1]]);
  parts.emit(group, { shadows: opts.shadows, order });

  // --- Door leaves (two per store, instanced) -----------------------------------------------------
  const n = TENZA_STORES.length;
  const leafGlass = new THREE.InstancedMesh(new THREE.BoxGeometry(DOOR_HALF, 3.2, 0.04), glassMat, n * 2);
  const frameParts = new Parts();
  for (const [w, h, x, y] of [[DOOR_HALF, 0.08, 0, 1.56], [DOOR_HALF, 0.08, 0, -1.56], [0.08, 3.2, DOOR_HALF / 2 - 0.04, 0], [0.08, 3.2, -DOOR_HALF / 2 + 0.04, 0], [0.04, 0.9, 0, 0.1]] as [number, number, number, number][]) {
    frameParts.box(alumMat, w, h, 0.07, x, y, 0);
  }
  const frameGroup = new THREE.Group();
  const frameMesh = frameParts.emit(frameGroup)[0];
  const leafFrame = new THREE.InstancedMesh(frameMesh.geometry, alumMat, n * 2);
  leafGlass.renderOrder = 3;
  for (const im of [leafGlass, leafFrame]) {
    im.frustumCulled = false;
    group.add(im);
  }

  // --- Giant boards over the roofs (×4, floating and turning) -------------------------------------
  const giantDeck = new THREE.BoxGeometry(3.8, 0.56, 9.2);
  const giantLedGeo = new THREE.BoxGeometry(3.92, 0.2, 9.36).translate(0, -0.14, 0);
  const giantLogoGeo = new THREE.PlaneGeometry(5.4, logoH(5.4)).rotateX(-Math.PI / 2).rotateY(Math.PI / 2).translate(0, 0.29, 0);
  const ring = new THREE.TorusGeometry(1.2, 0.2, 10, 28).rotateX(Math.PI / 2);
  const giantRings = mergeParts([ring.clone().translate(0, -0.55, 2.8), ring.clone().translate(0, -0.55, -2.8)]);
  ring.dispose();
  const giantLed = new THREE.MeshBasicMaterial({ color: 0x22d3ee, toneMapped: false });
  const giantDeckMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.85, roughness: 0.25 });
  const giantLogoMat = new THREE.MeshBasicMaterial({ map: logoTex, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const giant = [
    new THREE.InstancedMesh(giantDeck, giantDeckMat, n),
    new THREE.InstancedMesh(giantLedGeo, giantLed, n),
    new THREE.InstancedMesh(giantRings, giantLed, n),
    new THREE.InstancedMesh(giantLogoGeo, giantLogoMat, n),
  ];
  giant[3].renderOrder = 4;
  for (const im of giant) {
    im.frustumCulled = false;
    group.add(im);
  }

  const v: StoreVisuals = { group, anchors, doors, leafGlass, leafFrame, giant, giantLed, logoMat, stripMat, floorMat, ledMat, glassMat, logoTex };
  for (const d of doors) placeDoor(v, d, TENZA_STORES.indexOf(d.store));
  animateStoreVisuals(v, 0, 0, 0);
  return v;
}

/**
 * The barrier round the track as one open line: a roundedLoop starts and
 * ends on its +z straight, the gate (|x| < half) is left open there.
 */
function gateRun(loop: { x: number; z: number }[], gateZ: number, half: number): { x: number; z: number }[] {
  return [{ x: -half, z: gateZ }, ...loop.slice(0, -1), { x: half, z: gateZ }];
}

/** The furniture of a store as colliders (tables, showcases, counter, walls of shelves, corners). */
function addInteriorColliders(st: TenzaStoreDef, box: (x0: number, x1: number, z0: number, z1: number, top: number, tag: 'building' | 'prop') => ColliderRef, collisions: CollisionWorld) {
  const top = SIDEWALK_HEIGHT + 1.25;
  for (const t of TABLES) box(t.x - t.w / 2, t.x + t.w / 2, t.z - t.d / 2, t.z + t.d / 2, top, 'prop');
  for (const s of DISPLAY_SLOTS) {
    if (s.kind !== 'showcase') continue;
    const p = toWorld(st, s.x, s.z);
    collisions.addCircle(p.x, p.z, PLINTH_R, top, 'prop');
  }
  // the workshop: its counter and the two returns closing the staff side
  box(COUNTER.x - COUNTER.w / 2, COUNTER.x + COUNTER.w / 2, COUNTER.z - COUNTER.d / 2, COUNTER.z + COUNTER.d / 2, top, 'prop');
  for (const s of [-1, 1]) box(s * COUNTER.w / 2 - 0.15, s * COUNTER.w / 2 + 0.15, IN_BACK, COUNTER.z, top, 'prop');
  // shelves on the left wall, the fitting room, the advisor's desk
  box(-IN_X, -IN_X + 0.8, ACCESSORY_WALL.z0, CHARGER_WALL.z1, SIDEWALK_HEIGHT + 2.6, 'prop');
  box(-IN_X, FITTING.x + 0.3, FITTING.z - 1.1, FITTING.z + 1.1, SIDEWALK_HEIGHT + 2.4, 'prop');
  box(ADVISOR.x + 0.45, ADVISOR.x + 0.95, ADVISOR.z - 0.45, ADVISOR.z + 0.45, SIDEWALK_HEIGHT + 1.1, 'prop');
  // the studio's turntable, the charging corner (terminals, armchairs, low table)
  const tt = toWorld(st, STUDIO.x, STUDIO.z);
  collisions.addCircle(tt.x, tt.z, STUDIO.r + 0.05, top, 'prop');
  for (const c of CHARGE_SPOTS) box(c.x - 0.25, IN_X, c.z - 0.3, c.z + 0.3, SIDEWALK_HEIGHT + 1.9, 'prop');
  for (const z of ARMCHAIRS) box(ARMCHAIR_X - 0.45, ARMCHAIR_X + 0.45, z - 0.45, z + 0.45, SIDEWALK_HEIGHT + 1, 'prop');
  const lt = toWorld(st, ARMCHAIR_X, (ARMCHAIRS[0] + ARMCHAIRS[1]) / 2);
  collisions.addCircle(lt.x, lt.z, 0.35, SIDEWALK_HEIGHT + 0.6, 'prop');
}

const _m = new THREE.Matrix4();
const _l = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _c = new THREE.Color();
const WHITE = new THREE.Color(0xffffff);
const NIGHT_LOGO = new THREE.Color(0x7ff3ff);
const DAY_STRIP = new THREE.Color(0xf8fbff);
const NIGHT_STRIP = new THREE.Color(0xffe2b8);

/** The two leaves of a store's door where its opening puts them (they slide behind the glass). */
export function placeDoor(v: StoreVisuals, d: StoreDoor, i: number) {
  storeMatrix(d.store, _m);
  const k = d.open * d.open * (3 - 2 * d.open);
  for (let s = 0; s < 2; s++) {
    const side = s ? 1 : -1;
    _l.makeTranslation(side * (DOOR_HALF / 2 + k * (DOOR_HALF + 0.05)), 1.6, STORE_FRONT - 0.32);
    _l.premultiply(_m);
    v.leafGlass.setMatrixAt(i * 2 + s, _l);
    v.leafFrame.setMatrixAt(i * 2 + s, _l);
  }
  v.leafGlass.instanceMatrix.needsUpdate = true;
  v.leafFrame.instanceMatrix.needsUpdate = true;
  // (solid until open wide enough to walk through)
  d.gate.top = d.open > 0.55 ? -1 : SIDEWALK_HEIGHT + 3.3;
}

/** Day / night look of the stores and their giant boards (floating, turning; LEDs cycling at night). */
export function animateStoreVisuals(v: StoreVisuals, dt: number, time: number, night: number) {
  v.logoMat.color.copy(WHITE).lerp(NIGHT_LOGO, night);
  v.stripMat.color.copy(DAY_STRIP).lerp(NIGHT_STRIP, night * 0.8);
  v.floorMat.emissive.setRGB(0.07 * night, 0.07 * night, 0.075 * night);
  if (night > 0.3) v.giantLed.color.setHSL((time * 0.05) % 1, 0.9, 0.55);
  else v.giantLed.color.copy(_c.setHex(0x22d3ee));
  TENZA_STORES.forEach((st, i) => {
    const p = toWorld(st, 0, -3.3);
    _p.set(p.x, SIDEWALK_HEIGHT + STORE_H + 3.9 + Math.sin(time * 0.9 + i) * 0.35, p.z);
    _e.set(Math.sin(time * 0.6 + i) * 0.05, time * 0.22 + i * 0.7, Math.sin(time * 0.7 + i * 2) * 0.06);
    _q.setFromEuler(_e);
    _m.compose(_p, _q, _s);
    for (const im of v.giant) im.setMatrixAt(i, _m);
  });
  for (const im of v.giant) im.instanceMatrix.needsUpdate = true;
  void dt;
}
