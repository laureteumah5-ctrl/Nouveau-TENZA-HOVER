// Bundles the lab's worker for Node (ai/.build/worker.mjs): node ai/lab/build.mjs
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
await build({
  entryPoints: [path.join(here, 'worker.ts')], outfile: path.join(here, '../.build/worker.mjs'),
  bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'error',
  // (pictures, sounds and models are of no use to the pilots)
  loader: { '.webp': 'empty', '.png': 'empty', '.jpg': 'empty', '.mp3': 'empty', '.mp4': 'empty', '.glb': 'empty' },
});
