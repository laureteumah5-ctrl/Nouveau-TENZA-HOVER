// Regenerates src/assets/models/phoneModel.ts from the designer's model of
// the TENZA phone (tenza_phone.glb, the Blender export of phone.py):
//
//   node scripts/phone-asset.mjs path/to/tenza_phone.glb
//
// Same geometry, ready for the game (the file is rewritten here, nothing to
// install; the .glb itself stays out of the repository):
// - node names and extras kept (kind, id, rot_x / rot_y / rot_z), the anchors
//   too (ANC_Prise, ANC_Ecran, ANC_Pouce, ANC_Poche: empty nodes);
// - texture coordinates kept on the screens only (PHONE_Ecran,
//   PHONE_LOD1_Ecran, and on a part that has a texture of its own), removed
//   everywhere else; whatever nothing uses any more is dropped;
// - no Draco, no meshopt, no KTX2: three.js reads it with no decoder;
// - checked before writing: the four anchors, LOD0 ≤ 2 500 triangles,
//   LOD1 ≤ 150, the screens' texture coordinates within 0…1 (the game's
//   screen picture fills them);
// - gzip, then base64 inside a JS module: the game reads it with no network
//   request and no WebAssembly (the claude.ai page refuses both).
// scripts/test-phone.ts runs the same conversion on a small phone it builds.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

export const LOD0_MAX_TRIS = 2500;
export const LOD1_MAX_TRIS = 150;
const SCREEN = /^PHONE_(LOD1_)?Ecran/i;
const LOD1 = /LOD1/i;
export const ANCHORS = {
  grip: { name: /^ANC_Prise/i, ids: ['grip', 'prise'] },
  screen: { name: /^ANC_Ecran/i, ids: ['screen', 'ecran'] },
  thumb: { name: /^ANC_Pouce/i, ids: ['thumb', 'pouce'] },
  pocket: { name: /^ANC_Poche/i, ids: ['pocket', 'poche'] },
};

const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

/** The JSON and the binary chunk of a .glb. */
export function readGlb(buf) {
  if (buf.length < 20 || buf.readUInt32LE(0) !== GLB_MAGIC) throw new Error('not a .glb file');
  if (buf.readUInt32LE(4) !== 2) throw new Error('glTF 2 only');
  let off = 12;
  let json = null;
  let bin = Buffer.alloc(0);
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32LE(off);
    const type = buf.readUInt32LE(off + 4);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === JSON_CHUNK) json = JSON.parse(data.toString('utf8'));
    else if (type === BIN_CHUNK) bin = Buffer.from(data);
    off += 8 + len;
  }
  if (!json) throw new Error('no JSON in the .glb');
  return { json, bin };
}

const chunkHead = (len, type) => {
  const h = Buffer.alloc(8);
  h.writeUInt32LE(len, 0);
  h.writeUInt32LE(type, 4);
  return h;
};
const pad4 = (b, fill) => (b.length % 4 ? Buffer.concat([b, Buffer.alloc(4 - (b.length % 4), fill)]) : b);

/** A .glb from its JSON and binary chunk. */
export function writeGlb(json, bin) {
  const j = pad4(Buffer.from(JSON.stringify(json), 'utf8'), 0x20);
  const parts = [chunkHead(j.length, JSON_CHUNK), j];
  if (bin.length) {
    const b = pad4(bin, 0);
    parts.push(chunkHead(b.length, BIN_CHUNK), b);
  }
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(12);
  head.writeUInt32LE(GLB_MAGIC, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + body.length, 8);
  return Buffer.concat([head, body]);
}

const kindOf = (n) => String(n?.extras?.kind ?? '').toLowerCase();

/** Every node with the chain of its parents (itself first). */
function chains(json) {
  const nodes = json.nodes ?? [];
  const parent = new Array(nodes.length).fill(-1);
  nodes.forEach((n, i) => (n.children ?? []).forEach((c) => (parent[c] = i)));
  return nodes.map((_, i) => {
    const out = [];
    for (let k = i; k >= 0 && out.length <= nodes.length; k = parent[k]) out.push(nodes[k]);
    return out;
  });
}

const isScreenChain = (chain) => chain.some((n) => SCREEN.test(n.name ?? '') || kindOf(n) === 'screen');
const isLod1Chain = (chain) => chain.some((n) => LOD1.test(n.name ?? '') || kindOf(n) === 'lod1');

function textured(json, m) {
  const mat = json.materials?.[m];
  if (!mat) return false;
  const pbr = mat.pbrMetallicRoughness ?? {};
  return Boolean(pbr.baseColorTexture || pbr.metallicRoughnessTexture || mat.normalTexture || mat.occlusionTexture || mat.emissiveTexture);
}

