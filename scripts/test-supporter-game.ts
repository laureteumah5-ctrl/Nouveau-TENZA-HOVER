// Pack Supporter, côté jeu : verrouillage, équiper / retirer chaque objet,
// crédit de personnalisation (une seule fois, payé en premier, hors valeur
// de revente), remboursement, sauvegardes (anciennes comprises), aucun
// avantage de stats, traînée lumineuse (qualité, opacité, triangles),
// visière, textes. Lancé par : npm test
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

// localStorage minimal pour Node (rien n'est écrit dans les vraies sauvegardes)
const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
} as Storage;

const { createDefaultGameState, extractPersisted, sanitizeGameState } = await import('../src/systems/SaveSystem');
const rules = await import('../src/systems/GameRules');
const sup = await import('../src/systems/Supporter');
const { getDecalBonus, getThrusterBonus, getEffectiveStats, getGameplayModifiers } = await import('../src/utils/stats');
const acc = await import('../src/data/accessories');
const { ALL_BOARDS, HOVERBOARD_MODELS, SUPPORTER_BOARD, SUPPORTER_BOARD_ID: ECLAT, getHoverboard } = await import('../src/data/hoverboards');
const { QUALITY_PROFILES } = await import('../src/game/engine/quality');
const trailMod = await import('../src/game/engine/SupporterTrail');
const grime = await import('../src/game/engine/GrimeFilm');
const { OFFLINE_MODELS, OFFLINE_TEXTURES } = await import('../src/pwa/offlineAssets');
const { SUPPORTER_TRANSLATIONS } = await import('../src/utils/i18n_supporter');
const { sanitizePresence } = await import('../src/multiplayer/protocol');
const { newYearReward, redeemCode, shopTotalBeforeTax } = await import('../src/systems/Codes');
const { shopRefusalKey } = await import('../src/systems/shopApply');
const THREE = await import('three');
const { LOOK_OPTIONS } = await import('../src/data/character');
type GS = ReturnType<typeof createDefaultGameState>;

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`  ✗ ${name}\n    ${(e as Error).message.split('\n').join('\n    ')}`);
  }
}

const V = acc.SUPPORTER_VISOR_ID;
const SKIN = sup.SUPPORTER_PATTERN;
const TRAIL = sup.SUPPORTER_GLOW;
const second = HOVERBOARD_MODELS.find((b) => b.id !== 0)!.id;
const base = (patch: Partial<GS> = {}): GS => ({ ...createDefaultGameState(), money: 500, ownedHoverboardIds: [0, second], ...patch });
const ok = (r: ReturnType<typeof rules.buyCustomization>) => {
  assert.ok(r.ok, `refusé : ${'reason' in r ? r.reason : ''}`);
  return (r as { state: GS }).state;
};
const custOf = (s: GS, id = s.equippedHoverboardId) => s.boardCustomizations?.[id] || s.customization;
/** La première couleur payante d'une partie du personnage. */
function firstPaidLook() {
  for (const { part, options } of LOOK_OPTIONS) {
    const o = options.find((x) => x.price > 0);
    if (o) return { part, color: o.color };
  }
  throw new Error('aucune couleur payante');
}
/** Le pack activé (comme après le statut du serveur), avec le crédit réclamé. */
const withPack = (s: GS, credit = 10_000) => sup.addSupporterCredit(sup.applySupporterStatus(s, { active: true, since: 1_765_000_000_000 }), credit);

console.log('\nPack Supporter (jeu)');

test('sans pack : skin, traînée et visière verrouillés (visibles, « Pack Supporter »)', () => {
  const s = base();
  assert.equal(sup.isSupporter(s), false);
  for (const k of sup.SUPPORTER_KEYS) assert.equal(rules.isCustomizationUnlocked(s, k), false, k);
  const r1 = rules.buyCustomization(s, SKIN.key, 0, { decalPattern: SKIN.id });
  assert.deepEqual(r1, { ok: false, reason: 'supporter' });
  const r2 = rules.buyCustomization(s, TRAIL.key, 0, { thrusterGlow: TRAIL.id });
  assert.deepEqual(r2, { ok: false, reason: 'supporter' });
  // la visière ne s'achète pas (prix 0 : sinon elle serait gratuite)
  assert.deepEqual(rules.buyAccessory(s, V), { ok: false, reason: 'supporter' });
  assert.equal(rules.toggleAccessory(s, V), s);
  assert.equal(shopRefusalKey('supporter'), 'supporter_locked');
});

