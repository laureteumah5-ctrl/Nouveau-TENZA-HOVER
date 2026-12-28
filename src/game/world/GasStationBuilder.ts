// The gas stations in 3D (src/data/gasStations.ts): on each block an asphalt
// yard with its lanes, dropped kerbs and arrows, two islands with their pumps
// under a lit canopy, the shop one can walk into (its shelves, fridges, coffee, till), the price sign at the corner; the
// hoses from the pumps to the cars filling up. One mesh per station (culled
// on its own), one draw call for all the hoses.
import * as THREE from 'three';
import { CollisionWorld } from '../engine/CollisionSystem';
import { Buf, rgb } from './HighwayBuilder';
import { createLabelTexture } from './textures';
import {
  GAS_CANOPY, GAS_ISLAND, GAS_ROOM, GAS_ISLANDS_Z, GAS_LANES, GAS_LOOP_OUT_Z, GAS_POSTS, GAS_PRICES, GAS_RAMP, GAS_SHOP_DOOR, GAS_SIGN, GAS_STATIONS, GAS_STOPS, gasFurniture, gasLayout, gasPump, gasShopZ, gasToWorld,
  type GasStationDef,
} from '../../data/gasStations';
import type { GasHose } from '../engine/GasLife';

const SLAB = 0.3;
const C = {
  yard: rgb(0x262b33), pad: rgb(0x7b828c), line: rgb(0xf8fafc), yellow: rgb(0xfacc15), island: rgb(0xb6bcc5), rim: rgb(0xf59e0b),
  post: rgb(0xe5e7eb), roof: rgb(0xf1f5f9), fascia: rgb(0x0f1f3d), body: rgb(0xf8fafc), dark: rgb(0x111827), navy: rgb(0x0f1f3d),
  wall: rgb(0xe7e5e4), base: rgb(0x57534e), glass: rgb(0x7dd3fc), frame: rgb(0x1f2937), ice: rgb(0xe0f2fe), blue: rgb(0x2563eb), red: rgb(0xdc2626), bin: rgb(0x64748b),
  paint: rgb(0xf5f5f4), tileA: rgb(0xd6d3d1), tileB: rgb(0xa8a29e), wood: rgb(0xb07a48),
};
const GOODS = [0xdc2626, 0xf59e0b, 0x16a34a, 0x2563eb, 0x7c3aed, 0xf8fafc, 0xec4899, 0x0891b2, 0xfacc15, 0x92400e].map((c) => rgb(c));
const LIT = { panel: rgb(0xfff7e0), amber: rgb(0xfbbf24), screen: rgb(0x86efac), cold: rgb(0xe0f2fe) };

export interface GasStationVisuals {
  group: THREE.Group;
  /** Under the middle of each canopy (the city's real lights go to the nearest of their anchors). */
  lightHeads: THREE.Vector3[];
  setHoses(list: GasHose[]): void;
  /** Shows the stations within sight. */
  update(x: number, z: number, far: number): void;
}

