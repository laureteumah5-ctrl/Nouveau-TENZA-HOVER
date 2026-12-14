// HoverHome (npm test): the homes for sale, buying one with the player's
// money, one at a time, selling it back at 80 %, the GPS to its door, the
// save keeping it, the statement's line, the app's texts and previews.
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Minimal localStorage for Node (the save system reads the language)
const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
} as Storage;

const { createDefaultGameState, sanitizeGameState } = await import('../src/systems/SaveSystem');
const hh = await import('../src/systems/HoverHome');
const { RES_HOMES, RES_HOMES_FOR_SALE, homeAt } = await import('../src/data/residentialLots');
const { RES, insideResidential } = await import('../src/data/residential');
const { kindOf } = await import('../src/systems/moneyLog');
const { HOME_TRANSLATIONS } = await import('../src/utils/i18n_home');
const { PHONE_APPS, allAppsListed } = await import('../src/components/phone/apps');

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
};
console.log('HoverHome');

test('des maisons à vendre, de la moins chère à la plus chère ; aperçus du modèle', () => {
  const s = createDefaultGameState();
  const list = hh.homesForSale(s);
  assert.ok(list.length >= 20, `${list.length} homes for sale`);
  assert.equal(list.length, RES_HOMES_FOR_SALE.length);
  for (let i = 1; i < list.length; i++) assert.ok(list[i].price >= list[i - 1].price);
  assert.equal(hh.HOME_PREVIEWS.length, 7);
  // (relative paths: the page may be served from a sub-folder, like the online preview)
  for (const p of hh.HOME_PREVIEWS) assert.ok(!p.src.startsWith('/') && fs.existsSync(`public/${p.src}`), `${p.src} missing`);
});

test('acheter : l’argent, une seule maison à la fois, seulement celles à vendre', () => {
  const s0 = createDefaultGameState();
  const h = hh.homesForSale(s0)[0];
  assert.deepEqual(hh.buyHome({ ...s0, money: h.price - 1 }, h.id), { reason: 'money' });
  const notForSale = RES_HOMES.find((x) => !x.forSale)!;
  assert.deepEqual(hh.buyHome({ ...s0, money: 1e9 }, notForSale.id), { reason: 'not_for_sale' });
  assert.deepEqual(hh.buyHome({ ...s0, money: 1e9 }, 99999), { reason: 'not_for_sale' });
  const r = hh.buyHome({ ...s0, money: h.price + 500 }, h.id);
  assert.ok('state' in r);
  assert.equal(r.state.money, 500);
  assert.equal(r.state.ownedHome, h.id);
  assert.equal(hh.ownedHome(r.state)?.id, h.id);
  assert.ok(!hh.homesForSale(r.state).some((x) => x.id === h.id), 'one’s own home left out of the list');
  const other = hh.homesForSale(r.state)[0];
  assert.deepEqual(hh.buyHome({ ...r.state, money: 1e9 }, other.id), { reason: 'own_one' });
  assert.deepEqual(hh.buyHome({ ...r.state, money: 1e9 }, h.id), { reason: 'not_for_sale' });
});

test('revendre à 80 % ; le relevé note l’achat et la vente', () => {
  const s0 = createDefaultGameState();
  const h = hh.homesForSale(s0)[3];
  const bought = hh.buyHome({ ...s0, money: h.price }, h.id);
  assert.ok('state' in bought);
  const sold = hh.sellHome(bought.state)!;
  assert.equal(sold.amount, Math.round(h.price * 0.8));
  assert.equal(sold.state.money, sold.amount);
  assert.equal(sold.state.ownedHome, null);
  assert.equal(hh.sellHome(sold.state), null);
  assert.equal(kindOf({ ...s0, money: h.price }, bought.state, -h.price, ''), 'purchase');
  assert.equal(kindOf(bought.state, sold.state, sold.amount, ''), 'sale');
});

test('« Y aller » : devant la porte, dans le quartier, sur le terrain de la maison', () => {
  for (const h of RES_HOMES_FOR_SALE) {
    const at = hh.homeDoorstep(h);
    assert.ok(insideResidential(at.x, at.z));
    assert.equal(homeAt(at.x - RES.x, at.z - RES.z)?.id, h.id, `home ${h.id}: the doorstep on its lot`);
  }
});

test('la sauvegarde garde la maison (et oublie une maison qui n’est pas à vendre)', () => {
  const s0 = createDefaultGameState();
  const h = hh.homesForSale(s0)[1];
  const back = sanitizeGameState(JSON.parse(JSON.stringify({ ...s0, ownedHome: h.id })));
  assert.equal(back.ownedHome, h.id);
  const bad = RES_HOMES.find((x) => !x.forSale)!;
  assert.equal(sanitizeGameState(JSON.parse(JSON.stringify({ ...s0, ownedHome: bad.id }))).ownedHome, null);
  assert.equal(sanitizeGameState(JSON.parse(JSON.stringify({ ...s0, ownedHome: 'x' }))).ownedHome, null);
  assert.equal(sanitizeGameState(JSON.parse(JSON.stringify(s0))).ownedHome, null);
});

test('l’app : dans le téléphone, ses textes en français, anglais et espagnol', () => {
  assert.ok(allAppsListed());
  assert.ok(PHONE_APPS.some((a) => a.id === 'home' && a.appName === 'HoverHome'));
  const keys = Object.keys(HOME_TRANSLATIONS.fr);
  for (const l of ['en', 'es'] as const) assert.deepEqual(Object.keys(HOME_TRANSLATIONS[l]).sort(), [...keys].sort(), `${l}: keys`);
  for (const p of hh.HOME_PREVIEWS) assert.ok(keys.includes(`hh_prev_${p.id}`));
  for (const a of ['rouge', 'ardoise', 'bleu', 'sauge']) assert.ok(keys.includes(`hh_accent_${a}`));
  for (const r of ['money', 'own_one', 'not_for_sale']) assert.ok(keys.includes(`hh_err_${r}`));
});

console.log(`\n${passed} réussis, 0 échoués`);
