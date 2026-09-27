// Gifts between players: the mailbox (/api/gifts/…). A gift is kept here
// until the recipient's game picks it up (right away when online, else at
// its next connection), so the recipient need not be playing when it is sent.
//
// Players are known by their friend code (see multiplayer/protocol). Only the
// owner of a code may send from it or pick up its gifts: the game proves it
// with a secret key of its own (random, kept on the device), tied to the code
// the first time it is used; on the site the player's durable id (secret,
// its code is made from it) can tie it again after that.
//
// Storage: the same as the accounts (Postgres with DATABASE_URL, else a JSON
// file in DATA_DIR); without lasting storage the mailbox is off.
import express, { type Express } from 'express';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import fs from 'fs';
import path from 'path';
import { cleanName, friendCode, isFriendCode } from '../src/multiplayer/protocol';
import { GIFT_PAID_MAX, cleanGiftContent, validGiftContent, type Gift } from '../src/multiplayer/giftProtocol';
import { Limiter } from './accounts';

export interface GiftStore {
  readonly kind: 'postgres' | 'file';
  add(g: Gift): Promise<void>;
  /** Number of gifts waiting for a player. */
  count(to: string): Promise<number>;
  /** Gifts waiting for a player, taken out of the mailbox (each handed out once). */
  take(to: string): Promise<Gift[]>;
  getKey(code: string): Promise<string | null>;
  setKey(code: string, hash: string): Promise<void>;
}

export class FileGiftStore implements GiftStore {
  readonly kind = 'file' as const;
  private file: string;
  private data: { gifts: Gift[]; keys: Record<string, string> };
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(dir: string) {
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'gifts.json');
    let data: Partial<FileGiftStore['data']> = {};
    try {
      data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      // first start
    }
    this.data = { gifts: Array.isArray(data.gifts) ? data.gifts : [], keys: data.keys ?? {} };
  }

  private flush() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const tmp = `${this.file}.tmp`;
      try {
        fs.writeFileSync(tmp, JSON.stringify(this.data));
        fs.renameSync(tmp, this.file);
      } catch (e) {
        console.error(`gifts: cannot write ${this.file}: ${(e as Error).message}`);
      }
    }, 300);
  }

  async add(g: Gift) {
    this.data.gifts.push(g);
    this.flush();
  }
  async count(to: string) {
    return this.data.gifts.filter((g) => g.to === to).length;
  }
  async take(to: string) {
    const mine = this.data.gifts.filter((g) => g.to === to);
    if (mine.length) {
      this.data.gifts = this.data.gifts.filter((g) => g.to !== to);
      this.flush();
    }
    return mine;
  }
  async getKey(code: string) {
    return this.data.keys[code] ?? null;
  }
  async setKey(code: string, hash: string) {
    this.data.keys[code] = hash;
    this.flush();
  }
}

export async function openPgGiftStore(url: string): Promise<GiftStore> {
  const pg = await import('pg');
  const Pool = (pg as unknown as { default?: typeof pg }).default?.Pool ?? pg.Pool;
  const pool = new Pool({ connectionString: url, max: 2 });
  await pool.query('CREATE TABLE IF NOT EXISTS tenza_gifts (id TEXT PRIMARY KEY, to_code TEXT NOT NULL, rec JSONB NOT NULL)');
  await pool.query('CREATE INDEX IF NOT EXISTS tenza_gifts_to ON tenza_gifts (to_code)');
  await pool.query('CREATE TABLE IF NOT EXISTS tenza_gift_keys (code TEXT PRIMARY KEY, hash TEXT NOT NULL)');
  return {
    kind: 'postgres',
    async add(g) {
      await pool.query('INSERT INTO tenza_gifts (id, to_code, rec) VALUES ($1, $2, $3)', [g.id, g.to, g]);
    },
    async count(to) {
      const r = await pool.query('SELECT COUNT(*)::int AS n FROM tenza_gifts WHERE to_code = $1', [to]);
      return (r.rows[0]?.n as number) ?? 0;
    },
    async take(to) {
      // Deleted and returned in one go: never handed out twice
      const r = await pool.query('DELETE FROM tenza_gifts WHERE to_code = $1 RETURNING rec', [to]);
      return r.rows.map((row) => row.rec as Gift).sort((a, b) => a.at - b.at);
    },
    async getKey(code) {
      const r = await pool.query('SELECT hash FROM tenza_gift_keys WHERE code = $1', [code]);
      return (r.rows[0]?.hash as string) ?? null;
    },
    async setKey(code, hash) {
      await pool.query('INSERT INTO tenza_gift_keys (code, hash) VALUES ($1, $2) ON CONFLICT (code) DO UPDATE SET hash = EXCLUDED.hash', [code, hash]);
    },
  };
}

