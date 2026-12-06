// The installed app offline, in a real browser (not in npm test: needs the
// build and Chromium). After `npm run build`:
//
//   node scripts/test-pwa-offline.mjs
//
// starts the built server on port 3123, loads the game once (the service
// worker installs and caches the shell), cuts the network, reloads: the game
// must start from the cache. Also checks the server's headers and the 404 of
// a missing file.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const PORT = 3123, URL0 = `http://localhost:${PORT}`;
const server = spawn('node', ['dist/server.cjs'], { env: { ...process.env, PORT: String(PORT), NODE_ENV: 'production' }, stdio: 'ignore' });
const fail = (m) => { console.error(`✗ ${m}`); server.kill(); process.exit(1); };
const ok = (m) => console.log(`✓ ${m}`);

for (let i = 0; i < 60; i++) {
  try { if ((await fetch(`${URL0}/api/health`)).ok) break; } catch { /* starting */ }
  await new Promise((r) => setTimeout(r, 500));
}
const head = async (p) => { const r = await fetch(URL0 + p); return { status: r.status, cc: r.headers.get('cache-control'), type: r.headers.get('content-type') }; };
const sw = await head('/sw.js');
if (sw.status !== 200 || sw.cc !== 'no-cache') fail(`sw.js ${sw.status} ${sw.cc}`);
const mf = await head('/manifest.webmanifest');
if (!/application\/manifest\+json/.test(mf.type ?? '') || mf.cc !== 'no-cache') fail(`manifest ${mf.type} ${mf.cc}`);
const missing = await head('/assets/nothing-here.js');
if (missing.status !== 404) fail(`missing file answers ${missing.status}`);
ok('server headers, 404 for a missing file');

const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
await page.goto(URL0, { waitUntil: 'load' });
const version = await page.evaluate(async () => {
  const reg = await navigator.serviceWorker.ready;
  for (let i = 0; i < 120 && !navigator.serviceWorker.controller; i++) await new Promise((r) => setTimeout(r, 500));
  const ch = new MessageChannel();
  return new Promise((r) => { ch.port1.onmessage = (e) => r(e.data.version); reg.active.postMessage({ type: 'GET_VERSION' }, [ch.port2]); });
});
if (!version) fail('no service worker version');
ok(`service worker active (${version})`);
const cached = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => [k, (await (await caches.open(k)).keys()).length]))));
ok(`caches: ${cached.map(([k, n]) => `${k} (${n})`).join(', ')}`);

await ctx.setOffline(true);
await page.reload({ waitUntil: 'load' });
await page.waitForTimeout(4000);
const offlinePage = await page.evaluate(() => document.title === 'TENZA HOVER' && !document.getElementById('root'));
if (offlinePage) fail('the offline page was shown instead of the game');
const started = await page.evaluate(() => (document.getElementById('root')?.childElementCount ?? 0) > 0);
if (!started) fail('the game did not start offline');
ok('the game starts offline from the cache');
const badge = await page.getByTestId('pwa-offline-badge').count();
ok(`offline badge in the HUD: ${badge ? 'shown' : 'not yet (start screen)'}`);

await browser.close();
server.kill();
console.log('PWA offline: OK');
