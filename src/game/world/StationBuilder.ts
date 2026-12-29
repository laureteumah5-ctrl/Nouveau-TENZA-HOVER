// Charging / service stations. Static parts of all the stations are merged into
// a handful of meshes; animated parts (holograms, light beams, charge rings)
// are instanced. City stations: cyan/green; highway T3 hyperchargers: gold/magenta;
// district stations (districtStations.ts): the city's colours, under a canopy.
// Kerbside posts (curbChargers.ts): slim post, charging bay painted in the
// hover lane, small spinning hologram (cyan 22 kW, green 150 kW); the TENZA
// car parks' posts are the same (beside their hoverboard bays).
import * as THREE from 'three';
import { CHARGING_STATIONS, ChargingStationDef } from '../../data/stations';
import { CURB_CHARGERS, LOT_CHARGERS } from '../../data/curbChargers';
import { ER_CHARGERS, MT_CHARGERS, RES_CHARGERS } from '../../data/districtChargers';
import { YDE_CHARGERS } from '../../data/yaoundeChargers';
import { SIDEWALK_HEIGHT, getGroundHeight } from '../../data/world';
import { CollisionWorld } from '../engine/CollisionSystem';
import { mergeByArea } from './geometry';
import { createChargeBayTexture, createLabelTexture } from './textures';

/** Kerbside posts and the TENZA car parks' (the same post; ALL_CHARGERS' order). */
const POSTS = [...CURB_CHARGERS, ...LOT_CHARGERS, ...RES_CHARGERS, ...ER_CHARGERS, ...MT_CHARGERS, ...YDE_CHARGERS];
/** The posts' ground: the city's pavement; outside, the ground under them (the mountain's lay-bys, its summit). */
const YDE_Y = new Map(YDE_CHARGERS.map((st) => [st.id, st.y]));
const POST_Y = POSTS.map((st) => YDE_Y.get(st.id) ?? (MT_CHARGERS.includes(st) || RES_CHARGERS.includes(st) || ER_CHARGERS.includes(st) ? getGroundHeight(st.x, st.z) : SIDEWALK_HEIGHT));
/** Posts by a lane (a bay painted in it): the city's kerbside ones, the Cèdres' and the Érables'. */
const WITH_BAY = new Set([...CURB_CHARGERS, ...RES_CHARGERS, ...ER_CHARGERS]);

export interface StationVisuals {
  group: THREE.Group;
  holograms: THREE.InstancedMesh;
  beams: THREE.InstancedMesh;
  rings: THREE.InstancedMesh;
  beamMaterial: THREE.MeshBasicMaterial;
  screenMaterial: THREE.MeshBasicMaterial;
  /** Light anchor per station (for the dynamic light pool). */
  anchors: THREE.Vector3[];
  stations: ChargingStationDef[];
  /** Kerbside posts: small holograms above them. */
  curbHolograms: THREE.InstancedMesh;
  curbStations: ChargingStationDef[];
}

function placed(geo: THREE.BufferGeometry, x: number, y: number, z: number, ry = 0): THREE.BufferGeometry {
  const g = geo.clone();
  g.applyMatrix4(new THREE.Matrix4().makeRotationY(ry));
  g.translate(x, y, z);
  return g;
}

/** Height of the ground a station stands on: the pavement in town, the ground under it elsewhere (a rest area, a district, the mountain). */
const STATION_Y = new Map(CHARGING_STATIONS.map((st) => [st.id, st.type === 'city' ? SIDEWALK_HEIGHT : getGroundHeight(st.x, st.z) + (st.type === 'highway' ? 0.02 : 0)]));
const stationY = (st: ChargingStationDef) => STATION_Y.get(st.id)!;
/** Height of the hologram above it (over a district station's canopy). */
const holoH = (st: ChargingStationDef) => (st.type === 'district' ? 8 : 7);

