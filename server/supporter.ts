// Pack Supporter TENZA : la partie serveur.
//
// - Les codes (TENZA-XXXX-XXXX-XXXX) sont générés dans la page /admin et
//   montrés en clair UNE SEULE FOIS. Le serveur ne garde que leur empreinte
//   (HMAC-SHA256 avec un secret) : personne ne peut les relire, ni dans la
//   base, ni dans GitHub (aucune liste de codes dans le dépôt).
// - Un code ne sert qu'une fois (pris de façon atomique), peut expirer et peut
//   être révoqué. Il active le pack sur le compte en ligne de celui qui le tape.
// - Le pack d'un compte est gardé à part des comptes (table / fichier à lui) :
//   une sauvegarde envoyée en même temps ne peut pas l'effacer, et les données
//   des comptes existants ne changent pas.
// - Le bonus (crédit de personnalisation) est remis au jeu une seule fois par
//   compte, même si le pack est retiré puis activé de nouveau.
// - Essais limités par adresse et par compte ; journal minimal (date, action,
//   résultat, empreinte courte du compte : ni nom, ni adresse, ni code).
//
// - Après un paiement par le lien Stripe, Stripe renvoie l'acheteur sur
//   /supporter/merci?session_id=… : le serveur demande à Stripe si cette
//   session est bien payée (STRIPE_SECRET_KEY, variable de Render) et, seulement
//   alors, affiche le code de cet achat. Le code est tiré de l'identifiant de
//   la session (toujours le même pour un achat : la page peut être rechargée),
//   et le serveur n'en garde que l'empreinte, comme les autres.
//
// Stockage : Postgres quand DATABASE_URL est réglé (tables tenza_supporter_*),
// sinon un fichier supporter.json dans DATA_DIR (à côté de accounts.json).
// Secret des empreintes : SUPPORTER_CODE_SECRET (variable d'environnement de
// Render, 16 caractères ou plus) ; sans elle, un secret tiré au hasard et
// gardé dans la base. Ne changez jamais SUPPORTER_CODE_SECRET une fois des
// codes générés : ils ne seraient plus reconnus.
import express, { type Express, type Response } from 'express';
import { createHash, createHmac, randomBytes, randomInt } from 'crypto';
import fs from 'fs';
import path from 'path';
import { Limiter, type AccountRecord, type AccountStore, type AccountsExtension } from './accounts';
import {
  CODE_ALPHABET, CODE_GROUPS, CODE_GROUP_LEN, SUPPORTER_BONUS, SUPPORTER_PRICE_LABEL,
  normalizeSupporterCode, type SupporterError, type SupporterStatus,
} from '../src/data/supporter';

/** Un code Supporter tel que le serveur le garde (jamais le code lui-même). */
export interface SupporterCode {
  /** Identifiant public court, montré dans la page admin (ce n'est pas le code). */
  id: string;
  /** Empreinte HMAC-SHA256 du code (hex). */
  hash: string;
  /** Les 4 derniers caractères du code, pour le reconnaître dans la page admin. */
  tail: string;
  createdAt: number;
  /** 0 : n'expire jamais. */
  expiresAt: number;
  note: string;
  usedAt?: number;
  /** Clé du compte qui l'a utilisé. */
  usedBy?: string;
  revokedAt?: number;
}

/** Le pack d'un compte. */
export interface SupporterPack {
  /** Clé du compte (son nom en minuscules). */
  key: string;
  username: string;
  /** Date de création du compte : un compte supprimé puis refait sous le même nom n'a pas le pack. */
  accountCreatedAt: number;
  at: number;
  via: 'code' | 'admin' | 'stripe';
  /** L'identifiant du code utilisé (ou de la session de paiement en phase 2). */
  ref: string;
  revokedAt?: number;
  reason?: string;
  /** Crédit de personnalisation pas encore remis au jeu. */
  credit: number;
  /** Le jeu a déjà reçu le bonus (une seule fois par compte). */
  bonusClaimed: boolean;
}

export interface SupporterLogEntry {
  at: number;
  event: string;
  result: string;
  /** Empreinte courte du compte (ou « admin »). */
  who: string;
}

