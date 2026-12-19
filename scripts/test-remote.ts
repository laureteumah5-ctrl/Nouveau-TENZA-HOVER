// The TENZA app's remote and the boards out (npm test): bringing out up to 3
// more boards, putting them away, taking one (the ridden one stays out), the
// save cleaning the list, the remote's step (walking pace, stops at a wall),
// the texts in FR / EN / ES.
import assert from 'node:assert/strict';
import type { GameState } from '../src/types';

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

const { createDefaultGameState, sanitizeGameState, extractPersisted } = await import('../src/systems/SaveSystem');
const bo = await import('../src/systems/BoardsOut');
const { BOARD_HALF, BOARD_R, REMOTE_ACCEL, REMOTE_BACK, REMOTE_FWD, boardGap, pointToBoard, remoteStep } = await import('../src/game/engine/OutBoards');
const { REMOTE_TRANSLATIONS } = await import('../src/utils/i18n_remote');
const { t } = await import('../src/utils/i18n');
const { HOVERBOARD_MODELS } = await import('../src/data/hoverboards');

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
};

console.log('Télécommande et planches sorties');

const ids = HOVERBOARD_MODELS.slice(0, 6).map((b) => b.id);
const base = () => ({ ...createDefaultGameState(), ownedHoverboardIds: ids, equippedHoverboardId: ids[0], isMounted: false });

test('jusqu’à 3 autres planches sorties à la fois, jamais l’équipée, une seule fois chacune', () => {
  let s = base();
  assert.deepEqual(bo.spawnableBoards(s), ids.slice(1));
  assert.equal(bo.spawnBlock(s, ids[0]), 'equipped');
  assert.equal(bo.spawnBlock(s, 9999), 'unowned');
  s = bo.spawnBoard(s, ids[1], { x: 1, z: 2, heading: 0.5 });
  assert.equal(bo.spawnBlock(s, ids[1]), 'out');
  assert.equal(bo.spawnBoard(s, ids[1], { x: 5, z: 5, heading: 0 }), s, 'deux fois la même : refusé');
  s = bo.spawnBoard(s, ids[2], { x: 3, z: 2, heading: 0 });
  s = bo.spawnBoard(s, ids[3], { x: 5, z: 2, heading: 0 });
  assert.equal(bo.boardsOutOf(s).length, bo.MAX_BOARDS_OUT);
  assert.equal(bo.spawnBlock(s, ids[4]), 'max');
  assert.equal(bo.spawnBoard(s, ids[4], { x: 7, z: 2, heading: 0 }), s);
  assert.equal(bo.spawnBoard(base(), ids[1], { x: Number.NaN, z: 0, heading: 0 }).boardsOut, undefined, 'place invalide : refusé');
  assert.equal(bo.spawnBlock({ ...base(), testDrive: { boardId: 99, storeId: 'x', startedAtSec: 0, endsAtSec: 1, saved: {} } as never }, ids[1]), 'testDrive');
});

test('Pack Supporter : toutes ses planches peuvent sortir ; pack retiré : retour à 3 (les autres rentrent au garage)', () => {
  const sup = { ...base(), supporter: { active: true, since: 1, credit: 0 } };
  assert.equal(bo.maxBoardsOut(sup), ids.length - 1);
  assert.equal(bo.maxBoardsOut(base()), bo.MAX_BOARDS_OUT);
  let s: GameState = sup;
  ids.slice(1).forEach((id, i) => { s = bo.spawnBoard(s, id, { x: i * 1.5, z: 0, heading: 0 }); });
  assert.equal(bo.boardsOutOf(s).length, ids.length - 1, 'les 5 autres sorties');
  assert.deepEqual(bo.spawnableBoards(s), []);
  // kept in the save with the pack; a save without it keeps the first 3
  const back = sanitizeGameState(JSON.parse(JSON.stringify(extractPersisted(s))));
  assert.equal(back.boardsOut!.length, ids.length - 1);
  const noPack = sanitizeGameState(JSON.parse(JSON.stringify({ ...extractPersisted(s), supporter: undefined })));
  assert.deepEqual(noPack.boardsOut!.map((b) => b.id), ids.slice(1, 4));
  // the pack withdrawn (the server says so): 3 stay out
  const withdrawn = bo.cleanBoardsOut({ ...s, supporter: { active: false, since: 1, credit: 0 } });
  assert.deepEqual(bo.boardsOutOf(withdrawn).map((b) => b.id), ids.slice(1, 4));
  assert.equal(bo.cleanBoardsOut(s), s, 'avec le pack : rien ne change');
});

