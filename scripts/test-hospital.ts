// Board fire and hospital (npm test): smoke below 15 %, the hospital's bill
// and the insurance's discounts, TENZA Assistance's repair (+20 … +98 % by the
// board), paying now or later (a debt +12 % a game day), the save.
import assert from 'node:assert/strict';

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
type GS = import('../src/types').GameState;
const h = await import('../src/systems/Hospital');
const { HOVERBOARD_MODELS } = await import('../src/data/hoverboards');
const { GAME_DAY_SEC } = await import('../src/systems/Loans');
const { kindOf } = await import('../src/systems/moneyLog');
const { FIRE_TRANSLATIONS } = await import('../src/utils/i18n_fire');
const { CITY_HOSPITAL, HOSPITAL_DOOR, HOSPITAL_EXIT, atHospitalDesk } = await import('../src/data/hospital');
const { getDistrict } = await import('../src/data/world');
const { blockFootprints } = await import('../src/data/cityLots');
const { SPAWN_POINT } = await import('../src/systems/SaveSystem');

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
};
console.log('Hôpital');

const normal = HOVERBOARD_MODELS.filter((b) => !b.isIndestructible && b.price > 0);
const cheapest = normal.reduce((a, b) => (b.price < a.price ? b : a));
const dearest = normal.reduce((a, b) => (b.price > a.price ? b : a));

const normal0 = normal.find((b) => !b.wheelInches)!;
test('sous 15 % : plus de lévitation, elle frotte la route et fume en roulant', () => {
  const b = normal0.id;
  assert.equal(h.scrapesGround(b, 14.9), true);
  assert.equal(h.scrapesGround(b, 15), false);
  assert.equal(h.scrapesGround(b, 0), false, 'brûlée : elle ne roule plus');
  assert.equal(h.startsSmoking(b, 12, 20), true);
  assert.equal(h.startsSmoking(b, 12, 1), false, 'à l’arrêt : pas de frottement');
  const ind = HOVERBOARD_MODELS.find((x) => x.isIndestructible);
  if (ind) assert.equal(h.scrapesGround(ind.id, 5), false);
  const wheels = HOVERBOARD_MODELS.find((x) => x.wheelInches);
  if (wheels) assert.equal(h.scrapesGround(wheels.id, 5), false, 'sur roues : pas de feu');
  // (faster, sooner on fire: ×1 … ×2)
  assert.equal(h.heatRate(3), 1);
  assert.equal(h.heatRate(30), 2);
  assert.equal(h.heatRate(80), 2);
  assert.ok(h.heatRate(15) > 1 && h.heatRate(15) < 2);
});

test('hôpital : 1 000 $, −5 % / −10 % / −68 % avec l’assurance', () => {
  assert.equal(h.hospitalBill(null).total, 1000);
  assert.equal(h.hospitalBill('basic').total, 950);
  assert.equal(h.hospitalBill('confort').total, 900);
  assert.equal(h.hospitalBill('elite').total, 320);
});

test('réparation : de +20 % (la moins chère) à +98 % (la plus chère)', () => {
  assert.equal(h.repairExtra(cheapest.id), 0.2);
  assert.equal(h.repairExtra(dearest.id), 0.98);
  assert.equal(h.repairBill(cheapest.id).total, 1200);
  assert.equal(h.repairBill(dearest.id).total, 1980);
  for (const b of normal) {
    const x = h.repairExtra(b.id);
    assert.ok(x >= 0.2 && x <= 0.98, `${b.name}: ${x}`);
  }
  const sorted = [...normal].sort((a, b) => a.price - b.price);
  for (let i = 1; i < sorted.length; i++) assert.ok(h.repairExtra(sorted[i].id) >= h.repairExtra(sorted[i - 1].id));
});

test('la planche brûlée tombe à 0 % ; payée tout de suite, elle est réparée', () => {
  const id = cheapest.id;
  let s: GS = { ...createDefaultGameState(), money: 5000, equippedHoverboardId: id, ownedHoverboardIds: [0, id], isMounted: true, boardHealth: 10 };
  s = h.burnBoard(s, id);
  assert.equal(s.boardHealth, 0);
  assert.equal(s.isMounted, false);
  assert.deepEqual(s.partsCondition, { thruster: 0, levitation: 0, coupling: 0 });
  s = { ...s, pendingBill: h.repairBill(id) };
  const paid = h.payBillNow(s)!;
  assert.equal(paid.money, 3800);
  assert.equal(paid.pendingBill, null);
  assert.equal(paid.boardHealth, 100);
  assert.equal(h.payBillNow({ ...s, money: 100 }), null, 'pas assez d’argent');
});

test('payée plus tard : une dette qui monte de 12 % par jour de jeu', () => {
  let s: GS = { ...createDefaultGameState(), money: 0, totalPlayTimeSec: 600, pendingBill: h.hospitalBill(null) };
  s = h.deferBill(s);
  assert.equal(s.pendingBill, null);
  assert.equal(s.debts!.length, 1);
  const d = s.debts![0];
  assert.equal(h.debtValue(d, 600 + GAME_DAY_SEC - 1), 1000);
  assert.equal(h.debtValue(d, 600 + GAME_DAY_SEC), 1120);
  assert.equal(h.debtValue(d, 600 + 2 * GAME_DAY_SEC), 1254.4);
  // paid back from HoverBank
  const later = { ...s, totalPlayTimeSec: 600 + GAME_DAY_SEC, money: 2000 };
  assert.equal(h.totalDebt(later), 1120);
  const back = h.payDebt(later, d.id)!;
  assert.equal(back.money, 880);
  assert.equal(back.debts!.length, 0);
  assert.equal(h.payDebt({ ...later, money: 10 }, d.id), null);
  assert.equal(kindOf(later, back, -1120, ''), 'loan');
});

