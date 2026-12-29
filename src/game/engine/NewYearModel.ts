// TENZA NEW YEAR 2027 in 3D: the designer's model (built in Blender by
// build_tenza_hoverboard.py: public/models/tenza-new-year-2027.glb) — black
// carbon deck, gold trims, four wheels with gold rims and blue LED rings on
// trucks, the lit TENZA emblem, NEW YEAR EDITION 2027, golden stars — and
// its own animations: the wheels turning, the LEDs coming on (TENZA_LED_PowerOn),
// the emblem glowing (TENZA_Logo_Glow), the golden fireworks
// (TENZA_Golden_Fireworks).
//
// Its nose is towards +z (the game's forward), in metres; its wheels touch
// the ground 1.2 cm under its origin and its deck's top is 20 cm above it:
// lowered here so the deck's top is 7 cm above the board's origin, as on
// every board (NY_HEIGHT above the ground).
import * as THREE from 'three';
import { NY_HEIGHT, NY_SCALE } from '../../data/newYear';

const FILE = 'models/tenza-new-year-2027.glb';
/** The deck's top in the file (m), and the wheels' radius. */
const DECK_TOP = 0.2;
const WHEEL_R = 0.067;
const WHEELS = ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR'];
/** The lit materials and how bright they are in the file (KHR_materials_emissive_strength). */
const LIT = ['Electric_Blue_LED', 'Golden_Emission', 'Power_Button_Glow'];
/**
 * How bright they are drawn in the game: the file's strengths (6, 2) are for
 * Blender's renders with bloom; here they are drawn in their own colour (not
 * tone mapped, which turns a strong blue white) at these levels, the blue
 * LEDs with a soft halo round them (the glow of the renders).
 */
const LIT_LEVEL: Record<string, number> = { Electric_Blue_LED: 1.7, Golden_Emission: 1.35, Power_Button_Glow: 1.7 };
const HALO = [{ grow: 0.0045, opacity: 0.3 }, { grow: 0.011, opacity: 0.12 }];

type Loaded = { scene: THREE.Group; clips: THREE.AnimationClip[] } | null;
/** A binary glTF (starts with 'glTF')? */
const isGlb = (b: ArrayBuffer) => b.byteLength > 12 && new Uint32Array(b, 0, 1)[0] === 0x46546c67;
/** The file's bytes, or null (missing, or a page served in its place). */
async function readGlb(url: string): Promise<ArrayBuffer | null> {
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    const b = await r.arrayBuffer();
    return isGlb(b) ? b : null;
  } catch {
    return null;
  }
}
let loading: Promise<Loaded> | null = null;
/** The model, loaded once (null if the file is missing or cannot be read). */
export function loadNewYear(): Promise<Loaded> {
  if (loading) return loading;
  loading = (async (): Promise<Loaded> => {
    if (typeof document === 'undefined') return null;
    try {
      let buf = await readGlb(new URL(FILE, document.baseURI).href);
      // (where .glb files are not served — the online preview — the same bytes as a script: export default '<base64>')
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
      return { scene: gltf.scene, clips: gltf.animations };
    } catch {
      return null;
    }
  })();
  return loading;
}

/**
 * Light qualities (LIGHT, MOBILE): the boards made from now on use plain
 * materials (no clearcoat, anisotropy nor specular layer: costly to draw).
 */
export const newYearLook = { lite: false };

/** A physical material (clearcoat, anisotropy, specular) as a plain standard one, its maps and colours kept. */
function plain(m: THREE.Material): THREE.Material {
  const p = m as THREE.MeshPhysicalMaterial;
  if (!p.isMeshPhysicalMaterial) return m;
  const s = new THREE.MeshStandardMaterial({
    name: p.name, color: p.color, map: p.map, normalMap: p.normalMap, normalScale: p.normalScale,
    roughness: p.roughness, roughnessMap: p.roughnessMap, metalness: p.metalness, metalnessMap: p.metalnessMap,
    emissive: p.emissive, emissiveMap: p.emissiveMap, emissiveIntensity: p.emissiveIntensity,
    transparent: p.transparent, opacity: p.opacity, side: p.side, alphaTest: p.alphaTest,
  });
  return s;
}

export interface NewYearMotion {
  dt: number;
  /** Forward speed (m/s), the board's power, the boost. */
  speed: number;
  powered: boolean;
  boost: boolean;
}

/** One NEW YEAR 2027 board (the rider's, a shop display, another player's). */
export class NewYearBoard {
  readonly group = new THREE.Group();
  /** The light it casts (gold, brighter with the boost). */
  readonly glow = new THREE.Color(0xffc24a);
  private mixer: THREE.AnimationMixer;
  private clips = new Map<string, THREE.AnimationClip>();
  private wheels: { o: THREE.Object3D; base: THREE.Quaternion }[] = [];
  private lit: { m: THREE.MeshStandardMaterial; base: number; gold: boolean }[] = [];
  /** The halos round the blue LEDs (they fade with the power). */
  private halos: { m: THREE.MeshBasicMaterial; base: number }[] = [];
  private spin = 0;
  private level = 0;
  private wasOn: boolean | null = null;
  private time = 0;
  private logo: THREE.AnimationAction | null = null;
  private q = new THREE.Quaternion();

