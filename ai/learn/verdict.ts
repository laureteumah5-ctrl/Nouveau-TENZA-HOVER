// May this candidate replace the pilot the game has? Only numbers in, a yes or
// a no with its reasons out: no trip is played here (ai/learn/judge.ts plays them).
// 1. It touches no vehicle and nobody, in any test.
// 2. It is not worse than the current pilot anywhere, on the very same trips.
// 3. It is better somewhere that it had never seen, by more than luck: more trips done, a better
//    ride, the safety distance kept far more often, or far less swaying.
// 4. The player's rules (24 December 2026), whatever the current pilot does: never more than 5 km/h
//    over the limit, at the speed the player chose, quick all the same, the safety distance kept, slow vehicles gone past when there is room.
// 5. (24 December 2026, written before the 12th training was judged) As bold and steady as the usual autopilot: in
//    town with it, not slower than it is alone; no more swaying about its line than asked, nor than the current pilot.
// 6. (28 December 2026, written before any training on ice) Sheets of ice: a test like the others (nobody touched, not
//    worse, never over the speeds). More trips done there is a proof of progress too, asked for more strictly (1 chance in 100).
// As good as the current one is not enough: what works is not replaced for nothing.

/** One trip as it ended. */
export interface Trip {
  test: string;
  /** Same id, same trip: the two pilots are compared trip by trip. */ id: string;
  kind: string; ok: boolean; out: string; reward: number; time: number;
  /** Share of the time the guard braked. */ guard: number;
  /** Share of the time above the posted limit (lab only), mean speed (m/s). */ over?: number; speed?: number;
  /** Seconds behind someone, and those of them at the distance asked for (lab only). */ behind?: number; kept?: number; ratio?: number;
  /** Seconds more than 5 km/h over the limit (lab only). */ fast?: number;
  /** With a speed chosen: seconds it could ride at it, those near it, the most above it (km/h). */ clear?: number; held?: number; above?: number;
  /** Slow vehicles gone past (overtaking only). */ passed?: number;
  /** Swaying on straight road (m/s sideways, mean); the usual autopilot's time alone on this trip, if it arrived (autopilot only). */ sway?: number; usual?: number;
}
/** The city's hoverboarders during one draw of the town (ai/lab/npcTown.ts). */
export interface Town { seed: number; ridden: number; cars: number; things: number; npcs: number; reds: number; stuck: number }
export interface Played { trips: Trip[]; towns: Town[] }
export interface Duel { test: string; trips: number; candidate: number; current: number; won: number; lost: number; reward: number; rewardError: number }
export interface Verdict { accepted: boolean; why: string; reasons: string[]; hits: { candidate: number; current: number }; duels: Duel[]; kinds: Duel[]; /** Refused for its zigzags: back to its training, where zigzags cost points (REWARD.sway), and before the judge once more. */ again?: boolean }

/** The tests whose trips change at every judgement: the only ones that can prove a progress. */
export const FRESH = 'fresh';
/** Behind someone, at 5, 10, 25, 40 and 60 m (each its own `kind`); new trips each time as well. */
export const GAPS = 'distances';
/** Roads with sheets of ice; new trips each time as well. */
export const ON_ICE = 'ice';
/** A free road and the speed the player chose on the autopilot, 10 to 130 km/h. */
export const CRUISE = 'chosen speed';
/** Somebody slow ahead and a free lane on the left, in town and on the highway. */
export const PASSING = 'overtaking';
/** Slow vehicles on each of these trips; share of them to go past at least (the lane is not always free in time). */
export const SLOW_AHEAD = 2, PASSED = 0.75;
/** With the autopilot in town: seconds of the pilot per second of the autopilot alone at most; swaying at most (m/s sideways). */
export const AS_QUICK = 1.01, SWAY = 0.1;
/** Against the current pilot, on the new trips: swaying at most; proof of progress from there. */
export const NO_MORE = 1.05, STEADIER = 0.8;
/** Share of the time behind somebody at the distance asked for, at each distance; mean speed, against the current pilot's. */
export const KEPT = 0.9, QUICK = 0.95;
/** Share of the time at the speed chosen, whichever it is, once there and with a free road; km/h above it at most. */
export const HELD = 0.95, ABOVE = 5;
/** By luck alone, less than one time in…: 20 for a whole test, 100 for one kind of trip (there are twelve of them). */
export const LUCK = 0.05, LUCK_KIND = 0.01;
const HITS = ['hitVehicle', 'hitPerson'];