test('une réparation remise à plus tard répare quand même la planche', () => {
  const id = dearest.id;
  let s: GS = { ...createDefaultGameState(), equippedHoverboardId: id, ownedHoverboardIds: [0, id] };
  s = { ...h.burnBoard(s, id), pendingBill: h.repairBill(id) };
  s = h.deferBill(s);
  assert.equal(s.boardHealth, 100);
  assert.equal(s.debts![0].amount, 1980);
  assert.equal(s.debts![0].kind, 'repair');
});

test('la sauvegarde garde dettes et facture ; rejette le reste', () => {
  const s = { ...createDefaultGameState(), pendingBill: h.hospitalBill('elite'), debts: [{ id: 'd1', kind: 'repair' as const, boardId: 1, amount: 1500, sinceSec: 30 }] };
  const back = sanitizeGameState(JSON.parse(JSON.stringify(s)));
  assert.equal(back.pendingBill?.total, 320);
  assert.equal(back.debts?.length, 1);
  assert.deepEqual(h.sanitizeDebts([{ id: 1 }, null, { id: 'x', kind: 'boom', amount: 3, sinceSec: 0, boardId: 0 }]), []);
  assert.equal(h.sanitizeBill({ kind: 'hospital', total: -4 }), null);
});

test('santé du joueur : −3 % par chute, −6 % pour une grosse ; soins à 10 $ le %', () => {
  assert.equal(h.fallInjury('balance', 0), 3);
  assert.equal(h.fallInjury('impact', 12), 3);
  assert.equal(h.fallInjury('impact', 25), 6);
  assert.equal(h.fallInjury('landing', 5), 6);
  let s: GS = { ...createDefaultGameState(), subscriptionTier: null };
  assert.equal(h.playerHealth(s), 100);
  assert.equal(h.careBill(s), null, 'rien à soigner');
  s = h.injure(h.injure(s, 6), 3);
  assert.equal(h.playerHealth(s), 91);
  assert.equal(h.playerHealth(h.injure({ ...s, playerHealth: 2 }, 6)), 0, 'jamais sous 0');
  const bill = h.careBill(s)!;
  assert.equal(bill.kind, 'care');
  assert.equal(bill.total, 90);
  assert.equal(h.careBill({ ...s, subscriptionTier: 'elite' })!.total, 28.8, 'Élite : −68 %');
  const paid = h.payBillNow({ ...s, money: 500, pendingBill: bill })!;
  assert.equal(paid.playerHealth, 100);
  assert.equal(paid.money, 410);
  const later = h.deferBill({ ...s, pendingBill: bill });
  assert.equal(later.playerHealth, 100);
  assert.equal(later.debts![0].kind, 'care');
  // out of the hospital (fainted or burnt): 100 %
  assert.equal(h.deferBill({ ...s, playerHealth: 0, pendingBill: h.hospitalBill(null, 'injury') }).playerHealth, 100);
  assert.equal(h.hospitalBill(null, 'injury').cause, 'injury');
  assert.equal(h.sanitizeBill(JSON.parse(JSON.stringify(bill)))!.fromHealth, 91);
  const back = sanitizeGameState(JSON.parse(JSON.stringify({ ...s, playerHealth: 37 })));
  assert.equal(back.playerHealth, 37);
});

test('l’Hôpital TENZA : son pâté de maisons au centre-ville, le comptoir devant les portes', () => {
  assert.equal(getDistrict(CITY_HOSPITAL.x, CITY_HOSPITAL.z), 'hospital');
  assert.equal(blockFootprints(CITY_HOSPITAL.x, CITY_HOSPITAL.z).length, 0, 'pas d’immeuble de la ville dessus');
  assert.ok(Math.hypot(CITY_HOSPITAL.x - SPAWN_POINT.x, CITY_HOSPITAL.z - SPAWN_POINT.z) < 120, 'près du départ');
  assert.ok(atHospitalDesk(HOSPITAL_DOOR.x, HOSPITAL_DOOR.z + 2));
  assert.ok(!atHospitalDesk(HOSPITAL_DOOR.x, HOSPITAL_DOOR.z - 3), 'pas dans le mur');
  assert.ok(!atHospitalDesk(HOSPITAL_EXIT.x, HOSPITAL_EXIT.z), 'on sort plus loin que le comptoir');
  assert.ok(HOSPITAL_EXIT.z > HOSPITAL_DOOR.z && HOSPITAL_EXIT.z < CITY_HOSPITAL.z + 18, 'sortie sur le parvis');
});

test('textes en français, anglais et espagnol', () => {
  const keys = Object.keys(FIRE_TRANSLATIONS.fr);
  for (const l of ['en', 'es'] as const) assert.deepEqual(Object.keys(FIRE_TRANSLATIONS[l]).sort(), [...keys].sort());
  assert.match(FIRE_TRANSLATIONS.fr.n_bill_repair_paid, /répar/i);
  assert.match(FIRE_TRANSLATIONS.en.n_bill_repair_paid, /repair/i);
});

console.log(`  ${passed} tests OK`);
