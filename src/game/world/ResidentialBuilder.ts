// The Quartier des Cèdres in 3D (data/residential.ts): its streets with their
// kerbs and pavements, the land between them (meadows, fields, woods), the
// lamps, the trees, the STOP signs and name plates, the hedge round it all and
// the arch at its gate; the homes (data/residentialLots.ts) on their lots,
// with their lawn, drive, letter box, pool, and the HoverHome sign of those
// for sale.
//
// Collisions are there from the start. What is seen is built by tiles of
// 500 m as the rider comes near, and freed when far.
import * as THREE from 'three';
import { addSnowLayer } from '../engine/SnowLayer';
import {
  RES, RES_BOUNDS, RES_EDGES, RES_GATE_HALF, RES_JUNCTIONS, RES_KERB, RES_LAMPS, RES_LIMIT, RES_LIMIT_MAIN, RES_NAME, RES_ROUNDABOUT,
  RES_STREETS, RES_WALK, onResStreet, resJunction, resLand, resStreetName, resWoodTrees, streetRect,
} from '../../data/residential';
import { FACING_DIR as FACE } from '../../data/erablesLots';
import { LOT_W, RES_HOMES, RES_TREES, homeToLocal, type ResHome } from '../../data/residentialLots';
import { ADDRESS_PANEL, FRONT_OUT, planOf, type Box3, type HomePlan, type Layer } from '../../data/homePlan';
import type { HoverboardCustomization } from '../../types';
import { boardLook, createBoardMesh, type BoardMesh } from '../engine/BoardMesh';
import type { ColliderRef } from '../engine/CollisionSystem';
import { CollisionWorld } from '../engine/CollisionSystem';
import { houseToLocal } from './HouseModel';
import { ACCENTS, houseTris, type HouseTris, type Tris } from './ModernHouse';
import { Buf, rgb, type RGB, type V3 } from './HighwayBuilder';
import { ART_COUNT, artUv, createArtAtlas, createTvScreenTexture } from './houseArt';
import { PLAQUE, createAddressAtlas, numberGlyphs, plaqueGlyphs, type PlaqueGlyph } from './addressPlaque';
import { composeMatrix, makeInstanced } from './geometry';
import { PLATE_STEP, ROAD_SIGNS, STOP_DISTRICT, type SignKind } from './roadSigns';
import { createAsphaltTexture, createLabelTexture, createRoadSignTexture, createStopSignTexture } from './textures';

export interface ResidentialBuildResult {
  group: THREE.Group;
  lightHeads: THREE.Vector3[];
  /** The ground of the district (it whitens under the snow): the land and pavements, the streets, what stands. */
  groundMaterials: THREE.MeshStandardMaterial[];
  /** Night: 0 (day) … 1; lights the lamps. Builds / frees the tiles with the distance. */
  update(x: number, z: number, viewDistance: number, night: number): void;
  /** Number of tiles built (tests, debug). */
  built(): number;
  /** The player's home (its sign says so), or null. */
  setOwned(id: number | null): void;
  /** The homes other players have (HoverHome's register). */
  setTaken(ids: ReadonlySet<number>): void;
  /** How far a home's front door and garage door are open (0 … 1): drawn, and their colliders. */
  setDoors(id: number, door: number, garage: number): void;
  /** The home the rider is at: its furniture, the boards in its garage (switched off). */
  setActive(id: number | null, boards: { id: number; custom?: HoverboardCustomization | null }[]): void;
  /** The board of the garage's rack a ray hits first (its id, how far), or null. */
  pickBoard(ray: THREE.Raycaster): { id: number; distance: number } | null;
  /** The active home's TV: lit (a video plays) or off. */
  setTv(on: boolean): void;
  /** The active home's lit TV screen (null: none built). */
  tvScreen(): THREE.Mesh | null;
}

const K = RES_KERB;
const TILE = 500;
const B = RES_BOUNDS;
const NX = Math.round((B.x1 - B.x0) / TILE), NZ = Math.round((B.z1 - B.z0) / TILE);
const C = {
  walk: rgb(0x9a958a), kerb: rgb(0x77736a), meadow: rgb(0x4a8a33), wood: rgb(0x365f29), field: rgb(0x8c8a48), line: rgb(0xeeeeea),
  hedge: rgb(0x24502a), stone: rgb(0xb7ab98), slate: rgb(0x5b616b), pole: rgb(0x3b4048), white: rgb(0xf7f5ef), metal: rgb(0x9ca3af), plate: rgb(0x15171a),
  bark: rgb(0x6b4a2e), soil: rgb(0x5a3d28), lawn: rgb(0x4f9636), drive: rgb(0xc9c2b3), paving: rgb(0xd8c9a8), water: rgb(0x4aa3c7), bin: rgb(0x2f6b4a),
};
const FLOWERS = [0xe84a5f, 0xf7c948, 0xb565d9, 0xf58ac0, 0xffffff];
const hash = (a: number, b: number) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
type Rect = { x0: number; x1: number; z0: number; z1: number };

/** The square round the roundabout: drawn by 1 m cells (its ring is round), the rest by the cells between the streets' edges. */
const RB = RES_ROUNDABOUT, SQ = 24;
const inSquare = (x: number, z: number) => Math.abs(x - RB.x) < SQ && Math.abs(z - RB.z) < SQ;
/** What the ground is at a local point: 0 a roadway, 1 a pavement, 2 the land. */
const groundClass = (x: number, z: number) => (onResStreet(x, z) ? 0 : onResStreet(x, z, RES_WALK) ? 1 : 2);

/** Where the ground changes (local): the streets' and pavements' edges, the bounds, the roundabout's square, every 50 m. */
const breaks = (axis: 'x' | 'z'): number[] => {
  const out = new Set<number>();
  for (const s of RES_STREETS) for (const g of [0, RES_WALK]) {
    const r = streetRect(s, g);
    if (axis === 'x') out.add(r.x0).add(r.x1);
    else out.add(r.z0).add(r.z1);
  }
  const c = axis === 'x' ? RB.x : RB.z;
  out.add(c - SQ).add(c + SQ);
  const [lo, hi] = axis === 'x' ? [B.x0, B.x1] : [B.z0, B.z1];
  for (let v = lo; v <= hi; v += 50) out.add(v);
  return [...out].filter((v) => v >= lo && v <= hi).sort((a, b) => a - b);
};
const XB = breaks('x'), ZB = breaks('z');

/** The hedge round the district, open at the gate (local polylines). */
function boundary(): { x: number; z: number }[][] {
  return [
    [{ x: -RES_GATE_HALF, z: B.z1 }, { x: B.x0, z: B.z1 }, { x: B.x0, z: B.z0 }, { x: B.x1, z: B.z0 }, { x: B.x1, z: B.z1 }, { x: RES_GATE_HALF, z: B.z1 }],
  ];
}

