// Online pilot accounts of the game server: sign up / log in from any device
// or copy of the game (the public site, the claude.ai page…), with the
// progression kept on the server. Passwords are hashed (scrypt); a signed
// token then gives access to that account's save. A save is written only on
// top of the version its sender last saw (else 409 + the newer one), so two
// devices never silently overwrite each other. Forgotten password: a transfer
// code made while logged in (password asked again) carries a recovery key,
// kept hashed here; it sets a new password once, then no longer works.
//
// Storage: Postgres when DATABASE_URL is set (e.g. a free Neon database), else
// a JSON file in DATA_DIR (./data by default). A Render free server has no
// lasting disk (wiped when it sleeps): there, without a database, online
// accounts stay off and the game keeps its accounts in the browser.
import express, { type Express, type Request, type Response } from 'express';
import { createHash, createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'crypto';
import fs from 'fs';
import path from 'path';

export interface AccountRecord {
  /** As typed at sign-up. */
  username: string;
  hash: string;
  salt: string;
  /** Changes with the password: older tokens stop working. */
  session: string;
  save: unknown;
  /** Server time of the stored save (0: none yet). */
  savedAt: number;
  createdAt: number;
  /** Recovery key of the latest transfer code (sha256, hex), until used. */
  recovery?: string;
}

export interface AccountStore {
  readonly kind: 'postgres' | 'file';
  get(key: string): Promise<AccountRecord | null>;
  /** False when the name is already taken. */
  create(key: string, rec: AccountRecord): Promise<boolean>;
  put(key: string, rec: AccountRecord): Promise<void>;
  remove(key: string): Promise<void>;
  /** A value kept for good (created by `make` the first time). */
  meta(name: string, make: () => string): Promise<string>;
}

// ---------------------------------------------------------------------------
// Stores
// ---------------------------------------------------------------------------
export class FileStore implements AccountStore {
  readonly kind = 'file' as const;
  private file: string;
  private data: { meta: Record<string, string>; accounts: Record<string, AccountRecord> };
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(dir: string) {
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'accounts.json');
    let data: Partial<FileStore['data']> = {};
    try {
      data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      // first start
    }
    this.data = { meta: data.meta ?? {}, accounts: data.accounts ?? {} };
  }

  /** Written shortly after a change (new file, then renamed: never half written). */
  private flush() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const tmp = `${this.file}.tmp`;
      try {
        fs.writeFileSync(tmp, JSON.stringify(this.data));
        fs.renameSync(tmp, this.file);
      } catch (e) {
        // Disk full or gone: kept in memory, written at the next change
        console.error(`accounts: cannot write ${this.file}: ${(e as Error).message}`);
      }
    }, 300);
  }

  async get(key: string) {
    return this.data.accounts[key] ?? null;
  }
  async create(key: string, rec: AccountRecord) {
    if (this.data.accounts[key]) return false;
    this.data.accounts[key] = rec;
    this.flush();
    return true;
  }
  async put(key: string, rec: AccountRecord) {
    this.data.accounts[key] = rec;
    this.flush();
  }
  async remove(key: string) {
    delete this.data.accounts[key];
    this.flush();
  }
  async meta(name: string, make: () => string) {
    if (!this.data.meta[name]) {
      this.data.meta[name] = make();
      this.flush();
    }
    return this.data.meta[name];
  }
}

export async function openPgStore(url: string): Promise<AccountStore> {
  const pg = await import('pg');
  const Pool = (pg as unknown as { default?: typeof pg }).default?.Pool ?? pg.Pool;
  const pool = new Pool({ connectionString: url, max: 4 });
  await pool.query('CREATE TABLE IF NOT EXISTS tenza_accounts (key TEXT PRIMARY KEY, rec JSONB NOT NULL)');
  await pool.query('CREATE TABLE IF NOT EXISTS tenza_meta (name TEXT PRIMARY KEY, value TEXT NOT NULL)');
  return {
    kind: 'postgres',
    async get(key) {
      const r = await pool.query('SELECT rec FROM tenza_accounts WHERE key = $1', [key]);
      return (r.rows[0]?.rec as AccountRecord) ?? null;
    },
    async create(key, rec) {
      const r = await pool.query('INSERT INTO tenza_accounts (key, rec) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING', [key, rec]);
      return r.rowCount === 1;
    },
    async put(key, rec) {
      await pool.query('INSERT INTO tenza_accounts (key, rec) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET rec = EXCLUDED.rec', [key, rec]);
    },
    async remove(key) {
      await pool.query('DELETE FROM tenza_accounts WHERE key = $1', [key]);
    },
    async meta(name, make) {
      await pool.query('INSERT INTO tenza_meta (name, value) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING', [name, make()]);
      const r = await pool.query('SELECT value FROM tenza_meta WHERE name = $1', [name]);
      return r.rows[0].value as string;
    },
  };
}

/**
 * The store this server can keep accounts in for good, or null (with why):
 * DATABASE_URL, else DATA_DIR / ./data — except on a Render free server
 * without a disk (DATA_DIR unset there), whose files do not last.
 */
