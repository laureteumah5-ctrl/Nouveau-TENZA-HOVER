// Perimeter highway (R = 640 m square ring with R = 80 m corners), ramps,
// rest areas, gantries, median lighting, world boundary and terrain.
import * as THREE from 'three';
import {
  HW_HALF_WIDTH, HW_INNER, HW_RAMP_HALF_GAP, HW_RAMP_HALF_WIDTH, CITY_HALF, ROAD_HALF, WORLD_LIMIT,
} from '../../data/world';
import { CHARGING_STATIONS, REST_AREA_HALF_GAP } from '../../data/stations';
import { HIGHWAY_LOOP_LENGTH, HIGHWAY_QUARTER_LENGTH, getHighwayPointAtS } from '../../utils/navigation';
import { CollisionWorld } from '../engine/CollisionSystem';
import { GeometryBucket, composeMatrix, makeInstanced } from './geometry';
import { createGrassTexture, createHighwayTexture, createLabelTexture, createSidewalkTexture } from './textures';

export interface HighwayBuildResult {
  group: THREE.Group;
  lightHeads: THREE.Vector3[];
  surfaceMaterial: THREE.MeshStandardMaterial;
  railGlowMaterial: THREE.MeshStandardMaterial;
  lampMaterial: THREE.MeshBasicMaterial;
}

export const RAMP_S = [0, 1, 2, 3].map((k) => k * HIGHWAY_QUARTER_LENGTH + 560);

export function restAreaS(): number[] {
  const Q = HIGHWAY_QUARTER_LENGTH;
  const out: number[] = [];
  for (const st of CHARGING_STATIONS) {
    if (st.type !== 'highway') continue;
    if (st.z > 600) out.push(st.x + 560);
    else if (st.x > 600) out.push(Q + (560 - st.z));
    else if (st.z < -600) out.push(2 * Q + (560 - st.x));
    else out.push(3 * Q + (st.z + 560));
  }
  return out;
}

function sampleLoop(offset: number, s0: number, s1: number, step = 8): { x: number; z: number }[] {
  const pts: { x: number; z: number }[] = [];
  const n = Math.max(1, Math.ceil((s1 - s0) / step));
  for (let i = 0; i <= n; i++) pts.push(getHighwayPointAtS(s0 + ((s1 - s0) * i) / n, offset));
  return pts;
}

/** Splits the loop [0, L) into ranges that avoid the given gaps (s centre, half size). */
function rangesWithGaps(gaps: { s: number; half: number }[]): [number, number][] {
  const L = HIGHWAY_LOOP_LENGTH;
  const sorted = [...gaps].sort((a, b) => a.s - b.s);
  const ranges: [number, number][] = [];
  if (sorted.length === 0) return [[0, L]];
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    const b = sorted[(i + 1) % sorted.length];
    const start = a.s + a.half;
    let end = b.s - b.half;
    if (i === sorted.length - 1) end += L;
    if (end > start) ranges.push([start, end]);
  }
  return ranges;
}