/** STOP lines and signs (local): where the edges stop before a junction. */
function stopSpots(): { line: { x: number; z: number; w: number; h: number }; cross: { x: number; z: number; h: number }[]; sign: { x: number; z: number; h: number } }[] {
  const out: ReturnType<typeof stopSpots> = [];
  for (const e of RES_EDGES) {
    for (const end of [0, 1]) {
      if (!(end === 0 ? e.stopA : e.stopB)) continue;
      const j = resJunction(end === 0 ? e.a : e.b);
      const p = end === 0 ? e.pts[1] : e.pts[e.pts.length - 2];
      const l = Math.hypot(p.x - j.x, p.z - j.z) || 1, dx = (p.x - j.x) / l, dz = (p.z - j.z) / l;
      // (traffic arrives heading (-dx, -dz), in the lane on its right)
      const rx = dz, rz = -dx, d = j.box - 0.2;
      out.push({
        line: { x: j.x + dx * d + rx * e.lane, z: j.z + dz * d + rz * e.lane, w: e.half - 0.3, h: Math.atan2(rx, rz) + Math.PI / 2 },
        cross: [-2, -1, 0, 1, 2].map((k) => ({ x: j.x + dx * (d + 2.6) + rx * k * 1.3, z: j.z + dz * (d + 2.6) + rz * k * 1.3, h: Math.atan2(dx, dz) })),
        sign: { x: j.x + dx * (d + 0.6) + rx * (e.half + 0.9), z: j.z + dz * (d + 0.6) + rz * (e.half + 0.9), h: Math.atan2(dx, dz) },
      });
    }
  }
  return out;
}

/** The hedge round a lot (sides and back; local segments). */
function hedgeOf(h: ResHome): [{ x: number; z: number }, { x: number; z: number }][] {
  const f = h.d / 2 + 10 - 1, b = f - 52 + 1.5, w = LOT_W / 2 - 0.6;
  const P = (x: number, z: number) => homeToLocal(h, x, z);
  return [[P(-w, f - 3), P(-w, b)], [P(-w, b), P(w, b)], [P(w, b), P(w, f - 3)]];
}
/** The letter box (at the pavement, beside the drive), the HoverHome sign of a home for sale (local). */
const mailbox = (h: ResHome) => homeToLocal(h, h.garageX + (h.garageX > 0 ? 2.6 : -2.6), h.d / 2 + 9.4);
const saleSign = (h: ResHome) => homeToLocal(h, h.garageX > 0 ? -LOT_W / 2 + 7 : LOT_W / 2 - 7, h.d / 2 + 8.6);

