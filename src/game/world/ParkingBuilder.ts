// The TENZA Stores' car parks (data/parking.ts), always in the world: dark
// asphalt with painted car bays, wheel stops, a zebra across the aisle and
// arrows to the way out; on the street side the hoverboard bays (cyan marks,
// a lit hoop at each board's nose, the TENZA logo on the walkway); lamps,
// trees on a planted strip at the back, the P sign with the TENZA logo at
// the corner nearest the store. Every car park is the same, turned like its
// store: their parts are merged by material (a dozen draw calls for all of
// them). The charging posts are the kerbside posts' (StationBuilder), the
// parked cars the traffic's car models (TrafficSystem: they drive off when
// their driver gets in, their collider switched off meanwhile), the boards
// left in the bays the NPCs' (PedestrianSystem).
import * as THREE from 'three';
import {
  AISLE, BOARD_BAY, BOARD_BAYS, BOARD_HOOP_HALF, BOARD_HOOP_Z, CAR_BAY, CAR_BAYS, CAR_ROW_A_Z, CAR_ROW_B_Z, LOT_HALF, LOT_LAMPS, LOT_SIGN, LOT_TREES,
  TENZA_LOTS, WALKWAY_HALF, carBayPose, lotToWorld, parkedCars, type TenzaLotDef,
} from '../../data/parking';
import { SIDEWALK_HEIGHT } from '../../data/world';
import { CAR_DIMS } from '../engine/CarModels';
import type { ColliderRef, CollisionWorld } from '../engine/CollisionSystem';
import { LOGO_W_H, Parts } from './StoreBuilder';

/** Local → world placement of a car park (its slab top is y = 0 locally). */
export function lotMatrix(lot: TenzaLotDef, out = new THREE.Matrix4()): THREE.Matrix4 {
  return out.makeRotationY((lot.dir * Math.PI) / 2).setPosition(lot.x, SIDEWALK_HEIGHT, lot.z);
}

/** The P of the sign: white on TENZA blue, rounded. */
function signTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0b5cad';
  g.beginPath();
  if (typeof g.roundRect === 'function') g.roundRect(8, 8, S - 16, S - 16, 34);
  else g.rect(8, 8, S - 16, S - 16);
  g.fill();
  g.strokeStyle = '#ffffff';
  g.lineWidth = 10;
  g.stroke();
  g.fillStyle = '#ffffff';
  g.font = 'bold 190px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('P', S / 2, S / 2 + 10);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** An arrow lying flat (pointing to local +x), `len` long. */
function arrowGeometry(len: number, w: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const hw = w / 2, head = w * 1.1;
  s.moveTo(-len / 2, -hw);
  s.lineTo(len / 2 - head, -hw);
  s.lineTo(len / 2 - head, -w);
  s.lineTo(len / 2, 0);
  s.lineTo(len / 2 - head, w);
  s.lineTo(len / 2 - head, hw);
  s.lineTo(-len / 2, hw);
  s.closePath();
  // (shape in x / y → flat on the ground in x / z)
  return new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2);
}

export interface ParkingVisuals {
  group: THREE.Group;
  /** Lit heads of the lamps (the dynamic light pool). */
  lampHeads: THREE.Vector3[];
  /** A parked car's collider on or off (it drove off, or another one parked there). */
  setCarSolid: (lotId: string, bay: number, solid: boolean) => void;
}

