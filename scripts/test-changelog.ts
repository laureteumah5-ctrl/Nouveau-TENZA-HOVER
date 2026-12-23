// The journal of the updates (npm test): an entry for the version going out,
// in order, in the three languages; CHANGELOG.md up to date; who sees it when.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const store = new Map<string, string>();
Object.assign(globalThis, { __APP_VERSION__: '2.44.0', localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) } });
const { CHANGELOG, compareVersions, releasesSince } = await import('../src/data/changelog');
const { changelogMd } = await import('./changelog');
const { newsSince, markNewsSeen } = await import('../src/systems/whatsNew');
const { t } = await import('../src/utils/i18n');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { version: string };
assert.equal(compareVersions(CHANGELOG[0].version, version), 0, `src/data/changelog.ts needs an entry for ${version}`);
for (let i = 1; i < CHANGELOG.length; i++) {
  assert.equal(compareVersions(CHANGELOG[i].version, CHANGELOG[i - 1].version), -1, `${CHANGELOG[i].version}: the newest first, once each`);
  assert.ok(CHANGELOG[i].date <= CHANGELOG[i - 1].date);
}
for (const r of CHANGELOG) {
  assert.match(r.date, /^20\d\d-\d\d-\d\d$/);
  assert.ok(r.changes.length > 0);
  for (const c of r.changes) for (const l of ['fr', 'en', 'es'] as const) assert.ok(c[l].length > 8, `${r.version} (${l})`);
}
assert.equal(fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8'), changelogMd(), 'run: npx tsx scripts/changelog.ts');
assert.deepEqual(releasesSince('2.41', '2.43').map((r) => r.version), ['2.43', '2.42']);
assert.equal(compareVersions('2.9', '2.10'), -1);
for (const l of ['fr', 'en', 'es'] as const) for (const k of ['title', 'updated', 'now', 'new', 'better', 'fix', 'all', 'ok', 'close']) assert.notEqual(t(`news_${k}`, l), `news_${k}`);
// a new player: nothing to catch up on; one who played before: once; after the next update: since the last seen
assert.equal(newsSince(false), null);
assert.equal(newsSince(true), null, 'seen');
store.clear();
assert.equal(newsSince(true), '');
markNewsSeen();
assert.equal(newsSince(true), null);
store.set('TENZA_NEWS_SEEN', '2.42');
assert.equal(newsSince(true), '2.42');
console.log(`Journal des mises à jour : ${CHANGELOG.length} versions, tout est bon`);
