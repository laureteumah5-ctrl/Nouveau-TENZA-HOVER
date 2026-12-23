// The self-service wash stations in 3D, the city's and the Quartier des
// Cèdres' (src/data/cityWash.ts; a site is drawn from near only): on each site a
// concrete apron, a long white canopy on posts over three bays (a dark floor
// with its drain grid, blue lines), the pressure washers between the bays,
// the lit TENZA LAVAGE sign along the canopy's front, a price board; the
// spray in a bay while someone washes there.
import * as THREE from 'three';
import { CollisionWorld } from '../engine/CollisionSystem';
import { Buf, rgb } from './HighwayBuilder';
import { createLabelTexture } from './textures';
import { createWashSpray, type WashSpray } from './WashSpray';
import {
  CITY_WASH_BAY_D, CITY_WASH_BAY_W, CITY_WASH_BAY_Z, CITY_WASH_BAYS, CITY_WASH_ROOF, CITY_WASH_SITES, RES_WASH_SITES, SELF_WASH_STATIONS, cityWashPosts, cityWashers,
} from '../../data/cityWash';
import { WASH_PRICE } from '../../data/mountain';
import { RES_WASH_KERB_Z, RES_WASH_OUT_X } from '../../data/washDrive';
import { GAS_RAMP } from '../../data/gasStations';

const SLAB = 0.3;
const C = {
  apron: rgb(0xb9bec6), floor: rgb(0x30353d), drain: rgb(0x1b1f25), line: rgb(0x38bdf8), post: rgb(0xe5e7eb),
  roof: rgb(0xf8fafc), roofEdge: rgb(0x1e3a8a), washer: rgb(0x1e3a8a), washerTop: rgb(0xfacc15), hose: rgb(0x111827), bin: rgb(0x64748b),
};

export interface CityWashVisuals {
  group: THREE.Group;
  /** Spray in the bays being used (their ids). */
  animate(time: number, washing: Set<string>): void;
  /** Shows the sites within `far` of a point. */
  update(x: number, z: number, far: number): void;
}