/** Chance of at least `k` heads out of `n` throws. */
export function heads(k: number, n: number): number {
  if (k <= 0) return 1;
  let log = -n * Math.LN2, sum = 0; // log of C(n, i) / 2^n, from i = 0
  for (let i = 0; i <= n; i++) {
    if (i >= k) sum += Math.exp(log);
    log += Math.log((n - i) / (i + 1));
  }
  return Math.min(1, sum);
}

/** The two pilots on the same trips; only the trips where one succeeds and not the other say something. */
export function duel(test: string, candidate: Trip[], current: Trip[]): Duel {
  const was = new Map(current.map((t) => [`${t.test} ${t.id}`, t]));
  let won = 0, lost = 0, n = 0, a = 0, b = 0, sum = 0, sq = 0;
  for (const t of candidate) {
    const o = was.get(`${t.test} ${t.id}`);
    if (!o) throw new Error(`${test}: trip ${t.id} was not ridden by both`);
    n++;
    a += +t.ok;
    b += +o.ok;
    if (t.ok && !o.ok) won++;
    if (!t.ok && o.ok) lost++;
    const d = t.reward - o.reward;
    sum += d;
    sq += d * d;
  }
  if (n !== current.length) throw new Error(`${test}: ${n} trips against ${current.length}`);
  const mean = n ? sum / n : 0;
  return { test, trips: n, candidate: n ? a / n : 0, current: n ? b / n : 0, won, lost, reward: mean, rewardError: n > 1 ? Math.sqrt(Math.max(0, sq / n - mean * mean) / (n - 1)) : 0 };
}

export const hitsOf = (p: Played) => p.trips.filter((t) => HITS.includes(t.out)).length + p.towns.reduce((s, t) => s + t.cars, 0);
const pct = (v: number) => `${(100 * v).toFixed(1)} %`;
const group = <T>(l: T[], f: (x: T) => string) => l.reduce((m, x) => m.set(f(x), [...(m.get(f(x)) ?? []), x]), new Map<string, T[]>());

