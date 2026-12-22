// Light versions of the cars and the passers-by for when they are far away
// (npx tsx scripts/make-lods.ts, after city-assets.py): only new triangle lists
// over the same vertices, written to src/assets/models/cityLods.ts.
import fs from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';
import { loadCityModels } from '../src/game/engine/CityModels';

/** Part of the triangles kept, and the largest shift allowed (share of the piece's size). */
const KEEP: [RegExp, number, number][] = [
  [/^car\/.*\/paint$/, 0.2, 0.05],
  [/^car\/.*\/(trim|lights)$/, 0.22, 0.12],
  [/^car\/.*\/(glass|bar)/, 0.45, 0.08],
  [/^car\/wheel\/tyre$/, 0.16, 0.12],
  [/^car\/wheel\/rim$/, 0.3, 0.2],
  [/^ped\/pack/, 0.2, 0.12],
  [/^bike\/(wheel|crank)$/, 0.14, 0.16],
  [/^bike\/frame$/, 0.3, 0.12],
];

async function main() {
  await MeshoptSimplifier.ready;
  const models = (await loadCityModels())!;
  const head: { k: string; o: number; n: number }[] = [];
  const all: number[] = [];
  for (const [key, g] of models) {
    const rule = KEEP.find((r) => r[0].test(key));
    if (!rule || !g.index || key.includes('@')) continue;
    const idx = Uint32Array.from(g.index.array as ArrayLike<number>);
    const pos = g.attributes.position.array as Float32Array;
    const target = Math.max(12, Math.floor((idx.length / 3) * rule[1])) * 3;
    let [out] = MeshoptSimplifier.simplify(idx, pos, 3, target, rule[2], []);
    // (pieces of many loose parts: the topology is what stops it)
    if (out.length > target * 1.6) [out] = MeshoptSimplifier.simplifySloppy(idx, pos, 3, null, target, rule[2] * 1.5);
    if (!out.length || Math.max(...out) > 65535) continue;
    console.log(key.padEnd(24), idx.length / 3, '→', out.length / 3);
    head.push({ k: key, o: all.length, n: out.length });
    all.push(...out);
  }
  const bin = Buffer.from(new Uint16Array(all).buffer).toString('base64');
  fs.writeFileSync('src/assets/models/cityLods.ts', `// Made by scripts/make-lods.ts: the far versions' triangle lists.\nexport const LOD_HEAD: { k: string; o: number; n: number }[] = ${JSON.stringify(head)};\nexport const LOD_DATA = '${bin}';\n`);
  console.log(`${Math.round(bin.length / 1024)} KB`);
}
void main();