export interface SupporterStore {
  readonly kind: 'postgres' | 'file';
  addCodes(codes: SupporterCode[]): Promise<void>;
  listCodes(): Promise<SupporterCode[]>;
  codeByHash(hash: string): Promise<SupporterCode | null>;
  /** Prend le code s'il est encore bon (ni utilisé, ni révoqué, ni expiré), en une seule opération. */
  takeCode(hash: string, key: string, now: number): Promise<boolean>;
  /** Rend un code pris par ce compte (quand l'activation n'a pas pu se faire). */
  releaseCode(hash: string, key: string): Promise<void>;
  revokeCode(id: string, now: number): Promise<boolean>;
  getPack(key: string): Promise<SupporterPack | null>;
  /** Crée le pack s'il n'y en a pas (ou s'il a été retiré) ; false s'il y en a déjà un actif. */
  createPack(p: SupporterPack): Promise<boolean>;
  putPack(p: SupporterPack): Promise<void>;
  listPacks(): Promise<SupporterPack[]>;
  /** Remet le crédit une seule fois : renvoie le montant et le met à 0, en une seule opération. */
  takeCredit(key: string): Promise<number>;
  log(e: SupporterLogEntry): Promise<void>;
  recentLog(n: number): Promise<SupporterLogEntry[]>;
}

const LOG_KEEP = 500;
const usable = (c: SupporterCode, now: number) => !c.usedAt && !c.revokedAt && (!c.expiresAt || c.expiresAt > now);

// ---------------------------------------------------------------------------
// Stockage dans un fichier (développement, ou serveur avec un disque durable)
// ---------------------------------------------------------------------------
export class FileSupporterStore implements SupporterStore {
  readonly kind = 'file' as const;
  private file: string;
  private data: { codes: SupporterCode[]; packs: Record<string, SupporterPack>; log: SupporterLogEntry[] };
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(dir: string) {
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'supporter.json');
    let d: Partial<FileSupporterStore['data']> = {};
    try {
      d = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      // premier démarrage
    }
    this.data = { codes: d.codes ?? [], packs: d.packs ?? {}, log: d.log ?? [] };
  }

  /** Écrit peu après un changement (nouveau fichier, puis renommé : jamais à moitié écrit). */
  private flush() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const tmp = `${this.file}.tmp`;
      try {
        fs.writeFileSync(tmp, JSON.stringify(this.data));
        fs.renameSync(tmp, this.file);
      } catch (e) {
        console.error(`supporter: cannot write ${this.file}: ${(e as Error).message}`);
      }
    }, 300);
  }

  async addCodes(codes: SupporterCode[]) {
    // (un code déjà connu n'est pas ajouté deux fois)
    for (const c of codes) if (!this.data.codes.some((x) => x.hash === c.hash)) this.data.codes.push({ ...c });
    this.flush();
  }
  async listCodes() {
    return this.data.codes.map((c) => ({ ...c }));
  }
  async codeByHash(hash: string) {
    const c = this.data.codes.find((x) => x.hash === hash);
    return c ? { ...c } : null;
  }
  async takeCode(hash: string, key: string, now: number) {
    // (Node ne coupe pas ce bloc : la vérification et la prise se font d'un coup)
    const c = this.data.codes.find((x) => x.hash === hash);
    if (!c || !usable(c, now)) return false;
    c.usedAt = now;
    c.usedBy = key;
    this.flush();
    return true;
  }
  async releaseCode(hash: string, key: string) {
    const c = this.data.codes.find((x) => x.hash === hash);
    if (!c || c.usedBy !== key) return;
    delete c.usedAt;
    delete c.usedBy;
    this.flush();
  }
  async revokeCode(id: string, now: number) {
    const c = this.data.codes.find((x) => x.id === id);
    if (!c || c.revokedAt) return false;
    c.revokedAt = now;
    this.flush();
    return true;
  }
  async getPack(key: string) {
    const p = this.data.packs[key];
    return p ? { ...p } : null;
  }
  async createPack(p: SupporterPack) {
    const old = this.data.packs[p.key];
    if (old && !old.revokedAt) return false;
    this.data.packs[p.key] = { ...p };
    this.flush();
    return true;
  }
  async putPack(p: SupporterPack) {
    this.data.packs[p.key] = { ...p };
    this.flush();
  }
  async listPacks() {
    return Object.values(this.data.packs).map((p) => ({ ...p }));
  }
  async takeCredit(key: string) {
    const p = this.data.packs[key];
    if (!p || p.revokedAt || !(p.credit > 0)) return 0;
    const credit = p.credit;
    p.credit = 0;
    p.bonusClaimed = true;
    this.flush();
    return credit;
  }
  async log(e: SupporterLogEntry) {
    this.data.log.push(e);
    if (this.data.log.length > LOG_KEEP) this.data.log.splice(0, this.data.log.length - LOG_KEEP);
    this.flush();
  }
  async recentLog(n: number) {
    return this.data.log.slice(-n).reverse();
  }
}

