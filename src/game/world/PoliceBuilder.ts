// TENZA Police in 3D (src/data/police.ts, src/data/radars.ts): each station a
// white building with a dark blue band, tall windows, its lit « POLICE » sign
// and a blue lamp by the doors, the patrol cars' bays marked in front (the cars
// themselves are drawn by the traffic); and the speed radars along the roads:
// a grey box on a post, its two lenses towards the traffic, and their flash.
import * as THREE from 'three';
import { CollisionWorld, type ColliderTag } from '../engine/CollisionSystem';
import { Buf, rgb } from './HighwayBuilder';
import { createPoliceSignTexture } from './textures';
import { composeMatrix, makeInstanced } from './geometry';
import { POLICE_STATIONS, policeCars, policePlan, policeWorld, type PoliceStation } from '../../data/police';
import { RADARS, type Radar } from '../../data/radars';

const SLAB = 0.3;
const C = {
  court: rgb(0xaab4c0), path: rgb(0xe2e8f0), wall: rgb(0xf1f5f9), band: rgb(0x1e3a8a), glass: rgb(0x334e74), frame: rgb(0x0f172a),
  roof: rgb(0x475569), door: rgb(0x7dd3fc), line: rgb(0xf8fafc), step: rgb(0xcbd5e1), pole: rgb(0x94a3b8), hedge: rgb(0x2f7d46), planter: rgb(0x78716c),
};

export interface PoliceVisuals {
  group: THREE.Group;
  /** Shows the stations within `far` of a point. */
  update(x: number, z: number, far: number): void;
  /** The radar that flashes now (since `t` s), or null. */
  flash(f: { radar: Radar; t: number } | null): void;
}

function buildStation(st: PoliceStation, collisions: CollisionWorld, shadows: boolean, mat: THREE.Material, signMat: THREE.Material, blue: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  g.position.set(st.x, 0, st.z);
  const P = policePlan(st), ry = st.facing, b = new Buf(st.x, st.z);
  // (a box in the station's own frame)
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, c: [number, number, number], top = c) => {
    const p = policeWorld(st, x, z);
    b.box(p.x, y, p.z, w, h, d, ry, c, top);
  };
  const solid = (x0: number, x1: number, z0: number, z1: number, top: number, tag: ColliderTag) => {
    const a = policeWorld(st, x0, z0), q = policeWorld(st, x1, z1);
    collisions.addBox(Math.min(a.x, q.x), Math.max(a.x, q.x), Math.min(a.z, q.z), Math.max(a.z, q.z), top, tag);
  };
  const w = P.x1 - P.x0, d = P.z1 - P.z0, cz = (P.z0 + P.z1) / 2, front = P.z1, full = P.half;
  // the forecourt, the path to the doors, the bays
  box(0, SLAB, 0, full * 2, 0.02, full * 2, C.court);
  box(0, SLAB + 0.021, (front + full) / 2, st.small ? 3 : 5, 0.01, full - front, C.path);
  for (const bx of P.bays) for (const s of [-1, 1]) box(bx + s * 1.5, SLAB + 0.021, P.bayZ, 0.12, 0.01, 5.6, C.line);
  // the building, a blue band under the roof's rim, a plinth
  box(0, SLAB, cz, w, P.h, d, C.wall, C.roof);
  box(0, SLAB + P.h - 1, cz, w + 0.16, 0.8, d + 0.16, C.band);
  box(0, SLAB + P.h, cz, w + 0.3, 0.35, d + 0.3, C.frame, C.roof);
  box(0, SLAB, cz, w + 0.1, 0.5, d + 0.1, C.frame);
  solid(P.x0, P.x1, P.z0, P.z1, SLAB + P.h, 'building');
  // the windows: tall ones each side of the doors, a row for each upper floor, the back and the sides
  const floors = st.small ? 1 : 2, fh = (P.h - 1.2) / floors;
  for (let f = 0; f < floors; f++) {
    const y = SLAB + 0.9 + f * fh, h = fh * 0.55;
    for (let x = P.x0 + 1.5; x <= P.x1 - 1.4; x += 2.3) {
      if (f > 0 || Math.abs(x) > 2.4) box(x, y, front + 0.04, 1.3, h, 0.1, C.glass);
      box(x, y, P.z0 - 0.04, 1.3, h, 0.1, C.glass);
    }
    for (const s of [-1, 1]) for (let z = P.z0 + 1.6; z <= front - 1.4; z += 2.6) box(s < 0 ? P.x0 - 0.04 : P.x1 + 0.04, y, z, 0.1, h, 1.4, C.glass);
  }
  // the doors: glass, their frame, a canopy, two steps of light paving
  box(0, SLAB, front + 0.06, 2.8, 2.5, 0.12, C.door);
  box(0, SLAB, front + 0.13, 0.08, 2.5, 0.06, C.frame);
  box(0, SLAB + 2.5, front + 0.1, 3.1, 0.2, 0.2, C.frame);
  box(0, SLAB + 2.95, front + 1, 4.4, 0.22, 2, C.band);
  box(0, SLAB + 0.02, front + 0.9, 3.6, 0.03, 1.6, C.step);
  // a planter each side of the path, and the flag pole
  const px = st.small ? 2.9 : 4.6;
  for (const s of [-1, 1]) {
    box(s * px, SLAB, front + 1.7, 2, 0.5, 0.9, C.planter);
    box(s * px, SLAB + 0.5, front + 1.7, 1.7, 0.5, 0.65, C.hedge);
    solid(s * px - 1, s * px + 1, front + 1.25, front + 2.15, SLAB + 1, 'prop');
  }
  if (!st.small) {
    const pole = policeWorld(st, -3.4, full - 2);
    box(-3.4, SLAB, full - 2, 0.12, 7, 0.12, C.pole);
    box(-2.4, SLAB + 5.8, full - 2, 1.9, 1.1, 0.04, C.band);
    collisions.addCircle(pole.x, pole.z, 0.15, SLAB + 7, 'pole');
  }
  // (the patrol cars parked: solid)
  const along = Math.abs(Math.cos(ry)) > 0.5;
  for (const c of policeCars(st)) {
    const hx = along ? 1 : 2.4, hz = along ? 2.4 : 1;
    collisions.addBox(c.x - hx, c.x + hx, c.z - hz, c.z + hz, SLAB + 1.5, 'prop');
  }
  const mesh = b.mesh(mat, shadows);
  if (mesh) g.add(mesh);
  // (lit: the sign over the doors, a blue lamp each side of them)
  const at = (o: THREE.Object3D, x: number, y: number, z: number) => {
    const p = policeWorld(st, x, z);
    o.position.set(p.x - st.x, y, p.z - st.z);
    o.rotation.y = ry;
    g.add(o);
  };
  const sw = st.small ? 4.6 : 8.4;
  at(new THREE.Mesh(new THREE.PlaneGeometry(sw, sw * 0.219), signMat), 0, SLAB + (st.small ? 3.95 : 4.35), front + 0.13);
  for (const s of [-1, 1]) at(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.42, 0.3), blue), s * 2.05, SLAB + 2.2, front + 0.22);
  return g;
}

