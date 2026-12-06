// The Profile page (npm test): the level grows with what was done, its rank,
// the progress to the next level, the achievements; the ★ ADMIN mark only for
// an administrator account; every text in FR / EN / ES.
import assert from 'node:assert/strict';
import { achievements, playerLevel, playerXp, rankOf, xpForLevel, RANKS } from '../src/systems/profile';
import { isAdminName } from '../src/systems/admins';
import { CODES_TRANSLATIONS } from '../src/utils/i18n_codes';

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { failures.push(name); console.log(`  ✗ ${name}\n    ${(e as Error).message}`); }
}
const base = { totalOdometerKm: 0, totalChallengesCompleted: 0, ownedHoverboardIds: [0], totalPlayTimeSec: 0, maxSpeedKmhRecord: 0, collectiblesFound: 0, totalCollectibles: 20, totalFalls: 0, distanceSinceFallKm: 0, totalMoneyEarned: 0, redeemedCodes: [], dailyBestNoFallKm: 0 };

console.log('Profil');
test('a new player: level 1, rookie, nothing unlocked', () => {
  const l = playerLevel(base);
  assert.equal(l.level, 1);
  assert.equal(l.rank, 'rookie');
  assert.equal(l.xp, 0);
  assert.equal(l.toNext, xpForLevel(2));
  assert.equal(achievements(base).filter((a) => a.done).length, 0);
});
test('the level grows with km, challenges, boards and play time', () => {
  const s = { ...base, totalOdometerKm: 120, totalChallengesCompleted: 6, ownedHoverboardIds: [0, 1, 2], totalPlayTimeSec: 3600 };
  assert.equal(playerXp(s), 1200 + 300 + 200 + 60);
  const l = playerLevel(s);
  assert.ok(xpForLevel(l.level) <= l.xp && l.xp < xpForLevel(l.level + 1));
  assert.ok(l.progress >= 0 && l.progress < 1);
  assert.equal(rankOf(1), 'rookie');
  assert.equal(rankOf(20), 'legend');
  assert.ok(achievements(s).find((a) => a.id === 'km100')!.done);
});
test('★ ADMIN only for an administrator account', () => {
  assert.equal(isAdminName('SEVY-Creator'), true);
  assert.equal(isAdminName('Laure'), false);
  assert.equal(isAdminName(null), false);
});
test('texts in FR / EN / ES', () => {
  const keys = ['pr_level', 'pr_admin_title', 'pr_admin_open', 'pr_garage', 'pr_achievements', ...RANKS.map((r) => `pr_rank_${r}`), ...achievements(base).map((a) => `pr_ach_${a.id}`)];
  for (const l of ['fr', 'en', 'es'] as const) for (const k of keys) assert.ok(CODES_TRANSLATIONS[l][k], `${l} ${k}`);
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