export async function openAccountStore(env = process.env): Promise<{ store: AccountStore | null; why: string }> {
  if (env.DATABASE_URL) {
    try {
      return { store: await openPgStore(env.DATABASE_URL), why: 'postgres' };
    } catch (e) {
      return { store: null, why: `database unreachable: ${(e as Error).message}` };
    }
  }
  if (env.RENDER && !env.DATA_DIR) return { store: null, why: 'no lasting storage (set DATABASE_URL)' };
  return { store: new FileStore(env.DATA_DIR || path.join(process.cwd(), 'data')), why: 'file' };
}

// ---------------------------------------------------------------------------
// HTTP API (/api/accounts/…), open to every copy of the game (CORS, no cookies)
// ---------------------------------------------------------------------------
const USERNAME_RE = /^[A-Za-z0-9_\-À-ſ]{3,20}$/;
const MAX_SAVE_CHARS = 900_000;
const keyOf = (name: string) => name.toLowerCase();

const scrypt = (password: string, salt: string) =>
  new Promise<Buffer>((resolve, reject) => scryptCb(password, salt, 32, { N: 16384, r: 8, p: 1 }, (err, key) => (err ? reject(err) : resolve(key))));

async function passwordMatches(rec: AccountRecord, password: string) {
  const got = await scrypt(password, rec.salt);
  const want = Buffer.from(rec.hash, 'hex');
  return want.length === got.length && timingSafeEqual(want, got);
}

async function hashed(password: string) {
  const salt = randomBytes(16).toString('hex');
  return { salt, hash: (await scrypt(password, salt)).toString('hex') };
}

/** Too many tries from one place, or on one account: wait a little. */
export class Limiter {
  private hits = new Map<string, { n: number; until: number }>();
  constructor(private max: number, private windowMs: number) {}
  blocked(k: string) {
    const h = this.hits.get(k);
    return Boolean(h && h.until > Date.now() && h.n >= this.max);
  }
  hit(k: string) {
    const now = Date.now();
    const h = this.hits.get(k);
    if (!h || h.until <= now) this.hits.set(k, { n: 1, until: now + this.windowMs });
    else h.n++;
    if (this.hits.size > 5000) for (const [key, v] of this.hits) if (v.until <= now) this.hits.delete(key);
  }
}

