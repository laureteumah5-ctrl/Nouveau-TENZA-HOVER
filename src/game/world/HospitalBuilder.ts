// Hôpital TENZA in 3D (src/data/hospital.ts): a white four-storey building
// at the back of its block, bands of blue glass on each floor, a red cross
// lit on the front and on the roof, the entrance under a canopy (sliding
// glass doors, the « URGENCES » sign), the forecourt with planters, benches
// and an ambulance bay marked on the ground.
import * as THREE from 'three';
import { CollisionWorld } from '../engine/CollisionSystem';
import { Buf, rgb } from './HighwayBuilder';
import { createLabelTexture } from './textures';
import { CITY_HOSPITAL, HOSPITAL_BUILDING } from '../../data/hospital';

const SLAB = 0.3;
const C = {
  court: rgb(0xcbd5e1), path: rgb(0xe2e8f0), wall: rgb(0xf8fafc), band: rgb(0x94a3b8), glass: rgb(0x38bdf8),
  frame: rgb(0x334155), roof: rgb(0x64748b), canopy: rgb(0xe2e8f0), pillar: rgb(0xcbd5e1), red: rgb(0xef4444),
  planter: rgb(0x78716c), leaf: rgb(0x22c55e), bench: rgb(0x92400e), line: rgb(0xfacc15), door: rgb(0x7dd3fc),
};

/** A red cross (two crossed bars) standing on a face: centre, size, which way it faces. */
function cross(b: Buf, x: number, y: number, z: number, size: number, depth: number, color: [number, number, number]) {
  const t = size / 3;
  b.box(x, y - size / 2, z, t, size, depth, 0, color);
  b.box(x, y - t / 2, z, size, t, depth, 0, color);
}

export function buildHospital(scene: THREE.Scene, collisions: CollisionWorld, opts: { shadows: boolean }): THREE.Group {
  const group = new THREE.Group();
  group.name = 'hospital';
  const b = new Buf(0, 0);
  const { x, z } = CITY_HOSPITAL;
  const H = HOSPITAL_BUILDING;
  // the forecourt: light paving, a path to the doors, the ambulance bay (yellow frame)
  b.box(x, SLAB, z, 34, 0.02, 34, 0, C.court);
  b.box(x, SLAB + 0.021, z + 9.5, 6, 0.01, 17, 0, C.path);
  const bay = { x: x - 11, z: z + 9, w: 6, d: 11 };
  for (const sx of [-1, 1]) b.box(bay.x + sx * bay.w / 2, SLAB + 0.025, bay.z, 0.18, 0.01, bay.d, 0, C.line);
  for (const sz of [-1, 1]) b.box(bay.x, SLAB + 0.025, bay.z + sz * bay.d / 2, bay.w, 0.01, 0.18, 0, C.line);
  // the building: white walls, a band of blue glass on each floor, a grey roof with its rim
  const hx = x + (H.x0 + H.x1) / 2, hz = z + (H.z0 + H.z1) / 2, hw = H.x1 - H.x0, hd = H.z1 - H.z0;
  b.box(hx, SLAB, hz, hw, H.h, hd, 0, C.wall, C.roof);
  b.box(hx, SLAB + H.h, hz, hw + 0.3, 0.5, hd + 0.3, 0, C.band, C.band);
  collisions.addBox(x + H.x0, x + H.x1, z + H.z0, z + H.z1, SLAB + H.h, 'building');
  const floors = 4, fh = H.h / floors;
  for (let f = 0; f < floors; f++) {
    const y = SLAB + f * fh + fh * 0.32;
    // front (ground floor: either side of the entrance) and back
    if (f === 0) {
      for (const sx of [-1, 1]) b.box(hx + sx * 10, y, z + H.z1 + 0.04, 10, fh * 0.45, 0.08, 0, C.glass);
    } else b.box(hx, y, z + H.z1 + 0.04, hw - 2, fh * 0.45, 0.08, 0, C.glass);
    b.box(hx, y, z + H.z0 - 0.04, hw - 2, fh * 0.45, 0.08, 0, C.glass);
    // the sides
    for (const sx of [-1, 1]) b.box(x + (sx < 0 ? H.x0 - 0.04 : H.x1 + 0.04), y, hz, 0.08, fh * 0.45, hd - 2, 0, C.glass);
    // window frames (vertical mullions on the front)
    if (f > 0) for (let k = -14; k <= 14; k += 3.5) b.box(hx + k, y, z + H.z1 + 0.1, 0.12, fh * 0.45, 0.06, 0, C.frame);
  }
  // the entrance: sliding glass doors, a canopy on two pillars
  const fz = z + H.z1;
  b.box(x, SLAB, fz + 0.06, 5, 2.8, 0.1, 0, C.door);
  b.box(x, SLAB, fz + 0.12, 0.08, 2.8, 0.06, 0, C.frame);
  b.box(x, SLAB + 2.8, fz + 0.1, 5.4, 0.25, 0.2, 0, C.frame);
  b.box(x, SLAB + 3.6, fz + 3, 9, 0.35, 6, 0, C.canopy, C.band);
  for (const sx of [-1, 1]) {
    b.box(x + sx * 4, SLAB, fz + 5.5, 0.35, 3.6, 0.35, 0, C.pillar);
    collisions.addCircle(x + sx * 4, fz + 5.5, 0.25, SLAB + 3.6, 'pole');
  }
  // planters with shrubs and benches either side of the path
  for (const sx of [-1, 1]) {
    for (const pz of [6.5, 13]) {
      const px = x + sx * 6.5, wz = z + pz;
      b.box(px, SLAB, wz, 2.4, 0.6, 1.4, 0, C.planter);
      b.box(px, SLAB + 0.6, wz, 2, 0.7, 1, 0, C.leaf);
      collisions.addBox(px - 1.2, px + 1.2, wz - 0.7, wz + 0.7, SLAB + 1.2, 'prop');
    }
    const bx2 = x + sx * 9.5, bz2 = z + 10;
    b.box(bx2, SLAB + 0.42, bz2, 0.5, 0.08, 2.2, 0, C.bench);
    for (const k of [-0.9, 0.9]) b.box(bx2, SLAB, bz2 + k, 0.4, 0.42, 0.08, 0, C.frame);
  }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.05 });
  const mesh = b.mesh(mat, opts.shadows);
  if (mesh) group.add(mesh);
  // the lit signs: the name over the entrance, « URGENCES » on the canopy
  const name = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 2.2),
    new THREE.MeshBasicMaterial({ map: createLabelTexture('HÔPITAL TENZA', 'Urgences 24 h · Soins', '#ef4444', 900, 140), toneMapped: false }),
  );
  name.position.set(x + 4, SLAB + H.h - 2, fz + 0.12);
  group.add(name);
  const er = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 0.9),
    new THREE.MeshBasicMaterial({ map: createLabelTexture('URGENCES', '', '#ef4444', 600, 90), toneMapped: false }),
  );
  er.position.set(x, SLAB + 3.6 + 0.18, fz + 6.02);
  group.add(er);
  // red crosses, lit: on the front (left of the name), standing on the roof
  const lit = new Buf(0, 0);
  cross(lit, x - 9, SLAB + H.h - 2, fz + 0.1, 3.2, 0.25, C.red);
  cross(lit, x, SLAB + H.h + 2.7, z - 8, 4, 0.5, C.red);
  const lm = lit.mesh(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
  if (lm) group.add(lm);
  scene.add(group);
  return group;
}
