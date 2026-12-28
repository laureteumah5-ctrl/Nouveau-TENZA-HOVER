// Procedural New-York-style city, built for performance:
// - roads & intersections: 2 InstancedMeshes with painted markings;
// - buildings: merged per 240 m chunk and per facade material;
// - street furniture / rooftop props: InstancedMesh per chunk, hidden beyond
//   the quality "detail distance";
// - every solid object registers a collider in the spatial hash.
import * as THREE from 'three';
import {
  BLOCK_COORDS, BLOCK_SIZE, BLOCK_INNER, BLOCK_INNER_HALF, CITY_FENCE, CITY_HALF, LOT_HALF, PARK_HEIGHT, ROAD_COORDS,
  ROAD_HALF, ROAD_WIDTH, SIDEWALK_HEIGHT, getDistrict, hash2,
} from '../../data/world';
import { WILLIS, loopBuildings } from '../../data/cityLots';
import { CollisionWorld } from '../engine/CollisionSystem';
import { ACCESS_HALF, IC, IC_ZONE, hwProject } from '../../data/highway';
import { GeometryBucket, composeMatrix, makeInstanced, mergeParts } from './geometry';
import { stopApproaches } from './signals';
import {
  FacadeStyle, createFacadeTextures, createGrassTexture, createIntersectionTexture, createRoadTexture,
  createRoofTexture, createSidewalkTexture, createGlowTexture, createStopMarkingTexture, createStopSignTexture,
} from './textures';

export interface CityChunk {
  cx: number;
  cz: number;
  radius: number;
  mass: THREE.Group;
  detail: THREE.Group;
}

export interface SignalHeadRef {
  mesh: THREE.InstancedMesh;
  index: number;
  ix: number;
  iz: number;
  axis: 'ns' | 'ew';
}

export interface CityBuildResult {
  group: THREE.Group;
  chunks: CityChunk[];
  streetlightHeads: THREE.Vector3[];
  facadeMaterials: THREE.MeshStandardMaterial[];
  groundMaterials: THREE.MeshStandardMaterial[];
  /** The buildings' roofs and what stands in the streets: white when the snow lies. */
  roofMaterials: THREE.MeshStandardMaterial[];
  /** The parks' grass (it whitens under the snow). */
  grassMaterial: THREE.MeshStandardMaterial;
  neonMaterial: THREE.MeshBasicMaterial;
  lampMaterial: THREE.MeshBasicMaterial;
  lightPoolMaterial: THREE.MeshBasicMaterial;
  beaconMaterial: THREE.MeshBasicMaterial;
  signalHeads: SignalHeadRef[];
  steam: THREE.Points[];
  skyline: THREE.Object3D | null;
  buildingCount: number;
  /** Where the Christmas decorations go (ChristmasDecor): the street and park trees (crown: sphere of radius 1.9 s at 4.2 s), the parks' middles. */
  decor: { trees: { x: number; y: number; z: number; s: number; pine: boolean }[]; parks: { x: number; y: number; z: number }[] };
}

const CHUNK = 240;
const FACADE_STYLES: FacadeStyle[] = ['glass', 'limestone', 'brick', 'brownstone', 'office', 'steel', 'storefront'];

interface ChunkData {
  cx: number;
  cz: number;
  facade: Record<FacadeStyle, GeometryBucket>;
  roof: GeometryBucket;
  trim: GeometryBucket;
  tileRoof: GeometryBucket;
  sidewalk: GeometryBucket;
  curb: GeometryBucket;
  grass: GeometryBucket;
  water: GeometryBucket;
  props: Record<string, THREE.Matrix4[]>;
  propColors: Record<string, THREE.Color[]>;
}

function newChunk(cx: number, cz: number): ChunkData {
  const facade = {} as Record<FacadeStyle, GeometryBucket>;
  for (const s of FACADE_STYLES) facade[s] = new GeometryBucket();
  return {
    cx, cz, facade,
    roof: new GeometryBucket(), trim: new GeometryBucket(), tileRoof: new GeometryBucket(),
    sidewalk: new GeometryBucket(), curb: new GeometryBucket(), grass: new GeometryBucket(), water: new GeometryBucket(),
    props: {}, propColors: {},
  };
}

function pushProp(ch: ChunkData, kind: string, m: THREE.Matrix4, color?: THREE.Color) {
  (ch.props[kind] ||= []).push(m);
  if (color) (ch.propColors[kind] ||= []).push(color);
}

