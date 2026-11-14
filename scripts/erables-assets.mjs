// Regenerates src/assets/models/erablesModels.ts and the textures of
// src/assets/erables/ from the player's models for Les Érables:
//
//   node scripts/erables-assets.mjs <dir>
//
// where <dir> holds the three archives unpacked: modern-home/ (Modern
// House.fbx), stone-church/ (03_ Church.obj and its textures), dog-walk/
// (mm_project.glb). Needs ffmpeg (textures scaled down). No download.
//
// - the house: its parts joined by material (a material index per triangle:
//   the game paints each house its own colours), without its ground and its
//   light bulbs, in the house's own frame (front towards +z, 1 × 1 footprint);
//   the big parts alone make the model seen from afar;
// - the church: its two materials, with their texture coordinates;
// - the dog: simplified (meshoptimizer), its walk sampled in a few poses.
// One binary blob (JSON header + arrays), gzip, base64 in a JS module: read
// with no network request (the claude.ai page refuses them).
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import * as THREE from 'three';
import { MeshoptSimplifier } from 'meshoptimizer';

const src = process.argv[2];
if (!src) {
  console.error('usage: node scripts/erables-assets.mjs <dir with modern-home/, stone-church/, dog-walk/>');
  process.exit(1);
}
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// (the loaders expect a browser: just enough of one)
globalThis.self = globalThis;
globalThis.window = globalThis;
const img = () => ({ width: 4, height: 4, style: {}, addEventListener(t, f) { if (t === 'load') setTimeout(() => f.call(this, {}), 0); }, removeEventListener() {}, set src(v) {} });
globalThis.document = { createElementNS: img, createElement: () => ({ getContext: () => null, style: {} }) };
globalThis.ProgressEvent = class {};
const warn = console.warn;
console.warn = () => {};
const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');

const arrays = [];
const header = {};
const put = (arr) => {
  arrays.push(arr);
  return { type: arr.constructor.name, n: arr.length };
};
/** Positions on 16 bits within their box. */
const quant = (pos) => {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i++) {
    min[i % 3] = Math.min(min[i % 3], pos[i]);
    max[i % 3] = Math.max(max[i % 3], pos[i]);
  }
  const out = new Uint16Array(pos.length);
  for (let i = 0; i < pos.length; i++) out[i] = Math.round(((pos[i] - min[i % 3]) / Math.max(1e-9, max[i % 3] - min[i % 3])) * 65535);
  return { min, max, q: out };
};

// --- The house ----------------------------------------------------------------------------------
{
  const fbx = new FBXLoader().parse(readFileSync(join(src, 'modern-home/source/Modern House.fbx')).buffer, '');
  fbx.updateMatrixWorld(true);
  // material → index (see HOUSE_PAINT in ErablesModels.ts); null: left out
  const MAT = [
    [/^Area Light/, null], [/^Cobblestone/, null], [/^Paint Matte Black/, null],
    [/^Paint Matte Grey #1/, 4], [/^Paint Matte Grey #[23]/, 5], [/^Paint Matte Grey/, 0], [/^Paint Matte Purple/, 1],
    [/^Matte Black/, 2], [/^Wood Dark/, 3], [/^Acaia/, 6], [/^Glass/, 7], [/^Steel/, 8],
  ];
  const FAR = /^(Cladding|Parter|Parter001|Box009|Box011|Box012|Box013|Box091)$/;
  // the building itself (the model's ground is wider): x 0.4 … 6.9 m (front at the low end), z -7.7 … 7.1 m
  const tris = [];
  const v = new THREE.Vector3();
  fbx.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry, p = g.attributes.position, idx = g.index;
    const mats = [].concat(o.material);
    const groups = g.groups.length ? g.groups : [{ start: 0, count: idx ? idx.count : p.count, materialIndex: 0 }];
    for (const gr of groups) {
      const name = mats[gr.materialIndex]?.name ?? '';
      const m = MAT.find(([re]) => re.test(name));
      if (!m) throw new Error('material ' + name);
      if (m[1] === null) continue;
      for (let i = gr.start; i < gr.start + gr.count; i += 3) {
        const t = [];
        for (let k = 0; k < 3; k++) {
          v.fromBufferAttribute(p, idx ? idx.getX(i + k) : i + k).applyMatrix4(o.matrixWorld).multiplyScalar(0.001);
          t.push(v.x, v.y, v.z);
        }
        tris.push({ t, mat: m[1], far: FAR.test(o.name) });
      }
    }
  });
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y1 = 0;
  for (const { t } of tris) for (let k = 0; k < 9; k += 3) {
    x0 = Math.min(x0, t[k]); x1 = Math.max(x1, t[k]); z0 = Math.min(z0, t[k + 2]); z1 = Math.max(z1, t[k + 2]); y1 = Math.max(y1, t[k + 1]);
  }
  // house frame: x across the front (-0.5 … 0.5), z towards the street (-0.5 … 0.5, the front at +0.5), y in metres
  const conv = (t) => {
    const out = [];
    for (let k = 0; k < 9; k += 3) out.push((t[k + 2] - (z0 + z1) / 2) / (z1 - z0), t[k + 1], -(t[k] - (x0 + x1) / 2) / (x1 - x0));
    return out;
  };
  for (const [key, list] of [['house', tris], ['houseFar', tris.filter((t) => t.far)]]) {
    const pos = new Float32Array(list.length * 9), mat = new Uint8Array(list.length);
    list.forEach((t, i) => { pos.set(conv(t.t), i * 9); mat[i] = t.mat; });
    const q = quant(pos);
    header[key] = { tris: list.length, min: q.min, max: q.max, pos: put(q.q), mat: put(mat), size: [z1 - z0, y1, x1 - x0] };
  }
  console.log(`house: ${tris.length} triangles (${header.houseFar.tris} from afar), ${(z1 - z0).toFixed(1)} × ${(x1 - x0).toFixed(1)} m, ${y1.toFixed(1)} m high`);
}