export function buildStations(scene: THREE.Scene, collisions: CollisionWorld, opts: { shadows: boolean }): StationVisuals {
  const group = new THREE.Group();
  group.name = 'stations';
  scene.add(group);

  const bodyParts: THREE.BufferGeometry[] = [];
  const padParts: THREE.BufferGeometry[] = [];
  const cyanParts: THREE.BufferGeometry[] = [];
  const goldParts: THREE.BufferGeometry[] = [];
  const screenParts: THREE.BufferGeometry[] = [];
  const anchors: THREE.Vector3[] = [];

  const padGeo = new THREE.CylinderGeometry(4.6, 4.9, 0.3, 24).translate(0, 0.15, 0);
  // (on the mountain the ground slopes: the pad goes down into it)
  const deepPadGeo = new THREE.CylinderGeometry(4.6, 5, 0.9, 24).translate(0, -0.15, 0);
  const edgeGeo = new THREE.TorusGeometry(4.75, 0.1, 6, 40).rotateX(Math.PI / 2).translate(0, 0.3, 0);
  const towerGeo = new THREE.BoxGeometry(1, 4.2, 1).translate(0, 2.1, 0);
  const archGeo = new THREE.BoxGeometry(5.6, 0.5, 1.4).translate(0, 4.45, 0);
  const signGeo = new THREE.BoxGeometry(4.8, 0.3, 0.1).translate(0, 4.45, 0.72);
  const screenGeo = new THREE.PlaneGeometry(0.8, 1.3).translate(0, 2.6, 0.51);
  const holsterGeo = new THREE.TorusGeometry(0.35, 0.08, 6, 14).translate(0, 1.35, 0.52);
  const canopyGeo = new THREE.BoxGeometry(9, 0.35, 7).translate(0, 5.6, 0);
  const canopyLegGeo = new THREE.BoxGeometry(0.4, 5.6, 0.4).translate(0, 2.8, 0);

  const boardBackMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.7, roughness: 0.35 });
  CHARGING_STATIONS.forEach((st) => {
    const hw = st.type === 'highway', roofed = st.type !== 'city';
    const y = stationY(st);
    // Stations face the nearest road: city plazas face +z, rest areas face their car park (towards the highway), district ones their street.
    const ry = st.facing ?? 0;
    const scale = hw ? 1.15 : 1;
    const local = (lx: number, lz: number) => ({
      x: st.x + (lx * Math.cos(ry) + lz * Math.sin(ry)) * scale,
      z: st.z + (-lx * Math.sin(ry) + lz * Math.cos(ry)) * scale,
    });
    padParts.push(placed((st.type === 'district' ? deepPadGeo : padGeo).clone().scale(scale, 1, scale), st.x, y, st.z));
    (hw ? goldParts : cyanParts).push(placed(edgeGeo.clone().scale(scale, 1, scale), st.x, y, st.z));
    for (const lx of [-2.1, 2.1]) {
      const p = local(lx, -1.6);
      bodyParts.push(placed(towerGeo, p.x, y, p.z, ry));
      screenParts.push(placed(screenGeo, p.x, y, p.z, ry));
      (hw ? goldParts : cyanParts).push(placed(holsterGeo, p.x, y, p.z, ry));
      collisions.addBox(p.x - 0.6, p.x + 0.6, p.z - 0.6, p.z + 0.6, 4.2 + y, 'station');
    }
    const a = local(0, -1.6);
    bodyParts.push(placed(archGeo, a.x, y, a.z, ry));
    (hw ? goldParts : cyanParts).push(placed(signGeo, a.x, y, a.z, ry));
    if (roofed) {
      bodyParts.push(placed(canopyGeo, st.x, y, st.z, ry));
      for (const [lx, lz] of [[-4.2, -3.2], [4.2, -3.2], [-4.2, 3.2], [4.2, 3.2]] as [number, number][]) {
        const p = local(lx, lz);
        bodyParts.push(placed(canopyLegGeo, p.x, y, p.z));
        collisions.addCircle(p.x, p.z, 0.35, 5.6 + y, 'station');
      }
    }
    anchors.push(new THREE.Vector3(st.x, y + 4, st.z));

    // Name board (one small mesh per station)
    const tex = createLabelTexture(hw ? 'HYPERCHARGER T3' : 'STATION TENZA', st.name.replace(/^Station (d[eu]s? )?|^Aire /, ''), hw ? '#f59e0b' : '#22d3ee', 512, 140);
    // Front only (no mirrored text from behind): a dark plate on the back
    const board = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.26), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    // (a district station: on the front edge of its canopy)
    const front = st.type === 'district', by = y + (front ? 6.1 : 5.35);
    const bp = local(0, front ? 3.56 : -1.6);
    board.position.set(bp.x, by, bp.z);
    board.rotation.y = ry;
    group.add(board);
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.26), boardBackMat);
    plate.position.set(bp.x - (front ? Math.sin(ry) * 0.03 : 0), by, bp.z - (front ? Math.cos(ry) * 0.03 : 0));
    plate.rotation.y = ry + Math.PI;
    group.add(plate);
  });

  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.85, roughness: 0.25 });
  const padMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.8, roughness: 0.3 });
  const cyanMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, toneMapped: false });
  const goldMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, toneMapped: false });
  const screenMaterial = new THREE.MeshBasicMaterial({ color: 0x38bdf8, toneMapped: false });
  const add = (parts: THREE.BufferGeometry[], mat: THREE.Material, cast = false) => {
    if (!parts.length) return;
    for (const geo of mergeByArea(parts)) {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = cast && opts.shadows;
      m.receiveShadow = opts.shadows;
      m.userData.area = true;
      group.add(m);
    }
  };
  add(bodyParts, bodyMat, true);
  add(padParts, padMat);
  add(cyanParts, cyanMat);
  add(goldParts, goldMat);
  add(screenParts, screenMaterial);

  // Animated instanced parts
  const n = CHARGING_STATIONS.length;
  const holoMat = new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, toneMapped: false });
  const holograms = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1.4), holoMat, n);
  const beamMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const beams = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.6, 2.4, 60, 16, 1, true).translate(0, 30, 0), beamMaterial, n);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, side: THREE.DoubleSide, toneMapped: false, depthWrite: false });
  const rings = new THREE.InstancedMesh(new THREE.RingGeometry(2.2, 3.9, 40).rotateX(-Math.PI / 2), ringMat, n);
  const m4 = new THREE.Matrix4();
  CHARGING_STATIONS.forEach((st, i) => {
    const hw = st.type === 'highway';
    const y = stationY(st);
    const col = new THREE.Color(hw ? 0xf59e0b : 0x22d3ee);
    m4.makeTranslation(st.x, y + holoH(st), st.z);
    holograms.setMatrixAt(i, m4);
    holograms.setColorAt(i, col);
    m4.makeTranslation(st.x, y, st.z);
    beams.setMatrixAt(i, m4);
    beams.setColorAt(i, new THREE.Color(hw ? 0xec4899 : 0x06b6d4));
    m4.makeTranslation(st.x, y + 0.32, st.z);
    rings.setMatrixAt(i, m4);
    rings.setColorAt(i, new THREE.Color(hw ? 0xec4899 : 0x10b981));
  });
  for (const inst of [holograms, beams, rings]) {
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.frustumCulled = false;
    group.add(inst);
  }
  beams.renderOrder = 3;

  const curbHolograms = buildCurbPosts(group, collisions, { bodyMat, cyanMat, screenMaterial, shadows: opts.shadows });

  return { group, holograms, beams, rings, beamMaterial, screenMaterial, anchors, stations: CHARGING_STATIONS, curbHolograms, curbStations: POSTS };
}