// ---------------------------------------------------------------------------
// Stockage dans Postgres (Render avec DATABASE_URL)
// ---------------------------------------------------------------------------
export async function openPgSupporterStore(url: string): Promise<SupporterStore> {
  const pg = await import('pg');
  const Pool = (pg as unknown as { default?: typeof pg }).default?.Pool ?? pg.Pool;
  const pool = new Pool({ connectionString: url, max: 2 });
  await pool.query('CREATE TABLE IF NOT EXISTS tenza_supporter_codes (hash TEXT PRIMARY KEY, id TEXT UNIQUE NOT NULL, rec JSONB NOT NULL)');
  await pool.query('CREATE TABLE IF NOT EXISTS tenza_supporter_packs (key TEXT PRIMARY KEY, rec JSONB NOT NULL)');
  await pool.query('CREATE TABLE IF NOT EXISTS tenza_supporter_log (at BIGINT NOT NULL, event TEXT NOT NULL, result TEXT NOT NULL, who TEXT NOT NULL)');
  return {
    kind: 'postgres',
    async addCodes(codes) {
      for (const c of codes) await pool.query('INSERT INTO tenza_supporter_codes (hash, id, rec) VALUES ($1, $2, $3) ON CONFLICT (hash) DO NOTHING', [c.hash, c.id, c]);
    },
    async listCodes() {
      const r = await pool.query("SELECT rec FROM tenza_supporter_codes ORDER BY (rec->>'createdAt')::bigint DESC");
      return r.rows.map((row: { rec: SupporterCode }) => row.rec);
    },
    async codeByHash(hash) {
      const r = await pool.query('SELECT rec FROM tenza_supporter_codes WHERE hash = $1', [hash]);
      return (r.rows[0]?.rec as SupporterCode) ?? null;
    },
    async takeCode(hash, key, now) {
      // Une seule requête : deux joueurs qui tapent le même code en même temps, un seul l'a
      const r = await pool.query(
        `UPDATE tenza_supporter_codes SET rec = rec || jsonb_build_object('usedAt', $3::bigint, 'usedBy', $2::text)
         WHERE hash = $1 AND NOT (rec ? 'usedAt') AND NOT (rec ? 'revokedAt')
           AND (COALESCE((rec->>'expiresAt')::bigint, 0) = 0 OR (rec->>'expiresAt')::bigint > $3::bigint)`,
        [hash, key, now],
      );
      return r.rowCount === 1;
    },
    async releaseCode(hash, key) {
      await pool.query("UPDATE tenza_supporter_codes SET rec = rec - 'usedAt' - 'usedBy' WHERE hash = $1 AND rec->>'usedBy' = $2", [hash, key]);
    },
    async revokeCode(id, now) {
      const r = await pool.query("UPDATE tenza_supporter_codes SET rec = rec || jsonb_build_object('revokedAt', $2::bigint) WHERE id = $1 AND NOT (rec ? 'revokedAt')", [id, now]);
      return r.rowCount === 1;
    },
    async getPack(key) {
      const r = await pool.query('SELECT rec FROM tenza_supporter_packs WHERE key = $1', [key]);
      return (r.rows[0]?.rec as SupporterPack) ?? null;
    },
    async createPack(p) {
      // Nouveau, ou à la place d'un pack retiré ; jamais par-dessus un pack actif
      const r = await pool.query(
        `INSERT INTO tenza_supporter_packs (key, rec) VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE SET rec = EXCLUDED.rec WHERE tenza_supporter_packs.rec ? 'revokedAt'`,
        [p.key, p],
      );
      return r.rowCount === 1;
    },
    async putPack(p) {
      await pool.query('INSERT INTO tenza_supporter_packs (key, rec) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET rec = EXCLUDED.rec', [p.key, p]);
    },
    async listPacks() {
      const r = await pool.query('SELECT rec FROM tenza_supporter_packs');
      return r.rows.map((row: { rec: SupporterPack }) => row.rec);
    },
    async takeCredit(key) {
      // Le pack est verrouillé le temps de lire puis de remettre le crédit à 0 :
      // une deuxième demande au même instant attend, puis lit 0
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const r = await client.query('SELECT rec FROM tenza_supporter_packs WHERE key = $1 FOR UPDATE', [key]);
        const p = r.rows[0]?.rec as SupporterPack | undefined;
        const credit = p && !p.revokedAt && p.credit > 0 ? p.credit : 0;
        if (credit > 0) await client.query("UPDATE tenza_supporter_packs SET rec = rec || jsonb_build_object('credit', 0, 'bonusClaimed', true) WHERE key = $1", [key]);
        await client.query('COMMIT');
        return credit;
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    },
    async log(e) {
      await pool.query('INSERT INTO tenza_supporter_log (at, event, result, who) VALUES ($1, $2, $3, $4)', [e.at, e.event, e.result, e.who]);
    },
    async recentLog(n) {
      const r = await pool.query('SELECT at, event, result, who FROM tenza_supporter_log ORDER BY at DESC LIMIT $1', [n]);
      return r.rows.map((row: { at: string; event: string; result: string; who: string }) => ({ at: Number(row.at), event: row.event, result: row.result, who: row.who }));
    },
  };
}

