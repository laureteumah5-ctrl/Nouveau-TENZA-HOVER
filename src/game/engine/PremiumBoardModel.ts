// The three top boards in 3D, from the designer's Blender files
// (public/models/*.glb): Titan Godmode Genesis (11), Ultimate Godmode
// Infinity (12) and Apex Hyperion 100K (13). They replace the code-built
// deck for these boards (kept meanwhile, while the file loads, or if it
// cannot be read).
//
// The files are built on the game's own board: nose towards +z, metres, the
// deck's top 7 cm above the origin, the rotors at z = ±0.7 — so they go in as
// they are. Their animations: the rotors spinning (Rotors_Spin), the thrust
// plumes and the cores pulsing, the rings breathing (Infinity), the DRS flap
// and the front scanner (Hyperion).
import * as THREE from 'three';
import { newYearLook } from './NewYearModel';
import { addGrimeFilm, type GrimeUniforms } from './GrimeFilm';

export const PREMIUM_FILES: Record<number, string> = {
  11: 'models/tenza-titan-godmode-genesis.glb',
  12: 'models/tenza-ultimate-godmode-infinity.glb',
  13: 'models/tenza-apex-hyperion-100k.glb',
};
export const isPremiumBoard = (id: number) => id in PREMIUM_FILES;
/** The light each board casts under it. */
const GLOW: Record<number, number> = { 11: 0xffa640, 12: 0x3fe6ff, 13: 0xff7a2a };

