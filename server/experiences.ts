// Experiences for TENZA PILOT's trainings (src/ai/experience.ts), sent by the
// games of the players who agreed. Checked again here (the network is open to
// anyone), kept with the accounts' storage, taken by the administrators for the
// lab. Kept: the numbers, who was riding (a player, the pilot, an NPC), what
// happened, the day it came. Never: an address, a device, an account, an hour.
import express, { type Express } from 'express';
import fs from 'fs';
import path from 'path';
import { createHash } from 'crypto';
import { promisify } from 'util';
import { gunzip } from 'zlib';
import { Limiter } from './accounts';
import { EXP_FRAME, EXP_KINDS, EXP_MAX, checkFrames, checkHead, fromInts, type ExpKind, type ExpWho, type PackedExperience } from '../src/ai/experience';
import { mixFrom, skillOf } from '../ai/learn/memory';
import type { Skill } from '../ai/lab/scenarios';

/** Kept at most of each kind (the oldest go first: about 35 MB in all), and for how long. */
export const EXP_KEPT = 600;
export const EXP_DAYS = 180;
/** Under this many situations, nothing is concluded. */
const ENOUGH = 20;
/** Sent together at most. */
const BATCH = 8;

export interface StoredExperience extends PackedExperience { id: number; day: string }
export interface ExperienceCount { kind: ExpKind; who: ExpWho; n: number; bytes: number }

export interface ExperienceStore {
  readonly kind: 'file' | 'postgres';
  /** How many were new (the same one twice counts once). */
  add(list: { e: PackedExperience; sum: string }[], day: string): Promise<number>;
  count(): Promise<{ counts: ExperienceCount[]; oldest: string; newest: string }>;
  /** In order, after `id`. */
  read(after: number, max: number): Promise<StoredExperience[]>;
  clear(): Promise<number>;
  /** Erases what came more than EXP_DAYS before `day` (asked every day, whether anything comes or not). */
  prune(day: string): Promise<void>;
}

const dayBefore = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86400e3).toISOString().slice(0, 10);

export class FileExperienceStore implements ExperienceStore {
  readonly kind = 'file' as const;
  private file: string;
  private all: (StoredExperience & { sum: string })[] = [];
  private last = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(dir: string, private kept = EXP_KEPT) {
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'experiences.json');
    try {
      const d = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (Array.isArray(d?.all)) [this.all, this.last] = [d.all, Number(d.last) || 0];
    } catch {
      // first start
    }
  }
  private flush() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const tmp = `${this.file}.tmp`;
      try {
        fs.writeFileSync(tmp, JSON.stringify({ last: this.last, all: this.all }));
        fs.renameSync(tmp, this.file);
      } catch (e) {
        console.error(`experiences: cannot write ${this.file}: ${(e as Error).message}`);
      }
    }, 300);
  }
  async add(list: { e: PackedExperience; sum: string }[], day: string) {
    let n = 0;
    for (const { e, sum } of list) {
      if (this.all.some((x) => x.sum === sum)) continue;
      this.all.push({ ...e, id: ++this.last, day, sum });
      n++;
    }
    await this.prune(day);
    const left: Record<string, number> = {};
    this.all = this.all.reverse().filter((x) => (left[x.kind] = (left[x.kind] ?? 0) + 1) <= this.kept).reverse();
    this.flush();
    return n;
  }
  async count() {
    const by = new Map<string, ExperienceCount>();
    for (const x of this.all) {
      const k = `${x.kind} ${x.who}`, c = by.get(k) ?? { kind: x.kind, who: x.who, n: 0, bytes: 0 };
      c.n++;
      c.bytes += Math.round(x.data.length * 0.75);
      by.set(k, c);
    }
    return { counts: [...by.values()], oldest: this.all[0]?.day ?? '', newest: this.all[this.all.length - 1]?.day ?? '' };
  }
  async read(after: number, max: number) {
    return this.all.filter((x) => x.id > after).slice(0, max).map(({ sum: _, ...e }) => e);
  }
  async prune(day: string) {
    const old = dayBefore(day, EXP_DAYS), n = this.all.length;
    this.all = this.all.filter((x) => x.day >= old);
    if (this.all.length !== n) this.flush();
  }
  async clear() {
    const n = this.all.length;
    this.all = [];
    this.flush();
    return n;
  }
}