export function buildHighway(scene: THREE.Scene, collisions: CollisionWorld, opts: { shadows: boolean; lightPoolMaterial?: THREE.Material }): HighwayBuildResult {
  const group = new THREE.Group();
  group.name = 'highway';
  scene.add(group);
  const L = HIGHWAY_LOOP_LENGTH;

  // --- Terrain (grass everywhere around the city) ----------------------------
  const grassTex = createGrassTexture();
  grassTex.repeat.set(400, 400);
  // Subdivided and pushed back in depth: two 3 km triangles lose so much depth
  // precision that the grass could show through the roads at grazing angles.
  const terrain = new THREE.Mesh(
    new THREE.PlaneGeometry(3000, 3000, 30, 30).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1, color: 0x9fb89a, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4 }),
  );
  terrain.position.y = -0.04;
  terrain.receiveShadow = opts.shadows;
  group.add(terrain);

  // Concrete verge between the city edge road and the highway.
  const vergeTex = createSidewalkTexture();
  vergeTex.repeat.set(200, 4);
  const vergeMat = new THREE.MeshStandardMaterial({ map: vergeTex, roughness: 0.9, color: 0xb8bcc4 });
  for (const [x, z, w, d] of [
    [0, CITY_HALF + ROAD_HALF + 7, 1224 + 28, 14], [0, -(CITY_HALF + ROAD_HALF + 7), 1224 + 28, 14],
    [CITY_HALF + ROAD_HALF + 7, 0, 14, 1224], [-(CITY_HALF + ROAD_HALF + 7), 0, 14, 1224],
  ] as [number, number, number, number][]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), vergeMat);
    m.position.set(x, -0.005, z);
    m.receiveShadow = opts.shadows;
    group.add(m);
  }

  // --- Road surface: one continuous ribbon around the loop -----------------
  const hwTex = createHighwayTexture();
  hwTex.wrapT = THREE.RepeatWrapping;
  const surfaceMaterial = new THREE.MeshStandardMaterial({ map: hwTex, roughness: 0.8, metalness: 0.05 });
  const surf = new GeometryBucket();
  const loop = sampleLoop(0, 0, L, 10);
  surf.ribbon(loop, HW_HALF_WIDTH, 0.02, 40);
  const surfMesh = new THREE.Mesh(surf.toGeometry()!, surfaceMaterial);
  surfMesh.receiveShadow = opts.shadows;
  group.add(surfMesh);

  // Ramps (city edge road → highway inner edge) and rest areas
  const plainAsphalt = new THREE.MeshStandardMaterial({ color: 0x2a2d34, roughness: 0.85 });
  const aprons = new GeometryBucket();
  const rampLen = HW_INNER - (CITY_HALF + ROAD_HALF);
  const rampMid = CITY_HALF + ROAD_HALF + rampLen / 2;
  for (const [x, z, w, d] of [
    [0, rampMid, HW_RAMP_HALF_WIDTH * 2, rampLen], [0, -rampMid, HW_RAMP_HALF_WIDTH * 2, rampLen],
    [rampMid, 0, rampLen, HW_RAMP_HALF_WIDTH * 2], [-rampMid, 0, rampLen, HW_RAMP_HALF_WIDTH * 2],
  ] as [number, number, number, number][]) aprons.top(x, z, w, d, 0.015, 8);
  const restS = restAreaS();
  for (const s of restS) {
    // Apron joins the outer edge of the carriageway (654) to the station (673+9)
    const pts = sampleLoop(28.25, s - REST_AREA_HALF_GAP - 2, s + REST_AREA_HALF_GAP + 2, 4);
    aprons.ribbon(pts, 28.5, 0.015, 8);
  }
  const apronMesh = new THREE.Mesh(aprons.toGeometry()!, plainAsphalt);
  apronMesh.receiveShadow = opts.shadows;
  group.add(apronMesh);

  // --- Barriers --------------------------------------------------------------
  const barrierMat = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.7 });
  const railGlowMaterial = new THREE.MeshStandardMaterial({ color: 0x0891b2, emissive: 0x06b6d4, emissiveIntensity: 1.2, roughness: 0.3 });
  const barriers = new GeometryBucket();
  const glow = new GeometryBucket();

  const addRail = (offset: number, gaps: { s: number; half: number }[], height: number, halfT: number) => {
    for (const [s0, s1] of rangesWithGaps(gaps)) {
      const pts = sampleLoop(offset, s0, s1, 8);
      barriers.wallAlong(pts, halfT, 0, height, 4);
      glow.wallAlong(pts, halfT * 0.5, height, height + 0.12, 4);
      collisions.addPolyline(pts, halfT + 0.05, height, 'rail');
    }
  };
  addRail(0, RAMP_S.map((s) => ({ s, half: HW_RAMP_HALF_GAP })), 1.1, 0.35); // median
  addRail(-HW_HALF_WIDTH - 0.3, RAMP_S.map((s) => ({ s, half: HW_RAMP_HALF_WIDTH + 0.5 })), 1.0, 0.25); // inner rail
  addRail(HW_HALF_WIDTH + 0.3, restS.map((s) => ({ s, half: REST_AREA_HALF_GAP })), 1.0, 0.25); // outer rail

  // Ramp side walls (city edge → inner highway rail)
  for (const sign of [-1, 1]) {
    for (const side of [-1, 1]) {
      const a = CITY_HALF + ROAD_HALF, b = HW_INNER;
      const off = side * (HW_RAMP_HALF_WIDTH + 0.4);
      const segs: [number, number, number, number][] = [
        [off, sign * a, off, sign * b],
        [sign * a, off, sign * b, off],
      ];
      for (const [x1, z1, x2, z2] of segs) {
        barriers.wallAlong([{ x: x1, z: z1 }, { x: x2, z: z2 }], 0.25, 0, 1.0);
        collisions.addSegment(x1, z1, x2, z2, 0.3, 1.0, 'rail');
      }
    }
  }

  // World boundary wall
  const W = WORLD_LIMIT;
  const boundary = [
    { x: -W, z: -W }, { x: W, z: -W }, { x: W, z: W }, { x: -W, z: W }, { x: -W, z: -W },
  ];
  barriers.wallAlong(boundary, 0.4, 0, 2.4, 4);
  glow.wallAlong(boundary, 0.2, 2.4, 2.55, 4);
  collisions.addPolyline(boundary, 0.5, 50, 'barrier');

  const barrierMesh = new THREE.Mesh(barriers.toGeometry()!, barrierMat);
  barrierMesh.castShadow = opts.shadows;
  barrierMesh.receiveShadow = opts.shadows;
  group.add(barrierMesh);
  group.add(new THREE.Mesh(glow.toGeometry()!, railGlowMaterial));

  // --- Median light poles ------------------------------------------------------
  const lightHeads: THREE.Vector3[] = [];
  const poleGeo = new THREE.CylinderGeometry(0.14, 0.22, 11, 8).translate(0, 5.5, 0);
  const barGeo = new THREE.BoxGeometry(6, 0.18, 0.3).translate(0, 10.8, 0);
  const lampGeo = new THREE.BoxGeometry(5.6, 0.12, 0.28).translate(0, 10.68, 0);
  const lampMaterial = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.8, roughness: 0.3 });
  const poleM: THREE.Matrix4[] = [];
  for (let s = 40; s < L; s += 90) {
    if (RAMP_S.some((r) => Math.abs(((s - r + L / 2) % L) - L / 2) < HW_RAMP_HALF_GAP + 6)) continue;
    const p = getHighwayPointAtS(s, 0);
    const q = getHighwayPointAtS(s + 1, 0);
    const heading = Math.atan2(q.x - p.x, q.z - p.z);
    poleM.push(composeMatrix(p.x, 1.1, p.z, heading));
    const side = getHighwayPointAtS(s, 3);
    const side2 = getHighwayPointAtS(s, -3);
    lightHeads.push(new THREE.Vector3(side.x, 11.5, side.z), new THREE.Vector3(side2.x, 11.5, side2.z));
  }
  for (const [geo, mat] of [[poleGeo, poleMat], [barGeo, poleMat], [lampGeo, lampMaterial]] as [THREE.BufferGeometry, THREE.Material][]) {
    const inst = makeInstanced(geo, mat, poleM, undefined, { castShadow: false });
    if (inst) group.add(inst);
  }
  // Pools of light on both carriageways (same night-time material as the city's)
  if (opts.lightPoolMaterial) {
    const poolGeo = new THREE.PlaneGeometry(22, 22).rotateX(-Math.PI / 2);
    const pools = makeInstanced(poolGeo, opts.lightPoolMaterial, lightHeads.map((p) => composeMatrix(p.x, 0.05, p.z)), undefined, { castShadow: false });
    if (pools) {
      pools.renderOrder = 2;
      group.add(pools);
    }
  }

  // --- Overhead gantries with signs -------------------------------------------
  const gantryMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.8, roughness: 0.35 });
  // RAMP_S order: +z side (south), +x (east), -z (north), -x (west)
  const exitNames = ['SORTIE SUD', 'SORTIE EST', 'SORTIE NORD', 'SORTIE OUEST'];
  // Each sign hangs over one carriageway and faces the traffic coming on it
  // (side 1: outer carriageway, travelling +s; side -1: inner, travelling -s);
  // from behind it is a plain dark panel (no mirrored text).
  const signBackGeo = new THREE.BoxGeometry(9.2, 2.73, 0.12);
  const addGantry = (s: number, signs: { side: 1 | -1; title: string; subtitle: string; color: string }[]) => {
    const p = getHighwayPointAtS(s, 0);
    const q = getHighwayPointAtS(s + 1, 0);
    const heading = Math.atan2(q.x - p.x, q.z - p.z);
    const g = new THREE.Group();
    g.position.set(p.x, 0, p.z);
    g.rotation.y = heading;
    const beam = new THREE.Mesh(new THREE.BoxGeometry(31, 0.7, 0.7), gantryMat);
    beam.position.y = 8.6;
    g.add(beam);
    for (const x of [-15.3, 15.3]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.5, 8.6, 0.5), gantryMat);
      leg.position.set(x, 4.3, 0);
      g.add(leg);
      collisions.addCircle(p.x + Math.cos(heading) * x, p.z - Math.sin(heading) * x, 0.4, 9, 'pole');
    }
    for (const sg of signs) {
      // Local +x is the inner side of the ring (the -s carriageway)
      const x = sg.side > 0 ? -6.5 : 6.5;
      const tex = createLabelTexture(sg.title, sg.subtitle, sg.color, 640, 180);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(9, 2.53), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
      // Plane normal = local +z (direction +s): turned round for the +s traffic
      face.rotation.y = sg.side > 0 ? Math.PI : 0;
      face.position.set(x, 10.4, sg.side > 0 ? -0.08 : 0.08);
      g.add(face);
      const back = new THREE.Mesh(signBackGeo, gantryMat);
      back.position.set(x, 10.4, 0);
      g.add(back);
    }
    group.add(g);
  };
  // Exits: announced 140 m before the ramp on each carriageway
  RAMP_S.forEach((s, i) => {
    addGantry(s - 140, [{ side: 1, title: `↘ ${exitNames[i]} 140 m`, subtitle: 'CENTRE-VILLE', color: '#22c55e' }]);
    addGantry(s + 140, [{ side: -1, title: `↘ ${exitNames[i]} 140 m`, subtitle: 'CENTRE-VILLE', color: '#22c55e' }]);
  });
  // Rest areas are reached from the outer carriageway only
  restS.forEach((s) => addGantry(s - 180, [{ side: 1, title: '⚡ AIRE DE RECHARGE', subtitle: 'HYPERCHARGER T3 500 kW', color: '#f59e0b' }]));
  [0.25, 0.75].forEach((f) => {
    for (let k = 0; k < 4; k++) {
      addGantry(k * HIGHWAY_QUARTER_LENGTH + 1120 * f, ([1, -1] as const).map((side) => ({ side, title: 'AUTOROUTE PÉRIPHÉRIQUE', subtitle: 'BOUCLE 5 KM', color: '#38bdf8' })));
    }
  });

  return { group, lightHeads, surfaceMaterial, railGlowMaterial, lampMaterial };
}
