// TENZA Stores (npm test): the blocks (no ordinary building, never a park
// nor a plaza), the store's frame, the points of the shop (the nearest wins,
// looked at roughly), the same prices as the shop, the workshop zone (a
// service station) and the charging corner, the racks, the boards on display,
// the test track and the test rides (start, end by time or by leaving the
// track, the state given back exactly, no wear nor earnings, 10 minutes
// between two rides of a board, never saved).
import assert from 'node:assert/strict';

// Minimal localStorage for Node
const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
} as Storage;

const store = await import('../src/data/store');
const world = await import('../src/data/world');
const { NPC_SPOTS, CHARGING_STATIONS, LANDMARKS } = await import('../src/data/stations');
const { ALL_CHARGERS, chargerRadius, getChargerById } = await import('../src/data/curbChargers');
const { HOVERBOARD_MODELS, getHoverboard } = await import('../src/data/hoverboards');
const { ACCESSORY_MODELS } = await import('../src/data/accessories');
const rules = await import('../src/systems/GameRules');
const { createDefaultGameState, extractPersisted } = await import('../src/systems/SaveSystem');
const { nearestServiceStation } = await import('../src/systems/Repairs');
const { routeToNearestStore } = await import('../src/systems/storeRoute');
const { advisorAnswer } = await import('../src/systems/storeAdvisor');
const { getEffectiveStats } = await import('../src/utils/stats');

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

const S = store.TENZA_STORES;
const base = () => ({ ...createDefaultGameState(), money: 1_000_000, totalPlayTimeSec: 1000 });

console.log('TENZA Store');

await test('blocs : chaque magasin et sa piste ont leur bloc (district store / track), jamais un parc, une plaza ni un PNJ, tous dans la ville', () => {
  const used = new Set<string>();
  for (const st of store.CITY_STORES) {
    const t = store.trackBlock(st);
    for (const [x, z, d] of [[st.x, st.z, 'store'], [t.x, t.z, 'track']] as [number, number, string][]) {
      assert.ok(world.BLOCK_COORDS.includes(x) && world.BLOCK_COORDS.includes(z), `${st.id}: ${x},${z} n'est pas un centre de bloc`);
      assert.equal(world.getDistrict(x, z), d, `${st.id}: district de ${x},${z}`);
      assert.ok(!world.isParkBlock(x, z) && !world.isPlazaBlock(x, z), `${st.id}: ${x},${z} est un parc / une plaza`);
      assert.ok(!NPC_SPOTS.some((p) => p.x === x && p.z === z) && !CHARGING_STATIONS.some((c) => c.x === x && c.z === z), `${st.id}: bloc d'un PNJ / d'une station`);
      assert.ok(Math.abs(x) < 540 && Math.abs(z) < 540, `${st.id}: trop près du bord`);
      const k = `${x},${z}`;
      assert.ok(!used.has(k), `bloc ${k} pris deux fois`);
      used.add(k);
    }
    assert.ok(store.isStoreBlock(st.x, st.z) && !store.isTrackBlock(st.x, st.z));
  }
  assert.ok(S.length >= 6, 'beaucoup de magasins dans la ville');
  assert.equal(world.getDistrict(90, 90), 'park');
  assert.ok(LANDMARKS.filter((l) => l.kind === 'store').length === S.length);
});

