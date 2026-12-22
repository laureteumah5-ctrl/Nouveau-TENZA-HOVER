// The city's traffic lights in 3D, in step with their controllers (signals.ts).
//
// Every junction with lights has four of them, one per approach: on the
// right-hand corner before the junction, facing the traffic that comes, at
// the stop line (French style: a pole, the three-light head with its white
// border panel, a repeater at eye height, the pedestrians' push button). On
// the same pole, two pedestrian lights (red / green figure) face across the
// two crossings that start at that corner.
//
// The designer's model (public/models/feu-de-circulation.glb, built by
// build_feu_de_circulation.py) is drawn for the lights nearest the rider;
// further away a light-weight version of it with the same lit lenses, and past
// that a few boxes with the lit lamp (all as instanced meshes: a few draw calls
// for the whole city; those out of the picture are left out). A lit lens is shown
// only while its light is on (the model has an unlit glass always there and
// a lit one shown over it), so what is seen is always what the traffic obeys.
import * as THREE from 'three';
import { BLOCK_SIZE, CITY_HALF } from '../../data/world';
import { getSignal, hasSignal, pedSignal, type SignalAxis, type SignalColor } from './signals';

const FILE = 'models/feu-de-circulation.glb';
/** Where the pole stands: this far back from the junction centre and to the right of the approach (m, the pavement corner). */
const CORNER = 13.2;
/** The light-weight lights are drawn within this distance of the rider (m; less on weak devices). */
const FAR = 330;
const FAR_LITE = 230;
/** Further than this: only a post, the head with its panel, and the lit lamp (nothing for the pedestrians). */
const SIMPLE_FROM = 75;
const SIMPLE_FROM_LITE = 48;

type Lamp = 'red' | 'amber' | 'green';
const LAMPS: Lamp[] = ['red', 'amber', 'green'];
/** Height of each lamp of the head and of the repeater in the model (m), and how far in front of the pole. */
const HEAD_Y: Record<Lamp, number> = { red: 3.12, amber: 2.82, green: 2.52 };
const HEAD_Z = 0.35;
const REP_Y: Record<Lamp, number> = { red: 1.88, amber: 1.75, green: 1.62 };
const REP_Z = 0.19;
const LAMP_COLOR: Record<Lamp, number> = { red: 0xff2a1a, amber: 0xffa21a, green: 0x1aff8c };

export interface Approach {
  ix: number;
  iz: number;
  /** Axis of the traffic it faces, and the way that traffic goes (heading). */
  axis: SignalAxis;
  heading: number;
  /** The pole (world) and its turn (the light faces the traffic). */
  x: number;
  z: number;
  rot: number;
}

/** The four lights of every junction with lights. */
export function signalApproaches(): Approach[] {
  const out: Approach[] = [];
  for (let ix = -CITY_HALF + BLOCK_SIZE; ix < CITY_HALF; ix += BLOCK_SIZE) {
    for (let iz = -CITY_HALF + BLOCK_SIZE; iz < CITY_HALF; iz += BLOCK_SIZE) {
      if (!hasSignal(ix, iz)) continue;
      for (const h of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        const fx = Math.sin(h), fz = Math.cos(h);
        const rx = -fz, rz = fx; // right of the traffic
        out.push({
          ix, iz, axis: Math.abs(fx) > 0.5 ? 'ew' : 'ns', heading: h,
          x: ix - fx * CORNER + rx * CORNER, z: iz - fz * CORNER + rz * CORNER, rot: h + Math.PI,
        });
      }
    }
  }
  return out;
}

/** Which lamp is lit for this colour (flashing: the amber, one second in two). */
export function lampOf(c: SignalColor, time: number): Lamp | null {
  if (c === 'flash') return time % 1 < 0.55 ? 'amber' : null;
  return c === 'green' ? 'green' : c === 'yellow' ? 'amber' : 'red';
}

