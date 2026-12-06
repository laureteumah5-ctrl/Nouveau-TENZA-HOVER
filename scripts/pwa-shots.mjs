// Store screenshots and the iOS startup picture for the PWA, made with the
// Playwright and Chromium already on the machine (no package added):
//
//   npm run build && npm start      (or npm run dev)
//   node scripts/pwa-shots.mjs [http://localhost:3000]
//
// writes public/screenshots/tenza-wide.webp (1280×720, the game in landscape),
// public/screenshots/tenza-narrow.webp (720×1280, the same picture cropped
// for a tall screen) and public/splash/startup-2732x2048.png (iPad landscape
// startup picture: #000 with splash.webp in the middle). The files it makes
// are committed.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const url = process.argv[2] || 'http://localhost:3000';

const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto(url, { waitUntil: 'load' });
// skip the intro, close what opens over the game at the first start (login, PC notice, tutorial)
await page.waitForTimeout(1500);
await page.mouse.click(640, 360);
await page.waitForTimeout(1500);
const BTN = /^(Passer|Skip|Omitir)|LANCER LE JEU|PLAY|JUGAR|JOUER|CONTINUER|INVITÉ|GUEST/i;
let calm = 0;
for (let i = 0; i < 40 && calm < 4; i++) {
  const ok = page.getByRole('button', { name: BTN }).first();
  const open = await page.getByRole('dialog').first().isVisible().catch(() => false);
  if (await ok.isVisible().catch(() => false)) { await ok.click().catch(() => undefined); calm = 0; }
  else if (open) { await page.keyboard.press('Escape'); calm = 0; }
  else calm++;
  await page.waitForTimeout(2500);
}
await page.waitForTimeout(6000);
const shot = await page.screenshot({ type: 'png' });

// Encoded in the page (WebP through a canvas): the wide shot, the tall crop, the startup picture
const out = await page.evaluate(async ({ png, splash }) => {
  const load = (src) => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = src; });
  const img = await load(`data:image/png;base64,${png}`);
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  c.width = 1280; c.height = 720;
  g.drawImage(img, 0, 0, 1280, 720);
  const wide = c.toDataURL('image/webp', 0.85);
  // tall: the middle of the picture (405 × 720), scaled up to 720 × 1280
  c.width = 720; c.height = 1280;
  g.drawImage(img, (1280 - 405) / 2, 0, 405, 720, 0, 0, 720, 1280);
  const narrow = c.toDataURL('image/webp', 0.85);
  // startup: black, the splash picture centred (contain, 80 % of the height)
  const sp = await load(splash);
  c.width = 2732; c.height = 2048;
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  const k = Math.min((c.width * 0.8) / sp.width, (c.height * 0.8) / sp.height);
  g.drawImage(sp, (c.width - sp.width * k) / 2, (c.height - sp.height * k) / 2, sp.width * k, sp.height * k);
  const startup = c.toDataURL('image/png');
  return { wide, narrow, startup };
}, { png: shot.toString('base64'), splash: `${url}/splash.webp` });

const save = (rel, dataUrl) => {
  const file = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
  console.log(rel, fs.statSync(file).size);
};
save('public/screenshots/tenza-wide.webp', out.wide);
save('public/screenshots/tenza-narrow.webp', out.narrow);
save('public/splash/startup-2732x2048.png', out.startup);
await browser.close();
