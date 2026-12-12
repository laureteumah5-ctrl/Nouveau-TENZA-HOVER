// The snowplow depot in 3D (src/data/plowDepot.ts): the yard's concrete, the
// garage hall at the back (brick-red walls, a grey roof, three roll-up doors
// onto the yard with their amber lamps), its lit sign, the salt dome, a heap
// of ploughed snow, striped bollards at the gate. The snowplows waiting in
// the yard are drawn by SnowPlowFleet (parked).
import * as THREE from 'three';
import { CollisionWorld } from '../engine/CollisionSystem';
import { Buf, rgb } from './HighwayBuilder';
import { createLabelTexture } from './textures';
import { PLOW_DEPOT, PLOW_DEPOT_DOME, PLOW_DEPOT_GATE, PLOW_DEPOT_HALL } from '../../data/plowDepot';

const SLAB = 0.3;
const C = {
  apron: rgb(0x9ca3af), line: rgb(0xfacc15), wall: rgb(0x9a3412), trim: rgb(0x1f2937), roof: rgb(0x475569),
  door: rgb(0xcbd5e1), slat: rgb(0x94a3b8), lamp: rgb(0xf59e0b), bollard: rgb(0xf97316), stripe: rgb(0xf8fafc),
  salt: rgb(0xd6c7a1), snow: rgb(0xf1f5f9),
};

/** The depot, and the material of its yard and roofs (the snow lies on it). */
export function buildPlowDepot(scene: THREE.Scene, collisions: CollisionWorld, opts: { shadows: boolean }): { group: THREE.Group; ground: THREE.MeshStandardMaterial } {
  const group = new THREE.Group();
  group.name = 'plow-depot';
  const b = new Buf(0, 0);
  const { x, z } = PLOW_DEPOT;
  const H = PLOW_DEPOT_HALL;
  // the yard: concrete, the yellow lines of the three bays
  b.box(x, SLAB, z, 34, 0.02, 34, 0, C.apron);
  for (const lx of [-13.5, -4.5, 4.5, 13.5]) b.box(x + lx, SLAB + 0.025, z + 3, 0.15, 0.01, 11, 0, C.line);
  // the hall: walls, the dark band along the top, the roof
  const hx = x + (H.x0 + H.x1) / 2, hz = z + (H.z0 + H.z1) / 2, hw = H.x1 - H.x0, hd = H.z1 - H.z0;
  b.box(hx, SLAB, hz, hw, H.h, hd, 0, C.wall, C.roof);
  b.box(hx, SLAB + H.h - 0.6, hz, hw + 0.1, 0.6, hd + 0.1, 0, C.trim, C.roof);
  collisions.addBox(x + H.x0, x + H.x1, z + H.z0, z + H.z1, SLAB + H.h, 'building');
  // three roll-up doors onto the yard (slats), an amber lamp over each
  for (const dx of [-9, 0, 9]) {
    const fz = z + H.z1 + 0.06;
    b.box(x + dx, SLAB, fz, 6.4, 5.2, 0.1, 0, C.door);
    for (let k = 1; k < 9; k++) b.box(x + dx, SLAB + k * 0.58, fz + 0.04, 6.4, 0.05, 0.04, 0, C.slat);
    b.box(x + dx, SLAB + 5.5, fz + 0.15, 0.5, 0.25, 0.3, 0, C.lamp);
  }
  // the salt dome and a heap of ploughed snow
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(PLOW_DEPOT_DOME.r, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0xb8a77f, roughness: 0.9 }),
  );
  dome.position.set(PLOW_DEPOT_DOME.x, SLAB, PLOW_DEPOT_DOME.z);
  dome.scale.y = 0.85;
  group.add(dome);
  b.box(PLOW_DEPOT_DOME.x, SLAB, PLOW_DEPOT_DOME.z, PLOW_DEPOT_DOME.r * 2.1, 0.4, PLOW_DEPOT_DOME.r * 2.1, 0, C.salt);
  collisions.addCircle(PLOW_DEPOT_DOME.x, PLOW_DEPOT_DOME.z, PLOW_DEPOT_DOME.r, SLAB + PLOW_DEPOT_DOME.r, 'building');
  const heap = new THREE.Mesh(new THREE.SphereGeometry(3, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.95 }));
  heap.position.set(x - 13.5, SLAB, z + 12.5);
  heap.scale.set(1.1, 0.6, 0.9);
  group.add(heap);
  collisions.addCircle(x - 13.5, z + 12.5, 2.8, SLAB + 1.8, 'prop');
  // striped bollards either side of the gate
  for (const sx of [-1, 1]) {
    const px = PLOW_DEPOT_GATE.x + sx * 15, pz = PLOW_DEPOT_GATE.z - 0.8;
    b.box(px, SLAB, pz, 0.35, 1.1, 0.35, 0, C.bollard);
    b.box(px, SLAB + 0.55, pz, 0.37, 0.18, 0.37, 0, C.stripe);
    collisions.addCircle(px, pz, 0.25, SLAB + 1.1, 'pole');
  }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
  const mesh = b.mesh(mat, opts.shadows);
  if (mesh) group.add(mesh);
  // the sign over the doors (lit)
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 2.2),
    new THREE.MeshBasicMaterial({ map: createLabelTexture('CENTRE DE DÉNEIGEMENT', 'Ville TENZA · Travaux publics', '#f97316', 900, 130), toneMapped: false }),
  );
  sign.position.set(x, SLAB + H.h - 0.1 + 1.1, z + H.z1 + 0.12);
  group.add(sign);
  scene.add(group);
  return { group, ground: mat };
}
