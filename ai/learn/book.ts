// The book of the pilots (ai/brain/versions.json) and which one the game has:
//
//   npx tsx ai/learn/book.ts list
//   npx tsx ai/learn/book.ts back [--to 2] --why "…"   # the pilot before this one, or none (stop) when there is none
//   npx tsx ai/learn/book.ts stop --why "…"            # nobody rides with a model: the usual autopilot, the usual NPCs
//   npx tsx ai/learn/book.ts resume                    # the current pilot again
//
// Going back needs no training and no Python: the very file that drove before,
// kept in ai/brain, is put back in the game. Every change is written in ai/brain/journal.json.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface Version { id: number; file: string; accepted: boolean; why: string; note?: string; date: string; /** refused by the judge, put in the game by its owner all the same */ chosen?: { date: string; why: string }; withdrawn?: { date: string; why: string }; [k: string]: unknown }
export interface Book { current: number; stopped?: { date: string; why: string }; versions: Version[] }
export interface Line { date: string; what: 'accepted' | 'refused' | 'chosen' | 'back' | 'stopped' | 'resumed'; version: number | null; why: string; [k: string]: unknown }
interface Card { version: number; bytes: number; sha256: string; stopped?: string }

/** May it drive in the game: the judge accepted it, or the owner of the game chose it. */
export const allowed = (v: Version) => v.accepted || Boolean(v.chosen);

export class Brain {
  constructor(private root = path.resolve(import.meta.dirname, '../..'), private today = () => new Date().toISOString().slice(0, 10)) {}
  private at = (...p: string[]) => path.join(this.root, ...p);
  private json = <T>(f: string) => JSON.parse(fs.readFileSync(f, 'utf8')) as T;
  private write = (f: string, d: unknown) => fs.writeFileSync(f, `${JSON.stringify(d, null, 1)}\n`);
  get book() {
    return this.json<Book>(this.at('ai/brain/versions.json'));
  }
  get journal(): Line[] {
    const f = this.at('ai/brain/journal.json');
    return fs.existsSync(f) ? this.json<Line[]>(f) : [];
  }
  note(l: Omit<Line, 'date'>) {
    this.write(this.at('ai/brain/journal.json'), [...this.journal, { date: this.today(), ...l }]);
  }
  /** Kept as the game had it: the model and its card, unchanged. */
  kept(id: number): { model: Buffer; card: Card } | null {
    const m = this.at(`ai/brain/pilot-v${id}.onnx`), c = this.at(`ai/brain/pilot-v${id}.card.json`);
    if (!fs.existsSync(m) || !fs.existsSync(c)) return null;
    const model = fs.readFileSync(m), card = this.json<Card>(c);
    if (card.version !== id || card.bytes !== model.length || card.sha256 !== createHash('sha256').update(model).digest('hex')) throw new Error(`ai/brain/pilot-v${id}.onnx is not the file that was checked`);
    return { model, card };
  }
  /** Puts in the game the pilot the book says, stopped or not. */
  place() {
    const b = this.book, k = this.kept(b.current);
    if (!k) throw new Error(`version ${b.current} was never made for the game (ai/train/export.py)`);
    fs.writeFileSync(this.at('src/ai/pilot/pilot.onnx'), k.model);
    this.write(this.at('src/ai/pilot/pilot.json'), b.stopped ? { ...k.card, stopped: b.stopped.why } : k.card);
  }
  /** The last one that drove in the game before the current one, and was not taken out. */
  before(b = this.book): Version | null {
    return b.versions.filter((v) => v.id < b.current && allowed(v) && !v.withdrawn && this.kept(v.id)).at(-1) ?? null;
  }
  back(why: string, to?: number): string {
    const b = this.book, from = b.versions.find((v) => v.id === b.current)!, v = to === undefined ? this.before(b) : b.versions.find((x) => x.id === to);
    if (to !== undefined && (!v || v.id === from.id || !allowed(v) || !this.kept(v.id))) throw new Error(`version ${to} cannot go in the game (refused, unknown, never made for it, or already there)`);
    if (!v) return `${this.stop(why)} (no earlier pilot has driven in the game)`;
    from.withdrawn = { date: this.today(), why };
    delete v.withdrawn;
    delete b.stopped;
    b.current = v.id;
    this.write(this.at('ai/brain/versions.json'), b);
    this.place();
    this.note({ what: 'back', version: v.id, from: from.id, why });
    return `version ${v.id} is back in the game, version ${from.id} is out`;
  }
  stop(why: string): string {
    const b = this.book;
    b.stopped = { date: this.today(), why };
    this.write(this.at('ai/brain/versions.json'), b);
    this.place();
    this.note({ what: 'stopped', version: b.current, why });
    return 'no pilot in the game: the usual autopilot and the usual NPCs drive';
  }
  resume(): string {
    const b = this.book;
    if (!b.stopped) throw new Error('it is not stopped');
    delete b.stopped;
    this.write(this.at('ai/brain/versions.json'), b);
    this.place();
    this.note({ what: 'resumed', version: b.current, why: '' });
    return `version ${b.current} drives again`;
  }
}

if (process.argv[1]?.endsWith('book.ts')) {
  const [what, ...args] = process.argv.slice(2), opt = (n: string) => { const i = args.indexOf(`--${n}`); return i < 0 ? undefined : args[i + 1]; };
  const brain = new Brain(), why = (opt('why') ?? '').trim(), to = opt('to');
  try {
    if (what === 'list') {
      const b = brain.book;
      for (const v of b.versions) console.log(`${v.id === b.current ? '→' : ' '} v${v.id}  ${v.date}  ${v.withdrawn ? `out since ${v.withdrawn.date}: ${v.withdrawn.why}` : `${v.accepted ? '' : v.chosen ? 'refused, chosen by the owner: ' : 'refused: '}${v.why}`}  ${v.note ?? ''}`);
      if (b.stopped) console.log(`stopped since ${b.stopped.date}: ${b.stopped.why}`);
    } else if (what === 'place') brain.place();
    else if (what === 'resume') console.log(brain.resume());
    else if ((what === 'back' || what === 'stop') && why) console.log(what === 'stop' ? brain.stop(why) : brain.back(why, to ? Number(to) : undefined));
    else throw new Error('npx tsx ai/learn/book.ts list | back [--to n] --why "…" | stop --why "…" | resume | place');
  } catch (e) {
    console.error((e as Error).message);
    process.exit(2);
  }
}
