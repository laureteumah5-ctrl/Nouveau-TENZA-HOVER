// Installed app (npm test): the manifest (fields, icons, screenshots, shortcuts),
// the real sizes of the pictures (read from their headers), the service
// worker's routing (strategyFor), the 206 answer to a Range request, the
// media eviction, and the offline download list (every file exists, every
// model the code loads is listed).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUB = path.join(ROOT, 'public');
const routes = await import('../src/pwa/swRoutes');
const { offlineAssets, OFFLINE_MODELS } = await import('../src/pwa/offlineAssets');

let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`  ✗ ${name}\n    ${(e as Error).message.split('\n').join('\n    ')}`);
  }
}

/** Width × height from a PNG or WebP file's header. */
function imageSize(file: string): [number, number] {
  const b = fs.readFileSync(file);
  if (b.toString('ascii', 1, 4) === 'PNG') return [b.readUInt32BE(16), b.readUInt32BE(20)];
  assert.equal(b.toString('ascii', 0, 4), 'RIFF', `${file}: not PNG / WebP`);
  const kind = b.toString('ascii', 12, 16);
  if (kind === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  if (kind === 'VP8L') { const v = b.readUInt32LE(21); return [1 + (v & 0x3fff), 1 + ((v >> 14) & 0x3fff)]; }
  if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  throw new Error(`${file}: WebP ${kind}`);
}
const pub = (src: string) => path.join(PUB, src.replace(/^\//, ''));

console.log('PWA');
const manifest = JSON.parse(fs.readFileSync(path.join(PUB, 'manifest.webmanifest'), 'utf8'));

await test('manifest: identity, start, display, orientation, colours', () => {
  assert.equal(manifest.id, '/');
  assert.equal(manifest.start_url, '/?source=pwa');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.lang, 'fr');
  assert.equal(manifest.dir, 'ltr');
  assert.equal(manifest.display, 'fullscreen');
  assert.deepEqual(manifest.display_override, ['fullscreen', 'standalone', 'minimal-ui']);
  assert.equal(manifest.orientation, 'landscape');
  assert.equal(manifest.background_color, '#000000');
  assert.equal(manifest.theme_color, '#000000');
  assert.deepEqual(manifest.categories, ['games', 'entertainment']);
  assert.ok(manifest.description.length > 20);
  assert.equal(manifest.prefer_related_applications, undefined);
});

await test('manifest: icons 192 / 512 « any » and real maskable icons, sizes as declared', () => {
  const any = manifest.icons.filter((i: { purpose?: string }) => (i.purpose ?? 'any') === 'any').map((i: { sizes: string }) => i.sizes);
  assert.ok(any.includes('192x192') && any.includes('512x512'));
  const mask = manifest.icons.filter((i: { purpose?: string }) => i.purpose === 'maskable');
  assert.ok(mask.some((i: { sizes: string }) => i.sizes === '512x512'));
  for (const i of manifest.icons) {
    assert.ok(fs.existsSync(pub(i.src)), i.src);
    assert.deepEqual(imageSize(pub(i.src)).join('x'), i.sizes, i.src);
    if (i.purpose === 'maskable') assert.ok(!/icon-512\.png$/.test(i.src), 'maskable is its own file');
  }
});

await test('maskable icons: solid black corners, no transparency (RGB)', () => {
  for (const f of ['icon-maskable-512.png', 'icon-maskable-192.png']) {
    const b = fs.readFileSync(path.join(PUB, 'icons', f));
    assert.equal(b[25], 2, `${f}: colour type RGB`);
  }
});

await test('manifest: screenshots wide 1280×720 and narrow 720×1280 with labels', () => {
  const wide = manifest.screenshots.find((s: { form_factor: string }) => s.form_factor === 'wide');
  const narrow = manifest.screenshots.find((s: { form_factor: string }) => s.form_factor === 'narrow');
  assert.ok(wide && narrow);
  for (const [s, size] of [[wide, '1280x720'], [narrow, '720x1280']] as const) {
    assert.equal(s.sizes, size);
    assert.equal(s.type, 'image/webp');
    assert.ok(s.label);
    assert.equal(imageSize(pub(s.src)).join('x'), size, s.src);
  }
});

await test('manifest: shortcuts « Jouer » and « Multijoueur »', () => {
  const urls = manifest.shortcuts.map((s: { url: string }) => s.url);
  assert.deepEqual(urls, ['/?source=pwa', '/?source=pwa&open=mp']);
  const app = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
  assert.ok(/get\('open'\) !== 'mp'/.test(app), 'App opens the multiplayer window from open=mp');
});

await test('index.html: apple-touch-icon 180 and the iPad startup picture', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /<link rel="apple-touch-icon" sizes="180x180" href="icons\/icon-180.png"/);
  assert.deepEqual(imageSize(path.join(PUB, 'icons/icon-180.png')), [180, 180]);
  assert.match(html, /apple-touch-startup-image/);
  assert.deepEqual(imageSize(path.join(PUB, 'splash/startup-2732x2048.png')), [2732, 2048]);
});

const O = 'https://tenza-hover.onrender.com';
const S = (url: string, method = 'GET', headers: Record<string, string> = {}, navigate = false) => routes.strategyFor(url, method, headers, O, navigate);

