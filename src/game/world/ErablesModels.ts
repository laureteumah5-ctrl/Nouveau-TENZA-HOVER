// The player's models for Les Érables: the modern house every home is built
// from, the stone church, the dog (walking, a few poses). Read once from
// assets/models/erablesModels.ts (see scripts/erables-assets.mjs): no network
// request. Until they are read (or if they cannot be) the neighbourhood keeps
// its plain houses, church and dogs.
import * as THREE from 'three';

type Ref = { type: string; n: number };
interface Header {
  house: { tris: number; min: number[]; max: number[]; pos: Ref; mat: Ref; size: number[] };
  houseFar: Header['house'];
  church: { size: number[]; parts: { name: string; min: number[]; max: number[]; pos: Ref; uv: Ref }[] };
  dog: { verts: number; tris: number; frames: number; index: Ref; uv: Ref; pos: { min: number[]; max: number[]; pos: Ref }[] };
}

/** Triangles one after the other: 9 numbers each (house frame: x across the front and z towards the street, both -0.5 … 0.5; y in metres), and the material of each (see HOUSE_PAINT). */
export interface HouseMesh { pos: Float32Array; mat: Uint8Array }
export interface ErablesModels {
  house: HouseMesh;
  houseFar: HouseMesh;
  /** Width across the front, height, depth of the house as modelled (m). */
  houseSize: [number, number, number];
  /** The church: x across, y up from the ground, z along (the tower towards +z), in its own units; `size` its extent. */
  church: { size: [number, number, number]; parts: { name: string; pos: Float32Array; uv: Float32Array }[] };
  /** The dog: z forward, y up from the paws, 1 unit = its length; one array of positions per pose of its walk. */
  dog: { index: Uint16Array; uv: Float32Array; frames: Float32Array[] };
}

/** Materials of the house model: 0 cladding of the upper floor, 1 walls, 2 frames, 3 wood, 4 base, 5 grey panels, 6 dark wood, 7 glass, 8 steel. */
export const HOUSE_MATERIALS = 9;
export const HOUSE_GLASS = 7;

export const CHURCH_TEXTURES: Record<string, string> = {
  Mat1: new URL('../../assets/erables/church-mat1.jpg', import.meta.url).href,
  Mat2: new URL('../../assets/erables/church-mat2.jpg', import.meta.url).href,
};
export const DOG_TEXTURE = new URL('../../assets/erables/dog.jpg', import.meta.url).href;

let models: Promise<ErablesModels | null> | null = null;

export function loadErablesModels(): Promise<ErablesModels | null> {
  models ??= (async () => {
    try {
      const [{ gunzipSync }, { default: data }] = await Promise.all([import('three/examples/jsm/libs/fflate.module.js'), import('../../assets/models/erablesModels')]);
      const raw = atob(data);
      const gz = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) gz[i] = raw.charCodeAt(i);
      const blob: Uint8Array = gunzipSync(gz);
      const buf = blob.buffer.slice(blob.byteOffset, blob.byteOffset + blob.byteLength) as ArrayBuffer;
      const hl = new Uint32Array(buf, 0, 1)[0];
      const H = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))) as Header;
      let at = 4 + hl + ((4 - (hl % 4)) % 4);
      // (the arrays follow in the order they are named in the header)
      const next = (r: Ref): Uint16Array | Uint8Array => {
        const bytes = r.type === 'Uint16Array' ? 2 : 1;
        const a = bytes === 2 ? new Uint16Array(buf, at, r.n) : new Uint8Array(buf, at, r.n);
        at += r.n * bytes;
        at += (4 - (at % 4)) % 4;
        return a;
      };
      const unq = (q: Uint16Array | Uint8Array, min: number[], max: number[]) => {
        const out = new Float32Array(q.length);
        for (let i = 0; i < q.length; i++) out[i] = min[i % 3] + ((max[i % 3] - min[i % 3]) * q[i]) / 65535;
        return out;
      };
      const unit = (q: Uint16Array | Uint8Array) => {
        const out = new Float32Array(q.length);
        for (let i = 0; i < q.length; i++) out[i] = q[i] / 65535;
        return out;
      };
      const house = (h: Header['house']): HouseMesh => ({ pos: unq(next(h.pos), h.min, h.max), mat: next(h.mat) as Uint8Array });
      const full = house(H.house), far = house(H.houseFar);
      const church = { size: H.church.size as [number, number, number], parts: H.church.parts.map((p) => ({ name: p.name, pos: unq(next(p.pos), p.min, p.max), uv: unit(next(p.uv)) })) };
      const index = new Uint16Array(next(H.dog.index)), uv = unit(next(H.dog.uv));
      const frames = H.dog.pos.map((p) => unq(next(p.pos), p.min, p.max));
      return { house: full, houseFar: far, houseSize: H.house.size as [number, number, number], church, dog: { index, uv, frames } };
    } catch (e) {
      console.warn('[TENZA] models of Les Érables not loaded', e);
      return null;
    }
  })();
  return models;
}

/** A texture of the models (sRGB, repeated). */
export function modelTexture(url: string, flipY = true): THREE.Texture {
  const t = new THREE.TextureLoader().load(url);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = flipY;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