await test('le petit TENZA Store des Érables : dans le quartier, hors des rues et des terrains, sans piste ni parking, essai impossible', async () => {
  const er = await import('../src/data/erables');
  const lots = await import('../src/data/erablesLots');
  const parking = await import('../src/data/parking');
  const st = S.find((x) => x.id === 'TENZA-STORE-10')!;
  assert.ok(st.mini);
  assert.ok(er.insideErables(st.x, st.z), 'dans Les Érables');
  assert.ok(!store.hasTestTrack(st) && store.hasTestTrack(S[0]));
  assert.ok(!parking.TENZA_LOTS.some((l) => l.store === st), 'pas de parking');
  assert.equal(parking.TENZA_LOTS.length, store.CITY_STORES.length);
  // the shop and its esplanade: off the streets, off every plot, inside the area kept for it
  const A = er.ER_STORE_AREA;
  for (let lx = -14; lx <= 14; lx += 1) for (let lz = store.STORE_BACK; lz <= 14; lz += 1) {
    const w = store.toWorld(st, lx, lz), l = er.erLocal(w.x, w.z);
    assert.ok(!er.onStreet(l.x, l.z, er.ER_WALK), `sur une rue en ${l.x}, ${l.z}`);
    assert.ok(!lots.houseAt(l.x, l.z), `sur un terrain en ${l.x}, ${l.z}`);
    assert.ok(l.x >= A.x0 && l.x <= A.x1 && l.z >= A.z0 && l.z <= A.z1, `hors de sa place en ${l.x}, ${l.z}`);
  }
  // its door opens onto Rue des Tilleuls (the facade looks north, the pavement just in front)
  const f = store.storeFront(st), lf = er.erLocal(f.x, f.z);
  assert.equal(er.streetNameAt(f.x, f.z - 10), 'Rue des Tilleuls');
  assert.ok(lf.z > 5.5 && lf.z < 16, `devant ${lf.z}`);
  for (const p of lots.PLACES) {
    const a = p.area;
    assert.ok(a.x1 < A.x0 || a.x0 > A.x1 || a.z1 < A.z0 || a.z0 > A.z1, `${p.id} sur le magasin`);
  }
});

await test('les deux petits TENZA Store des Cèdres : sur le boulevard, hors des rues et des terrains, rien sur leur place, sans piste ni parking', async () => {
  const R = await import('../src/data/residential');
  const lots = await import('../src/data/residentialLots');
  const { RES_CHARGERS } = await import('../src/data/districtChargers');
  const parking = await import('../src/data/parking');
  const res = S.filter((st) => R.insideResidential(st.x, st.z));
  assert.equal(res.length, 2);
  assert.equal(S.filter((st) => st.mini).length, 3);
  for (const st of res) {
    assert.ok(st.mini && !store.hasTestTrack(st) && !parking.TENZA_LOTS.some((l) => l.store === st));
    for (let lx = -14; lx <= 14; lx += 1) for (let lz = store.STORE_BACK; lz <= 14; lz += 1) {
      const w = store.toWorld(st, lx, lz), l = R.resLocal(w.x, w.z);
      assert.ok(!R.onResStreet(l.x, l.z, R.RES_WALK), `${st.id} sur une rue en ${l.x}, ${l.z}`);
      assert.ok(!lots.homeAt(l.x, l.z), `${st.id} sur un terrain en ${l.x}, ${l.z}`);
      assert.ok(R.onResStore(l.x, l.z, 0.01), `${st.id} hors de sa place en ${l.x}, ${l.z}`);
    }
    // its door opens onto the boulevard, the esplanade flush with the pavement
    const ahead = store.toWorld(st, 0, 18);
    assert.equal(R.resStreetNameAt(ahead.x, ahead.z), 'Boulevard des Cèdres');
    const edge = store.toWorld(st, 0, 14.3), le = R.resLocal(edge.x, edge.z);
    assert.ok(R.onResStreet(le.x, le.z, R.RES_WALK), 'le trottoir juste devant');
    const busy = (l: { x: number; z: number }[], m: number) => l.filter((p) => R.onResStore(p.x, p.z, m)).length;
    assert.equal(busy(lots.RES_TREES, 1), 0, 'un arbre sur le magasin');
    assert.equal(busy(R.RES_LAMPS, 0), 0, 'un lampadaire sur le magasin');
    assert.equal(busy(RES_CHARGERS.map((c) => R.resLocal(c.x, c.z)), 3), 0, 'une borne sur le magasin');
  }
  // one in the south of the district, one in the north
  assert.ok(Math.abs(res[0].z - res[1].z) > 2000);
});