export function buildCityWashes(scene: THREE.Scene, collisions: CollisionWorld, opts: { shadows: boolean }): CityWashVisuals {
  const group = new THREE.Group();
  group.name = 'city-washes';
  const signTex = createLabelTexture('TENZA LAVAGE', `Self-service · ${WASH_PRICE} $ · 3 pistes`, '#38bdf8', 900, 150);
  const signMat = new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false });
  const priceTex = createLabelTexture(`${WASH_PRICE} $`, 'Lavage haute pression', '#facc15', 320, 160);
  const priceMat = new THREE.MeshBasicMaterial({ map: priceTex, toneMapped: false });
  const sprays = new Map<string, WashSpray>();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
  const sites: { x: number; z: number; g: THREE.Group }[] = [];

  for (const site of [...CITY_WASH_SITES, ...RES_WASH_SITES]) {
    const { x, z } = site;
    // (its own group and buffer, round its centre: exact far from the origin, culled alone)
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const b = new Buf(x, z);
    // the apron (concrete) and, under the canopy, the dark bays with their drain grids and lines
    b.box(x, SLAB, z, 34, 0.02, 34, 0, C.apron);
    for (const bx of CITY_WASH_BAYS) {
      b.box(x + bx, SLAB + 0.02, z + CITY_WASH_BAY_Z, CITY_WASH_BAY_W, 0.01, CITY_WASH_BAY_D, 0, C.floor);
      b.box(x + bx, SLAB + 0.035, z + CITY_WASH_BAY_Z, 0.8, 0.01, CITY_WASH_BAY_D - 2, 0, C.drain);
    }
    for (const lx of [-8.4, -2.8, 2.8, 8.4]) b.box(x + lx, SLAB + 0.035, z + CITY_WASH_BAY_Z, 0.12, 0.01, CITY_WASH_BAY_D, 0, C.line);
    // the dropped kerbs the cars drive over: into the bays, and out (at the back in the city, beside the canopy in the district)
    const ramp = (x0: number, x1: number, edge: number, side: 1 | -1) => {
      const z0 = z + side * edge, z1 = z + side * (edge + GAS_RAMP), y = SLAB + 0.02;
      b.quad([x + x0, y, z0], [x + x1, y, z0], [x + x1, 0.02, z1], [x + x0, 0.02, z1], C.apron);
    };
    const inRes = RES_WASH_SITES.includes(site);
    ramp(-8.4, 8.4, inRes ? RES_WASH_KERB_Z : 18, 1);
    if (inRes) ramp(RES_WASH_OUT_X - 1.9, RES_WASH_OUT_X + 1.9, RES_WASH_KERB_Z, 1);
    else ramp(-8.4, 8.4, 18, -1);
    // the canopy: posts, the roof, its blue fascia
    for (const p of cityWashPosts(site)) {
      b.box(p.x, SLAB, p.z, 0.24, CITY_WASH_ROOF.h, 0.24, 0, C.post);
      collisions.addCircle(p.x, p.z, 0.2, SLAB + CITY_WASH_ROOF.h, 'pole');
    }
    const rz = (CITY_WASH_ROOF.z0 + CITY_WASH_ROOF.z1) / 2, rd = CITY_WASH_ROOF.z1 - CITY_WASH_ROOF.z0;
    b.box(x, SLAB + CITY_WASH_ROOF.h, z + rz, CITY_WASH_ROOF.halfW * 2 + 0.8, 0.28, rd + 0.8, 0, C.roofEdge, C.roof);
    // the pressure washers between the bays (a column, its yellow head, the hose on a hook)
    for (const w of cityWashers(site)) {
      b.box(w.x, SLAB, w.z, 0.7, 1.7, 0.5, 0, C.washer);
      b.box(w.x, SLAB + 1.7, w.z, 0.74, 0.3, 0.54, 0, C.washerTop);
      b.box(w.x, SLAB + 1.1, w.z + 0.3, 0.08, 0.6, 0.08, 0, C.hose);
      collisions.addBox(w.x - 0.4, w.x + 0.4, w.z - 0.3, w.z + 0.3, SLAB + 2, 'prop');
    }
    // a bin and a vacuum post at the back corners
    for (const sx of [-1, 1]) {
      const px = x + sx * 13, pz = z - 12;
      b.box(px, SLAB, pz, 0.6, 1, 0.6, 0, C.bin);
      collisions.addCircle(px, pz, 0.35, SLAB + 1, 'prop');
    }
    // the sign along the front of the canopy (both ways) and the price board by the street (away from the way out)
    for (const back of [false, true]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(14, 1.6), signMat);
      m.position.set(0, SLAB + CITY_WASH_ROOF.h + 1.05, (back ? CITY_WASH_ROOF.z0 - 0.42 : CITY_WASH_ROOF.z1 + 0.42));
      m.rotation.y = back ? Math.PI : 0;
      g.add(m);
      // (its frame on the roof, behind it)
      b.box(x, SLAB + CITY_WASH_ROOF.h + 0.14, z + (back ? CITY_WASH_ROOF.z0 - 0.3 : CITY_WASH_ROOF.z1 + 0.3), 14.2, 1.85, 0.05, 0, C.roofEdge);
    }
    const pp = { x: x - 13, z: z + 13.5 };
    b.box(pp.x, SLAB, pp.z, 0.16, 2.2, 0.16, 0, C.post);
    const pm = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.9), priceMat);
    pm.position.set(pp.x - x, SLAB + 2.6, pp.z - z + 0.1);
    g.add(pm);
    collisions.addCircle(pp.x, pp.z, 0.15, SLAB + 2.2, 'pole');
    const mesh = b.mesh(mat, opts.shadows);
    if (mesh) g.add(mesh);
    group.add(g);
    sites.push({ x, z, g });
  }

  // the spray of each bay (shown while someone washes there)
  for (const w of SELF_WASH_STATIONS) {
    const spray = createWashSpray();
    spray.group.visible = false;
    spray.group.position.set(w.x, w.y, w.z);
    group.add(spray.group);
    sprays.set(w.id, spray);
  }
  scene.add(group);

  const animate = (time: number, washing: Set<string>) => {
    for (const [id, spray] of sprays) {
      spray.group.visible = washing.has(id);
      if (spray.group.visible) spray.animate(time);
    }
  };
  const update = (x: number, z: number, far: number) => {
    for (const s of sites) s.g.visible = Math.hypot(s.x - x, s.z - z) < far + 40;
  };
  return { group, animate, update };
}
