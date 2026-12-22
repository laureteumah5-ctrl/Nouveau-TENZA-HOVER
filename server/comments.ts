// Players' comments: sent from the game (no account needed), read, ticked off
// and deleted by the administrators (server/admin.ts). Kept with the accounts'
// storage. Nothing else than the comment is kept: no address, no device.
import express, { type Express } from 'express';
import fs from 'fs';
import path from 'path';
import { randomBytes } from 'crypto';
import { Limiter } from './accounts';
import { cleanComment, type PlayerComment } from '../src/data/comments';

/** Kept at most (the oldest go first). */
export const COMMENTS_KEPT = 5000;
/** Shown to the administrators at most (the newest). */
export const COMMENTS_LISTED = 500;

export interface CommentStore {
  readonly kind: 'file' | 'postgres';
  add(c: PlayerComment): Promise<void>;
  /** Newest first. */
  list(max: number): Promise<{ comments: PlayerComment[]; total: number; todo: number }>;
  setDone(id: string, done: boolean): Promise<boolean>;
  remove(id: string): Promise<boolean>;
}

export class FileCommentStore implements CommentStore {
  readonly kind = 'file' as const;
  private file: string;
  private all: PlayerComment[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(dir: string) {
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'comments.json');
    try {
      const d = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (Array.isArray(d)) this.all = d;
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
        fs.writeFileSync(tmp, JSON.stringify(this.all));
        fs.renameSync(tmp, this.file);
      } catch (e) {
        console.error(`comments: cannot write ${this.file}: ${(e as Error).message}`);
      }
    }, 300);
  }
  async add(c: PlayerComment) {
    this.all.push(c);
    if (this.all.length > COMMENTS_KEPT) this.all.splice(0, this.all.length - COMMENTS_KEPT);
    this.flush();
  }
  async list(max: number) {
    return { comments: this.all.slice(-max).reverse(), total: this.all.length, todo: this.all.filter((c) => !c.done).length };
  }
  async setDone(id: string, done: boolean) {
    const c = this.all.find((x) => x.id === id);
    if (!c) return false;
    c.done = done;
    this.flush();
    return true;
  }
  async remove(id: string) {
    const n = this.all.length;
    this.all = this.all.filter((x) => x.id !== id);
    if (this.all.length === n) return false;
    this.flush();
    return true;
  }
}

export async function openPgCommentStore(url: string): Promise<CommentStore> {
  const pg = await import('pg');
  const Pool = (pg as unknown as { default?: typeof pg }).default?.Pool ?? pg.Pool;
  const pool = new Pool({ connectionString: url, max: 2 });
  await pool.query('CREATE TABLE IF NOT EXISTS tenza_comments (id TEXT PRIMARY KEY, at BIGINT NOT NULL, done BOOLEAN NOT NULL DEFAULT FALSE, rec JSONB NOT NULL)');
  await pool.query('CREATE INDEX IF NOT EXISTS tenza_comments_at ON tenza_comments (at)');
  return {
    kind: 'postgres',
    async add(c) {
      await pool.query('INSERT INTO tenza_comments (id, at, done, rec) VALUES ($1, $2, $3, $4)', [c.id, c.at, c.done, c]);
      await pool.query('DELETE FROM tenza_comments WHERE id IN (SELECT id FROM tenza_comments ORDER BY at DESC OFFSET $1)', [COMMENTS_KEPT]);
    },
    async list(max) {
      const r = await pool.query('SELECT done, rec FROM tenza_comments ORDER BY at DESC LIMIT $1', [max]);
      const n = await pool.query('SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE NOT done)::int AS todo FROM tenza_comments');
      return { comments: r.rows.map((x) => ({ ...(x.rec as PlayerComment), done: Boolean(x.done) })), total: n.rows[0]?.total ?? 0, todo: n.rows[0]?.todo ?? 0 };
    },
    async setDone(id, done) {
      return ((await pool.query('UPDATE tenza_comments SET done = $2 WHERE id = $1', [id, done])).rowCount ?? 0) > 0;
    },
    async remove(id) {
      return ((await pool.query('DELETE FROM tenza_comments WHERE id = $1', [id])).rowCount ?? 0) > 0;
    },
  };
}

/** Same rule as the accounts and the gifts: DATABASE_URL, else DATA_DIR / ./data, off on Render without either. */
export async function openCommentStore(env = process.env): Promise<{ store: CommentStore | null; why: string }> {
  if (env.DATABASE_URL) {
    try {
      return { store: await openPgCommentStore(env.DATABASE_URL), why: 'postgres' };
    } catch (e) {
      return { store: null, why: `database unreachable: ${(e as Error).message}` };
    }
  }
  if (env.RENDER && !env.DATA_DIR) return { store: null, why: 'no lasting storage (set DATABASE_URL)' };
  return { store: new FileCommentStore(env.DATA_DIR || path.join(process.cwd(), 'data')), why: 'file' };
}

/** POST /api/comments: a player's comment. */
export function attachComments(app: Express, opened: Promise<{ store: CommentStore | null }>, perAddress = 5) {
  const router = express.Router();
  const sends = new Limiter(perAddress, 10 * 60 * 1000); // per address (kept in memory only)
  const everyone = new Limiter(600, 60 * 60 * 1000);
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
  router.use(express.json({ limit: '16kb' }));
  router.post('/', async (req, res) => {
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    const { store } = await opened;
    if (!store) {
      res.status(503).json({ error: 'disabled' });
      return;
    }
    const c = cleanComment(req.body);
    if (!c) {
      res.status(400).json({ error: 'invalid' });
      return;
    }
    if (sends.blocked(ip) || everyone.blocked('all')) {
      res.status(429).json({ error: 'busy' });
      return;
    }
    sends.hit(ip);
    everyone.hit('all');
    try {
      await store.add({ ...c, id: randomBytes(9).toString('base64url'), at: Date.now(), done: false });
      res.json({ ok: true });
    } catch (e) {
      console.error(`comments: ${(e as Error).message}`);
      res.status(500).json({ error: 'server' });
    }
  });
  app.use('/api/comments', router);
}