// --- The church ---------------------------------------------------------------------------------
{
  const text = readFileSync(join(src, 'stone-church/source/03_ Church.obj'), 'utf8');
  const V = [], VT = [];
  const parts = {};
  let cur = null, obj = '';
  for (const line of text.split('\n')) {
    const a = line.trim().split(/\s+/);
    if (a[0] === 'v') V.push([+a[1], +a[2], +a[3]]);
    else if (a[0] === 'vt') VT.push([+a[1], +a[2]]);
    else if (a[0] === 'o') obj = a[1];
    else if (a[0] === 'usemtl') cur = parts[a[1]] ??= { pos: [], uv: [], objs: new Set() };
    else if (a[0] === 'f') {
      const c = a.slice(1).map((s) => s.split('/').map((n) => parseInt(n, 10)));
      for (let i = 1; i + 1 < c.length; i++) for (const q of [c[0], c[i], c[i + 1]]) {
        cur.pos.push(...V[q[0] - 1]);
        cur.uv.push(...(VT[q[1] - 1] ?? [0, 0]));
      }
      cur.objs.add(obj);
    }
  }
  let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const p of Object.values(parts)) for (let i = 0; i < p.pos.length; i++) {
    min[i % 3] = Math.min(min[i % 3], p.pos[i]);
    max[i % 3] = Math.max(max[i % 3], p.pos[i]);
  }
  // where the tower is (the highest points): the front
  let hz = 0, hn = 0;
  for (const p of Object.values(parts)) for (let i = 0; i < p.pos.length; i += 3) if (p.pos[i + 1] > max[1] - (max[1] - min[1]) * 0.15) { hz += p.pos[i + 2]; hn++; }
  const flip = hz / hn < (min[2] + max[2]) / 2 ? -1 : 1;
  header.church = { size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]], parts: [] };
  for (const [name, p] of Object.entries(parts)) {
    // frame: x across (centred), y from the ground, z along (centred, the tower towards +z), in the model's units
    const pos = new Float32Array(p.pos.length);
    for (let i = 0; i < p.pos.length; i += 3) {
      pos[i] = flip * (p.pos[i] - (min[0] + max[0]) / 2);
      pos[i + 1] = p.pos[i + 1] - min[1];
      pos[i + 2] = flip * (p.pos[i + 2] - (min[2] + max[2]) / 2);
    }
    const q = quant(pos);
    const uv = new Uint16Array(p.uv.length);
    for (let i = 0; i < uv.length; i++) uv[i] = Math.round((((p.uv[i] % 1) + 1) % 1 || (p.uv[i] >= 1 ? 1 : 0)) * 65535);
    header.church.parts.push({ name, min: q.min, max: q.max, pos: put(q.q), uv: put(uv) });
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', join(src, `stone-church/textures/${name}_albedo.jpeg`), '-vf', 'scale=512:512', '-q:v', '5', join(root, `src/assets/erables/church-${name.toLowerCase()}.jpg`)]);
    console.log(`church ${name}: ${p.pos.length / 9} triangles (${[...p.objs].length} objects)`);
  }
  console.log('church size', header.church.size.map((n) => n.toFixed(2)).join(' × '), 'tower towards', flip > 0 ? '+z' : '-z');
}

