// Yaoundé in 3D, tile by tile (500 m) round the player: relief, streets, buildings,
// walls, trees, lamps, wires. Near tiles in full, the ones behind them lighter
// (LOD 1), then the satellite picture on the relief alone. Tiles are made a few
// milliseconds a frame and thrown away once far; only the near ones are solid.
import type { XZ } from '../../data/airports';
import { YDE_STORE_H, ydeStoreCorners, type YdeStore } from '../../data/yaoundeStores';
import type { TownHospital } from '../../data/yaoundePlaces';
import { hospitalSigns } from './HospitalSigns';
import { STALL_PAINT, STALL_R, stallGeometries, stallsIn, type Stall } from './YaoundeStalls';
import * as THREE from 'three';
import { YAOUNDE } from '../../data/yaounde';
import { Y_NET, Y_ONEWAY, Y_PAVED, type OpenCity } from '../../data/openCity';
import type { ColliderGroup, CollisionWorld } from '../engine/CollisionSystem';

/** The squares of the town's materials (scripts/yaounde/textures.py): the same for every town. */
const TEX_DIR = 'worlds/yaounde/';

/** What makes one town drawn this way different from another: its data, its airport, its shops, its sea. */
export interface CityKit {
  /** Names of its meshes and its shaders. */
  name: 'yaounde' | 'dakar';
  city: OpenCity;
  /** The middle of its airport's terminal (drawn apart: AirportBuilder) and its doors. */
  air: XZ;
  door: XZ;
  /** Its TENZA Stores (their walls one bumps into; their look: `storesView`). */
  stores: YdeStore[];
  storesView?: (shadows: boolean) => THREE.Object3D;
  /** Its hospitals, once it is read (a sign at each desk). */
  hospitals?: () => TownHospital[];
  /** Where nearly all the ground between the buildings is paved (local metres from its origin, radii). */
  centre: [number, number, number, number];
  /** The water's surface where the ocean is (m), if it has one. */
  sea?: number;
}

/**
 * The town being drawn (set by each Yaounde before it draws: drawing is never
 * spread over two towns at once, every helper below runs within one call).
 */
let TOWN: OpenCity = YAOUNDE;
const ground = (x: number, z: number) => TOWN.groundHeight(x, z);

/**
 * A file of the town. Where .bin files are not served (the online preview),
 * the same bytes as a script beside it: `<name>.js`, export default '<base64>'.
 */
async function readFile(DIR: string, name: string): Promise<ArrayBuffer> {
  const r = await fetch(DIR + name).catch(() => null);
  if (r?.ok && !(r.headers.get('content-type') ?? '').includes('text/html')) return r.arrayBuffer();
  try {
    const m = await import(/* @vite-ignore */ new URL(`${DIR}${name}.js`, document.baseURI).href) as { default: string };
    const bin = atob(m.default), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8.buffer;
  } catch {
    throw new Error(`${name}: ${r?.status ?? 'network'}`);
  }
}
const TILE = 500;
/** Squares of tex.webp (scripts/yaounde/textures.py). GLOW: a lamp, lit at night. */
const L = { asphalt: 0, earth: 1, paving: 2, grass: 3, sheet: 4, rust: 5, profile: 6, slab: 7, plaster: 8, block: 9, window: 10, door: 11, shop: 12, flat: 13, office: 14, stained: 15, glow: 20 };

/** What a quality draws: metres of full detail, of light detail, of solid tiles; how many of the trees; lamps' wires and pools of light. */
export interface YaoundeDetail { full: number; light: number; trees: number; wires: boolean; pools: boolean; texture: 256 | 512; walls: boolean; grass: boolean }
export const YAOUNDE_DETAIL: Record<string, YaoundeDetail> = {
  mobile: { full: 70, light: 260, trees: 0.3, wires: false, pools: false, texture: 256, walls: true, grass: false },
  light: { full: 110, light: 380, trees: 0.45, wires: false, pools: true, texture: 256, walls: true, grass: false },
  standard: { full: 220, light: 650, trees: 0.8, wires: true, pools: true, texture: 512, walls: true, grass: true },
  high: { full: 330, light: 950, trees: 1, wires: true, pools: true, texture: 512, walls: true, grass: true },
  ultra: { full: 480, light: 1300, trees: 1, wires: true, pools: true, texture: 512, walls: true, grass: true },
};
const SOLID = 130;

type RGB = readonly [number, number, number];
const hex = (c: number): RGB => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
const PLASTERS = [0xfff6e0, 0xffffff, 0xf3d9a0, 0xe8c98a, 0xcfe3ee, 0xf2c9b0, 0xd3e6cf, 0xe2ddd2, 0xd9b98c, 0xf7ecc2].map(hex);
const SHOPS = [0xffe27a, 0xffb877, 0xa9d3f5, 0xffa79a, 0xb8e0b0, 0xffffff, 0xfff0c8].map(hex);
const BLOCKS = [0xffffff, 0xeae0d2, 0xd8cfc4].map(hex);
const ROOFS = [0xffffff, 0xffffff, 0xb4473a, 0x4f86bd, 0xffffff, 0x4d8a5b].map(hex);
const WHITE: RGB = [255, 255, 255], WOOD = hex(0x6b5544), STEEL = hex(0x8d949a), LAMP = hex(0xffe2ae);

/** One growing set of vertices, reused from tile to tile. */
class Mesher {
  n = 0;
  ni = 0;
  private pos = new Float32Array(60000);
  private nor = new Int8Array(80000);
  private uv = new Float32Array(40000);
  private tint = new Uint8Array(80000);
  private idx = new Uint32Array(60000);
  reset() {
    this.n = this.ni = 0;
  }
  private room(v: number, i: number) {
    const up = <T extends Float32Array | Int8Array | Uint8Array | Uint32Array>(a: T, len: number): T => {
      if (a.length >= len) return a;
      const b = new (a.constructor as new (n: number) => T)(Math.ceil(len * 1.6));
      b.set(a as never);
      return b;
    };
    this.pos = up(this.pos, (this.n + v) * 3);
    this.nor = up(this.nor, (this.n + v) * 4);
    this.uv = up(this.uv, (this.n + v) * 2);
    this.tint = up(this.tint, (this.n + v) * 4);
    this.idx = up(this.idx, this.ni + i);
  }
  v(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, w: number, c: RGB, layer: number): number {
    if ((this.n + 1) * 4 > this.nor.length || (this.n + 1) * 3 > this.pos.length) this.room(1, 0);
    const i = this.n++;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.nor[i * 4] = nx * 127;
    this.nor[i * 4 + 1] = ny * 127;
    this.nor[i * 4 + 2] = nz * 127;
    this.uv[i * 2] = u;
    this.uv[i * 2 + 1] = w;
    this.tint[i * 4] = c[0];
    this.tint[i * 4 + 1] = c[1];
    this.tint[i * 4 + 2] = c[2];
    this.tint[i * 4 + 3] = layer;
    return i;
  }
  tri(a: number, b: number, c: number) {
    if (this.ni + 3 > this.idx.length) this.room(0, 3);
    this.idx[this.ni++] = a;
    this.idx[this.ni++] = b;
    this.idx[this.ni++] = c;
  }
  /** An upright wall from (x0, z0) to (x1, z1), seen from its right-hand side (walking from 0 to 1, the outside of a shape wound the way the data is). */
  wall(x0: number, z0: number, x1: number, z1: number, ya0: number, ya1: number, yb: number, u: number, v0: number, v1: number, c: RGB, layer: number, u0 = 0) {
    const dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz) || 1, nx = dz / l, nz = -dx / l;
    const a = this.v(x1, ya1, z1, nx, 0, nz, u0 + u, -v0, c, layer), b = this.v(x0, ya0, z0, nx, 0, nz, u0, -v0, c, layer);
    const d = this.v(x0, yb, z0, nx, 0, nz, u0, -v1, c, layer), e = this.v(x1, yb, z1, nx, 0, nz, u0 + u, -v1, c, layer);
    this.tri(a, b, d);
    this.tri(a, d, e);
  }
  /** A square post, or an arm: a box without its ends. */
  post(x: number, y0: number, z: number, y1: number, r: number, c: RGB, layer: number) {
    this.wall(x - r, z - r, x + r, z - r, y0, y0, y1, 0.1, 0, 1, c, layer);
    this.wall(x + r, z - r, x + r, z + r, y0, y0, y1, 0.1, 0, 1, c, layer);
    this.wall(x + r, z + r, x - r, z + r, y0, y0, y1, 0.1, 0, 1, c, layer);
    this.wall(x - r, z + r, x - r, z - r, y0, y0, y1, 0.1, 0, 1, c, layer);
  }
  geometry(): THREE.BufferGeometry | null {
    if (!this.ni) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, this.n * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor.slice(0, this.n * 4), 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv.slice(0, this.n * 2), 2));
    g.setAttribute('aTint', new THREE.BufferAttribute(this.tint.slice(0, this.n * 4), 4, true));
    g.setIndex(new THREE.BufferAttribute(this.n < 65536 ? new Uint16Array(this.idx.subarray(0, this.ni)) : this.idx.slice(0, this.ni), 1));
    g.computeBoundingSphere();
    return g;
  }
}