/** Kerbside posts: merged static parts, bays in the hover lane, instanced holograms. */
function buildCurbPosts(
  group: THREE.Group,
  collisions: CollisionWorld,
  m: { bodyMat: THREE.Material; cyanMat: THREE.Material; screenMaterial: THREE.Material; shadows: boolean },
): THREE.InstancedMesh {
  const body: THREE.BufferGeometry[] = [];
  const cyan: THREE.BufferGeometry[] = [];
  const green: THREE.BufferGeometry[] = [];
  const screens: THREE.BufferGeometry[] = [];
  const bays: THREE.BufferGeometry[] = [];
  // Local frame: +Z = towards the road (front of the post)
  const plinth = new THREE.BoxGeometry(0.66, 0.12, 0.46).translate(0, 0.06, 0);
  const column = new THREE.BoxGeometry(0.38, 1.46, 0.28).translate(0, 0.85, 0);
  const cap = new THREE.BoxGeometry(0.46, 0.14, 0.34).translate(0, 1.65, 0);
  const lamp = new THREE.BoxGeometry(0.4, 0.06, 0.3).translate(0, 1.75, 0);
  const strip = new THREE.BoxGeometry(0.05, 1.05, 0.02).translate(0.13, 0.82, 0.145);
  const screen = new THREE.PlaneGeometry(0.22, 0.3).translate(-0.04, 1.28, 0.142);
  const holster = new THREE.TorusGeometry(0.1, 0.03, 6, 12).rotateY(Math.PI / 2).translate(0.2, 0.95, 0.04);
  const cable = new THREE.TorusGeometry(0.16, 0.022, 5, 14, Math.PI * 1.3).rotateY(Math.PI / 2).rotateX(Math.PI / 2).translate(0.21, 0.72, 0.05);
  // Bay: 2.4 m across (hover lane) × 5 m along, centre 2.3 m in front of the post (lane centre)
  const bay = new THREE.PlaneGeometry(2.4, 5).rotateX(-Math.PI / 2).rotateY(Math.PI / 2).translate(0, 0.03 - SIDEWALK_HEIGHT, 2.3);
  for (const [k, st] of POSTS.entries()) {
    const ry = st.facing ?? 0;
    const y = POST_Y[k];
    const place = (g: THREE.BufferGeometry) => placed(g, st.x, y, st.z, ry);
    body.push(place(plinth), place(column), place(cap), place(holster), place(cable));
    (st.maxKw >= 150 ? green : cyan).push(place(lamp), place(strip));
    screens.push(place(screen));
    // (the car parks' posts stand by the hoverboard bays: no bay painted in a lane)
    if (WITH_BAY.has(st)) bays.push(place(bay));
    collisions.addCircle(st.x, st.z, 0.3, 1.75 + y, 'station');
  }
  const add = (parts: THREE.BufferGeometry[], mat: THREE.Material, cast = false, order = 0) => {
    for (const geo of mergeByArea(parts)) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = cast && m.shadows;
      mesh.receiveShadow = m.shadows;
      mesh.userData.area = true;
      mesh.renderOrder = order;
      group.add(mesh);
    }
  };
  add(body, m.bodyMat, true);
  add(cyan, m.cyanMat);
  add(green, new THREE.MeshBasicMaterial({ color: 0x34d399, toneMapped: false }));
  add(screens, m.screenMaterial);
  add(bays, new THREE.MeshStandardMaterial({
    map: createChargeBayTexture(), transparent: true, depthWrite: false, roughness: 0.85,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }), false, 1);

  const holoMat = new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, toneMapped: false });
  const holos = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.28), holoMat, Math.max(1, POSTS.length));
  POSTS.forEach((st, i) => {
    holos.setMatrixAt(i, new THREE.Matrix4().makeTranslation(st.x, POST_Y[i] + 2.3, st.z));
    holos.setColorAt(i, new THREE.Color(st.maxKw >= 150 ? 0x34d399 : 0x22d3ee));
  });
  holos.count = POSTS.length;
  holos.instanceMatrix.needsUpdate = true;
  if (holos.instanceColor) holos.instanceColor.needsUpdate = true;
  holos.frustumCulled = false;
  group.add(holos);
  return holos;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);

