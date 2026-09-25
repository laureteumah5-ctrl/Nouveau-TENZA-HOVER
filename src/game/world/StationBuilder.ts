// Charging / service stations. Static parts of all 17 stations are merged into
// a handful of meshes; animated parts (holograms, light beams, charge rings)
// are instanced. City stations: cyan/green; highway T3 hyperchargers: gold/magenta.
import * as THREE from 'three';
import { CHARGING_STATIONS, ChargingStationDef } from '../../data/stations';
import { SIDEWALK_HEIGHT } from '../../data/world';
import { CollisionWorld } from '../engine/CollisionSystem';
import { mergeParts } from './geometry';
import { createLabelTexture } from './textures';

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
}

function placed(geo: THREE.BufferGeometry, x: number, y: number, z: number, ry = 0): THREE.BufferGeometry {
  const g = geo.clone();
  g.applyMatrix4(new THREE.Matrix4().makeRotationY(ry));
  g.translate(x, y, z);
  return g;
}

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
  const edgeGeo = new THREE.TorusGeometry(4.75, 0.1, 6, 40).rotateX(Math.PI / 2).translate(0, 0.3, 0);
  const towerGeo = new THREE.BoxGeometry(1, 4.2, 1).translate(0, 2.1, 0);
  const archGeo = new THREE.BoxGeometry(5.6, 0.5, 1.4).translate(0, 4.45, 0);
  const signGeo = new THREE.BoxGeometry(4.8, 0.3, 0.1).translate(0, 4.45, 0.72);
  const screenGeo = new THREE.PlaneGeometry(0.8, 1.3).translate(0, 2.6, 0.51);
  const holsterGeo = new THREE.TorusGeometry(0.35, 0.08, 6, 14).translate(0, 1.35, 0.52);
  const canopyGeo = new THREE.BoxGeometry(9, 0.35, 7).translate(0, 5.6, 0);
  const canopyLegGeo = new THREE.BoxGeometry(0.4, 5.6, 0.4).translate(0, 2.8, 0);

  CHARGING_STATIONS.forEach((st) => {
    const hw = st.type === 'highway';
    const y = hw ? 0.02 : SIDEWALK_HEIGHT;
    // Stations face the nearest road: city plazas face -z, rest areas face the highway.
    const ry = hw ? Math.atan2(-Math.sign(st.x) * (Math.abs(st.x) > 600 ? 1 : 0), -Math.sign(st.z) * (Math.abs(st.z) > 600 ? 1 : 0)) : 0;
    const scale = hw ? 1.15 : 1;
    const local = (lx: number, lz: number) => ({
      x: st.x + (lx * Math.cos(ry) + lz * Math.sin(ry)) * scale,
      z: st.z + (-lx * Math.sin(ry) + lz * Math.cos(ry)) * scale,
    });
    padParts.push(placed(padGeo.clone().scale(scale, 1, scale), st.x, y, st.z));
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
    if (hw) {
      bodyParts.push(placed(canopyGeo, st.x, y, st.z, ry));
      for (const [lx, lz] of [[-4.2, -3.2], [4.2, -3.2], [-4.2, 3.2], [4.2, 3.2]] as [number, number][]) {
        const p = local(lx, lz);
        bodyParts.push(placed(canopyLegGeo, p.x, y, p.z));
        collisions.addCircle(p.x, p.z, 0.35, 5.6, 'station');
      }
    }
    anchors.push(new THREE.Vector3(st.x, y + 4, st.z));

    // Name board (one small mesh per station, only 17)
    const tex = createLabelTexture(hw ? 'HYPERCHARGER T3' : 'STATION TENZA', st.name.replace(/^Station |^Aire /, ''), hw ? '#f59e0b' : '#22d3ee', 512, 140);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.26), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, side: THREE.DoubleSide }));
    const bp = local(0, -1.6);
    board.position.set(bp.x, y + 5.35, bp.z);
    board.rotation.y = ry;
    group.add(board);
  });

  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.85, roughness: 0.25 });
  const padMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.8, roughness: 0.3 });
  const cyanMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, toneMapped: false });
  const goldMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, toneMapped: false });
  const screenMaterial = new THREE.MeshBasicMaterial({ color: 0x38bdf8, toneMapped: false });
  const add = (parts: THREE.BufferGeometry[], mat: THREE.Material, cast = false) => {
    if (!parts.length) return;
    const m = new THREE.Mesh(mergeParts(parts), mat);
    m.castShadow = cast && opts.shadows;
    m.receiveShadow = opts.shadows;
    group.add(m);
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
    const y = hw ? 0.02 : SIDEWALK_HEIGHT;
    const col = new THREE.Color(hw ? 0xf59e0b : 0x22d3ee);
    m4.makeTranslation(st.x, y + 7, st.z);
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

  return { group, holograms, beams, rings, beamMaterial, screenMaterial, anchors, stations: CHARGING_STATIONS };
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);

/** Per-frame animation of the station holograms / beams. */
export function animateStations(v: StationVisuals, time: number, activeIndex: number, charging: boolean) {
  v.stations.forEach((st, i) => {
    const y = (st.type === 'highway' ? 0.02 : SIDEWALK_HEIGHT) + 7 + Math.sin(time * 1.5 + i) * 0.35;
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
