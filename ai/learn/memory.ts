// The memory of experiences (TENZA SELF LEARNING ENGINE): what the players sent,
// checked and judged again, sorted in two piles that are never mixed up.
// - examples: good rides of players, which a pilot may be shown to imitate;
// - situations: mistakes and hard moments, only counted by what was hard in
//   them, so that the next training has more trips of that kind in the lab.
// It trains nothing by itself.
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { EXP_FRAME, EXP_KINDS, EXP_MAX, checkFrames, checkHead, factsOf, fromInts, judge, type ExpKind, type ExpWho } from '../../src/ai/experience';
import { OBS_AT, OBS_SIZE } from '../../src/ai/observation';
import type { Skill } from '../lab/scenarios';

export interface Moment { who: ExpWho; kind: ExpKind; frames: Float32Array; skill: Skill }
export interface Memory {
  examples: Moment[]; situations: Moment[];
  refused: { broken: number; twice: number; notAnExample: number; alike: number };
}

/** An experience as sent, back to numbers (null: broken). */
export function read(line: string): Omit<Moment, 'skill'> & { sum: string } | null {
  try {
    const p = JSON.parse(line) as unknown;
    if (!checkHead(p)) return null;
    const raw = gunzipSync(Buffer.from(p.data, 'base64'), { maxOutputLength: EXP_MAX * EXP_FRAME * 2 });
    if (raw.length !== p.n * EXP_FRAME * 2) return null;
    const ints = Int16Array.from({ length: raw.length / 2 }, (_, i) => raw.readInt16LE(i * 2));
    return checkFrames(p, ints) ? { who: p.who, kind: p.kind, frames: fromInts(ints), sum: createHash('sha256').update(raw).digest('hex') } : null;
  } catch {
    return null;
  }
}

/** Which of the lab's skills the moment is about, from its last seconds. */
export function skillOf(f: Float32Array): Skill {
  const n = f.length / EXP_FRAME, end = f.subarray(Math.max(0, n - 35) * EXP_FRAME), r = factsOf(end);
  let person = false, car = false, close = Infinity, wall = 0;
  for (let i = 0; i < end.length; i += EXP_FRAME) {
    for (let m = 0; m < 5; m++) {
      const q = i + OBS_AT.movers + m * 7;
      if (end[q] <= 0) continue;
      const front = end[q + 2] * 30, side = Math.abs(end[q + 1] * 10), d = Math.hypot(front, side);
      if (front < -1 || side > 3.5 || d > 14) continue;
      // (a car is over a metre long on each side of its middle)
      if (end[q + 5] * 3 < 1) person = true;
      else car = true;
      close = Math.min(close, d);
    }
    for (let k = 0; k < 7; k++) wall = Math.max(wall, end[i + OBS_AT.rays + k]);
  }
  if (person && close < 9) return r.need > 4.5 ? 'surprise' : 'people';
  if (car) return r.need > 4.5 ? 'surprise' : 'traffic';
  if (r.stop) return 'stops';
  if (r.bend) return r.maxLat > 1 ? 'tight' : 'curves';
  return wall > 0.85 ? 'obstacles' : 'city';
}

/** Two rides that look the same teach once: a coarse print of what was seen, each second. */
function print(f: Float32Array): string {
  const out: number[] = [];
  for (let i = 0; i < f.length; i += EXP_FRAME * 10) for (const k of [0, OBS_AT.lat, OBS_AT.preview + 9, OBS_AT.goal + 2, OBS_AT.movers + 1, OBS_AT.movers + 2, OBS_SIZE, OBS_SIZE + 1]) out.push(Math.round(f[i + k] * 8));
  return out.join(',');
}

/** `perSkill`: at most this many examples of one skill, so that the common ones do not drown the others. */
export function sortExperiences(lines: Iterable<string>, perSkill = 150): Memory {
  const m: Memory = { examples: [], situations: [], refused: { broken: 0, twice: 0, notAnExample: 0, alike: 0 } };
  const sums = new Set<string>(), prints = new Set<string>(), count = new Map<Skill, number>();
  for (const line of lines) {
    if (!line.trim()) continue;
    const e = read(line);
    if (!e) {
      m.refused.broken++;
      continue;
    }
    if (sums.has(e.sum)) {
      m.refused.twice++;
      continue;
    }
    sums.add(e.sum);
    const moment: Moment = { who: e.who, kind: e.kind, frames: e.frames, skill: skillOf(e.frames) };
    if (e.kind !== 'good' && e.kind !== 'avoided') {
      m.situations.push(moment);
      continue;
    }
    // Judged again with today's rules, not those of the version that sent it
    if (e.who !== 'player' || !judge(e.frames)) {
      m.refused.notAnExample++;
      continue;
    }
    const p = print(e.frames), n = count.get(moment.skill) ?? 0;
    if (prints.has(p) || n >= perSkill) {
      m.refused.alike++;
      continue;
    }
    prints.add(p);
    count.set(moment.skill, n + 1);
    m.examples.push(moment);
  }
  return m;
}

/**
 * How often each kind of trip should come up in the next training: the usual
 * mix (ai/train/train.py), up to twice as much of what went wrong in the game.
 * Under 20 situations nothing is concluded.
 */
export function mixFrom(usual: Record<Skill, number>, situations: Pick<Moment, 'skill' | 'kind'>[]): Record<Skill, number> {
  const out = { ...usual };
  if (situations.length < 20) return out;
  // (a hit or a fall says more than the guard braking or a player taking over)
  const weigh = (k: ExpKind) => (k === 'hit' || k === 'fall' ? 3 : k === 'stuck' ? 2 : 1);
  const all = situations.reduce((s, x) => s + weigh(x.kind), 0);
  for (const k of Object.keys(out) as Skill[]) {
    const share = situations.filter((x) => x.skill === k).reduce((s, x) => s + weigh(x.kind), 0) / all;
    out[k] = Math.round(usual[k] * (1 + Math.min(1, share * 2)) * 100) / 100;
  }
  return out;
}

export const tally = (list: Moment[]) => {
  const by = <K extends string>(f: (m: Moment) => K) => list.reduce((o, m) => ({ ...o, [f(m)]: (o[f(m)] ?? 0) + 1 }), {} as Record<string, number>);
  return { total: list.length, kinds: Object.fromEntries(EXP_KINDS.map((k) => [k, by((m) => m.kind)[k] ?? 0]).filter(([, n]) => n)), skills: by((m) => m.skill), who: by((m) => m.who) };
};
