// TENZA VOLT-X (first board of the Hoverboard-X line): the designer's 3D
// model (tenza_volt_x.glb, from volt_x.py in Blender), shown as is, with the
// look of its renders:
// - geometry: the .glb itself, one mesh per material, embedded in the code
//   (src/assets/models/voltXModel.ts, see scripts/voltx-asset.mjs) and read
//   with no network request and no WebAssembly: on the claude.ai page the
//   compressed file could not be read, so the classic deck stayed in place;
// - materials: those of volt_x.py (colours, metal, roughness), the emissive
//   ones with their strengths (LEDs 12, dim LEDs 2.5, side lights 3–28 with
//   the throttle, core 4.5 with its light-blue centre and deep-blue rim);
// - the hover fields of the renders (FX_Hover_Field, not in the .glb): a
//   cone of blue light fading downwards under each of the 4 modules.
// The energy core is lit by the speed:
//   0–20 km/h  faint blue light,
//   20–40 km/h the core's energy rises (core, hover fields, conduits),
//   40–55 km/h core blazing white-blue (+ the energy trail, BoardEffects).
// The side lights follow the acceleration.
import * as THREE from 'three';
import { boardLogoMesh } from './BoardLogo';

/** Id of the TENZA VOLT-X in HOVERBOARD_MODELS. */
export const VOLT_X_ID = 14;

/** Energy trail strength (0…1) at this speed: from 40 km/h, full at 55. */
export function voltXTrail(speedMs: number): number {
  return Math.max(0, Math.min(1, (Math.abs(speedMs) * 3.6 - 40) / 15));
}

/** Core energy (0…1) at this speed: faint up to 20 km/h, rising to 40, blazing at 55. */
export function voltXEnergy(speedMs: number): number {
  const k = Math.abs(speedMs) * 3.6;
  if (k <= 20) return 0.12 + 0.08 * (k / 20);
  if (k <= 40) return 0.2 + 0.5 * ((k - 20) / 20);
  return 0.7 + 0.3 * Math.min(1, (k - 40) / 15);
}

/** Size in the game: the model is 1 m long; the rider's deck is about 2 m. */
export const VOLT_X_SCALE = 2;
/** Height of the model's origin under the board's (its grip pads where the rider's feet are). */
const VOLT_X_LIFT = -0.037;
/** How far its hover modules reach under the board's origin (m). */
export const VOLT_X_UNDERSIDE = 0.038 * VOLT_X_SCALE - VOLT_X_LIFT;

let template: Promise<THREE.Object3D | null> | null = null;

/** The model, loaded on first use (null if it could not be read: the classic board stays). */
export function loadVoltX(): Promise<THREE.Object3D | null> {
  template ??= (async () => {
    try {
      const [{ GLTFLoader }, { gunzipSync }, { default: data }] = await Promise.all([
        import('three/examples/jsm/loaders/GLTFLoader.js'),
        import('three/examples/jsm/libs/fflate.module.js'),
        import('../../assets/models/voltXModel'),
      ]);
      const raw = atob(data);
      const gz = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) gz[i] = raw.charCodeAt(i);
      const glb = gunzipSync(gz);
      const gltf = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer, '');
      return gltf.scene;
    } catch (e) {
      console.warn('[TENZA] VOLT-X model not loaded', e);
      return null;
    }
  })();
  return template;
}

// volt_x.py's materials (linear colours, as in Blender), shared by every VOLT-X
let shared: Record<string, THREE.Material> | null = null;
const lin = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b);
function sharedMaterials(): Record<string, THREE.Material> {
  shared ??= {
    Satin_Black_Metal: new THREE.MeshStandardMaterial({ color: lin(0.018, 0.019, 0.021), metalness: 0.6, roughness: 0.42 }),
    // matte carbon under a clear coat
    Carbon_Fiber_Matte: new THREE.MeshPhysicalMaterial({ color: lin(0.016, 0.016, 0.017), metalness: 0, roughness: 0.36, clearcoat: 0.45, clearcoatRoughness: 0.18 }),
    Brushed_Titanium: new THREE.MeshStandardMaterial({ color: lin(0.56, 0.555, 0.55), metalness: 1, roughness: 0.26 }),
    Dark_Gunmetal: new THREE.MeshStandardMaterial({ color: lin(0.055, 0.057, 0.062), metalness: 1, roughness: 0.28 }),
    // dark tinted glass (reflections, the core seen through it; no transmission pass)
    Dark_Tech_Glass: new THREE.MeshStandardMaterial({ color: lin(0.04, 0.07, 0.1), metalness: 0, roughness: 0.04, transparent: true, opacity: 0.32, depthWrite: false }),
    Grip_AntiSlip: new THREE.MeshStandardMaterial({ color: lin(0.013, 0.013, 0.015), metalness: 0, roughness: 0.88 }),
  };
  return shared;
}

