// The pilot's cameras and distance sensors on the player's board (ai/sensors):
// small pods and dots set on the edge of whatever board is shown (code-built
// deck or designer model), found once from its shape. Two draw calls, no
// shadow, nothing per frame: only the lights of the pods change, when the AI
// takes the controls or leaves them. Freed with the scene (GameEngine.dispose).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CAMERAS, DISTANCE_SENSORS, type BoardSensor } from '../../ai/sensors';
import type { QualityMode } from '../../types';
import { deckMeshes } from './DeckSpot';

/** Lit while the AI drives (the HUD's green for it), dim otherwise. */
export const PILOT_LED = 0x34d399;
const LED_DIM = 0x1d4f40;

/** Heights tried on the board's edge (m apart), and how deep behind the outermost point still counts as the edge (m). */
const STEP_Y = 0.008;
const RIM = 0.025;
/** A deck's edge is about this high above the board's origin at most (m): higher is a fin, a fender or a wing. */
const MAX_UP = 0.35;
/** No edge as far out as the sensor asks (pointed nose): tried nearer the middle. */
const INWARDS = [1, 0.85, 0.7, 0.5, 0.3, 0];

export interface SensorSpot { sensor: BoardSensor; pos: THREE.Vector3 }

/** Where each sensor sits on `board` (its own space): the outermost surface on its side, at its height on the edge. */
export function sensorSpots(board: THREE.Object3D, skip: readonly THREE.Object3D[], sensors: readonly BoardSensor[]): { spots: SensorSpot[]; width: number } | null {
  board.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(board.matrixWorld).invert(), m = new THREE.Matrix4(), v = new THREE.Vector3(), box = new THREE.Box3();
  // every triangle of the board, in its space
  const parts = deckMeshes(board, skip).map((mesh) => {
    const p = mesh.geometry.getAttribute('position'), idx = mesh.geometry.index, xyz = new Float32Array(p.count * 3);
    m.multiplyMatrices(inv, mesh.matrixWorld);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m).toArray(xyz, i * 3);
      if (v.y < MAX_UP) box.expandByPoint(v);
    }
    return { xyz, idx, n: idx ? idx.count : p.count };
  });
  if (box.isEmpty()) return null;
  const mid = box.getCenter(new THREE.Vector3()), half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5), rows = Math.ceil((half.y * 2) / STEP_Y) + 1;
  const found = new Map<BoardSensor, THREE.Vector3>(), deep = new Map<BoardSensor, THREE.Vector3>();
  for (const k of INWARDS) {
    // a line per sensor: looked at from outside, along x or z, the outermost surface at each height (three.js: the board's right is -x)
    const lines = sensors.filter((q) => !found.has(q)).map((sensor) => {
      const { x, z } = sensor.mount, side = Math.abs(x) >= 1 && Math.abs(z) < 1;
      return { sensor, side, out: side ? -Math.sign(x) : Math.sign(z), at: side ? mid.z + z * half.z * 0.97 * k : mid.x - x * half.x * 0.97 * k, far: new Float32Array(rows).fill(-Infinity) };
    });
    if (!lines.length) break;
    for (const { xyz, idx, n } of parts) for (let i = 0; i < n; i += 3) {
      const a = (idx ? idx.getX(i) : i) * 3, b = (idx ? idx.getX(i + 1) : i + 1) * 3, c = (idx ? idx.getX(i + 2) : i + 2) * 3;
      const ay = xyz[a + 1], by = xyz[b + 1], cy = xyz[c + 1], y0 = Math.min(ay, by, cy), y1 = Math.max(ay, by, cy);
      if (y0 > MAX_UP) continue;
      for (const l of lines) {
        const u = l.side ? 2 : 0, w = 2 - u, au = xyz[a + u] - l.at, bu = xyz[b + u] - l.at, cu = xyz[c + u] - l.at;
        if ((au > 0 && bu > 0 && cu > 0) || (au < 0 && bu < 0 && cu < 0)) continue;
        const det = (bu - au) * (cy - ay) - (cu - au) * (by - ay);
        if (Math.abs(det) < 1e-10) continue;
        const from = Math.max(0, Math.ceil((y0 - box.min.y) / STEP_Y)), to = Math.min(rows - 1, Math.floor((y1 - box.min.y) / STEP_Y));
        for (let r = from; r <= to; r++) {
          const y = box.min.y + r * STEP_Y - ay, p = (-au * (cy - ay) - (cu - au) * y) / det, q = ((bu - au) * y + au * (by - ay)) / det;
          if (p < 0 || q < 0 || p + q > 1) continue;
          const d = (xyz[a + w] + p * (xyz[b + w] - xyz[a + w]) + q * (xyz[c + w] - xyz[a + w])) * l.out;
          if (d > l.far[r]) l.far[r] = d;
        }
      }
    }
    for (const l of lines) {
      const best = l.far.reduce((x, y) => Math.max(x, y), -Infinity), c = l.side ? mid.x : mid.z, h = l.side ? half.x : half.z;
      if (best === -Infinity) continue;
      const rim: number[] = [];
      l.far.forEach((d, r) => { if (d > best - RIM) rim.push(r); });
      const r = rim[Math.round((rim.length - 1) * l.sensor.mount.y)], y = box.min.y + r * STEP_Y, d = l.far[r] * l.out;
      const spot = l.side ? new THREE.Vector3(d, y, l.at) : new THREE.Vector3(l.at, y, d);
      if (best - c * l.out > h * 0.4) found.set(l.sensor, spot);
      else if (!deep.has(l.sensor)) deep.set(l.sensor, spot);
    }
  }
  // (only surfaces far inside: the first of them, as between the wheels of the RIDE-X; nothing at all: the edge of its box)
  const spots = sensors.map((sensor) => ({ sensor, pos: found.get(sensor) ?? deep.get(sensor) ?? new THREE.Vector3(mid.x - sensor.mount.x * half.x, box.min.y + sensor.mount.y * half.y * 2, mid.z + sensor.mount.z * half.z) }));
  return { spots, width: half.x * 2 };
}