/** Texture coordinates off every mesh but the screens (and the textured parts). */
function stripUvs(json) {
  const screenMeshes = new Set();
  chains(json).forEach((chain) => {
    if (chain[0].mesh !== undefined && isScreenChain(chain)) screenMeshes.add(chain[0].mesh);
  });
  let removed = 0, kept = 0;
  (json.meshes ?? []).forEach((mesh, mi) => {
    for (const p of mesh.primitives ?? []) {
      const uvs = Object.keys(p.attributes ?? {}).filter((k) => /^TEXCOORD_\d+$/.test(k));
      if (!uvs.length) continue;
      if (screenMeshes.has(mi) || (p.material !== undefined && textured(json, p.material))) {
        kept += uvs.length;
        continue;
      }
      for (const k of uvs) delete p.attributes[k];
      removed += uvs.length;
    }
  });
  return { removed, kept };
}

/** Drops the accessors and buffer views nothing uses; the binary chunk rebuilt (each view on 4 bytes). */
function compact(json, bin) {
  if ((json.buffers ?? []).length > 1 || (json.buffers ?? []).some((b) => b.uri)) throw new Error('external buffers: export a single .glb');
  const used = new Set();
  const use = (i) => {
    if (i !== undefined) used.add(i);
  };
  for (const m of json.meshes ?? []) {
    for (const p of m.primitives ?? []) {
      Object.values(p.attributes ?? {}).forEach(use);
      use(p.indices);
      for (const t of p.targets ?? []) Object.values(t).forEach(use);
    }
  }
  for (const s of json.skins ?? []) use(s.inverseBindMatrices);
  for (const a of json.animations ?? []) for (const s of a.samplers ?? []) { use(s.input); use(s.output); }
  const accMap = new Map();
  const accessors = [];
  (json.accessors ?? []).forEach((a, i) => {
    if (!used.has(i)) return;
    accMap.set(i, accessors.length);
    accessors.push(a);
  });
  const acc = (i) => (i === undefined ? undefined : accMap.get(i));
  for (const m of json.meshes ?? []) {
    for (const p of m.primitives ?? []) {
      for (const k of Object.keys(p.attributes ?? {})) p.attributes[k] = acc(p.attributes[k]);
      if (p.indices !== undefined) p.indices = acc(p.indices);
      for (const t of p.targets ?? []) for (const k of Object.keys(t)) t[k] = acc(t[k]);
    }
  }
  for (const s of json.skins ?? []) if (s.inverseBindMatrices !== undefined) s.inverseBindMatrices = acc(s.inverseBindMatrices);
  for (const a of json.animations ?? []) for (const s of a.samplers ?? []) { s.input = acc(s.input); s.output = acc(s.output); }
  json.accessors = accessors;

  const views = new Set();
  for (const a of accessors) {
    if (a.bufferView !== undefined) views.add(a.bufferView);
    if (a.sparse) {
      views.add(a.sparse.indices.bufferView);
      views.add(a.sparse.values.bufferView);
    }
  }
  for (const im of json.images ?? []) if (im.bufferView !== undefined) views.add(im.bufferView);
  const viewMap = new Map();
  const out = [];
  const chunks = [];
  let offset = 0;
  (json.bufferViews ?? []).forEach((v, i) => {
    if (!views.has(i)) return;
    const start = v.byteOffset ?? 0;
    const data = bin.subarray(start, start + v.byteLength);
    if (offset % 4) {
      chunks.push(Buffer.alloc(4 - (offset % 4)));
      offset += 4 - (offset % 4);
    }
    viewMap.set(i, out.length);
    out.push({ ...v, buffer: 0, byteOffset: offset });
    chunks.push(data);
    offset += data.length;
  });
  for (const a of accessors) {
    if (a.bufferView !== undefined) a.bufferView = viewMap.get(a.bufferView);
    if (a.sparse) {
      a.sparse.indices.bufferView = viewMap.get(a.sparse.indices.bufferView);
      a.sparse.values.bufferView = viewMap.get(a.sparse.values.bufferView);
    }
  }
  for (const im of json.images ?? []) if (im.bufferView !== undefined) im.bufferView = viewMap.get(im.bufferView);
  json.bufferViews = out;
  const data = Buffer.concat(chunks);
  json.buffers = data.length ? [{ byteLength: data.length }] : [];
  return data;
}

const COMPONENTS = { 5120: [1, 'readInt8', 127], 5121: [1, 'readUInt8', 255], 5122: [2, 'readInt16LE', 32767], 5123: [2, 'readUInt16LE', 65535], 5125: [4, 'readUInt32LE', 0], 5126: [4, 'readFloatLE', 0] };
const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