export async function openPgExperienceStore(url: string): Promise<ExperienceStore> {
  const pg = await import('pg');
  const Pool = (pg as unknown as { default?: typeof pg }).default?.Pool ?? pg.Pool;
  const pool = new Pool({ connectionString: url, max: 2 });
  await pool.query('CREATE TABLE IF NOT EXISTS tenza_experiences (id BIGSERIAL PRIMARY KEY, day DATE NOT NULL, kind TEXT NOT NULL, who TEXT NOT NULL, v INT NOT NULL, obs INT NOT NULL, n INT NOT NULL, sum TEXT NOT NULL UNIQUE, data BYTEA NOT NULL)');
  await pool.query('CREATE INDEX IF NOT EXISTS tenza_experiences_kind ON tenza_experiences (kind, id)');
  const prune = async (day: string) => void (await pool.query('DELETE FROM tenza_experiences WHERE day < $1', [dayBefore(day, EXP_DAYS)]));
  return {
    kind: 'postgres',
    prune,
    async add(list, day) {
      let n = 0;
      for (const { e, sum } of list) {
        const r = await pool.query('INSERT INTO tenza_experiences (day, kind, who, v, obs, n, sum, data) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (sum) DO NOTHING', [day, e.kind, e.who, e.v, e.obs, e.n, sum, Buffer.from(e.data, 'base64')]);
        n += r.rowCount ?? 0;
      }
      for (const kind of new Set(list.map((x) => x.e.kind))) await pool.query('DELETE FROM tenza_experiences WHERE id IN (SELECT id FROM tenza_experiences WHERE kind = $1 ORDER BY id DESC OFFSET $2)', [kind, EXP_KEPT]);
      await prune(day);
      return n;
    },
    async count() {
      const r = await pool.query('SELECT kind, who, COUNT(*)::int AS n, SUM(LENGTH(data))::float8 AS bytes FROM tenza_experiences GROUP BY kind, who');
      const d = await pool.query("SELECT TO_CHAR(MIN(day), 'YYYY-MM-DD') AS oldest, TO_CHAR(MAX(day), 'YYYY-MM-DD') AS newest FROM tenza_experiences");
      return { counts: r.rows as ExperienceCount[], oldest: d.rows[0]?.oldest ?? '', newest: d.rows[0]?.newest ?? '' };
    },
    async read(after, max) {
      const r = await pool.query("SELECT id::float8 AS id, TO_CHAR(day, 'YYYY-MM-DD') AS day, kind, who, v, obs, n, data FROM tenza_experiences WHERE id > $1 ORDER BY id LIMIT $2", [after, max]);
      return r.rows.map((x) => ({ ...x, data: (x.data as Buffer).toString('base64') }) as StoredExperience);
    },
    async clear() {
      return (await pool.query('DELETE FROM tenza_experiences')).rowCount ?? 0;
    },
  };
}

/** Same rule as the accounts and the comments: DATABASE_URL, else DATA_DIR / ./data, off on Render without either. */
export async function openExperienceStore(env = process.env): Promise<{ store: ExperienceStore | null; why: string }> {
  if (env.DATABASE_URL) {
    try {
      return { store: await openPgExperienceStore(env.DATABASE_URL), why: 'postgres' };
    } catch (e) {
      return { store: null, why: `database unreachable: ${(e as Error).message}` };
    }
  }
  if (env.RENDER && !env.DATA_DIR) return { store: null, why: 'no lasting storage (set DATABASE_URL)' };
  return { store: new FileExperienceStore(env.DATA_DIR || path.join(process.cwd(), 'data')), why: 'file' };
}

const unzip = promisify(gunzip);
/** Unpacked and checked: only the known fields go on. Null: not something the game sends. */
export async function openPacked(o: unknown): Promise<{ e: PackedExperience; sum: string; ints: Int16Array } | null> {
  if (!checkHead(o)) return null;
  try {
    // (never more than an experience can hold, whatever the archive says)
    const raw = await unzip(Buffer.from(o.data, 'base64'), { maxOutputLength: EXP_MAX * EXP_FRAME * 2 });
    if (raw.length !== o.n * EXP_FRAME * 2) return null;
    const ints = new Int16Array(raw.length / 2);
    for (let i = 0; i < ints.length; i++) ints[i] = raw.readInt16LE(i * 2);
    if (!checkFrames(o, ints)) return null;
    return { e: { v: o.v, obs: o.obs, who: o.who, kind: o.kind, n: o.n, data: o.data }, sum: createHash('sha256').update(raw).digest('base64url'), ints };
  } catch {
    return null;
  }
}