/**
 * Cycles emission (colour × strength) as shown on screen, like the renders'
 * view transform: the hue is kept, brightness saturates, and strong
 * emitters whiten (the LEDs' white-blue lines).
 */
function emit(out: THREE.Color, c: THREE.Color, strength: number): THREE.Color {
  const peak = Math.max(c.r, c.g, c.b, 1e-4);
  const m = peak * strength * 0.5;
  const level = (1 - Math.exp(-m)) / peak;
  const white = Math.min(0.55, Math.max(0, (m - 1) / 9));
  return out.setRGB(c.r * level, c.g * level, c.b * level).lerp(WHITE_EMIT, white);
}
const WHITE_EMIT = new THREE.Color(1, 1, 1);

// Energy core: a facing ramp, light blue where it faces the eye, deep blue at the rim
const CORE_VS = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const CORE_FS = /* glsl */ `
uniform vec3 centre;
uniform vec3 rim;
varying vec3 vN;
varying vec3 vV;
void main() {
  float facing = abs(dot(normalize(vN), normalize(vV)));
  gl_FragColor = vec4(mix(rim, centre, smoothstep(0.15, 0.85, facing)), 1.0);
  #include <colorspace_fragment>
}`;

// Hover field: light fading out downwards (volt_x.py: alpha = height² × 0.35)
const FIELD_H = 0.075;
const FIELD_VS = /* glsl */ `
varying float vT;
void main() {
  vT = clamp(position.y / ${FIELD_H.toFixed(3)} + 0.5, 0.0, 1.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const FIELD_FS = /* glsl */ `