// ---------------------------------------------------------------------------
// Shared prop geometries (built once)
// ---------------------------------------------------------------------------
function buildPropGeometries() {
  // Streetlight: pole + arm (towards +Z = road) + head
  const pole = new THREE.CylinderGeometry(0.09, 0.15, 7.4, 8).translate(0, 3.7, 0);
  const base = new THREE.CylinderGeometry(0.22, 0.28, 0.5, 8).translate(0, 0.25, 0);
  const arm = new THREE.BoxGeometry(0.1, 0.1, 2.4).translate(0, 7.25, 1.2);
  const head = new THREE.BoxGeometry(0.45, 0.14, 0.9).translate(0, 7.2, 2.35);
  const lampPole = mergeParts([pole, base, arm, head]);
  const lampLens = new THREE.PlaneGeometry(0.36, 0.75).rotateX(Math.PI / 2).translate(0, 7.12, 2.35);

  const trunk = new THREE.CylinderGeometry(0.16, 0.24, 3, 6).translate(0, 1.5, 0);
  const crown = new THREE.IcosahedronGeometry(1.9, 1).translate(0, 4.2, 0);
  const pine = new THREE.ConeGeometry(1.6, 4.2, 7).translate(0, 4.4, 0);

  const bench = mergeParts([
    new THREE.BoxGeometry(1.8, 0.08, 0.5).translate(0, 0.48, 0),
    new THREE.BoxGeometry(1.8, 0.45, 0.07).translate(0, 0.75, -0.22),
    new THREE.BoxGeometry(0.08, 0.45, 0.45).translate(-0.8, 0.22, 0),
    new THREE.BoxGeometry(0.08, 0.45, 0.45).translate(0.8, 0.22, 0),
  ]);
  const bin = new THREE.CylinderGeometry(0.3, 0.26, 0.9, 10).translate(0, 0.45, 0);
  const hydrant = mergeParts([
    new THREE.CylinderGeometry(0.14, 0.16, 0.7, 8).translate(0, 0.35, 0),
    new THREE.SphereGeometry(0.15, 8, 6).translate(0, 0.72, 0),
    new THREE.BoxGeometry(0.42, 0.1, 0.1).translate(0, 0.45, 0),
  ]);
  // Traffic signal pole with an arm over the road (+Z) and a head block.
  const signalPole = mergeParts([
    new THREE.CylinderGeometry(0.1, 0.14, 5.6, 8).translate(0, 2.8, 0),
    new THREE.BoxGeometry(0.1, 0.1, 4.2).translate(0, 5.4, 2.1),
  ]);
  const signalHead = new THREE.BoxGeometry(0.42, 1.1, 0.3).translate(0, 4.9, 4.0);
  const subway = mergeParts([
    new THREE.BoxGeometry(2.4, 1.1, 0.12).translate(0, 0.55, 1.8),
    new THREE.BoxGeometry(2.4, 1.1, 0.12).translate(0, 0.55, -1.8),
    new THREE.BoxGeometry(0.12, 1.1, 3.6).translate(-1.2, 0.55, 0),
    new THREE.CylinderGeometry(0.06, 0.06, 2.6, 6).translate(-1.1, 1.3, -1.7),
  ]);
  const globe = new THREE.SphereGeometry(0.32, 10, 8).translate(-1.1, 2.75, -1.7);
  const waterTank = mergeParts([
    new THREE.CylinderGeometry(1.8, 1.8, 3.2, 12).translate(0, 5.1, 0),
    new THREE.ConeGeometry(2.1, 1.4, 12).translate(0, 7.4, 0),
    new THREE.BoxGeometry(0.2, 3.5, 0.2).translate(-1.2, 1.75, -1.2),
    new THREE.BoxGeometry(0.2, 3.5, 0.2).translate(1.2, 1.75, -1.2),
    new THREE.BoxGeometry(0.2, 3.5, 0.2).translate(-1.2, 1.75, 1.2),
    new THREE.BoxGeometry(0.2, 3.5, 0.2).translate(1.2, 1.75, 1.2),
  ]);
  const acUnit = new THREE.BoxGeometry(2.2, 1.4, 1.6).translate(0, 0.7, 0);
  const antenna = new THREE.CylinderGeometry(0.06, 0.18, 14, 6).translate(0, 7, 0);
  const spire = new THREE.CylinderGeometry(0.15, 1.3, 20, 8).translate(0, 10, 0);
  const beacon = new THREE.SphereGeometry(0.7, 10, 8);
  const neon = new THREE.PlaneGeometry(1.6, 6);
  const lightPool = new THREE.PlaneGeometry(17, 17).rotateX(-Math.PI / 2);
  const planter = mergeParts([
    new THREE.BoxGeometry(2.4, 0.7, 2.4).translate(0, 0.35, 0),
  ]);
  const fountain = mergeParts([
    new THREE.CylinderGeometry(3.2, 3.4, 0.8, 24).translate(0, 0.4, 0),
    new THREE.CylinderGeometry(0.5, 0.7, 2.4, 12).translate(0, 1.2, 0),
    new THREE.CylinderGeometry(1.2, 0.9, 0.3, 16).translate(0, 2.3, 0),
  ]);
  const fountainWater = new THREE.CircleGeometry(2.9, 24).rotateX(-Math.PI / 2).translate(0, 0.72, 0);
  // STOP sign: post + octagonal plate facing local +Z (the traffic that stops)
  const stopPole = new THREE.CylinderGeometry(0.04, 0.05, 2.8, 8).translate(0, 1.4, 0);
  const stopFace = new THREE.CircleGeometry(0.45, 8, Math.PI / 8).translate(0, 2.35, 0.05);
  const stopBack = new THREE.CircleGeometry(0.45, 8, Math.PI / 8).rotateY(Math.PI).translate(0, 2.35, 0.035);
  // Road markings, flat: "STOP" letters (texture top = direction of travel) and a stop bar
  const stopMark = new THREE.PlaneGeometry(7.6, 3).rotateX(-Math.PI / 2);
  const stopBar = new THREE.PlaneGeometry(10.5, 0.45).rotateX(-Math.PI / 2);
  return {
    lampPole, lampLens, trunk, crown, pine, bench, bin, hydrant, signalPole, signalHead, subway, globe,
    waterTank, acUnit, antenna, spire, beacon, neon, lightPool, planter, fountain, fountainWater,
    stopPole, stopFace, stopBack, stopMark, stopBar,
  };
}