/** What a square of the packs holds, read once. */
interface TileData { x: number; z: number; view: DataView; at: number; count: number; bytes: number; props: [number, number, number, number] }

interface Tile {
  id: number;
  tx: number;
  tz: number;
  /** World position of its middle. */
  x: number;
  z: number;
  lod: 0 | 1;
  group: THREE.Group;
  geos: THREE.BufferGeometry[];
  inst: THREE.InstancedMesh[];
  heads: THREE.Vector3[];
  tris: number;
}

export class Yaounde {
  readonly group = new THREE.Group();
  /** Reading the town's files: 0 … 1; an error: the files did not come. */
  state: 'off' | 'loading' | 'ready' | 'error' = 'off';
  detail: YaoundeDetail;
  private tiles = new Map<number, Tile>();
  private solid = new Map<number, ColliderGroup>();
  private packs = new Map<string, DataView | 'loading' | 'none'>();
  private job: { id: number; lod: 0 | 1; run: Generator<void, Tile | null> } | null = null;
  private uniforms = { uTex: { value: null as THREE.DataArrayTexture | null }, uNight: { value: 0 }, uWet: { value: 0 }, uSat: { value: null as THREE.Texture | null }, uHole: { value: new THREE.Vector4(0, 0, 0, 0) } };
  private mats!: { build: THREE.Material; earth: THREE.Material; road: THREE.Material; marks: THREE.Material; land: THREE.Material; far: THREE.Material; tree: THREE.Material; wire: THREE.Material; water: THREE.Material };
  private treeGeo!: { mango: THREE.BufferGeometry[]; palm: THREE.BufferGeometry[] };
  private m = new Mesher();
  private loading: Promise<void> | null = null;
  /** The lamps of the tiles in full detail, for the lights that move to the nearest ones; `version` changes with them. */
  lightHeads: THREE.Vector3[] = [];
  version = 0;
  private lampsOf = new Map<number, THREE.Vector3[]>();
  /** Milliseconds a frame for making tiles. */
  budget = 5;
  shadows: boolean;

  /** The town's data and its look. */
  readonly c: OpenCity;
  private dir: string;
  private nx: number;
  private nz: number;
  constructor(scene: THREE.Scene, private collisions: CollisionWorld, opts: { shadows: boolean; quality: string; lightPoolMaterial?: THREE.Material }, private k: CityKit) {
    this.c = k.city;
    this.dir = `worlds/${k.city.dir}/`;
    this.nx = Math.ceil((k.city.box.x1 - k.city.box.x0) / TILE);
    this.nz = Math.ceil((k.city.box.z1 - k.city.box.z0) / TILE);
    this.group.name = k.name;
    this.group.visible = false;
    this.group.position.set(0, 0, 0);
    this.shadows = opts.shadows;
    this.pool = opts.lightPoolMaterial;
    this.detail = YAOUNDE_DETAIL[opts.quality] ?? YAOUNDE_DETAIL.standard;
    scene.add(this.group);
  }
  private pool?: THREE.Material;

  setQuality(mode: string, shadows: boolean) {
    const d = YAOUNDE_DETAIL[mode] ?? YAOUNDE_DETAIL.standard;
    if (d === this.detail && shadows === this.shadows) return;
    const tex = d.texture !== this.detail.texture;
    this.detail = d;
    this.shadows = shadows;
    for (const t of [...this.tiles.values()]) this.drop(t);
    this.job = null;
    if (tex && this.state === 'ready') void this.textures();
  }

  /** Reads the town (once); the player waits for it before arriving. */
  load(): Promise<void> {
    if (this.state === 'ready') return Promise.resolve();
    if (this.loading) return this.loading;
    this.state = 'loading';
    this.loading = (async () => {
      try {
        await Promise.all([this.c.load((n) => readFile(this.dir, n)), this.textures()]);
        TOWN = this.c;
        this.materials();
        this.farLand();
        this.waters();
        if (this.k.sea !== undefined) this.sea(this.k.sea);
        if (this.k.storesView) this.group.add(this.k.storesView(this.shadows));
        if (this.k.hospitals) this.group.add(hospitalSigns(this.k.hospitals(), ground, this.k.name));
        this.state = 'ready';
      } catch (e) {
        console.error(`[${this.k.name}]`, e);
        this.state = 'error';
        this.loading = null;
        throw e;
      }
    })();
    return this.loading;
  }

  private async textures() {
    const pic = async (f: string) => {
      const im = new Image();
      im.src = f;
      await im.decode();
      return im;
    };
    const [sheet, sat] = await Promise.all([pic(TEX_DIR + 'tex.webp'), pic(this.dir + 'ground.webp')]);
    const s = this.detail.texture;
    const cv = document.createElement('canvas');
    cv.width = cv.height = s;
    const cx = cv.getContext('2d', { willReadFrequently: true })!;
    const data = new Uint8Array(s * s * 4 * 16);
    const q = sheet.width / 4;
    for (let i = 0; i < 16; i++) {
      cx.clearRect(0, 0, s, s);
      cx.drawImage(sheet, (i % 4) * q, Math.floor(i / 4) * q, q, q, 0, 0, s, s);
      data.set(cx.getImageData(0, 0, s, s).data, i * s * s * 4);
    }
    const t = new THREE.DataArrayTexture(data, s, s, 16);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = s > 256 ? 8 : 2;
    t.needsUpdate = true;
    this.uniforms.uTex.value?.dispose();
    this.uniforms.uTex.value = t;
    if (!this.uniforms.uSat.value) {
      const g = new THREE.Texture(sat);
      g.colorSpace = THREE.SRGBColorSpace;
      g.flipY = false;
      g.anisotropy = 4;
      g.needsUpdate = true;
      this.uniforms.uSat.value = g;
    }
  }