test('pack activé : la visière arrive (non équipée), skin et traînée débloqués sur toutes les planches', () => {
  const s = sup.applySupporterStatus(base(), { active: true, since: 1_765_000_000_000 });
  assert.equal(sup.isSupporter(s), true);
  assert.ok(s.ownedAccessoryIds.includes(V));
  assert.ok(!(s.equippedAccessoryIds || []).includes(V));
  for (const board of [0, second]) {
    const on = { ...s, equippedHoverboardId: board };
    for (const k of sup.SUPPORTER_KEYS) assert.equal(rules.isCustomizationUnlocked(on, k), true, `${k} sur ${board}`);
  }
  // la planche TENZA ÉCLAT arrive au garage ; rien d'autre ne change
  assert.equal(s.money, 500);
  assert.equal(s.equippedHoverboardId, 0);
  assert.deepEqual(s.ownedHoverboardIds, [0, second, ECLAT]);
  // même statut une 2e fois : même état (rien à sauvegarder)
  assert.equal(sup.applySupporterStatus(s, { active: true, since: 1_765_000_000_000 }), s);
});

test('TENZA ÉCLAT : planche du pack, neuve, chargée, rapide ; ni vendue, ni revendue, ni comptée dans la boutique', () => {
  assert.equal(getHoverboard(ECLAT), SUPPORTER_BOARD);
  assert.equal(SUPPORTER_BOARD.name, 'TENZA ÉCLAT');
  assert.ok(!HOVERBOARD_MODELS.some((b) => b.id === ECLAT), 'pas en magasin');
  assert.equal(new Set(ALL_BOARDS.map((b) => b.id)).size, ALL_BOARDS.length);
  // plus rapide que tout ce qui se vend moins de 100 000 $, et au maximum en accélération et maniabilité
  for (const b of HOVERBOARD_MODELS) if (b.price < 100_000) assert.ok(SUPPORTER_BOARD.maxSpeedKmh > b.maxSpeedKmh, b.name);
  assert.deepEqual([SUPPORTER_BOARD.accelerationLevel, SUPPORTER_BOARD.handlingLevel], [10, 10]);
  assert.deepEqual(rules.buyHoverboard({ ...base(), money: 1e9 }, ECLAT), { ok: false, reason: 'supporter' });
  const s = withPack(base());
  assert.equal(s.hoverboardBatteries?.[ECLAT], SUPPORTER_BOARD.autonomyKm);
  assert.equal(s.hoverboardHealths?.[ECLAT], 100);
  assert.equal(s.autopilotModules?.[ECLAT], 'pro');
  // son propre plateau au départ ; le motif néon reste au choix
  assert.equal(custOf(s, ECLAT)!.decalPattern, 'standard');
  assert.equal(rules.canSellHoverboard(ECLAT), false);
  assert.deepEqual(rules.sellHoverboard(s, ECLAT), { ok: false, reason: 'invalid' });
  // gardée par la sauvegarde
  const back = sanitizeGameState(JSON.parse(JSON.stringify(extractPersisted({ ...s, equippedHoverboardId: ECLAT }))));
  assert.ok(back.ownedHoverboardIds.includes(ECLAT));
  assert.equal(back.equippedHoverboardId, ECLAT);
  // une sauvegarde sans pack ne la garde pas
  const cheat = sanitizeGameState({ ...JSON.parse(JSON.stringify(extractPersisted({ ...base(), ownedHoverboardIds: [0, second, ECLAT], equippedHoverboardId: ECLAT }))) });
  assert.ok(!cheat.ownedHoverboardIds.includes(ECLAT));
  assert.equal(cheat.equippedHoverboardId, 0);
});

test('TENZA ÉCLAT remboursée : reprise, le joueur retrouve la planche de départ et sa batterie', () => {
  const s = withPack({ ...base(), hoverboardBatteries: { 0: 12 } });
  const on = { ...s, equippedHoverboardId: ECLAT, currentBatteryKm: 321, isMounted: true };
  const r = sup.applySupporterStatus(on, { active: false, since: 0 });
  assert.deepEqual(r.ownedHoverboardIds, [0, second]);
  assert.equal(r.equippedHoverboardId, 0);
  assert.equal(r.currentBatteryKm, 12);
  assert.equal(r.isMounted, false);
  assert.equal(r.money, on.money);
});

