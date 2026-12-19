// Online pilot accounts of the game server: sign up / log in from any device
// or copy of the game (the public site, the claude.ai page…), with the
// progression kept on the server. Passwords are hashed (scrypt); a signed
// token then gives access to that account's save. A save is written only on
// top of the version its sender last saw (else 409 + the newer one), so two
// devices never silently overwrite each other. Forgotten password: a transfer
// code made while logged in (password asked again) carries a recovery key,
// kept hashed here; it sets a new password once, then no longer works.
//
// One account, at most 3 devices (MAX_DEVICES; no limit for an administrator
// account, src/systems/admins.ts or ADMIN_ACCOUNTS): each copy of the game sends
// a device id of its own; a 4th one is refused until one of the 3 is removed
// (from the account's list, or at login with the password), or has not been
// used for 60 days. A name is taken whatever its accents or capitals ("Léa"
// and "lea" are the same name): accounts made twice under the same name are
// removed at start-up, the first one made staying (the others are archived).
//
// Storage: Postgres when DATABASE_URL is set (e.g. a free Neon database), else
// a JSON file in DATA_DIR (./data by default). A Render free server has no
// lasting disk (wiped when it sleeps): there, without a database, online
// accounts stay off and the game keeps its accounts in the browser.
import express, { type Express, type Request, type Response } from 'express';
import { createHash, createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'crypto';
import fs from 'fs';
import path from 'path';
import { adminList } from '../src/systems/admins';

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
  /** Devices the account is used on (at most MAX_DEVICES). */
  devices?: DeviceEntry[];
  /** Devices let go (removed, replaced, logged out): back only by logging in with the password. */
  revoked?: string[];
  /** Money given by the administrators, waiting for the player's game to pick it up. */
  grants?: Grant[];
}

/** A gift of money from the administrators (/admin). */
export interface Grant {
  id: string;
  amount: number;
  note: string;
  at: number;
}

export interface DeviceEntry {
  /** sha256 of the device's own id (hex, shortened). */
  id: string;
  /** "Windows · Chrome", "iPhone · Safari (claude.ai)"… */
  name: string;
  lastSeen: number;
}

/** The accounts list, without the saves. */
export interface AccountEntry {
  key: string;
  username: string;
  createdAt: number;
  savedAt: number;
}

export interface AccountStore {
  readonly kind: 'postgres' | 'file';
  get(key: string): Promise<AccountRecord | null>;
  /** False when the name is already taken. */
  create(key: string, rec: AccountRecord): Promise<boolean>;
  put(key: string, rec: AccountRecord): Promise<void>;
  remove(key: string): Promise<void>;
  list(): Promise<AccountEntry[]>;
  /** Takes the account out, kept aside (can be put back by hand). */
  archive(key: string, reason: string): Promise<void>;
  /** The latest account taken out under this key, if any. */
  archived(key: string): Promise<AccountRecord | null>;
  /** Accounts taken out: name, when, why. */
  listArchived(): Promise<{ key: string; username: string; at: number; reason: string }[]>;
  /** A value kept for good (created by `make` the first time). */
  meta(name: string, make: () => string): Promise<string>;
}