test('ranger une planche la retire de la liste (elle retourne au garage)', () => {
  let s = bo.spawnBoard(bo.spawnBoard(base(), ids[1], { x: 1, z: 2, heading: 0 }), ids[2], { x: 3, z: 2, heading: 0 });
  s = bo.storeBoard(s, ids[1]);
  assert.deepEqual(bo.boardsOutOf(s).map((b) => b.id), [ids[2]]);
  assert.equal(bo.storeBoard(s, ids[1]), s, 'déjà rangée : rien ne change');
});

test('E à une planche sortie : elle devient l’équipée (sa batterie à elle), l’ancienne reste là où elle était garée', () => {
  let s: GameState = { ...base(), currentBatteryKm: 7, hoverboardBatteries: { [ids[1]]: 3 } };
  s = bo.spawnBoard(s, ids[1], { x: 10, z: 20, heading: 1 });
  const swapped = bo.swapOutBoard(s, ids[1], { x: -4, z: 6, heading: 2 })!;
  assert.ok(swapped);
  assert.equal(swapped.equippedHoverboardId, ids[1]);
  assert.equal(swapped.currentBatteryKm, 3);
  assert.equal(swapped.hoverboardBatteries?.[ids[0]], 7, 'la batterie de l’ancienne est gardée');
  assert.deepEqual(bo.boardsOutOf(swapped), [{ id: ids[0], x: -4, z: 6, heading: 2 }]);
  assert.equal(bo.swapOutBoard({ ...s, isMounted: true }, ids[1], { x: 0, z: 0, heading: 0 }), null, 'sur la planche : non');
  assert.equal(bo.swapOutBoard(s, ids[2], { x: 0, z: 0, heading: 0 }), null, 'pas sortie : non');
});

test('les planches pilotées gardent leur nouvelle place ; la sauvegarde nettoie la liste', () => {
  let s = bo.spawnBoard(bo.spawnBoard(base(), ids[1], { x: 1, z: 2, heading: 0 }), ids[2], { x: 3, z: 2, heading: 0 });
  s = bo.moveBoardsOut(s, [{ id: ids[2], x: 8, z: 9, heading: 1.5 }, { id: 4242, x: 0, z: 0, heading: 0 }]);
  assert.deepEqual(bo.boardsOutOf(s)[1], { id: ids[2], x: 8, z: 9, heading: 1.5 });
  assert.equal(bo.moveBoardsOut(s, [{ id: ids[2], x: 8, z: 9, heading: 1.5 }]), s, 'même place : même état');
  const back = sanitizeGameState(JSON.parse(JSON.stringify(extractPersisted(s))));
  assert.deepEqual(back.boardsOut, s.boardsOut, 'gardée dans la sauvegarde');
  // a save edited by hand: unknown / unowned / equipped / doubled / broken entries go, 3 at most
  const raw = {
    ...extractPersisted(base()),
    boardsOut: [
      { id: ids[0], x: 0, z: 0, heading: 0 }, { id: 4242, x: 0, z: 0, heading: 0 }, { id: ids[1], x: 'a', z: 0, heading: 0 },
      { id: ids[2], x: 1, z: 1, heading: 0 }, { id: ids[2], x: 2, z: 2, heading: 0 }, { id: ids[3], x: 3, z: 3, heading: 0 },
      { id: ids[4], x: 4, z: 4, heading: 0 }, { id: ids[5], x: 5, z: 5, heading: 0 }, null,
    ],
  };
  assert.deepEqual(sanitizeGameState(raw).boardsOut!.map((b) => b.id), [ids[2], ids[3], ids[4]]);
  assert.deepEqual(sanitizeGameState({ ...extractPersisted(base()), boardsOut: 'x' }).boardsOut, []);
  // a board sold, or equipped from the garage: no longer out
  const sold = bo.cleanBoardsOut({ ...s, ownedHoverboardIds: ids.filter((id) => id !== ids[1]) });
  assert.deepEqual(bo.boardsOutOf(sold).map((b) => b.id), [ids[2]]);
  const equipped = bo.cleanBoardsOut({ ...s, equippedHoverboardId: ids[2] });
  assert.deepEqual(bo.boardsOutOf(equipped).map((b) => b.id), [ids[1]]);
  assert.equal(bo.cleanBoardsOut(s), s);
});