await test('repère : local ↔ monde aller-retour dans les 4 orientations, la façade regarde la rue, intérieur / extérieur', () => {
  for (const dir of [0, 1, 2, 3] as const) {
    const st = { ...S[0], dir };
    for (const [lx, lz] of [[3, -7], [-12, 5], [0, 7.2]]) {
      const w = store.toWorld(st, lx, lz);
      const l = store.toLocal(st, w.x, w.z);
      assert.ok(Math.abs(l.x - lx) < 1e-9 && Math.abs(l.z - lz) < 1e-9, `dir ${dir}`);
    }
    // the door looks out to the street: 18 m out of the facade is the road (24 m wide, axis 30 m away)
    const out = store.toWorld(st, 0, 24);
    assert.ok(world.isOnCityRoad(out.x, out.z), `dir ${dir}: devant la porte, la rue`);
  }
  for (const st of S) {
    const inside = store.toWorld(st, 0, -2);
    assert.equal(store.storeAt(inside.x, inside.z)?.id, st.id);
    const out = store.toWorld(st, 0, 10);
    assert.equal(store.storeAt(out.x, out.z), null);
    const f = store.storeFront(st);
    assert.equal(store.storeAt(f.x, f.z), null, 'le devant du magasin est dehors');
    assert.ok(store.atStoreFront(st, f.x, f.z));
  }
});

await test('points du magasin : le plus proche gagne, il faut regarder à peu près vers lui (±75°), collé dessus peu importe', () => {
  const slot = store.DISPLAY_SLOTS.find((s) => s.boardId === 4)!;
  // facing the table from its side: the board
  const p = store.pickStorePoint(slot.x - 1.2, slot.z, Math.PI / 2);
  assert.equal(p?.id, 'board:4');
  // back turned: nothing
  assert.equal(store.pickStorePoint(slot.x - 1.2, slot.z, -Math.PI / 2), null);
  // between two boards of a table, nearer the second one
  const t = store.DISPLAY_SLOTS.filter((s) => s.kind === 'table' && s.x === slot.x).sort((a, b) => a.z - b.z);
  const near = store.pickStorePoint(slot.x - 1.1, t[1].z + 0.4, Math.PI / 2);
  assert.equal(near?.id, `board:${t[1].boardId}`);
  // right next to a point: any heading
  const adv = store.STORE_POINTS.find((q) => q.id === 'advisor')!;
  assert.equal(store.pickStorePoint(adv.x + 0.3, adv.z, Math.PI)?.id, 'advisor');
  // out of reach
  assert.equal(store.pickStorePoint(0, 0, 0)?.id ?? null, null);
});

await test('planches exposées : toutes, une fois chacune, classiques puis Hoverboard-X sur les tables, les légendaires et + en vitrine, dans le magasin', () => {
  const ids = store.DISPLAY_SLOTS.map((s) => s.boardId).sort((a, b) => a - b);
  assert.deepEqual(ids, HOVERBOARD_MODELS.map((b) => b.id).sort((a, b) => a - b));
  for (const s of store.DISPLAY_SLOTS) {
    const premium = ['legendaire', 'mythique', 'ultime'].includes(getHoverboard(s.boardId).rarity || '');
    assert.equal(s.kind === 'showcase', premium, `${s.boardId}`);
    assert.ok(store.insideStoreLocal(s.x, s.z, 0.8), `planche ${s.boardId} dans le magasin`);
  }
  const last = store.TABLES[store.TABLES.length - 1];
  // (an X board of the premium rarities — the NEW YEAR 2027, mythic — has its showcase like the others)
  for (const b of HOVERBOARD_MODELS.filter((x) => x.category === 'x' && !['legendaire', 'mythique', 'ultime'].includes(x.rarity || ''))) assert.equal(store.DISPLAY_SLOTS.find((s) => s.boardId === b.id)!.x, last.x, 'la gamme X sur la dernière table');
  for (let i = 0; i < store.DISPLAY_SLOTS.length; i++) for (let j = i + 1; j < store.DISPLAY_SLOTS.length; j++) {
    const a = store.DISPLAY_SLOTS[i], b = store.DISPLAY_SLOTS[j];
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 1.5, `planches ${a.boardId} et ${b.boardId} trop proches`);
  }
});