uniform vec3 color;
varying float vT;
void main() {
  // whitish light at the emitter, deep blue fading out below
  float a = vT * vT;
  gl_FragColor = vec4(mix(color, vec3(length(color)), 0.35 * a) * a, 1.0);
  #include <colorspace_fragment>
}`;
let fieldGeo: THREE.BufferGeometry | null = null;

const CORE_CENTRE = lin(0.35, 0.75, 1.0);
const CORE_RIM = lin(0.0, 0.18, 1.0);
const WHITE = new THREE.Color(1, 1, 1);

/** The 4 hover modules' centres (file space: x towards the nose, z to the side). */
const MODULES: [number, number][] = [[0.22, 0.095], [0.22, -0.095], [-0.22, 0.095], [-0.22, -0.095]];
/** The vanes inside each module's ring (radius, in the file), below the deck. */
const VANE_R = 0.034;
type FanSplit = { rest: THREE.BufferGeometry; fans: THREE.BufferGeometry[] };
const fanSplits = new WeakMap<THREE.BufferGeometry, FanSplit>();
/**
 * The file joins every part of one material into one mesh: the titanium
 * vanes of the 4 fans are taken out of it (the triangles inside each
 * module's ring), each one centred on its module so it can turn.
 * `m`: the mesh's matrix in the file.
 */
function splitFans(geo: THREE.BufferGeometry, m: THREE.Matrix4): FanSplit {
  let r = fanSplits.get(geo);
  if (r) return r;
  const g = geo.index ? geo.toNonIndexed() : geo;
  const names = Object.keys(g.attributes);
  const keep: number[] = [];
  const fanTris: number[][] = MODULES.map(() => []);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const v = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < pos.count / 3; t++) {
    c.set(0, 0, 0);
    for (let k = 0; k < 3; k++) c.add(v.fromBufferAttribute(pos, t * 3 + k).applyMatrix4(m));
    c.multiplyScalar(1 / 3);
    const i = c.y < 0 ? MODULES.findIndex(([x, z]) => Math.hypot(c.x - x, c.z - z) < VANE_R) : -1;
    (i >= 0 ? fanTris[i] : keep).push(t);
  }
  const build = (tris: number[], toFan: [number, number] | null) => {
    const out = new THREE.BufferGeometry();
    for (const n of names) {
      const a = g.getAttribute(n) as THREE.BufferAttribute;
      const arr = new Float32Array(tris.length * 3 * a.itemSize);
      tris.forEach((t, j) => {
        for (let k = 0; k < 3; k++) for (let q = 0; q < a.itemSize; q++) arr[(j * 3 + k) * a.itemSize + q] = a.getComponent(t * 3 + k, q);
      });
      out.setAttribute(n, new THREE.BufferAttribute(arr, a.itemSize, a.normalized));
    }
    if (toFan) {
      // into the file's space, centred on the module (the fan turns about its own axis)
      out.applyMatrix4(m);
      out.translate(-toFan[0], 0, -toFan[1]);
    }
    out.computeBoundingSphere();
    return out;
  };
  r = fanTris.some((f) => f.length > 0)
    ? { rest: build(keep, null), fans: fanTris.map((f, i) => build(f, MODULES[i])) }
    : { rest: geo, fans: [] };
  fanSplits.set(geo, r);
  return r;
}

/** One VOLT-X (the rider's, or another player's): its own glowing parts. */
export class VoltXBoard {
  readonly group = new THREE.Group();
  /** Colour of the core's light (for the board's point light and ground halo). */
  readonly glow = new THREE.Color();
  /** Colour of the energy trail. */
  readonly trail = new THREE.Color();
  /** The 4 hover fields (shown while riding). */
  readonly fields = new THREE.Group();
  private led = new THREE.MeshBasicMaterial({ toneMapped: false });
  private dim = new THREE.MeshBasicMaterial({ toneMapped: false });
  private sides = new THREE.MeshBasicMaterial({ toneMapped: false });
  private core = new THREE.ShaderMaterial({
    uniforms: { centre: { value: new THREE.Color() }, rim: { value: new THREE.Color() } },
    vertexShader: CORE_VS, fragmentShader: CORE_FS,
  });
  private field = new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color() } },
    vertexShader: FIELD_VS, fragmentShader: FIELD_FS,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  private energy = 0;
  private push = 0;
  private lastSpeed = 0;
  private tmp = new THREE.Color();
  private tmp2 = new THREE.Color();
  private tint = new THREE.Color();
  /** Its 4 fans (the titanium vanes in the hover modules), turning in a loop. */
  private fans: THREE.Object3D[] = [];

  /** Core energy now (0…1, smoothed). */
  get level(): number {
    return this.energy;
  }

  constructor(model: THREE.Object3D, shadows: boolean) {
    const own: Record<string, THREE.Material> = {
      Energy_Core: this.core, LED_Electric_Blue: this.led, LED_Side_Throttle: this.sides, LED_Dim: this.dim,
    };
    const mats = sharedMaterials();
    const board = model.clone(true);
    board.updateMatrixWorld(true);
    const fanMeshes: THREE.Mesh[] = [];
    board.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const name = (m.material as THREE.Material).name;
      if (name === 'Brushed_Titanium') {
        const inv = new THREE.Matrix4().copy(board.matrixWorld).invert();
        const split = splitFans(m.geometry, inv.multiply(m.matrixWorld));
        m.geometry = split.rest;
        split.fans.forEach((g, i) => {
          const f = new THREE.Mesh(g);
          f.position.set(MODULES[i][0], 0, MODULES[i][1]);
          f.userData.fanMaterial = name;
          fanMeshes.push(f);
        });
      }
      m.material = own[name] ?? mats[name] ?? mats.Dark_Gunmetal;
      m.castShadow = shadows && !own[name] && name !== 'Dark_Tech_Glass';
    });
    for (const f of fanMeshes) {
      f.material = mats.Brushed_Titanium;
      f.userData.turns = true; // (nothing is screwed on it: BoardGear)
      board.add(f);
      this.fans.push(f);
    }
    // The hover fields of the renders, under the 4 modules (glTF: y up, x towards the nose)
    fieldGeo ??= new THREE.CylinderGeometry(0.037, 0.06, FIELD_H, 40, 1, true);
    for (const x of [0.22, -0.22]) {
      for (const z of [0.095, -0.095]) {
        const f = new THREE.Mesh(fieldGeo, this.field);
        f.position.set(x, -0.038 - FIELD_H / 2, z);
        f.renderOrder = 3;
        this.fields.add(f);
      }
    }
    board.add(this.fields);
    // Nose towards +x in the file, +z in the game
    board.rotation.y = -Math.PI / 2;
    board.scale.setScalar(VOLT_X_SCALE);
    board.position.y = VOLT_X_LIFT;
    this.group.add(board);
    // the TENZA logo on top, where the feet stand (0.07 above the origin, as on every deck)
    this.group.add(boardLogoMesh(0.5, 0.075));
  }

  /**
   * `led`: the board's LED colour (the design's electric blue, or the
   * rider's own; it blinks on a low battery). `riding`: on the board (the
   * hover fields are on).
   */
  update(dt: number, time: number, speed: number, powered: boolean, riding: boolean, led: THREE.Color, fanRate = 0) {
    // the fans: turning in a loop (front and back pairs the other way round)
    this.fans.forEach((f, i) => (f.rotation.y += fanRate * dt * (i % 3 === 0 ? 1 : -1)));
    // Smoothed: the light swells and fades rather than jumping
    this.energy += ((powered ? voltXEnergy(speed) : 0) - this.energy) * Math.min(1, dt * 4);
    // Speeding up: the side lights follow the push (volt_x.py: strength 3 → 28 with the throttle)
    const gain = dt > 0 ? (Math.abs(speed) - this.lastSpeed) / dt : 0;
    this.lastSpeed = Math.abs(speed);
    this.push += ((powered ? Math.max(0, Math.min(1, gain / 2.5)) : 0) - this.push) * Math.min(1, dt * 6);
    this.fields.visible = powered && riding;
    if (!powered) {
      for (const m of [this.led, this.dim, this.sides]) m.color.setHex(0x05070a);
      (this.core.uniforms.centre.value as THREE.Color).setHex(0x0a0d12);
      (this.core.uniforms.rim.value as THREE.Color).setHex(0x05070a);
      this.glow.setHex(0x000000);
      this.trail.setHex(0x000000);
      return;
    }
    const e = this.energy;
    // The design's electric blue (the board's LED colour), or the rider's own
    this.tint.copy(led);
    const pulse = 1 + Math.sin(time * (3 + e * 14)) * (0.05 + e * 0.08);
    // LEDs (nose, fins, emitter rings, hub, conduits): bright, a little more with the energy
    emit(this.led.color, this.tint, 12 * (0.6 + 0.6 * e));
    emit(this.dim.color, this.tint, 2.5 * (0.8 + 0.6 * e));
    emit(this.sides.color, this.tint, 3 + 25 * Math.max(this.push, 0.12 + 0.2 * e));
    // Core: faint at rest, the design's strength (4.5) at 30 km/h, blazing and whitening at 55
    const s = 4.5 * (0.35 + 1.3 * e) * pulse;
    const white = Math.max(0, (e - 0.6) / 0.4) * 0.6;
    this.tmp.copy(CORE_CENTRE).multiply(this.tmp2.copy(this.tint).lerp(WHITE, 0.6)).lerp(WHITE, white);
    emit(this.core.uniforms.centre.value as THREE.Color, this.tmp, s);
    this.tmp.copy(CORE_RIM).multiply(this.tmp2.copy(this.tint).lerp(WHITE, 0.2)).lerp(WHITE, white * 0.5);
    emit(this.core.uniforms.rim.value as THREE.Color, this.tmp, s);
    // Hover fields: emission 2 × 0.35 at the top, stronger with the energy
    (this.field.uniforms.color.value as THREE.Color).copy(this.tint).multiplyScalar(0.7 * (0.45 + 1.2 * e) * pulse);
    this.glow.copy(this.tint).lerp(WHITE, 0.25 + 0.4 * e).multiplyScalar(0.45 + 0.9 * e);
    this.trail.copy(this.tint).lerp(WHITE, 0.3).multiplyScalar(0.55 + 0.45 * e);
  }
}