export function attachAccounts(app: Express, opened: Promise<{ store: AccountStore | null; why: string }>) {
  const router = express.Router();
  const failedLogins = new Limiter(20, 15 * 60 * 1000); // per account
  const signups = new Limiter(20, 60 * 60 * 1000); // per address
  let secret = '';
  const ready = opened.then(async (o) => {
    if (o.store) secret = await o.store.meta('token-secret', () => randomBytes(32).toString('hex'));
    return o;
  });

  const sign = (key: string, session: string) => createHmac('sha256', secret).update(`${key}:${session}`).digest('base64url');
  const tokenFor = (key: string, rec: AccountRecord) => `${Buffer.from(key).toString('base64url')}.${sign(key, rec.session)}`;
  const from = (req: Request) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

  router.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '600');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });
  router.use(express.json({ limit: '1mb' }));

  router.get('/status', async (_req, res) => {
    const o = await ready;
    res.json({ enabled: Boolean(o.store), storage: o.store?.kind ?? null });
  });

  // Everything else needs the store
  router.use(async (_req, res, next) => {
    const o = await ready;
    if (!o.store) {
      res.status(503).json({ error: 'disabled' });
      return;
    }
    next();
  });
  const store = async () => (await ready).store!;

  /** The account a token opens, or null (401 sent). */
  const authed = async (req: Request, res: Response) => {
    const [k64, sig] = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').split('.');
    const key = k64 ? Buffer.from(k64, 'base64url').toString() : '';
    const rec = key ? await (await store()).get(key) : null;
    if (!rec || !sig) {
      res.status(401).json({ error: 'token' });
      return null;
    }
    const want = Buffer.from(sign(key, rec.session));
    const got = Buffer.from(sig);
    if (want.length !== got.length || !timingSafeEqual(want, got)) {
      res.status(401).json({ error: 'token' });
      return null;
    }
    return { key, rec };
  };

  const credentials = (req: Request) => {
    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    return { username, password, ok: USERNAME_RE.test(username) && password.length >= 4 && password.length <= 200 };
  };

  router.post('/register', async (req, res) => {
    const { username, password, ok } = credentials(req);
    if (!ok) {
      res.status(400).json({ error: 'invalid' });
      return;
    }
    const ip = from(req);
    if (signups.blocked(ip)) {
      res.status(429).json({ error: 'busy' });
      return;
    }
    const key = keyOf(username);
    const rec: AccountRecord = { username, ...(await hashed(password)), session: randomBytes(8).toString('hex'), save: null, savedAt: 0, createdAt: Date.now() };
    if (!(await (await store()).create(key, rec))) {
      res.status(409).json({ error: 'taken' });
      return;
    }
    signups.hit(ip);
    res.status(201).json({ username, token: tokenFor(key, rec), save: null, savedAt: 0 });
  });

  router.post('/login', async (req, res) => {
    const { username, password, ok } = credentials(req);
    if (!ok) {
      res.status(400).json({ error: 'invalid' });
      return;
    }
    const key = keyOf(username);
    if (failedLogins.blocked(key)) {
      res.status(429).json({ error: 'busy' });
      return;
    }
    const rec = await (await store()).get(key);
    if (!rec) {
      res.status(404).json({ error: 'unknown' });
      return;
    }
    if (!(await passwordMatches(rec, password))) {
      failedLogins.hit(key);
      res.status(401).json({ error: 'password' });
      return;
    }
    res.json({ username: rec.username, token: tokenFor(key, rec), save: rec.save, savedAt: rec.savedAt });
  });

  router.get('/save', async (req, res) => {
    const a = await authed(req, res);
    if (a) res.json({ username: a.rec.username, save: a.rec.save, savedAt: a.rec.savedAt });
  });

  // Saved only on top of the version the sender last saw (`base`)
  router.put('/save', async (req, res) => {
    const a = await authed(req, res);
    if (!a) return;
    const base = Number(req.body?.base) || 0;
    const save = req.body?.save;
    if (!save || typeof save !== 'object' || JSON.stringify(save).length > MAX_SAVE_CHARS) {
      res.status(400).json({ error: 'invalid' });
      return;
    }
    if (a.rec.savedAt > base) {
      res.status(409).json({ error: 'newer', save: a.rec.save, savedAt: a.rec.savedAt });
      return;
    }
    const savedAt = Math.max(Date.now(), a.rec.savedAt + 1);
    await (await store()).put(a.key, { ...a.rec, save, savedAt });
    res.json({ savedAt });
  });

  router.post('/password', async (req, res) => {
    const a = await authed(req, res);
    if (!a) return;
    // The current password is optional (the session is enough); when given, it must be right
    const old = typeof req.body?.old === 'string' ? req.body.old : '';
    const next = typeof req.body?.password === 'string' ? req.body.password : '';
    if (next.length < 4 || next.length > 200) {
      res.status(400).json({ error: 'invalid' });
      return;
    }
    if (old && !(await passwordMatches(a.rec, old))) {
      res.status(401).json({ error: 'password' });
      return;
    }
    // A new password: the older sessions and transfer codes no longer open the account
    const rec = { ...a.rec, ...(await hashed(next)), session: randomBytes(8).toString('hex'), recovery: undefined };
    await (await store()).put(a.key, rec);
    res.json({ token: tokenFor(a.key, rec) });
  });

  // Recovery key for a transfer code (the password is asked again: a stolen
  // session alone cannot get one). A new key replaces the previous one.
  router.post('/recovery', async (req, res) => {
    const a = await authed(req, res);
    if (!a) return;
    const pw = typeof req.body?.password === 'string' ? req.body.password : '';
    if (failedLogins.blocked(a.key)) {
      res.status(429).json({ error: 'busy' });
      return;
    }
    if (!(await passwordMatches(a.rec, pw))) {
      failedLogins.hit(a.key);
      res.status(401).json({ error: 'password' });
      return;
    }
    const key = randomBytes(18).toString('base64url');
    await (await store()).put(a.key, { ...a.rec, recovery: createHash('sha256').update(key).digest('hex') });
    res.json({ recovery: key });
  });

  // Forgotten password: the recovery key of a transfer code sets a new one (once)
  router.post('/reset', async (req, res) => {
    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const key = typeof req.body?.recovery === 'string' ? req.body.recovery : '';
    const next = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!USERNAME_RE.test(username) || !key || key.length > 100 || next.length < 4 || next.length > 200) {
      res.status(400).json({ error: 'invalid' });
      return;
    }
    const k = keyOf(username);
    if (failedLogins.blocked(k)) {
      res.status(429).json({ error: 'busy' });
      return;
    }
    const rec = await (await store()).get(k);
    if (!rec) {
      res.status(404).json({ error: 'unknown' });
      return;
    }
    const want = Buffer.from(rec.recovery ?? '', 'hex');
    const got = createHash('sha256').update(key).digest();
    if (!rec.recovery || want.length !== got.length || !timingSafeEqual(want, got)) {
      failedLogins.hit(k);
      res.status(401).json({ error: 'recovery' });
      return;
    }
    const fresh: AccountRecord = { ...rec, ...(await hashed(next)), session: randomBytes(8).toString('hex'), recovery: undefined };
    await (await store()).put(k, fresh);
    res.json({ username: fresh.username, token: tokenFor(k, fresh), save: fresh.save, savedAt: fresh.savedAt });
  });

  router.post('/delete', async (req, res) => {
    const a = await authed(req, res);
    if (!a) return;
    await (await store()).remove(a.key);
    res.json({ ok: true });
  });

  app.use('/api/accounts', router);
  return ready;
}