await test('mêmes prix que la boutique : chaque planche et chaque accessoire coûtent priceTtc, remises d’assurance comprises', () => {
  for (const tier of [null, 'basic', 'elite'] as const) {
    const s = { ...base(), subscriptionTier: tier };
    for (const b of HOVERBOARD_MODELS) {
      if (s.ownedHoverboardIds.includes(b.id)) continue;
      // (on 31 December 2026: the day the TENZA NEW YEAR 2027 is sold at its price)
      const r = rules.buyHoverboard(s, b.id, false, new Date(2026, 11, 31, 12));
      assert.ok(r.ok, `${b.name}`);
      if (!('state' in r)) continue;
      assert.equal(Math.round((s.money - r.state.money) * 100) / 100, Math.round(rules.priceTtc(s, 'hoverboard', b.price, b.id) * 100) / 100, `${b.name} (${tier})`);
    }
    for (const a of ACCESSORY_MODELS) {
      const r = rules.buyAccessory(s, a.id);
      if (!('state' in r)) continue;
      assert.equal(Math.round((s.money - r.state.money) * 100) / 100, Math.round(rules.priceTtc(s, 'accessory', a.price) * 100) / 100, a.name);
    }
  }
});

await test('atelier : la zone devant le comptoir est une station-service (id du magasin), le coin recharge une borne de 350 kW ; rayons ronds à 0', () => {
  for (const st of S) {
    const w = store.toWorld(st, 0, -8.2);
    const l = store.toLocal(st, w.x, w.z);
    assert.equal(store.storeZoneLocal(l.x, l.z), 'workshop');
    const c = store.toLocal(st, ...(Object.values(store.toWorld(st, 11.2, -2)) as [number, number]));
    assert.equal(store.storeZoneLocal(c.x, c.z), 'charge');
    assert.equal(store.storeZoneLocal(0, 3), null);
    const ws = getChargerById(st.id)!, ch = getChargerById(store.storeChargerId(st))!;
    assert.ok(ws && ch && ws.type === 'store' && ch.maxKw === store.STORE_CHARGE_KW);
    assert.equal(chargerRadius(ws), 0);
  }
  const ids = ALL_CHARGERS.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length, 'identifiants de chargeurs uniques');
  // the nearest service station can be a store's workshop
  const near = nearestServiceStation(S[0].x, S[0].z - 8);
  assert.equal(near.station.id, S[0].id);
});

await test('racks : en descendant devant le magasin la planche va sur le rack le plus proche (nez vers la rue), loin : rien', () => {
  const st = S[3];
  const f = store.toWorld(st, 6, 9.5);
  const slot = store.nearestRackSlot(st, f.x, f.z)!;
  assert.ok(slot);
  const l = store.toLocal(st, slot.x, slot.z);
  assert.ok(store.RACK_SLOTS.some((r) => Math.abs(r.x - l.x) < 1e-9 && Math.abs(r.z - l.z) < 1e-9));
  assert.equal(slot.heading, store.storeYaw(st));
  const far = store.toWorld(st, 0, 40);
  assert.equal(store.nearestRackSlot(st, far.x, far.z), null);
});

await test('piste : boucle fermée d’environ 80 m, départ sur la ligne, zone = son bloc', () => {
  const len = store.trackLength();
  assert.ok(len > 70 && len < 90, `longueur ${len.toFixed(1)} m`);
  const pts = store.trackCenterLine(8);
  assert.ok(Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].z - pts[pts.length - 1].z) < 1e-9, 'fermée');
  let poly = 0;
  for (let i = 1; i < pts.length; i++) poly += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  assert.ok(Math.abs(poly - len) < 1.5, 'la ligne suit la longueur');
  for (const st of S) {
    const s0 = store.trackStart(st);
    assert.ok(store.onTrackZone(st, s0.x, s0.z));
    const f = store.storeFront(st);
    assert.ok(!store.onTrackZone(st, f.x, f.z), 'le devant du magasin n’est pas sur la piste');
  }
});