test('TENZA ÉCLAT : les deux fichiers du créateur (complet et léger), aux conventions du jeu', () => {
  for (const [f, max, tris] of [['tenza-eclat-supporter', 4_000_000, 100_000], ['tenza-eclat-supporter-leger', 900_000, 16_000]] as const) {
    const glb = readFileSync(`public/models/${f}.glb`);
    assert.equal(glb.toString('latin1', 0, 4), 'glTF');
    assert.ok(glb.length < max, `${f} : ${glb.length} octets`);
    const j = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
    assert.ok(j.buffers.every((b: { uri?: string }) => b.uri === undefined), 'tout dans le fichier');
    const names: string[] = j.nodes.map((n: { name: string }) => n.name);
    for (const n of ['wings', 'Panache_Turbine_Avant', 'Turbine_Avant_Pivot', 'Plateau_Cristal']) assert.ok(names.includes(n), `${f} : ${n}`);
    assert.ok(j.animations.some((a: { name: string }) => a.name === 'Rotors_Spin'));
    assert.ok(j.materials.some((m: { name: string }) => /Plateau_(Carbone|Degrade)/.test(m.name)), 'zone des motifs');
    let t = 0;
    for (const m of j.meshes) for (const p of m.primitives) t += j.accessors[p.indices].count / 3;
    assert.ok(t < tris, `${f} : ${t} triangles`);
    assert.ok(OFFLINE_MODELS.includes(`models/${f}.glb`));
  }
  assert.ok(existsSync('src/assets/hoverboards/tenza-eclat.webp'));
});

test('équiper puis retirer chaque objet : skin, traînée, visière', () => {
  let s = withPack(base(), 0);
  s = ok(rules.buyCustomization(s, SKIN.key, 0, { decalPattern: SKIN.id }));
  assert.equal(custOf(s)!.decalPattern, 'supporter_neon');
  s = ok(rules.buyCustomization(s, TRAIL.key, 0, { thrusterGlow: TRAIL.id }));
  assert.equal(custOf(s)!.thrusterGlow, 'supporter_trail');
  s = rules.toggleAccessory(s, V);
  assert.ok(s.equippedAccessoryIds.includes(V));
  // une seule visière à la fois
  s = { ...s, ownedAccessoryIds: [...s.ownedAccessoryIds, 9] };
  s = rules.toggleAccessory(s, 9);
  assert.ok(s.equippedAccessoryIds.includes(9) && !s.equippedAccessoryIds.includes(V));
  s = rules.toggleAccessory(s, V);
  assert.ok(s.equippedAccessoryIds.includes(V) && !s.equippedAccessoryIds.includes(9));
  // retirer
  s = ok(rules.buyCustomization(s, 'pattern_standard', 0, { decalPattern: 'standard' }));
  s = ok(rules.buyCustomization(s, 'thruster_standard', 0, { thrusterGlow: 'standard' }));
  s = rules.toggleAccessory(s, V);
  assert.equal(custOf(s)!.decalPattern, 'standard');
  assert.equal(custOf(s)!.thrusterGlow, 'standard');
  assert.ok(!s.equippedAccessoryIds.includes(V));
  assert.equal(s.money, 500);
  assert.equal(s.boardCustomizationSpent?.[s.equippedHoverboardId] ?? 0, 0);
});