  private materials() {
    const U = this.uniforms;
    const make = (offset: number, kind: 'build' | 'ground') => {
      const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, side: kind === 'build' ? THREE.DoubleSide : THREE.FrontSide });
      if (offset) Object.assign(mat, { polygonOffset: true, polygonOffsetFactor: -offset, polygonOffsetUnits: -offset * 6 });
      mat.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, { uTex: U.uTex, uNight: U.uNight, uWet: U.uWet });
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nattribute vec4 aTint;\nvarying vec2 vYuv;\nvarying vec3 vYt;\nvarying float vYl;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vYuv = uv;\n  vYt = pow(aTint.rgb, vec3(2.2));\n  vYl = floor(aTint.a * 255.0 + 0.5);');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', `#include <common>
precision highp sampler2DArray;
uniform sampler2DArray uTex;
uniform float uNight, uWet;
varying vec2 vYuv;
varying vec3 vYt;
varying float vYl;
float yHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }`)
          .replace('#include <map_fragment>', `
  float yGlow = step(15.5, vYl);
  vec4 yT = yGlow > 0.5 ? vec4(1.0) : texture(uTex, vec3(vYuv, floor(vYl + 0.5)));
  float yGlass = smoothstep(0.85, 0.6, yT.a);
  diffuseColor.rgb = yT.rgb * mix(vYt, vec3(1.0), yGlass);
  diffuseColor.rgb *= 1.0 - ${kind === 'ground' ? '0.38' : '0.15'} * uWet;`)
          .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness;
  roughnessFactor = mix(roughnessFactor, 0.12, yGlass);
  ${kind === 'ground' ? 'roughnessFactor = mix(roughnessFactor, 0.3, uWet);' : 'if (vYl > 3.5 && vYl < 6.5) roughnessFactor = 0.55;'}`)
          .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  if (uNight > 0.01) {
    float lit = step(0.52, yHash(vec3(floor(vYuv), vYl) + floor(vYt * 40.0)));
    totalEmissiveRadiance += vec3(1.0, 0.72, 0.4) * yGlass * lit * uNight * (vYl > 11.5 && vYl < 12.5 ? 1.1 : 0.7);
    totalEmissiveRadiance += vYt * yGlow * uNight * 2.4;
  }`);
      };
      mat.customProgramCacheKey = () => `yaounde-${kind}`;
      return mat;
    };
    const land = (far: boolean) => {
      const mat = new THREE.MeshStandardMaterial({ roughness: 0.97, metalness: 0 });
      mat.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, { uTex: U.uTex, uSat: U.uSat, uWet: U.uWet, uHole: U.uHole });
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nattribute float aGreen;\nvarying vec2 vYuv;\nvarying vec2 vYs;\nvarying float vYg;\nvarying float vYd;\nvarying vec2 vYw;')
          .replace('#include <project_vertex>', `#include <project_vertex>
  vYuv = position.xz / 4.0;
  vYs = uv;
  vYg = aGreen;
  vYd = -mvPosition.z;
  vYw = (modelMatrix * vec4(position, 1.0)).xz - vec2(${this.c.origin.x.toFixed(1)}, ${this.c.origin.z.toFixed(1)});`);
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', `#include <common>
precision highp sampler2DArray;
uniform sampler2DArray uTex;
uniform sampler2D uSat;
uniform float uWet;
uniform vec4 uHole;
varying vec2 vYuv;
varying vec2 vYs;
varying float vYg;
varying float vYd;
varying vec2 vYw;
float yN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1, 0), vec2(127.1, 311.7)), dot(i + vec2(0, 1), vec2(127.1, 311.7)), dot(i + vec2(1), vec2(127.1, 311.7)))) * 437.585); return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y); }`)
          .replace('#include <map_fragment>', `
  ${far ? 'if (all(greaterThan(vYs, uHole.xy)) && all(lessThan(vYs, uHole.zw))) discard;' : ''}
  vec3 sat = texture2D(uSat, vYs).rgb;
  vec3 far = sat * vec3(0.8, 0.82, 0.78);
  ${far ? 'diffuseColor.rgb = far;' : `
  // (each soil at two sizes, one turned, mixed by large patches: its square never shows)
  float patches = smoothstep(0.3, 0.7, yN(vYw * 0.07) * 0.6 + yN(vYw * 0.21) * 0.4);
  vec2 turned = mat2(0.8, 0.6, -0.6, 0.8) * vYuv;
  vec3 e = mix(texture(uTex, vec3(vYuv, 1.0)).rgb, texture(uTex, vec3(turned * 0.37, 1.0)).rgb, patches), g = mix(texture(uTex, vec3(vYuv * 0.73, 3.0)).rgb, texture(uTex, vec3(turned * 0.31, 3.0)).rgb, patches);
  e *= 0.86 + 0.28 * yN(vYw * 0.035);
  float gl = g.g * 3.1;
  // (grass where the satellite sees green, broken up by the soil's own grain)
  float k = smoothstep(0.24, 0.5, vYg + (gl - 0.9) * 0.22);
  vec3 near = mix(e * mix(vec3(1.0), vec3(0.8, 0.86, 0.9), clamp(sat.b * 2.4, 0.0, 1.0)), vec3(0.115, 0.17, 0.05) * (0.35 + 0.85 * gl) * mix(1.25, 0.8, vYg), k);
  // (tar and concrete where it sees grey: squares, forecourts, car parks)
  float hi = max(sat.r, max(sat.g, sat.b)), lo = min(sat.r, min(sat.g, sat.b));
  float grey = smoothstep(0.42, 0.2, (hi - lo) / max(hi, 0.01)) * smoothstep(0.05, 0.12, hi) * (1.0 - k) * smoothstep(0.2, 0.55, gl * 0.5 + 0.25);
  // (round the town's centre nearly everything between the buildings is paved)
  float centre = smoothstep(${this.k.centre[3].toFixed(1)}, ${this.k.centre[2].toFixed(1)}, length(vYw - vec2(${this.k.centre[0].toFixed(1)}, ${this.k.centre[1].toFixed(1)}))) * (1.0 - k) * smoothstep(0.12, 0.3, yN(vYw * 0.045));
  vec3 slab = mix(texture(uTex, vec3(vYuv * 0.6, 7.0)).rgb * 0.95, texture(uTex, vec3(turned * 0.55, 0.0)).rgb * 1.5, smoothstep(0.45, 0.6, yN(vYw * 0.03 + 7.0)));
  near = mix(near, slab, max(grey, centre * 0.93));
  diffuseColor.rgb = mix(near, far, smoothstep(70.0, 480.0, vYd) * 0.88);`}
  diffuseColor.rgb *= 1.0 - 0.35 * uWet;`)
          .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 0.55, uWet);');
      };
      mat.customProgramCacheKey = () => `${this.k.name}-land${far}`;
      return mat;
    };
    this.mats = {
      build: make(0, 'build'), earth: make(1, 'ground'), road: make(2, 'ground'), marks: make(3, 'ground'), land: land(false), far: land(true),
      tree: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true, side: THREE.DoubleSide }),
      wire: new THREE.LineBasicMaterial({ color: 0x3a3a40, transparent: true, opacity: 0.42, depthWrite: false }),
      water: new THREE.MeshStandardMaterial({ color: 0x47533f, roughness: 0.12, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -8 }),
    };
    this.treeGeo = { mango: [mango(1), mango(0)], palm: [palm(9), palm(5)] };
  }

  /** The whole town's relief, coarse, under the satellite's picture (a hole where the tiles are). */
  private farLand() {
    const step = 100, nx = Math.round((this.c.box.x1 - this.c.box.x0) / step) + 1, nz = Math.round((this.c.box.z1 - this.c.box.z0) / step) + 1;
    const g = land(this.c.origin.x + this.c.box.x0, this.c.origin.z + this.c.box.z0, nx, nz, step, this.c.origin.x, this.c.origin.z, -1.5);
    const mesh = new THREE.Mesh(g, this.mats.far);
    mesh.position.set(this.c.origin.x, 0, this.c.origin.z);
    mesh.name = `${this.k.name}:far`;
    mesh.receiveShadow = false;
    this.group.add(mesh);
  }

  private waters() {
    const f = this.c.file()!, pos: number[] = [], idx: number[] = [];
    for (const w of f.water) {
      if (w.p.length < (w.a ? 3 : 2)) continue;
      const base = pos.length / 3;
      if (w.a) {
        const hs = w.p.map(([x, z]) => ground(this.c.origin.x + x, this.c.origin.z + z)).sort((a, b) => a - b), y = hs[Math.floor(hs.length * 0.35)] + 0.12;
        for (const [x, z] of w.p) pos.push(x, y, z);
        for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(w.p.map(([x, z]) => new THREE.Vector2(x, z)), [])) {
          const up = (w.p[b][0] - w.p[a][0]) * (w.p[c][1] - w.p[a][1]) - (w.p[b][1] - w.p[a][1]) * (w.p[c][0] - w.p[a][0]) < 0;
          idx.push(base + a, base + (up ? b : c), base + (up ? c : b));
        }
      } else {
        const p = resample(w.p.map(([x, z]) => ({ x, z })), 9);
        p.forEach((q, i) => {
          const n = normalAt(p, i), h = 2.2;
          for (const s of [-h, h]) pos.push(q.x + n.x * s, ground(this.c.origin.x + q.x + n.x * s, this.c.origin.z + q.z + n.z * s) + 0.05, q.z + n.z * s);
          if (i) idx.push(base + i * 2 - 2, base + i * 2 - 1, base + i * 2, base + i * 2 - 1, base + i * 2 + 1, base + i * 2);
        });
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, this.mats.water);
    mesh.position.set(this.c.origin.x, 0, this.c.origin.z);
    mesh.name = `${this.k.name}:water`;
    this.group.add(mesh);
  }

  /** The ocean: one sheet at its level over the cells the relief marks as sea, a little past the box. */
  private sea(level: number) {
    const r = this.c.relief();
    if (!r?.sea) return;
    const pos: number[] = [], idx: number[] = [], { nx, nz, step, x0, z0, sea } = r, H = step / 2;
    const quad = (ax: number, az: number, bx: number, bz: number) => {
      const b = pos.length / 3;
      pos.push(ax, level, az, bx, level, az, bx, level, bz, ax, level, bz);
      idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
    };
    for (let iz = 0; iz < nz; iz++) {
      // (runs of sea along a row)
      for (let ix = 0; ix < nx; ix++) {
        if (!sea[iz * nx + ix]) continue;
        let e = ix;
        while (e + 1 < nx && sea[iz * nx + e + 1]) e++;
        quad(x0 + ix * step - H - (ix === 0 ? 3000 : 0), z0 + iz * step - H - (iz === 0 ? 3000 : 0), x0 + e * step + H + (e === nx - 1 ? 3000 : 0), z0 + iz * step + H + (iz === nz - 1 ? 3000 : 0));
        ix = e;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: 0x1d5f7a, roughness: 0.18, metalness: 0.15, transparent: true, opacity: 0.93 });
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.set(this.c.origin.x, 0, this.c.origin.z);
    mesh.name = `${this.k.name}:sea`;
    mesh.receiveShadow = false;
    this.group.add(mesh);
  }

  // --- Tiles ------------------------------------------------------------------------------------------
  private pack(tx: number, tz: number): DataView | null {
    const f = this.c.file()!, id = `${Math.floor(tx / f.pack)}_${Math.floor(tz / f.pack)}`;
    const had = this.packs.get(id);
    if (had instanceof DataView) return had;
    if (had || !f.packs.includes(id)) return null;
    this.packs.set(id, 'loading');
    readFile(this.dir, `b${id}.bin`)
      .then((b) => this.packs.set(id, new DataView(b)))
      // (the network dropped: again in a while)
      .catch(() => setTimeout(() => this.packs.delete(id), 4000));
    return null;
  }
  private data(tx: number, tz: number): TileData | null {
    const view = this.pack(tx, tz);
    if (!view) return null;
    const i = (tx % 4) + (tz % 4) * 4, u = (k: number) => view.getUint32(i * 28 + k * 4, true);
    return { x: this.c.origin.x + this.c.box.x0 + TILE * (tx + 0.5), z: this.c.origin.z + this.c.box.z0 + TILE * (tz + 0.5), view, at: 16 * 28 + u(0), count: u(1), bytes: u(2), props: [u(3), u(4), u(5), u(6)] };
  }

  /** The outlines of a square's buildings, for the maps (null: not read yet, or none). */
  footprints(tx: number, tz: number): Float64Array[] | null {
    if (this.state !== 'ready' || tx < 0 || tz < 0 || tx >= this.nx || tz >= this.nz) return null;
    const D = this.data(tx, tz);
    if (!D) return null;
    const out: Float64Array[] = [];
    let at = D.at;
    for (let i = 0; i < D.count; i++) {
      const n = D.view.getUint8(at + 1), p = new Float64Array(n * 2);
      for (let q = 0; q < n * 2; q++) p[q] = (q & 1 ? D.z : D.x) + D.view.getInt16(at + 4 + q * 2, true) / 20;
      out.push(p);
      at += 4 + n * 4;
    }
    return out;
  }

  private drop(t: Tile) {
    this.tiles.delete(t.id);
    if (this.lampsOf.delete(t.id)) this.lamps();
    this.group.remove(t.group);
    for (const g of t.geos) g.dispose();
    for (const i of t.inst) i.dispose();
  }
  private lamps() {
    this.lightHeads = [...this.lampsOf.values()].flat();
    this.version++;
  }
  private unsolid(id: number) {
    const g = this.solid.get(id);
    if (g) this.collisions.removeGroup(g);
    this.solid.delete(id);
  }

  /** Solid ground for a while: everything round (x, z) that can be bumped into is there (true), or still coming. */
  ready(x: number, z: number): boolean {
    if (this.state !== 'ready') return false;
    if (!this.c.inside(x, z)) return true;
    const id = this.tileAt(x, z);
    return this.solid.has(id) && this.tiles.has(id);
  }
  private tileAt(x: number, z: number) {
    return Math.floor((x - this.c.origin.x - this.c.box.x0) / TILE) * 100 + Math.floor((z - this.c.origin.z - this.c.box.z0) / TILE);
  }

  /** Every frame: what is needed round the player is made, what is not is let go. */
  update(x: number, z: number, far: number, night: number, wet: number, budget = this.budget) {
    TOWN = this.c;
    const near = this.c.inside(x, z, 400);
    this.group.visible = near && this.state === 'ready';
    if (!near || this.state !== 'ready') {
      if (this.tiles.size && !near) {
        for (const t of [...this.tiles.values()]) this.drop(t);
        for (const id of [...this.solid.keys()]) this.unsolid(id);
        this.packs.clear();
        this.job = null;
      }
      return;
    }
    this.uniforms.uNight.value = night;
    this.uniforms.uWet.value = wet;
    const d = this.detail, reach = Math.min(d.light, Math.max(200, far));
    const dist = (tx: number, tz: number) => {
      const x0 = this.c.origin.x + this.c.box.x0 + tx * TILE, z0 = this.c.origin.z + this.c.box.z0 + tz * TILE;
      return Math.hypot(Math.max(x0 - x, 0, x - x0 - TILE), Math.max(z0 - z, 0, z - z0 - TILE));
    };
    // (the relief near is a square of tiles, its hole in the coarse one)
    const cx = Math.floor((x - this.c.origin.x - this.c.box.x0) / TILE), cz = Math.floor((z - this.c.origin.z - this.c.box.z0) / TILE);
    let want: { id: number; tx: number; tz: number; lod: 0 | 1; d: number } | null = null;
    const n = Math.ceil(reach / TILE);
    let solidNow: number | null = null;
    for (let tx = Math.max(0, cx - n); tx <= Math.min(this.nx - 1, cx + n); tx++) {
      for (let tz = Math.max(0, cz - n); tz <= Math.min(this.nz - 1, cz + n); tz++) {
        const id = tx * 100 + tz, q = dist(tx, tz);
        if (q < SOLID && !this.solid.has(id)) solidNow ??= id;
        if (q > reach) continue;
        const t = this.tiles.get(id);
        const lod: 0 | 1 = q < d.full + (t?.lod === 0 ? 60 : 0) ? 0 : 1;
        if (t?.lod === lod) continue;
        const rank = q + (t ? 150 : 0);
        if (!want || rank < want.d) want = { id, tx, tz, lod, d: rank };
      }
    }
    for (const t of [...this.tiles.values()]) if (dist(t.tx, t.tz) > reach + 120) this.drop(t);
    for (const id of [...this.solid.keys()]) if (dist(Math.floor(id / 100), id % 100) > SOLID + 80) this.unsolid(id);
    for (const id of [...this.packs.keys()]) {
      const [px, pz] = id.split('_').map(Number);
      if (this.packs.get(id) instanceof DataView && Math.max(Math.abs(px * 4 + 1.5 - cx), Math.abs(pz * 4 + 1.5 - cz)) > 9) this.packs.delete(id);
    }
    if (solidNow !== null) this.makeSolid(solidNow);
    const t0 = performance.now();
    while (performance.now() - t0 < budget) {
      if (!this.job) {
        if (!want) break;
        const data = this.data(want.tx, want.tz);
        if (!data) break;
        this.job = { id: want.id, lod: want.lod, run: this.make(want.id, want.tx, want.tz, want.lod, data) };
      }
      const r = this.job.run.next();
      if (r.done) {
        const old = this.tiles.get(this.job.id);
        if (old) this.drop(old);
        if (r.value) {
          this.tiles.set(r.value.id, r.value);
          this.group.add(r.value.group);
          this.lampsOf.set(r.value.id, r.value.heads);
          this.lamps();
          this.hole();
        }
        this.job = null;
        break;
      }
    }
  }

  /** The coarse relief is cut out where tiles are, all of them there in a rectangle. */
  private hole() {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const t of this.tiles.values()) {
      x0 = Math.min(x0, t.tx); x1 = Math.max(x1, t.tx);
      z0 = Math.min(z0, t.tz); z1 = Math.max(z1, t.tz);
    }
    let full = x0 <= x1;
    for (let a = x0; full && a <= x1; a++) for (let b = z0; b <= z1; b++) if (!this.tiles.has(a * 100 + b)) full = false;
    const w = this.c.box.x1 - this.c.box.x0, h = this.c.box.z1 - this.c.box.z0;
    if (full) this.uniforms.uHole.value.set((x0 * TILE) / w, (z0 * TILE) / h, ((x1 + 1) * TILE) / w, ((z1 + 1) * TILE) / h);
    else this.uniforms.uHole.value.set(0, 0, 0, 0);
  }

  /** Buildings, walls, trees, posts of a tile one bumps into. */
  private makeSolid(id: number) {
    TOWN = this.c;
    const D = this.data(Math.floor(id / 100), id % 100);
    if (!D) return;
    const C = this.collisions, v = D.view;
    this.solid.set(id, C.addGroup(() => {
      let at = D.at;
      for (let i = 0; i < D.count; i++) {
        const n = v.getUint8(at + 1), H = v.getUint8(at + 2) / 2, kind = v.getUint8(at) & 15;
        const pts = new Float64Array(n * 2);
        for (let q = 0; q < n * 2; q++) pts[q] = (q & 1 ? D.z : D.x) + v.getInt16(at + 4 + q * 2, true) / 20;
        at += 4 + n * 4;
        if (kind !== 6) C.addPolygon(pts, floorOf(pts) + H);
      }
      const xz = (o: number): [number, number] => [D.x + v.getInt16(o, true) / 20, D.z + v.getInt16(o + 2, true) / 20];
      for (let k = 0; k < 3; k++) {
        for (let i = 0; i < D.props[k]; i++, at += 4) {
          const [x, z] = xz(at);
          if (k === 0 && !treeDrawn(x, z, this.detail.trees)) continue;
          C.addCircle(x, z, k ? 0.16 : 0.28, ground(x, z) + 6, k ? 'pole' : 'tree');
        }
      }
      for (let i = 0; i < D.props[3]; i++) {
        const n = v.getUint8(at++);
        for (let q = 0; q + 1 < n; q++) {
          const [a, b] = xz(at + q * 4), [c, d] = xz(at + q * 4 + 4);
          C.addSegment(a, b, c, d, 0.14, Math.max(ground(a, b), ground(c, d)) + 2, 'barrier');
        }
        at += n * 4;
      }
      for (const s of this.k.stores) if (this.tileAt(s.x, s.z) === id) C.addPolygon(ydeStoreCorners(s), s.y + YDE_STORE_H);
      for (const q of this.stalls(id)) C.addCircle(q.x, q.z, STALL_R[q.kind], ground(q.x, q.z) + (q.kind === 2 ? 2.4 : 1), 'barrier');
    }));
  }

  private stallsOf = new Map<number, Stall[]>();
  private stallGeo: ReturnType<typeof stallGeometries> | null = null;
  /** The stalls of a tile (worked out once). */
  private stalls(id: number): Stall[] {
    let s = this.stallsOf.get(id);
    if (!s) {
      const tx = Math.floor(id / 100), tz = id % 100, D = this.data(tx, tz), walls = this.footprints(tx, tz);
      if (!D || !walls) return [];
      // (none against a TENZA Store or on its forecourt)
      const shops = this.k.stores.filter((q) => Math.abs(q.x - D.x) < TILE && Math.abs(q.z - D.z) < TILE).map((q) => ydeStoreCorners(q, 2.5));
      this.stallsOf.set(id, (s = stallsIn(D.x - TILE / 2, D.z - TILE / 2, TILE, [...walls, ...shops], this.c, this.k.door)));
    }
    return s;
  }
  /** Those within `r` of a point, of the tiles shown there. */
  stallsNear(x: number, z: number, r: number): Stall[] {
    const out: Stall[] = [];
    for (const id of this.solid.keys()) for (const s of this.stalls(id)) if (Math.hypot(s.x - x, s.z - z) < r) out.push(s);
    return out;
  }

  private *make(id: number, tx: number, tz: number, lod: 0 | 1, D: TileData): Generator<void, Tile | null> {
    const g = new THREE.Group();
    g.position.set(D.x, 0, D.z);
    const tile: Tile = { id, tx, tz, x: D.x, z: D.z, lod, group: g, geos: [], inst: [], heads: [], tris: 0 };
    const add = (geo: THREE.BufferGeometry | null, mat: THREE.Material, name: string, cast = false) => {
      if (!geo) return;
      const m = new THREE.Mesh(geo, mat);
      m.name = `${this.k.name}:${name}`;
      m.receiveShadow = this.shadows;
      m.castShadow = cast && this.shadows;
      m.matrixAutoUpdate = false;
      tile.geos.push(geo);
      tile.tris += (geo.index?.count ?? 0) / 3;
      g.add(m);
    };
    // the relief
    const s = lod ? 50 : 25, n = TILE / s + 1;
    add(land(D.x - TILE / 2, D.z - TILE / 2, n, n, s, D.x, D.z, 0, lod ? 14 : 5), this.mats.land, 'land');
    yield;
    const M = this.m;
    for (const layer of ['earth', 'road', 'marks'] as const) {
      if (layer === 'marks' && lod) continue;
      M.reset();
      yield* this.streets(M, D, layer, lod);
      add(M.geometry(), this.mats[layer], layer);
      yield;
    }
    M.reset();
    let at = D.at;
    const v = D.view;
    const px: number[] = [], pz: number[] = [], hs: number[] = [];
    for (let i = 0; i < D.count; i++) {
      const k = v.getUint8(at), np = v.getUint8(at + 1), H = v.getUint8(at + 2) / 2, seed = v.getUint8(at + 3);
      px.length = pz.length = hs.length = 0;
      for (let q = 0; q < np; q++) {
        px.push(v.getInt16(at + 4 + q * 4, true) / 20);
        pz.push(v.getInt16(at + 6 + q * 4, true) / 20);
        hs.push(ground(D.x + px[q], D.z + pz[q]));
      }
      at += 4 + np * 4;
      // (the airport's terminal has a look of its own: AirportBuilder)
      if (Math.hypot(D.x + px.reduce((a, b) => a + b, 0) / np - this.k.air.x, D.z + pz.reduce((a, b) => a + b, 0) / np - this.k.air.z) > 8) building(M, px, pz, hs, H, k & 15, k >> 4, seed, lod);
      if (i % 24 === 23) yield;
    }
    const xz = (o: number): [number, number] => [v.getInt16(o, true) / 20, v.getInt16(o + 2, true) / 20];
    // trees
    const trees: [number, number][] = [];
    for (let i = 0; i < D.props[0]; i++, at += 4) {
      const p = xz(at);
      if (treeDrawn(D.x + p[0], D.z + p[1], this.detail.trees * (lod ? 0.75 : 1))) trees.push(p);
    }
    const lamps: [number, number][] = [], poles: [number, number][] = [];
    for (let i = 0; i < D.props[1]; i++, at += 4) lamps.push(xz(at));
    for (let i = 0; i < D.props[2]; i++, at += 4) poles.push(xz(at));
    if (!lod) {
      for (const [x, z] of lamps) tile.heads.push(lamp(M, D, x, z));
      for (const [x, z] of poles) {
        const y = ground(D.x + x, D.z + z);
        M.post(x, y - 0.3, z, y + 8.2, 0.11, WOOD, L.slab);
        M.wall(x - 0.7, z, x + 0.7, z, y + 7.7, y + 7.7, y + 7.85, 0.2, 0, 0.1, WOOD, L.slab);
      }
      yield;
      for (let i = 0; i < D.props[3] && this.detail.walls; i++) {
        const c = v.getUint8(at++), seed = v.getUint8(at);
        const tint = seed % 3 ? BLOCKS[seed % BLOCKS.length] : PLASTERS[seed % PLASTERS.length], layer = seed % 3 ? L.block : L.plaster;
        for (let q = 0; q + 1 < c; q++) {
          const [ax, az] = xz(at + q * 4), [bx, bz] = xz(at + q * 4 + 4);
          yard(M, D, ax, az, bx, bz, tint, layer);
        }
        at += c * 4;
        if (i % 60 === 59) yield;
      }
    }
    add(M.geometry(), this.mats.build, 'buildings', !lod);
    yield;
    // trees: two kinds, each drawn in one go
    if (trees.length) {
      const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p3 = new THREE.Vector3(), s3 = new THREE.Vector3();
      const kinds: [THREE.BufferGeometry, [number, number][]][] = [[this.treeGeo.mango[lod], []], [this.treeGeo.palm[lod], []]];
      for (const t of trees) kinds[hash(D.x + t[0], D.z + t[1], 5) < 0.22 ? 1 : 0][1].push(t);
      kinds.forEach(([geo, list], k) => {
        if (!list.length) return;
        const im = new THREE.InstancedMesh(geo, this.mats.tree, list.length);
        list.forEach(([x, z], i) => {
          const r = hash(D.x + x, D.z + z, 9), sc = k ? 0.75 + 0.6 * r : 0.6 + 0.9 * r * r + 0.1;
          im.setMatrixAt(i, m4.compose(p3.set(x, ground(D.x + x, D.z + z) - 0.1, z), q4.setFromAxisAngle(up, r * 40), s3.set(sc, sc * (0.85 + 0.3 * hash(x, z, 2)), sc)));
        });
        im.name = `${this.k.name}:trees`;
        im.castShadow = this.shadows && !lod;
        im.receiveShadow = false;
        im.computeBoundingSphere();
        tile.inst.push(im);
        tile.tris += ((geo.index?.count ?? geo.attributes.position.count) / 3) * list.length;
        g.add(im);
      });
    }
    const stalls = lod ? [] : this.stalls(id);
    if (stalls.length) {
      this.stallGeo ??= stallGeometries();
      const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p3 = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), tint = new THREE.Color();
      this.stallGeo.forEach((geo, k) => {
        const list = stalls.filter((q) => q.kind === k);
        if (!list.length) return;
        for (const part of ['fixed', 'own'] as const) {
          const im = new THREE.InstancedMesh(geo[part], this.mats.tree, list.length);
          list.forEach((q, i) => {
            im.setMatrixAt(i, m4.compose(p3.set(q.x - D.x, ground(q.x, q.z) - 0.02, q.z - D.z), q4.setFromAxisAngle(up, q.h), one));
            if (part === 'own') im.setColorAt(i, tint.set(STALL_PAINT[Math.floor(q.hue * STALL_PAINT.length)]));
          });
          im.name = `${this.k.name}:stalls`;
          im.castShadow = this.shadows;
          im.receiveShadow = this.shadows;
          im.computeBoundingSphere();
          tile.inst.push(im);
          tile.tris += (geo[part].attributes.position.count / 3) * list.length;
          g.add(im);
        }
      });
      yield;
    }
    if (!lod && this.detail.pools && this.pool && lamps.length) {
      const m4 = new THREE.Matrix4();
      const im = new THREE.InstancedMesh(POOL, this.pool, lamps.length);
      lamps.forEach(([x, z], i) => im.setMatrixAt(i, m4.makeTranslation(x, ground(D.x + x, D.z + z) + 0.14, z)));
      im.renderOrder = 2;
      im.computeBoundingSphere();
      im.name = `${this.k.name}:pools`;
      tile.inst.push(im);
      g.add(im);
    }
    if (!lod && this.detail.wires && poles.length > 1) add(wires(D, poles), this.mats.wire, 'wires');
    // (wires are lines)
    const w = g.children.find((c) => c.name === `${this.k.name}:wires`) as THREE.Mesh | undefined;
    if (w) {
      g.remove(w);
      const l = new THREE.LineSegments(w.geometry, this.mats.wire);
      l.name = `${this.k.name}:wires`;
      g.add(l);
    }
    return tile;
  }

  /** The streets of a tile, draped on the relief: 'earth' (earth roads, paths, pavements), 'road' (tar), 'marks' (paint). */
  private *streets(M: Mesher, D: TileData, layer: 'earth' | 'road' | 'marks', lod: 0 | 1): Generator<void> {
    const st = this.c.streets()!, H = TILE / 2;
    const inside = (x: number, z: number) => x >= -H && x < H && z >= -H && z < H;
    const list = this.c.streetsNear(D.x, D.z, H + 60);
    const step = lod ? 14 : 6;
    const strip = (p: { x: number; z: number }[], o0: number, o1: number, lift: number, tint: RGB, tex: number, mid: boolean, from = 0, to = Infinity) => {
      let prev: number[] | null = null, along = 0;
      const sc = tex === L.asphalt ? 7 : 4;
      for (let i = 0; i < p.length; i++) {
        if (i) along += Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z);
        const nrm = normalAt(p, i), row: number[] = [];
        const here = i + 1 < p.length && inside((p[i].x + p[i + 1].x) / 2, (p[i].z + p[i + 1].z) / 2), before = i > 0 && inside((p[i].x + p[i - 1].x) / 2, (p[i].z + p[i - 1].z) / 2);
        if ((here || before) && along >= from && along <= to) {
          for (const o of mid ? [o0, (o0 + o1) / 2, o1] : [o0, o1]) {
            const x = p[i].x + nrm.x * o, z = p[i].z + nrm.z * o;
            row.push(M.v(x, ground(D.x + x, D.z + z) + lift, z, 0, 1, 0, x / sc, z / sc, tint, tex));
          }
          if (before && prev?.length) for (let q = 0; q + 1 < row.length; q++) {
            M.tri(prev[q], prev[q + 1], row[q]);
            M.tri(prev[q + 1], row[q + 1], row[q]);
          }
        }
        prev = row;
      }
    };
    const wide = (j: number, not: number) => {
      let w = 0;
      for (let i = st.armFrom[j]; i < st.armFrom[j + 1]; i++) if (st.arm[i] !== not) w = Math.max(w, st.half[st.arm[i]]);
      return w;
    };
    let count = 0;
    for (const e of list) {
      const paved = (st.fl[e] & Y_PAVED) !== 0, k = st.k[e];
      const walk = paved && k <= 3 && !lod;
      if (layer === 'road' ? !paved : layer === 'marks' ? !paved || k > 3 : paved && !walk) continue;
      if (lod && k === 7) continue;
      const raw: { x: number; z: number }[] = [];
      for (let i = st.from[e]; i < st.from[e + 1]; i++) raw.push({ x: st.px[i] - D.x, z: st.pz[i] - D.z });
      const p = resample(raw, step), h = st.half[e];
      if (layer === 'road') strip(p, -h, h, 0.05, WHITE, L.asphalt, h > 3);
      else if (layer === 'marks') {
        // (a broken line down the middle of the two-way ones, a line at the edges of the expressways)
        const cut = Math.max(wide(st.a[e], e), 1) + 2, end = st.len[e] - Math.max(wide(st.b[e], e), 1) - 2;
        if (!(st.fl[e] & Y_ONEWAY)) {
          const fine = resample(raw, 3);
          for (let i = 0; i + 1 < fine.length; i += 3) {
            const at = (i / (fine.length - 1)) * st.len[e];
            if (at > cut && at + 3 < end) strip([fine[i], fine[i + 1]], -0.07, 0.07, 0.07, WHITE, L.glow - 4, false);
          }
        }
        if (k <= 1) for (const s of [-1, 1]) strip(p, s * (h - 0.25) - 0.06, s * (h - 0.25) + 0.06, 0.07, WHITE, L.glow - 4, false, cut, end);
      } else if (walk) {
        const cut = wide(st.a[e], e) + 1.2, end = st.len[e] - wide(st.b[e], e) - 1.2;
        for (const s of [-1, 1]) strip(p, s > 0 ? h - 0.1 : -h - 1.6, s > 0 ? h + 1.6 : -h + 0.1, 0.06, WHITE, L.paving, false, cut, end);
      } else strip(p, -h, h, 0.03, k === 7 ? [235, 222, 208] : WHITE, L.earth, h > 3);
      if (++count % 30 === 0) yield;
    }
    if (layer === 'marks') return;
    // the junctions: a disc fills the corners
    const done = new Set<number>();
    for (const e of list) for (const j of [st.a[e], st.b[e]]) {
      if (done.has(j)) continue;
      done.add(j);
      const x = st.jx[j] - D.x, z = st.jz[j] - D.z;
      if (!inside(x, z)) continue;
      let r = 0, any = false;
      for (let i = st.armFrom[j]; i < st.armFrom[j + 1]; i++) {
        const f = st.arm[i];
        if (st.k[f] === 7) continue;
        const tar = (st.fl[f] & Y_PAVED) !== 0;
        if (tar) any = true;
        if (tar === (layer === 'road')) r = Math.max(r, st.half[f]);
      }
      if (!r || (layer === 'earth' && any)) continue;
      const n = lod ? 6 : 10, lift = layer === 'road' ? 0.052 : 0.032, tex = layer === 'road' ? L.asphalt : L.earth;
      const sc = tex === L.asphalt ? 7 : 4;
      const c = M.v(x, ground(D.x + x, D.z + z) + lift, z, 0, 1, 0, x / sc, z / sc, WHITE, tex);
      let last = -1, first = -1;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, vx = x + Math.cos(a) * r, vz = z + Math.sin(a) * r;
        const q = M.v(vx, ground(D.x + vx, D.z + vz) + lift, vz, 0, 1, 0, vx / sc, vz / sc, WHITE, tex);
        if (last >= 0) M.tri(c, q, last);
        else first = q;
        last = q;
      }
      M.tri(c, first, last);
    }
  }

  /** For the tests and the optimization engine. */
  stats() {
    let tris = 0, full = 0;
    for (const t of this.tiles.values()) {
      tris += t.tris;
      if (!t.lod) full++;
    }
    return { state: this.state, tiles: this.tiles.size, full, solid: this.solid.size, packs: this.packs.size, tris: Math.round(tris), busy: this.job !== null };
  }
}

const POOL = new THREE.PlaneGeometry(13, 13).rotateX(-Math.PI / 2);
const hash = (x: number, z: number, s = 0) => {
  const v = Math.sin(Math.round(x * 20) * 0.1271 + Math.round(z * 20) * 0.3117 + s * 74.7) * 43758.5453;
  return v - Math.floor(v);
};
const treeDrawn = (x: number, z: number, share: number) => share >= 1 || hash(x, z, 31) < share;

/** The floor of a building: the middle of the ground at its corners. */
function floorOf(pts: Float64Array): number {
  let s = 0;
  for (let i = 0; i < pts.length; i += 2) s += ground(pts[i], pts[i + 1]);
  return s / (pts.length / 2) + 0.12;
}

function land(x0: number, z0: number, nx: number, nz: number, step: number, ox: number, oz: number, sink: number, skirt = 0): THREE.BufferGeometry {
  // (`skirt`: the edge goes down, so no gap shows between tiles of different detail)
  const pad = skirt ? 1 : 0, w = nx + pad * 2, h = nz + pad * 2;
  const pos = new Float32Array(w * h * 3), nor = new Int8Array(w * h * 4), uv = new Float32Array(w * h * 2), gr = new Uint8Array(w * h);
  const bw = TOWN.box.x1 - TOWN.box.x0, bh = TOWN.box.z1 - TOWN.box.z0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const qi = Math.max(0, Math.min(nx - 1, i - pad)), qj = Math.max(0, Math.min(nz - 1, j - pad)), out = qi !== i - pad || qj !== j - pad;
    const x = x0 + qi * step, z = z0 + qj * step, o = j * w + i, y = ground(x, z);
    pos[o * 3] = x - ox;
    pos[o * 3 + 1] = y + sink - (out ? skirt : 0);
    pos[o * 3 + 2] = z - oz;
    const dx = (ground(x + 25, z) - ground(x - 25, z)) / 50, dz = (ground(x, z + 25) - ground(x, z - 25)) / 50, l = Math.hypot(dx, dz, 1);
    nor[o * 4] = (-dx / l) * 127;
    nor[o * 4 + 1] = 127 / l;
    nor[o * 4 + 2] = (-dz / l) * 127;
    uv[o * 2] = (x - TOWN.origin.x - TOWN.box.x0) / bw;
    uv[o * 2 + 1] = (z - TOWN.origin.z - TOWN.box.z0) / bh;
    gr[o] = TOWN.green(x, z) * 255;
  }
  const idx = new (w * h < 65536 ? Uint16Array : Uint32Array)((w - 1) * (h - 1) * 6);
  let q = 0;
  for (let j = 0; j + 1 < h; j++) for (let i = 0; i + 1 < w; i++) {
    const a = j * w + i, b = a + 1, c = a + w, d = c + 1;
    // (cut as in yaoundeGroundHeight: from the north-west corner to the south-east one)
    idx[q++] = a; idx[q++] = d; idx[q++] = b;
    idx[q++] = a; idx[q++] = c; idx[q++] = d;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('aGreen', new THREE.BufferAttribute(gr, 1, true));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

function resample(p: { x: number; z: number }[], step: number): { x: number; z: number }[] {
  const out = [p[0]];
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step));
    for (let q = 1; q <= n; q++) out.push({ x: a.x + ((b.x - a.x) * q) / n, z: a.z + ((b.z - a.z) * q) / n });
  }
  return out;
}
/** To the right of the way along p at i, a little longer in the bends so the width holds. */
function normalAt(p: { x: number; z: number }[], i: number): { x: number; z: number } {
  const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], c = p[i];
  const l = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = -(b.z - a.z) / l, nz = (b.x - a.x) / l;
  const q = i + 1 < p.length ? b : a, m = Math.hypot(q.x - c.x, q.z - c.z) || 1;
  const k = Math.min(1.6, 1 / Math.max(0.4, Math.abs((nx * (q.z - c.z) - nz * (q.x - c.x)) / m)));
  return { x: nx * k, z: nz * k };
}

const _c: THREE.Vector2[] = [];
/** A building: its floors of windows, shops, doors; its roof of sheets (four slopes on the simple ones) or its slab. */
function building(M: Mesher, px: number[], pz: number[], hs: number[], H: number, kind: number, rc: number, seed: number, lod: 0 | 1) {
  const n = px.length;
  let low = Infinity, y0 = 0, area = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    low = Math.min(low, hs[i]);
    y0 += hs[i] / n;
    area += (px[i] * pz[j] - px[j] * pz[i]) / 2;
  }
  y0 += 0.12;
  area = Math.abs(area);
  const r1 = (seed * 7) % 256, r2 = (seed * 31) % 256;
  const metal = kind === 6 || kind === 5 || (H < 12 && rc !== 0) || (H < 9 && (rc === 0 ? r1 < 150 : true));
  const hip = n === 4 && metal && area < 900;
  // --- the walls
  const sides: number[] = [];
  let long = 0, first = 0, second = -1;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, l = Math.hypot(px[j] - px[i], pz[j] - pz[i]);
    sides.push(l);
    if (l > long) {
      long = l;
      first = i;
    }
  }
  for (let i = 0; i < n; i++) if (i !== first && (second < 0 || sides[i] > sides[second])) second = i;
  const short = n === 4 ? Math.min((sides[0] + sides[2]) / 2, (sides[1] + sides[3]) / 2) : 0;
  const rise = hip ? Math.min(2.6, Math.max(0.35, short * 0.2)) : 0;
  const top = y0 + Math.max(2.4, H - rise * 0.6);
  const parapet = metal ? 0 : 0.55;
  const floors = Math.max(1, Math.round((top - y0) / 3.15)), fh = (top - y0) / floors;
  const bare = kind === 0 && r2 < 70;
  const paint = kind === 1 ? SHOPS[r1 % SHOPS.length] : bare ? BLOCKS[r1 % BLOCKS.length] : PLASTERS[r1 % PLASTERS.length];
  const upTint = kind === 1 ? PLASTERS[r2 % PLASTERS.length] : paint;
  const upper = bare ? L.block : (kind === 2 && H > 13) || H > 24 ? (r2 < 170 ? L.office : L.flat) : H > 8 ? L.flat : L.window;
  if (kind !== 6) {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, l = sides[i];
      if (l < 0.25) continue;
      const mods = Math.max(1, Math.round(l / 3.2)), front = i === first || i === second;
      const plain = l < 1.7 || area < 22;
      const lower = plain ? (bare || area < 22 ? L.block : L.plaster) : kind === 1 && front ? L.shop : kind === 5 ? (r1 < 128 ? L.profile : L.stained) : i === first ? (bare ? L.window : L.door) : bare && !front ? L.block : L.window;
      const u = plain ? l / 3.2 : mods;
      const tint = lower === L.block ? BLOCKS[r1 % BLOCKS.length] : paint;
      const step = kind === 5 && !plain;
      if (lod || floors === 1 || step) {
        M.wall(px[i], pz[i], px[j], pz[j], lod ? hs[i] - 0.4 : y0, lod ? hs[j] - 0.4 : y0, top, u, 0, step ? (top - y0) / 3 : floors, tint, lod && floors > 1 && !plain ? upper : lower);
      } else if (lower === L.door && floors === 1) {
        M.wall(px[i], pz[i], px[j], pz[j], y0, y0, top, u, 0, 1, tint, lower);
      } else {
        const y1 = y0 + fh;
        if (lower === L.door && mods > 1) {
          // (one door, windows beside it)
          const t = 1 / mods, mx = px[i] + (px[j] - px[i]) * t, mz = pz[i] + (pz[j] - pz[i]) * t;
          M.wall(px[i], pz[i], mx, mz, y0, y0, y1, 1, 0, 1, tint, L.door);
          M.wall(mx, mz, px[j], pz[j], y0, y0, y1, mods - 1, 0, 1, tint, L.window);
        } else M.wall(px[i], pz[i], px[j], pz[j], y0, y0, y1, u, 0, 1, tint, lower);
        M.wall(px[i], pz[i], px[j], pz[j], y1, y1, top, u, 0, floors - 1, upTint, plain ? (upper === L.block ? L.block : L.plaster) : upper);
      }
      // (down the slope: its foundations)
      if (!lod && Math.min(hs[i], hs[j]) < y0 - 0.02) M.wall(px[i], pz[i], px[j], pz[j], hs[i] - 0.4, hs[j] - 0.4, y0, l / 3.2, 0, 0.5, BLOCKS[2], L.block);
    }
  } else if (!lod) for (let i = 0; i < n; i++) M.post(px[i], hs[i] - 0.2, pz[i], top, 0.08, STEEL, L.slab);
  void low;
  // --- the roof
  const tex = !metal ? L.slab : rc === 1 ? L.rust : rc === 2 || rc === 3 || rc === 5 ? L.profile : L.sheet;
  const tint = metal ? ROOFS[rc] ?? WHITE : ([[255, 255, 255], [226, 222, 214], [200, 196, 188]] as RGB[])[r2 % 3];
  if (hip) {
    const o = lod ? 0.15 : 0.45;
    const cx = (px[0] + px[1] + px[2] + px[3]) / 4, cz = (pz[0] + pz[1] + pz[2] + pz[3]) / 4;
    const a = sides[0] + sides[2] >= sides[1] + sides[3] ? 0 : 1;
    const X: number[] = [], Z: number[] = [];
    for (let i = 0; i < 4; i++) {
      const q = (i + a) % 4, d = Math.hypot(px[q] - cx, pz[q] - cz) || 1;
      X.push(px[q] + ((px[q] - cx) / d) * o * 1.3);
      Z.push(pz[q] + ((pz[q] - cz) / d) * o * 1.3);
    }
    // (sides 0-1 and 2-3 are the long ones; the ridge between the middles of the short ones, drawn in on a hipped roof)
    const len = sides[a], inset = seed % 3 === 0 ? 0 : Math.min(0.42, short / 2 / Math.max(1, len));
    const mx = [(X[1] + X[2]) / 2, (X[3] + X[0]) / 2], mz = [(Z[1] + Z[2]) / 2, (Z[3] + Z[0]) / 2];
    const rx = [mx[0] + (mx[1] - mx[0]) * inset, mx[1] + (mx[0] - mx[1]) * inset], rz = [mz[0] + (mz[1] - mz[0]) * inset, mz[1] + (mz[0] - mz[1]) * inset];
    const y = top - 0.05, yr = top + rise;
    slope(M, [X[0], y, Z[0]], [X[1], y, Z[1]], [rx[0], yr, rz[0]], [rx[1], yr, rz[1]], tint, tex);
    slope(M, [X[2], y, Z[2]], [X[3], y, Z[3]], [rx[1], yr, rz[1]], [rx[0], yr, rz[0]], tint, tex);
    if (inset) {
      slope(M, [X[1], y, Z[1]], [X[2], y, Z[2]], [rx[0], yr, rz[0]], null, tint, tex);
      slope(M, [X[3], y, Z[3]], [X[0], y, Z[0]], [rx[1], yr, rz[1]], null, tint, tex);
    } else {
      gable(M, [X[1], y, Z[1]], [X[2], y, Z[2]], [rx[0], yr, rz[0]], paint);
      gable(M, [X[3], y, Z[3]], [X[0], y, Z[0]], [rx[1], yr, rz[1]], paint);
    }
    return;
  }
  const y = top - parapet, c = _c;
  while (c.length < n) c.push(new THREE.Vector2());
  const shape = c.slice(0, n);
  const base = M.n, ang = Math.atan2(pz[(first + 1) % n] - pz[first], px[(first + 1) % n] - px[first]), ca = Math.cos(ang) / 3, sa = Math.sin(ang) / 3;
  for (let i = 0; i < n; i++) {
    shape[i].set(px[i], pz[i]);
    // (a big sheet roof leans a little, away from its front)
    M.v(px[i], y, pz[i], 0, 1, 0, px[i] * ca + pz[i] * sa, pz[i] * ca - px[i] * sa, tint, tex);
  }
  for (const [a, b, d] of THREE.ShapeUtils.triangulateShape(shape, [])) {
    const up = (px[b] - px[a]) * (pz[d] - pz[a]) - (pz[b] - pz[a]) * (px[d] - px[a]) < 0;
    M.tri(base + a, base + (up ? b : d), base + (up ? d : b));
  }
}

type V3 = [number, number, number];
/** A slope of a roof: its eaves from a to b, up to c and d (d null: a triangle); the sheets run down it. */
function slope(M: Mesher, a: V3, b: V3, c: V3, d: V3 | null, tint: RGB, tex: number) {
  const ux = b[0] - a[0], uz = b[2] - a[2], ul = Math.hypot(ux, uz) || 1, ex = ux / ul, ez = uz / ul;
  let nx = (b[1] - a[1]) * (c[2] - a[2]) - uz * (c[1] - a[1]), ny = uz * (c[0] - a[0]) - ux * (c[2] - a[2]), nz = ux * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const l = (Math.hypot(nx, ny, nz) || 1) * (ny < 0 ? -1 : 1);
  nx /= l;
  ny /= l;
  nz /= l;
  const put = (p: V3) => {
    const u = (p[0] - a[0]) * ex + (p[2] - a[2]) * ez, w = Math.hypot(p[0] - a[0] - ex * u, p[1] - a[1], p[2] - a[2] - ez * u);
    return M.v(p[0], p[1], p[2], nx, ny, nz, u / 3, w / 3, tint, tex);
  };
  const A = put(a), B = put(b), C = put(c);
  M.tri(A, C, B);
  if (d) M.tri(A, put(d), C);
}
function gable(M: Mesher, a: V3, b: V3, c: V3, tint: RGB) {
  const dx = b[0] - a[0], dz = b[2] - a[2], l = Math.hypot(dx, dz) || 1, n: V3 = [dz / l, 0, -dx / l];
  const put = (p: V3, u: number, w: number) => M.v(p[0], p[1], p[2], n[0], 0, n[2], u, w, tint, L.plaster);
  M.tri(put(b, l / 3.2, 0.3), put(a, 0, 0.3), put(c, l / 6.4, 0.1));
}

function yard(M: Mesher, D: TileData, ax: number, az: number, bx: number, bz: number, tint: RGB, tex: number) {
  const L0 = Math.hypot(bx - ax, bz - az);
  if (L0 < 0.3) return;
  const n = Math.max(1, Math.ceil(L0 / 12)), nx = (-(bz - az) / L0) * 0.1, nz = ((bx - ax) / L0) * 0.1;
  let px = ax, pz = az, py = ground(D.x + ax, D.z + az);
  for (let i = 1; i <= n; i++) {
    const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n, y = ground(D.x + x, D.z + z), top = Math.max(py, y) + 1.95, u = L0 / n / 3.2;
    M.wall(px + nx, pz + nz, x + nx, z + nz, py - 0.2, y - 0.2, top, u, 0, 0.68, tint, tex);
    M.wall(x - nx, z - nz, px - nx, pz - nz, y - 0.2, py - 0.2, top, u, 0, 0.68, tint, tex);
    const a = M.v(px + nx, top, pz + nz, 0, 1, 0, 0, 0, tint, tex), b = M.v(x + nx, top, z + nz, 0, 1, 0, u, 0, tint, tex), c = M.v(x - nx, top, z - nz, 0, 1, 0, u, 0.06, tint, tex), d = M.v(px - nx, top, pz - nz, 0, 1, 0, 0, 0.06, tint, tex);
    M.tri(a, b, c);
    M.tri(a, c, d);
    px = x;
    pz = z;
    py = y;
  }
}

function lamp(M: Mesher, D: TileData, x: number, z: number): THREE.Vector3 {
  const y = ground(D.x + x, D.z + z);
  M.post(x, y - 0.2, z, y + 7.6, 0.07, STEEL, L.slab);
  // the arm over the street, the lamp at its end
  const s = TOWN.streetsNear(D.x + x, D.z + z, 20), st = TOWN.streets()!;
  let bx = 0, bz = 1, bd = 25;
  for (const e of s) for (let i = st.from[e]; i < st.from[e + 1]; i++) {
    const dx = st.px[i] - D.x - x, dz = st.pz[i] - D.z - z, d = Math.hypot(dx, dz);
    if (d < bd && d > 0.5) {
      bd = d;
      bx = dx / d;
      bz = dz / d;
    }
  }
  const ex = x + bx * 1.5, ez = z + bz * 1.5;
  M.wall(x, z, ex, ez, y + 7.45, y + 7.6, y + 7.72, 0.3, 0, 0.1, STEEL, L.slab);
  M.post(ex, y + 7.5, ez, y + 7.66, 0.2, LAMP, L.glow);
  const q = 0.2, a = M.v(ex - q, y + 7.5, ez - q, 0, -1, 0, 0, 0, LAMP, L.glow), b = M.v(ex + q, y + 7.5, ez - q, 0, -1, 0, 0, 0, LAMP, L.glow), c = M.v(ex + q, y + 7.5, ez + q, 0, -1, 0, 0, 0, LAMP, L.glow), d = M.v(ex - q, y + 7.5, ez + q, 0, -1, 0, 0, 0, LAMP, L.glow);
  M.tri(a, b, c);
  M.tri(a, c, d);
  return new THREE.Vector3(D.x + ex, y + 7.3, D.z + ez);
}

/** The electric wires from pole to pole, sagging. */
function wires(D: TileData, poles: [number, number][]): THREE.BufferGeometry | null {
  const out: number[] = [];
  const Y = poles.map(([x, z]) => ground(D.x + x, D.z + z) + 7.8);
  const seen = new Set<number>();
  poles.forEach(([x, z], i) => {
    const near = poles.map(([a, b], j) => ({ j, d: Math.hypot(a - x, b - z) })).filter((q) => q.j !== i && q.d > 8 && q.d < 62).sort((a, b) => a.d - b.d).slice(0, 2);
    for (const { j, d } of near) {
      const key = Math.min(i, j) * 4096 + Math.max(i, j);
      if (seen.has(key)) continue;
      seen.add(key);
      const [a, b] = poles[j], nx = (-(b - z) / d) * 0.55, nz = ((a - x) / d) * 0.55;
      for (const s of [-1, 0, 1]) {
        for (let q = 0; q < 5; q++) for (const t of [q / 5, (q + 1) / 5]) out.push(x + (a - x) * t + nx * s, Y[i] + (Y[j] - Y[i]) * t - 4 * t * (1 - t) * (0.5 + d * 0.012), z + (b - z) * t + nz * s);
      }
    }
  });
  if (!out.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  return g;
}

function paintGeo(g: THREE.BufferGeometry, f: (x: number, y: number, z: number) => THREE.Color): THREE.BufferGeometry {
  const q = g.index ? g.toNonIndexed() : g, p = q.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) f(p.getX(i), p.getY(i), p.getZ(i)).toArray(c, i * 3);
  q.setAttribute('color', new THREE.BufferAttribute(c, 3));
  q.deleteAttribute('uv');
  q.computeVertexNormals();
  return q;
}
function mergeGeos(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const a = list.map((g) => g.attributes[name].array as Float32Array), all = new Float32Array(a.reduce((n, q) => n + q.length, 0));
    let o = 0;
    for (const q of a) {
      all.set(q, o);
      o += q.length;
    }
    out.setAttribute(name, new THREE.BufferAttribute(all, 3));
  }
  out.computeBoundingSphere();
  return out;
}
const col = new THREE.Color();
/** A mango tree: a short trunk, a wide dense crown. */
function mango(detail: number): THREE.BufferGeometry {
  const parts = [paintGeo(new THREE.CylinderGeometry(0.18, 0.28, 2.6, 5, 1, true).translate(0, 1.3, 0), () => col.set(0x5a4636))];
  const blobs: [number, number, number, number][] = detail ? [[0, 4.6, 0, 2.7], [1.5, 3.9, 0.7, 1.7], [-1.2, 4.1, -1.1, 1.8]] : [[0, 4.4, 0, 2.9]];
  blobs.forEach(([x, y, z, r], k) => {
    const g = new THREE.IcosahedronGeometry(r, detail && !k ? 1 : detail ? 0 : 0).scale(1, 0.8, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const s = 0.88 + 0.24 * hash(p.getX(i), p.getY(i) + p.getZ(i), k);
      p.setXYZ(i, p.getX(i) * s, p.getY(i) * s, p.getZ(i) * s);
    }
    parts.push(paintGeo(g.translate(x, y, z), (a, b) => col.set(0x2f5a24).lerp(new THREE.Color(0x5f8a35), Math.max(0, Math.min(1, (b - 2.6) / 4.4)) * (0.6 + 0.4 * hash(a, b)))));
  });
  return mergeGeos(parts);
}
/** An oil palm: a tall trunk, its fronds falling round. */
function palm(fronds: number): THREE.BufferGeometry {
  const H = 7, parts = [paintGeo(new THREE.CylinderGeometry(0.14, 0.24, H, 5, 1, true).translate(0, H / 2, 0), () => col.set(0x75624c))];
  const pos: number[] = [];
  for (let i = 0; i < fronds; i++) {
    const a = (i / fronds) * Math.PI * 2 + (i % 2) * 0.2, c = Math.cos(a), s = Math.sin(a);
    const at = (r: number, y: number, w: number): V3 => [c * r - s * w, H + y, s * r + c * w];
    const rows = [[0, 0, 0.12], [1.5, 0.75, 0.45], [2.9, 0.25, 0.42], [3.9, -1.05, 0.05]];
    for (let q = 0; q < 3; q++) {
      const [r0, y0, w0] = rows[q], [r1, y1, w1] = rows[q + 1];
      const p0 = at(r0, y0, -w0), p1 = at(r0, y0, w0), p2 = at(r1, y1, w1), p3 = at(r1, y1, -w1);
      pos.push(...p0, ...p1, ...p2, ...p0, ...p2, ...p3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  parts.push(paintGeo(g, (x, y) => col.set(0x3f6a2a).lerp(new THREE.Color(0x7a9440), Math.max(0, Math.min(1, (y - H + 0.6) / 1.5)) * (0.5 + 0.5 * hash(x, y)))));
  return mergeGeos(parts);
}
void Y_NET;