await test('essai : départ (planche d’essai équipée, pleine, montée), refus si possédée / déjà un essai / délai ; ni usure, ni batterie, ni argent, ni dégâts', () => {
  const s0 = { ...base(), partsCondition: { thruster: 61, levitation: 42, coupling: 80 }, currentBatteryKm: 12.5, boardHealth: 61, customization: { customLedColor: '#ec4899', decalPattern: 'standard', thrusterGlow: 'standard', headlightLevel: 2, headlightColor: '#ffffff' } } as ReturnType<typeof base>;
  assert.ok('reason' in rules.startTestDrive(s0, 0, S[0].id), 'planche possédée');
  // the holiday limited editions (NEW YEAR 2027, NOËL 2026): no test ride
  for (const id of [18, 19]) assert.equal((rules.startTestDrive(s0, id, S[0].id) as { reason: string }).reason, 'limited');
  assert.ok(!rules.canTestDrive(18) && !rules.canTestDrive(19) && rules.canTestDrive(17));
  const r = rules.startTestDrive(s0, 9, S[0].id);
  assert.ok('state' in r);
  const s = (r as { state: typeof s0 }).state;
  assert.equal(s.equippedHoverboardId, 9);
  assert.equal(s.isMounted, true);
  assert.equal(s.testDrive!.endsAtSec - s.testDrive!.startedAtSec, store.TEST_DRIVE_SEC);
  assert.equal(s.currentBatteryKm, getEffectiveStats({ ...s0, equippedHoverboardId: 9 }).totalMaxAutonomy);
  assert.ok('reason' in rules.startTestDrive(s, 10, S[0].id), 'déjà un essai');
  // riding during the test: nothing is worn, used nor earned
  const tick = { x: 0, y: 0.3, z: 0, heading: 0, speedKmh: 80, distanceKm: 0.4, batteryUsedKm: 0.5, wear: { thruster: 3, levitation: 2, coupling: 1 }, moneyEarned: 40, overdriveEnergy: 100, overdriveActive: false, overdriveActivations: 2, maxSpeedKmh: 120, playSeconds: 1, hour: 12, throttlePercent: 100, physicsDebug: s.physicsDebug! };
  const t1 = rules.applySimTick(s, tick as never);
  assert.equal(t1.money, s.money);
  assert.equal(t1.currentBatteryKm, s.currentBatteryKm);
  assert.deepEqual(t1.partsCondition, s.partsCondition);
  assert.equal(t1.totalOdometerKm ?? 0, s.totalOdometerKm ?? 0);
  assert.equal(t1.maxSpeedKmhRecord ?? 0, s.maxSpeedKmhRecord ?? 0);
  assert.equal(t1.totalPlayTimeSec, s.totalPlayTimeSec + 1, 'le temps de jeu compte (le chrono de l’essai)');
  const hit = rules.applyImpact(t1, 70, 'building', true);
  assert.deepEqual(hit.partsCondition, s.partsCondition);
  const fall = rules.applyFall(t1, 'impact');
  assert.equal(fall.totalFalls ?? 0, s.totalFalls ?? 0);
  assert.equal(fall.isMounted, true);
});