test('crédit de 10 000 $ : payé en premier, seulement pour la personnalisation, hors valeur de revente', () => {
  let s = withPack(base());
  assert.equal(sup.supporterCredit(s), 10_000);
  assert.equal(sup.customizationBudget(s), 10_500);
  const sellBefore = rules.getSellPrice(s, 0);
  const price = rules.priceTtc(s, 'customization', 600);
  s = ok(rules.buyCustomization(s, 'thruster_cosmic_tachyon', 600, { thrusterGlow: 'cosmic_tachyon' }));
  assert.equal(s.money, 500, 'l’argent ne bouge pas');
  assert.equal(sup.supporterCredit(s), Math.round((10_000 - price) * 100) / 100);
  assert.equal(s.boardCustomizationSpent?.[0] ?? 0, 0, 'le crédit ne compte pas dans la revente');
  assert.equal(rules.getSellPrice(s, 0), sellBefore);
  // une couleur du personnage aussi
  const look = firstPaidLook();
  const credit0 = sup.supporterCredit(s);
  const r = rules.buyLook(s, look.part, look.color);
  assert.ok(r.ok);
  const s2 = (r as { state: GS }).state;
  assert.equal(s2.money, 500);
  assert.ok(sup.supporterCredit(s2) < credit0);
  // le crédit ne paie ni planche, ni accessoire, ni amélioration
  const a = acc.ACCESSORY_MODELS.find((x) => x.price > 0 && rules.priceTtc(s, 'accessory', x.price) <= 10_000 && x.id !== 7)!;
  assert.equal(rules.buyAccessory({ ...s, money: 0 }, a.id).ok, false);
});

test('crédit plus petit que le prix : le reste en argent (et seulement lui compte à la revente)', () => {
  let s = withPack(base({ money: 1000 }), 10);
  const price = rules.priceTtc(s, 'customization', 600);
  s = ok(rules.buyCustomization(s, 'thruster_cosmic_tachyon', 600, { thrusterGlow: 'cosmic_tachyon' }));
  const fromMoney = Math.round((price - 10) * 100) / 100;
  assert.equal(sup.supporterCredit(s), 0);
  assert.equal(s.money, Math.round((1000 - fromMoney) * 100) / 100);
  assert.equal(s.boardCustomizationSpent?.[0], fromMoney);
  // pas assez d'argent ni de crédit : refusé, rien ne change
  const poor = withPack(base({ money: 1 }), 1);
  assert.deepEqual(rules.buyCustomization(poor, 'thruster_cosmic_tachyon', 600, { thrusterGlow: 'cosmic_tachyon' }), { ok: false, reason: 'funds' });
});

test('le bonus n’est remis qu’une fois (le statut seul n’ajoute jamais de crédit)', () => {
  let s = withPack(base());
  for (let i = 0; i < 3; i++) s = sup.applySupporterStatus(s, { active: true, since: 1_765_000_000_000 });
  assert.equal(sup.supporterCredit(s), 10_000);
  // sans pack, le crédit réclamé ne s'ajoute pas
  assert.equal(sup.supporterCredit(sup.addSupporterCredit(base(), 10_000)), 0);
  assert.equal(sup.supporterCredit(sup.addSupporterCredit(s, -5)), 10_000);
});

test('remboursement (pack retiré) : tout se reverrouille, le crédit passe à 0, le reste ne bouge pas', () => {
  let s = withPack(base());
  s = ok(rules.buyCustomization(s, SKIN.key, 0, { decalPattern: SKIN.id }));
  s = ok(rules.buyCustomization(s, TRAIL.key, 0, { thrusterGlow: TRAIL.id }));
  s = ok(rules.buyCustomization(s, 'color_#ec4899', 15, { customLedColor: '#ec4899' }));
  s = rules.toggleAccessory(s, V);
  // le skin aussi sur l'autre planche
  s = ok(rules.buyCustomization({ ...s, equippedHoverboardId: second }, SKIN.key, 0, { decalPattern: SKIN.id }));
  s = { ...s, equippedHoverboardId: 0 };
  const r = sup.applySupporterStatus(s, { active: false, since: 0 });
  assert.equal(sup.isSupporter(r), false);
  assert.equal(r.supporter?.credit, 0);
  assert.ok(!r.ownedAccessoryIds.includes(V) && !r.equippedAccessoryIds.includes(V));
  for (const id of [0, second]) {
    assert.equal(custOf(r, id)!.decalPattern, 'standard', `planche ${id}`);
    assert.notEqual(custOf(r, id)!.thrusterGlow, 'supporter_trail');
  }
  assert.equal(r.customization?.decalPattern, 'standard');
  // ce qui a été acheté reste (la couleur des LED), l'argent aussi
  assert.equal(custOf(r, 0)!.customLedColor, '#ec4899');
  assert.equal(r.money, s.money);
  for (const k of sup.SUPPORTER_KEYS) assert.equal(rules.isCustomizationUnlocked(r, k), false);
  // réactivé plus tard : de nouveau débloqué, sans nouveau crédit
  const again = sup.applySupporterStatus(r, { active: true, since: 1_766_000_000_000 });
  assert.equal(sup.isSupporter(again), true);
  assert.equal(sup.supporterCredit(again), 0);
  assert.ok(again.ownedAccessoryIds.includes(V));
  // un joueur sans pack : le statut « inactif » ne change rien
  const none = base();
  assert.equal(sup.applySupporterStatus(none, { active: false, since: 0 }), none);
});