/** How much more of each of the lab's skills the mistakes made in the game ask for (1: as usual, 2: twice as much). */
export async function needsOf(store: ExperienceStore) {
  const seen: { skill: Skill; kind: ExpKind }[] = [];
  // (a few at a time: the server is small)
  for (let after = 0; ;) {
    const l = await store.read(after, 100);
    if (!l.length) break;
    after = l[l.length - 1].id;
    for (const x of l) {
      if (x.kind === 'good' || x.kind === 'avoided') continue;
      const o = await openPacked(x);
      if (o) seen.push({ skill: skillOf(fromInts(o.ints)), kind: x.kind });
    }
  }
  return { situations: seen.length, needs: seen.length < ENOUGH ? {} : mixFrom(Object.fromEntries(seen.map((x) => [x.skill, 1])) as Record<Skill, number>, seen) };
}

/** POST /api/experiences { experiences: [...] }: from the games whose player agreed. */
export function attachExperiences(app: Express, opened: Promise<{ store: ExperienceStore | null }>, perAddress = 80, inAll = 4000) {
  const router = express.Router();
  // Erased when their time is over, whether new ones come or not
  const prune = () => opened.then(({ store }) => store?.prune(new Date().toISOString().slice(0, 10))).catch((e) => console.error(`experiences: ${(e as Error).message}`));
  void prune();
  setInterval(prune, 12 * 3600 * 1000).unref();
  const from = new Limiter(perAddress, 24 * 3600 * 1000); // per address (kept in memory only)
  const everyone = new Limiter(inAll, 3600 * 1000);
  router.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });
  const refuse: express.RequestHandler = async (req, res, next) => {
    // (before reading a body: closed, or too much from there)
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    if (!(await opened).store) res.status(503).json({ error: 'disabled' });
    else if (from.blocked(ip) || everyone.blocked('all')) res.status(429).json({ error: 'busy' });
    else {
      res.locals.ip = ip;
      next();
    }
  };
  // What the next training should have more of (ai/train/nightly.py): one number per
  // skill, from the whole memory; nothing under 20 situations, never an experience.
  let needs: { at: number; body: Promise<object> } | null = null;
  router.get('/needs', async (_req, res) => {
    const { store } = await opened;
    if (!store) {
      res.status(503).json({ error: 'disabled' });
      return;
    }
    if (!needs || Date.now() - needs.at > 3600e3) needs = { at: Date.now(), body: needsOf(store) };
    try {
      res.json(await needs.body);
    } catch (e) {
      needs = null;
      console.error(`experiences: ${(e as Error).message}`);
      res.status(500).json({ error: 'server' });
    }
  });
  router.post('/', refuse, express.json({ limit: '330kb' }), async (req, res) => {
    const list = (req.body as { experiences?: unknown } | undefined)?.experiences;
    // (what is refused counts too)
    for (let i = Math.min(BATCH, Array.isArray(list) ? Math.max(1, list.length) : 1); i > 0; i--) {
      from.hit(res.locals.ip);
      everyone.hit('all');
    }
    if (!Array.isArray(list) || !list.length || list.length > BATCH) {
      res.status(400).json({ error: 'invalid' });
      return;
    }
    const good = (await Promise.all(list.map(openPacked))).filter((x) => x !== null);
    if (!good.length) {
      res.status(400).json({ error: 'invalid' });
      return;
    }
    try {
      const { store } = await opened;
      res.json({ ok: true, kept: await store!.add(good, new Date().toISOString().slice(0, 10)) });
    } catch (e) {
      console.error(`experiences: ${(e as Error).message}`);
      res.status(500).json({ error: 'server' });
    }
  });
  // (a body too big or broken: said plainly, without filling the logs)
  const broken: express.ErrorRequestHandler = (e, _req, res, _next) => {
    res.status((e as { status?: number }).status ?? 400).json({ error: 'invalid' });
  };
  router.use(broken);
  app.use('/api/experiences', router);
}

/** How many of each kind, zeros included (administrators' page). */
export async function experienceReport(store: ExperienceStore) {
  const c = await store.count();
  return {
    total: c.counts.reduce((s, x) => s + x.n, 0), bytes: c.counts.reduce((s, x) => s + x.bytes, 0), oldest: c.oldest, newest: c.newest, days: EXP_DAYS, perKind: EXP_KEPT,
    kinds: EXP_KINDS.map((kind) => ({ kind, player: 0, pilot: 0, npc: 0, ...Object.fromEntries(c.counts.filter((x) => x.kind === kind).map((x) => [x.who, x.n])) })),
  };
}
