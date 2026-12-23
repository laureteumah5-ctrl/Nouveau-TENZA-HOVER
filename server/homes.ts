// HoverHome's land register: which home of the Quartier des Cèdres belongs to
// which online account. One home per player, one owner per home: the storage
// itself refuses anything else (both columns are unique), so two players who
// buy the same home at the same moment never both get it.
//
// Kept apart from the accounts' saves, which it never changes. Homes bought
// before the register existed are entered once at start-up, the first buyer
// (from the account statements) keeping a home that several had bought; the
// others are told by their own game, which gives them their money back.
//
// Only home numbers go out to the other players, never who owns them.
// Storage: Postgres (tenza_homes) when DATABASE_URL is set, else homes.json.
import type { Response } from 'express';
import fs from 'fs';
import path from 'path';
import { RES_HOMES } from '../src/data/residentialLots';
import { Limiter, type AccountRecord, type AccountStore, type AccountsExtension } from './accounts';

export interface HomeDeed {
  home: number;
  /** The account's key, and when it was made (an account made again under the same name is another one). */
  key: string;
  created: number;
  at: number;
}

export interface HomeStore {
  readonly kind: 'postgres' | 'file';
  list(): Promise<HomeDeed[]>;
  /** Enters the home for this account (letting go of its other one) if nobody has it, in one go. */
  claim(d: HomeDeed): Promise<boolean>;
  /** Takes a deed out, if it is still that one. */
  release(d: HomeDeed): Promise<void>;
}

export class FileHomeStore implements HomeStore {
  readonly kind = 'file' as const;
  private file: string;
  private deeds: HomeDeed[] = [];

  constructor(dir: string) {
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'homes.json');
    try {
      const d = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (Array.isArray(d)) this.deeds = d;
    } catch {
      // first start
    }
  }
  private write() {
    try {
      fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.deeds));
      fs.renameSync(`${this.file}.tmp`, this.file);
    } catch (e) {
      console.error(`homes: cannot write ${this.file}: ${(e as Error).message}`);
    }
  }
  async list() {
    return this.deeds.map((d) => ({ ...d }));
  }
  async claim(d: HomeDeed) {
    // (no await in here: checked and entered in one go)
    const has = this.deeds.find((x) => x.home === d.home);
    if (has) return has.key === d.key;
    this.deeds = [...this.deeds.filter((x) => x.key !== d.key), { ...d }];
    this.write();
    return true;
  }
  async release(d: HomeDeed) {
    this.deeds = this.deeds.filter((x) => !(x.home === d.home && x.key === d.key && x.created === d.created));
    this.write();
  }
}

export async function openPgHomeStore(url: string): Promise<HomeStore> {
  const pg = await import('pg');
  const Pool = (pg as unknown as { default?: typeof pg }).default?.Pool ?? pg.Pool;
  const pool = new Pool({ connectionString: url, max: 2 });
  await pool.query('CREATE TABLE IF NOT EXISTS tenza_homes (home INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, created BIGINT NOT NULL, at BIGINT NOT NULL)');
  return {
    kind: 'postgres',
    async list() {
      const r = await pool.query('SELECT home, key, created, at FROM tenza_homes');
      return r.rows.map((x: { home: number; key: string; created: string; at: string }) => ({ home: x.home, key: x.key, created: Number(x.created), at: Number(x.at) }));
    },
    async claim(d) {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        await c.query('DELETE FROM tenza_homes WHERE key = $1 AND home <> $2', [d.key, d.home]);
        await c.query('INSERT INTO tenza_homes (home, key, created, at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [d.home, d.key, d.created, d.at]);
        const r = await c.query('SELECT key FROM tenza_homes WHERE home = $1', [d.home]);
        const mine = r.rows[0]?.key === d.key;
        // (someone else's: the account keeps the home it had)
        await c.query(mine ? 'COMMIT' : 'ROLLBACK');
        return mine;
      } catch (e) {
        await c.query('ROLLBACK').catch(() => undefined);
        throw e;
      } finally {
        c.release();
      }
    },
    async release(d) {
      await pool.query('DELETE FROM tenza_homes WHERE home = $1 AND key = $2 AND created = $3', [d.home, d.key, d.created]);
    },
  };
}

const forSale = (id: unknown): id is number => typeof id === 'number' && Number.isInteger(id) && Boolean(RES_HOMES[id]?.forSale);

/** The home in an account's stored save, or null. */
export function savedHome(rec: AccountRecord): number | null {
  const id = (rec.save as { state?: { ownedHome?: unknown } } | null)?.state?.ownedHome;
  return forSale(id) ? id : null;
}
/** When the account bought it, from its statement (else when the account was made: before the statement's oldest line). */
export function boughtAt(rec: AccountRecord, home: number): number {
  const log = (rec.save as { state?: { moneyLog?: unknown } } | null)?.state?.moneyLog;
  const h = RES_HOMES[home];
  for (const t of Array.isArray(log) ? (log as { at?: unknown; amount?: unknown; label?: unknown }[]) : []) {
    if (typeof t?.at === 'number' && t.amount === -h.price && typeof t.label === 'string' && t.label.includes(h.address)) return t.at;
  }
  return rec.createdAt || 0;
}

/** A save sent this long after a deed, without the home: it was sold (the sale's own message was lost). */
const SOLD_MARGIN = 60 * 1000;
const PURGE_EVERY = 10 * 60 * 1000;

export class HomeRegister {
  private purged = 0;
  constructor(readonly store: HomeStore, private accounts: AccountStore, private now: () => number = Date.now) {}

