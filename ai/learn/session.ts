// Prepares a training session from the experiences downloaded from the
// administrators' page (/admin › TENZA PILOT › « Télécharger ») :
//
//   npx tsx ai/learn/session.ts tenza-experiences.jsonl [more.jsonl …] --out ai/runs/session
//
// Written: session.json (how many, of what, what was refused, the mix of trips to
// train on) and examples.f32 (the good rides: observations and answers, one
// after the other). ai/train/train.py reads both with --session. No model is
// trained nor changed here.
import fs from 'node:fs';
import path from 'node:path';
import { EXP_FRAME, EXP_VERSION } from '../../src/ai/experience';
import { ACT_SIZE, OBS_SIZE, OBS_VERSION } from '../../src/ai/observation';
import { KINDS, type Kind } from '../lab/scenarios';
import { mixFrom, sortExperiences, tally } from './memory';

const args = process.argv.slice(2), o = args.indexOf('--out');
const out = o >= 0 ? args.splice(o, 2)[1] : 'ai/runs/session';
if (!args.length) {
  console.error('npx tsx ai/learn/session.ts <experiences.jsonl …> [--out ai/runs/session]');
  process.exit(2);
}
// (the usual mix stays where it is, in ai/train/train.py)
const py = fs.readFileSync(path.join(import.meta.dirname, '../train/train.py'), 'utf8');
const usual = Object.fromEntries([...py.match(/^MIX = dict\((.*)\)$/m)![1].matchAll(/(\w+)=([\d.]+)/g)].map((m) => [m[1], Number(m[2])])) as Record<Kind, number>;
if (KINDS.some((k) => !(usual[k] > 0))) throw new Error('MIX of train.py: a kind of trip is missing');

const m = sortExperiences(args.flatMap((f) => fs.readFileSync(f, 'utf8').split('\n')));
const frames = m.examples.reduce((s, e) => s + e.frames.length / EXP_FRAME, 0);
const all = new Float32Array(frames * EXP_FRAME);
let at = 0;
for (const e of m.examples) {
  all.set(e.frames, at);
  at += e.frames.length;
}
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'examples.f32'), new Uint8Array(all.buffer));
const session = {
  made: new Date().toISOString().slice(0, 10), expVersion: EXP_VERSION, obsVersion: OBS_VERSION, obsSize: OBS_SIZE, actSize: ACT_SIZE, frames,
  examples: tally(m.examples), situations: tally(m.situations), refused: m.refused, mix: mixFrom(usual, m.situations), usual,
};
fs.writeFileSync(path.join(out, 'session.json'), `${JSON.stringify(session, null, 1)}\n`);
console.log(JSON.stringify(session, null, 1));
console.log(`\n${m.examples.length} examples (${frames} moments), ${m.situations.length} situations → ${out}`);