export function buildCity(scene: THREE.Scene, collisions: CollisionWorld, opts: { shadows: boolean; skyline: boolean }): CityBuildResult {
  const group = new THREE.Group();
  group.name = 'city';
  scene.add(group);

  // --- Materials -----------------------------------------------------------
  const roadTex = createRoadTexture();
  const interTex = createIntersectionTexture();
  const sidewalkTex = createSidewalkTexture();
  const grassTex = createGrassTexture();
  const roofTex = createRoofTexture();

  const roadMat = new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.88, metalness: 0.05 });
  const interMat = new THREE.MeshStandardMaterial({ map: interTex, roughness: 0.88, metalness: 0.05 });
  const sidewalkMat = new THREE.MeshStandardMaterial({ map: sidewalkTex, roughness: 0.82, metalness: 0.02 });
  const curbMat = new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.8 });
  const grassMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.95 });
  const roofMat = new THREE.MeshStandardMaterial({ map: roofTex, roughness: 0.9, metalness: 0.1 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.45, metalness: 0.6 });
  const tileRoofMat = new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.75 });
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x0e7490, roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.85 });

  const facadeTex = {} as Record<FacadeStyle, ReturnType<typeof createFacadeTextures>>;
  const facadeMat = {} as Record<FacadeStyle, THREE.MeshStandardMaterial>;
  for (const style of FACADE_STYLES) {
    const tex = createFacadeTextures(style);
    facadeTex[style] = tex;
    facadeMat[style] = new THREE.MeshStandardMaterial({
      map: tex.map,
      emissiveMap: tex.emissive,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0,
      roughness: style === 'glass' ? 0.18 : style === 'office' || style === 'steel' ? 0.45 : 0.8,
      metalness: style === 'glass' ? 0.65 : style === 'office' || style === 'steel' ? 0.3 : 0.05,
    });
  }

  const propMats = {
    metal: new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.75 }),
    trunk: new THREE.MeshStandardMaterial({ color: 0x4a2c16, roughness: 0.95 }),
    crown: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, flatShading: true }),
    bench: new THREE.MeshStandardMaterial({ color: 0x6b4f2e, roughness: 0.8 }),
    bin: new THREE.MeshStandardMaterial({ color: 0x14532d, roughness: 0.6, metalness: 0.3 }),
    hydrant: new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.5 }),
    subway: new THREE.MeshStandardMaterial({ color: 0x14532d, roughness: 0.5, metalness: 0.6 }),
    tank: new THREE.MeshStandardMaterial({ color: 0x6b3f1d, roughness: 0.9 }),
    ac: new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.6, metalness: 0.4 }),
    stone: new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.8 }),
  };
  const lampMaterial = new THREE.MeshBasicMaterial({ color: 0x444444 });
  const globeMaterial = new THREE.MeshBasicMaterial({ color: 0x22c55e });
  const signalMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const neonMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, toneMapped: false });
  const beaconMaterial = new THREE.MeshBasicMaterial({ color: 0xef4444, toneMapped: false });
  const lightPoolMaterial = new THREE.MeshBasicMaterial({
    map: createGlowTexture(), color: 0xffd9a0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const stopTex = createStopSignTexture();
  const stopMats = {
    // Slightly self-lit, like a retro-reflective plate, so it still reads at night
    face: new THREE.MeshStandardMaterial({ map: stopTex, emissiveMap: stopTex, emissive: 0xffffff, emissiveIntensity: 0.16, roughness: 0.45, metalness: 0.1 }),
    back: new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.6, metalness: 0.5 }),
    mark: new THREE.MeshStandardMaterial({
      map: createStopMarkingTexture(), transparent: true, depthWrite: false, roughness: 0.85,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }),
    bar: new THREE.MeshStandardMaterial({ color: 0xe9ecf1, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  };

  const geo = buildPropGeometries();

  // --- Chunks --------------------------------------------------------------
  const chunkMap = new Map<string, ChunkData>();
  const chunkFor = (x: number, z: number) => {
    const ix = Math.min(4, Math.max(0, Math.floor((x + CITY_HALF) / CHUNK)));
    const iz = Math.min(4, Math.max(0, Math.floor((z + CITY_HALF) / CHUNK)));
    const key = `${ix},${iz}`;
    let ch = chunkMap.get(key);
    if (!ch) {
      ch = newChunk(-CITY_HALF + ix * CHUNK + CHUNK / 2, -CITY_HALF + iz * CHUNK + CHUNK / 2);
      chunkMap.set(key, ch);
    }
    return ch;
  };

  const streetlightHeads: THREE.Vector3[] = [];
  const decor: CityBuildResult['decor'] = { trees: [], parks: [] };
  let buildingCount = 0;

  // Adds a building volume: storefront band + facade + roof, and its collider.
  const addBuilding = (ch: ChunkData, cx: number, cz: number, w: number, d: number, y0: number, h: number, style: FacadeStyle, shops: boolean, seed: number, parapet = true) => {
    const tex = facadeTex[style];
    const uOff = Math.floor(hash2(cx, cz, seed) * 8) * 0.25;
    let base = y0;
    if (shops && h > 8) {
      const st = facadeTex.storefront;
      ch.facade.storefront.boxSides(cx, cz, w, d, y0, y0 + st.tileH, st.tileW, st.tileH, uOff, -y0 / st.tileH);
      base = y0 + st.tileH;
      ch.trim.boxSides(cx, cz, w + 0.3, d + 0.3, base, base + 0.35, 4, 4);
    }
    ch.facade[style].boxSides(cx, cz, w, d, base, y0 + h, tex.tileW, tex.tileH, uOff, -base / tex.tileH);
    ch.roof.top(cx, cz, w, d, y0 + h, 8);
    if (parapet) ch.trim.boxSides(cx, cz, w + 0.25, d + 0.25, y0 + h, y0 + h + 0.8, 4, 4);
    collisions.addBox(cx - w / 2, cx + w / 2, cz - d / 2, cz + d / 2, y0 + h, 'building');
    buildingCount++;
  };

  const roofProps = (ch: ChunkData, cx: number, cz: number, w: number, d: number, top: number, r: number) => {
    if (r < 0.35) pushProp(ch, 'waterTank', composeMatrix(cx + w * 0.2, top, cz - d * 0.2, r * 6));
    if (r > 0.2) pushProp(ch, 'acUnit', composeMatrix(cx - w * 0.25, top, cz + d * 0.15, 0));
    if (r > 0.55) pushProp(ch, 'acUnit', composeMatrix(cx + w * 0.1, top, cz + d * 0.28, Math.PI / 2));
    if (r > 0.75) pushProp(ch, 'antenna', composeMatrix(cx, top, cz, 0));
  };

  const neonSign = (ch: ChunkData, cx: number, cz: number, w: number, d: number, h: number, r: number) => {
    if (h < 14) return;
    const colors = [0x22d3ee, 0xf472b6, 0xfacc15, 0x4ade80, 0xa78bfa, 0xfb923c];
    const col = new THREE.Color(colors[Math.floor(r * colors.length) % colors.length]);
    const side = Math.floor(r * 4);
    const y = 8 + r * 4;
    const [x, z, ry] = side === 0 ? [cx + w / 2 + 0.05, cz + d * 0.3, Math.PI / 2]
      : side === 1 ? [cx - w / 2 - 0.05, cz - d * 0.3, -Math.PI / 2]
        : side === 2 ? [cx - w * 0.3, cz + d / 2 + 0.05, 0]
          : [cx + w * 0.3, cz - d / 2 - 0.05, Math.PI];
    pushProp(ch, 'neon', composeMatrix(x, y, z, ry), col);
  };

  // --- Blocks --------------------------------------------------------------
  for (const bx of BLOCK_COORDS) {
    for (const bz of BLOCK_COORDS) {
      const ch = chunkFor(bx, bz);
      const district = getDistrict(bx, bz);
      const r = hash2(bx, bz, 1);
      const r2 = hash2(bx, bz, 2);
      const slabH = district === 'park' ? PARK_HEIGHT : SIDEWALK_HEIGHT;

      // Block slab: top + curb sides
      if (district === 'park') {
        ch.grass.top(bx, bz, BLOCK_INNER - 2, BLOCK_INNER - 2, slabH, 6);
        // ring path + cross paths
        for (const [px, pz, pw, pd] of [
          [bx, bz + 17.5, BLOCK_INNER, 1], [bx, bz - 17.5, BLOCK_INNER, 1], [bx + 17.5, bz, 1, BLOCK_INNER - 2], [bx - 17.5, bz, 1, BLOCK_INNER - 2],
          [bx, bz, 3, BLOCK_INNER - 2], [bx, bz, BLOCK_INNER - 2, 3],
        ] as [number, number, number, number][]) ch.sidewalk.top(px, pz, pw, pd, slabH + 0.01, 6);
      } else {
        ch.sidewalk.top(bx, bz, BLOCK_INNER, BLOCK_INNER, slabH, 6);
      }
      ch.curb.boxSides(bx, bz, BLOCK_INNER, BLOCK_INNER, 0, slabH, 2, 2);

      // Street furniture along the four curbs (offset 16.8 m from centre)
      const curbOff = BLOCK_INNER_HALF - 1.2;
      const sides: [number, number, number][] = [
        [0, curbOff, 0], [0, -curbOff, Math.PI], [curbOff, 0, Math.PI / 2], [-curbOff, 0, -Math.PI / 2],
      ];
      sides.forEach(([ox, oz, ry], si) => {
        // Streetlight (arm points to the road = local +Z rotated by ry)
        const along = (si % 2 === 0 ? 1 : -1) * 8;
        const lx = bx + ox + (ox === 0 ? along : 0);
        const lz = bz + oz + (oz === 0 ? along : 0);
        pushProp(ch, 'lampPole', composeMatrix(lx, slabH, lz, ry));
        pushProp(ch, 'lampLens', composeMatrix(lx, slabH, lz, ry));
        const hx = lx + Math.sin(ry) * 2.35;
        const hz = lz + Math.cos(ry) * 2.35;
        streetlightHeads.push(new THREE.Vector3(hx, 7.1 + slabH, hz));
        pushProp(ch, 'lightPool', composeMatrix(hx, 0.03, hz, 0));
        collisions.addCircle(lx, lz, 0.22, 7.4, 'pole');

        // Trees between the lights (not downtown)
        if (district === 'midtown' || district === 'residential' || district === 'plaza') {
          const tx = bx + ox + (ox === 0 ? -along : 0);
          const tz = bz + oz + (oz === 0 ? -along : 0);
          const s = 0.8 + hash2(tx, tz, 5) * 0.5;
          pushProp(ch, 'trunk', composeMatrix(tx, slabH, tz, 0, s, s, s));
          const green = new THREE.Color().setHSL(0.26 + hash2(tx, tz, 6) * 0.08, 0.5, 0.26 + hash2(tx, tz, 7) * 0.1);
          pushProp(ch, 'crown', composeMatrix(tx, slabH, tz, hash2(tx, tz, 8) * 3, s, s, s), green);
          decor.trees.push({ x: tx, y: slabH, z: tz, s, pine: false });
          collisions.addCircle(tx, tz, 0.4 * s, 3, 'tree');
        }
        // Occasional bench / bin / hydrant
        if (hash2(bx, bz, 10 + si) > 0.55 && district !== 'park' && district !== 'wash' && district !== 'depot' && district !== 'hospital' && district !== 'police' && district !== 'gas') {
          const px = bx + ox * 0.97 + (ox === 0 ? 2.5 : 0);
          const pz = bz + oz * 0.97 + (oz === 0 ? 2.5 : 0);
          pushProp(ch, 'bin', composeMatrix(px, slabH, pz));
          collisions.addCircle(px, pz, 0.32, 0.9, 'prop');
        }
        if (hash2(bx, bz, 20 + si) > 0.7 && district !== 'wash' && district !== 'depot' && district !== 'hospital' && district !== 'police' && district !== 'gas') {
          const px = bx + ox + (ox === 0 ? -3.5 : 0);
          const pz = bz + oz + (oz === 0 ? -3.5 : 0);
          pushProp(ch, 'hydrant', composeMatrix(px, slabH, pz));
          collisions.addCircle(px, pz, 0.2, 0.8, 'prop');
        }
      });

      // Content of the block
      if (district === 'park') {
        const trees = 10;
        for (let i = 0; i < trees; i++) {
          const a = (i / trees) * Math.PI * 2 + r;
          const rad = 9 + hash2(bx, i, 3) * 5;
          const tx = bx + Math.cos(a) * rad;
          const tz = bz + Math.sin(a) * rad;
          if (Math.abs(tx - bx) < 2.5 || Math.abs(tz - bz) < 2.5) continue;
          const s = 0.9 + hash2(tx, tz, 9) * 0.6;
          const isPine = hash2(tx, tz, 11) > 0.6;
          pushProp(ch, 'trunk', composeMatrix(tx, slabH, tz, 0, s, s, s));
          pushProp(ch, isPine ? 'pine' : 'crown', composeMatrix(tx, slabH, tz, a, s, s, s),
            new THREE.Color().setHSL(isPine ? 0.36 : 0.27 + hash2(tx, tz, 12) * 0.07, 0.5, isPine ? 0.2 : 0.28));
          collisions.addCircle(tx, tz, 0.45 * s, 3, 'tree');
          decor.trees.push({ x: tx, y: slabH, z: tz, s, pine: isPine });
        }
        decor.parks.push({ x: bx, y: slabH, z: bz });
        pushProp(ch, 'fountain', composeMatrix(bx, slabH, bz));
        pushProp(ch, 'fountainWater', composeMatrix(bx, slabH, bz));
        collisions.addCircle(bx, bz, 3.3, 0.8, 'prop');
        for (const [dx, dz, ry] of [[6, 0, -Math.PI / 2], [-6, 0, Math.PI / 2], [0, 6, Math.PI], [0, -6, 0]] as [number, number, number][]) {
          pushProp(ch, 'bench', composeMatrix(bx + dx, slabH, bz + dz, ry));
          collisions.addBox(bx + dx - 0.9, bx + dx + 0.9, bz + dz - 0.9, bz + dz + 0.9, 0.9, 'prop');
        }
        continue;
      }

      // A TENZA Store and its test track (StoreBuilder), its car park (ParkingBuilder)
      // (a wash station: CityWashBuilder; the snowplow depot: PlowDepotBuilder; the hospital: HospitalBuilder; the police: PoliceBuilder; a gas station: GasStationBuilder)
      if (district === 'store' || district === 'track' || district === 'parking' || district === 'wash' || district === 'depot' || district === 'hospital' || district === 'police' || district === 'gas') continue;

      if (district === 'plaza') {
        for (const [dx, dz] of [[-12, -12], [12, -12], [-12, 12], [12, 12]] as [number, number][]) {
          pushProp(ch, 'planter', composeMatrix(bx + dx, slabH, bz + dz));
          pushProp(ch, 'trunk', composeMatrix(bx + dx, slabH + 0.7, bz + dz, 0, 0.7, 0.7, 0.7));
          pushProp(ch, 'crown', composeMatrix(bx + dx, slabH + 0.7, bz + dz, 0, 0.7, 0.7, 0.7), new THREE.Color(0x2f7a3a));
          collisions.addBox(bx + dx - 1.2, bx + dx + 1.2, bz + dz - 1.2, bz + dz + 1.2, 0.7 + slabH, 'prop');
        }
        continue;
      }

      const y0 = slabH;
      const distC = Math.max(Math.abs(bx), Math.abs(bz));
      const centerBoost = Math.max(0, 1 - distC / 220);

      const loop = loopBuildings(bx, bz);
      if (loop) {
        // The Loop: the real buildings of Chicago
        loop.forEach((b, i) => {
          addBuilding(ch, b.cx, b.cz, b.w, b.d, y0 + b.from, b.h, b.style, !b.from, 30 + i, false);
          if (b.h > 12 && Math.min(b.w, b.d) >= 6 && b.style !== 'steel') roofProps(ch, b.cx, b.cz, b.w, b.d, y0 + b.h, hash2(b.cx, b.cz, 31) * (b.h > 60 ? 1 : 0.7));
        });
        if (bx === WILLIS.x && bz === WILLIS.z) {
          for (const dx of [-26 / 3, 0]) {
            pushProp(ch, 'spire', composeMatrix(bx + dx, y0 + WILLIS.top, bz, 0, 0.8, 2, 0.8));
            pushProp(ch, 'beacon', composeMatrix(bx + dx, y0 + WILLIS.top + 40.5, bz));
          }
        }
      } else if (district === 'downtown') {
        if (r < 0.35) {
          const w = 22 + r2 * 6, d = 22 + hash2(bx, bz, 4) * 6;
          const h = 70 + centerBoost * 70 + r2 * 40;
          addBuilding(ch, bx, bz, w, d, y0, h, 'glass', true, 1);
          addBuilding(ch, bx, bz, w * 0.6, d * 0.6, y0 + h, 8 + r * 10, 'glass', false, 2);
          pushProp(ch, 'antenna', composeMatrix(bx, y0 + h + 8 + r * 10, bz));
          neonSign(ch, bx, bz, w, d, h, r2);
        } else if (r < 0.6) {
          const h1 = 30 + r2 * 15, h2 = 20 + r * 20, h3 = 14 + r2 * 12;
          addBuilding(ch, bx, bz, 28, 28, y0, h1, 'limestone', true, 3);
          addBuilding(ch, bx, bz, 20, 20, y0 + h1, h2, 'limestone', false, 4);
          addBuilding(ch, bx, bz, 12, 12, y0 + h1 + h2, h3, 'limestone', false, 5);
          const top = y0 + h1 + h2 + h3;
          pushProp(ch, 'spire', composeMatrix(bx, top, bz));
          pushProp(ch, 'beacon', composeMatrix(bx, top + 20.5, bz));
          neonSign(ch, bx, bz, 28, 28, h1, r2);
        } else if (r < 0.8) {
          const hA = 50 + r2 * 60 + centerBoost * 30, hB = 40 + r * 50;
          addBuilding(ch, bx - 7, bz, 13, 26, y0, hA, r2 > 0.5 ? 'glass' : 'office', true, 6);
          addBuilding(ch, bx + 7, bz, 13, 26, y0, hB, r2 > 0.5 ? 'office' : 'glass', true, 7);
          roofProps(ch, bx - 7, bz, 13, 26, y0 + hA, r);
          neonSign(ch, bx + 7, bz, 13, 26, hB, r);
        } else {
          const h = 45 + r2 * 45 + centerBoost * 30;
          addBuilding(ch, bx, bz, 26, 26, y0, h * 0.6, 'office', true, 8);
          addBuilding(ch, bx, bz, 20, 20, y0 + h * 0.6, h * 0.4, 'office', false, 9);
          roofProps(ch, bx, bz, 20, 20, y0 + h, r2);
          neonSign(ch, bx, bz, 26, 26, h * 0.6, r2);
        }
      } else if (district === 'midtown') {
        if (r < 0.3) {
          const h = 25 + r2 * 30;
          addBuilding(ch, bx, bz, 26, 26, y0, h, 'office', true, 10);
          roofProps(ch, bx, bz, 26, 26, y0 + h, r2 * 0.4);
          neonSign(ch, bx, bz, 26, 26, h, r2);
        } else if (r < 0.55) {
          const h1 = 25 + r2 * 20, h2 = 12 + r * 15;
          addBuilding(ch, bx, bz, 26, 26, y0, h1, 'limestone', true, 11);
          addBuilding(ch, bx, bz, 18, 18, y0 + h1, h2, 'limestone', false, 12);
          roofProps(ch, bx, bz, 18, 18, y0 + h1 + h2, r2);
        } else if (r < 0.82) {
          const n = r2 > 0.5 ? 3 : 2;
          const w = 28 / n;
          for (let i = 0; i < n; i++) {
            const cx = bx - 14 + w * (i + 0.5);
            const h = 14 + hash2(cx, bz, 13) * 26;
            const style: FacadeStyle = hash2(cx, bz, 14) > 0.5 ? 'brick' : 'office';
            addBuilding(ch, cx, bz, w - 0.6, 26, y0, h, style, true, 14 + i);
            roofProps(ch, cx, bz, w - 0.6, 26, y0 + h, hash2(cx, bz, 15));
          }
        } else {
          const h = 40 + r2 * 35;
          addBuilding(ch, bx, bz, 24, 24, y0, h, 'glass', true, 18);
          neonSign(ch, bx, bz, 24, 24, h, r);
        }
      } else {
        // Residential
        if (distC > 470 && r < 0.5) {
          // Detached houses with gable roofs and gardens
          ch.grass.top(bx, bz, 28, 28, y0 + 0.01, 6);
          for (const [dx, dz] of [[-7, -7], [7, -7], [-7, 7], [7, 7]] as [number, number][]) {
            const hx = bx + dx, hz = bz + dz;
            const wallH = 5.5 + hash2(hx, hz, 16) * 2.5;
            const style: FacadeStyle = hash2(hx, hz, 17) > 0.5 ? 'brick' : 'brownstone';
            addBuilding(ch, hx, hz, 9, 9, y0, wallH, style, false, 19, false);
            ch.tileRoof.gableRoof(hx, hz, 9.6, 9.6, y0 + wallH, 3, hash2(hx, hz, 18) > 0.5);
            const tx = hx + (dx > 0 ? 4 : -4) * 0.9, tz = hz + (dz > 0 ? 5.5 : -5.5);
            if (hash2(hx, hz, 19) > 0.35) {
              pushProp(ch, 'trunk', composeMatrix(tx, y0, tz, 0, 0.8, 0.8, 0.8));
              pushProp(ch, 'crown', composeMatrix(tx, y0, tz, 0, 0.8, 0.8, 0.8), new THREE.Color(0x3a7d3a));
              collisions.addCircle(tx, tz, 0.35, 3, 'tree');
            }
          }
        } else {
          // Brownstone rows along two opposite streets, garden in between
          const alongX = r2 > 0.5;
          ch.grass.top(bx, bz, alongX ? 28 : 6, alongX ? 6 : 28, y0 + 0.01, 6);
          for (const side of [-1, 1]) {
            for (let i = 0; i < 4; i++) {
              const off = -10.5 + i * 7;
              const hx = alongX ? bx + off : bx + side * 8.5;
              const hz = alongX ? bz + side * 8.5 : bz + off;
              const h = 10 + hash2(hx, hz, 20) * 8;
              const style: FacadeStyle = hash2(hx, hz, 21) > 0.4 ? 'brownstone' : 'brick';
              addBuilding(ch, hx, hz, alongX ? 6.8 : 11, alongX ? 11 : 6.8, y0, h, style, false, 22 + i);
              ch.trim.box(hx, y0 + h, hz, alongX ? 7.2 : 11.4, 0.7, alongX ? 11.4 : 7.2, 4);
            }
          }
        }
      }

      // Subway entrances in the busy districts
      if ((district === 'downtown' || district === 'midtown') && r2 < 0.2) {
        const sx = bx - 15.2, sz = bz - 12;
        pushProp(ch, 'subway', composeMatrix(sx, y0, sz, Math.PI / 2));
        pushProp(ch, 'globe', composeMatrix(sx, y0, sz, Math.PI / 2));
        collisions.addBox(sx - 1.9, sx + 1.9, sz - 1.3, sz + 1.3, 1.1 + y0, 'prop');
      }
    }
  }

  // Traffic signals: one pole on two opposite corners of every inner intersection.
  const signalEntries: { chunk: ChunkData; ix: number; iz: number; axis: 'ns' | 'ew'; m: THREE.Matrix4 }[] = [];
  for (const ix of ROAD_COORDS) {
    for (const iz of ROAD_COORDS) {
      if (Math.abs(ix) >= CITY_HALF || Math.abs(iz) >= CITY_HALF) continue;
      const ch = chunkFor(ix, iz);
      // (the lights themselves: TrafficLights, one pole on each corner; here their place in the collisions)
      void ch;
      for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) collisions.addCircle(ix + sx * 13.2, iz + sz * 13.2, 0.18, 3.4, 'pole');
    }
  }

  // STOP signs where there are no lights: streets meeting the ring road and the
  // highway ramps. Post on the right of the approach at the stop line, "STOP"
  // painted on the lanes before it (and a stop bar on the ramps, which have no
  // painted markings).
  for (const ap of stopApproaches()) {
    const fx = Math.sin(ap.heading), fz = Math.cos(ap.heading);
    const rx = -fz, rz = fx; // right of the approaching traffic
    const face = ap.heading + Math.PI; // plate turned towards the traffic
    const side = ap.ramp ? ACCESS_HALF + 1.6 : ROAD_HALF + 1.2;
    const back = ROAD_HALF + 4.6 + 0.8;
    const sx = ap.ix - fx * back + rx * side, sz = ap.iz - fz * back + rz * side;
    const ch = chunkFor(sx, sz);
    const y0 = ap.ramp ? 0 : SIDEWALK_HEIGHT;
    const m = composeMatrix(sx, y0, sz, face);
    pushProp(ch, 'stopPole', m);
    pushProp(ch, 'stopFace', m);
    pushProp(ch, 'stopBack', m);
    collisions.addCircle(sx, sz, 0.1, 2.8, 'pole');
    pushProp(ch, 'stopMark', composeMatrix(ap.ix - fx * 19.8 + rx * 4.9, 0.03, ap.iz - fz * 19.8 + rz * 4.9, face));
    if (ap.ramp) pushProp(ch, 'stopBar', composeMatrix(ap.ix - fx * 16.4 + rx * 5.8, 0.03, ap.iz - fz * 16.4 + rz * 5.8, face));
  }

  // --- Roads (global instanced meshes) --------------------------------------
  const segGeo = new THREE.PlaneGeometry(ROAD_WIDTH, BLOCK_SIZE - ROAD_WIDTH).rotateX(-Math.PI / 2);
  const segMatrices: THREE.Matrix4[] = [];
  for (const rx of ROAD_COORDS) {
    for (const bz of BLOCK_COORDS) {
      segMatrices.push(composeMatrix(rx, 0.01, bz, 0)); // north-south segment
      segMatrices.push(composeMatrix(bz, 0.01, rx, Math.PI / 2)); // east-west segment
    }
  }
  const roads = makeInstanced(segGeo, roadMat, segMatrices, undefined, { receiveShadow: opts.shadows });
  if (roads) group.add(roads);
  const interGeo = new THREE.PlaneGeometry(ROAD_WIDTH, ROAD_WIDTH).rotateX(-Math.PI / 2);
  const interMatrices: THREE.Matrix4[] = [];
  for (const ix of ROAD_COORDS) for (const iz of ROAD_COORDS) interMatrices.push(composeMatrix(ix, 0.011, iz, 0));
  const inters = makeInstanced(interGeo, interMat, interMatrices, undefined, { receiveShadow: opts.shadows });
  if (inters) group.add(inters);

  // --- Emit chunk meshes ----------------------------------------------------
  const chunks: CityChunk[] = [];
  const signalHeads: SignalHeadRef[] = [];
  const addMesh = (parent: THREE.Group, bucket: GeometryBucket, mat: THREE.Material, cast: boolean, receive = true) => {
    const g = bucket.toGeometry();
    if (!g) return;
    const m = new THREE.Mesh(g, mat);
    m.castShadow = cast && opts.shadows;
    m.receiveShadow = receive && opts.shadows;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    parent.add(m);
  };

  const propSetup: Record<string, { geo: THREE.BufferGeometry; mat: THREE.Material; cast?: boolean }> = {
    lampPole: { geo: geo.lampPole, mat: propMats.metal, cast: true },
    lampLens: { geo: geo.lampLens, mat: lampMaterial },
    lightPool: { geo: geo.lightPool, mat: lightPoolMaterial },
    trunk: { geo: geo.trunk, mat: propMats.trunk, cast: true },
    crown: { geo: geo.crown, mat: propMats.crown, cast: true },
    pine: { geo: geo.pine, mat: propMats.crown, cast: true },
    bench: { geo: geo.bench, mat: propMats.bench },
    bin: { geo: geo.bin, mat: propMats.bin },
    hydrant: { geo: geo.hydrant, mat: propMats.hydrant },
    signalPole: { geo: geo.signalPole, mat: propMats.metal, cast: true },
    subway: { geo: geo.subway, mat: propMats.subway },
    globe: { geo: geo.globe, mat: globeMaterial },
    waterTank: { geo: geo.waterTank, mat: propMats.tank, cast: true },
    acUnit: { geo: geo.acUnit, mat: propMats.ac },
    antenna: { geo: geo.antenna, mat: propMats.metal },
    spire: { geo: geo.spire, mat: propMats.metal, cast: true },
    beacon: { geo: geo.beacon, mat: beaconMaterial },
    neon: { geo: geo.neon, mat: neonMaterial },
    planter: { geo: geo.planter, mat: propMats.stone },
    fountain: { geo: geo.fountain, mat: propMats.stone },
    fountainWater: { geo: geo.fountainWater, mat: waterMat },
    stopPole: { geo: geo.stopPole, mat: propMats.metal, cast: true },
    stopFace: { geo: geo.stopFace, mat: stopMats.face },
    stopBack: { geo: geo.stopBack, mat: stopMats.back },
    stopMark: { geo: geo.stopMark, mat: stopMats.mark },
    stopBar: { geo: geo.stopBar, mat: stopMats.bar },
  };
  // Rooftop / tall props stay visible with the building mass.
  const massProps = new Set(['waterTank', 'antenna', 'spire', 'beacon', 'neon']);

  for (const ch of chunkMap.values()) {
    const mass = new THREE.Group();
    const detail = new THREE.Group();
    for (const style of FACADE_STYLES) addMesh(mass, ch.facade[style], facadeMat[style], true);
    addMesh(mass, ch.roof, roofMat, false);
    addMesh(mass, ch.trim, trimMat, true);
    addMesh(mass, ch.tileRoof, tileRoofMat, true);
    addMesh(mass, ch.sidewalk, sidewalkMat, false);
    addMesh(mass, ch.curb, curbMat, false);
    addMesh(mass, ch.grass, grassMat, false);
    addMesh(mass, ch.water, waterMat, false);

    for (const [kind, matrices] of Object.entries(ch.props)) {
      const setup = propSetup[kind];
      if (!setup) continue;
      const inst = makeInstanced(setup.geo, setup.mat, matrices, ch.propColors[kind], { castShadow: Boolean(setup.cast) && opts.shadows });
      if (!inst) continue;
      if (kind === 'lightPool') inst.renderOrder = 2;
      if (kind === 'stopMark' || kind === 'stopBar') inst.renderOrder = 1;
      (massProps.has(kind) ? mass : detail).add(inst);
    }

    // Signal heads for this chunk
    const entries = signalEntries.filter((e) => e.chunk === ch);
    if (entries.length > 0) {
      const heads = new THREE.InstancedMesh(geo.signalHead, signalMaterial, entries.length);
      entries.forEach((e, i) => {
        heads.setMatrixAt(i, e.m);
        heads.setColorAt(i, new THREE.Color(0x22c55e));
        signalHeads.push({ mesh: heads, index: i, ix: e.ix, iz: e.iz, axis: e.axis });
      });
      heads.instanceMatrix.needsUpdate = true;
      heads.computeBoundingSphere();
      detail.add(heads);
    }

    group.add(mass);
    group.add(detail);
    chunks.push({ cx: ch.cx, cz: ch.cz, radius: CHUNK * 0.75, mass, detail });
  }

  // --- Steam vents (NYC classic) ---------------------------------------------
  const steam: THREE.Points[] = [];
  const steamMat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.6, transparent: true, opacity: 0.35, depthWrite: false });
  for (const [sx, sz] of [[20, 5], [-45, 65], [125, -60], [-110, -120], [245, 185]] as [number, number][]) {
    const count = 40;
    const pg = new THREE.BufferGeometry();
    const pp = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pp[i * 3] = sx + (Math.random() - 0.5) * 0.8;
      pp[i * 3 + 1] = Math.random() * 5;
      pp[i * 3 + 2] = sz + (Math.random() - 0.5) * 0.8;
    }
    pg.setAttribute('position', new THREE.BufferAttribute(pp, 3));
    const pts = new THREE.Points(pg, steamMat);
    pts.frustumCulled = false;
    pts.userData.origin = [sx, sz];
    group.add(pts);
    steam.push(pts);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.05, 12), propMats.metal);
    lid.position.set(sx, 0.03, sz);
    group.add(lid);
  }

  // --- Skyline: suburbs round the city, far towers beyond them (no collision,
  // cheap: both are off limits). Laid out on square rings (Chebyshev
  // distance), clear of the access road, the interchange and the highway.
  let skyline: THREE.Object3D | null = null;
  if (opts.skyline) {
    const bucket = new GeometryBucket();
    const tex = facadeTex.office;
    const rings = [
      { n: 220, from: CITY_FENCE + 50, span: 560, hMin: 20, hVar: 90, seed: 0 },
      { n: 200, from: CITY_FENCE + 760, span: 300, hMin: 30, hVar: 120, seed: 50 },
    ];
    for (const r of rings) {
      for (let i = 0; i < r.n; i++) {
        const a = ((i + hash2(i, 9, 40 + r.seed) * 0.6) / r.n) * Math.PI * 2;
        const w = 20 + hash2(i, 2, 31 + r.seed) * 30;
        const ring = r.from + w / 2 + hash2(i, 1, 30 + r.seed) * Math.max(0, r.span - w);
        const ca = Math.cos(a), sa = Math.sin(a);
        const x = (ca * ring) / Math.max(Math.abs(ca), Math.abs(sa));
        const z = (sa * ring) / Math.max(Math.abs(ca), Math.abs(sa));
        // Keep the access road, the interchange and the highway's corridor clear
        if (x > 0 && Math.abs(z) < w / 2 + ACCESS_HALF + 30) continue;
        if (x > IC.x - IC_ZONE.west - w && x < IC.x + IC_ZONE.east + w && Math.abs(z - IC.z) < IC_ZONE.south + w) continue;
        const near = hwProject(x, z, false);
        if (near && near.d < w * 0.75 + 150) continue;
        const h = r.hMin + hash2(i, 3, 32 + r.seed) * r.hVar;
        bucket.boxSides(x, z, w, w, 0, h, tex.tileW, tex.tileH, hash2(i, 4, 33 + r.seed) * 4, 0);
      }
    }
    const g = bucket.toGeometry();
    if (g) {
      const m = new THREE.Mesh(g, facadeMat.office);
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      group.add(m);
      skyline = m;
    }
  }

  return {
    group,
    chunks,
    streetlightHeads,
    decor,
    facadeMaterials: FACADE_STYLES.map((s) => facadeMat[s]),
    groundMaterials: [roadMat, interMat, sidewalkMat],
    roofMaterials: [roofMat, tileRoofMat, curbMat, trimMat, propMats.crown, propMats.bench, propMats.bin, propMats.ac, propMats.tank, propMats.stone],
    grassMaterial: grassMat,
    neonMaterial,
    lampMaterial,
    lightPoolMaterial,
    beaconMaterial,
    signalHeads,
    steam,
    skyline,
    buildingCount,
  };
}
