// Speed limit signs (round, red ring, black number), on the right of the
// traffic they are meant for and turned towards it:
// - town (50): where each street is entered from the ring road, along the
//   main streets every few blocks, on the ring road, and at the east gate
//   coming in from the highway,
// - the access road, the direct slip roads, the way down to Les Érables (70),
//   the loops of the interchange (50),
// - the highway (110): after each way onto it and every kilometre on both
//   carriageways; 70 where it ends,
// - rest areas (30), at their entrance; Les Érables (30), at its arch and
//   along its streets,
// - the road to the Quartier des Cèdres (70); in the district, 50 on its
//   boulevard and 40 in the avenues turned into from it.
// The limits themselves are in data/speedLimits.
import * as THREE from 'three';
import { CITY_HALF, ROAD_HALF, SIDEWALK_HEIGHT } from '../../data/world';
import { LIMIT_CITY, LIMIT_ERABLES, LIMIT_HIGHWAY, LIMIT_HIGHWAY_FAST, LIMIT_LOOP, LIMIT_RAMP, LIMIT_REST, LIMIT_RESIDENTIAL, LIMIT_RESIDENTIAL_MAIN } from '../../data/speedLimits';
import { RES, RES_AVENUE_Z, RES_KERB } from '../../data/residential';
import {
  ACCESS_HALF, ERABLES_GATE, EXIT_HALF, EXIT_ROAD, NORTH_ROAD, HW_KM0, HW_LENGTH, HW_START, TUNNEL_NORTH_S, HW_RAIL, IC, REST, REST_AREAS, ROUNDABOUT, SLIP_ROADS, UT, UTURNS, accessHeight, hwFrame, hwHeight, hwProject,
  restHeading, restLaneW, restPoint,
  HW_MEDIAN_HALF,
} from '../../data/highway';
import { ER_EDGES, ER_KERB, erWorld } from '../../data/erables';
import { CollisionWorld } from '../engine/CollisionSystem';
import { composeMatrix, makeInstanced } from './geometry';
import { createSpeedLimitTexture } from './textures';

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
  // The access road: 70 leaving the gate, reminders both ways, 50 coming in to town
  const accSide = ACCESS_HALF + 1.5;
  const acc = (x: number, east: boolean, kmh: number) => at(x, IC.z, east ? Math.PI / 2 : -Math.PI / 2, accSide, kmh, accessHeight(x - IC.x));
  acc(H + ROAD_HALF + 18, true, LIMIT_RAMP);
  acc(H + ROAD_HALF + 46, false, LIMIT_CITY);
  acc(IC.x + 120, true, LIMIT_RAMP);
  acc(IC.x - 120, false, LIMIT_RAMP);
  acc(ROUNDABOUT.x - 70, false, LIMIT_RAMP);
  // Slip roads: their own limit a little way in (50 round the loops, 70 on the direct ones)
  for (const r of SLIP_ROADS) {
    const i = Math.min(r.pts.length - 2, r.kind === 'loop' ? 5 : 9);
    const p = r.pts[i], q = r.pts[i + 1];
    at(p.x, p.z, Math.atan2(q.x - p.x, q.z - p.z), r.half + 1.4, r.kind === 'loop' ? LIMIT_LOOP : LIMIT_RAMP, p.y, 1.6);
  }
  // Highway: side 1 = the carriageway to Les Érables (+s), side -1 = the one to
  // the city (-s); the sign stands beyond the guard rail, on the right
  const f = hwFrame(0);
  const hwSign = (s: number, side: 1 | -1, kmh: number, off = HW_RAIL + 1.7, scale = 2) => {
    hwFrame(s, f);
    const heading = side > 0 ? f.h : f.h + Math.PI;
    out.push({ x: f.x + f.rx * side * off, y: hwHeight(s), z: f.z + f.rz * side * off, face: heading + Math.PI, kmh, scale });
  };
  // (after the interchange and after each rest area, then every kilometre; not where a slip road or a rest area's lane leaves or joins)
  const busy = (s: number, side: 1 | -1) => Math.abs(s - HW_KM0) < 400 || REST_AREAS.some((r) => r.side === side && Math.abs(s - r.s) < REST.reach + 90)
    || UTURNS.some((u) => {
      // (in the U-turn's own frame)
      const ls = UT.s + u.dir * (s - u.s);
      return side * u.dir > 0 ? ls > UT.s - 500 && ls < UT.s + 150 : ls > UT.s - 660 && ls < UT.s + 30;
    });
  for (const side of [1, -1] as const) {
    const spots = [HW_KM0 + side * 440, ...REST_AREAS.filter((r) => r.side === side).map((r) => r.s + side * (REST.reach + 120))];
    for (let s = HW_KM0 + 1000; s < HW_LENGTH - 400; s += 1000) spots.push(s + (side > 0 ? 0 : 500));
    if (side < 0) spots.push(HW_LENGTH - 320);
    // the A1 Nord: out of the tunnel, then every 2 km (not where it narrows at its end)
    for (let s = TUNNEL_NORTH_S - 250; s > HW_START + 900; s -= 2000) spots.push(s + (side > 0 ? 0 : -1000));
    for (const s of spots) {
      if (busy(s, side) || (s <= 130 && s > TUNNEL_NORTH_S - 200) || s < HW_START + 900 || s >= HW_LENGTH - 280) continue;
      // (the right lane: 110 on the right; the left lane: 220 on the median, by its side)
      hwSign(s, side, LIMIT_HIGHWAY);
      hwSign(s, side, LIMIT_HIGHWAY_FAST, HW_MEDIAN_HALF - 0.6, 1.6);
    }
  }
  // Where the highway ends: 70 as the carriageways draw together
  hwSign(HW_LENGTH - 250, 1, LIMIT_RAMP, 14.2 + 1.7);
  // The U-turns at km 10: 60 before their loop
  for (const u of UTURNS) {
    const i = u.out.pts.findIndex((p) => u.dir * (hwProject(p.x, p.z, true)!.s - u.s) >= -150);
    const p = u.out.pts[i], q = u.out.pts[i + 1];
    at(p.x, p.z, Math.atan2(q.x - p.x, q.z - p.z), UT.half + 1.4, UT.limit, p.y, 1.6);
  }
  // Rest areas: at the entrance of their lane, on its right
  for (const r of REST_AREAS) {
    const t = -REST.taper + 14;
    const p = restPoint(r, t, restLaneW(t) + REST.half + 1.6);
    out.push({ x: p.x, y: p.y, z: p.z, face: restHeading(r, t) + Math.PI, kmh: LIMIT_REST, scale: 1.6 });
  }
  // The way down to Les Érables: 70 at the top of the bend, 30 at the arch; 70 coming back up
  {
    const e = EXIT_ROAD.pts;
    const sign = (i: number, down: boolean, kmh: number) => {
      const a = e[Math.max(0, i - 1)], b = e[Math.min(e.length - 1, i + 1)];
      const h = Math.atan2(b.x - a.x, b.z - a.z) + (down ? 0 : Math.PI);
      at(e[i].x, e[i].z, h, EXIT_ROAD.half + 1.5, kmh, 0, 1.6);
    };
    sign(6, true, LIMIT_RAMP);
    sign(e.length - 6, true, LIMIT_ERABLES);
    sign(e.length - 16, false, LIMIT_RAMP);
  }
  // Les Érables: 30 along the avenue past the arch, and where the main cross streets are entered
  at(ERABLES_GATE.x, ERABLES_GATE.z + 26, 0, 5 + 1.1, LIMIT_ERABLES, ER_KERB, 1.1);
  for (const id of ['J1-L3', 'L2-J1', 'RB-T4', 'T2-RB', 'J2-B4', 'B2-J2']) {
    const e = ER_EDGES.find((q) => q.id === id)!;
    const rev = id === 'L2-J1' || id === 'T2-RB' || id === 'B2-J2';
    const a = erWorld(e.pts[rev ? e.pts.length - 1 : 0].x, e.pts[rev ? e.pts.length - 1 : 0].z), b = erWorld(e.pts[rev ? e.pts.length - 2 : 1].x, e.pts[rev ? e.pts.length - 2 : 1].z);
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    at(a.x + ((b.x - a.x) / l) * 24, a.z + ((b.z - a.z) / l) * 24, Math.atan2(b.x - a.x, b.z - a.z), e.half + 1.1, LIMIT_ERABLES, ER_KERB, 1.1);
  }
  // The road to the Quartier des Cèdres: 70 on it (both ways); in the district, 50 past the arch and after each
  // crossing of the boulevard, 40 in the avenues turned into from it
  {
    const n = NORTH_ROAD.pts, i = 10, a = n[i - 1], b = n[i + 1];
    at(n[i].x, n[i].z, Math.atan2(b.x - a.x, b.z - a.z), EXIT_HALF + 1.5, LIMIT_RAMP, 0, 1.6);
    at(RES.x, RES.z + 30, 0, EXIT_HALF + 1.5, LIMIT_RAMP, 0, 1.6);
    const side = 6 + 1.1;
    at(RES.x, RES.z - 40, Math.PI, side, LIMIT_RESIDENTIAL_MAIN, RES_KERB, 1.1);
    RES_AVENUE_Z.forEach((z, k) => {
      if (k > 0 && k + 1 < RES_AVENUE_Z.length) at(RES.x, RES.z + z - 34, Math.PI, side, LIMIT_RESIDENTIAL_MAIN, RES_KERB, 1.1);
      if (k + 1 < RES_AVENUE_Z.length) at(RES.x, RES.z + z + 34, 0, side, LIMIT_RESIDENTIAL_MAIN, RES_KERB, 1.1);
      for (const sg of [1, -1]) at(RES.x + sg * 34, RES.z + z, sg > 0 ? Math.PI / 2 : -Math.PI / 2, 4.5 + 1.1, LIMIT_RESIDENTIAL, RES_KERB, 1.1);
    });
  }
  return out;
}

export function buildSpeedSigns(scene: THREE.Scene, collisions: CollisionWorld): THREE.Group {
  const group = new THREE.Group();
  group.name = 'speed-signs';
  const pole = new THREE.CylinderGeometry(0.04, 0.05, 2.8, 5, 1, true).translate(0, 1.4, 0);
  const face = new THREE.CircleGeometry(0.42, 20).translate(0, 2.45, 0.05);
  const back = new THREE.CircleGeometry(0.42, 14).rotateY(Math.PI).translate(0, 2.45, 0.035);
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
  for (const p of spots) collisions.addCircle(p.x, p.z, 0.1 * p.scale, p.y + 2.8 * p.scale, 'pole');
  scene.add(group);
  return group;
}