/**
 * Per-frame animation of the station holograms / beams. `activeIndex` counts
 * the plaza / highway stations first, then the kerbside posts (ALL_CHARGERS).
 */
export function animateStations(v: StationVisuals, time: number, activeIndex: number, charging: boolean) {
  const n = v.stations.length;
  v.curbStations.forEach((st, i) => {
    _e.set(0, time * 2.2 + i, 0);
    _q.setFromEuler(_e);
    _p.set(st.x, POST_Y[i] + 2.3 + Math.sin(time * 2 + i) * 0.08, st.z);
    const s = n + i === activeIndex && charging ? 1.5 + Math.sin(time * 8) * 0.15 : 1;
    _s.set(s, s, s);
    _m.compose(_p, _q, _s);
    v.curbHolograms.setMatrixAt(i, _m);
  });
  v.curbHolograms.instanceMatrix.needsUpdate = true;
  v.stations.forEach((st, i) => {
    const y = stationY(st) + holoH(st) + Math.sin(time * 1.5 + i) * 0.35;
    _e.set(time * 0.8, time * 1.8 + i, 0);
    _q.setFromEuler(_e);
    _p.set(st.x, y, st.z);
    const s = i === activeIndex && charging ? 1.25 + Math.sin(time * 8) * 0.1 : 1;
    _s.set(s, s, s);
    _m.compose(_p, _q, _s);
    v.holograms.setMatrixAt(i, _m);
  });
  v.holograms.instanceMatrix.needsUpdate = true;
  v.beamMaterial.opacity = 0.16 + Math.sin(time * 2.2) * 0.05 + (charging ? 0.1 : 0);
}
