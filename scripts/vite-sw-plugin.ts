// Vite plugin: builds the service worker (src/pwa/sw.ts) with esbuild, no
// other package. At build, dist/sw.js gets the shell's file list (PRECACHE:
// the page, the bundled scripts / styles / sounds, the manifest, the icons) and
// CACHE_VERSION = `${version}-${build day YYYYMMDD}-${hash of those files}`. In dev, /sw.js is
// served with an empty list (registered only with ?sw=1).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { brotliCompressSync, constants } from 'node:zlib';
import { build, type BuildOptions } from 'esbuild';
import type { Plugin, ResolvedConfig } from 'vite';

const ENTRY = path.resolve(__dirname, '../src/pwa/sw.ts');
/** Public files left out of the shell: the media (cached on use), store pictures, the iPad startup picture, the pilot's engine (on demand). */
const SKIP = /^(sw\.js|server\.cjs.*|models\/|textures\/|music\/|horns\/|screenshots\/|splash\/)|\.(map|wasm|onnx|br)$/;

const options = (define: Record<string, string>): BuildOptions => ({
  entryPoints: [ENTRY], bundle: true, format: 'iife', target: 'es2020', minify: true, write: false, define, logLevel: 'silent',
});

function walk(dir: string, base = dir): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? walk(p, base) : [path.relative(base, p).split(path.sep).join('/')];
  });
}

export function pwaServiceWorker(version: string): Plugin {
  let config: ResolvedConfig;
  return {
    name: 'tenza-pwa-sw',
    configResolved(c) { config = c; },
    configureServer(server) {
      server.middlewares.use('/sw.js', async (_req, res) => {
        const out = await build(options({ PRECACHE: '[]', PRECACHE_CRITICAL: '[]', CACHE_VERSION: JSON.stringify(`${version}-dev`) }));
        res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.end(out.outputFiles[0].text);
      });
    },
    async closeBundle() {
      if (config.command !== 'build') return;
      const out = path.resolve(config.root, config.build.outDir);
      // The pilot's engine is big: packed once here, sent packed by server.ts (a quarter of its size)
      for (const f of walk(out).filter((n) => /^assets\/.*\.wasm$/.test(n))) {
        fs.writeFileSync(path.join(out, `${f}.br`), brotliCompressSync(fs.readFileSync(path.join(out, f)), { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }));
      }
      const files = walk(out).filter((f) => !SKIP.test(f)).sort();
      const hash = crypto.createHash('sha256');
      for (const f of files) hash.update(f).update(fs.readFileSync(path.join(out, f)));
      const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const cacheVersion = `${version}-${day}-${hash.digest('hex').slice(0, 8)}`;
      const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
      const main = /<script[^>]+type="module"[^>]+src="\/?([^"]+)"/.exec(html)?.[1];
      const precache = files.map((f) => `/${f}`);
      const critical = ['/index.html', ...(main ? [`/${main}`] : [])];
      const sw = await build(options({
        PRECACHE: JSON.stringify(precache),
        PRECACHE_CRITICAL: JSON.stringify(critical),
        CACHE_VERSION: JSON.stringify(cacheVersion),
      }));
      fs.writeFileSync(path.join(out, 'sw.js'), sw.outputFiles[0].text);
      config.logger.info(`sw.js: ${precache.length} files in the shell, version ${cacheVersion}`);
    },
  };
}
