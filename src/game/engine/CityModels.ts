// The designer's city models (tenza_city.blend, city_npcs.py): cars, passers-by
// and story NPCs, embedded in the code (src/assets/models/cityModels.ts, see
// scripts/city-assets.py) and read with no network request and no WebAssembly.
// Each entry is one geometry in the game's axes (y up, facing +z):
// - car/<type>/paint | glass | trim | lights | barRed | barBlue, car/wheel/tyre | rim
//   (a wheel centred on its axle, the axle along x);
// - story/<name>/lit | shiny | glow | holo, story/marker;
// - ped/<segment>/<side>: a passer-by cut at the joints, each piece in the
//   frame of its joint (limbs hanging down -y), with a `chan` attribute: the
//   colour the game gives per person (0 skin, 1 shirt, 2 trousers, 3 hair,
//   4 soles; 255 = the vertex colour); bike/frame | wheel | crank.
// Fixed colours come per vertex (`color`, linear).
import * as THREE from 'three';
import { addFarVersions } from './cityLods';

interface Entry {
  key: string;
  v: number;
  i: number;
  min: number[];
  max: number[];
  pos: number;
  nor: number;
  col?: number;
  chan?: number;
  idx: number;
  i32: boolean;
}

export type CityModels = Map<string, THREE.BufferGeometry>;

/** sRGB byte → linear. */
const LIN = new Float32Array(256).map((_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
});

/** Geometries of the city models from the packed binary. */
export function decodeCityModels(data: Uint8Array): CityModels {
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const hlen = dv.getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(data.subarray(4, 4 + hlen))) as { meshes: Entry[] };
  const blob = data.byteOffset + 4 + hlen;
  const buf = data.buffer;
  const out: CityModels = new Map();
  for (const e of header.meshes) {
    const g = new THREE.BufferGeometry();
    const q = new Int16Array(buf.slice(blob + e.pos, blob + e.pos + e.v * 6));
    const pos = new Float32Array(e.v * 3);
    for (let i = 0; i < e.v * 3; i++) {
      const a = i % 3;
      pos[i] = e.min[a] + ((q[i] + 32768) / 65535) * (e.max[a] - e.min[a]);
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const qn = new Int8Array(buf.slice(blob + e.nor, blob + e.nor + e.v * 3));
    const nor = new Float32Array(e.v * 3);
    for (let i = 0; i < e.v; i++) {
      const x = qn[i * 3] / 127, y = qn[i * 3 + 1] / 127, z = qn[i * 3 + 2] / 127;
      const l = Math.hypot(x, y, z) || 1;
      nor[i * 3] = x / l;
      nor[i * 3 + 1] = y / l;
      nor[i * 3 + 2] = z / l;
    }
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    if (e.col !== undefined) {
      const c = new Uint8Array(buf.slice(blob + e.col, blob + e.col + e.v * 3));
      const col = new Float32Array(e.v * 3);
      for (let i = 0; i < e.v * 3; i++) col[i] = LIN[c[i]];
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    if (e.chan !== undefined) g.setAttribute('chan', new THREE.Uint8BufferAttribute(new Uint8Array(buf.slice(blob + e.chan, blob + e.chan + e.v)), 1));
    const idx = e.i32 ? new Uint32Array(buf.slice(blob + e.idx, blob + e.idx + e.i * 4)) : new Uint16Array(buf.slice(blob + e.idx, blob + e.idx + e.i * 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    out.set(e.key, g);
  }
  return out;
}

let loading: Promise<CityModels | null> | null = null;

/** The city models, read on first use (null if they could not be: the old shapes stay). */
export function loadCityModels(): Promise<CityModels | null> {
  loading ??= (async () => {
    try {
      const [{ gunzipSync }, { default: data }, lods] = await Promise.all([
        import('three/examples/jsm/libs/fflate.module.js'),
        import('../../assets/models/cityModels'),
        import('../../assets/models/cityLods'),
      ]);
      const raw = atob(data);
      const gz = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) gz[i] = raw.charCodeAt(i);
      const models = decodeCityModels(gunzipSync(gz));
      addFarVersions(models, lods.LOD_HEAD, lods.LOD_DATA);
      return models;
    } catch (e) {
      console.warn('[TENZA] city models not loaded', e);
      return null;
    }
  })();
  return loading;
}