/** The face of the price sign. */
function priceTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 384;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0f1f3d';
  g.fillRect(0, 0, 256, 384);
  g.fillStyle = '#fbbf24';
  g.fillRect(0, 84, 256, 8);
  g.textAlign = 'center';
  g.fillStyle = '#ffffff';
  g.font = 'bold 44px sans-serif';
  g.fillText('TENZA', 128, 58);
  const names: Record<string, string> = { regular: 'SP95', super: 'SP98', diesel: 'DIESEL' };
  GAS_PRICES.forEach((p, i) => {
    const y = 108 + i * 90;
    g.fillStyle = '#020617';
    g.fillRect(14, y, 228, 76);
    g.textAlign = 'left';
    g.fillStyle = '#e2e8f0';
    g.font = 'bold 24px sans-serif';
    g.fillText(names[p.key] ?? p.key, 24, y + 47, 92);
    g.textAlign = 'right';
    g.fillStyle = '#fbbf24';
    g.font = 'bold 46px monospace';
    g.fillText(p.price.toFixed(2), 234, y + 54);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function buildGasStations(scene: THREE.Scene, collisions: CollisionWorld, opts: { shadows: boolean }): GasStationVisuals {
  const group = new THREE.Group();
  group.name = 'gas-stations';
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.05 });
  // (the shops' rooms: lit by their own lamps, day and night)
  const roomMat = new THREE.MeshStandardMaterial({ color: 0x858585, vertexColors: true, roughness: 0.6, metalness: 0.02 });
  roomMat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += vColor.rgb * 0.42;');
  };
  const paneMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.16, depthWrite: false });
  const litMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const label = (a: string, b: string, col: string, w: number, h: number) => new THREE.MeshBasicMaterial({ map: createLabelTexture(a, b, col, w, h), toneMapped: false });
  const nameMat = label('STATION TENZA', 'Carburants · 24 h / 24', '#fbbf24', 900, 130);
  const shopMat = label('TENZA SHOP', 'Café · Snacks', '#38bdf8', 640, 120);
  const priceMat = new THREE.MeshBasicMaterial({ map: priceTexture(), toneMapped: false });
  const lightHeads: THREE.Vector3[] = [];

  const sites: { st: GasStationDef; g: THREE.Group }[] = [];
  for (const st of GAS_STATIONS) build(st);

  function build(st: GasStationDef) {
    const site = new THREE.Group();
    group.add(site);
    sites.push({ st, g: site });
    const yaw = (st.dir * Math.PI) / 2;
    const b = new Buf(st.x, st.z), lit = new Buf(st.x, st.z), room = new Buf(st.x, st.z), pane = new Buf(st.x, st.z);
    /** A box of the station's frame: centre (x, z), size along its x and z. */
    const box = (x: number, y: number, z: number, w: number, h: number, d: number, col: [number, number, number], top = col, to = b) => {
      const p = gasToWorld(st, x, z);
      to.box(p.x, SLAB + y, p.z, w, h, d, yaw, col, top);
    };
    const solid = (x0: number, x1: number, z0: number, z1: number, h: number, kind: 'building' | 'prop') => {
      const p = gasToWorld(st, x0, z0), q = gasToWorld(st, x1, z1);
      collisions.addBox(Math.min(p.x, q.x), Math.max(p.x, q.x), Math.min(p.z, q.z), Math.max(p.z, q.z), SLAB + h, kind);
    };
    const pole = (x: number, z: number, r: number, h: number) => {
      const p = gasToWorld(st, x, z);
      collisions.addCircle(p.x, p.z, r, SLAB + h, 'pole');
    };
    const sign = (m: THREE.Material, x: number, y: number, z: number, w: number, h: number, turn: number) => {
      const p = gasToWorld(st, x, z);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
      mesh.position.set(p.x, SLAB + y, p.z);
      mesh.rotation.y = yaw + turn;
      site.add(mesh);
    };

    // the yard: asphalt, the concrete under the canopy, the driveways across the pavement (one on each side; in a district both on the avenue)
    if (st.loop) box(0, 0, 0, 34, 0.02, 34, C.yard);
    else box(0, 0, -0.5, 28, 0.02, 29, C.yard);
    box(0, 0.02, 1, 17, 0.01, 15, C.pad);
    const ways = st.loop
      ? [{ sx: 1, z0: -6.2, z1: 7.4 }, { sx: 1, z0: GAS_LOOP_OUT_Z - 2, z1: GAS_LOOP_OUT_Z + 2 }]
      : [-1, 1].map((sx) => ({ sx, z0: -6.2, z1: 7.4 }));
    for (const { sx, z0, z1 } of ways) {
      const kerb = st.loop?.kerb ?? 18;
      if (st.loop) box((17 + kerb) / 2, 0, (z0 + z1) / 2, kerb - 17, 0.021, z1 - z0, C.yard);
      else box(sx * 16, 0, 0.6, 4, 0.021, 13.6, C.yard);
      // the dropped kerb: from the slab down to the street
      const at = (x: number, y: number, z: number): [number, number, number] => {
        const p = gasToWorld(st, x, z);
        return [p.x, y, p.z];
      };
      const x0 = sx * kerb, x1 = sx * (kerb + GAS_RAMP), y = SLAB + 0.02;
      b.quad(at(x0, y, z0), at(x1, 0.02, z0), at(x1, 0.02, z1), at(x0, y, z1), C.pad);
      for (const z of [z0, z1]) {
        const a = at(0, 0, 0), o = at(0, 0, Math.sign(z));
        b.quad(at(x0, y, z), at(x1, 0.02, z), at(x1, 0, z), at(x0, 0, z), C.island, [o[0] - a[0], 0, o[2] - a[2]]);
      }
    }
    // the lanes: arrows on the way in and out, a line where each car stops
    for (const z of GAS_LANES) {
      for (const ax of [11.6, -10.4]) {
        box(ax, 0.031, z, 1.6, 0.004, 0.16, C.line);
        for (const k of [0, 1, 2]) box(ax - 0.75 - k * 0.14, 0.031, z, 0.15, 0.004, 0.75 - k * 0.27, C.line);
      }
      for (const sx of GAS_STOPS) box(sx - 2.7, 0.031, z, 0.12, 0.004, 2.3, C.yellow);
    }

    // the islands: kerb, posts of the canopy, pumps, a bin and the squeegee bucket between them
    GAS_ISLANDS_Z.forEach((z, lane) => {
      const len = GAS_ISLAND.x1 - GAS_ISLAND.x0;
      box(0, 0.02, z, len, 0.1, GAS_ISLAND.w, C.rim, C.island);
      solid(-1.65, -0.65, z - 0.25, z + 0.25, 1, 'prop');
      box(-1.4, 0.12, z, 0.45, 0.85, 0.45, C.bin, C.dark);
      box(-0.8, 0.12, z, 0.3, 0.5, 0.3, C.blue, C.dark);
      GAS_STOPS.forEach((_, stop) => {
        const p = gasPump(lane, stop);
        // the pump: a white cabinet on a dark foot, the lit screens, the nozzles on their holsters, the hose arm on top
        box(p.x, 0.12, z, 1, 0.26, 0.62, C.dark);
        box(p.x, 0.38, z, 0.92, 1.25, 0.54, C.body);
        box(p.x, 1.63, z, 1, 0.34, 0.6, C.navy);
        box(p.x, 1.97, z, 1.02, 0.05, 0.62, LIT.amber, LIT.amber, lit);
        for (const sz of [-1, 1]) {
          box(p.x + 0.12, 1.12, z + sz * 0.28, 0.5, 0.3, 0.02, C.dark);
          box(p.x + 0.12, 1.17, z + sz * 0.292, 0.42, 0.2, 0.01, LIT.screen, LIT.screen, lit);
          [C.dark, C.blue, C.red].forEach((col, i) => box(p.x - 0.3 + i * 0.2, 0.62, z + sz * 0.31, 0.1, 0.36, 0.1, col));
        }
        solid(p.x - 0.5, p.x + 0.5, z - 0.31, z + 0.31, 2, 'prop');
      });
    });
    for (const p of GAS_POSTS) {
      box(p.x, 0.12, p.z, 0.36, GAS_CANOPY.h - 0.12, 0.36, C.post);
      pole(p.x, p.z, 0.25, GAS_CANOPY.h);
    }
    // the canopy: its roof, the fascia with a lit line round it, the light panels underneath
    const K = GAS_CANOPY, kx = (K.x0 + K.x1) / 2, kz = (K.z0 + K.z1) / 2, kw = K.x1 - K.x0, kd = K.z1 - K.z0;
    box(kx, K.h, kz, kw, 0.9, kd, C.fascia, C.roof);
    for (const sz of [-1, 1]) box(kx, K.h + 0.08, kz + (sz * kd) / 2, kw + 0.06, 0.1, 0.06, LIT.amber, LIT.amber, lit);
    for (const sx of [-1, 1]) box(kx + (sx * kw) / 2, K.h + 0.08, kz, 0.06, 0.1, kd + 0.06, LIT.amber, LIT.amber, lit);
    for (const z of GAS_LANES) for (const x of [-5.4, 0, 5.4]) box(x, K.h - 0.05, z, 2.2, 0.06, 1, LIT.panel, LIT.panel, lit);
    sign(nameMat, kx, K.h + 0.5, K.z1 + 0.04, 6, 0.86, 0);
    sign(nameMat, K.x1 + 0.04, K.h + 0.5, kz, 6, 0.86, Math.PI / 2);
    sign(nameMat, K.x0 - 0.04, K.h + 0.5, kz, 6, 0.86, -Math.PI / 2);
    const head = gasToWorld(st, kx, kz);
    lightHeads.push(new THREE.Vector3(head.x, SLAB + K.h - 0.3, head.z));

    // the shop: thin walls, the glass front, the door open in the middle, everything inside
    const L = gasLayout(st), S = L.shop, front = L.front.z, f = L.front.face, sx = (S.x0 + S.x1) / 2, sz = (S.z0 + S.z1) / 2, sw = S.x1 - S.x0, sd = S.z1 - S.z0;
    const T = GAS_ROOM.wall, H0 = GAS_ROOM.ceiling, dx = GAS_SHOP_DOOR.x, dw = GAS_ROOM.door;
    /** A box of the shop: u along the front, v metres in from it. */
    const inn = (u0: number, u1: number, y: number, h: number, v0: number, v1: number, col: [number, number, number], top = col, to = room) =>
      box((u0 + u1) / 2, y, gasShopZ(st, (v0 + v1) / 2), u1 - u0, h, Math.abs(v1 - v0), col, top, to);
    const wall = (u0: number, u1: number, v0: number, v1: number) => {
      solid(u0, u1, Math.min(gasShopZ(st, v0), gasShopZ(st, v1)), Math.max(gasShopZ(st, v0), gasShopZ(st, v1)), S.h, 'building');
    };
    // (outside skin, inside skin)
    for (const [u0, u1, v0, v1, o] of [[S.x0, S.x1, sd - T, sd, 'v'], [S.x0, S.x0 + T, 0, sd, 'l'], [S.x1 - T, S.x1, 0, sd, 'r']] as const) {
      inn(u0, u1, 0, 0.5, v0, v1, C.base, C.base, b);
      inn(u0, u1, 0.5, S.h - 0.5, v0, v1, C.wall, C.bin, b);
      const e = 0.02;
      if (o === 'v') inn(u0 + T, u1 - T, 0, H0, v0 - e, v0, C.paint);
      else if (o === 'l') inn(u1, u1 + e, 0, H0, T, sd - T, C.paint);
      else inn(u0 - e, u0, 0, H0, T, sd - T, C.navy);
      wall(u0, u1, v0, v1);
    }
    for (const [u0, u1] of [[S.x0 + T, dx - dw], [dx + dw, S.x1 - T]] as const) {
      inn(u0, u1, 0, 0.5, 0, 0.18, C.base, C.frame, b);
      inn(u0, u1, 0.5, 2.1, 0.06, 0.09, C.glass, C.glass, pane);
      for (let u = u0; u <= u1 + 0.01; u += (u1 - u0) / Math.max(1, Math.round((u1 - u0) / 1.9))) inn(u - 0.05, u + 0.05, 0.5, 2.1, 0.02, 0.14, C.frame, C.frame, b);
      wall(u0, u1, 0, T);
    }
    inn(S.x0 + T, S.x1 - T, 2.6, S.h - 2.6, 0, 0.18, C.wall, C.bin, b);
    // the door: its frame, the two glass leaves slid open
    for (const k of [-1, 1]) {
      inn(dx + k * dw - 0.06, dx + k * dw + 0.06, 0, 2.6, -0.04, 0.2, C.frame, C.frame, b);
      inn(dx + k * (dw + 0.45) - 0.45, dx + k * (dw + 0.45) + 0.45, 0.05, 2.45, 0.2, 0.22, C.glass, C.glass, pane);
    }
    inn(dx - dw, dx + dw, 2.5, 0.12, -0.04, 0.2, C.frame, C.frame, b);
    box(sx, S.h, sz, sw + 0.4, 0.3, sd + 0.4, C.fascia, C.bin);
    sign(shopMat, sx, S.h - 0.62, front + f * 0.03, 5, 0.94, f > 0 ? 0 : Math.PI);
    // floor tiles, the mat, the ceiling and its lamps
    const nu = 14, nv = 5, tu = (sw - 2 * T) / nu, tv = (sd - 0.1 - T) / nv;
    for (let i = 0; i < nu; i++) for (let k = 0; k < nv; k++) inn(S.x0 + T + i * tu, S.x0 + T + (i + 1) * tu, 0.02, 0.02, 0.1 + k * tv, 0.1 + (k + 1) * tv, (i + k) % 2 ? C.tileA : C.tileB);
    inn(dx - 0.9, dx + 0.9, 0.04, 0.015, 0.25, 1.35, C.dark);
    inn(S.x0 + T, S.x1 - T, H0, 0.1, 0.18, sd - T, C.paint);
    for (const u of [-9, -6.3, -3.6, -0.9, 1.7]) inn(u - 0.7, u + 0.7, H0 - 0.04, 0.05, sd / 2 - 0.25, sd / 2 + 0.25, LIT.panel, LIT.panel, lit);
    // the furniture
    /** Goods in a row, each its colour and size (always the same). */
    const goods = (u0: number, u1: number, y: number, hi: number, v0: number, v1: number, step: number, seed: number) => {
      let n = seed;
      for (let u = u0; u + step * 0.8 <= u1; u += step, n++) {
        const r = Math.abs(Math.sin(n * 12.9898) * 43758.5453) % 1;
        inn(u, u + step * 0.8, y, hi * (0.7 + 0.3 * r), v0, v1, GOODS[Math.floor(r * 97) % GOODS.length]);
      }
    };
    for (const q of gasFurniture(st)) {
      const { u0, u1, v0, v1, h } = q, mid = (v0 + v1) / 2;
      solid(u0, u1, Math.min(gasShopZ(st, v0), gasShopZ(st, v1)), Math.max(gasShopZ(st, v0), gasShopZ(st, v1)), h, 'prop');
      if (q.kind === 'shelf') {
        inn(u0, u1, 0.04, 0.16, v0, v1, C.navy);
        inn(u0, u1, 0.2, h - 0.2, mid - 0.03, mid + 0.03, C.paint);
        for (const u of [u0, u1 - 0.05]) inn(u, u + 0.05, 0.2, h - 0.2, v0, v1, C.navy);
        [0.2, 0.65, 1.1].forEach((y, i) => {
          inn(u0, u1, y, 0.04, v0, v1, C.body);
          goods(u0 + 0.1, u1 - 0.08, y + 0.04, 0.34, v0 + 0.05, mid - 0.06, 0.21, i * 31 + 3);
          goods(u0 + 0.1, u1 - 0.08, y + 0.04, 0.34, mid + 0.06, v1 - 0.05, 0.21, i * 47 + 11);
        });
      } else if (q.kind === 'fridge') {
        // (four glass doors, lit inside)
        const n = 6, w = (u1 - u0) / n;
        inn(u0, u1, 0.04, 0.2, v0, v1, C.dark);
        inn(u0, u1, 2.02, 0.18, v0, v1, C.navy);
        inn(u0 + 0.1, u1 - 0.1, 2.06, 0.1, v0 - 0.012, v0, LIT.cold, LIT.cold, lit);
        inn(u0, u1, 0.24, 1.78, v1 - 0.05, v1 - 0.03, LIT.cold, LIT.cold, lit);
        for (let i = 0; i <= n; i++) inn(u0 + i * w - (i === n ? 0.06 : i ? 0.03 : 0), u0 + i * w + (i === n ? 0 : i ? 0.03 : 0.06), 0.24, 1.78, v0, v1 - 0.05, C.frame);
        [0.24, 0.68, 1.12, 1.56].forEach((y, k) => {
          inn(u0, u1, y, 0.03, v0 + 0.08, v1 - 0.06, C.body);
          goods(u0 + 0.1, u1 - 0.08, y + 0.03, 0.32, v0 + 0.14, v0 + 0.3, 0.13, k * 61 + 7);
        });
        inn(u0, u1, 0.24, 1.78, v0, v0 + 0.02, C.glass, C.glass, pane);
        for (let i = 0; i < n; i++) inn(u0 + (i + 1) * w - 0.12, u0 + (i + 1) * w - 0.08, 0.9, 0.5, v0 - 0.04, v0, C.body);
      } else if (q.kind === 'coffee') {
        inn(u0, u1, 0.04, h - 0.1, v0, v1, C.wood);
        inn(u0 - 0.03, u1, h - 0.06, 0.06, v0 - 0.04, v1, C.dark);
        for (const u of [u0 + 0.25, u0 + 1.05]) {
          inn(u, u + 0.6, h, 0.62, v0 + 0.15, v1 - 0.05, C.frame);
          inn(u + 0.1, u + 0.5, h + 0.38, 0.16, v0 + 0.135, v0 + 0.15, LIT.screen, LIT.screen, lit);
          inn(u + 0.2, u + 0.4, h, 0.13, v0 + 0.03, v0 + 0.13, C.body);
        }
        for (let i = 0; i < 4; i++) inn(u1 - 0.65 + (i % 2) * 0.22, u1 - 0.53 + (i % 2) * 0.22, h, 0.3 + (i > 1 ? 0.1 : 0), v0 + 0.12 + (i > 1 ? 0.2 : 0), v0 + 0.24 + (i > 1 ? 0.2 : 0), i > 1 ? C.red : C.body);
        // (the menu over it)
        inn(u0 + 0.1, u1 - 0.1, 1.95, 0.75, v1 - 0.06, v1 - 0.03, C.dark);
        for (let i = 0; i < 4; i++) {
          inn(u0 + 0.25, u0 + 1.3 - (i % 2) * 0.25, 2.08 + i * 0.14, 0.05, v1 - 0.075, v1 - 0.06, LIT.panel, LIT.panel, lit);
          inn(u1 - 0.65, u1 - 0.3, 2.08 + i * 0.14, 0.05, v1 - 0.075, v1 - 0.06, LIT.amber, LIT.amber, lit);
        }
      } else {
        inn(u0, u1, 0.04, h - 0.1, v0, v1, C.navy);
        inn(u0 - 0.012, u0, 0.75, 0.06, v0 + 0.1, v1 - 0.1, LIT.amber, LIT.amber, lit);
        inn(u0 - 0.06, u1 + 0.04, h - 0.06, 0.06, v0, v1 + 0.04, C.wood);
        // (the till, its screen; sweets; the shelves behind)
        inn(u0 + 0.2, u0 + 0.55, h, 0.14, 1.5, 1.9, C.dark);
        inn(u0 + 0.36, u0 + 0.4, h + 0.14, 0.3, 1.5, 1.9, C.frame);
        inn(u0 + 0.4, u0 + 0.405, h + 0.18, 0.22, 1.54, 1.86, LIT.screen, LIT.screen, lit);
        for (let i = 0; i < 6; i++) inn(u0 + 0.02, u0 + 0.2, h, 0.1 + (i % 3) * 0.03, 2.1 + i * 0.13, 2.2 + i * 0.13, GOODS[i]);
        const w = S.x1 - T;
        [1.2, 1.65, 2.1].forEach((y, k) => {
          inn(w - 0.3, w - 0.02, y, 0.04, 0.7, 3.2, C.body);
          for (let i = 0; i < 12; i++) inn(w - 0.26, w - 0.08, y + 0.04, 0.22 + ((i * 7 + k) % 4) * 0.03, 0.76 + i * 0.2, 0.9 + i * 0.2, GOODS[(i * 5 + k * 3) % GOODS.length]);
        });
      }
    }
    // the ice chest, the air pump
    const { ice, air } = L;
    box(ice.x, 0, ice.z, 1.2, 1.7, 0.9, C.ice, C.blue);
    box(ice.x, 1.2, ice.z + f * 0.46, 1, 0.35, 0.02, C.blue);
    solid(ice.x - 0.6, ice.x + 0.6, ice.z - 0.45, ice.z + 0.45, 1.7, 'prop');
    box(air.x, 0, air.z, 0.5, 1.5, 0.5, C.blue, C.body);
    box(air.x, 1.02, air.z + f * 0.26, 0.3, 0.3, 0.02, C.body);
    pole(air.x, air.z, 0.35, 1.5);
    // the price sign at the corner, read from both streets
    const H = GAS_SIGN.h;
    for (const k of [-0.85, 0.85]) box(GAS_SIGN.x + k, 0, GAS_SIGN.z, 0.16, H - 3.6, 0.16, C.post);
    box(GAS_SIGN.x, H - 3.6, GAS_SIGN.z, 2.5, 3.7, 0.3, C.fascia);
    sign(priceMat, GAS_SIGN.x, H - 1.75, GAS_SIGN.z + 0.16, 2.3, 3.45, 0);
    sign(priceMat, GAS_SIGN.x, H - 1.75, GAS_SIGN.z - 0.16, 2.3, 3.45, Math.PI);
    solid(GAS_SIGN.x - 1, GAS_SIGN.x + 1, GAS_SIGN.z - 0.15, GAS_SIGN.z + 0.15, H, 'prop');

    const m = b.mesh(mat, opts.shadows);
    if (m) m.castShadow = opts.shadows;
    for (const o of [m, lit.mesh(litMat), room.mesh(roomMat), pane.mesh(paneMat)]) {
      if (!o) continue;
      // (built round the block's centre)
      o.position.set(st.x, 0, st.z);
      site.add(o);
    }
  }

  // the hoses: short straight pieces along a hanging line, the nozzle at the car's end
  const SEG = 8, MAX_HOSES = 16;
  const hoses = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.024, 0.024, 1, 5), new THREE.MeshStandardMaterial({ color: 0x0b0f17, roughness: 0.7 }), SEG * MAX_HOSES);
  hoses.frustumCulled = false;
  hoses.count = 0;
  hoses.visible = false;
  group.add(hoses);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
  const A = new THREE.Vector3(), B = new THREE.Vector3(), D = new THREE.Vector3(), P = new THREE.Vector3(), S3 = new THREE.Vector3();
  const setHoses = (list: GasHose[]) => {
    let n = 0;
    for (const h of list.slice(0, MAX_HOSES)) {
      const at = (t: number, out: THREE.Vector3) => out.set(h.ax + (h.bx - h.ax) * t, h.ay + (h.by - h.ay) * t - 2.6 * t * (1 - t), h.az + (h.bz - h.az) * t);
      for (let i = 0; i < SEG; i++) {
        at(i / SEG, A);
        at((i + 1) / SEG, B);
        D.subVectors(B, A);
        const l = D.length();
        // (the last piece: the nozzle, thicker)
        const w = i === SEG - 1 ? 1.9 : 1;
        M.compose(P.addVectors(A, B).multiplyScalar(0.5), Q.setFromUnitVectors(UP, D.divideScalar(l)), S3.set(w, l * 1.06, w));
        hoses.setMatrixAt(n++, M);
      }
    }
    hoses.count = n;
    hoses.visible = n > 0;
    if (n) hoses.instanceMatrix.needsUpdate = true;
  };
  scene.add(group);
  const update = (x: number, z: number, far: number) => {
    for (const s of sites) s.g.visible = Math.hypot(s.st.x - x, s.st.z - z) < far + 40;
  };
  return { group, lightHeads, setHoses, update };
}
