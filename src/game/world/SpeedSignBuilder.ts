// Speed limit signs (round, red ring, black number), on the right of the
// traffic they are meant for and turned towards it:
// - town (50): where each street is entered from the ring road, along the
//   main streets every few blocks, on the ring road,
// - ramps (70), towards the highway,
// - highway (130): after each ramp and every ~400 m on both carriageways,
// - rest areas (30), at their entrance.
// The limits themselves are in data/speedLimits.
import * as THREE from 'three';
import { CITY_HALF, HW_CORNER_CENTER, HW_HALF_WIDTH, HW_INNER, HW_RAMP_HALF_WIDTH, ROAD_HALF, SIDEWALK_HEIGHT } from '../../data/world';
import { LIMIT_CITY, LIMIT_HIGHWAY, LIMIT_RAMP, LIMIT_REST } from '../../data/speedLimits';
import { HIGHWAY_LOOP_LENGTH, HIGHWAY_QUARTER_LENGTH, getHighwayPointAtS } from '../../utils/navigation';
import { CollisionWorld } from '../engine/CollisionSystem';
import { composeMatrix, makeInstanced } from './geometry';
import { createSpeedLimitTexture } from './textures';
import { RAMP_S, restAreaS } from './HighwayBuilder';

interface SignSpot { x: number; y: number; z: number; face: number; kmh: number; scale: number }

/** Every sign of the world (also used by the tests). */
export function speedSignSpots(): SignSpot[] {
  const out: SignSpot[] = [];
  /** Sign for traffic heading `heading` at (x, z) of the lane axis, `side` metres to its right. */
  const at = (x: number, z: number, heading: number, side: number, kmh: number, y = SIDEWALK_HEIGHT, scale = 1.3) => {
    const fx = Math.sin(heading), fz = Math.cos(heading);
    out.push({ x: x - fz * side, z: z + fx * side, y, face: heading + Math.PI, kmh, scale });
  };
  const H = CITY_HALF;
  const walk = ROAD_HALF + 1.2;
  // Streets entered from the ring road (both axes, both sides of the town)
  for (let k = -H + 60; k <= H - 60; k += 60) {
    for (const sg of [1, -1]) {
      const inside = sg * (H - ROAD_HALF - 16);
      at(k, inside, sg > 0 ? Math.PI : 0, walk, LIMIT_CITY); // street along z, going away from the edge
      at(inside, k, sg > 0 ? -Math.PI / 2 : Math.PI / 2, walk, LIMIT_CITY); // street along x
    }
  }
  // Reminders along every fourth street, both directions
  for (let c = -480; c <= 480; c += 240) {
    for (const a of [-450, -210, 30, 270, 510]) {
      at(c, a, 0, walk, LIMIT_CITY);
      at(c, -a, Math.PI, walk, LIMIT_CITY);
      at(a, c, Math.PI / 2, walk, LIMIT_CITY);
      at(-a, c, -Math.PI / 2, walk, LIMIT_CITY);
    }
  }
  // Ring road, both directions on each side
  for (const sg of [1, -1]) {
    for (const a of [-300, 300]) {
      at(a, sg * H, Math.PI / 2, walk, LIMIT_CITY);
      at(-a, sg * H, -Math.PI / 2, walk, LIMIT_CITY);
      at(sg * H, a, 0, walk, LIMIT_CITY);
      at(sg * H, -a, Math.PI, walk, LIMIT_CITY);
    }
  }
  // Ramps: leaving the ring road towards the highway
  const rampSide = HW_RAMP_HALF_WIDTH + 1.6;
  at(0, H + ROAD_HALF + 2, 0, rampSide, LIMIT_RAMP, 0);
  at(0, -H - ROAD_HALF - 2, Math.PI, rampSide, LIMIT_RAMP, 0);
  at(H + ROAD_HALF + 2, 0, Math.PI / 2, rampSide, LIMIT_RAMP, 0);
  at(-H - ROAD_HALF - 2, 0, -Math.PI / 2, rampSide, LIMIT_RAMP, 0);
  // Reminders along the 600 m ramps, both ways
  for (let d = H + ROAD_HALF + 200; d < HW_INNER - 100; d += 200) {
    at(0, d, 0, rampSide, LIMIT_RAMP, 0);
    at(0, d + 40, Math.PI, rampSide, LIMIT_RAMP, 0);
    at(0, -d, Math.PI, rampSide, LIMIT_RAMP, 0);
    at(0, -d - 40, 0, rampSide, LIMIT_RAMP, 0);
    at(d, 0, Math.PI / 2, rampSide, LIMIT_RAMP, 0);
    at(d + 40, 0, -Math.PI / 2, rampSide, LIMIT_RAMP, 0);
    at(-d, 0, -Math.PI / 2, rampSide, LIMIT_RAMP, 0);
    at(-d - 40, 0, Math.PI / 2, rampSide, LIMIT_RAMP, 0);
  }
  // Highway: side 1 = outer carriageway (+s), side -1 = inner one (-s); the
  // sign stands beyond the edge of the carriageway, on its right
  const L = HIGHWAY_LOOP_LENGTH;
  const Q = HIGHWAY_QUARTER_LENGTH;
  const rest = restAreaS();
  const near = (s: number, list: number[], d: number) => list.some((r) => Math.abs(((s - r + L * 1.5) % L) - L / 2) < d);
  // Gantries (their legs stand beyond both edges) and the ramp / rest area openings
  const gantries = [...RAMP_S.flatMap((r) => [r - 140, r + 140]), ...rest.map((r) => r - 180), ...[0, 1, 2, 3].flatMap((k) => [k * Q + HW_CORNER_CENTER * 0.5, k * Q + HW_CORNER_CENTER * 1.5])];
  const hwSign = (s: number, side: 1 | -1, kmh: number, off = HW_HALF_WIDTH + 2.2) => {
    const p = getHighwayPointAtS(((s % L) + L) % L, side * off);
    const q = getHighwayPointAtS(((s + side) % L + L) % L, side * off);
    const heading = Math.atan2(q.x - p.x, q.z - p.z);
    out.push({ x: p.x, y: 0, z: p.z, face: heading + Math.PI, kmh, scale: 2 });
  };
  for (const side of [1, -1] as const) {
    const spots = RAMP_S.map((r) => r + side * 70);
    for (let s = 200; s < L; s += 400) spots.push(s);
    for (const s of spots) {
      if (near(s, gantries, 14) || near(s, RAMP_S, 40)) continue;
      if (side > 0 && near(s, rest, 70)) continue;
      hwSign(s, side, LIMIT_HIGHWAY);
    }
  }
  // Rest areas (outer carriageway only): at the entrance, inside the area,
  // clear of the lanes that curve in and out (see RoutePlanner restEntry / restExit)
  for (const r of rest) hwSign(r - 2, 1, LIMIT_REST, HW_HALF_WIDTH + 5);
  return out;
}