// ---------------------------------------------------------------------------
// Stores
// ---------------------------------------------------------------------------
export class FileStore implements AccountStore {
  readonly kind = 'file' as const;
  private file: string;
  private data: { meta: Record<string, string>; accounts: Record<string, AccountRecord>; archived: { key: string; rec: AccountRecord; at: number; reason: string }[] };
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
    this.data = { meta: data.meta ?? {}, accounts: data.accounts ?? {}, archived: data.archived ?? [] };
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
  async list() {
    return Object.entries(this.data.accounts).map(([key, r]) => ({ key, username: r.username, createdAt: r.createdAt || 0, savedAt: r.savedAt || 0 }));
  }
  async archive(key: string, reason: string) {
    const rec = this.data.accounts[key];
    if (!rec) return;
    this.data.archived.push({ key, rec, at: Date.now(), reason });
    delete this.data.accounts[key];
    this.flush();
  }
  async archived(key: string) {
    for (let i = this.data.archived.length - 1; i >= 0; i--) if (this.data.archived[i].key === key) return this.data.archived[i].rec;
    return null;
  }
  async listArchived() {
    return this.data.archived.map((a) => ({ key: a.key, username: a.rec.username, at: a.at, reason: a.reason }));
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
  await pool.query('CREATE TABLE IF NOT EXISTS tenza_archived_accounts (key TEXT NOT NULL, rec JSONB NOT NULL, at BIGINT NOT NULL, reason TEXT NOT NULL)');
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
    async list() {
      const r = await pool.query("SELECT key, rec->>'username' AS u, rec->>'createdAt' AS c, rec->>'savedAt' AS s FROM tenza_accounts");
      return r.rows.map((row: { key: string; u: string; c: string | null; s: string | null }) => ({ key: row.key, username: row.u, createdAt: Number(row.c) || 0, savedAt: Number(row.s) || 0 }));
    },
    async archive(key, reason) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('INSERT INTO tenza_archived_accounts (key, rec, at, reason) SELECT key, rec, $2, $3 FROM tenza_accounts WHERE key = $1', [key, Date.now(), reason]);
        await client.query('DELETE FROM tenza_accounts WHERE key = $1', [key]);
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    },
    async archived(key) {
      const r = await pool.query('SELECT rec FROM tenza_archived_accounts WHERE key = $1 ORDER BY at DESC LIMIT 1', [key]);
      return (r.rows[0]?.rec as AccountRecord) ?? null;
    },
    async listArchived() {
      const r = await pool.query("SELECT key, rec->>'username' AS u, at, reason FROM tenza_archived_accounts ORDER BY at DESC");
      return r.rows.map((row: { key: string; u: string; at: string; reason: string }) => ({ key: row.key, username: row.u, at: Number(row.at), reason: row.reason }));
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
/** The name as compared for "the same name": no capitals, no accents. */
export const nameNorm = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export const MAX_DEVICES = 3;
/** A device not used for this long no longer takes a place. */
export const DEVICE_IDLE_MS = 60 * 24 * 3600 * 1000;
export const deviceHash = (id: string) => createHash('sha256').update(id).digest('hex').slice(0, 24);
const DEVICE_RE = /^[A-Za-z0-9_-]{8,100}$/;

/**
 * Accounts made twice under the same name (capitals and accents aside): the
 * first one made stays, the others are taken out (archived). Returns the
 * names taken out.
 */
export async function removeDuplicateAccounts(store: AccountStore): Promise<string[]> {
  const groups = new Map<string, AccountEntry[]>();
  for (const e of await store.list()) {
    const n = nameNorm(e.username || e.key);
    groups.set(n, [...(groups.get(n) ?? []), e]);
  }
  const out: string[] = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.createdAt - b.createdAt || b.savedAt - a.savedAt || a.key.localeCompare(b.key));
    for (const e of list.slice(1)) {
      await store.archive(e.key, `same name as ${list[0].username}`);
      out.push(e.username);
    }
  }
  return out;
}

const scrypt = (password: string, salt: string) =>
  new Promise<Buffer>((resolve, reject) => scryptCb(password, salt, 32, { N: 16384, r: 8, p: 1 }, (err, key) => (err ? reject(err) : resolve(key))));