test('sauvegarde et rechargement : le pack, la visière, le skin, la traînée et le crédit restent', () => {
  let s = withPack(base());
  s = ok(rules.buyCustomization(s, SKIN.key, 0, { decalPattern: SKIN.id }));
  s = ok(rules.buyCustomization(s, TRAIL.key, 0, { thrusterGlow: TRAIL.id }));
  s = rules.toggleAccessory(s, V);
  const back = sanitizeGameState(JSON.parse(JSON.stringify(extractPersisted(s))));
  assert.deepEqual(back.supporter, { active: true, since: 1_765_000_000_000, credit: 10_000 });
  assert.ok(back.ownedAccessoryIds.includes(V) && back.equippedAccessoryIds.includes(V));
  assert.equal(custOf(back)!.decalPattern, 'supporter_neon');
  assert.equal(custOf(back)!.thrusterGlow, 'supporter_trail');
  assert.equal(back.money, s.money);
});

test('badge « SUPPORTER » : affiché d’office, masqué puis réaffiché, gardé à la sauvegarde et au retour du serveur', () => {
  const none = base();
  assert.equal(sup.showsSupporterBadge(none), false);
  assert.equal(sup.setSupporterBadge(none, true), none, 'sans pack, rien ne change');
  let s = withPack(base());
  assert.equal(sup.showsSupporterBadge(s), true, 'affiché dès l’activation');
  assert.equal(sup.setSupporterBadge(s, true), s, 'déjà affiché : même état');
  s = sup.setSupporterBadge(s, false);
  assert.equal(sup.showsSupporterBadge(s), false);
  assert.equal(s.supporter!.credit, 10_000, 'le crédit ne bouge pas');
  // sauvegarde, puis le serveur reconfirme le pack (même date ou nouvelle date)
  let back = sanitizeGameState(JSON.parse(JSON.stringify(extractPersisted(s))));
  assert.equal(sup.showsSupporterBadge(back), false, 'masqué après rechargement');
  back = sup.applySupporterStatus(back, { active: true, since: 1_765_000_000_000 });
  back = sup.applySupporterStatus(back, { active: true, since: 1_766_000_000_000 });
  assert.equal(sup.showsSupporterBadge(back), false, 'masqué après le statut du serveur');
  back = sup.setSupporterBadge(back, true);
  assert.equal(sup.showsSupporterBadge(back), true);
  assert.equal(back.supporter!.hideBadge, undefined);
  // pack retiré : plus de badge ; réactivé : de nouveau affiché
  let gone = sup.applySupporterStatus(s, { active: false, since: 0 });
  assert.equal(sup.showsSupporterBadge(gone), false);
  gone = sup.applySupporterStatus(gone, { active: true, since: 1_767_000_000_000 });
  assert.equal(sup.showsSupporterBadge(gone), true, 'réactivé : badge affiché');
  // sauvegarde trafiquée : « hideBadge » sans pack n’est pas gardé
  assert.equal(sup.sanitizeSupporter({ active: false, credit: 5, hideBadge: true })!.hideBadge, undefined);
});