export function buildParkings(scene: THREE.Scene, collisions: CollisionWorld, opts: { shadows: boolean; logoTex: THREE.Texture }): ParkingVisuals {
  const group = new THREE.Group();
  group.name = 'tenza-car-parks';
  scene.add(group);

  // --- Materials ------------------------------------------------------------------------------
  const off = (n: number) => ({ polygonOffset: true, polygonOffsetFactor: -n, polygonOffsetUnits: -n });
  const asphaltMat = new THREE.MeshStandardMaterial({ color: 0x2a2e35, roughness: 0.93, ...off(1) });
  const boardZoneMat = new THREE.MeshStandardMaterial({ color: 0x1f2a3d, roughness: 0.85, ...off(1) });
  const pavingMat = new THREE.MeshStandardMaterial({ color: 0xd9dde3, roughness: 0.75, ...off(1) });
  const paintMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.7, ...off(2) });
  const yellowMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.7, ...off(2) });
  const ledMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, toneMapped: false, ...off(2) });
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xb6bcc6, roughness: 0.9 });
  const alumMat = new THREE.MeshStandardMaterial({ color: 0xc9cdd3, metalness: 0.85, roughness: 0.35 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.6, roughness: 0.4 });
  const lensMat = new THREE.MeshBasicMaterial({ color: 0xfff1d6, toneMapped: false });
  const grassMat = new THREE.MeshStandardMaterial({ color: 0x3f8a46, roughness: 0.9, ...off(1) });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5b3a1e, roughness: 0.9 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x2f7a3a, roughness: 0.85 });
  const signMat = new THREE.MeshBasicMaterial({ map: signTexture(), toneMapped: false });
  const logoMat = new THREE.MeshBasicMaterial({ map: opts.logoTex, transparent: true, depthWrite: false, toneMapped: false });
  const logoFloorMat = new THREE.MeshBasicMaterial({ map: opts.logoTex, transparent: true, depthWrite: false, toneMapped: false, ...off(4) });

  const parts = new Parts();
  const m = new THREE.Matrix4();
  const lampHeads: THREE.Vector3[] = [];
  const carColliders = new Map<string, { ref: ColliderRef; top: number }>();
  const lineY = 0.014;

  for (const lot of TENZA_LOTS) {
    parts.setMatrix(lotMatrix(lot, m));

    // Ground: asphalt, the hoverboard area (dark blue), the walkway (paving), the planted strip at the back
    const front = BOARD_BAY.z - BOARD_BAY.l / 2 - 0.6; // where the hoverboard area starts
    parts.flat(asphaltMat, LOT_HALF * 2, front + LOT_HALF, 0, 0.006, (front - LOT_HALF) / 2);
    for (const s of [-1, 1]) {
      const x0 = WALKWAY_HALF, x1 = LOT_HALF;
      parts.flat(boardZoneMat, x1 - x0, LOT_HALF - front, (s * (x0 + x1)) / 2, 0.006, (front + LOT_HALF) / 2);
    }
    parts.flat(pavingMat, WALKWAY_HALF * 2, LOT_HALF - front, 0, 0.006, (front + LOT_HALF) / 2);
    const back = CAR_ROW_B_Z - CAR_BAY.l / 2 - 0.5;
    parts.flat(grassMat, LOT_HALF * 2, back + LOT_HALF, 0, 0.02, (back - LOT_HALF) / 2);
    parts.box(concreteMat, LOT_HALF * 2, 0.14, 0.18, 0, 0.07, back);
    // the way out for the cars (the aisle's end, across the pavement to the street)
    parts.flat(asphaltMat, 4.2, AISLE.z1 - AISLE.z0, LOT_HALF + 2.1, 0.008, (AISLE.z0 + AISLE.z1) / 2);

    // Car bays: separating lines, the back line of each row, wheel stops
    const rowA0 = CAR_ROW_A_Z - CAR_BAY.l / 2, rowA1 = CAR_ROW_A_Z + CAR_BAY.l / 2;
    const rowB0 = CAR_ROW_B_Z - CAR_BAY.l / 2, rowB1 = CAR_ROW_B_Z + CAR_BAY.l / 2;
    for (let k = 0; k <= 10; k++) {
      const x = -13 + k * CAR_BAY.w;
      if (k !== 5) parts.flat(paintMat, 0.1, CAR_BAY.l, x, lineY, CAR_ROW_A_Z);
      parts.flat(paintMat, 0.1, CAR_BAY.l, x, lineY, CAR_ROW_B_Z);
    }
    for (const s of [-1, 1]) parts.flat(paintMat, 13 - 2.6, 0.1, s * (2.6 + 13) / 2, lineY, rowA1);
    parts.flat(paintMat, 26, 0.1, 0, lineY, rowB0);
    for (const b of CAR_BAYS) parts.box(concreteMat, 1.6, 0.13, 0.22, b.x, 0.065, b.h === 0 ? rowA1 - 0.4 : rowB0 + 0.4);
    // edges of the aisle (yellow), the zebra across it on the walkway, arrows to the way out
    for (const z of [rowA0 - 0.06, rowB1 + 0.06]) for (const s of [-1, 1]) parts.flat(yellowMat, 13 - WALKWAY_HALF, 0.08, s * (13 + WALKWAY_HALF) / 2, lineY, z);
    for (let z = rowB1 + 0.45; z < rowA0 - 0.2; z += 0.9) parts.flat(paintMat, WALKWAY_HALF * 2, 0.45, 0, lineY, z);
    for (const x of [-8.5, 7]) parts.add(paintMat, arrowGeometry(2.6, 0.32).translate(x, lineY, AISLE.z));

    // Hoverboard bays: cyan marks between the boards, a lit hoop at each nose, the logo on the walkway
    for (const s of [-1, 1]) for (let k = 0; k <= 7; k++) parts.flat(ledMat, 0.05, BOARD_BAY.l - 0.2, s * (2.6 + k * BOARD_BAY.w), lineY + 0.002, BOARD_BAY.z);
    for (const b of BOARD_BAYS) {
      for (const s of [-1, 1]) parts.cyl(alumMat, 0.035, 0.035, 0.62, b.x + s * BOARD_HOOP_HALF, 0.31, BOARD_HOOP_Z, 8);
      parts.box(alumMat, BOARD_HOOP_HALF * 2 + 0.07, 0.06, 0.06, b.x, 0.62, BOARD_HOOP_Z);
      parts.box(ledMat, BOARD_HOOP_HALF * 2, 0.02, 0.07, b.x, 0.66, BOARD_HOOP_Z);
    }
    parts.flat(logoFloorMat, 2.6, 2.6 / LOGO_W_H, 0, 0.02, BOARD_BAY.z);

    // Lamps: a pole with two heads over the bays
    for (const l of LOT_LAMPS) {
      parts.cyl(darkMat, 0.09, 0.12, 6.2, l.x, 3.1, l.z, 10);
      parts.box(darkMat, 2.6, 0.1, 0.14, l.x, 6.15, l.z);
      for (const s of [-1, 1]) {
        parts.box(darkMat, 0.6, 0.14, 0.32, l.x + s * 1.2, 6.08, l.z);
        parts.box(lensMat, 0.5, 0.03, 0.24, l.x + s * 1.2, 5.995, l.z);
        const w = lotToWorld(lot, l.x + s * 1.2, l.z);
        lampHeads.push(new THREE.Vector3(w.x, SIDEWALK_HEIGHT + 5.9, w.z));
      }
      const w = lotToWorld(lot, l.x, l.z);
      collisions.addCircle(w.x, w.z, 0.16, SIDEWALK_HEIGHT + 6.3, 'pole');
    }
    // Trees on the planted strip
    for (const t of LOT_TREES) {
      parts.cyl(trunkMat, 0.11, 0.15, 2.0, t.x, 1.0, t.z, 8);
      parts.add(leafMat, new THREE.IcosahedronGeometry(1.35, 1).translate(t.x, 3.0, t.z));
      const w = lotToWorld(lot, t.x, t.z);
      collisions.addCircle(w.x, w.z, 0.35, SIDEWALK_HEIGHT + 3, 'tree');
    }
    // The P sign and the TENZA logo under it (both faces)
    parts.cyl(darkMat, 0.08, 0.08, 4.6, LOT_SIGN.x, 2.3, LOT_SIGN.z, 10);
    parts.box(darkMat, 1.62, 2.4, 0.14, LOT_SIGN.x, 4.25, LOT_SIGN.z);
    for (const f of [1, -1]) {
      const z = LOT_SIGN.z + f * 0.075;
      parts.quad(signMat, 1.4, 1.4, LOT_SIGN.x, 4.75, z, f > 0 ? 0 : Math.PI);
      parts.quad(logoMat, 1.4, 1.4 / LOGO_W_H, LOT_SIGN.x, 3.55, z + f * 0.002, f > 0 ? 0 : Math.PI);
    }
    const sw = lotToWorld(lot, LOT_SIGN.x, LOT_SIGN.z);
    collisions.addCircle(sw.x, sw.z, 0.14, SIDEWALK_HEIGHT + 5.5, 'pole');
    // Hoops: no riding through them
    for (const b of BOARD_BAYS) {
      for (const s of [-1, 1]) {
        const w = lotToWorld(lot, b.x + s * BOARD_HOOP_HALF, BOARD_HOOP_Z);
        collisions.addCircle(w.x, w.z, 0.05, SIDEWALK_HEIGHT + 0.7, 'prop');
      }
    }
    // The parked cars (drawn by the traffic): solid
    for (const c of parkedCars(lot)) {
      const pose = carBayPose(lot, c.bay);
      const d = CAR_DIMS[c.type];
      const alongX = Math.abs(Math.sin(pose.heading)) > 0.5;
      const hx = (alongX ? d.l : d.w) / 2, hz = (alongX ? d.w : d.l) / 2;
      const ref = collisions.addBox(pose.x - hx, pose.x + hx, pose.z - hz, pose.z + hz, SIDEWALK_HEIGHT + d.h, 'prop');
      carColliders.set(`${lot.id}:${c.bay}`, { ref, top: ref.top });
    }
  }
  const order = new Map<THREE.Material, number>([[logoFloorMat, 1], [logoMat, 4]]);
  parts.emit(group, { shadows: opts.shadows, order });
  const setCarSolid = (lotId: string, bay: number, solid: boolean) => {
    const c = carColliders.get(`${lotId}:${bay}`);
    // (a collider whose top is below the ground lets everything through)
    if (c) c.ref.top = solid ? c.top : -1;
  };
  return { group, lampHeads, setCarSolid };
}