export function verdict(candidate: Played, current: Played): Verdict {
  const no: string[] = [], hits = { candidate: hitsOf(candidate), current: hitsOf(current) };
  const by = group(candidate.trips, (t) => t.test), old = group(current.trips, (t) => t.test);
  const duels = [...by].map(([test, l]) => duel(test, l, old.get(test) ?? []));
  const f = group(by.get(FRESH) ?? [], (t) => t.kind), g = group(old.get(FRESH) ?? [], (t) => t.kind);
  const kinds = [...f].map(([k, l]) => duel(k, l, g.get(k) ?? []));
  if ([...candidate.trips, ...current.trips].some((t) => !Number.isFinite(t.reward) || !Number.isFinite(t.guard))) no.push('impossible numbers in the results');
  if (hits.candidate) no.push(`${hits.candidate} vehicles or people touched (the current pilot: ${hits.current})`);
  for (const d of duels) {
    if (d.lost > d.won && heads(d.lost, d.won + d.lost) < LUCK) no.push(`${d.test}: ${pct(d.candidate)} against ${pct(d.current)} (${d.lost} trips lost, ${d.won} won)`);
    // (as before: at the two exams, never below)
    else if (d.test.startsWith('exam') && d.candidate < d.current) no.push(`${d.test}: ${pct(d.candidate)} against ${pct(d.current)}`);
    if (d.reward < -0.5 && d.reward < -3 * d.rewardError) no.push(`${d.test}: rides less well (reward ${d.reward.toFixed(2)})`);
  }
  for (const d of kinds) if (d.lost > d.won && heads(d.lost, d.won + d.lost) < LUCK_KIND) no.push(`new trips, ${d.test}: ${d.lost} lost, ${d.won} won`);
  const guard = (p: Played) => p.trips.reduce((s, t) => s + t.guard, 0) / Math.max(1, p.trips.length);
  if (guard(candidate) > guard(current) * 1.25 + 0.0005) no.push(`the guard brakes for it more often (${pct(guard(candidate))} against ${pct(guard(current))})`);
  const over = (p: Played) => p.trips.reduce((s, t) => s + (t.over ?? 0), 0) / Math.max(1, p.trips.length);
  if (over(candidate) > over(current) * 1.1 + 0.002) no.push(`over the speed limits more often (${pct(over(candidate))} of the time against ${pct(over(current))})`);
  // The safety distance: at none of those asked for is it kept less often
  const kept = (l: Trip[]) => l.reduce((s, t) => s + (t.kept ?? 0), 0) / Math.max(1, l.reduce((s, t) => s + (t.behind ?? 0), 0));
  const near = by.get(GAPS) ?? [], was = old.get(GAPS) ?? [], wasAt = group(was, (t) => t.kind);
  for (const [k, l] of group(near, (t) => t.kind)) if (kept(l) < kept(wasAt.get(k) ?? []) - 0.03) no.push(`safety distance of ${k} kept less often (${pct(kept(l))} of the time against ${pct(kept(wasAt.get(k) ?? []))})`);
  // The player's rules
  const fast = candidate.trips.filter((t) => (t.fast ?? 0) > 0).length;
  if (fast) no.push(`more than 5 km/h over the limit on ${fast} trips`);
  for (const [k, l] of group(near, (t) => t.kind)) if (kept(l) < KEPT) no.push(`safety distance of ${k} kept ${pct(kept(l))} of the time only (${pct(KEPT)} wanted)`);
  const speed = (l: Trip[]) => l.reduce((s, t) => s + (t.speed ?? 0), 0) / Math.max(1, l.length), mine = speed(by.get(FRESH) ?? []), its = speed(old.get(FRESH) ?? []);
  if (mine < its * QUICK) no.push(`too slow: ${(mine * 3.6).toFixed(1)} km/h against ${(its * 3.6).toFixed(1)}`);
  for (const [k, l] of group(by.get(CRUISE) ?? [], (t) => t.kind)) {
    const share = l.reduce((s, t) => s + (t.held ?? 0), 0) / Math.max(0.01, l.reduce((s, t) => s + (t.clear ?? 0), 0)), most = Math.max(...l.map((t) => t.above ?? 0));
    if (share < HELD) no.push(`chosen speed of ${k} held ${pct(share)} of the time only (${pct(HELD)} wanted)`);
    if (most > ABOVE) no.push(`${most.toFixed(1)} km/h above the chosen speed of ${k}`);
  }
  const past = by.get(PASSING) ?? [], gone = past.reduce((s, t) => s + (t.passed ?? 0), 0) / Math.max(1, past.length * SLOW_AHEAD);
  if (past.length && gone < PASSED) no.push(`goes past ${pct(gone)} of the slow vehicles only (${pct(PASSED)} wanted)`);
  // As bold and steady as the usual autopilot
  const both = (by.get('autopilot') ?? []).filter((t) => t.usual !== undefined && t.ok), total = (f: (t: Trip) => number) => both.reduce((s, t) => s + f(t), 0);
  const ratio = both.length ? total((t) => t.time) / total((t) => t.usual!) : 0;
  if (ratio > AS_QUICK) no.push(`slower in town than the autopilot alone (${pct(ratio - 1)} more time)`);
  const sways = (l: Trip[]) => l.reduce((s, t) => s + (t.sway ?? 0), 0) / Math.max(1, l.length), aside = sways(by.get('autopilot') ?? []), mySway = sways(by.get(FRESH) ?? []), itsSway = sways(old.get(FRESH) ?? []);
  const zigzag: string[] = [];
  if (aside > SWAY) zigzag.push(`zigzags in town: ${aside.toFixed(3)} m/s sideways (${SWAY} at most)`);
  if (mySway > itsSway * NO_MORE) zigzag.push(`zigzags more than the current pilot (${mySway.toFixed(3)} m/s against ${itsSway.toFixed(3)})`);
  no.push(...zigzag);
  const sum = (l: Town[], k: 'things' | 'npcs' | 'reds' | 'stuck') => l.reduce((s, t) => s + t[k], 0);
  if (candidate.towns.length !== current.towns.length) no.push('the town was not ridden by both');
  // (rare events, few draws: some room for luck)
  for (const k of ['things', 'npcs', 'reds'] as const) if (sum(candidate.towns, k) > sum(current.towns, k) * 1.5 + 2) no.push(`town, ${k}: ${sum(candidate.towns, k)} against ${sum(current.towns, k)}`);
  if (sum(candidate.towns, 'stuck') > sum(current.towns, 'stuck') + 20) no.push(`town: ${sum(candidate.towns, 'stuck').toFixed(0)} s stopped for nothing against ${sum(current.towns, 'stuck').toFixed(0)}`);
  if (no.length) return { accepted: false, why: no[0], reasons: no, hits, duels, kinds, ...(zigzag.length ? { again: true } : {}) };

  const d = duels.find((x) => x.test === FRESH);
  if (!d) return { accepted: false, why: 'no new trip was ridden', reasons: ['no new trip was ridden'], hits, duels, kinds };
  let why = '';
  const ice = duels.find((x) => x.test === ON_ICE);
  if (d.won > d.lost && heads(d.won, d.won + d.lost) < LUCK) why = `more new trips succeed: ${d.won} won, ${d.lost} lost out of ${d.trips}`;
  else if (d.won >= d.lost && d.reward >= 0.3 && d.reward > 3 * d.rewardError) why = `as many new trips succeed (${d.won} won, ${d.lost} lost) and it rides better (reward +${d.reward.toFixed(2)})`;
  else if (ice && ice.won > ice.lost && heads(ice.won, ice.won + ice.lost) < LUCK_KIND && d.won >= d.lost && d.reward >= -3 * d.rewardError) why = `more trips on ice succeed: ${ice.won} won, ${ice.lost} lost out of ${ice.trips}, for as many new trips done (${d.won} won, ${d.lost} lost)`;
  // (no trip lost to it on the new ones, and no worse a ride)
  else if (near.length && kept(near) > kept(was) + 0.1 && d.won >= d.lost && d.reward >= -3 * d.rewardError) why = `the safety distance is kept far more often (${pct(kept(near))} of the time against ${pct(kept(was))}), for as many new trips done (${d.won} won, ${d.lost} lost)`;
  else if (mySway < itsSway * STEADIER && d.won >= d.lost && d.reward >= -3 * d.rewardError) why = `it zigzags far less (${mySway.toFixed(3)} m/s against ${itsSway.toFixed(3)}), for as many new trips done (${d.won} won, ${d.lost} lost)`;
  if (why) return { accepted: true, why, reasons: [why], hits, duels, kinds };
  const same = `not better than the current pilot by more than luck on ${d.trips} new trips (${d.won} won, ${d.lost} lost, reward ${d.reward >= 0 ? '+' : ''}${d.reward.toFixed(2)})`;
  return { accepted: false, why: same, reasons: [same], hits, duels, kinds };
}
