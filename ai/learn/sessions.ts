// The trainings that really took place, for the control centre (/admin/pilot):
// read from what they wrote themselves (train.py's log, the judge's report),
// never typed by hand.
//
//   npx tsx ai/learn/sessions.ts add <x.log.jsonl> [--report report.json] [--from 2] [--where github] [--trial]
//                                [--file ai/brain/sessions.json]
//
// The nights' rounds go on the branch `tenza-pilot-reports` (nothing is deployed from it).
import fs from 'node:fs';
import path from 'node:path';
import type { Marks, Report } from './judge';

/** One look at the pilot during a training: the 504 trips that choose among its steps. */
export interface Step { moments: number | null; success: number; time: number; speed?: number; over?: number; /** share of the time behind someone spent at the distance asked for */ gaps?: number; seconds: number }
export interface Session {
  id: string; date: string; where: 'laboratoire' | 'github'; way: 'imitate' | 'improve';
  /** The version it started from, when written down. */ from: number | null;
  minutes: number; steps: Step[];
  /** A short try of the whole chain: it could not enter the game. */ trial?: boolean;
  judged: null | {
    accepted: boolean; why: string; draw: number; size: number; against: number | null;
    tests: Record<string, { candidate: Marks; current: Marks }>;
    /** Behind someone, for each distance asked for (« 5 m »…): share of that time at the right distance, from 0 to 1. */
    distances?: Record<string, { candidate: number; current: number }>;
    town: null | { minutes: number; candidate: number; current: number };
  };
}

export function sessionOf(log: string, o: { date: string; id: string; report?: Report | null; from?: number | null; where?: Session['where']; trial?: boolean }): Session {
  const lines = log.split('\n').filter(Boolean).map((l) => JSON.parse(l) as Record<string, number> & { step: string });
  if (!lines.length) throw new Error('an empty log: no training there');
  const r = o.report, t = r?.towns, d = r?.tests.distances;
  return {
    id: o.id, date: o.date, where: o.where ?? 'laboratoire', way: lines.some((l) => l.step === 'imitate') ? 'imitate' : 'improve', from: o.from ?? null,
    minutes: Math.round(lines.at(-1)!.seconds / 60),
    steps: lines.map((l) => ({ moments: l.moments ?? null, success: l.success, time: l.time, ...(l.speed === undefined ? {} : { speed: l.speed, over: l.over }), ...(l.gaps === undefined ? {} : { gaps: l.gaps }), seconds: Math.round(l.seconds) })),
    ...(o.trial ? { trial: true } : {}),
    judged: r ? {
      accepted: r.accepted, why: r.why, draw: r.draw, size: r.size, against: r.against.version,
      tests: Object.fromEntries(Object.entries(r.tests).map(([k, v]) => [k, { candidate: v.candidate.all, current: v.current.all }])),
      ...(d ? { distances: Object.fromEntries(Object.entries(d.candidate).filter(([k]) => k !== 'all').map(([k, m]) => [k, { candidate: m.kept ?? 0, current: d.current[k]?.kept ?? 0 }])) } : {}),
      town: t?.candidate.length ? { minutes: t.candidate.length * 3, candidate: t.candidate.reduce((s, x) => s + x.cars, 0), current: t.current.reduce((s, x) => s + x.cars, 0) } : null,
    } : null,
  };
}

/** Kept in order; the same one again takes its own place. */
export const withSession = (list: Session[], s: Session, max = 400) => [...list.filter((x) => x.id !== s.id), s].sort((a, b) => a.date.localeCompare(b.date)).slice(-max);

if (process.argv[1]?.endsWith('sessions.ts')) {
  const [what, log, ...args] = process.argv.slice(2), opt = (n: string) => { const i = args.indexOf(`--${n}`); return i < 0 ? undefined : args[i + 1]; };
  if (what !== 'add' || !log || !fs.existsSync(log)) {
    console.error('npx tsx ai/learn/sessions.ts add <x.log.jsonl> [--report report.json] [--from 2] [--where github] [--trial] [--id …] [--file sessions.json]');
    process.exit(2);
  }
  const file = opt('file') ?? path.resolve(import.meta.dirname, '../brain/sessions.json'), report = opt('report'), date = fs.statSync(log).mtime.toISOString().slice(0, 16);
  const s = sessionOf(fs.readFileSync(log, 'utf8'), {
    date: `${date}Z`, id: opt('id') ?? date, from: opt('from') ? Number(opt('from')) : null, where: opt('where') === 'github' ? 'github' : 'laboratoire', trial: args.includes('--trial'),
    report: report && fs.existsSync(report) ? (JSON.parse(fs.readFileSync(report, 'utf8')) as Report) : null,
  });
  const before = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as Session[]) : [];
  // (one session per line: the changes stay readable)
  fs.writeFileSync(file, `[\n${withSession(before, s).map((x) => JSON.stringify(x)).join(',\n')}\n]\n`);
  console.log(`${s.id}: ${s.way}, ${s.minutes} min, ${s.steps.length} looks, ${s.judged ? (s.judged.accepted ? 'accepted' : 'refused') : 'not judged'} → ${file}`);
}