test('sauvegarde sans pack actif : les objets du pack sont retirés (rien d’autre)', () => {
  const raw = extractPersisted(withPack(base()));
  const forged = JSON.parse(JSON.stringify({
    ...raw, supporter: { active: false, since: 0, credit: 99_999 },
    equippedAccessoryIds: [V], ownedAccessoryIds: [V, 2],
    boardCustomizations: { 0: { ...createDefaultGameState().customization, decalPattern: 'supporter_neon', thrusterGlow: 'supporter_trail', customLedColor: '#ec4899' } },
  }));
  const s = sanitizeGameState(forged);
  assert.equal(s.supporter?.active, false);
  assert.equal(s.supporter?.credit, 0);
  assert.deepEqual(s.ownedAccessoryIds, [2]);
  assert.deepEqual(s.equippedAccessoryIds, []);
  assert.equal(custOf(s, 0)!.decalPattern, 'standard');
  assert.equal(custOf(s, 0)!.thrusterGlow, 'standard');
  assert.equal(custOf(s, 0)!.customLedColor, '#ec4899');
  // valeurs cassées
  assert.equal(sanitizeGameState({ supporter: 'oui' }).supporter, undefined);
  assert.deepEqual(sanitizeGameState({ supporter: { active: true, since: 'x', credit: -50 } }).supporter, { active: true, since: 0, credit: 0 });
  assert.equal(sanitizeGameState({ supporter: { active: true, since: 5, credit: 1e12 } }).supporter?.credit, 1e6);
});

test('anciennes sauvegardes (sans « supporter ») : chargées comme avant', () => {
  const old = {
    money: 1234.5, ownedHoverboardIds: [0, second], equippedHoverboardId: second, ownedAccessoryIds: [0, 8], equippedAccessoryIds: [0, 8],
    boardCustomizations: { [second]: { customLedColor: '#10b981', decalPattern: 'tron_light', thrusterGlow: 'hyper_plasma', headlightLevel: 3, headlightColor: '#ffffff' } },
    unlockedLooks: [], redeemedCodes: ['NOEL'],
  };
  const s = sanitizeGameState(JSON.parse(JSON.stringify(old)));
  assert.equal(s.supporter, undefined);
  assert.equal(s.money, 1234.5);
  assert.deepEqual(s.ownedAccessoryIds, [0, 8]);
  assert.deepEqual(s.equippedAccessoryIds, [0, 8]);
  assert.equal(custOf(s, second)!.decalPattern, 'tron_light');
  assert.equal(custOf(s, second)!.thrusterGlow, 'hyper_plasma');
  assert.deepEqual(s.redeemedCodes, ['NOEL']);
  assert.ok(!('supporter' in extractPersisted(s)));
});

test('aucun avantage : skin, traînée et visière ne changent ni vitesse, ni autonomie, ni conduite', () => {
  assert.deepEqual(getDecalBonus('supporter_neon'), { speed: 0, autonomy: 0 });
  assert.deepEqual(getThrusterBonus('supporter_trail'), { speed: 0, autonomy: 0 });
  assert.deepEqual(acc.ACCESSORY_EFFECTS[V], {});
  const plain = withPack(base());
  let dressed = ok(rules.buyCustomization(plain, SKIN.key, 0, { decalPattern: SKIN.id }));
  dressed = ok(rules.buyCustomization(dressed, TRAIL.key, 0, { thrusterGlow: TRAIL.id }));
  dressed = rules.toggleAccessory(dressed, V);
  assert.deepEqual(getEffectiveStats(dressed), getEffectiveStats(plain));
  assert.deepEqual(getGameplayModifiers(dressed), getGameplayModifiers(plain));
});

test('visière Supporter : le fichier du créateur, son reflet animé, hors boutiques, hors ligne', () => {
  assert.equal(acc.VISOR_FILES[V], 'models/visiere-supporter.glb');
  assert.equal(acc.getAccessory(V)?.category, 'visor');
  assert.ok(!acc.ACCESSORY_MODELS.some((a) => a.id === V), 'pas vendue en magasin');
  const glb = readFileSync(`public/${acc.VISOR_FILES[V]}`);
  assert.equal(glb.toString('latin1', 0, 4), 'glTF');
  const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
  assert.deepEqual((json.animations ?? []).map((x: { name: string }) => x.name), ['Supporter_Reflet']);
  assert.ok(!(json.extensionsUsed ?? []).includes('EXT_meshopt_compression') && !(json.extensionsUsed ?? []).includes('KHR_draco_mesh_compression'));
  assert.ok(json.buffers.every((b: { uri?: string }) => b.uri === undefined), 'tout dans le fichier');
  assert.ok(glb.length < 200_000, `${glb.length} octets`);
  assert.ok(OFFLINE_MODELS.includes('models/visiere-supporter.glb'));
  for (const f of ['textures/supporter-skin-neon-motif.webp', 'textures/supporter-skin-neon-logo.webp']) {
    assert.ok(OFFLINE_TEXTURES.includes(f), f);
    const b = readFileSync(`public/${f}`);
    assert.equal(b.toString('latin1', 0, 4), 'RIFF');
    assert.equal(b.toString('latin1', 8, 12), 'WEBP');
    assert.ok(b.length < 40_000);
  }
  for (const f of ['pack-apercu', 'skin', 'visiere', 'trainee']) assert.ok(existsSync(`src/assets/supporter/${f}.webp`), f);
});