// --- The light-weight version -----------------------------------------------------------------
function proxyGeometries() {
  const pole = new THREE.CylinderGeometry(0.06, 0.075, 3.3, 7).translate(0, 1.65, 0);
  const base = new THREE.CylinderGeometry(0.14, 0.16, 0.04, 8).translate(0, 0.02, 0);
  const head = new THREE.BoxGeometry(0.34, 0.96, 0.22).translate(0, HEAD_Y.amber, HEAD_Z - 0.02);
  const plate = new THREE.BoxGeometry(0.52, 1.16, 0.02).translate(0, HEAD_Y.amber, HEAD_Z - 0.14);
  const rep = new THREE.BoxGeometry(0.12, 0.42, 0.1).translate(0, REP_Y.amber, REP_Z - 0.02);
  const button = new THREE.BoxGeometry(0.12, 0.2, 0.08).translate(0, 1.05, 0.1);
  // the three glasses, unlit (dark tinted), and the visors
  const glass = (y: number, z: number, r: number) => new THREE.CircleGeometry(r, 12).translate(0, y, z);
  const glasses = [...LAMPS.map((l) => glass(HEAD_Y[l], HEAD_Z + 0.095, 0.1)), ...LAMPS.map((l) => glass(REP_Y[l], REP_Z + 0.035, 0.04))];
  const visor = (y: number) => new THREE.CylinderGeometry(0.12, 0.12, 0.16, 10, 1, true, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(0, y + 0.01, HEAD_Z + 0.17);
  return { pole, base, head, plate, rep, button, glasses, visors: LAMPS.map((l) => visor(HEAD_Y[l])) };
}
function merge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // (a few small parts: positions and normals only, indexed)
  const parts = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of parts) n += g.getAttribute('position').count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  let o = 0;
  for (const g of parts) {
    pos.set(g.getAttribute('position').array as Float32Array, o * 3);
    nor.set(g.getAttribute('normal').array as Float32Array, o * 3);
    o += g.getAttribute('position').count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}

