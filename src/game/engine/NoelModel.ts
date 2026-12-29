// TENZA NOËL 2026 in 3D: the designer's model (public/models/tenza-noel-2026.glb,
// built in Blender by build_tenza_noel_2026.py; its "TM" textures — engraved
// snowflakes and Christmas motifs — embedded at 2K). Full size (1.80 × 0.60 m),
// nose towards +z, the deck's top 7 cm above its origin as on every board.
//
// - the two lift fans (Turbine_Avant / Turbine_Arriere_Pivot) turn in a loop
//   at the board's fan speed (BoardMesh.fanSpeed: the fans' sound follows it);
// - the LED garland (one material per colour: LED_Emissif_Rouge / Vert / Or /
//   Bleu, kept separate so they can blink) and the neon underneath are lit
//   with the board, drawn in their own colour (not tone mapped);
// - the Christmas motifs (setting "Motifs de Noël"): Complets (the textures),
//   Légers (every other snowflake taken out by a mask, the gold kept), Sans
//   motifs (the plain lacquer). Switching never reloads a texture: the masks
//   are read once and the change is a shader uniform or the maps put back;
// - on the high qualities the red hull's colour and engraving are read again
//   in 4K (once, shared by every NOËL board) and swapped in.
import * as THREE from 'three';
import { newYearLook } from './NewYearModel';
import { NOEL_LACQUER, type NoelMotifs } from '../../data/noel';

const FILE = 'models/tenza-noel-2026.glb';
const HD = { albedo: 'models/noel/noel_red_albedo_4k.webp', normal: 'models/noel/noel_red_normal_4k.webp' };
const MASKS = { red: 'models/noel/noel_red_lightmask.png', green: 'models/noel/noel_green_lightmask.png' };
const RED = 'Laque_Rouge_Profond';
const GREEN = 'Laque_Vert_Sapin';
/** The lit materials and their level in the game (the file's strengths, 9–13, are for Blender's bloom). */
const LIT: Record<string, number> = {
  LED_Emissif_Rouge: 2.2, LED_Emissif_Vert: 2.0, LED_Emissif_Or: 2.0, LED_Emissif_Bleu: 2.4, Neon_Dessous_Emissif: 1.6,
};
/** Height of the deck's top in the file (m): put 7 cm above the board's origin. */
const DECK_TOP = 0.066;

/** Drawing quality for the NOËL board: 4K hull textures on the high qualities. */
export const noelLook = { hd: false };

type Loaded = { scene: THREE.Group } | null;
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
let loading: Promise<Loaded> | null = null;
/** The model, loaded once (null if the file is missing or cannot be read). */
export function loadNoel(): Promise<Loaded> {
  if (loading) return loading;
  loading = (async (): Promise<Loaded> => {
    if (typeof document === 'undefined') return null;
    try {
      let buf = await readGlb(new URL(FILE, document.baseURI).href);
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
      return { scene: gltf.scene };
    } catch {
      return null;
    }
  })();
  return loading;
}

/** A texture of the model's folder, read once (glTF orientation: not flipped). */
const texCache = new Map<string, Promise<THREE.Texture | null>>();
function modelTexture(path: string, srgb: boolean): Promise<THREE.Texture | null> {
  let p = texCache.get(path);
  if (!p) {
    p = new Promise((resolve) => {
      if (typeof document === 'undefined') return resolve(null);
      new THREE.TextureLoader().load(new URL(path, document.baseURI).href, (t) => {
        t.flipY = false;
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.anisotropy = 8;
        t.needsUpdate = true;
        resolve(t);
      }, undefined, () => resolve(null));
    });
    texCache.set(path, p);
  }
  return p;
}

const srgbToLinear = (c: number) => new THREE.Color().setRGB(c / 255, c / 255, c / 255, THREE.SRGBColorSpace).r;

/** One lacquer material (red hull, green panels) and its three looks. */
class Lacquer {
  private maps: Pick<THREE.MeshStandardMaterial, 'map' | 'normalMap' | 'roughnessMap' | 'metalnessMap'>;
  private color: THREE.Color;
  private rough: number;
  private metal: number;
  readonly uniforms = { uLight: { value: 0 }, uMask: { value: null as THREE.Texture | null }, uBase: { value: new THREE.Color() }, uBaseRough: { value: 0.1 } };
  private mode: NoelMotifs = 'full';