await test('strategyFor: server services, multiplayer, admin, other sites: network only', () => {
  for (const u of ['/api/accounts', '/api/gifts/send', '/api/admin/x', '/api/health', '/admin', '/admin/users', '/mp', '/sw.js', 'https://example.com/a.js', 'wss://tenza-hover.onrender.com/mp'])
    assert.equal(S(u), 'network-only', u);
  assert.equal(S('/mp', 'GET', { Upgrade: 'websocket' }), 'network-only');
  assert.equal(S('/assets/index.js', 'POST'), 'network-only');
  assert.equal(S('/api/accounts', 'GET', { accept: 'text/html' }, true), 'network-only');
});

await test('strategyFor: pages, build files, frame, fonts, media', () => {
  assert.equal(S('/', 'GET', { accept: 'text/html' }, true), 'navigation');
  assert.equal(S('/?source=pwa&open=mp', 'GET', { accept: 'text/html,*/*' }, true), 'navigation');
  assert.equal(S('/index.html'), 'navigation');
  assert.equal(S('/assets/index-abc123.js'), 'cache-first');
  assert.equal(S('/assets/car-idle-x.mp3'), 'cache-first');
  assert.equal(S('/manifest.webmanifest'), 'stale-while-revalidate');
  assert.equal(S('/icons/icon-192.png'), 'stale-while-revalidate');
  assert.equal(S('/splash.webp'), 'stale-while-revalidate');
  assert.equal(S('https://fonts.googleapis.com/css2?family=Cinzel'), 'stale-while-revalidate');
  assert.equal(S('https://fonts.gstatic.com/s/cinzel/v1/a.woff2'), 'stale-while-revalidate');
  for (const u of ['/models/tenza-noel-2026.glb', '/models/noel/noel_red_lightmask.png', '/textures/a1-road-color.jpg', '/music/nitro-bounce.mp3', '/horns/dang.mp3'])
    assert.equal(S(u), 'media', u);
  assert.equal(S('/music/nitro-bounce.mp3', 'GET', { range: 'bytes=0-' }), 'media');
});

await test('Range: 206 from the whole cached file, 416 when out of bounds', async () => {
  const body = new Uint8Array(100).map((_, i) => i).buffer;
  const r = routes.partialResponse(body, 'bytes=10-19', 'audio/mpeg');
  assert.equal(r.status, 206);
  assert.equal(r.headers.get('content-range'), 'bytes 10-19/100');
  assert.equal(r.headers.get('content-length'), '10');
  assert.deepEqual([...new Uint8Array(await r.arrayBuffer())], [10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
  assert.equal(routes.partialResponse(body, 'bytes=90-', 'x').headers.get('content-range'), 'bytes 90-99/100');
  assert.equal(routes.partialResponse(body, 'bytes=-5', 'x').headers.get('content-range'), 'bytes 95-99/100');
  assert.equal(routes.partialResponse(body, 'bytes=0-999', 'x').headers.get('content-range'), 'bytes 0-99/100');
  assert.equal(routes.partialResponse(body, 'bytes=200-300', 'x').status, 416);
});

await test('only whole, readable, successful answers are cached', () => {
  assert.equal(routes.cacheable({ ok: true, status: 200, type: 'basic' }), true);
  assert.equal(routes.cacheable({ ok: true, status: 206, type: 'basic' }), false);
  assert.equal(routes.cacheable({ ok: false, status: 0, type: 'opaque' }), false);
  assert.equal(routes.cacheable({ ok: false, status: 404, type: 'basic' }), false);
});

await test('media cache: the oldest files go past the limit', () => {
  const MB = 1024 * 1024;
  const out = routes.pickEvictions([{ url: 'b', size: 30 * MB, at: 2 }, { url: 'a', size: 30 * MB, at: 1 }, { url: 'c', size: 10 * MB, at: 3 }], 60 * MB);
  assert.deepEqual(out, ['a']);
  assert.deepEqual(routes.pickEvictions([{ url: 'a', size: MB, at: 1 }]), []);
  assert.deepEqual(routes.batches([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
});

await test('offline download: every file exists, every model the code loads is listed', () => {
  const list = offlineAssets();
  assert.ok(list.length > 40);
  for (const u of list) assert.ok(fs.existsSync(pub(u)), u);
  const src = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? src(path.join(dir, d.name)) : /\.tsx?$/.test(d.name) ? [path.join(dir, d.name)] : []);
  for (const f of src(path.join(ROOT, 'src'))) {
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/'(models\/[\w/.-]+\.(?:glb|webp|png))'/g))
      assert.ok(OFFLINE_MODELS.includes(m[1]) || !fs.existsSync(path.join(PUB, m[1])), `${m[1]} (${path.relative(ROOT, f)}) missing from offlineAssets`);
  }
});

await test('nouvelle version : le message montre le numéro et le jour de la version qui attend', async () => {
  const { swRelease } = await import('../src/version');
  assert.deepEqual(swRelease('2.11.0-20261213-ab12cd34', 'fr'), { version: '2.11', date: '13 déc. 2026' });
  assert.equal(swRelease('2.12.3-20270105-00ff00ff', 'en').version, '2.12.3');
  // an older worker (no day in its version), none at all
  assert.deepEqual(swRelease('2.10.0-ab12cd34', 'fr'), { version: '2.10', date: '' });
  assert.deepEqual(swRelease(null, 'fr'), { version: '?', date: '' });
  // the build writes the day in (scripts/vite-sw-plugin.ts)
  assert.match(fs.readFileSync(path.join(ROOT, 'scripts/vite-sw-plugin.ts'), 'utf8'), /cacheVersion = `\$\{version\}-\$\{day\}-/);
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