test('skin sur les Hoverboard-X : la photo du motif (nez en haut) est lue à l’endroit, les motifs dessinés comme avant', () => {
  const st = new grime.GrimeState(new THREE.Object3D());
  assert.equal(st.uniforms.uMotifFlip.value, 0, 'sans motif');
  st.motif = new THREE.Texture();
  assert.equal(st.uniforms.uMotifFlip.value, 0, 'motif dessiné');
  assert.equal(st.uniforms.uMotifGlow.value, 0, 'peint, sans lumière');
  st.motif.flipY = false;
  st.motifGlow = 0.9;
  assert.equal(st.uniforms.uMotifFlip.value, 1);
  assert.equal(st.uniforms.uMotifGlow.value, 0.9);
});

test('traînée : segments selon la qualité (32 / 32 / 24 / 12 / 0), ≤ 64 triangles, 1 seul objet', () => {
  assert.deepEqual(
    (['ultra', 'high', 'standard', 'light', 'mobile'] as const).map((m) => QUALITY_PROFILES[m].supporterTrail),
    [32, 32, 24, 12, 0],
  );
  for (const n of [32, 24, 12]) {
    const scene = new THREE.Scene();
    const tr = new trailMod.SupporterTrail(scene, n);
    assert.equal(scene.children.length, 1);
    const idx = tr.mesh.geometry.getIndex()!;
    assert.ok(idx.count / 3 <= 64, `${idx.count / 3} triangles`);
    assert.equal(idx.count / 3, n * 2);
    const m = tr.mesh.material as import('three').MeshBasicMaterial;
    assert.equal(m.blending, THREE.AdditiveBlending);
    assert.equal(m.depthWrite, false);
    tr.dispose();
    assert.equal(scene.children.length, 0);
  }
});

test('traînée : opacité au plus 0,55, proportionnelle à la vitesse, 0 sous 0,08', () => {
  const { trailOpacity, TRAIL_MAX_OPACITY, TRAIL_MIN_RATIO } = trailMod;
  assert.equal(TRAIL_MAX_OPACITY, 0.55);
  assert.equal(TRAIL_MIN_RATIO, 0.08);
  assert.equal(trailOpacity(0), 0);
  assert.equal(trailOpacity(0.079), 0);
  assert.ok(Math.abs(trailOpacity(0.5) - 0.275) < 1e-9);
  assert.equal(trailOpacity(1), 0.55);
  assert.equal(trailOpacity(3), 0.55);
  // en vrai : visible en roulant, effacée à l'arrêt ou sans la traînée
  const tr = new trailMod.SupporterTrail(new THREE.Scene(), 24);
  for (let i = 0; i < 40; i++) tr.update(true, 0, 0, i * 0.3, 0, 12, 0.6);
  assert.equal(tr.mesh.visible, true);
  assert.ok(Math.abs((tr.mesh.material as import('three').MeshBasicMaterial).opacity - 0.33) < 1e-9);
  // ~3,4 m de long derrière la planche, à 15 cm du sol
  const pos = tr.mesh.geometry.getAttribute('position');
  let minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    minZ = Math.min(minZ, pos.getZ(i));
    maxZ = Math.max(maxZ, pos.getZ(i));
    assert.ok(Math.abs(pos.getY(i) - 0.15) < 1e-6);
  }
  assert.ok(maxZ - minZ > 3.2 && maxZ - minZ < 3.6, `${maxZ - minZ} m`);
  // à petite vitesse aussi (beaucoup d'images, petits pas)
  const slow = new trailMod.SupporterTrail(new THREE.Scene(), 32);
  for (let i = 0; i < 400; i++) slow.update(true, 0, 0, i * 0.02, 0, 1.2, 0.1);
  const sp = slow.mesh.geometry.getAttribute('position');
  let a0 = Infinity, a1 = -Infinity;
  for (let i = 0; i < sp.count; i++) { a0 = Math.min(a0, sp.getZ(i)); a1 = Math.max(a1, sp.getZ(i)); }
  assert.ok(a1 - a0 > 3.2 && a1 - a0 < 3.6, `${a1 - a0} m`);
  // la largeur : 0,80 m près de la planche, 0,10 m au bout
  assert.ok(Math.abs(Math.abs(sp.getX(0) - sp.getX(1)) - 0.8) < 1e-5);
  assert.ok(Math.abs(Math.abs(sp.getX(64) - sp.getX(65)) - 0.1) < 1e-5);
  tr.update(true, 0, 0, 12, 0, 0.5, 0.05);
  assert.equal(tr.mesh.visible, false);
  tr.update(false, 0, 0, 12, 0, 12, 0.9);
  assert.equal(tr.mesh.visible, false);
});