  constructor(readonly m: THREE.MeshStandardMaterial, side: 'red' | 'green') {
    this.maps = { map: m.map, normalMap: m.normalMap, roughnessMap: m.roughnessMap, metalnessMap: m.metalnessMap };
    this.color = m.color.clone();
    this.rough = m.roughness;
    this.metal = m.metalness;
    const L = NOEL_LACQUER[side];
    this.uniforms.uBase.value.setRGB(srgbToLinear(L.color[0]), srgbToLinear(L.color[1]), srgbToLinear(L.color[2]));
    this.uniforms.uBaseRough.value = L.rough / 255;
    // "Légers": where the mask is set (the snowflakes taken out), the plain lacquer
    const u = this.uniforms;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uLight;\nuniform sampler2D uMask;\nuniform vec3 uBase;\nuniform float uBaseRough;')
        .replace('#include <map_fragment>', `#include <map_fragment>
  float noelOff = 0.0;
  #ifdef USE_MAP
    noelOff = uLight * smoothstep(0.25, 0.75, texture2D(uMask, vMapUv).r);
    diffuseColor.rgb = mix(diffuseColor.rgb, uBase, noelOff);
  #endif`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, uBaseRough, noelOff);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.0, noelOff);')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, noelOff));');
    };
    m.customProgramCacheKey = () => 'noel-lacquer';
    void modelTexture(MASKS[side], false).then((t) => {
      u.uMask.value = t;
      if (this.mode === 'light') u.uLight.value = t ? 1 : 0;
    });
  }

  /** The 4K colour and engraving (the red hull, high qualities). */
  setHd(albedo: THREE.Texture, normal: THREE.Texture) {
    this.maps.map = albedo;
    this.maps.normalMap = normal;
    if (this.mode !== 'none') {
      this.m.map = albedo;
      this.m.normalMap = normal;
      this.m.needsUpdate = true;
    }
  }

  set(mode: NoelMotifs) {
    if (mode === this.mode) return;
    const wasPlain = this.mode === 'none';
    this.mode = mode;
    if (mode === 'none') {
      // the plain lacquer: no maps, its own colour and gloss
      Object.assign(this.m, { map: null, normalMap: null, roughnessMap: null, metalnessMap: null });
      this.m.color.copy(this.uniforms.uBase.value);
      this.m.roughness = this.uniforms.uBaseRough.value;
      this.m.metalness = 0;
      this.m.needsUpdate = true;
    } else if (wasPlain) {
      Object.assign(this.m, this.maps);
      this.m.color.copy(this.color);
      this.m.roughness = this.rough;
      this.m.metalness = this.metal;
      this.m.needsUpdate = true;
    }
    this.uniforms.uLight.value = mode === 'light' && this.uniforms.uMask.value ? 1 : 0;
  }
}

export interface NoelMotion {
  dt: number;
  time: number;
  /** The fans' speed (rad/s): the board's, shared with their sound. */
  fanRate: number;
  powered: boolean;
  boost: boolean;
  motifs: NoelMotifs;
}

let hdTextures: Promise<[THREE.Texture | null, THREE.Texture | null]> | null = null;

/** One TENZA NOËL 2026 (the rider's, a shop display, another player's). */
export class NoelBoard {
  readonly group = new THREE.Group();
  /** The light it casts under it (the garland's colours, turning slowly). */
  readonly glow = new THREE.Color();
  private lacquers: Lacquer[] = [];
  private lit: { m: THREE.MeshStandardMaterial; base: number; led: boolean; phase: number }[] = [];
  private fans: { o: THREE.Object3D; base: THREE.Quaternion; dir: number }[] = [];
  private spin = 0;
  private level = 0;
  private q = new THREE.Quaternion();

  constructor(src: NonNullable<Loaded>, shadows: boolean) {
    const model = src.scene.clone(true);
    const lite = newYearLook.lite;
    const own = new Map<THREE.Material, THREE.MeshStandardMaterial>();
    let k = 0;
    model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = shadows && !lite;
      mesh.receiveShadow = shadows && !lite;
      const swap = (m0: THREE.Material): THREE.Material => {
        let c = own.get(m0);
        if (!c) {
          // (each board its own materials: its lights, its motifs and its dirt are its own)
          c = (m0 as THREE.MeshStandardMaterial).clone();
          if (lite && (c as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) {
            const p = c as THREE.MeshPhysicalMaterial;
            p.clearcoat = 0;
            p.sheen = 0;
          }
          own.set(m0, c);
          if (c.name === RED || c.name === GREEN) this.lacquers.push(new Lacquer(c, c.name === RED ? 'red' : 'green'));
          if (c.name in LIT) {
            c.toneMapped = false;
            this.lit.push({ m: c, base: LIT[c.name], led: c.name.startsWith('LED_'), phase: k++ * 1.7 });
          }
        }
        return c;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
    });
    for (const [name, dir] of [['Turbine_Avant_Pivot', 1], ['Turbine_Arriere_Pivot', -1]] as const) {
      const o = model.getObjectByName(name);
      if (o) {
        this.fans.push({ o, base: o.quaternion.clone(), dir });
        o.userData.turns = true; // (nothing is screwed on it: BoardGear)
      }
    }
    model.position.y = 0.07 - DECK_TOP;
    this.group.add(model);
    if (noelLook.hd) {
      hdTextures ??= Promise.all([modelTexture(HD.albedo, true), modelTexture(HD.normal, false)]);
      void hdTextures.then(([a, n]) => {
        if (!a || !n) return;
        for (const l of this.lacquers) if (l.m.name === RED) l.setHd(a, n);
      });
    }
  }

  update(m: NoelMotion) {
    const dt = Math.min(0.05, Math.max(0, m.dt));
    for (const l of this.lacquers) l.set(m.motifs);
    // the fans: turning in a loop, front and back the other way round
    this.spin += m.fanRate * dt;
    for (const f of this.fans) f.o.quaternion.copy(f.base).multiply(this.q.setFromAxisAngle(_Y, this.spin * f.dir));
    // the garland and the neon come on with the board (a soft twinkle, brighter with the boost)
    this.level += ((m.powered ? 1 : 0) - this.level) * Math.min(1, dt * (m.powered ? 2.5 : 6));
    for (const l of this.lit) {
      const twinkle = l.led ? 0.85 + 0.15 * Math.sin(m.time * 2.4 + l.phase) : 1;
      l.m.emissiveIntensity = l.base * this.level * twinkle * (m.boost ? 1.4 : 1);
    }
    // the light under it: red, green, gold and blue in turn
    const h = (m.time * 0.08) % 1;
    this.glow.setHSL(h, 0.85, 0.55).multiplyScalar(this.level);
  }
}
const _Y = new THREE.Vector3(0, 1, 0);