test('télécommande : au pas (2,5 m/s devant, 1,2 m/s derrière), tourne, s’arrête net contre un obstacle', () => {
  const free = () => false;
  let p = { x: 0, z: 0, heading: 0, speed: 0 };
  for (let i = 0; i < 120; i++) p = remoteStep(p, 1, 0, 1 / 60, free);
  assert.ok(Math.abs(p.speed - REMOTE_FWD) < 1e-6, `${p.speed}`);
  assert.ok(p.z > 1.2 && Math.abs(p.x) < 1e-9, 'avance tout droit (cap 0 = +z)');
  // let go: it glides to a stop
  for (let i = 0; i < 120; i++) p = remoteStep(p, 0, 0, 1 / 60, free);
  assert.equal(p.speed, 0);
  for (let i = 0; i < 180; i++) p = remoteStep(p, -1, 0, 1 / 60, free);
  assert.ok(Math.abs(p.speed + REMOTE_BACK) < 1e-6);
  // right turns the nose right (the heading goes down, as with the keys); on the spot too
  const r = remoteStep({ x: 0, z: 0, heading: 0, speed: 0 }, 0, 1, 0.5, free);
  assert.ok(r.heading < 0 && r.speed === 0);
  // a wall ahead: it stops there
  const wall = (x: number, z: number) => z > 1;
  let q = { x: 0, z: 0, heading: 0, speed: 0 };
  for (let i = 0; i < 300; i++) q = remoteStep(q, 1, 0, 1 / 60, wall);
  assert.ok(q.z <= 1 && q.speed === 0, `${q.z}`);
  assert.ok(REMOTE_ACCEL > 0);
});

test('planches vues du dessus : côte à côte, bout à bout, en croix ; le pilotage ne tourne pas dans un mur', () => {
  // side by side (1.3 m apart): clear; 0.6 m apart: touching
  assert.ok(boardGap({ x: 0, z: 0, heading: 0 }, { x: 1.3, z: 0, heading: 0 }) > 2 * BOARD_R);
  assert.ok(boardGap({ x: 0, z: 0, heading: 0 }, { x: 0.6, z: 0, heading: 0 }) < 2 * BOARD_R);
  // nose to tail: 1.6 m between centres is too close for 2.3 m decks, 2.6 m is fine
  assert.ok(boardGap({ x: 0, z: 0, heading: 0 }, { x: 0, z: 1.6, heading: 0 }) < 2 * BOARD_R);
  assert.ok(boardGap({ x: 0, z: 0, heading: 0 }, { x: 0, z: 2.6, heading: 0 }) > 2 * BOARD_R);
  // crossing: 0
  assert.equal(boardGap({ x: 0, z: 0, heading: 0 }, { x: 0, z: 0, heading: Math.PI / 2 }), 0);
  assert.ok(Math.abs(pointToBoard(0, BOARD_HALF + 1, { x: 0, z: 0, heading: 0 }) - 1) < 1e-9);
  // turning on the spot into a wall: the heading stays
  const r = remoteStep({ x: 0, z: 0, heading: 0.2, speed: 0 }, 0, 1, 0.5, (_x, _z, h) => h < 0);
  assert.equal(r.heading, 0.2);
});

test('textes FR / EN / ES complets ; allemand et japonais en anglais', () => {
  const fr = Object.keys(REMOTE_TRANSLATIONS.fr);
  for (const l of ['en', 'es'] as const) assert.deepEqual(Object.keys(REMOTE_TRANSLATIONS[l]).sort(), [...fr].sort(), l);
  assert.equal(REMOTE_TRANSLATIONS.de, REMOTE_TRANSLATIONS.en);
  assert.equal(t('tz_remote', 'fr'), 'Télécommande');
  assert.equal(t('prompt_take_out', 'es', { name: 'X' }), 'Subir a X');
  for (const st of ['mounted', 'busy', 'far', 'off', 'empty', 'flying', 'gone']) assert.notEqual(t(`rc_${st}`, 'fr'), `rc_${st}`, st);
});

console.log(`\n${passed} réussis`);