  constructor(src: NonNullable<Loaded>, shadows: boolean) {
    const model = src.scene.clone(true);
    // (its own lit materials: each board lights up on its own)
    const own = new Map<THREE.Material, THREE.Material>();
    const ledMeshes: THREE.Mesh[] = [];
    const lite = newYearLook.lite;
    const plains = new Map<THREE.Material, THREE.Material>();
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = shadows && !lite;
      m.receiveShadow = shadows && !lite;
      if (lite) {
        const src0 = m.material as THREE.Material;
        let p = plains.get(src0);
        if (!p) plains.set(src0, (p = plain(src0)));
        m.material = p;
      }
      const mat = m.material as THREE.MeshStandardMaterial;
      // the trucks: polished dark chrome (bright sky reflections made them look white)
      if (mat.name === 'Titanium_Silver' && !mat.userData.tuned) {
        mat.userData.tuned = true;
        mat.color.multiplyScalar(0.62);
        mat.roughness = 0.2;
        mat.envMapIntensity = 0.75;
        // (three's anisotropic reflections wash these small parts out white)
        if ((mat as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) (mat as THREE.MeshPhysicalMaterial).anisotropy = 0;
      }
      if (!LIT.includes(mat.name)) return;
      let c = own.get(mat) as THREE.MeshStandardMaterial | undefined;
      if (!c) {
        c = mat.clone();
        c.toneMapped = false;
        // (the lettering glows a warm white, as in the renders, not yellow)
        if (mat.name === 'Golden_Emission') c.emissive.setRGB(1, 0.84, 0.58);
        own.set(mat, c);
        this.lit.push({ m: c, base: LIT_LEVEL[mat.name] ?? 1, gold: mat.name === 'Golden_Emission' });
      }
      m.material = c;
      if (mat.name !== 'Golden_Emission') ledMeshes.push(m);
    });
    // the halos: the LED's shape a little larger, additive, soft (two shells)
    for (const m of ledMeshes) {
      for (const h of HALO) {
        const g = inflate(m.geometry, h.grow);
        if (!g) continue;
        const hm = new THREE.MeshBasicMaterial({ color: 0x2f8dff, transparent: true, opacity: h.opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
        const shell = new THREE.Mesh(g, hm);
        shell.castShadow = shell.receiveShadow = false;
        shell.renderOrder = 2;
        m.add(shell);
        this.halos.push({ m: hm, base: h.opacity });
      }
    }
    for (const n of WHEELS) {
      const o = model.getObjectByName(n);
      if (o) {
        this.wheels.push({ o, base: o.quaternion.clone() });
        o.userData.turns = true; // (nothing is screwed on it: BoardGear)
      }
    }
    // (drawn NY_SCALE times larger; the deck's top still 7 cm above the board's origin)
    model.scale.setScalar(NY_SCALE);
    model.position.y = 0.07 - DECK_TOP * NY_SCALE;
    this.group.add(model);
    this.mixer = new THREE.AnimationMixer(model);
    for (const c of src.clips) this.clips.set(c.name, c);
    // (the wheels turn with the distance here, not with their spin clips)
  }

  private play(name: string, loop = false): THREE.AnimationAction | null {
    const c = this.clips.get(name);
    if (!c) return null;
    const a = this.mixer.clipAction(c);
    a.reset();
    a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    a.clampWhenFinished = !loop;
    a.play();
    return a;
  }

  /** The golden fireworks round the board (the celebration). */
  celebrate() {
    this.play('TENZA_Golden_Fireworks');
    this.play('TENZA_Logo_Glow');
  }

  update(m: NewYearMotion) {
    const dt = Math.min(0.05, Math.max(0, m.dt));
    this.time += dt;
    // Power on: the TENZA emblem lights up, then the golden LEDs and the wheel rings (the designer's sequence)
    if (this.wasOn === null) this.wasOn = m.powered;
    if (m.powered && !this.wasOn) {
      this.play('TENZA_PowerButton_Press');
      this.play('TENZA_LED_PowerOn');
      this.logo = this.play('TENZA_Logo_Glow');
    }
    this.wasOn = m.powered;
    this.level += ((m.powered ? 1 : 0) - this.level) * Math.min(1, dt * (m.powered ? 2.2 : 6));
    // the wheels: turning with the distance
    this.spin += (m.speed * dt) / (WHEEL_R * NY_SCALE);
    for (const w of this.wheels) w.o.quaternion.copy(w.base).multiply(this.q.setFromAxisAngle(_X, this.spin));
    // the lights: a slow breathing at rest, a ripple with the speed, brighter with the boost
    const ride = Math.min(1, Math.abs(m.speed) / 20);
    const breathe = 0.86 + 0.14 * Math.sin(this.time * 2.1);
    for (const l of this.lit) {
      const ripple = l.gold ? 1 + 0.25 * ride * Math.sin(this.time * 9 + (l.gold ? 0 : 1.6)) : 1;
      l.m.emissiveIntensity = l.base * this.level * breathe * ripple * (m.boost ? 1.8 : 1);
    }
    for (const h of this.halos) h.m.opacity = h.base * this.level * breathe * (m.boost ? 1.5 : 1);
    this.glow.setRGB(1, 0.76, 0.29).multiplyScalar(this.level * (m.boost ? 1.6 : 1));
    this.mixer.update(dt);
    void this.logo;
  }
}
const _X = new THREE.Vector3(1, 0, 0);

/** A copy of a mesh's shape pushed out along its normals (a halo shell), or null without normals. */
function inflate(src: THREE.BufferGeometry, d: number): THREE.BufferGeometry | null {
  const g = src.clone();
  const p = g.getAttribute('position') as THREE.BufferAttribute | undefined, n = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (!p || !n) return null;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + n.getX(i) * d, p.getY(i) + n.getY(i) * d, p.getZ(i) + n.getZ(i) * d);
  p.needsUpdate = true;
  g.computeBoundingSphere();
  return g;
}

/** Height of the board's origin above the ground (the physics and the parked board). */
export const NEW_YEAR_HEIGHT = NY_HEIGHT;