// --- The dog ------------------------------------------------------------------------------------
{
  const buf = readFileSync(join(src, 'dog-walk/source/mm_project.glb'));
  const gltf = await new Promise((res, rej) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', res, rej));
  let mesh;
  gltf.scene.traverse((o) => { if (o.isMesh) mesh = o; });
  const g = mesh.geometry, base = g.attributes.position.array, morphs = g.morphAttributes.position, track = gltf.animations[0].tracks[0];
  const nm = morphs.length, FRAMES = 10;
  await MeshoptSimplifier.ready;
  const [index] = MeshoptSimplifier.simplify(new Uint32Array(g.index.array), new Float32Array(base), 3, 1500 * 3, 0.05);
  // the vertices still used, renumbered
  const remap = new Map();
  for (const i of index) if (!remap.has(i)) remap.set(i, remap.size);
  const idx = new Uint16Array(index.length);
  index.forEach((i, k) => (idx[k] = remap.get(i)));
  const uv = new Uint16Array(remap.size * 2);
  for (const [i, k] of remap) {
    uv[k * 2] = Math.round(Math.min(1, Math.max(0, g.attributes.uv.getX(i))) * 65535);
    uv[k * 2 + 1] = Math.round(Math.min(1, Math.max(0, g.attributes.uv.getY(i))) * 65535);
  }
  const frames = [];
  const dur = track.times[track.times.length - 1];
  for (let f = 0; f < FRAMES; f++) {
    const t = (f / FRAMES) * dur;
    let a = 0;
    while (a + 1 < track.times.length && track.times[a + 1] <= t) a++;
    const b = Math.min(track.times.length - 1, a + 1), u = b > a ? (t - track.times[a]) / (track.times[b] - track.times[a]) : 0;
    const w = new Float32Array(nm);
    const per = track.values.length / track.times.length;
    for (let m = 0; m < nm; m++) w[m] = track.values[a * per + m] * (1 - u) + track.values[b * per + m] * u;
    const pos = new Float32Array(remap.size * 3);
    for (const [i, k] of remap) for (let c = 0; c < 3; c++) {
      let v = base[i * 3 + c];
      for (let m = 0; m < nm; m++) if (w[m] !== 0) v += w[m] * morphs[m].array[i * 3 + c];
      pos[k * 3 + c] = v;
    }
    frames.push(pos);
  }
  // one box for every pose; the head is at the end that stands higher
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const p of frames) for (let i = 0; i < p.length; i++) {
    min[i % 3] = Math.min(min[i % 3], p[i]);
    max[i % 3] = Math.max(max[i % 3], p[i]);
  }
  const ext = [0, 1, 2].map((c) => max[c] - min[c]);
  const long = ext[0] > ext[2] ? 0 : 2, side = long === 0 ? 2 : 0;
  let hi = [0, 0], n = [0, 0];
  const p0 = frames[0], mid = (min[long] + max[long]) / 2;
  for (let i = 0; i < p0.length; i += 3) if (Math.abs(p0[i + long] - mid) > ext[long] * 0.3) { const e = p0[i + long] > mid ? 1 : 0; hi[e] = Math.max(hi[e], p0[i + 1]); n[e]++; }
  const head = hi[1] > hi[0] ? 1 : -1;
  // frame: z forward (the head), x across, y up from the paws; 1 unit = the dog's length
  const k = 1 / ext[long];
  // (x = side × s so that the frame stays right-handed)
  const sgn = long === 0 ? -head : head;
  header.dog = { verts: remap.size, tris: idx.length / 3, frames: FRAMES, index: put(idx), uv: put(uv), pos: [] };
  for (const p of frames) {
    const out = new Float32Array(p.length);
    for (let i = 0; i < p.length; i += 3) {
      out[i] = sgn * (p[i + side] - (min[side] + max[side]) / 2) * k;
      out[i + 1] = (p[i + 1] - min[1]) * k;
      out[i + 2] = head * (p[i + long] - mid) * k;
    }
    const q = quant(out);
    header.dog.pos.push({ min: q.min, max: q.max, pos: put(q.q) });
  }
  const png = join(src, 'dog-walk/textures/gltf_embedded_0.png');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', png, '-vf', 'scale=256:256', '-q:v', '4', join(root, 'src/assets/erables/dog.jpg')]);
  console.log(`dog: ${g.index.count / 3} → ${idx.length / 3} triangles, ${remap.size} vertices, ${FRAMES} poses, flipY ${gltf.parser.json.images ? 'gltf (no flip)' : ''}, long axis ${'xyz'[long]}, head ${head}, height ${(ext[1] * k).toFixed(2)} of its length`);
}

// --- The blob -----------------------------------------------------------------------------------
console.warn = warn;
const head = Buffer.from(JSON.stringify(header));
const pad = (n) => (4 - (n % 4)) % 4;
const chunks = [Buffer.from(new Uint32Array([head.length]).buffer), head, Buffer.alloc(pad(head.length))];
for (const a of arrays) {
  const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength);
  chunks.push(b, Buffer.alloc(pad(b.length)));
}
const blob = Buffer.concat(chunks);
const gz = gzipSync(blob, { level: 9 });
writeFileSync(join(root, 'src/assets/models/erablesModels.ts'), `// The player's models for Les Érables (the house, the church, the dog):
// generated by scripts/erables-assets.mjs. Do not edit: regenerate.
// JSON header + arrays, gzip, base64 (${blob.length} bytes uncompressed).
export default '${gz.toString('base64')}';
`);
console.log(`blob ${blob.length} → gzip ${gz.length}`);
