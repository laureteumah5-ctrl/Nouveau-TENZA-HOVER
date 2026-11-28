// The Route du Mont Givré in 3D (data/mountain.ts): the mountain far and wide
// (one coarse mesh, white above the snow line), and, piece by piece as the
// rider comes near, the road itself (tarmac, then packed snow), the land cut
// and built up beside it, the guard rails and the snow poles, the pines, the
// kilometre posts and the signs (hairpin numbers), the wash stations, and on
// the summit the plateau, its chalet and its viewpoint.
import * as THREE from 'three';
import {
  LAYBY_TAPER, MT_EDGE, MT_HAIRPINS, MT_HALF, MT_LENGTH, MT_LEG_LIST, MT_PEAK, MT_PLATEAU, MT_PLATEAU_IN_S, MT_RAIL, MT_SNOWLINE, MT_TOP,
  MT_TREELINE, MT_BOX, MT_FLANK, MT_START, WASH_STATIONS, laybyWidthAt, mtFrame, mtProject, mountainTerrain, mudAt, roadSnowAt, type MtFrame, type WashStation,
} from '../../data/mountain';
import { noise2 } from '../../data/highway';
import { insideErables } from '../../data/erables';
import { CollisionWorld } from '../engine/CollisionSystem';
import { Buf, rgb, type RGB } from './HighwayBuilder';
import { composeMatrix, makeInstanced } from './geometry';
import { createLabelTexture, createMountainRoadTexture, getGlowTexture } from './textures';

export interface MountainBuildResult {
  group: THREE.Group;
  /** The land (it whitens more under falling snow). */
  landMaterials: THREE.MeshStandardMaterial[];
  /** Builds the pieces coming into view and frees those left behind. */
  update(x: number, z: number, viewDistance: number): void;
  /** The spray of the wash stations in use (ids), every frame. */
  animate(dt: number, time: number, washing: Set<string>): void;
  built(): number;
}

const C = {
  rail: rgb(0xaab2bd), post: rgb(0x6b7280), poleRed: rgb(0xdc2626), poleWhite: rgb(0xf1f5f9), wood: rgb(0x7c4a2a), woodDark: rgb(0x5a341c),
  roofRed: rgb(0x9f2d20), stone: rgb(0x8d8a84), concrete: rgb(0xc3c7cd), gravel: rgb(0x8b8378), drain: rgb(0x2b2f36), white: rgb(0xf8fafc),
  sign: rgb(0x1e3a8a), yellow: rgb(0xfacc15), mud: rgb(0x5a4332),
};
const SNOW: RGB = [0.95, 0.97, 1];
const ROCK: RGB = [0.45, 0.45, 0.47];
const ROCK_DARK: RGB = [0.33, 0.33, 0.35];
const MEADOW: RGB = [0.33, 0.55, 0.25];
const FOREST: RGB = [0.19, 0.36, 0.18];
const ALPINE: RGB = [0.45, 0.5, 0.33];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Colour of the land at a point: meadows and forests low down, rock, the snow above the snow line (patchy at its edge). */
export function landColor(x: number, z: number, y: number, slope: number): RGB {
  const n = noise2(x / 60, z / 60), n2 = noise2(x / 17 + 3, z / 17 - 9);
  let c = mix(MEADOW, FOREST, smooth(0.45, 0.62, n));
  c = mix(c, ALPINE, smooth(450, 800, y));
  const rock = smooth(0.7, 1.1, slope) * (0.6 + 0.4 * n2);
  c = mix(c, n2 > 0.5 ? ROCK : ROCK_DARK, Math.min(1, rock + smooth(1500, 1800, y) * 0.25));
  const snow = smooth(MT_SNOWLINE - 140 + n * 160, MT_SNOWLINE + 60 + n * 120, y) * (1 - 0.65 * smooth(0.95, 1.4, slope));
  const out = mix(c, SNOW, snow);
  // (vertex colours are linear: the palette above is the colour seen)
  return [out[0] ** 2.2, out[1] ** 2.2, out[2] ** 2.2];
}