test('multijoueur : le skin néon se voit chez les autres (et rien d’inconnu ne passe)', () => {
  const p = { v: 1, code: 'ABCD-EFGH', name: 'A', color: '#ffffff', world: 'public', x: 0, y: 0, z: 0, h: 0, sp: 0, b: 0, led: '#00e0ff', dc: 'supporter_neon', m: 1, rg: 0, pw: 1, hl: 0, od: 0, ult: 0, st: 0, pi: 0, ro: 0, t: 1, req: [], acc: [], chat: [] };
  assert.equal(sanitizePresence(p)?.dc, 'supporter_neon');
  assert.equal(sanitizePresence({ ...p, dc: 'supporter_gold' })?.dc, 'standard');
});

test('codes NOËL et NEW-YEAR : toujours valables, mêmes récompenses', () => {
  const s = base({ money: 0, redeemedCodes: [] });
  const total = shopTotalBeforeTax();
  const noel = redeemCode(s, 'Noël', new Date('2026-12-24T12:00:00'));
  const ny = redeemCode(s, 'new year', new Date('2027-01-01T12:00:00'));
  assert.ok(noel.ok && noel.reward.kind === 'board', 'NOËL : la planche');
  assert.ok(ny.ok && ny.reward.kind === 'money' && ny.reward.amount === newYearReward(), 'NEW-YEAR : l’argent');
  // aussi pour un joueur qui a le pack (le pack ne touche pas aux codes)
  const fan = withPack(s);
  assert.ok(redeemCode(fan, 'NOEL', new Date('2026-12-24T12:00:00')).ok);
  // un code Supporter n'est pas un code du jeu (il part au serveur)
  assert.deepEqual(redeemCode(s, ['TENZA', 'ABCD', 'EFGH', 'JKMN'].join('-'), new Date('2026-12-24T12:00:00')), { ok: false, reason: 'unknown' });
  // le total de la boutique ne compte pas le pack (la visière n'est pas en vente)
  assert.equal(shopTotalBeforeTax(), total);
  assert.ok(Number.isFinite(total) && total > 0);
});

test('textes : FR, EN et ES complets, sans le prix réel (jamais converti dans la devise du jeu)', () => {
  const keys = Object.keys(SUPPORTER_TRANSLATIONS.fr).sort();
  for (const l of ['en', 'es'] as const) assert.deepEqual(Object.keys(SUPPORTER_TRANSLATIONS[l]).sort(), keys, l);
  for (const l of ['fr', 'en', 'es'] as const) {
    for (const [k, v] of Object.entries(SUPPORTER_TRANSLATIONS[l])) {
      assert.ok(!/4[,.]99|CAD/.test(v), `${l}.${k}`);
      assert.ok(v.trim().length > 0, `${l}.${k}`);
    }
  }
  assert.match(SUPPORTER_TRANSLATIONS.fr.supporter_cosmetic, /aucun effet sur la vitesse/);
  assert.match(SUPPORTER_TRANSLATIONS.fr.supporter_skin_note, /toutes tes planches, premium et Hoverboard-X/);
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) {
  console.log(failures.map((f) => `  ✗ ${f}`).join('\n'));
  process.exit(1);
}