/** A pedestrian figure (standing red / walking green) drawn on a small canvas. */
function figureTexture(walk: boolean): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = walk ? '#5dffa8' : '#ff3b2f';
  g.strokeStyle = g.fillStyle;
  g.lineCap = 'round';
  g.lineWidth = 7;
  g.beginPath();
  g.arc(32, 12, 6.5, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  if (walk) {
    g.moveTo(31, 22); g.lineTo(28, 40); // body
    g.moveTo(28, 40); g.lineTo(18, 56); g.moveTo(28, 40); g.lineTo(40, 55); // legs apart
    g.moveTo(30, 26); g.lineTo(19, 36); g.moveTo(30, 26); g.lineTo(42, 33); // arms swinging
  } else {
    g.moveTo(32, 22); g.lineTo(32, 42);
    g.moveTo(28, 42); g.lineTo(27, 58); g.moveTo(36, 42); g.lineTo(37, 58);
    g.moveTo(32, 26); g.lineTo(23, 40); g.moveTo(32, 26); g.lineTo(41, 40);
  }
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// --- The designer's model -----------------------------------------------------------------------
const isGlb = (b: ArrayBuffer) => b.byteLength > 12 && new Uint32Array(b, 0, 1)[0] === 0x46546c67;
async function loadModel(): Promise<THREE.Group | null> {
  if (typeof document === 'undefined') return null;
  try {
    let buf: ArrayBuffer | null = null;
    try {
      const r = await fetch(new URL(FILE, document.baseURI).href);
      if (r.ok) {
        const b = await r.arrayBuffer();
        if (isGlb(b)) buf = b;
      }
    } catch {
      buf = null;
    }
    // (where .glb files are not served — the online preview — the same bytes as a script)
    if (!buf) {
      try {
        const m = await import(/* @vite-ignore */ new URL(`${FILE}.js`, document.baseURI).href) as { default: string };
        const bin = atob(m.default);
        const u8 = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        buf = isGlb(u8.buffer) ? u8.buffer : null;
      } catch {
        buf = null;
      }
    }
    if (!buf) return null;
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
    const gltf = await new GLTFLoader().parseAsync(buf, '');
    return gltf.scene;
  } catch {
    return null;
  }
}

/** One part of the detailed model: its shape, material, where it sits on the pole, and (lit lenses) the lamp it belongs to. */
interface DetailPart { mesh: THREE.InstancedMesh; local: THREE.Matrix4; lamp: Lamp | null }

const _m = new THREE.Matrix4();
const _p = new THREE.Matrix4();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

export class TrafficLights {
  readonly group = new THREE.Group();
  readonly approaches = signalApproaches();
  /** The poles' matrices (world). */
  private poleM: THREE.Matrix4[];
  // light-weight version (all lights within FAR)
  private proxyBody: THREE.InstancedMesh;
  private simpleBody: THREE.InstancedMesh;
  private proxyLit: Record<Lamp, THREE.InstancedMesh>;
  private proxyRepLit: Record<Lamp, THREE.InstancedMesh>;
  private pedBody: THREE.InstancedMesh;
  private pedLit: { walk: THREE.InstancedMesh; dont: THREE.InstancedMesh };
  /** Approaches drawn light-weight now, and those drawn with the detailed model. */
  private shown: number[] = [];
  /** The far ones: post, head and lit lamp only. */
  private simple: number[] = [];
  private detailed: number[] = [];
  private parts: DetailPart[] = [];
  private detailMax: number;
  private lastPick = { x: Infinity, z: Infinity, t: -1 };
  private lastLamps = -1;

  constructor(scene: THREE.Scene, private opts: { detail: number; shadows: boolean; lite?: boolean }) {
    this.group.name = 'traffic-lights';
    this.detailMax = opts.detail;
    const n = this.approaches.length;
    this.poleM = this.approaches.map((a) => new THREE.Matrix4().compose(new THREE.Vector3(a.x, 0.3, a.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a.rot), new THREE.Vector3(1, 1, 1)));
    const g = proxyGeometries();
    // body (anthracite) and the white border panel in one mesh, vertex colours
    const dark = merge([g.pole, g.base, g.head, g.rep, ...g.visors]);
    const white = merge([g.plate]);
    const yellow = merge([g.button]);
    const glass = merge(g.glasses);
    const body = merge([dark, white, yellow, glass]);
    const cols: number[] = [];
    const paint = (geo: THREE.BufferGeometry, c: THREE.Color) => {
      for (let i = 0; i < geo.getAttribute('position').count; i++) cols.push(c.r, c.g, c.b);
    };
    paint(dark, new THREE.Color(0x1f2328));
    paint(white, new THREE.Color(0xe8eaed));
    paint(yellow, new THREE.Color(0xf2c230));
    paint(glass, new THREE.Color(0x0b0c0e));
    body.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    this.proxyBody = new THREE.InstancedMesh(body, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.35 }), n);
    this.proxyBody.castShadow = opts.shadows;
    // the far version: a square post and two boxes (the panel as wide as the real one)
    const sPost = new THREE.CylinderGeometry(0.07, 0.08, 3.3, 4, 1, true).translate(0, 1.65, 0);
    const simple = merge([sPost, g.head, g.plate]);
    cols.length = 0;
    paint(merge([sPost, g.head]), new THREE.Color(0x1f2328));
    paint(white, new THREE.Color(0xe8eaed));
    simple.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    this.simpleBody = new THREE.InstancedMesh(simple, this.proxyBody.material as THREE.Material, n);
    const lit = (r: number, y: number, z: number, color: number) => new THREE.InstancedMesh(
      new THREE.CircleGeometry(r, 14).translate(0, y, z + 0.004),
      new THREE.MeshBasicMaterial({ color, toneMapped: false }), n);
    this.proxyLit = { red: lit(0.1, HEAD_Y.red, HEAD_Z + 0.095, LAMP_COLOR.red), amber: lit(0.1, HEAD_Y.amber, HEAD_Z + 0.095, LAMP_COLOR.amber), green: lit(0.1, HEAD_Y.green, HEAD_Z + 0.095, LAMP_COLOR.green) };
    this.proxyRepLit = { red: lit(0.04, REP_Y.red, REP_Z + 0.035, LAMP_COLOR.red), amber: lit(0.04, REP_Y.amber, REP_Z + 0.035, LAMP_COLOR.amber), green: lit(0.04, REP_Y.green, REP_Z + 0.035, LAMP_COLOR.green) };
    // pedestrian lights: two per pole, facing across the crossings that start at its corner
    const pedBox = new THREE.BoxGeometry(0.24, 0.48, 0.14).translate(0, 2.05, 0.16);
    this.pedBody = new THREE.InstancedMesh(pedBox, new THREE.MeshStandardMaterial({ color: 0x1f2328, roughness: 0.6, metalness: 0.3 }), n * 2);
    const fig = (walk: boolean) => new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.17, 0.17).translate(0, walk ? 1.94 : 2.16, 0.232),
      new THREE.MeshBasicMaterial({ map: figureTexture(walk) ?? undefined, color: walk ? 0xffffff : 0xffffff, toneMapped: false }), n * 2);
    this.pedLit = { walk: fig(true), dont: fig(false) };
    for (const m of [this.proxyBody, this.simpleBody, ...Object.values(this.proxyLit), ...Object.values(this.proxyRepLit), this.pedBody, this.pedLit.walk, this.pedLit.dont]) {
      m.count = 0;
      m.frustumCulled = false;
      this.group.add(m);
    }
    scene.add(this.group);
    if (opts.detail > 0) void loadModel().then((root) => root && this.useModel(root, opts.shadows));
  }

  /** The designer's model, ready: an instanced mesh per part, for the nearest lights. */
  private useModel(root: THREE.Group, shadows: boolean) {
    root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const name = `${mesh.name} ${mesh.parent?.name ?? ''}`;
      const litLens = /Lentille_Allumee/.test(name);
      const lamp: Lamp | null = litLens ? (/ROUGE/.test(name) ? 'red' : /ORANGE/.test(name) ? 'amber' : 'green') : null;
      // where the part sits (a lit lens: at its full size — the file keeps it shrunk while off)
      const local = new THREE.Matrix4();
      if (litLens) {
        const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
        mesh.matrix.decompose(p, q, sc);
        local.compose(p, q, new THREE.Vector3(1, 1, 1)).premultiply(new THREE.Matrix4().multiplyMatrices(inv, mesh.parent!.matrixWorld));
      } else local.multiplyMatrices(inv, mesh.matrixWorld);
      let mat = mesh.material as THREE.MeshStandardMaterial;
      if (litLens) {
        mat = mat.clone();
        mat.toneMapped = false;
        mat.emissive = new THREE.Color(LAMP_COLOR[lamp!]);
        mat.emissiveIntensity = 1.6;
        mat.color = new THREE.Color(LAMP_COLOR[lamp!]);
      }
      const inst = new THREE.InstancedMesh(mesh.geometry, mat, this.detailMax);
      inst.count = 0;
      inst.frustumCulled = false;
      inst.castShadow = shadows && !litLens;
      inst.receiveShadow = false;
      this.group.add(inst);
      this.parts.push({ mesh: inst, local, lamp });
    });
    this.lastPick.t = -1; // pick again now
  }

  /** The lights nearest the rider get the detailed model, the others within FAR the light-weight one. */
  private pick(px: number, pz: number) {
    const near: { i: number; d: number }[] = [];
    const shown: number[] = [], simple: number[] = [];
    const FAR_NOW = this.opts.lite ? FAR_LITE : FAR, SIMPLE = this.opts.lite ? SIMPLE_FROM_LITE : SIMPLE_FROM;
    for (let i = 0; i < this.approaches.length; i++) {
      const a = this.approaches[i];
      const dx = a.x - px, dz = a.z - pz;
      if (Math.abs(dx) > FAR_NOW || Math.abs(dz) > FAR_NOW) continue;
      near.push({ i, d: dx * dx + dz * dz });
    }
    near.sort((a, b) => a.d - b.d);
    const nDetail = this.parts.length ? Math.min(this.detailMax, near.length) : 0;
    this.detailed = near.slice(0, nDetail).filter((q) => q.d < 110 * 110).map((q) => q.i);
    const isDetailed = new Set(this.detailed);
    for (const q of near) if (!isDetailed.has(q.i)) (q.d > SIMPLE * SIMPLE ? simple : shown).push(q.i);
    this.shown = shown;
    this.simple = simple;
    this.simpleBody.count = simple.length;
    simple.forEach((ai, k) => this.simpleBody.setMatrixAt(k, this.poleM[ai]));
    this.simpleBody.instanceMatrix.needsUpdate = true;
    // bodies (they do not change until the next pick)
    this.proxyBody.count = shown.length;
    shown.forEach((ai, k) => this.proxyBody.setMatrixAt(k, this.poleM[ai]));
    this.proxyBody.instanceMatrix.needsUpdate = true;
    const all = [...shown, ...this.detailed];
    this.pedBody.count = all.length * 2;
    all.forEach((ai, k) => {
      for (let j = 0; j < 2; j++) this.pedBody.setMatrixAt(k * 2 + j, this.pedMatrix(ai, j, _m));
    });
    this.pedBody.instanceMatrix.needsUpdate = true;
    for (const part of this.parts) {
      if (part.lamp) continue;
      part.mesh.count = this.detailed.length;
      this.detailed.forEach((ai, k) => part.mesh.setMatrixAt(k, _p.multiplyMatrices(this.poleM[ai], part.local)));
      part.mesh.instanceMatrix.needsUpdate = true;
    }
    this.lastLamps = -1;
  }

  /** The pedestrian light j (0: across the north-south road, 1: across the east-west one) on pole `ai`. */
  private pedMatrix(ai: number, j: number, out: THREE.Matrix4): THREE.Matrix4 {
    const a = this.approaches[ai];
    const sx = Math.sign(a.x - a.ix), sz = Math.sign(a.z - a.iz);
    // facing across the crossing: towards the far kerb, where the walkers wait
    const yaw = j === 0 ? Math.atan2(-sx, 0) : Math.atan2(0, -sz);
    return out.compose(new THREE.Vector3(a.x, 0.3, a.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1));
  }

  /**
   * Each frame: which lights are drawn (every half second, or when the rider
   * has moved), and the lamps lit (ten times a second, from the controllers).
   * `clearance`: the red time walkers need (PedestrianSystem.PED_CLEARANCE).
   */
  update(time: number, px: number, pz: number, clearance: number) {
    if (Math.hypot(px - this.lastPick.x, pz - this.lastPick.z) > 12 || time - this.lastPick.t > 2 || this.lastPick.t < 0) {
      this.lastPick = { x: px, z: pz, t: time };
      this.pick(px, pz);
    }
    const tick = Math.floor(time * 10);
    if (tick === this.lastLamps) return;
    this.lastLamps = tick;
    const counts: Record<Lamp, number> = { red: 0, amber: 0, green: 0 };
    const lit = (ai: number): Lamp | null => {
      const a = this.approaches[ai];
      return lampOf(getSignal(a.ix, a.iz, a.axis, time), time);
    };
    // light-weight lights: head and repeater
    for (const ai of this.shown) {
      const l = lit(ai);
      if (!l) continue;
      this.proxyLit[l].setMatrixAt(counts[l], this.poleM[ai]);
      this.proxyRepLit[l].setMatrixAt(counts[l], this.poleM[ai]);
      counts[l]++;
    }
    for (const l of LAMPS) this.proxyRepLit[l].count = counts[l];
    for (const ai of this.simple) {
      const l = lit(ai);
      if (l) this.proxyLit[l].setMatrixAt(counts[l]++, this.poleM[ai]);
    }
    for (const l of LAMPS) {
      this.proxyLit[l].count = counts[l];
      this.proxyLit[l].instanceMatrix.needsUpdate = this.proxyRepLit[l].instanceMatrix.needsUpdate = true;
    }
    // detailed lights: their own lit lenses (head and repeater)
    if (this.parts.length) {
      const dCounts = new Map<DetailPart, number>();
      for (const part of this.parts) if (part.lamp) dCounts.set(part, 0);
      for (const ai of this.detailed) {
        const l = lit(ai);
        if (!l) continue;
        for (const part of this.parts) {
          if (part.lamp !== l) continue;
          const k = dCounts.get(part)!;
          part.mesh.setMatrixAt(k, _p.multiplyMatrices(this.poleM[ai], part.local));
          dCounts.set(part, k + 1);
        }
      }
      for (const [part, k] of dCounts) {
        part.mesh.count = k;
        part.mesh.instanceMatrix.needsUpdate = true;
      }
    }
    // pedestrian lights: green figure while the cross traffic is red long enough, red figure otherwise, dark when flashing
    let w = 0, d = 0;
    for (const ai of [...this.shown, ...this.detailed]) {
      const a = this.approaches[ai];
      for (let j = 0; j < 2; j++) {
        const s = pedSignal(a.ix, a.iz, j === 0 ? 'ns' : 'ew', time, clearance);
        if (s === 'off') continue;
        this.pedMatrix(ai, j, _m);
        if (s === 'walk') this.pedLit.walk.setMatrixAt(w++, _m);
        else this.pedLit.dont.setMatrixAt(d++, _m);
      }
    }
    this.pedLit.walk.count = w;
    this.pedLit.dont.count = d;
    this.pedLit.walk.instanceMatrix.needsUpdate = this.pedLit.dont.instanceMatrix.needsUpdate = true;
    void ZERO;
  }

  /** Tests / debug: how many lights are drawn, with the detailed model, and lit per colour. */
  stats() {
    return {
      approaches: this.approaches.length, shown: this.shown.length + this.simple.length, simple: this.simple.length, detailed: this.detailed.length, modelParts: this.parts.length,
      lit: { red: this.proxyLit.red.count, amber: this.proxyLit.amber.count, green: this.proxyLit.green.count },
      walk: this.pedLit.walk.count, dont: this.pedLit.dont.count,
    };
  }
}