  /** The homes of the saves made before the register, entered once: the first buyer keeps a home. */
  async seed(): Promise<number> {
    const all: { deed: HomeDeed }[] = [];
    for (const e of await this.accounts.list()) {
      const rec = await this.accounts.get(e.key);
      const home = rec ? savedHome(rec) : null;
      if (rec && home !== null) all.push({ deed: { home, key: e.key, created: rec.createdAt || 0, at: boughtAt(rec, home) } });
    }
    all.sort((a, b) => a.deed.at - b.deed.at || a.deed.created - b.deed.created);
    let n = 0;
    for (const { deed } of all) if (await this.store.claim(deed)) n++;
    return n;
  }

  /** The deeds of accounts that no longer exist are taken out now and then. */
  private async purge() {
    if (this.now() - this.purged < PURGE_EVERY) return;
    this.purged = this.now();
    const live = new Map((await this.accounts.list()).map((e) => [e.key, e.createdAt]));
    for (const d of await this.store.list()) if (live.get(d.key) !== d.created) await this.store.release(d);
  }

  /** The homes taken (their numbers only). */
  async taken(): Promise<number[]> {
    await this.purge();
    return (await this.store.list()).map((d) => d.home).sort((a, b) => a - b);
  }
  private async deedOf(key: string, rec: AccountRecord): Promise<HomeDeed | null> {
    const d = (await this.store.list()).find((x) => x.key === key) ?? null;
    if (d && d.created !== (rec.createdAt || 0)) {
      await this.store.release(d);
      return null;
    }
    return d;
  }

  /** Buys a home (or keeps one's own): false when another player has it. */
  async claim(key: string, rec: AccountRecord, home: unknown): Promise<boolean> {
    if (!forSale(home)) return false;
    await this.deedOf(key, rec);
    const deed: HomeDeed = { home, key, created: rec.createdAt || 0, at: this.now() };
    if (await this.store.claim(deed)) return true;
    // (its owner's account is gone: free again)
    const has = (await this.store.list()).find((d) => d.home === home);
    const owner = has ? await this.accounts.get(has.key) : null;
    if (has && (!owner || (owner.createdAt || 0) !== has.created)) {
      await this.store.release(has);
      return this.store.claim(deed);
    }
    return false;
  }
  async release(key: string, rec: AccountRecord, home: unknown): Promise<void> {
    const d = await this.deedOf(key, rec);
    if (d && d.home === home) await this.store.release(d);
  }

  /**
   * The game says which home its player has. `refused`: another player has it.
   * A device left behind (an older save still open) never moves the deed: only
   * the account's stored save, sent since, shows that the home was sold.
   */
  async sync(key: string, rec: AccountRecord, home: number | null): Promise<{ mine: number | null; refused: boolean }> {
    let d = await this.deedOf(key, rec);
    if (d && d.home !== home && rec.savedAt > d.at + SOLD_MARGIN && savedHome(rec) !== d.home) {
      await this.store.release(d);
      d = null;
    }
    if (home === null || d) return { mine: d?.home ?? null, refused: false };
    const ok = await this.claim(key, rec, home);
    return { mine: ok ? home : null, refused: !ok };
  }
}

/** The register, with the same storage as the accounts (null without them). */
export async function openHomes(accounts: AccountStore | null, env = process.env): Promise<HomeRegister | null> {
  if (!accounts) return null;
  try {
    const store = accounts.kind === 'postgres' ? await openPgHomeStore(env.DATABASE_URL!) : new FileHomeStore(env.DATA_DIR || path.join(process.cwd(), 'data'));
    const reg = new HomeRegister(store, accounts);
    const mark = `${Date.now()}-${Math.random()}`;
    if ((await accounts.meta('homes-register', () => mark)) === mark) console.log(`homes: ${await reg.seed()} home(s) entered in the register`);
    return reg;
  } catch (e) {
    console.error(`homes: register unavailable: ${(e as Error).message}`);
    return null;
  }
}

// HTTP: /api/accounts/homes (anyone: the homes taken), …/sync, /claim, /release (the account's own)
export function homeRoutes(api: AccountsExtension, opened: Promise<HomeRegister | null>) {
  const { router, authed } = api;
  const moves = new Limiter(40, 15 * 60 * 1000); // per account
  const reg = async (res: Response) => {
    const r = await opened;
    if (!r) res.status(503).json({ error: 'disabled' });
    return r;
  };
  router.get('/homes', async (_req, res) => {
    const r = await reg(res);
    if (r) res.json({ taken: await r.taken() });
  });
  for (const what of ['sync', 'claim', 'release'] as const) {
    router.post(`/homes/${what}`, async (req, res) => {
      const r = await reg(res);
      const a = r ? await authed(req, res) : null;
      if (!r || !a) return;
      const home: unknown = req.body?.home ?? null;
      if (home === null ? what !== 'sync' : !forSale(home)) {
        res.status(400).json({ error: 'invalid' });
        return;
      }
      if (what === 'sync') {
        const s = await r.sync(a.key, a.rec, home as number | null);
        res.json({ ...s, taken: await r.taken() });
        return;
      }
      if (moves.blocked(a.key)) {
        res.status(429).json({ error: 'busy' });
        return;
      }
      moves.hit(a.key);
      if (what === 'release') await r.release(a.key, a.rec, home);
      else if (!(await r.claim(a.key, a.rec, home))) {
        res.status(409).json({ error: 'sold' });
        return;
      }
      res.json({ mine: what === 'claim' ? home : null, taken: await r.taken() });
    });
  }
}