type Loaded = { scene: THREE.Group; clips: THREE.AnimationClip[] } | null;
const isGlb = (b: ArrayBuffer) => b.byteLength > 12 && new Uint32Array(b, 0, 1)[0] === 0x46546c67;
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
const loading = new Map<number, Promise<Loaded>>();
/** A board's model, loaded once (null if the file is missing or cannot be read). */
export function loadPremiumBoard(id: number): Promise<Loaded> {
  const file = PREMIUM_FILES[id];
  if (!file) return Promise.resolve(null);
  let p = loading.get(id);
  if (p) return p;
  p = (async (): Promise<Loaded> => {
    if (typeof document === 'undefined') return null;
    try {
      let buf = await readGlb(new URL(file, document.baseURI).href);
      // (where .glb files are not served — the online preview — the same bytes as a script)
      if (!buf) {
        try {
          const m = await import(/* @vite-ignore */ new URL(`${file}.js`, document.baseURI).href) as { default: string };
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
  loading.set(id, p);
  return p;
}

/** A physical material as a plain standard one (light qualities). */
function plain(m: THREE.Material): THREE.Material {
  const p = m as THREE.MeshPhysicalMaterial;
  if (!p.isMeshPhysicalMaterial) return m;
  return new THREE.MeshStandardMaterial({
    name: p.name, color: p.color, map: p.map, normalMap: p.normalMap, normalScale: p.normalScale,
    roughness: p.roughness, roughnessMap: p.roughnessMap, metalness: p.metalness, metalnessMap: p.metalnessMap,
    emissive: p.emissive, emissiveMap: p.emissiveMap, emissiveIntensity: p.emissiveIntensity,
    transparent: p.transparent, opacity: p.opacity, side: p.side, alphaTest: p.alphaTest, depthWrite: p.depthWrite,
  });
}

/**
 * How bright a lit material is drawn: the files' strengths (2 to 9) are for
 * Blender's renders with bloom; here the LEDs are drawn in their own colour
 * (not tone mapped) at about 1.2–1.8, the deck's lit pattern softer.
 */
function litLevel(name: string, strength: number): number {
  if (/Plateau/.test(name)) return 0.9;
  if (/Panache|Anneau/.test(name)) return Math.min(1.6, 0.6 + strength * 0.25);
  return Math.min(1.9, 0.7 + strength * 0.16);
}

export interface PremiumMotion {
  dt: number;
  /** Forward speed (m/s), the board's top-speed ratio, power, boost. */
  speed: number;
  speedRatio: number;
  powered: boolean;
  boost: boolean;
}

/** One of the three top boards (the rider's, a shop display, another player's). */
export class PremiumBoard {
  readonly group = new THREE.Group();
  readonly glow = new THREE.Color();
  private readonly base: THREE.Color;
  private mixer: THREE.AnimationMixer;
  private rotors: THREE.AnimationAction | null = null;
  private loops: THREE.AnimationAction[] = [];
  private lit: { m: THREE.MeshStandardMaterial; base: number; plume: boolean; opacity: number }[] = [];
  /** The rings (Infinity, Hyperion): shown while the board is on, as the old wings were. */
  private wings: THREE.Object3D | null;
  /** The thrust plumes: shown while it moves or boosts. */
  private plumes: THREE.Object3D[] = [];
  private level = 0;
  private time = 0;
  /** The deck's insert (its pattern can be replaced by a motif), its own look kept. */
  private plates: { m: THREE.MeshStandardMaterial; map: THREE.Texture | null; emissiveMap: THREE.Texture | null; emissive: THREE.Color }[] = [];
  private motif: THREE.Texture | null = null;

  constructor(readonly id: number, src: NonNullable<Loaded>, shadows: boolean, grime?: GrimeUniforms) {
    const model = src.scene.clone(true);
    const lite = newYearLook.lite;
    const own = new Map<THREE.Material, THREE.Material>();
    model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = shadows && !lite;
      mesh.receiveShadow = shadows && !lite;
      const m0 = mesh.material as THREE.Material;
      let c = own.get(m0);
      if (!c) {
        // (each board gets its own materials: each lights up on its own)
        c = lite ? plain(m0) : m0.clone();
        const s = c as THREE.MeshStandardMaterial;
        const strength = s.emissive ? s.emissiveIntensity : 0;
        if (s.emissive && (s.emissive.r + s.emissive.g + s.emissive.b) > 0 && strength > 0) {
          const plate = /Plateau/.test(s.name);
          if (!plate) s.toneMapped = false;
          this.lit.push({ m: s, base: litLevel(s.name, strength), plume: /Panache|Anneau/.test(s.name), opacity: s.opacity });
        }
        // (three's anisotropic reflections wash small chrome parts out white)
        if ((s as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) (s as THREE.MeshPhysicalMaterial).anisotropy = 0;
        if (/Plateau_(Carbone|Degrade)/.test(s.name)) this.plates.push({ m: s, map: s.map, emissiveMap: s.emissiveMap, emissive: s.emissive.clone() });
        // (the dirt and the snow on its surfaces; not on the see-through plumes and rings)
        if (grime && !s.transparent) addGrimeFilm(s, grime);
        own.set(m0, c);
      }
      mesh.material = c;
      if (/^Panache/.test(mesh.name)) this.plumes.push(mesh);
    });
    this.wings = model.getObjectByName('wings') ?? null;
    this.group.add(model);
    this.mixer = new THREE.AnimationMixer(model);
    for (const clip of src.clips) {
      const a = this.mixer.clipAction(clip);
      a.setLoop(THREE.LoopRepeat, Infinity);
      a.play();
      if (clip.name === 'Rotors_Spin') this.rotors = a;
      else this.loops.push(a);
    }
    this.base = new THREE.Color(GLOW[id] ?? 0xffffff);
  }

  /**
   * A motif on the deck's insert (the shop's patterns), or null for the
   * board's own look. The texture is the code-built deck's (drawn for
   * three's default flipY): a copy is used, flipped for the glTF's UVs.
   */
  setMotif(tex: THREE.Texture | null) {
    if (this.motif && this.motif.source !== tex?.source) {
      this.motif.dispose();
      this.motif = null;
    }
    if (tex && !this.motif) {
      this.motif = tex.clone();
      this.motif.flipY = false;
      this.motif.colorSpace = THREE.SRGBColorSpace;
      this.motif.wrapS = this.motif.wrapT = THREE.RepeatWrapping;
      this.motif.needsUpdate = true;
    }
    for (const p of this.plates) {
      const want = this.motif ?? p.map;
      if (p.m.map === want) continue;
      p.m.map = want;
      // (the motif's light lines glow a little, as the designer's gold lines do)
      p.m.emissiveMap = this.motif ? this.motif : p.emissiveMap;
      if (this.motif) p.m.emissive.setRGB(0.55, 0.55, 0.55);
      else p.m.emissive.copy(p.emissive);
      p.m.needsUpdate = true;
    }
  }
  /** The animated motif (plasma) scrolling along the deck. */
  scrollMotif(y: number) {
    if (this.motif) this.motif.offset.y = y;
  }

  update(m: PremiumMotion) {
    const dt = Math.min(0.05, Math.max(0, m.dt));
    this.time += dt;
    this.level += ((m.powered ? 1 : 0) - this.level) * Math.min(1, dt * (m.powered ? 2.4 : 6));
    const on = this.level > 0.02;
    // the rotors: idling when on, faster with the speed and the boost; still when off
    if (this.rotors) this.rotors.timeScale = this.level * (0.6 + Math.min(1, Math.abs(m.speedRatio)) * 2.2 + (m.boost ? 1.2 : 0));
    for (const a of this.loops) a.timeScale = on ? 1 : 0;
    const breathe = 0.88 + 0.12 * Math.sin(this.time * 2.3);
    for (const l of this.lit) {
      l.m.emissiveIntensity = l.base * this.level * breathe * (m.boost ? 1.6 : 1);
      if (l.plume) l.m.opacity = l.opacity * this.level;
    }
    if (this.wings) this.wings.visible = on;
    const thrust = m.powered && (m.boost || Math.abs(m.speedRatio) > 0.04 || Math.abs(m.speed) > 0.5);
    for (const p of this.plumes) p.visible = thrust || (on && this.level > 0.5);
    this.glow.copy(this.base).multiplyScalar(this.level * (m.boost ? 1.6 : 1));
    this.mixer.update(dt);
  }
}