/** Same rule as the accounts: DATABASE_URL, else DATA_DIR / ./data, off on Render without either. */
export async function openGiftStore(env = process.env): Promise<{ store: GiftStore | null; why: string }> {
  if (env.DATABASE_URL) {
    try {
      return { store: await openPgGiftStore(env.DATABASE_URL), why: 'postgres' };
    } catch (e) {
      return { store: null, why: `database unreachable: ${(e as Error).message}` };
    }
  }
  if (env.RENDER && !env.DATA_DIR) return { store: null, why: 'no lasting storage (set DATABASE_URL)' };
  return { store: new FileGiftStore(env.DATA_DIR || path.join(process.cwd(), 'data')), why: 'file' };
}

/** Gifts waiting for one player at most (older ones are picked up first). */
export const MAILBOX_MAX = 50;

export function attachGifts(app: Express, opened: Promise<{ store: GiftStore | null; why: string }>) {
  const router = express.Router();
  const sends = new Limiter(30, 60 * 60 * 1000); // per sender code
  const sendsFrom = new Limiter(60, 60 * 60 * 1000); // per address
  const proofs = new Limiter(40, 15 * 60 * 1000); // wrong keys per code
  const from = (req: express.Request) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const sha = (v: string) => createHash('sha256').update(v).digest();

  router.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '600');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });
  router.use(express.json({ limit: '16kb' }));

  router.get('/status', async (_req, res) => {
    const o = await opened;
    res.json({ enabled: Boolean(o.store) });
  });

  /**
   * Is this game the owner of `code`? Its key must be the one tied to the
   * code (tied now if the code has none yet); a site player's durable id,
   * whose code it is, ties it again.
   */
  const owns = async (store: GiftStore, code: unknown, key: unknown, pid: unknown): Promise<boolean> => {
    if (!isFriendCode(code) || typeof key !== 'string' || key.length < 16 || key.length > 128) return false;
    if (proofs.blocked(code)) return false;
    const h = sha(key);
    // Ids from claude.ai ("u:…") are seen by the other players: they prove nothing
    if (typeof pid === 'string' && pid.length >= 8 && pid.length < 200 && !pid.startsWith('u:') && friendCode(pid) === code) {
      await store.setKey(code, h.toString('hex'));
      return true;
    }
    const tied = await store.getKey(code);
    if (!tied) {
      await store.setKey(code, h.toString('hex'));
      return true;
    }
    const want = Buffer.from(tied, 'hex');
    if (want.length === h.length && timingSafeEqual(want, h)) return true;
    proofs.hit(code);
    return false;
  };

  router.use(async (_req, res, next) => {
    const o = await opened;
    if (!o.store) {
      res.status(503).json({ error: 'disabled' });
      return;
    }
    next();
  });

  // Send a gift: { from: { code, name, key, pid? }, to, gift, paid }
  router.post('/send', async (req, res) => {
    const store = (await opened).store!;
    const b = req.body ?? {};
    const f = b.from ?? {};
    if (!isFriendCode(b.to) || !validGiftContent(b.gift) || !Number.isFinite(b.paid) || b.paid < 0 || b.paid > GIFT_PAID_MAX) {
      res.status(400).json({ error: 'invalid' });
      return;
    }
    if (b.to === f.code) {
      res.status(400).json({ error: 'self' });
      return;
    }
    const ip = from(req);
    if (sendsFrom.blocked(ip) || (isFriendCode(f.code) && sends.blocked(f.code))) {
      res.status(429).json({ error: 'busy' });
      return;
    }
    if (!(await owns(store, f.code, f.key, f.pid))) {
      res.status(401).json({ error: 'key' });
      return;
    }
    if ((await store.count(b.to)) >= MAILBOX_MAX) {
      res.status(409).json({ error: 'full' });
      return;
    }
    sends.hit(f.code);
    sendsFrom.hit(ip);
    const gift: Gift = {
      id: `g_${Date.now().toString(36)}_${randomBytes(6).toString('hex')}`,
      from: { code: f.code, name: cleanName(f.name) || 'Rider' },
      to: b.to,
      at: Date.now(),
      gift: cleanGiftContent(b.gift),
      paid: Math.round(b.paid * 100) / 100,
    };
    await store.add(gift);
    res.status(201).json({ id: gift.id });
  });

  // Pick up my gifts: { code, key, pid? } → { gifts } (then gone from the mailbox)
  router.post('/claim', async (req, res) => {
    const store = (await opened).store!;
    const b = req.body ?? {};
    if (!(await owns(store, b.code, b.key, b.pid))) {
      res.status(401).json({ error: 'key' });
      return;
    }
    res.json({ gifts: await store.take(b.code) });
  });

  app.use('/api/gifts', router);
  return opened;
}