/** The values of an accessor (normalised integers as 0…1). */
function readAccessor(json, bin, i) {
  const a = json.accessors[i];
  const [bytes, read, max] = COMPONENTS[a.componentType];
  const n = SIZES[a.type] ?? 1;
  const v = json.bufferViews[a.bufferView];
  const stride = v.byteStride || bytes * n;
  const base = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const out = [];
  for (let k = 0; k < a.count; k++) {
    for (let c = 0; c < n; c++) {
      const x = bin[read](base + k * stride + c * bytes);
      out.push(a.normalized && max ? Math.max(x / max, -1) : x);
    }
  }
  return out;
}

/** What the game needs, checked: anchors, the two levels of detail, the screens. */
export function checkPhone(json, bin) {
  const problems = [];
  const all = chains(json);
  const anchors = {};
  for (const [id, a] of Object.entries(ANCHORS)) {
    const hit = all.find((c) => a.name.test(c[0].name ?? '') || (kindOf(c[0]) === 'anchor' && a.ids.includes(String(c[0].extras?.id ?? '').toLowerCase())));
    anchors[id] = hit ? hit[0].name ?? `#${id}` : null;
    if (!hit) problems.push(`no anchor ${id} (${a.name.source})`);
  }
  let lod0 = 0, lod1 = 0, screens = 0;
  let uvMin = Infinity, uvMax = -Infinity;
  for (const chain of all) {
    const n = chain[0];
    if (n.mesh === undefined) continue;
    let tris = 0;
    for (const p of json.meshes[n.mesh].primitives ?? []) {
      if ((p.mode ?? 4) !== 4) continue;
      tris += (p.indices !== undefined ? json.accessors[p.indices].count : json.accessors[p.attributes.POSITION].count) / 3;
    }
    if (isLod1Chain(chain)) lod1 += tris;
    else lod0 += tris;
    if (isScreenChain(chain)) {
      screens++;
      for (const p of json.meshes[n.mesh].primitives ?? []) {
        if (p.attributes.TEXCOORD_0 === undefined) {
          problems.push(`${n.name}: no texture coordinates (the screen picture needs them)`);
          continue;
        }
        for (const v of readAccessor(json, bin, p.attributes.TEXCOORD_0)) {
          uvMin = Math.min(uvMin, v);
          uvMax = Math.max(uvMax, v);
        }
      }
    }
  }
  if (!screens) problems.push('no screen (PHONE_Ecran)');
  if (lod0 > LOD0_MAX_TRIS) problems.push(`LOD0: ${lod0} triangles (at most ${LOD0_MAX_TRIS})`);
  if (lod1 > LOD1_MAX_TRIS) problems.push(`LOD1: ${lod1} triangles (at most ${LOD1_MAX_TRIS})`);
  if (screens && (uvMin < -1e-4 || uvMax > 1 + 1e-4)) problems.push(`screen texture coordinates ${uvMin.toFixed(3)}…${uvMax.toFixed(3)} (0…1 expected)`);
  return { anchors, lod0, lod1, screens, uv: screens ? [uvMin, uvMax] : null, problems };
}

/** The .glb ready for the game, and what was checked. */
export function convertPhoneGlb(buf) {
  const { json, bin } = readGlb(buf);
  for (const ext of json.extensionsRequired ?? []) {
    if (/draco|meshopt|ktx2|basisu/i.test(ext)) throw new Error(`${ext}: export without compression (three.js must read it with no decoder)`);
  }
  const uv = stripUvs(json);
  const data = compact(json, bin);
  const report = { ...checkPhone(json, data), uvRemoved: uv.removed, uvKept: uv.kept };
  return { glb: writeGlb(json, data), report };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const src = process.argv[2];
  if (!src) {
    console.error('usage: node scripts/phone-asset.mjs path/to/tenza_phone.glb');
    process.exit(1);
  }
  const input = readFileSync(src);
  const { glb, report } = convertPhoneGlb(input);
  console.log(`anchors: ${Object.entries(report.anchors).map(([k, v]) => `${k} ${v ?? '—'}`).join(', ')}`);
  console.log(`LOD0 ${report.lod0} triangles, LOD1 ${report.lod1}; screens ${report.screens}, texture coordinates ${report.uv ? report.uv.map((v) => v.toFixed(3)).join('…') : '—'}; removed on ${report.uvRemoved} other parts`);
  if (report.problems.length) {
    console.error(`not written:\n- ${report.problems.join('\n- ')}`);
    process.exit(1);
  }
  const gz = gzipSync(glb, { level: 9 });
  const out = join(dirname(fileURLToPath(import.meta.url)), '../src/assets/models/phoneModel.ts');
  writeFileSync(out, `// TENZA phone 3D model: written by scripts/phone-asset.mjs from
// tenza_phone.glb (${(input.length / 1e3).toFixed(0)} kB). Do not edit: regenerate.
// GLB, gzip, base64 (${glb.length} bytes uncompressed).
export default '${gz.toString('base64')}';
`);
  console.log(`${src}: ${input.length} bytes → glb ${glb.length} → gzip ${gz.length} → ${out}`);
}
