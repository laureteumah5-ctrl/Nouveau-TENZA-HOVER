// The clock (npm test): the real time as a game hour, the 31 December 2026 /
// 1 January 2027 window, the new year's countdown, durations, timers (pause,
// resume, ringing once) and the stopwatch (laps), the Christmas menu
// playlist (Velvet December only on 31 December / 1 January), the texts.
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

const c = await import('../src/systems/clock');
const m = await import('../src/data/music');
const { CODES_TRANSLATIONS } = await import('../src/utils/i18n_codes');
const { PHONE_APP_IDS } = await import('../src/systems/Phone');
const fs = await import('node:fs');

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { failures.push(name); console.log(`  ✗ ${name}\n    ${(e as Error).message}`); }
}

console.log('Horloge');
test('the real time as a game hour; the hour typed', () => {
  assert.equal(c.realHour(new Date(2026, 11, 6, 21, 30, 0)), 21.5);
  assert.equal(c.toHour(25, 30), 1.5);
  assert.equal(c.toHour(7, 15), 7.25);
});
test('real time on connecting: only on 31 December 2026 and 1 January 2027', () => {
  assert.equal(c.isNewYear2027Window(new Date(2026, 11, 31, 10)), true);
  assert.equal(c.isNewYear2027Window(new Date(2027, 0, 1, 23, 59)), true);
  assert.equal(c.isNewYear2027Window(new Date(2026, 11, 30, 23, 59)), false);
  assert.equal(c.isNewYear2027Window(new Date(2027, 0, 2, 0, 0)), false);
  assert.equal(c.isNewYear2027Window(new Date(2027, 11, 31, 10)), false, 'only this new year');
});
test('the new year countdown: time left on 31 December, « Bonne année » on 1 January', () => {
  const b = c.newYearCountdown(new Date(2026, 11, 31, 23, 59, 50));
  assert.equal(b.phase, 'before');
  if (b.phase === 'before') { assert.equal(b.msLeft, 10_000); assert.equal(b.year, 2027); }
  const a = c.newYearCountdown(new Date(2027, 0, 1, 0, 0, 5));
  assert.equal(a.phase, 'after');
  if (a.phase === 'after') { assert.equal(a.year, 2027); assert.equal(a.msSince, 5000); }
  assert.equal(c.newYearCountdown(new Date(2026, 11, 6)).phase, 'none');
  assert.equal(c.newYearCountdown(new Date(2027, 11, 31, 23, 59, 55)).phase, 'none', 'only the 2026 → 2027 new year');
  assert.equal(c.fmtDuration(2 * 3600000 + 14 * 60000 + 9000), '02:14:09');
  assert.equal(c.fmtDuration(9400, true), '00:09.4');
});
test('the countdown never starts from the game time (only the real date)', async () => {
  const src = fs.readFileSync('src/components/NewYearCountdown.tsx', 'utf8');
  assert.ok(!/timeOfDay|gameState|currentInGameDay/.test(src), 'the countdown does not read the game state');
  assert.ok(/newYearCountdown\(now\)/.test(src) && /new Date\(\)/.test(src), 'it reads the device date');
  // a game set to 23:59:55 on an ordinary day: nothing
  assert.equal(c.newYearCountdown(new Date(2026, 11, 6, 15, 0)).phase, 'none');
});
test('timers: count down, pause and resume, ring once', () => {
  const T = 1_000_000;
  c.clock.addTimer(60_000, 'Pâtes', T);
  const tm = c.clockData().timers[0];
  assert.equal(c.timerLeft(tm, T + 20_000), 40_000);
  c.clock.pauseTimer(tm.id, T + 20_000);
  assert.equal(c.timerLeft(c.clockData().timers[0], T + 50_000), 40_000, 'paused');
  c.clock.resumeTimer(tm.id, T + 50_000);
  assert.deepEqual(c.clock.takeRung(T + 80_000), []);
  assert.equal(c.clock.takeRung(T + 90_001).length, 1);
  assert.deepEqual(c.clock.takeRung(T + 95_000), [], 'once');
  c.clock.removeTimer(tm.id);
  assert.equal(c.clockData().timers.length, 0);
});
test('stopwatch: runs, pauses, laps, resets', () => {
  c.clock.startStopwatch(0);
  c.clock.lap(1500);
  c.clock.pauseStopwatch(3000);
  assert.equal(c.stopwatchMs(c.clockData().stopwatch, 9000), 3000);
  c.clock.startStopwatch(10_000);
  assert.equal(c.stopwatchMs(c.clockData().stopwatch, 11_000), 4000);
  assert.deepEqual(c.clockData().stopwatch.laps, [1500]);
  c.clock.resetStopwatch();
  assert.equal(c.stopwatchMs(c.clockData().stopwatch, 20_000), 0);
});
test('menu playlist: Christmas theme → the Christmas tracks; Velvet December only on 31 Dec / 1 Jan', () => {
  assert.equal(m.menuPlaylist(false), m.GAME_TRACKS);
  const dec = m.menuPlaylist(true, new Date(2026, 11, 20));
  assert.deepEqual(dec.map((t) => t.id), m.CHRISTMAS_TRACKS.map((t) => t.id));
  assert.ok(!dec.includes(m.NEW_YEAR_EVE_TRACK));
  assert.equal(m.menuPlaylist(true, new Date(2026, 11, 31, 20))[0], m.NEW_YEAR_EVE_TRACK);
  assert.equal(m.menuPlaylist(true, new Date(2027, 0, 1, 2))[0], m.NEW_YEAR_EVE_TRACK);
  assert.ok(!m.menuPlaylist(true, new Date(2027, 0, 2)).includes(m.NEW_YEAR_EVE_TRACK));
  for (const t of [...m.CHRISTMAS_TRACKS, m.NEW_YEAR_EVE_TRACK]) assert.ok(fs.existsSync(`public/${t.file}`), t.file);
});
test('the « Horloge » app; texts in FR / EN / ES', () => {
  assert.ok((PHONE_APP_IDS as readonly string[]).includes('clock'));
  for (const l of ['fr', 'en', 'es'] as const) for (const k of ['app_d_clock', 'clk_mode_live', 'clk_timer_rang', 'clk_lap', 'ny_cd_in', 'ny_cd_happy', 'clk_ny_forced']) assert.ok(CODES_TRANSLATIONS[l][k], `${l} ${k}`);
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