const painted = (g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry => {
  const out = g.index ? g.toNonIndexed() : g, c = new THREE.Color(hex), n = out.getAttribute('position').count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(col, i * 3);
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.deleteAttribute('uv');
  if (out !== g) g.dispose();
  return out;
};
/** A camera looking along +z, its base at the origin (m): housing, ring, lens. */
const pod = () => [
  painted(new THREE.BoxGeometry(0.05, 0.03, 0.044).translate(0, 0.013, -0.018), 0x14171c),
  painted(new THREE.CylinderGeometry(0.0145, 0.0165, 0.012, 14).rotateX(Math.PI / 2).translate(0, 0.014, 0.008), 0x9aa4b2),
  painted(new THREE.SphereGeometry(0.0115, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1).rotateX(Math.PI / 2).translate(0, 0.014, 0.0135), 0x12306a),
];
/** Its status light, on top (seen from behind the rider too). */
const led = () => new THREE.SphereGeometry(0.0055, 8, 6).scale(1.5, 0.8, 1).translate(0, 0.029, -0.022);
/** A distance sensor: a dark collar and its eye, looking along +z. */
const dot = () => [
  painted(new THREE.CylinderGeometry(0.0085, 0.0085, 0.006, 10).rotateX(Math.PI / 2).translate(0, 0, 0.001), 0x9aa4b2),
  painted(new THREE.SphereGeometry(0.0055, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).translate(0, 0, 0.003), 0x20242c),
];

export type SensorLook = 'none' | 'idle' | 'driving';

export class BoardSensors {
  readonly group = new THREE.Group();
  private body: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private leds: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private builtFor = '';
  private seen = '';
  private checkAt = -1;
  private took = 0;

  /** `skip`: what hangs on the board without being it (accessories, the phone lying on it). */
  constructor(private board: THREE.Object3D, private skip: () => THREE.Object3D[]) {
    this.group.name = 'sensors';
    this.body = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.35 }));
    this.leds = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: LED_DIM, toneMapped: false }));
    this.group.add(this.body, this.leds);
    this.group.visible = false;
    board.add(this.group);
  }

  update(look: SensorLook, boardId: number, quality: QualityMode, time: number) {
    // (phones on the lightest quality: none; light: the cameras only)
    if (look === 'none' || quality === 'mobile') {
      this.group.visible = false;
      return;
    }
    this.leds.material.color.setHex(look === 'driving' ? PILOT_LED : LED_DIM);
    if (time >= this.checkAt || time < this.checkAt - 1) {
      // (a designer model can arrive after the code-built deck: set again once the board shown has changed and stayed so)
      this.checkAt = time + 0.4;
      const skip = this.skip(), key = `${boardId}|${quality === 'light'}|${this.board.children.filter((c) => c.visible && c.type === 'Group' && c !== this.group && c.name !== 'gear' && !skip.includes(c)).map((c) => c.id)}`;
      if (key !== this.builtFor) {
        if (key === this.seen) {
          this.build(quality === 'light' ? CAMERAS : [...CAMERAS, ...DISTANCE_SENSORS], skip);
          this.builtFor = key;
        }
        this.seen = key;
      }
    }
    this.group.visible = this.builtFor !== '' && this.builtFor.startsWith(`${boardId}|`);
  }

  private build(sensors: readonly BoardSensor[], skip: THREE.Object3D[]) {
    const t0 = performance.now(), found = sensorSpots(this.board, skip, sensors);
    this.took = performance.now() - t0;
    const bodies: THREE.BufferGeometry[] = [], lights: THREE.BufferGeometry[] = [], m = new THREE.Matrix4();
    // (smaller on a narrow board)
    const k = found ? Math.max(0.6, Math.min(1, found.width / 0.95)) : 1, size = new THREE.Vector3(k, k, k), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    for (const { sensor, pos } of found?.spots ?? []) {
      m.compose(pos, q.setFromAxisAngle(up, -sensor.angle), size);
      const camera = sensor.kind === 'camera';
      for (const g of camera ? pod() : dot()) bodies.push(g.applyMatrix4(m));
      if (camera) lights.push(led().applyMatrix4(m));
    }
    this.fill(this.body, bodies);
    this.fill(this.leds, lights);
  }
  private fill(mesh: THREE.Mesh, parts: THREE.BufferGeometry[]) {
    mesh.geometry.dispose();
    mesh.geometry = parts.length ? mergeGeometries(parts)! : new THREE.BufferGeometry();
    parts.forEach((g) => g.dispose());
  }

  /** What is drawn, and how long finding the places took (tests). */
  debug() {
    return { shown: this.group.visible, builtFor: this.builtFor, triangles: (this.body.geometry.getAttribute('position')?.count ?? 0) / 3, led: this.leds.material.color.getHex(), ms: Math.round(this.took) };
  }
}