export function buildSpeedSigns(scene: THREE.Scene, collisions: CollisionWorld): THREE.Group {
  const group = new THREE.Group();
  group.name = 'speed-signs';
  const pole = new THREE.CylinderGeometry(0.04, 0.05, 2.8, 8).translate(0, 1.4, 0);
  const face = new THREE.CircleGeometry(0.42, 28).translate(0, 2.45, 0.05);
  const back = new THREE.CircleGeometry(0.42, 28).rotateY(Math.PI).translate(0, 2.45, 0.035);
  const metal = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.6, metalness: 0.5 });
  const spots = speedSignSpots();
  const matrices = spots.map((p) => composeMatrix(p.x, p.y, p.z, p.face, p.scale, p.scale, p.scale));
  for (const [geo, mat] of [[pole, metal], [back, metal]] as const) {
    const inst = makeInstanced(geo, mat, matrices, undefined, { castShadow: false });
    if (inst) group.add(inst);
  }
  for (const kmh of [...new Set(spots.map((p) => p.kmh))]) {
    const tex = createSpeedLimitTexture(kmh);
    // Slightly self-lit, like a retro-reflective plate, so it still reads at night
    const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.16, roughness: 0.45, metalness: 0.1, transparent: true, alphaTest: 0.5 });
    const inst = makeInstanced(face, mat, spots.filter((p) => p.kmh === kmh).map((p) => composeMatrix(p.x, p.y, p.z, p.face, p.scale, p.scale, p.scale)), undefined, { castShadow: false });
    if (inst) group.add(inst);
  }
  for (const p of spots) collisions.addCircle(p.x, p.z, 0.1 * p.scale, 2.8 * p.scale, 'pole');
  scene.add(group);
  return group;
}