/** Le stockage du pack, au même endroit que les comptes (null : comptes en ligne désactivés). */
export async function openSupporterStore(accounts: AccountStore | null, env = process.env): Promise<SupporterStore | null> {
  if (!accounts) return null;
  if (accounts.kind === 'postgres' && env.DATABASE_URL) return openPgSupporterStore(env.DATABASE_URL);
  return new FileSupporterStore(env.DATA_DIR || path.join(process.cwd(), 'data'));
}

// ---------------------------------------------------------------------------
// Les règles du pack
// ---------------------------------------------------------------------------
/** Un code tiré au hasard (crypto), au format TENZA-XXXX-XXXX-XXXX. */
export function makeSupporterCode(): string {
  const groups: string[] = [];
  for (let g = 0; g < CODE_GROUPS; g++) {
    let s = '';
    for (let i = 0; i < CODE_GROUP_LEN; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
    groups.push(s);
  }
  return `TENZA-${groups.join('-')}`;
}

/** Les codes générés d'un coup au plus. */
export const MAX_CODES_AT_ONCE = 50;
/** La plus longue validité d'un code (jours). */
export const MAX_CODE_DAYS = 3650;

export type RedeemResult = { ok: true; status: SupporterStatus } | { ok: false; error: SupporterError };

export class SupporterService {
  /** Une activation à la fois par compte (sur ce serveur). */
  private busy = new Set<string>();

  constructor(
    readonly store: SupporterStore,
    /** Le secret des empreintes de codes (SUPPORTER_CODE_SECRET), s'il est réglé. */
    private envSecret: string,
    /** Le secret gardé dans la base (quand SUPPORTER_CODE_SECRET n'est pas réglé). */
    private dbSecret: string,
  ) {}

  private hashWith(secret: string, code: string) {
    return createHmac('sha256', secret).update(`supporter:${code}`).digest('hex');
  }
  /** L'empreinte d'un nouveau code. */
  private hash(code: string) {
    return this.hashWith(this.envSecret || this.dbSecret, code);
  }
  /** Les empreintes possibles d'un code tapé (avec ou sans SUPPORTER_CODE_SECRET). */
  private hashes(code: string) {
    return [...new Set([this.envSecret, this.dbSecret].filter(Boolean).map((s) => this.hashWith(s, code)))];
  }
  /** Empreinte courte d'un compte, pour le journal (jamais son nom). */
  static who(key: string) {
    return createHash('sha256').update(`acct:${key}`).digest('hex').slice(0, 10);
  }

  /** Le pack actif de ce compte (le même compte : pas un autre refait sous le même nom). */
  private async packOf(key: string, rec: AccountRecord) {
    const p = await this.store.getPack(key);
    return p && p.accountCreatedAt === (rec.createdAt || 0) ? p : null;
  }

  async status(key: string, rec: AccountRecord): Promise<SupporterStatus> {
    const p = await this.packOf(key, rec);
    if (!p) return { active: false, since: 0, revoked: false, credit: 0 };
    return { active: !p.revokedAt, since: p.at, revoked: Boolean(p.revokedAt), credit: p.revokedAt ? 0 : p.credit };
  }

  /** Nouveaux codes : rendus en clair cette seule fois. */
  async generate(count: number, days: number, note: string, now = Date.now()) {
    const n = Math.max(1, Math.min(MAX_CODES_AT_ONCE, Math.floor(count) || 1));
    const d = Math.max(0, Math.min(MAX_CODE_DAYS, Math.floor(days) || 0));
    const clean = note.replace(/[<>]/g, '').trim().slice(0, 80);
    const out: { code: string; id: string; expiresAt: number }[] = [];
    const recs: SupporterCode[] = [];
    for (let i = 0; i < n; i++) {
      const code = makeSupporterCode();
      const rec: SupporterCode = {
        id: randomBytes(4).toString('hex').toUpperCase(),
        hash: this.hash(code),
        tail: code.slice(-4),
        createdAt: now,
        expiresAt: d ? now + d * 24 * 3600 * 1000 : 0,
        note: clean,
      };
      recs.push(rec);
      out.push({ code, id: rec.id, expiresAt: rec.expiresAt });
    }
    await this.store.addCodes(recs);
    await this.store.log({ at: now, event: 'generate', result: String(n), who: 'admin' });
    return out;
  }

  /**
   * Le code d'un achat payé par Stripe : toujours le même pour une session
   * (tiré de son identifiant avec le secret), enregistré la première fois.
   */
  async codeForPaidSession(sessionId: string, now = Date.now()) {
    const bytes = createHmac('sha256', this.envSecret || this.dbSecret).update(`stripe-session:${sessionId}`).digest();
    let raw = '';
    // (32 symboles : un octet & 31 tombe sur chacun également)
    for (let i = 0; i < CODE_GROUPS * CODE_GROUP_LEN; i++) raw += CODE_ALPHABET[bytes[i] & 31];
    const code = `TENZA-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
    const hash = this.hash(code);
    let rec = await this.store.codeByHash(hash);
    if (!rec) {
      await this.store.addCodes([{ id: randomBytes(4).toString('hex').toUpperCase(), hash, tail: code.slice(-4), createdAt: now, expiresAt: 0, note: 'Paiement Stripe' }]);
      await this.store.log({ at: now, event: 'stripe-code', result: 'ok', who: 'stripe' });
      rec = await this.store.codeByHash(hash);
    }
    return { code, used: Boolean(rec?.usedAt), revoked: Boolean(rec?.revokedAt) };
  }

  /** Active le pack sur ce compte avec un code. */
  async redeem(key: string, rec: AccountRecord, raw: string, now = Date.now()): Promise<RedeemResult> {
    const done = async (result: SupporterError | 'ok') => {
      await this.store.log({ at: now, event: 'redeem', result, who: SupporterService.who(key) }).catch(() => undefined);
    };
    const code = normalizeSupporterCode(raw);
    if (!code) {
      await done('invalid');
      return { ok: false, error: 'invalid' };
    }
    if (this.busy.has(key)) return { ok: false, error: 'busy' };
    this.busy.add(key);
    try {
      const old = await this.packOf(key, rec);
      if (old && !old.revokedAt) {
        await done('already');
        return { ok: false, error: 'already' };
      }
      // Le code : trouvé ? encore bon ? pris d'un coup
      let found: SupporterCode | null = null;
      for (const h of this.hashes(code)) {
        found = await this.store.codeByHash(h);
        if (found) break;
      }
      if (!found || found.revokedAt) {
        await done('invalid');
        return { ok: false, error: 'invalid' };
      }
      if (found.usedAt) {
        await done('used');
        return { ok: false, error: 'used' };
      }
      if (found.expiresAt && found.expiresAt <= now) {
        await done('expired');
        return { ok: false, error: 'expired' };
      }
      if (!(await this.store.takeCode(found.hash, key, now))) {
        // (pris par quelqu'un d'autre au même instant)
        await done('used');
        return { ok: false, error: 'used' };
      }
      const pack = this.newPack(key, rec, 'code', found.id, now, old);
      if (!(await this.store.createPack(pack))) {
        await this.store.releaseCode(found.hash, key);
        await done('already');
        return { ok: false, error: 'already' };
      }
      await done('ok');
      return { ok: true, status: await this.status(key, rec) };
    } finally {
      this.busy.delete(key);
    }
  }

  /** Le pack tel qu'il est créé (le bonus seulement s'il n'a jamais été remis à ce compte). */
  private newPack(key: string, rec: AccountRecord, via: SupporterPack['via'], ref: string, now: number, old: SupporterPack | null): SupporterPack {
    const claimed = Boolean(old?.bonusClaimed);
    return {
      key, username: rec.username, accountCreatedAt: rec.createdAt || 0, at: now, via, ref,
      credit: claimed ? 0 : SUPPORTER_BONUS, bonusClaimed: claimed,
    };
  }

  /** Le crédit de personnalisation, remis une seule fois au jeu. */
  async claim(key: string, rec: AccountRecord, now = Date.now()): Promise<number> {
    if (!(await this.packOf(key, rec))) return 0;
    const credit = await this.store.takeCredit(key);
    if (credit > 0) await this.store.log({ at: now, event: 'claim', result: String(credit), who: SupporterService.who(key) });
    return credit;
  }

  /** Donné par un administrateur (sans code : un geste, une erreur de paiement…). */
  async grant(key: string, rec: AccountRecord, note: string, now = Date.now()): Promise<boolean> {
    const old = await this.packOf(key, rec);
    if (old && !old.revokedAt) return false;
    const ok = await this.store.createPack(this.newPack(key, rec, 'admin', note.replace(/[<>]/g, '').trim().slice(0, 40) || 'admin', now, old));
    if (ok) await this.store.log({ at: now, event: 'grant', result: 'ok', who: SupporterService.who(key) });
    return ok;
  }

  /** Retire le pack (remboursement, contestation) : les objets se reverrouillent, le crédit pas encore remis est perdu. */
  async revokePack(key: string, reason: string, now = Date.now()): Promise<boolean> {
    const p = await this.store.getPack(key);
    if (!p || p.revokedAt) return false;
    await this.store.putPack({ ...p, revokedAt: now, reason: reason.replace(/[<>]/g, '').trim().slice(0, 80), credit: 0 });
    await this.store.log({ at: now, event: 'revoke-pack', result: 'ok', who: SupporterService.who(key) });
    return true;
  }

  async revokeCode(id: string, now = Date.now()): Promise<boolean> {
    const ok = await this.store.revokeCode(id, now);
    if (ok) await this.store.log({ at: now, event: 'revoke-code', result: 'ok', who: 'admin' });
    return ok;
  }
}

/** Le service du pack une fois le stockage ouvert (null : désactivé). */
export async function openSupporter(accounts: AccountStore | null, env = process.env): Promise<SupporterService | null> {
  try {
    const store = await openSupporterStore(accounts, env);
    if (!store || !accounts) return null;
    const envSecret = (env.SUPPORTER_CODE_SECRET ?? '').length >= 16 ? env.SUPPORTER_CODE_SECRET! : '';
    const dbSecret = await accounts.meta('supporter-code-secret', () => randomBytes(32).toString('hex'));
    return new SupporterService(store, envSecret, dbSecret);
  } catch (e) {
    console.error(`supporter: storage unavailable: ${(e as Error).message}`);
    return null;
  }
}

// ---------------------------------------------------------------------------
// HTTP : /api/accounts/supporter/… (compte connecté) et /api/supporter/config
// ---------------------------------------------------------------------------
/** Les routes du pack, dans le routeur des comptes (attachAccounts › extend : CORS, jeton et appareil déjà vérifiés). */
export function supporterRoutes(api: AccountsExtension, service: Promise<SupporterService | null>) {
  const { router, authed, from } = api;
  const tries = new Limiter(12, 15 * 60 * 1000); // par adresse : tous les essais
  const fails = new Limiter(6, 15 * 60 * 1000); // par compte : les essais ratés
  const svc = async (res: Response) => {
    const s = await service;
    if (!s) res.status(503).json({ error: 'disabled' });
    return s;
  };

  router.get('/supporter/status', async (req, res) => {
    const s = await svc(res);
    if (!s) return;
    const a = await authed(req, res);
    if (!a) return;
    res.json(await s.status(a.key, a.rec));
  });

  router.post('/supporter/redeem', async (req, res) => {
    const s = await svc(res);
    if (!s) return;
    const ip = from(req);
    if (tries.blocked(ip)) {
      res.status(429).json({ error: 'busy' });
      return;
    }
    tries.hit(ip);
    const a = await authed(req, res);
    if (!a) return;
    if (fails.blocked(a.key)) {
      res.status(429).json({ error: 'busy' });
      return;
    }
    const raw = typeof req.body?.code === 'string' ? req.body.code : '';
    const r = await s.redeem(a.key, a.rec, raw);
    if ('status' in r) {
      res.json({ ok: true, status: r.status });
      return;
    }
    const error = r.error;
    if (error !== 'already' && error !== 'busy') fails.hit(a.key);
    const code = error === 'busy' ? 429 : error === 'already' ? 409 : error === 'invalid' ? 404 : 410;
    res.status(code).json({ error });
  });

  router.post('/supporter/claim', async (req, res) => {
    const s = await svc(res);
    if (!s) return;
    const a = await authed(req, res);
    if (!a) return;
    res.json({ credit: await s.claim(a.key, a.rec) });
  });
}

/** Le lien de paiement (SUPPORTER_PACK_PAYMENT_URL sur Render) : public, jamais dans le code. */
export function paymentUrlOf(env = process.env): string {
  const raw = (env.SUPPORTER_PACK_PAYMENT_URL ?? '').trim();
  try {
    // (seulement une adresse https complète)
    const u = new URL(raw);
    return u.protocol === 'https:' && raw.length <= 500 ? u.href : '';
  } catch {
    return '';
  }
}

/** GET /api/supporter/config : le lien de paiement et le prix, pour la carte de la boutique. */
export function attachSupporterConfig(app: Express, service: Promise<SupporterService | null>, env = process.env) {
  const router = express.Router();
  router.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });
  router.get('/config', async (_req, res) => {
    res.json({ paymentUrl: paymentUrlOf(env), price: SUPPORTER_PRICE_LABEL, enabled: Boolean(await service) });
  });
  app.use('/api/supporter', router);
}

// ---------------------------------------------------------------------------
// Page après le paiement : /supporter/merci?session_id={CHECKOUT_SESSION_ID}
// ---------------------------------------------------------------------------
// Le lien de paiement Stripe renvoie l'acheteur ici (réglage du lien : « Après
// le paiement » › rediriger vers votre site). Le code n'est montré que si
// Stripe confirme que la session est payée et que c'est bien le Pack Supporter
// (montant et devise). Rien n'est payé ici et aucune carte n'est vue.

/** Ce que le serveur lit d'une session Checkout (API Stripe : GET /v1/checkout/sessions/:id). */
interface CheckoutSession {
  id: string;
  status: string | null;
  payment_status: string;
  amount_total: number | null;
  currency: string | null;
}

/** Un identifiant de session Checkout tel que Stripe le met dans l'adresse. */
export const SESSION_RE = /^cs_(test|live)_[A-Za-z0-9]{10,240}$/;

/** Prix du pack en cents (4,99 $ CAD), ou SUPPORTER_PRICE_CENTS s'il change. */
export const priceCentsOf = (env = process.env) => {
  const n = Number(env.SUPPORTER_PRICE_CENTS);
  return Number.isInteger(n) && n > 0 ? n : 499;
};

export type PaidCheck = 'paid' | 'unpaid' | 'invalid' | 'mismatch' | 'error' | 'nokey';

/** Stripe dit-il que cette session est payée, et pour le Pack Supporter ? */
export async function checkPaidSession(id: string, env = process.env, fetchImpl: typeof fetch = fetch): Promise<PaidCheck> {
  if (!SESSION_RE.test(id)) return 'invalid';
  const key = (env.STRIPE_SECRET_KEY ?? '').trim();
  if (!/^(sk|rk)_(test|live)_[A-Za-z0-9]+$/.test(key)) return 'nokey';
  try {
    const r = await fetchImpl(`https://api.stripe.com/v1/checkout/sessions/${id}`, {
      headers: { Authorization: `Basic ${Buffer.from(`${key}:`).toString('base64')}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (r.status === 404) return 'invalid';
    if (!r.ok) return 'error';
    const s = (await r.json()) as CheckoutSession;
    if (s.id !== id) return 'invalid';
    if (s.currency !== 'cad' || s.amount_total !== priceCentsOf(env)) return 'mismatch';
    return s.status === 'complete' && s.payment_status === 'paid' ? 'paid' : 'unpaid';
  } catch {
    return 'error';
  }
}

/** La page de remerciement (le code seulement quand le paiement est confirmé). */
export function attachSupporterPaidPage(app: Express, service: Promise<SupporterService | null>, env = process.env, fetchImpl: typeof fetch = fetch) {
  const visits = new Limiter(30, 15 * 60 * 1000); // par adresse : Stripe n'est pas appelé sans fin
  app.get('/supporter/merci', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    // (l'identifiant de session ne part pas vers un autre site)
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Robots-Tag', 'noindex');
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    if (visits.blocked(ip)) {
      res.status(429).type('html').send(paidPage({ kind: 'busy' }));
      return;
    }
    visits.hit(ip);
    const id = typeof req.query.session_id === 'string' ? req.query.session_id : '';
    const sv = await service;
    const check = await checkPaidSession(id, env, fetchImpl);
    if (check !== 'paid' || !sv) {
      if (sv && check !== 'invalid') await sv.store.log({ at: Date.now(), event: 'stripe-page', result: check, who: 'stripe' }).catch(() => undefined);
      const kind = !sv ? 'off' : check === 'unpaid' || check === 'error' ? 'wait' : check === 'nokey' ? 'manual' : 'invalid';
      res.status(kind === 'invalid' ? 404 : 200).type('html').send(paidPage({ kind }));
      return;
    }
    const c = await sv.codeForPaidSession(id);
    res.type('html').send(paidPage({ kind: 'paid', code: c.code, used: c.used, revoked: c.revoked }));
  });
}

type PaidView = { kind: 'paid'; code: string; used: boolean; revoked: boolean } | { kind: 'wait' | 'invalid' | 'manual' | 'off' | 'busy' };

function paidPage(v: PaidView): string {
  const body = (() => {
    switch (v.kind) {
      case 'paid':
        if (v.revoked) return `<h1>Code retiré</h1><p>Le code de cet achat a été retiré (remboursement ou contestation). Écris à l’équipe TENZA si c’est une erreur.</p><p class="en">This purchase’s code was withdrawn (refund or dispute).</p>`;
        return `<h1>Merci pour ton soutien !</h1>
<p>Ton paiement est confirmé. Voici ton code Pack Supporter :</p>
<div class="code" id="code">${v.code}</div>
<button id="copy" type="button">Copier le code</button>
${v.used ? '<p class="ok">Ce code a déjà été activé sur un compte : le pack y est débloqué.</p>' : ''}
<ol>
  <li>Ouvre TENZA HOVER et connecte-toi à ton compte en ligne.</li>
  <li>Va dans <b>Boutique › Pack Supporter › « J’ai déjà un code »</b>.</li>
  <li>Colle le code et touche <b>Activer</b>. Le code ne sert qu’une seule fois.</li>
</ol>
<p class="note">Garde ce code pour toi : il active le pack sur le premier compte qui le tape. Tu peux revenir sur cette page plus tard, le code sera le même.</p>
<p class="en">Thank you! Your payment is confirmed. Open TENZA HOVER, log in to your online account, then Shop › Supporter Pack › “I already have a code”, paste the code and tap Activate. The code works once.</p>
<a class="btn" href="/">Ouvrir le jeu</a>`;
      case 'wait':
        return `<h1>Paiement en cours de confirmation</h1><p>Stripe n’a pas encore confirmé ton paiement. Attends quelques secondes, puis recharge la page.</p><p class="en">Your payment is not confirmed yet. Wait a few seconds, then reload this page.</p><button type="button" onclick="location.reload()">Recharger</button>`;
      case 'manual':
        return `<h1>Merci pour ton soutien !</h1><p>Ton paiement a bien été reçu par Stripe. Ton code Pack Supporter te sera envoyé par l’équipe TENZA.</p><p class="en">Thank you! Your code will be sent to you by the TENZA team.</p><a class="btn" href="/">Ouvrir le jeu</a>`;
      case 'off':
        return `<h1>Merci pour ton soutien !</h1><p>Le Pack Supporter n’est pas encore ouvert sur ce serveur. Ton code te sera envoyé par l’équipe TENZA.</p><a class="btn" href="/">Ouvrir le jeu</a>`;
      case 'busy':
        return `<h1>Trop de visites</h1><p>Réessaie dans quelques minutes.</p><p class="en">Too many visits: try again in a few minutes.</p>`;
      default:
        return `<h1>Achat introuvable</h1><p>Cette page s’ouvre seulement après un paiement du Pack Supporter.</p><p class="en">This page only opens after a Supporter Pack payment.</p><a class="btn" href="/">Ouvrir le jeu</a>`;
    }
  })();
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><meta name="referrer" content="no-referrer"><title>TENZA HOVER · Pack Supporter</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; font: 16px/1.5 system-ui, sans-serif; background: #05070c; color: #e6f1ff; }
  main { max-width: 560px; margin: 0 auto; padding: 32px 16px; }
  h1 { font-size: 24px; margin: 0 0 12px; color: #00e5ff; }
  .code { font: 700 24px/1.4 ui-monospace, Menlo, Consolas, monospace; letter-spacing: 1px; text-align: center; padding: 18px 10px; margin: 16px 0 12px;
    border: 2px solid #00e5ff; border-radius: 14px; background: #071622; box-shadow: 0 0 24px #00e5ff44; word-break: break-all; user-select: all; }
  button, .btn { display: inline-block; box-sizing: border-box; line-height: 22px; min-height: 48px; padding: 12px 18px; border-radius: 12px; border: 1px solid #00e67699; background: #00e67622;
    color: #d1fae5; font: 600 16px system-ui, sans-serif; cursor: pointer; text-decoration: none; }
  ol { padding-left: 22px; } li { margin: 6px 0; } .note { color: #9fb3c8; font-size: 14px; } .en { color: #7b8ea5; font-size: 14px; } .ok { color: #86efac; }
</style></head>
<body><main>
${body}
</main>
<script>
(() => {
  const b = document.getElementById('copy'), c = document.getElementById('code'); if (!b || !c) return;
  b.onclick = async () => {
    try { await navigator.clipboard.writeText(c.textContent.trim()); } catch { const r = document.createRange(); r.selectNodeContents(c); const s = getSelection(); s.removeAllRanges(); s.addRange(r); try { document.execCommand('copy'); } catch {} }
    b.textContent = 'Copié ✓'; setTimeout(() => { b.textContent = 'Copier le code'; }, 1500);
  };
})();
</script>
</body></html>`;
}