export function buildMountain(scene: THREE.Scene, collisions: CollisionWorld, opts: { shadows: boolean; detail?: number }): MountainBuildResult {
  const group = new THREE.Group();
  group.name = 'mountain';
  scene.add(group);
  const detail = opts.detail ?? 1;

  // --- Materials ---------------------------------------------------------------------------------
  const landMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: false });
  const farMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 });
  const sceneryMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const tarmacTex = createMountainRoadTexture(false);
  tarmacTex.wrapS = tarmacTex.wrapT = THREE.RepeatWrapping;
  const snowTex = createMountainRoadTexture(true);
  snowTex.wrapS = snowTex.wrapT = THREE.RepeatWrapping;
  const tarmacMaterial = new THREE.MeshStandardMaterial({ map: tarmacTex, roughness: 0.85, metalness: 0.03, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const snowRoadMaterial = new THREE.MeshStandardMaterial({ map: snowTex, roughness: 0.7, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const pavedMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3621, roughness: 1 });
  const pineMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true });
  const pineGeo = (() => {
    // three cones, one above the other
    const parts = [new THREE.ConeGeometry(2.2, 3.6, 7).translate(0, 3.2, 0), new THREE.ConeGeometry(1.7, 3.0, 7).translate(0, 5.0, 0), new THREE.ConeGeometry(1.1, 2.4, 7).translate(0, 6.6, 0)];
    const g = new THREE.BufferGeometry();
    const nonIdx = parts.map((p) => p.toNonIndexed());
    const n = nonIdx.reduce((a, p) => a + p.attributes.position.count, 0);
    for (const name of ['position', 'normal']) {
      const arr = new Float32Array(n * 3);
      let o = 0;
      for (const p of nonIdx) {
        arr.set(p.attributes[name].array as Float32Array, o);
        o += p.attributes[name].array.length;
      }
      g.setAttribute(name, new THREE.BufferAttribute(arr, 3));
    }
    return g;
  })();
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 2, 5).translate(0, 1, 0);

  // --- The mountain far and wide: one coarse mesh (under the pieces built near the rider) ----------
  {
    const STEP = 40;
    const x0 = MT_BOX.x0 - 900, x1 = MT_BOX.x1 + 900, z0 = MT_BOX.z0 - 900, z1 = MT_BOX.z1 + 900;
    const nx = Math.ceil((x1 - x0) / STEP), nz = Math.ceil((z1 - z0) / STEP);
    const pos = new Float32Array((nx + 1) * (nz + 1) * 3), col = new Float32Array((nx + 1) * (nz + 1) * 3);
    const H = new Float32Array((nx + 1) * (nz + 1));
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const x = x0 + i * STEP, z = z0 + j * STEP;
      let y = mountainTerrain(x, z);
      const h = mtProject(x, z, 70);
      // (a little under the land built along the road, which covers it there)
      if (h) y -= 3.5 * (1 - smooth(45, 70, Math.abs(h.d)));
      // (and out of the way of Les Érables and the countryside west of it)
      if (insideErables(x, z, 40) || x < MT_START.x + 30) y = Math.min(y, -2.5);
      H[j * (nx + 1) + i] = y;
      pos.set([x, y, z], (j * (nx + 1) + i) * 3);
    }
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const k = j * (nx + 1) + i;
      const hx = H[j * (nx + 1) + Math.min(nx, i + 1)] - H[j * (nx + 1) + Math.max(0, i - 1)];
      const hz = H[Math.min(nz, j + 1) * (nx + 1) + i] - H[Math.max(0, j - 1) * (nx + 1) + i];
      const slope = Math.hypot(hx, hz) / (2 * STEP);
      const c = landColor(pos[k * 3], pos[k * 3 + 2], H[k], slope);
      col.set(c, k * 3);
    }
    const idx: number[] = [];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const far = new THREE.Mesh(g, farMaterial);
    far.receiveShadow = opts.shadows;
    group.add(far);
  }

  // --- Collisions: the rails all along (both sides), round the lay-bys and the plateau ---------------
  {
    const f: MtFrame = { x: 0, z: 0, y: 0, dx: 0, dz: 1, rx: -1, rz: 0 };
    const railAt = (s: number, side: 1 | -1) => {
      mtFrame(s, f);
      const off = side > 0 ? Math.max(MT_RAIL, laybyWidthAt(s) + 0.6) : MT_RAIL;
      return { x: f.x + f.rx * off * side, z: f.z + f.rz * off * side, y: f.y };
    };
    for (const side of [1, -1] as const) {
      let prev: { x: number; z: number; y: number } | null = null;
      for (let s = 44; s <= MT_PLATEAU_IN_S; s += 5) {
        const p = railAt(s, side);
        if (prev) collisions.addSegment(prev.x, prev.z, p.x, p.z, 0.25, Math.max(prev.y, p.y) + 1.0, 'rail', Math.min(prev.y, p.y) - 1.5);
        prev = p;
      }
    }
    // the plateau's railing, open where the road comes in
    const gate = railAt(MT_PLATEAU_IN_S, 1), gate2 = railAt(MT_PLATEAU_IN_S, -1);
    const a1 = Math.atan2(gate.z - MT_PLATEAU.z, gate.x - MT_PLATEAU.x), a2 = Math.atan2(gate2.z - MT_PLATEAU.z, gate2.x - MT_PLATEAU.x);
    const ring = plateauRing(a1, a2);
    for (let i = 0; i + 1 < ring.length; i++) collisions.addSegment(ring[i].x, ring[i].z, ring[i + 1].x, ring[i + 1].z, 0.25, MT_TOP + 1.1, 'rail', MT_TOP - 1.5);
    collisions.addSegment(gate.x, gate.z, ring[0].x, ring[0].z, 0.25, MT_TOP + 1.1, 'rail', MT_TOP - 1.5);
    collisions.addSegment(gate2.x, gate2.z, ring[ring.length - 1].x, ring[ring.length - 1].z, 0.25, MT_TOP + 1.1, 'rail', MT_TOP - 1.5);
    // the summit's buildings
    for (const b of summitBoxes()) collisions.addBox(b.x0, b.x1, b.z0, b.z1, MT_TOP + b.h, 'building');
    for (const w of WASH_STATIONS) for (const p of washLegs(w)) collisions.addCircle(p.x, p.z, 0.18, w.y + 3.2, 'pole');
  }

  // --- Pieces along the road -------------------------------------------------------------------------
  const CHUNK = 400;
  const chunks = Math.ceil(MT_LENGTH / CHUNK);
  const built = new Map<number, THREE.Group>();
  const centres: { x: number; z: number; r: number }[] = [];
  for (let k = 0; k < chunks; k++) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let s = k * CHUNK; s <= Math.min(MT_LENGTH, (k + 1) * CHUNK); s += 20) {
      const f = mtFrame(s);
      x0 = Math.min(x0, f.x); x1 = Math.max(x1, f.x); z0 = Math.min(z0, f.z); z1 = Math.max(z1, f.z);
    }
    centres.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, r: Math.hypot(x1 - x0, z1 - z0) / 2 + 40 });
  }
  const labelCache = new Map<string, THREE.CanvasTexture>();
  const label = (title: string, sub: string, color: string, w = 512, h = 160) => {
    const k = `${title}|${sub}|${color}`;
    let t = labelCache.get(k);
    if (!t) labelCache.set(k, (t = createLabelTexture(title, sub, color, w, h)));
    return t;
  };
  /** A sign board facing the way up (or down: `back`), standing `off` m right of the road at s. */
  const signAt = (g: THREE.Group, b: Buf, s: number, off: number, tex: THREE.CanvasTexture, w: number, h: number, back = false) => {
    const f = mtFrame(s);
    const x = f.x + f.rx * off, z = f.z + f.rz * off;
    const hdg = Math.atan2(f.dx, f.dz) + (back ? 0 : Math.PI);
    b.box(x, f.y, z, 0.1, 1.6 + h, 0.1, 0, C.post);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    m.position.set(x, f.y + 1.6 + h / 2, z);
    m.rotation.y = hdg;
    g.add(m);
    const backM = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ color: 0x475569 }));
    backM.position.copy(m.position);
    backM.rotation.y = hdg + Math.PI;
    g.add(backM);
  };

  function buildChunk(k: number, full: boolean): THREE.Group {
    const g = new THREE.Group();
    const s0 = k * CHUNK, s1 = Math.min(MT_LENGTH, (k + 1) * CHUNK);
    const start = Math.max(40, s0), end = Math.min(MT_PLATEAU_IN_S + 4, s1);
    const step = full ? (detail < 0.6 ? 6 : 4) : 10;
    const tarmac = new Buf(0, 0), snowRoad = new Buf(0, 0), paved = new Buf(0, 0), land = new Buf(0, 0), scenery = new Buf(0, 0);
    const pines: THREE.Matrix4[] = [], pineCols: THREE.Color[] = [], trunks: THREE.Matrix4[] = [];
    const F: MtFrame[] = [];
    if (end > start) {
      for (let s = start; ; s += step) {
        const ss = Math.min(s, end);
        F.push({ ...mtFrame(ss) });
        if (ss >= end) break;
      }
    }
    const P = (f: MtFrame, off: number, y?: number) => ({ x: f.x + f.rx * off, y: y ?? f.y, z: f.z + f.rz * off });
    // curvature at each sample (how far the land can reach on the inside of a hairpin)
    const curv = F.map((f, i) => {
      const a = F[Math.max(0, i - 1)], b = F[Math.min(F.length - 1, i + 1)];
      const da = Math.atan2(b.dx, b.dz) - Math.atan2(a.dx, a.dz);
      const dh = Math.atan2(Math.sin(da), Math.cos(da));
      const ds = Math.max(1, Math.hypot(b.x - a.x, b.z - a.z));
      return dh / ds;
    });
    const valley = start < MT_LEG_LIST[0].s0;
    // The road: packed snow above the snow line, tarmac below
    for (let i = 0; i + 1 < F.length; i++) {
      const a = F[i], b = F[i + 1];
      const snowy = roadSnowAt((a.y + b.y) / 2) > 0.5;
      (snowy ? snowRoad : tarmac).stripUV([P(a, -MT_EDGE), P(b, -MT_EDGE)], [P(a, MT_EDGE), P(b, MT_EDGE)], [1, 1, 1], 0.03, 30);
      // patches of mud lower down (brown, the board gets dirty there)
      const sm = (start + i * step) as number;
      const mud = mudAt(sm);
      if (mud > 0.3) paved.strip([P(a, -MT_HALF + 0.6), P(b, -MT_HALF + 0.6)], [P(a, MT_HALF - 0.4), P(b, MT_HALF - 0.4)], mix(C.mud, [0.42, 0.32, 0.23], noise2(sm / 9, 1)), 0.045);
      // the lay-by of a wash station
      const la = laybyWidthAt(sm), lb = laybyWidthAt(sm + step);
      if (la > MT_EDGE + 0.1 || lb > MT_EDGE + 0.1) {
        paved.strip([P(a, MT_EDGE - 0.05), P(b, MT_EDGE - 0.05)], [P(a, Math.max(MT_EDGE, la)), P(b, Math.max(MT_EDGE, lb))], snowy ? [0.86, 0.88, 0.92] : C.concrete, 0.035);
      }
    }
    // The land on both sides: cut into the slope or built up, then the flank
    const OFFS = full ? (valley ? [MT_EDGE, 6.2, 8, 11, 15, 21, 29, 40, 55] : [MT_EDGE, 6.2, 8, 11, 15, 21, 29, 38]) : valley ? [MT_EDGE, 8, 18, 34, 55] : [MT_EDGE, 8, 18, 38];
    for (const side of [1, -1] as const) {
      const rows: { x: number; y: number; z: number; c: RGB }[][] = [];
      for (let i = 0; i < F.length; i++) {
        const f = F[i], sm = start + i * step;
        // (on the inside of a bend: not past its centre)
        const inside = curv[i] * side > 0 ? 0.8 / Math.max(1e-3, Math.abs(curv[i])) : Infinity;
        const lw = side > 0 ? laybyWidthAt(sm) : 0;
        const row: { x: number; y: number; z: number; c: RGB }[] = [];
        let prevY = f.y, prevO = 0;
        for (const o of OFFS) {
          const off = Math.min(o + Math.max(0, lw - MT_EDGE), inside);
          const p = P(f, off * side);
          const y = off <= MT_RAIL + 1.2 + Math.max(0, lw - MT_EDGE) ? f.y - 0.02 : mountainTerrain(p.x, p.z);
          const slope = Math.abs(y - prevY) / Math.max(0.5, off - prevO);
          prevY = y;
          prevO = off;
          row.push({ x: p.x, y, z: p.z, c: off <= MT_RAIL + 1 ? (roadSnowAt(f.y) > 0.5 ? SNOW : C.gravel) : landColor(p.x, p.z, y, slope) });
        }
        rows.push(row);
      }
      for (let i = 0; i + 1 < rows.length; i++) {
        for (let j = 0; j + 1 < OFFS.length; j++) {
          const a = rows[i][j], b = rows[i + 1][j], c = rows[i + 1][j + 1], d = rows[i][j + 1];
          const col = mix(mix(a.c, b.c, 0.5), mix(c.c, d.c, 0.5), 0.5);
          land.quad([a.x, a.y, a.z], [b.x, b.y, b.z], [c.x, c.y, c.z], [d.x, d.y, d.z], col);
        }
      }
      // Pines beside the road (below the tree line, not on the rock), snowy up high
      for (let i = 0; i < F.length; i += full ? 3 : 6) {
        const f = F[i], sm = start + i * step;
        if (f.y > MT_TREELINE) continue;
        const r = noise2(sm / 7 + side * 13, 5.5);
        if (r < 0.42) continue;
        const off = 10 + noise2(sm / 3, side * 7) * 24;
        const inside = curv[i] * side > 0 ? 0.75 / Math.max(1e-3, Math.abs(curv[i])) : Infinity;
        if (off > inside || (side > 0 && laybyWidthAt(sm) > MT_EDGE)) continue;
        const p = P(f, off * side);
        const y = mountainTerrain(p.x, p.z);
        const k2 = 0.7 + noise2(sm, side) * 0.7;
        pines.push(composeMatrix(p.x, y - 0.2, p.z, sm, k2, k2, k2));
        trunks.push(composeMatrix(p.x, y - 0.2, p.z, 0, k2, k2, k2));
        const snowy = smooth(MT_SNOWLINE - 200, MT_SNOWLINE + 100, y);
        pineCols.push(new THREE.Color().setRGB(0.18 + 0.75 * snowy, 0.36 + 0.6 * snowy, 0.2 + 0.78 * snowy));
      }
    }
    // Guard rails (posts every 4 m, a galvanised band), snow poles up high
    for (const side of full ? ([1, -1] as const) : ([] as const)) {
      const pts: { x: number; y: number; z: number }[] = [];
      for (let i = 0; i < F.length; i++) {
        const sm = start + i * step;
        const off = side > 0 ? Math.max(MT_RAIL, laybyWidthAt(sm) + 0.6) : MT_RAIL;
        pts.push(P(F[i], off * side));
        if (i % 1 === 0) scenery.box(pts[pts.length - 1].x, F[i].y - 0.3, pts[pts.length - 1].z, 0.1, 1.0, 0.1, 0, C.post);
        if (roadSnowAt(F[i].y) > 0.2 && i % 10 === 0) {
          const q = P(F[i], (off + 0.6) * side);
          for (let b = 0; b < 4; b++) scenery.box(q.x, F[i].y + b * 0.45, q.z, 0.07, 0.45, 0.07, 0, b % 2 ? C.poleWhite : C.poleRed);
        }
      }
      scenery.wall(pts, 0.05, 0.42, 0.72, C.rail);
    }
    // Kilometre posts, the hairpin numbers, the signs
    if (full) for (let km = Math.ceil(start / 1000); km * 1000 <= end; km++) {
      if (km === 0) continue;
      const f = mtFrame(km * 1000);
      const p = P(f, (MT_RAIL + 0.7));
      scenery.box(p.x, f.y, p.z, 0.25, 1.0, 0.12, Math.atan2(f.dx, f.dz), C.white, C.roofRed);
      if (km % 5 === 0) signAt(g, scenery, km * 1000 + 15, MT_RAIL + 1.2, label(`km ${km}`, `Sommet ${55 - km} km · ${Math.round(f.y)} m`, '#f8fafc', 420, 130), 2.4, 0.75);
    }
    MT_HAIRPINS.forEach((h, i) => {
      if (!full || h.s0 - 60 < start || h.s0 - 60 >= end) return;
      // (numbered from the top, as on the famous climbs)
      signAt(g, scenery, h.s0 - 60, MT_RAIL + 1.1, label(`Lacet ${MT_HAIRPINS.length - i}`, `${Math.round(mtFrame(h.s0).y)} m · 40 km/h`, '#fde047', 360, 140), 1.6, 0.62);
    });
    if (full && start <= 120 && end > 120) signAt(g, scenery, 120, MT_RAIL + 1.3, label('Route du Mont Givré', 'Sommet 55 km · 1 950 m · 70 km/h', '#38bdf8', 620, 170), 4.2, 1.15);
    const snowS = firstSnowS;
    if (full && start <= snowS - 150 && end > snowS - 150) signAt(g, scenery, snowS - 150, MT_RAIL + 1.3, label('Chaussée enneigée', 'Adhérence réduite · prudence', '#f8fafc', 520, 150), 3.2, 0.92);
    // Wash stations in this piece
    if (full) for (const w of WASH_STATIONS) if (!w.summit && w.s >= start && w.s < end) buildWash(g, scenery, w);
    // The summit
    if (full && end >= MT_PLATEAU_IN_S) buildSummit(g, scenery, paved);

    const add = (b: Buf, mat: THREE.Material, shadows = false) => {
      const m = b.mesh(mat, opts.shadows);
      if (!m) return;
      m.castShadow = shadows && opts.shadows;
      g.add(m);
    };
    add(land, landMaterial);
    add(tarmac, tarmacMaterial);
    add(snowRoad, snowRoadMaterial);
    add(paved, pavedMaterial);
    add(scenery, sceneryMaterial, full);
    const pm = makeInstanced(pineGeo, pineMat, pines, pineCols, { castShadow: opts.shadows && full });
    if (pm) g.add(pm);
    const tm = makeInstanced(trunkGeo, trunkMat, trunks, undefined, { castShadow: false });
    if (tm) g.add(tm);
    return g;
  }

  // --- Wash stations: a canopy over the bay, the pressure washer, the sign, the spray ----------------
  const sprays = new Map<string, THREE.Points>();
  const sprayGeo = (() => {
    const n = 90, pos = new Float32Array(n * 3);
    return { n, pos };
  })();
  void sprayGeo;
  function buildWash(g: THREE.Group, b: Buf, w: WashStation) {
    const c = Math.cos(w.heading), s = Math.sin(w.heading);
    const L = (lx: number, lz: number) => ({ x: w.x + lx * c + lz * s, z: w.z - lx * s + lz * c });
    // the bay's floor (dark, a drain grid), its canopy on four legs
    for (const p of washLegs(w)) b.box(p.x, w.y, p.z, 0.22, 3.6, 0.22, w.heading, C.post);
    const roofC = L(0, 0);
    b.box(roofC.x, w.y + 3.6, roofC.z, 5.4, 0.3, 9.4, w.heading, C.sign, C.white);
    const drain = L(0, 0);
    b.box(drain.x, w.y + 0.01, drain.z, 3.6, 0.02, 7.2, w.heading, C.drain);
    // the washer: a column with its lance on a hook, a coin box
    const col = L(-2.6, -2.6);
    b.box(col.x, w.y, col.z, 0.6, 1.8, 0.5, w.heading, C.yellow);
    b.box(col.x, w.y + 1.1, col.z, 0.64, 0.4, 0.54, w.heading, C.sign);
    // the sign on the roof
    const m = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 0.9), new THREE.MeshBasicMaterial({ map: label('LAVAGE', w.name, '#38bdf8', 560, 140), toneMapped: false }));
    const sp = L(0, 4.75);
    m.position.set(sp.x, w.y + 4.3, sp.z);
    m.rotation.y = w.heading;
    g.add(m);
    const m2 = m.clone();
    const sp2 = L(0, -4.75);
    m2.position.set(sp2.x, w.y + 4.3, sp2.z);
    m2.rotation.y = w.heading + Math.PI;
    g.add(m2);
    // the spray (shown while someone washes)
    const n = 90, pos = new Float32Array(n * 3).fill(-1e4);
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(pg, new THREE.PointsMaterial({ map: getGlowTexture(), color: 0xbfe9ff, size: 0.28, transparent: true, opacity: 0.85, depthWrite: false }));
    pts.frustumCulled = false;
    pts.visible = false;
    pts.userData.station = w;
    g.add(pts);
    sprays.set(w.id, pts);
  }

  // --- The summit: the plateau, its railing, the chalet, the viewpoint, the big sign ----------------
  function buildSummit(g: THREE.Group, b: Buf, paved: Buf) {
    const Y = MT_TOP;
    // the plateau (packed snow), a ring of paving round the turning circle
    const n = 48;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      const P0 = (r: number, a: number): [number, number, number] => [MT_PLATEAU.x + Math.cos(a) * r, Y, MT_PLATEAU.z + Math.sin(a) * r];
      paved.quad(P0(0, a0), P0(MT_PLATEAU.r + 2, a0), P0(MT_PLATEAU.r + 2, a1), P0(0, a1), [0.9, 0.92, 0.95]);
      paved.quad(P0(9, a0), P0(13, a0), P0(13, a1), P0(9, a1), [0.62, 0.66, 0.72]);
    }
    // the railing round it, open where the road comes in
    const f = mtFrame(MT_PLATEAU_IN_S);
    const g1 = { x: f.x + f.rx * MT_RAIL, z: f.z + f.rz * MT_RAIL }, g2 = { x: f.x - f.rx * MT_RAIL, z: f.z - f.rz * MT_RAIL };
    const ring = plateauRing(Math.atan2(g1.z - MT_PLATEAU.z, g1.x - MT_PLATEAU.x), Math.atan2(g2.z - MT_PLATEAU.z, g2.x - MT_PLATEAU.x));
    b.wall(ring.map((p) => ({ x: p.x, y: Y, z: p.z })), 0.05, 0.5, 1.05, C.wood);
    for (let i = 0; i < ring.length; i += 2) b.box(ring[i].x, Y, ring[i].z, 0.14, 1.1, 0.14, 0, C.woodDark);
    // the chalet (stone base, wooden walls, a red roof with snow on it) and the viewpoint's telescope
    for (const box of summitBoxes()) {
      const cx = (box.x0 + box.x1) / 2, cz = (box.z0 + box.z1) / 2, w = box.x1 - box.x0, d = box.z1 - box.z0;
      if (box.kind === 'chalet') {
        b.box(cx, Y, cz, w, 1.2, d, 0, C.stone);
        b.box(cx, Y + 1.2, cz, w - 0.3, box.h - 1.2 - 2.2, d - 0.3, 0, C.wood);
        b.box(cx, Y + box.h - 2.2, cz, w + 1.6, 0.4, d + 1.6, 0, C.roofRed, SNOW);
        b.box(cx, Y + box.h - 1.8, cz, w * 0.6, 1.8, d + 1.2, 0, C.roofRed, SNOW);
        for (const sx of [-1, 1]) b.box(cx + sx * (w / 2 + 0.02), Y + 1.6, cz, 0.06, 1.3, 1.8, 0, rgb(0xfde68a));
      } else {
        b.box(cx, Y, cz, 0.25, 1.2, 0.25, 0, C.post);
        b.box(cx, Y + 1.2, cz + 0.2, 0.22, 0.22, 0.8, 0.3, C.post);
      }
    }
    // the summit's sign, the flag
    const s = new THREE.Mesh(new THREE.PlaneGeometry(6.5, 2), new THREE.MeshBasicMaterial({ map: label('MONT GIVRÉ', 'Sommet · 1 950 m · Route du Mont Givré 55 km', '#f8fafc', 700, 210), toneMapped: false }));
    const u = MT_FLANK.u;
    const sx = MT_PLATEAU.x + u.x * 18 + MT_FLANK.n.x * 14, sz = MT_PLATEAU.z + u.z * 18 + MT_FLANK.n.z * 14;
    s.position.set(sx, Y + 2.4, sz);
    s.lookAt(MT_PLATEAU.x, Y + 2.4, MT_PLATEAU.z);
    g.add(s);
    for (const e of [-3, 3]) b.box(sx + MT_FLANK.n.x * e * 0, Y, sz, 0.15, 1.4, 0.15, 0, C.woodDark);
    b.box(MT_PLATEAU.x, Y + 1.6, MT_PLATEAU.z, 0.12, 7, 0.12, 0, C.post);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.1), new THREE.MeshStandardMaterial({ color: 0xdc2626, side: THREE.DoubleSide }));
    flag.position.set(MT_PLATEAU.x + 0.9, Y + 7.8, MT_PLATEAU.z);
    flag.userData.flag = true;
    g.add(flag);
    // the island of the turning circle (packed snow, a small fir with lights)
    b.box(MT_PLATEAU.x, Y, MT_PLATEAU.z, 1, 1.6, 1, 0, C.post);
    const wash = WASH_STATIONS.find((w) => w.summit);
    if (wash) buildWash(g, b, wash);
  }

  /** Built pieces: their group and whether in full detail (near) or plain (road and land only, farther). */
  const lod = new Map<number, boolean>();
  const free = (k: number) => {
    const have = built.get(k);
    if (!have) return;
    group.remove(have);
    have.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points) {
        o.geometry.dispose();
        const mat = o.material as THREE.Material;
        if (mat !== landMaterial && mat !== tarmacMaterial && mat !== snowRoadMaterial && mat !== pavedMaterial && mat !== sceneryMaterial && mat !== pineMat && mat !== trunkMat) mat.dispose();
      }
    });
    for (const [id, p] of sprays) if (!p.parent || p.parent === have) sprays.delete(id);
    built.delete(k);
    lod.delete(k);
  };
  const NEAR = 260;
  const update = (x: number, z: number, view: number) => {
    const reach = Math.max(450, Math.min(view + 100, 900));
    // what each piece should be: nearest first, at most two built per frame (no hitch)
    const wants: { k: number; d: number; full: boolean }[] = [];
    for (let k = 0; k < centres.length; k++) {
      const c = centres[k];
      const d = Math.hypot(c.x - x, c.z - z) - c.r;
      const have = built.has(k);
      if (d > reach + (have ? 150 : 0)) {
        if (have) free(k);
        continue;
      }
      const full = d < NEAR + (lod.get(k) ? 60 : 0);
      if (!have || lod.get(k) !== full) wants.push({ k, d, full });
    }
    wants.sort((a, b) => a.d - b.d);
    for (const w of wants.slice(0, 2)) {
      const g = buildChunk(w.k, w.full);
      if (built.has(w.k)) free(w.k);
      group.add(g);
      built.set(w.k, g);
      lod.set(w.k, w.full);
    }
  };

  const animate = (dt: number, time: number, washing: Set<string>) => {
    for (const [id, pts] of sprays) {
      const on = washing.has(id);
      pts.visible = on;
      if (!on) continue;
      const w = pts.userData.station as WashStation;
      const arr = (pts.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
      const c = Math.cos(w.heading), s = Math.sin(w.heading);
      for (let i = 0; i < arr.length / 3; i++) {
        // a fan of water from the lance, falling, lit from the canopy
        const t = (time * 1.6 + i / 30) % 1;
        const a = (i % 15) / 15 - 0.5;
        const lx = 1.6 - t * 2.2 + Math.sin(i * 12.9) * 0.2, lz = a * 2.6 + Math.sin(time * 3 + i) * 0.2;
        arr[i * 3] = w.x + lx * c + lz * s;
        arr[i * 3 + 1] = w.y + 1.4 + t * 0.6 - t * t * 1.6;
        arr[i * 3 + 2] = w.z - lx * s + lz * c;
      }
      (pts.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
    // (the summit's flag, only while its piece is built)
    for (const g of built.values()) for (const o of g.children) if (o.userData.flag) o.rotation.y = Math.sin(time * 2) * 0.35;
    void dt;
  };

  return { group, landMaterials: [landMaterial, farMaterial], update, animate, built: () => built.size };
}

/** Where the road first gets snowy (s). */
const firstSnowS = (() => {
  for (let s = 0; s < MT_LENGTH; s += 50) if (roadSnowAt(mtFrame(s).y) > 0.5) return s;
  return MT_LENGTH;
})();

/** The plateau's railing from angle a1 round the far side to a2 (world points). */
function plateauRing(a1: number, a2: number): { x: number; z: number }[] {
  let b = a2;
  while (b <= a1) b += Math.PI * 2;
  // (the long way round: away from the road's opening)
  const span = b - a1;
  const from = span < Math.PI ? b : a1, to = span < Math.PI ? a1 + Math.PI * 2 : b;
  const out: { x: number; z: number }[] = [];
  const n = 40;
  const r = MT_PLATEAU.r + 0.8;
  for (let i = 0; i <= n; i++) {
    const a = from + ((to - from) * i) / n;
    out.push({ x: MT_PLATEAU.x + Math.cos(a) * r, z: MT_PLATEAU.z + Math.sin(a) * r });
  }
  return out;
}

/** The summit's buildings (world boxes, height above the plateau). */
export function summitBoxes(): { x0: number; x1: number; z0: number; z1: number; h: number; kind: 'chalet' | 'scope' }[] {
  const u = MT_FLANK.u, n = MT_FLANK.n;
  const c = { x: MT_PLATEAU.x + u.x * 24 + n.x * -22, z: MT_PLATEAU.z + u.z * 24 + n.z * -22 };
  const v = { x: MT_PLATEAU.x + u.x * 40, z: MT_PLATEAU.z + u.z * 40 };
  void MT_PEAK;
  return [
    { x0: c.x - 6, x1: c.x + 6, z0: c.z - 4.5, z1: c.z + 4.5, h: 7.5, kind: 'chalet' },
    { x0: v.x - 0.3, x1: v.x + 0.3, z0: v.z - 0.3, z1: v.z + 0.3, h: 1.5, kind: 'scope' },
  ];
}
/** The four legs of a wash station's canopy (world). */
export function washLegs(w: WashStation): { x: number; z: number }[] {
  const c = Math.cos(w.heading), s = Math.sin(w.heading);
  return [[-2.5, -4.5], [2.5, -4.5], [-2.5, 4.5], [2.5, 4.5]].map(([lx, lz]) => ({ x: w.x + lx * c + lz * s, z: w.z - lx * s + lz * c }));
}
void LAYBY_TAPER;