export function buildPolice(scene: THREE.Scene, collisions: CollisionWorld, opts: { shadows: boolean }): PoliceVisuals {
  const group = new THREE.Group();
  group.name = 'police';
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.05 });
  const signMat = new THREE.MeshBasicMaterial({ map: createPoliceSignTexture(), toneMapped: false });
  const blue = new THREE.MeshBasicMaterial({ color: 0x3b82f6, toneMapped: false });
  const sites = POLICE_STATIONS.map((st) => {
    const g = buildStation(st, collisions, opts.shadows, mat, signMat, blue);
    group.add(g);
    return { st, g };
  });

  // --- The radars: instanced (their front, +z, towards the traffic that comes) ---------------------------
  const grey = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.55, metalness: 0.35 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x0b1220, roughness: 0.15, metalness: 0.6 });
  const yellow = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
  const face = (r: Radar) => {
    // (a little turned towards the road, which is on its left hand seen from the traffic: +x of its front)
    const h = r.heading + Math.PI + 0.32;
    return composeMatrix(r.x, r.y, r.z, h, 1, 1, 1);
  };
  const matrices = RADARS.map(face);
  const parts: [THREE.BufferGeometry, THREE.Material][] = [
    [new THREE.CylinderGeometry(0.07, 0.09, 2.3, 6, 1, true).translate(0, 1.15, 0), grey],
    [new THREE.BoxGeometry(0.62, 0.95, 0.46).translate(0, 2.65, 0), grey],
    [new THREE.BoxGeometry(0.44, 0.24, 0.04).translate(0, 2.88, 0.235), dark],
    [new THREE.BoxGeometry(0.44, 0.24, 0.04).translate(0, 2.52, 0.235), dark],
    [new THREE.BoxGeometry(0.64, 0.07, 0.48).translate(0, 2.27, 0), yellow],
  ];
  for (const [geo, m] of parts) {
    const inst = makeInstanced(geo, m, matrices, undefined, { castShadow: false });
    if (inst) group.add(inst);
  }
  for (const r of RADARS) collisions.addCircle(r.x, r.z, 0.16, r.y + 3.1, 'pole');
  // the flash: one light plate moved to the radar that fires
  const flashMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  const halo = new THREE.Mesh(new THREE.CircleGeometry(2.4, 20), flashMat);
  halo.visible = false;
  group.add(halo);
  scene.add(group);

  return {
    group,
    update(x, z, far) {
      for (const s of sites) s.g.visible = Math.abs(s.st.x - x) < far && Math.abs(s.st.z - z) < far;
    },
    flash(flash) {
      halo.visible = flash !== null && flash.t < 0.45;
      if (flash && halo.visible) {
        const { radar: r, t } = flash, h = r.heading + Math.PI + 0.32;
        halo.position.set(r.x + Math.sin(h) * 0.3, r.y + 2.7, r.z + Math.cos(h) * 0.3);
        halo.rotation.y = h;
        // (two bursts)
        const k = t < 0.12 ? 1 - t / 0.12 : t > 0.2 && t < 0.4 ? 1 - (t - 0.2) / 0.2 : 0;
        flashMat.opacity = k;
        halo.scale.setScalar(0.5 + k);
      }
    },
  };
}