export function buildResidential(scene: THREE.Scene, collisions: CollisionWorld, opts: { shadows: boolean; lightPoolMaterial?: THREE.Material; detail?: number }): ResidentialBuildResult {
  const group = new THREE.Group();
  group.name = 'residential';
  group.position.set(RES.x, 0, RES.z);
  scene.add(group);
  const W = (x: number, z: number) => ({ x: x + RES.x, z: z + RES.z });
  const tileOf = (x: number, z: number) => {
    const i = Math.min(NX - 1, Math.max(0, Math.floor((x - B.x0) / TILE))), j = Math.min(NZ - 1, Math.max(0, Math.floor((z - B.z0) / TILE)));
    return j * NX + i;
  };
  const byTile = <T extends { x: number; z: number }>(list: T[]): T[][] => {
    const out: T[][] = Array.from({ length: NX * NZ }, () => []);
    for (const p of list) out[tileOf(p.x, p.z)].push(p);
    return out;
  };

  // --- What stands, sorted by tiles; the woods' trees once for all -----------------------------------
  const woods: { x: number; z: number; k: number; fir: boolean }[][] = [];
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) woods.push(resWoodTrees(B.x0 + i * TILE, B.z0 + j * TILE, TILE));
  const lampsT = byTile(RES_LAMPS), treesT = byTile(RES_TREES), homesT = byTile(RES_HOMES);
  const stops = stopSpots();
  const stopsT = byTile(stops.map((s) => ({ ...s, x: s.sign.x, z: s.sign.z })));
  const plates = RES_JUNCTIONS.filter((j) => j.kind === 'cross').map((j) => {
    const names = [...new Set(RES_EDGES.filter((e) => e.a === j.id || e.b === j.id).map((e) => resStreetName(e.street)))].slice(0, 2);
    // (the corner south-east of the crossing, past the pavement)
    const half = j.x === 0 ? 6 : 4.5;
    return { x: j.x + half + RES_WALK + 0.6, z: j.z + 4.5 + RES_WALK + 0.6, names };
  });
  const platesT = byTile(plates);

  // --- Collisions (always there) ---------------------------------------------------------------------
  /** A box of the house frame as a collider (world). */
  const frameBox = (h: ResHome, b: Box3, tag: 'building' | 'prop' | 'barrier', top = K + b.y1, base?: number) => {
    const a = homeToLocal(h, b.x0, b.z0), c = homeToLocal(h, b.x1, b.z1);
    return collisions.addBox(Math.min(a.x, c.x) + RES.x, Math.max(a.x, c.x) + RES.x, Math.min(a.z, c.z) + RES.z, Math.max(a.z, c.z) + RES.z, top, tag, base);
  };
  /** The doors' colliders (top below the ground: open), with their top when shut. */
  const gates = new Map<number, { door: ColliderRef; garage: ColliderRef; doorTop: number; garageTop: number }>();
  /** A home's walls (their openings left out), railings, furniture, its two doors. */
  const homeColliders = (h: ResHome) => {
    const p = planOf(h);
    for (const c of p.colliders) frameBox(h, c, c.tag, K + c.y1, c.base !== undefined ? K + c.base : undefined);
    const D = p.door, GD = p.garageDoor;
    const doorTop = K + D.y1 + 0.6, garageTop = K + GD.y1 + 0.6;
    gates.set(h.id, {
      door: frameBox(h, { ...D, z0: p.doorZ - 0.22, z1: p.doorZ + 0.04 }, 'building', doorTop),
      garage: frameBox(h, { ...GD, z0: p.garageZ - 0.25, z1: p.garageZ + 0.05 }, 'building', garageTop),
      doorTop, garageTop,
    });
  };
  for (const pts of boundary()) collisions.addPolyline(pts.map((p) => W(p.x, p.z)), 0.8, 60, 'barrier');
  for (const sx of [-1, 1]) collisions.addCircle(RES.x + sx * (RES_GATE_HALF + 0.3), RES.z + B.z1, 1.0, 60, 'building');
  for (const l of RES_LAMPS) collisions.addCircle(l.x + RES.x, l.z + RES.z, 0.14, K + 4.8, 'pole');
  for (const h of RES_HOMES) {
    homeColliders(h);
    if (h.hedge) for (const [a, b] of hedgeOf(h)) collisions.addSegment(a.x + RES.x, a.z + RES.z, b.x + RES.x, b.z + RES.z, 0.4, K + 1.3, 'prop');
    const m = mailbox(h);
    collisions.addCircle(m.x + RES.x, m.z + RES.z, 0.2, K + 1.2, 'prop');
    if (h.forSale) {
      const sg = saleSign(h);
      collisions.addCircle(sg.x + RES.x, sg.z + RES.z, 0.12, K + 2.2, 'pole');
    }
  }
  for (const t of RES_TREES) collisions.addCircle(t.x + RES.x, t.z + RES.z, 0.3, K + 5, 'tree');
  for (const tile of woods) for (const t of tile) collisions.addCircle(t.x + RES.x, t.z + RES.z, 0.3 * t.k, K + 6, 'tree');
  for (const p of plates) collisions.addCircle(p.x + RES.x, p.z + RES.z, 0.08, K + ROAD_SIGNS.plate.up + PLATE_STEP, 'pole');
  for (const s of stops) collisions.addCircle(s.sign.x + RES.x, s.sign.z + RES.z, 0.07, K + STOP_DISTRICT.pole, 'pole');
  collisions.addCircle(RES.x + RB.x, RES.z + RB.z, RB.island - 0.3, K + 0.6, 'barrier');
  const lightHeads = RES_LAMPS.map((l) => new THREE.Vector3(l.x + Math.cos(l.h) * 1.0 + RES.x, K + 4.6, l.z - Math.sin(l.h) * 1.0 + RES.z));

  // --- Materials ---------------------------------------------------------------------------------------
  const matte = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const ground = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  const roadMat = new THREE.MeshStandardMaterial({ map: createAsphaltTexture(), roughness: 0.88, metalness: 0.02 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, emissive: 0xffd9a0, emissiveIntensity: 0 });
  const glassMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.3 });
  const litMat = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xffc56b, emissiveIntensity: 0, roughness: 0.4 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5b4632, roughness: 1 });
  const crownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true });
  addSnowLayer(crownMat, 1);
  const trunkGeo = new THREE.CylinderGeometry(0.2, 0.3, 2.6, 5).translate(0, 1.3, 0);
  const crownGeo = new THREE.IcosahedronGeometry(2.3, 0).scale(1, 0.95, 1).translate(0, 4.3, 0);
  const firGeo = new THREE.ConeGeometry(2.0, 7.2, 7).translate(0, 5.2, 0);
  const signBack = new THREE.MeshStandardMaterial({ color: 0x1e3a2a, roughness: 0.6 });
  const stopTex = createStopSignTexture();
  const stopMat = new THREE.MeshStandardMaterial({ map: stopTex, emissiveMap: stopTex, emissive: 0xffffff, emissiveIntensity: 0.15, transparent: true, alphaTest: 0.5 });
  const stopFace = new THREE.CircleGeometry(STOP_DISTRICT.r, 8, Math.PI / 8).translate(0, K + STOP_DISTRICT.y, 0.04);
  const shared = new Set<THREE.BufferGeometry>([trunkGeo, crownGeo, firGeo, stopFace]);
  // the addresses: one atlas (digits, street names) for every home
  const atlas = createAddressAtlas([...new Set(RES_HOMES.map((h) => h.streetName))]);
  const plaqueMat = new THREE.MeshStandardMaterial({ map: atlas.texture, emissiveMap: atlas.texture, emissive: 0xffffff, emissiveIntensity: 0, alphaTest: 0.45, roughness: 0.55, metalness: 0.1 });
  const labels = new Map<string, THREE.CanvasTexture>();
  const label = (t: string, sub: string, color: string, w: number, h: number) => {
    const k = `${t}|${sub}|${color}`;
    let tex = labels.get(k);
    if (!tex) labels.set(k, (tex = createLabelTexture(t, sub, color, w, h)));
    return tex;
  };
  /** A road sign's face (roadSigns.ts). */
  const roadLabel = (t: string, sub: string, color: string, kind: SignKind) => {
    let tex = labels.get(t);
    if (!tex) labels.set(t, (tex = createRoadSignTexture(t, sub, color, kind)));
    return tex;
  };
  const faceMats = new Map<THREE.Texture, THREE.Material>();
  /** A sign board with a label (both faces), on a post. */
  const board = (g: THREE.Group, x: number, y: number, z: number, heading: number, w: number, h: number, tex: THREE.Texture, post = true, depth = 0.08) => {
    let fm = faceMats.get(tex);
    if (!fm) faceMats.set(tex, (fm = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })));
    const s = new THREE.Group();
    s.position.set(x, 0, z);
    s.rotation.y = heading;
    for (const sg of [1, -1]) {
      const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), fm);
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
  const addMeshes = (g: THREE.Group, G: Buf, R: Buf, S: Buf, L?: Buf) => {
    for (const [buf, mat, cast] of [[G, ground, false], [R, roadMat, false], [S, matte, true]] as const) {
      const me = buf.mesh(mat, opts.shadows);
      if (!me) continue;
      me.castShadow = cast && opts.shadows;
      g.add(me);
    }
    const lm = L?.mesh(lampMat);
    if (lm) g.add(lm);
  };

  // --- Always there: the hedge, the arch at the gate ----------------------------------------------------
  {
    const g = new THREE.Group();
    const G = new Buf(0, 0), S = new Buf(0, 0);
    for (const pts of boundary()) S.wall(pts.map((p) => ({ x: p.x, y: 0, z: p.z })), 0.8, 0, 2.7, C.hedge);
    const z = B.z1;
    for (const sx of [-1, 1]) {
      S.box(sx * (RES_GATE_HALF + 0.3), 0, z, 1.6, 6.8, 1.6, 0, C.stone);
      S.box(sx * (RES_GATE_HALF + 0.3), 6.8, z, 2, 0.4, 2, 0, C.slate);
      // flower boxes along the hedge, outside
      for (let i = 0; i < 4; i++) S.box(sx * (RES_GATE_HALF + 3 + i * 1.2), 0, z + 1.6, 0.9, 0.35, 0.9, 0, C.soil, rgb(FLOWERS[(i + (sx > 0 ? 2 : 0)) % FLOWERS.length]));
    }
    S.box(0, 6.4, z, 2 * RES_GATE_HALF + 2.4, 2.3, 0.9, 0, C.stone);
    S.box(0, 8.7, z, 2 * RES_GATE_HALF + 3.4, 0.3, 1.3, 0, C.slate);
    board(g, 0, 7.55, z, 0, ROAD_SIGNS.arch.w, ROAD_SIGNS.arch.h, roadLabel(RES_NAME.toUpperCase(), `bienvenue · boulevard ${RES_LIMIT_MAIN} · rues ${RES_LIMIT}`, '#22c55e', ROAD_SIGNS.arch), false, 1.0);
    addMeshes(g, G, new Buf(0, 0), S);
    group.add(g);
  }

  // --- A tile -------------------------------------------------------------------------------------------
  const build = (ti: number): THREE.Group => {
    const g = new THREE.Group();
    const G = new Buf(0, 0), R = new Buf(0, 0), S = new Buf(0, 0), L = new Buf(0, 0), A = new Buf(0, 0);
    const i0 = ti % NX, j0 = Math.floor(ti / NX);
    const t: Rect = { x0: B.x0 + i0 * TILE, x1: B.x0 + (i0 + 1) * TILE, z0: B.z0 + j0 * TILE, z1: B.z0 + (j0 + 1) * TILE };
    const flat = (r: Rect, y: number, c: RGB, buf = G) => buf.quad([r.x0, y, r.z1], [r.x1, y, r.z1], [r.x1, y, r.z0], [r.x0, y, r.z0], c);
    const road = (r: Rect) => R.quad([r.x0, 0.02, r.z1], [r.x1, 0.02, r.z1], [r.x1, 0.02, r.z0], [r.x0, 0.02, r.z0], [1, 1, 1], [0, 1, 0], [[r.x0 / 8, r.z1 / 8], [r.x1 / 8, r.z1 / 8], [r.x1 / 8, r.z0 / 8], [r.x0 / 8, r.z0 / 8]]);
    const land = (x: number, z: number): RGB => {
      const c = C[resLand(x, z)], v = 0.94 + hash(Math.floor(x / 50), Math.floor(z / 50)) * 0.1;
      return [c[0] * v, c[1] * v, c[2] * v];
    };
    /** Kerb face on the line a→b, facing (nx, nz) (into the roadway). */
    const kerb = (ax: number, az: number, bx: number, bz: number, nx: number, nz: number) => G.quad([ax, 0, az], [bx, 0, bz], [bx, K, bz], [ax, K, az], C.kerb, [nx, 0, nz]);

    // The ground: cells between the edges of the streets (the roundabout's square by 1 m cells)
    {
      const xs = [t.x0, ...XB.filter((v) => v > t.x0 && v < t.x1), t.x1], zs = [t.z0, ...ZB.filter((v) => v > t.z0 && v < t.z1), t.z1];
      const nx = xs.length - 1, nz = zs.length - 1;
      const cls = new Int8Array(nx * nz);
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const x = (xs[i] + xs[i + 1]) / 2, z = (zs[j] + zs[j + 1]) / 2;
        const c = inSquare(x, z) ? 3 : groundClass(x, z);
        cls[j * nx + i] = c;
        const r = { x0: xs[i], x1: xs[i + 1], z0: zs[j], z1: zs[j + 1] };
        if (c === 0) road(r);
        else if (c === 1) flat(r, K, C.walk);
        else if (c === 2) flat(r, K, land(x, z));
      }
      // (a neighbour across the tile's edge: its class from a point just over it)
      const across = (x: number, z: number) => (inSquare(x, z) ? 3 : groundClass(x, z));
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        if (cls[j * nx + i] !== 0) continue;
        const x0 = xs[i], x1 = xs[i + 1], z0 = zs[j], z1 = zs[j + 1], xm = (x0 + x1) / 2, zm = (z0 + z1) / 2;
        const w = i > 0 ? cls[j * nx + i - 1] : across(x0 - 0.05, zm);
        const e = i < nx - 1 ? cls[j * nx + i + 1] : across(x1 + 0.05, zm);
        const n = j > 0 ? cls[(j - 1) * nx + i] : across(xm, z0 - 0.05);
        const s = j < nz - 1 ? cls[(j + 1) * nx + i] : across(xm, z1 + 0.05);
        if (w === 1 || w === 2) kerb(x0, z0, x0, z1, 1, 0);
        if (e === 1 || e === 2) kerb(x1, z0, x1, z1, -1, 0);
        if (n === 1 || n === 2) kerb(x0, z0, x1, z0, 0, 1);
        if (s === 1 || s === 2) kerb(x0, z1, x1, z1, 0, -1);
      }
      // the roundabout's square
      const qx0 = Math.max(t.x0, RB.x - SQ), qx1 = Math.min(t.x1, RB.x + SQ), qz0 = Math.max(t.z0, RB.z - SQ), qz1 = Math.min(t.z1, RB.z + SQ);
      for (let z = qz0; z < qz1; z++) for (let x = qx0; x < qx1; x++) {
        const c = groundClass(x + 0.5, z + 0.5);
        const r = { x0: x, x1: x + 1, z0: z, z1: z + 1 };
        if (c === 0) road(r);
        else flat(r, K, c === 1 ? C.walk : C.meadow);
        for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
          const ox = x + 0.5 + dx, oz = z + 0.5 + dz, o = groundClass(ox, oz);
          // (faces drawn by the roadway's cell; by this one when the roadway is outside the square)
          const road0 = c === 0 && o !== 0, road1 = c !== 0 && o === 0 && !inSquare(ox, oz);
          if (!road0 && !road1) continue;
          const sg = road0 ? 1 : -1;
          if (dx) {
            const ex = dx < 0 ? x : x + 1;
            kerb(ex, z, ex, z + 1, -dx * sg, 0);
          } else {
            const ez = dz < 0 ? z : z + 1;
            kerb(x, ez, x + 1, ez, 0, -dz * sg);
          }
        }
      }
    }

    // Road markings: centre lines on the boulevard and the avenues, STOP lines and crossings
    const inT = (x: number, z: number) => x >= t.x0 && x < t.x1 && z >= t.z0 && z < t.z1;
    const nearBox = (x: number, z: number) => RES_JUNCTIONS.some((jn) => Math.abs(x - jn.x) < jn.box + 2 && Math.abs(z - jn.z) < jn.box + 2);
    for (const st of RES_STREETS) {
      if (!st.main && !st.avenue) continue;
      const alongX = st.a.z === st.b.z;
      const a0 = alongX ? Math.min(st.a.x, st.b.x) : Math.min(st.a.z, st.b.z), a1 = alongX ? Math.max(st.a.x, st.b.x) : Math.max(st.a.z, st.b.z);
      for (let a = a0 + 2; a + 3 <= a1; a += 9) {
        const x = alongX ? a + 1.5 : st.a.x, z = alongX ? st.a.z : a + 1.5;
        if (!inT(x, z) || nearBox(x, z) || (!alongX && z > -8)) continue;
        flat(alongX ? { x0: a, x1: a + 3, z0: z - 0.08, z1: z + 0.08 } : { x0: x - 0.08, x1: x + 0.08, z0: a, z1: a + 3 }, 0.04, C.line);
      }
    }
    {
      const ts = stopsT[ti];
      for (const s of ts) {
        G.box(s.line.x, 0.03, s.line.z, s.line.w, 0.012, 0.4, s.line.h, C.line);
        for (const c of s.cross) G.box(c.x, 0.03, c.z, 0.6, 0.012, 2.4, c.h, C.line);
        S.box(s.sign.x, K, s.sign.z, 0.07, STOP_DISTRICT.pole, 0.07, 0, C.metal);
      }
      const inst = makeInstanced(stopFace, stopMat, ts.map((s) => composeMatrix(s.sign.x, 0, s.sign.z, s.sign.h)), undefined, { castShadow: false });
      if (inst) g.add(inst);
    }

    // Lamps (a post, an arm over the road, the lamp) and their pools of light
    const lamps = lampsT[ti];
    for (const l of lamps) {
      S.box(l.x, K, l.z, 0.14, 4.6, 0.14, 0, C.pole);
      S.box(l.x + Math.cos(l.h) * 0.5, K + 4.5, l.z - Math.sin(l.h) * 0.5, 1.2, 0.08, 0.1, l.h, C.pole);
      L.box(l.x + Math.cos(l.h) * 1.0, K + 4.32, l.z - Math.sin(l.h) * 1.0, 0.55, 0.16, 0.4, l.h, C.white);
    }
    if (opts.lightPoolMaterial && lamps.length) {
      const pool = makeInstanced(new THREE.PlaneGeometry(14, 14).rotateX(-Math.PI / 2), opts.lightPoolMaterial, lamps.map((l) => composeMatrix(l.x + Math.cos(l.h) * 1.6, K + 0.05, l.z - Math.sin(l.h) * 1.6)), undefined, { castShadow: false, receiveShadow: false });
      if (pool) {
        pool.renderOrder = 2;
        g.add(pool);
      }
    }

    // Name plates at the crossings
    for (const p of platesT[ti]) p.names.forEach((n, i) => board(g, p.x, K + ROAD_SIGNS.plate.up + i * PLATE_STEP, p.z, i ? Math.PI / 2 : 0, ROAD_SIGNS.plate.w, ROAD_SIGNS.plate.h, roadLabel(n, '', '#e2e8f0', ROAD_SIGNS.plate), i === 0));

    // The roundabout's island: a low stone ring, flowers, a big cedar in the middle
    if (inT(RB.x - 0.01, RB.z) || inT(RB.x, RB.z)) {
      const r0 = RB.island - 2.5;
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2, b = ((i + 1) / 24) * Math.PI * 2;
        S.wall([{ x: RB.x + Math.cos(a) * r0, y: K, z: RB.z + Math.sin(a) * r0 }, { x: RB.x + Math.cos(b) * r0, y: K, z: RB.z + Math.sin(b) * r0 }], 0.2, 0, 0.45, C.stone);
      }
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        S.box(RB.x + Math.cos(a) * 5.5, K, RB.z + Math.sin(a) * 5.5, 1.1, 0.25, 1.1, a, C.soil, rgb(FLOWERS[i % FLOWERS.length]));
      }
      S.box(RB.x, K, RB.z, 0.7, 3, 0.7, 0, C.bark);
      for (const [y, r, h] of [[2.4, 4.2, 4], [5.2, 3.3, 3.6], [7.8, 2.3, 3.2], [10, 1.3, 2.6]] as const) {
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2, b = ((i + 1) / 10) * Math.PI * 2;
          S.quad([RB.x + Math.cos(a) * r, K + y, RB.z + Math.sin(a) * r], [RB.x + Math.cos(b) * r, K + y, RB.z + Math.sin(b) * r], [RB.x, K + y + h, RB.z], [RB.x, K + y + h, RB.z], rgb(0x2b5233), [Math.cos(a), 0.6, Math.sin(a)]);
        }
      }
    }

    // The homes' lots: lawn, drive, path, letter box, pool, hedge, the HoverHome sign; the houses by groups of neighbours
    for (const h of homesT[ti]) garden(h, g, G, S, A);
    const plaques = A.mesh(plaqueMat, opts.shadows);
    if (plaques) g.add(plaques);
    clustersT[ti] = homeClusters(ti, g);

    // Trees: along the boulevard and the avenues, the gardens, and the woods
    {
      const leafy = [...treesT[ti].map((p) => ({ ...p, fir: false })), ...woods[ti]];
      const mats = leafy.map((p) => composeMatrix(p.x, K - 0.05, p.z, hash(p.x, p.z) * 6, p.k, p.k, p.k));
      const tr = makeInstanced(trunkGeo, trunkMat, mats, undefined, { castShadow: false });
      if (tr) g.add(tr);
      const round = leafy.map((p, i) => [p, mats[i]] as const).filter(([p]) => !p.fir), firs = leafy.map((p, i) => [p, mats[i]] as const).filter(([p]) => p.fir);
      const pal = [0x4f9a3d, 0x5aaa46, 0x3f8a3a, 0x6bb850, 0x7ab648], firPal = [0x2b5a33, 0x30633a, 0x264f2d, 0x3a6b3f];
      const cr = makeInstanced(crownGeo, crownMat, round.map(([, m]) => m), round.map(([p]) => new THREE.Color(pal[Math.floor(hash(p.z, p.x) * pal.length)])), { castShadow: opts.shadows });
      const fr = makeInstanced(firGeo, crownMat, firs.map(([, m]) => m), firs.map(([p]) => new THREE.Color(firPal[Math.floor(hash(p.z, p.x) * firPal.length)])), { castShadow: opts.shadows });
      if (cr) g.add(cr);
      if (fr) g.add(fr);
    }

    addMeshes(g, G, R, S, L);
    return g;
  };

  // --- The homes -----------------------------------------------------------------------------------------
  // (every house is the same model: its triangles once, drawn by instances; the frame in each home's colour)
  let owned: number | null = null;
  let taken: ReadonlySet<number> = new Set();
  // --- the inside: lit a little by itself (its own lamps, the windows), more in the evening ---
  const fill = { value: 0.14 };
  const inMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
  inMat.onBeforeCompile = (sh) => {
    sh.uniforms.uFill = fill;
    sh.fragmentShader = 'uniform float uFill;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += vColor.rgb * uFill;');
  };
  const inLitMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  // (the panes: one sees in)
  const paneMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.08, metalness: 0.25, transparent: true, opacity: 0.3, depthWrite: false });
  const doorMat = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.15 });
  // (a leaf hinged on its x0 edge, opening inwards; the garage door hung from its top edge, tilting up inside)
  const doorGeo = new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0.5, -0.5);
  const garageGeo = new THREE.BoxGeometry(1, 1, 1).translate(0.5, -0.5, -0.5);
  shared.add(doorGeo).add(garageGeo);
  /** The triangles of the house frame as a geometry (kept), raised onto the kerb's height. */
  const geoOf = (t: Tris): THREE.BufferGeometry | null => {
    if (!t.pos.length) return null;
    const geo = new THREE.BufferGeometry();
    const pos = Float32Array.from(t.pos);
    for (let i = 1; i < pos.length; i += 3) pos[i] += K;
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(t.col, 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    shared.add(geo);
    return geo;
  };
  type Geos = Record<keyof HouseTris, THREE.BufferGeometry | null>;
  const geosOf = (layers: Layer[]): Geos => {
    const t = houseTris(layers);
    return { body: geoOf(t.body), frame: geoOf(t.frame), glass: geoOf(t.glass), lamp: geoOf(t.lamp), glow: geoOf(t.glow) };
  };
  const FAR = geosOf(['far', 'both']), OUTER = geosOf(['outer', 'both']), SHELL = geosOf(['shell']), FURN = geosOf(['furn']);
  // (the far house's windows: dark by day; those of the homes lived in glow in the evening)
  const farPane = new THREE.MeshStandardMaterial({ color: 0x5d7684, vertexColors: true, roughness: 0.3, metalness: 0.3 });
  const farLit = new THREE.MeshStandardMaterial({ color: 0x8ea3ad, vertexColors: true, emissive: 0xffc56b, emissiveIntensity: 0, roughness: 0.4 });
  /** Where a home's house stands (the group's frame). */
  const homeMatrix = (h: ResHome, m = new THREE.Matrix4()) => {
    _q.setFromAxisAngle(AY, Math.atan2(FACE[h.facing].x, FACE[h.facing].z));
    return m.compose(_v.set(h.x, 0, h.z), _q, _s.set(1, 1, 1));
  };
  /** One mesh of these homes' houses (null: nothing of it); `accent` its frame in each home's colour. */
  const instances = (geo: THREE.BufferGeometry | null, mat: THREE.Material, homes: ResHome[], o: { accent?: boolean; cast?: boolean } = {}) => {
    if (!geo || !homes.length) return null;
    const im = new THREE.InstancedMesh(geo, mat, homes.length);
    const m = new THREE.Matrix4(), c = new THREE.Color();
    homes.forEach((h, i) => {
      im.setMatrixAt(i, homeMatrix(h, m));
      if (o.accent) im.setColorAt(i, c.setHex(ACCENTS[h.accent]));
    });
    im.castShadow = !!o.cast && opts.shadows;
    im.receiveShadow = opts.shadows;
    im.computeBoundingSphere();
    return im;
  };
  const addAll = (g: THREE.Group, list: (THREE.Object3D | null)[]) => {
    for (const o of list) if (o) g.add(o);
  };
  /** How open the doors are, by home (missing: shut). */
  const doorState = new Map<number, { door: number; garage: number }>();
  const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _m = new THREE.Matrix4();
  const AY = new THREE.Vector3(0, 1, 0), AX = new THREE.Vector3(1, 0, 0);
  const doorMatrix = (h: ResHome, p: HomePlan, open: number, garage: boolean) => {
    const D = garage ? p.garageDoor : p.door;
    const at = houseToLocal(h, D.x0, K + (garage ? D.y1 : D.y0), garage ? p.garageZ : p.doorZ);
    _q.setFromAxisAngle(AY, Math.atan2(FACE[h.facing].x, FACE[h.facing].z));
    _q2.setFromAxisAngle(garage ? AX : AY, open * (garage ? Math.PI / 2 : 1.45));
    _q.multiply(_q2);
    return _m.compose(_v.set(at[0], at[1], at[2]), _q, _s.set(D.x1 - D.x0, D.y1 - D.y0, garage ? 0.06 : 0.05));
  };
  /** Lit in the evening: the homes lived in (not those for sale, empty). */
  const livedIn = (h: ResHome) => h.lit && (!h.forSale || h.id === owned || taken.has(h.id));
  type Cluster = { x: number; z: number; homes: ResHome[]; far: THREE.Group; near: THREE.Group | null; g: THREE.Group; doors?: THREE.InstancedMesh; garages?: THREE.InstancedMesh };
  const clustersT: Cluster[][] = Array.from({ length: NX * NZ }, () => []);
  /** The houses of a tile by groups of neighbours (100 m): plain from afar, in full when near (built when needed). */
  const homeClusters = (ti: number, g: THREE.Group): Cluster[] => {
    const groups = new Map<string, ResHome[]>();
    for (const h of homesT[ti]) {
      const k = `${Math.floor(h.x / 100)},${Math.floor(h.z / 100)}`;
      groups.set(k, [...(groups.get(k) ?? []), h]);
    }
    return [...groups.values()].map((homes) => {
      const far = new THREE.Group();
      const lit = homes.filter(livedIn), dark = homes.filter((h) => !livedIn(h));
      addAll(far, [
        instances(FAR.body, matte, homes, { cast: true }), instances(FAR.frame, matte, homes, { accent: true, cast: true }),
        instances(FAR.glass, farLit, lit), instances(FAR.glass, farPane, dark),
      ]);
      g.add(far);
      return { x: homes.reduce((a, h) => a + h.x, 0) / homes.length, z: homes.reduce((a, h) => a + h.z, 0) / homes.length, homes, far, near: null, g };
    });
  };
  const nearOf = (c: Cluster): THREE.Group => {
    const near = new THREE.Group(), hs = c.homes;
    addAll(near, [
      instances(OUTER.body, matte, hs, { cast: true }), instances(OUTER.frame, matte, hs, { accent: true, cast: true }),
      instances(OUTER.lamp, litMat, hs), instances(OUTER.glow, inLitMat, hs),
      instances(SHELL.body, inMat, hs), instances(SHELL.frame, inMat, hs, { accent: true }), instances(SHELL.lamp, litMat, hs), instances(SHELL.glow, inLitMat, hs),
      instances(OUTER.glass, paneMat, hs), instances(SHELL.glass, paneMat, hs),
    ]);
    // the doors: one of each a home, moved as they open
    const n = hs.length;
    c.doors = new THREE.InstancedMesh(doorGeo, doorMat, n);
    c.garages = new THREE.InstancedMesh(garageGeo, doorMat, n);
    hs.forEach((h, i) => {
      const p = planOf(h), st = doorState.get(h.id);
      c.doors!.setMatrixAt(i, doorMatrix(h, p, st?.door ?? 0, false));
      c.doors!.setColorAt(i, new THREE.Color(0x3d2716));
      c.garages!.setMatrixAt(i, doorMatrix(h, p, st?.garage ?? 0, true));
      c.garages!.setColorAt(i, new THREE.Color(0x6c7176));
    });
    for (const im of [c.doors, c.garages]) {
      im.castShadow = opts.shadows;
      im.receiveShadow = opts.shadows;
      im.computeBoundingSphere();
      near.add(im);
    }
    return near;
  };
  /** What is on a lot besides the house. */
  const garden = (h: ResHome, g: THREE.Group, G: Buf, S: Buf, A: Buf) => {
    const L = h.lot, v = 0.93 + hash(h.id, 3) * 0.12;
    G.quad([L.x0, K + 0.012, L.z1], [L.x1, K + 0.012, L.z1], [L.x1, K + 0.012, L.z0], [L.x0, K + 0.012, L.z0], [C.lawn[0] * v, C.lawn[1] * v, C.lawn[2] * v]);
    const q = (x0: number, x1: number, z0: number, z1: number, y: number, c: RGB, buf = G) => {
      const a = homeToLocal(h, x0, z0), b = homeToLocal(h, x1, z0), cc = homeToLocal(h, x1, z1), d = homeToLocal(h, x0, z1);
      buf.quad([a.x, y, a.z], [b.x, y, b.z], [cc.x, y, cc.z], [d.x, y, d.z], c);
    };
    const front = h.d / 2 + 10;
    q(h.garageX - 1.9, h.garageX + 1.9, h.garageZ, front, K + 0.025, C.drive);
    // the stepping stones from the pavement to the porch
    const door = planOf(h).pathX;
    for (let z = h.d / 2 + FRONT_OUT + 0.5; z < front - 0.3; z += 1.1) q(door - 0.55, door + 0.55, z, z + 0.7, K + 0.022, C.paving);
    const ry = Math.atan2(FACE[h.facing].x, FACE[h.facing].z);
    const m = mailbox(h);
    S.box(m.x, K, m.z, 0.08, 1.0, 0.08, 0, C.pole);
    S.box(m.x, K + 1.0, m.z, 0.42, 0.22, 0.26, ry, rgb(h.door));
    S.box(m.x + Math.cos(ry) * 0.6, K, m.z - Math.sin(ry) * 0.6, 0.5, 0.9, 0.5, ry, C.bin);
    // the address: the number and the street on the front's wooden panel, the number on the letter box
    const out: V3 = [FACE[h.facing].x, 0, FACE[h.facing].z];
    const write = (list: PlaqueGlyph[], cx: number, cy: number, z: number) => {
      for (const q of list) {
        const P = (x: number, y: number): V3 => houseToLocal(h, cx + x, cy + y, z);
        const r = q.rect;
        A.quad(P(q.x0, q.y0), P(q.x1, q.y0), P(q.x1, q.y1), P(q.x0, q.y1), C.white, out, [[r.u0, r.v0], [r.u1, r.v0], [r.u1, r.v1], [r.u0, r.v1]]);
      }
    };
    const plate = (x: number, y0: number, z: number, w: number, hh: number, d: number) => {
      const c = homeToLocal(h, x, z + d / 2);
      S.box(c.x, y0, c.z, w, hh, d, ry, C.plate);
    };
    const pz = ADDRESS_PANEL.z, py = K + 2.35;
    plate(ADDRESS_PANEL.x, py - PLAQUE.h / 2, pz, PLAQUE.w, PLAQUE.h, 0.04);
    write(plaqueGlyphs(h.number, atlas.names.get(h.streetName) ?? null), ADDRESS_PANEL.x, py, pz + 0.045);
    const mx = h.garageX + (h.garageX > 0 ? 2.6 : -2.6), mz = h.d / 2 + 9.4 + 0.13;
    plate(mx, K + 1.035, mz, 0.37, 0.15, 0.012);
    write(numberGlyphs(h.number, 0.11, 0, 0.32), mx, K + 1.11, mz + 0.016);
    if (h.poolRect) {
      const p = h.poolRect;
      S.box((p.x0 + p.x1) / 2, K, (p.z0 + p.z1) / 2, p.x1 - p.x0 + 0.6, 0.3, p.z1 - p.z0 + 0.6, 0, C.white);
      G.quad([p.x0, K + 0.32, p.z1], [p.x1, K + 0.32, p.z1], [p.x1, K + 0.32, p.z0], [p.x0, K + 0.32, p.z0], C.water);
    }
    if (h.hedge) for (const [a, b] of hedgeOf(h)) S.wall([{ x: a.x, y: K, z: a.z }, { x: b.x, y: K, z: b.z }], 0.4, 0, 1.3, C.hedge);
    // the HoverHome sign: for sale, sold to the player, or to another one
    if (h.forSale) {
      const sg = saleSign(h), mine = h.id === owned;
      board(g, sg.x, K + 1.6, sg.z, ry, 1.8, 0.9, mine ? label('VENDU', 'bienvenue chez vous', '#22c55e', 360, 180)
        : taken.has(h.id) ? label('VENDU', 'un autre joueur vit ici', '#ef4444', 360, 180) : label('À VENDRE', 'app HoverHome', '#f59e0b', 360, 180));
    }
  };

  const tiles: (THREE.Group | null)[] = new Array(NX * NZ).fill(null);
  const free = (ti: number) => {
    const g = tiles[ti]!;
    group.remove(g);
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && !shared.has(m.geometry)) m.geometry.dispose();
    });
    tiles[ti] = null;
    clustersT[ti] = [];
  };
  let lastNight = -1;
  const update = (x: number, z: number, view: number, night: number) => {
    const lx = x - RES.x, lz = z - RES.z;
    const want: { ti: number; d: number }[] = [];
    for (let ti = 0; ti < tiles.length; ti++) {
      const tx0 = B.x0 + (ti % NX) * TILE, tz0 = B.z0 + Math.floor(ti / NX) * TILE;
      const d = Math.hypot(Math.max(tx0 - lx, 0, lx - tx0 - TILE), Math.max(tz0 - lz, 0, lz - tz0 - TILE));
      if (!tiles[ti] && d < view + 100) want.push({ ti, d });
      else if (tiles[ti] && d > view + 400) free(ti);
    }
    // (the nearest first, a few at a time: no stutter)
    want.sort((a, b) => a.d - b.d);
    for (const w of want.slice(0, want[0]?.d === 0 ? 4 : 2)) {
      tiles[w.ti] = build(w.ti);
      group.add(tiles[w.ti]!);
    }
    // the houses near the rider in full, a few more each time
    const lod = 160 * Math.max(0.6, opts.detail ?? 1);
    let made = 0;
    for (const list of clustersT) {
      for (const c of list) {
        const d = Math.hypot(c.x - lx, c.z - lz);
        const near = d < (c.near?.visible ? lod + 25 : lod);
        if (near && !c.near && made < 3) {
          c.near = nearOf(c);
          c.g.add(c.near);
          made++;
        } else if (c.near && d > lod + 150) {
          c.g.remove(c.near);
          c.near.traverse((o) => {
            const g = (o as THREE.Mesh).geometry;
            if (g && !shared.has(g)) g.dispose();
            if (o instanceof THREE.InstancedMesh) o.dispose();
          });
          c.near = null;
        }
        if (c.near) c.near.visible = near;
        c.far.visible = !(near && c.near);
      }
    }
    if (Math.abs(night - lastNight) > 0.02) {
      lastNight = night;
      lampMat.emissiveIntensity = Math.max(0, (night - 0.3) * 2.6);
      litMat.emissiveIntensity = Math.max(0, (night - 0.25) * 2.2);
      // (the numbers lit at night, softly)
      plaqueMat.emissiveIntensity = Math.max(0, (night - 0.3) * 0.9);
      farLit.emissiveIntensity = litMat.emissiveIntensity * 0.8;
      fill.value = 0.14 + night * 0.3;
    }
  };
  const setOwned = (id: number | null) => {
    if (id === owned) return;
    const was = owned;
    owned = id;
    // (the tiles of both homes are built again: their sign, their windows)
    for (const k of [was, id]) {
      if (k === null || !RES_HOMES[k]) continue;
      const ti = homesT.findIndex((l) => l.some((h) => h.id === k));
      if (ti >= 0 && tiles[ti]) free(ti);
    }
  };
  /** The homes other players have: the tiles of those that changed are built again. */
  const setTaken = (ids: ReadonlySet<number>) => {
    const was = taken;
    taken = new Set(ids);
    homesT.forEach((l, ti) => {
      if (tiles[ti] && l.some((h) => h.id !== owned && was.has(h.id) !== taken.has(h.id))) free(ti);
    });
  };
  const setDoors = (id: number, door: number, garage: number) => {
    const h = RES_HOMES[id], gt = gates.get(id);
    if (!h || !gt) return;
    const was = doorState.get(id);
    if (was && Math.abs(was.door - door) < 1e-4 && Math.abs(was.garage - garage) < 1e-4) return;
    if (door <= 0 && garage <= 0) doorState.delete(id);
    else doorState.set(id, { door, garage });
    // (open past halfway: one walks through)
    gt.door.top = door > 0.5 ? -1 : gt.doorTop;
    gt.garage.top = garage > 0.6 ? -1 : gt.garageTop;
    const p = planOf(h);
    for (const list of clustersT) for (const c of list) {
      const i = c.homes.indexOf(h);
      if (i < 0 || !c.doors || !c.garages || !c.near) continue;
      c.doors.setMatrixAt(i, doorMatrix(h, p, door, false));
      c.garages.setMatrixAt(i, doorMatrix(h, p, garage, true));
      c.doors.instanceMatrix.needsUpdate = true;
      c.garages.instanceMatrix.needsUpdate = true;
    }
  };
  // --- the home the rider is at: its furniture, its boards, its paintings, its TV ---
  let active: { id: number; key: string; g: THREE.Group; boards: BoardMesh[]; ids: number[]; own: THREE.BufferGeometry[]; tv: THREE.Mesh | null } | null = null;
  let tvOn = false;
  // (made the first time one is inside: the atlas of the works, the TV's picture)
  let artMat: THREE.MeshStandardMaterial | null = null, tvMat: THREE.MeshBasicMaterial | null = null;
  const artMaterial = () => {
    if (artMat) return artMat;
    artMat = new THREE.MeshStandardMaterial({ map: createArtAtlas(), roughness: 0.75 });
    artMat.onBeforeCompile = (sh) => {
      sh.uniforms.uFill = fill;
      sh.fragmentShader = 'uniform float uFill;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * uFill;');
    };
    return artMat;
  };
  const tvMaterial = () => (tvMat ??= new THREE.MeshBasicMaterial({ map: createTvScreenTexture() }));
  type Quad = { x: number; y: number; z: number; w: number; h: number; nx: number; nz: number; uv: [number, number, number, number] };
  /** Flat pictures on a home's walls (house frame, raised onto the kerb), as one geometry. */
  const quadsGeo = (h: ResHome, quads: Quad[]) => {
    const f = FACE[h.facing];
    const pos: number[] = [], uv: number[] = [], nrm: number[] = [], idx: number[] = [];
    for (const q of quads) {
      // (right of one who looks at it: up × its normal)
      const rx = q.nz, rz = -q.nx, [u0, v0, u1, v1] = q.uv, b = pos.length / 3;
      for (const [sx, sy, u, v] of [[-1, -1, u0, v0], [1, -1, u1, v0], [1, 1, u1, v1], [-1, 1, u0, v1]]) {
        pos.push(...houseToLocal(h, q.x + (rx * sx * q.w) / 2, K + q.y + (sy * q.h) / 2, q.z + (rz * sx * q.w) / 2));
        uv.push(u, v);
        nrm.push(f.z * q.nx + f.x * q.nz, 0, -f.x * q.nx + f.z * q.nz);
      }
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    return geo;
  };
  const setActive = (id: number | null, boards: { id: number; custom?: HoverboardCustomization | null }[]) => {
    const key = `${id}|${boards.map((b) => b.id).join(',')}`;
    if (active?.key === key) return;
    if (active) {
      group.remove(active.g);
      // (the furniture's geometry is shared by every home; the boards' with every board)
      for (const geo of active.own) geo.dispose();
      active = null;
    }
    const h = id === null ? undefined : RES_HOMES[id];
    if (!h) return;
    const p = planOf(h), g = new THREE.Group();
    // its furniture (the same in every home), the frame's red in its colour
    addAll(g, [instances(FURN.body, inMat, [h], { cast: true }), instances(FURN.frame, inMat, [h], { accent: true }), instances(FURN.glow, inLitMat, [h])]);
    // the boards on the garage's walls, nose up, switched off
    const th = Math.atan2(FACE[h.facing].x, FACE[h.facing].z);
    const made: BoardMesh[] = [];
    boards.slice(0, p.rack.length).forEach((b, i) => {
      const slot = p.rack[i], m = createBoardMesh(b.id, b.custom ?? null), look = boardLook(b.id, b.custom ?? null);
      m.update({
        time: 0, dt: 0, boardId: b.id, ...look, ledColor: new THREE.Color(look.led), lowBattery: false, powered: false, mounted: false, ragdoll: false,
        speed: 0, speedRatio: 0, overdrive: false, headlightOn: false, groundOffset: 0.3, yawRate: 0,
      });
      m.group.remove(m.ledLight);
      const at = houseToLocal(h, slot.x, K + p.garage.y0 + 0.78, slot.z);
      m.group.position.set(at[0], at[1], at[2]);
      m.group.rotation.set(-Math.PI / 2, th + slot.face - Math.PI, 0, 'YXZ');
      g.add(m.group);
      made.push(m);
    });
    // the paintings on its walls; the TV's lit screen (shown while a video plays)
    const own: THREE.BufferGeometry[] = [];
    if (p.paintings.length) {
      const geo = quadsGeo(h, p.paintings.map((a) => ({ ...a, uv: artUv(a.art % ART_COUNT, a.w, a.h) })));
      own.push(geo);
      g.add(new THREE.Mesh(geo, artMaterial()));
    }
    const tvGeo = quadsGeo(h, [{ ...p.tv, nx: -1, nz: 0, uv: [0, 0, 1, 1] }]);
    own.push(tvGeo);
    const tv = new THREE.Mesh(tvGeo, tvMaterial());
    tv.visible = tvOn;
    g.add(tv);
    group.add(g);
    active = { id: h.id, key, g, boards: made, ids: boards.slice(0, made.length).map((b) => b.id), own, tv };
  };
  const setTv = (on: boolean) => {
    tvOn = on;
    if (active?.tv) active.tv.visible = on;
  };
  const pickBoard = (ray: THREE.Raycaster) => {
    if (!active) return null;
    let best: { id: number; distance: number } | null = null;
    active.boards.forEach((m, i) => {
      const hit = ray.intersectObject(m.group, true)[0];
      if (hit && (!best || hit.distance < best.distance)) best = { id: active!.ids[i], distance: hit.distance };
    });
    return best;
  };
  return { group, lightHeads, groundMaterials: [ground, roadMat, matte], update, built: () => tiles.filter(Boolean).length, setOwned, setTaken, setDoors, setActive, pickBoard, setTv, tvScreen: () => active?.tv ?? null };
}