export async function passwordMatches(rec: AccountRecord, password: string) {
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

/** What other parts of the server may add to /api/accounts (CORS, store and token checks included). */
export interface AccountsExtension {
  router: express.Router;
  authed: (req: Request, res: Response) => Promise<{ key: string; rec: AccountRecord; device: string } | null>;
  from: (req: Request) => string;
}

export function attachAccounts(
  app: Express, opened: Promise<{ store: AccountStore | null; why: string }>, admins = adminList(process.env.ADMIN_ACCOUNTS),
  extend?: (api: AccountsExtension) => void,
) {
  const router = express.Router();
  const failedLogins = new Limiter(20, 15 * 60 * 1000); // per account
  const signups = new Limiter(20, 60 * 60 * 1000); // per address
  let secret = '';
  const ready = opened.then(async (o) => {
    if (o.store) {
      secret = await o.store.meta('token-secret', () => randomBytes(32).toString('hex'));
      // Accounts made twice under the same name: only the first one stays
      try {
        const gone = await removeDuplicateAccounts(o.store);
        if (gone.length) console.log(`accounts: ${gone.length} duplicate account(s) removed (archived): ${gone.join(', ')}`);
      } catch (e) {
        console.error(`accounts: duplicate check failed: ${(e as Error).message}`);
      }
    }
    return o;
  });

  const sign = (key: string, session: string) => createHmac('sha256', secret).update(`${key}:${session}`).digest('base64url');
  const tokenFor = (key: string, rec: AccountRecord) => `${Buffer.from(key).toString('base64url')}.${sign(key, rec.session)}`;
  const from = (req: Request) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

  router.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Tenza-Device');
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

  /** This copy of the game: its device id (header or body) and a label. */
  const deviceOf = (req: Request): { id: string; name: string } | null => {
    const raw = String(req.headers['x-tenza-device'] || req.body?.device || '');
    if (!DEVICE_RE.test(raw)) return null;
    const name = typeof req.body?.deviceName === 'string' ? req.body.deviceName.replace(/[^\p{L}\p{N} ·().,_-]/gu, '').trim().slice(0, 40) : '';
    return { id: deviceHash(raw), name: name || '?' };
  };
  /** The devices still taking a place (not idle for 60 days). */
  const liveDevices = (rec: AccountRecord) => (rec.devices ?? []).filter((d) => Date.now() - d.lastSeen < DEVICE_IDLE_MS);
  /** An administrator account: as many devices as it wants. */
  const unlimited = (rec: AccountRecord) => admins.includes(nameNorm(rec.username));
  /** The most devices of an account (0: no limit). */
  const maxOf = (rec: AccountRecord) => (unlimited(rec) ? 0 : MAX_DEVICES);
  /** The account with this device on its list, or null when all the places are taken. */
  const admit = (rec: AccountRecord, dev: { id: string; name: string }): AccountRecord | null => {
    const list = liveDevices(rec);
    const mine = list.find((d) => d.id === dev.id);
    if (mine) return { ...rec, devices: list.map((d) => (d.id === dev.id ? { ...d, lastSeen: Date.now(), name: dev.name !== '?' ? dev.name : d.name } : d)) };
    if (!unlimited(rec) && list.length >= MAX_DEVICES) return null;
    return { ...rec, devices: [...list, { id: dev.id, name: dev.name, lastSeen: Date.now() }], revoked: (rec.revoked ?? []).filter((r) => r !== dev.id) };
  };
  /** Takes devices off the list; they come back only with the password. */
  const letGo = (rec: AccountRecord, ids: string[]): AccountRecord => ({
    ...rec,
    devices: liveDevices(rec).filter((d) => !ids.includes(d.id)),
    revoked: [...(rec.revoked ?? []).filter((r) => !ids.includes(r)), ...ids].slice(-20),
  });
  const deviceList = (rec: AccountRecord, current?: string) => liveDevices(rec).map((d) => ({ id: d.id, name: d.name, lastSeen: d.lastSeen, current: d.id === current }));

  /** The account a token opens on this device, or null (401 sent). */
  const authed = async (req: Request, res: Response) => {
    const [k64, sig] = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').split('.');
    const key = k64 ? Buffer.from(k64, 'base64url').toString() : '';
    const rec = key ? await (await store()).get(key) : null;
    if (!rec || !sig) {
      // Taken out (duplicate, or by the administrators): the game says so
      const gone = !rec && key && sig ? await (await store()).archived(key) : null;
      res.status(401).json({ error: gone ? 'deleted' : 'token' });
      return null;
    }
    const want = Buffer.from(sign(key, rec.session));
    const got = Buffer.from(sig);
    if (want.length !== got.length || !timingSafeEqual(want, got)) {
      res.status(401).json({ error: 'token' });
      return null;
    }
    // Only from a device on the account's list. A device already logged in
    // (older accounts had no list) takes a free place; one let go does not
    // come back without the password; none when the 3 places are taken.
    const dev = deviceOf(req);
    if (!dev) {
      res.status(401).json({ error: 'device' });
      return null;
    }
    const mine = liveDevices(rec).find((d) => d.id === dev.id);
    let cur = rec;
    if (!mine) {
      const admitted = (rec.revoked ?? []).includes(dev.id) ? null : admit(rec, dev);
      if (!admitted) {
        res.status(401).json({ error: 'device' });
        return null;
      }
      cur = admitted;
      await (await store()).put(key, cur);
    } else if (Date.now() - mine.lastSeen > 3600 * 1000) {
      cur = admit(rec, dev) ?? rec;
      await (await store()).put(key, cur);
    }
    return { key, rec: cur, device: dev.id };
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
    const dev = deviceOf(req);
    if (!dev) {
      res.status(400).json({ error: 'device' });
      return;
    }
    const key = keyOf(username);
    // The same name with other accents or capitals is taken too
    const norm = nameNorm(username);
    if ((await (await store()).list()).some((e) => nameNorm(e.username || e.key) === norm)) {
      res.status(409).json({ error: 'taken' });
      return;
    }
    const rec: AccountRecord = {
      username, ...(await hashed(password)), session: randomBytes(8).toString('hex'), save: null, savedAt: 0, createdAt: Date.now(),
      devices: [{ id: dev.id, name: dev.name, lastSeen: Date.now() }],
    };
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
    const dev = deviceOf(req);
    if (!dev) {
      res.status(400).json({ error: 'device' });
      return;
    }
    let key = keyOf(username);
    if (failedLogins.blocked(key)) {
      res.status(429).json({ error: 'busy' });
      return;
    }
    let rec = await (await store()).get(key);
    if (!rec) {
      // An account taken out (duplicate, or by the administrators), its own password: told so
      const gone = await (await store()).archived(key);
      if (gone && (await passwordMatches(gone, password))) {
        res.status(410).json({ error: 'deleted' });
        return;
      }
    }
    if (!rec) {
      // Typed with other accents / capitals: the account of that name
      const norm = nameNorm(username);
      const same = (await (await store()).list()).find((e) => nameNorm(e.username || e.key) === norm);
      if (same) {
        key = same.key;
        rec = await (await store()).get(key);
      }
    }
    if (!rec) {
      res.status(404).json({ error: 'unknown' });
      return;
    }
    if (!(await passwordMatches(rec, password))) {
      failedLogins.hit(key);
      res.status(401).json({ error: 'password' });
      return;
    }
    // At most MAX_DEVICES devices: with the password, one of them can be let go here
    const evict = typeof req.body?.evict === 'string' ? req.body.evict : '';
    const base = evict ? letGo(rec, [evict]) : rec;
    const admitted = admit(base, dev);
    if (!admitted) {
      res.status(403).json({ error: 'devices', devices: deviceList(rec) });
      return;
    }
    await (await store()).put(key, admitted);
    res.json({ username: admitted.username, token: tokenFor(key, admitted), save: admitted.save, savedAt: admitted.savedAt });
  });

  // Devices of the account (this one marked), and letting one go
  router.get('/devices', async (req, res) => {
    const a = await authed(req, res);
    if (a) res.json({ max: maxOf(a.rec), devices: deviceList(a.rec, a.device) });
  });
  router.post('/devices/remove', async (req, res) => {
    const a = await authed(req, res);
    if (!a) return;
    const id = typeof req.body?.id === 'string' ? req.body.id : '';
    const rec = letGo(a.rec, [id]);
    await (await store()).put(a.key, rec);
    res.json({ max: maxOf(rec), devices: deviceList(rec, a.device) });
  });
  // Logging out on this device frees its place
  router.post('/logout', async (req, res) => {
    const a = await authed(req, res);
    if (!a) return;
    await (await store()).put(a.key, letGo(a.rec, [a.device]));
    res.json({ ok: true });
  });

  // The administrators' gifts of money: handed out once, then taken off the account
  router.post('/grants/claim', async (req, res) => {
    const a = await authed(req, res);
    if (!a) return;
    const grants = a.rec.grants ?? [];
    if (grants.length) await (await store()).put(a.key, { ...a.rec, grants: [] });
    res.json({ grants });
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
    // A new password: the older sessions and transfer codes no longer open the
    // account, and only this device stays on its list
    const rec = { ...a.rec, ...(await hashed(next)), session: randomBytes(8).toString('hex'), recovery: undefined, devices: liveDevices(a.rec).filter((d) => d.id === a.device) };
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
    // The account is proven yours: this device only (the others log in again)
    const dev = deviceOf(req);
    if (!dev) {
      res.status(400).json({ error: 'device' });
      return;
    }
    const fresh: AccountRecord = {
      ...rec, ...(await hashed(next)), session: randomBytes(8).toString('hex'), recovery: undefined,
      devices: [{ id: dev.id, name: dev.name, lastSeen: Date.now() }],
    };
    await (await store()).put(k, fresh);
    res.json({ username: fresh.username, token: tokenFor(k, fresh), save: fresh.save, savedAt: fresh.savedAt });
  });

  router.post('/delete', async (req, res) => {
    const a = await authed(req, res);
    if (!a) return;
    await (await store()).remove(a.key);
    res.json({ ok: true });
  });

  // (the Supporter Pack: server/supporter.ts)
  extend?.({ router, authed, from });
  app.use('/api/accounts', router);
  return ready;
}