await test('fin de l’essai : la planche du joueur exactement comme avant (équipée, batterie, santé, pièces, personnalisation), à pied devant le magasin ; jamais sauvegardé', () => {
  const s0 = { ...base(), partsCondition: { thruster: 61, levitation: 42, coupling: 80 }, currentBatteryKm: 12.5, boardHealth: 61, isBoardPowered: false, customization: { customLedColor: '#ec4899', decalPattern: 'standard', thrusterGlow: 'standard', headlightLevel: 2, headlightColor: '#ffffff' } } as ReturnType<typeof base>;
  const s = (rules.startTestDrive(s0, 7, S[2].id) as { state: typeof s0 }).state;
  // saved while the test ride is on: the rider's own board
  const saved = extractPersisted(s);
  assert.equal(saved.equippedHoverboardId, 0);
  assert.equal(saved.currentBatteryKm, 12.5);
  assert.ok(!('testDrive' in saved) && !('testDriveCooldowns' in saved));
  const e = rules.endTestDrive({ ...s, money: s.money - 5 });
  assert.equal(e.testDrive, null);
  assert.equal(e.equippedHoverboardId, 0);
  assert.equal(e.currentBatteryKm, 12.5);
  assert.equal(e.boardHealth, 61);
  assert.deepEqual(e.partsCondition, s0.partsCondition);
  assert.deepEqual(e.customization, s0.customization);
  assert.equal(e.isBoardPowered, false);
  assert.equal(e.isMounted, false);
  assert.equal(e.money, s.money - 5, 'le reste de l’état est gardé');
  const f = store.storeFront(S[2]);
  assert.ok(Math.hypot(e.playerPosition.x - f.x, e.playerPosition.z - f.z) < 1e-9);
});

await test('délai : un essai par planche toutes les 10 minutes de jeu (les autres planches restent possibles)', () => {
  const s0 = base();
  const s = rules.endTestDrive((rules.startTestDrive(s0, 6, S[0].id) as { state: typeof s0 }).state);
  assert.equal(rules.testDriveWait(s, 6), store.TEST_DRIVE_COOLDOWN_SEC);
  assert.ok('reason' in rules.startTestDrive(s, 6, S[0].id));
  assert.ok('state' in rules.startTestDrive(s, 5, S[0].id), 'une autre planche tout de suite');
  const later = { ...s, totalPlayTimeSec: s.totalPlayTimeSec + store.TEST_DRIVE_COOLDOWN_SEC };
  assert.equal(rules.testDriveWait(later, 6), 0);
  assert.ok('state' in rules.startTestDrive(later, 6, S[0].id));
});

await test('« Aller au TENZA Store » : repère devant l’entrée du magasin le plus proche ; la conseillère répond selon le budget', () => {
  const s = { ...base(), playerPosition: { x: 320, y: 0.3, z: -40 } };
  const r = routeToNearestStore(s);
  const st = store.nearestStore(320, -40).store;
  assert.equal(st.id, 'TENZA-STORE-04');
  assert.deepEqual(r.pinnedWaypoint, store.storeWaypoint(st));
  const poor = { ...base(), money: 150, language: 'fr' as const };
  const a = advisorAnswer(0, poor);
  assert.ok(a.includes('Tenza Rolars') || a.includes('RIDE-X'), a);
  assert.ok(advisorAnswer(1, poor).length > 40 && advisorAnswer(2, poor).length > 40);
});

await test('Boutique Hoverboard-X : chaque planche a son aperçu (rendu de son modèle 3D), son prix, sa vitesse et ses étiquettes FR / EN / ES', async () => {
  const React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { existsSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const { HoverboardVisualCard } = await import('../src/components/HoverboardVisualCard');
  const xs = HOVERBOARD_MODELS.filter((b) => b.category === 'x');
  assert.ok(xs.length >= 6);
  for (const b of xs) {
    for (const lang of ['fr', 'en', 'es'] as const) {
      const html = renderToStaticMarkup(React.createElement(HoverboardVisualCard, { modelId: b.id, lang }));
      assert.ok(!html.includes('HOVERBOARD ULTIME'), `${b.name} : carte de la planche ultime`);
      const src = /<img src="([^"]+\.webp)"/.exec(html)?.[1];
      assert.ok(src, `${b.name} : pas d’aperçu`);
      assert.ok(existsSync(fileURLToPath(src)), `${b.name} : ${src} introuvable`);
      assert.ok(!/card_[a-z0-9_]+/.test(html), `${b.name} (${lang}) : clé de traduction manquante`);
      if (b.id >= 16) assert.ok(html.includes(b.name) && html.includes(String(b.maxSpeedKmh)), `${b.name} : nom ou vitesse absents`);
    }
  }
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
