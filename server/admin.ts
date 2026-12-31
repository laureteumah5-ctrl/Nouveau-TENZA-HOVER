// Administrators' page (/admin): the list of the online accounts, money
// given to one, taking one out. Never the passwords: they are kept hashed
// (scrypt) and cannot be read back by anyone. Opened by:
// - an administrator account (src/systems/admins.ts, or ADMIN_ACCOUNTS on the
//   server): its name and password on the page (a session of 12 hours), or
//   its own token from the game (the phone's « Admin » app);
// - the ADMIN_KEY set on the server (Render › Environment, 12 characters or more).
// With neither, the page says it is off. An account taken out is archived
// (not erased) and its player is told so when they try to log in;
// administrator accounts cannot be taken out from here.
// The Supporter Pack (server/supporter.ts): codes made here, shown once, then
// sent by hand; codes and packs can be revoked (refund, dispute).
// The players' comments (server/comments.ts): read, ticked off, deleted.
// TENZA PILOT's experiences (server/experiences.ts): counted, downloaded for the lab, erased.
// TENZA AI CONTROL CENTER (server/controlCenter.ts): /admin/pilot.
import express, { type Express, type Request, type Response } from 'express';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { createHmac } from 'crypto';
import { Limiter, deviceHash, nameNorm, passwordMatches, type AccountRecord, type AccountStore } from './accounts';
import { adminList } from '../src/systems/admins';
import { paymentUrlOf, type SupporterService } from './supporter';
import { COMMENTS_LISTED, type CommentStore } from './comments';
import { experienceReport, type ExperienceStore } from './experiences';
import { Nights, control, controlPage } from './controlCenter';

const sha = (s: string) => createHash('sha256').update(s).digest();
/** The most money one gift can carry. */
export const GRANT_MAX = 1_000_000_000;

/** How long a session opened on the page with an administrator account lasts. */
const SESSION_MS = 12 * 3600 * 1000;

export function attachAdmin(
  app: Express, opened: Promise<{ store: AccountStore | null }>, adminKey = process.env.ADMIN_KEY ?? '', admins = adminList(process.env.ADMIN_ACCOUNTS),
  supporter: Promise<SupporterService | null> = Promise.resolve(null),
  comments: Promise<{ store: CommentStore | null }> = Promise.resolve({ store: null }),
  experiences: Promise<{ store: ExperienceStore | null }> = Promise.resolve({ store: null }),
  nights = new Nights(),
) {
  const keyOn = adminKey.length >= 12;
  const enabled = keyOn || admins.length > 0;
  const isAdmin = (rec: AccountRecord | null) => Boolean(rec) && admins.includes(nameNorm(rec!.username));
  const fails = new Limiter(10, 15 * 60 * 1000); // wrong keys / passwords, per address
  const router = express.Router();
  router.use(express.json({ limit: '10kb' }));
  router.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    // (the game's « Admin » app may run on another site: its account token, never cookies)
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Tenza-Device, X-Admin-Key, X-Admin-Session');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });
  const ipOf = (req: Request) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const hmac = async (st: AccountStore, text: string) =>
    createHmac('sha256', await st.meta('token-secret', () => randomBytes(32).toString('hex'))).update(text).digest('base64url');
  const same = (a: string, b: string) => timingSafeEqual(sha(a), sha(b));

  /** Who asks: the key, an administrator's token from the game, or a page session (null: none of them right). */
  const who = async (req: Request, st: AccountStore): Promise<string | null> => {
    const key = String(req.headers['x-admin-key'] || '');
    if (key && keyOn && same(key, adminKey)) return 'key';
    // The game: the account's own token, from a device on its list
    const [k64, sig] = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').split('.');
    if (k64 && sig) {
      const k = Buffer.from(k64, 'base64url').toString();
      const rec = await st.get(k);
      const dev = String(req.headers['x-tenza-device'] || '');
      if (rec && isAdmin(rec) && same(sig, await hmac(st, `${k}:${rec.session}`)) && dev && (rec.devices ?? []).some((d) => d.id === deviceHash(dev))) return rec.username;
    }
    // The page: a session from /login (account, time limit, signature)
    const [s64, until, ssig] = String(req.headers['x-admin-session'] || '').split('.');
    if (s64 && until && ssig && Number(until) > Date.now()) {
      const k = Buffer.from(s64, 'base64url').toString();
      const rec = await st.get(k);
      if (rec && isAdmin(rec) && same(ssig, await hmac(st, `admin:${k}:${rec.session}:${until}`))) return rec.username;
    }
    return null;
  };

  /** The account store when the asker is an administrator, else null (answer sent). */
  const guard = async (req: Request, res: Response): Promise<AccountStore | null> => {
    const ip = ipOf(req);
    if (!enabled) {
      res.status(404).json({ error: 'disabled' });
      return null;
    }
    if (fails.blocked(ip)) {
      res.status(429).json({ error: 'busy' });
      return null;
    }
    const o = await opened;
    if (!o.store) {
      // (without the accounts only the key can be checked)
      res.status(keyOn && same(String(req.headers['x-admin-key'] || ''), adminKey) ? 503 : 401).json({ error: keyOn ? 'no-accounts' : 'key' });
      return null;
    }
    if (!(await who(req, o.store))) {
      fails.hit(ip);
      res.status(401).json({ error: 'key' });
      return null;
    }
    return o.store;
  };

  // The page: an administrator account's name and password open a session of 12 hours
  router.post('/login', async (req, res) => {
    const ip = ipOf(req);
    if (!enabled || !admins.length) {
      res.status(404).json({ error: 'disabled' });
      return;
    }
    if (fails.blocked(ip)) {
      res.status(429).json({ error: 'busy' });
      return;
    }
    const o = await opened;
    if (!o.store) {
      res.status(503).json({ error: 'no-accounts' });
      return;
    }
    const name = typeof req.body?.username === 'string' ? req.body.username : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const e = (await o.store.list()).find((x) => nameNorm(x.username || x.key) === nameNorm(name));
    const rec = e ? await o.store.get(e.key) : null;
    if (!e || !rec || !isAdmin(rec) || !password || !(await passwordMatches(rec, password))) {
      fails.hit(ip);
      res.status(401).json({ error: 'login' });
      return;
    }
    const until = String(Date.now() + SESSION_MS);
    res.json({ username: rec.username, session: `${Buffer.from(e.key).toString('base64url')}.${until}.${await hmac(o.store, `admin:${e.key}:${rec.session}:${until}`)}` });
  });

  router.get('/test-access', async (req, res) => {
    const st = await guard(req, res);
    if (!st) return;
    res.json({ ok: true });
  });

  router.get('/accounts', async (req, res) => {
    const st = await guard(req, res);
    if (!st) return;
    const accounts = await Promise.all((await st.list()).map(async (e) => {
      const rec = await st.get(e.key);
      return {
        username: e.username, createdAt: e.createdAt, savedAt: e.savedAt,
        devices: (rec?.devices ?? []).map((d) => ({ name: d.name, lastSeen: d.lastSeen })),
        grants: (rec?.grants ?? []).reduce((sum, g) => sum + g.amount, 0),
        admin: admins.includes(nameNorm(e.username || e.key)),
      };
    }));
    accounts.sort((a, b) => a.username.localeCompare(b.username));
    res.json({ accounts, archived: await st.listArchived() });
  });

  router.post('/accounts/delete', async (req, res) => {
    const st = await guard(req, res);
    if (!st) return;
    const name = typeof req.body?.username === 'string' ? req.body.username : '';
    const e = (await st.list()).find((x) => x.username === name);
    if (!e) {
      res.status(404).json({ error: 'unknown' });
      return;
    }
    if (admins.includes(nameNorm(e.username || e.key))) {
      res.status(403).json({ error: 'admin' });
      return;
    }
    await st.archive(e.key, 'removed by the administrators');
    res.json({ ok: true });
  });

  // Money given to an account: kept on it until the player's game picks it up (at once if playing)
  router.post('/accounts/grant', async (req, res) => {
    const st = await guard(req, res);
    if (!st) return;
    const name = typeof req.body?.username === 'string' ? req.body.username : '';
    const amount = Math.round(Number(req.body?.amount) * 100) / 100;
    const note = typeof req.body?.note === 'string' ? req.body.note.replace(/[<>]/g, '').trim().slice(0, 80) : '';
    if (!Number.isFinite(amount) || amount <= 0 || amount > GRANT_MAX) {
      res.status(400).json({ error: 'amount' });
      return;
    }
    const e = (await st.list()).find((x) => x.username === name);
    const rec = e ? await st.get(e.key) : null;
    if (!e || !rec) {
      res.status(404).json({ error: 'unknown' });
      return;
    }
    const grants = [...(rec.grants ?? []), { id: randomBytes(6).toString('hex'), amount, note, at: Date.now() }].slice(-50);
    await st.put(e.key, { ...rec, grants });
    res.json({ ok: true, waiting: grants.length });
  });

  // ---- Pack Supporter ------------------------------------------------------
  /** The account of this name (as listed), or null. */
  const accountNamed = async (st: AccountStore, name: string) => {
    const e = (await st.list()).find((x) => x.username === name);
    const rec = e ? await st.get(e.key) : null;
    return e && rec ? { key: e.key, rec } : null;
  };
  const supporterOr503 = async (res: Response) => {
    const sv = await supporter;
    if (!sv) res.status(503).json({ error: 'no-supporter' });
    return sv;
  };

  router.get('/supporter', async (req, res) => {
    const st = await guard(req, res);
    if (!st) return;
    const sv = await supporterOr503(res);
    if (!sv) return;
    const now = Date.now();
    const names = new Map((await st.list()).map((e) => [e.key, e.username]));
    const codes = (await sv.store.listCodes()).map((c) => ({
      id: c.id, tail: c.tail, createdAt: c.createdAt, expiresAt: c.expiresAt, note: c.note, usedAt: c.usedAt ?? 0,
      usedBy: c.usedBy ? names.get(c.usedBy) ?? c.usedBy : '',
      state: c.revokedAt ? 'revoked' : c.usedAt ? 'used' : c.expiresAt && c.expiresAt <= now ? 'expired' : 'free',
    }));
    codes.sort((a, b) => b.createdAt - a.createdAt);
    const packs = (await sv.store.listPacks()).map((p) => ({
      username: names.get(p.key) ?? p.username, at: p.at, via: p.via, revokedAt: p.revokedAt ?? 0, reason: p.reason ?? '',
      credit: p.credit, bonusClaimed: p.bonusClaimed, gone: !names.has(p.key),
    }));
    packs.sort((a, b) => b.at - a.at);
    res.json({ codes, packs, log: await sv.store.recentLog(40), paymentUrl: Boolean(paymentUrlOf()) });
  });

  // New codes: shown in clear this once only (the server keeps their fingerprints)
  router.post('/supporter/codes', async (req, res) => {
    const st = await guard(req, res);
    if (!st) return;
    const sv = await supporterOr503(res);
    if (!sv) return;
    const count = Number(req.body?.count);
    const days = Number(req.body?.days);
    if (!Number.isFinite(count) || count < 1 || count > 50 || !Number.isFinite(days) || days < 0 || days > 3650) {
      res.status(400).json({ error: 'invalid' });
      return;
    }
    const note = typeof req.body?.note === 'string' ? req.body.note : '';
    res.json({ codes: await sv.generate(count, days, note) });
  });

  router.post('/supporter/codes/revoke', async (req, res) => {
    const st = await guard(req, res);
    if (!st) return;
    const sv = await supporterOr503(res);
    if (!sv) return;
    const id = typeof req.body?.id === 'string' ? req.body.id : '';
    res.status((await sv.revokeCode(id)) ? 200 : 404).json({ ok: true });
  });

  // The pack given by hand (no code), or taken back (refund, dispute)
  router.post('/supporter/packs/grant', async (req, res) => {
    const st = await guard(req, res);
    if (!st) return;
    const sv = await supporterOr503(res);
    if (!sv) return;
    const a = await accountNamed(st, typeof req.body?.username === 'string' ? req.body.username : '');
    if (!a) {
      res.status(404).json({ error: 'unknown' });
      return;
    }
    const ok = await sv.grant(a.key, a.rec, typeof req.body?.note === 'string' ? req.body.note : '');
    res.status(ok ? 200 : 409).json(ok ? { ok: true } : { error: 'already' });
  });

  router.post('/supporter/packs/revoke', async (req, res) => {
    const st = await guard(req, res);
    if (!st) return;
    const sv = await supporterOr503(res);
    if (!sv) return;
    const name = typeof req.body?.username === 'string' ? req.body.username : '';
    // (by the name on the pack: also for an account removed since)
    const key = (await st.list()).find((x) => x.username === name)?.key ?? (await sv.store.listPacks()).find((p) => p.username === name)?.key ?? '';
    const ok = key ? await sv.revokePack(key, typeof req.body?.reason === 'string' ? req.body.reason : '') : false;
    res.status(ok ? 200 : 404).json(ok ? { ok: true } : { error: 'unknown' });
  });

  // ---- Players' comments ---------------------------------------------------
  const commentsFor = async (req: Request, res: Response) => {
    if (!(await guard(req, res))) return null;
    const { store } = await comments;
    if (!store) res.status(503).json({ error: 'no-comments' });
    return store;
  };
  const idOf = (req: Request) => (typeof req.body?.id === 'string' ? req.body.id : '');
  router.get('/comments', async (req, res) => {
    const cs = await commentsFor(req, res);
    if (cs) res.json(await cs.list(COMMENTS_LISTED));
  });
  router.post('/comments/done', async (req, res) => {
    const cs = await commentsFor(req, res);
    if (!cs) return;
    const ok = await cs.setDone(idOf(req), req.body?.done !== false);
    res.status(ok ? 200 : 404).json(ok ? { ok: true } : { error: 'unknown' });
  });
  router.post('/comments/delete', async (req, res) => {
    const cs = await commentsFor(req, res);
    if (!cs) return;
    const ok = await cs.remove(idOf(req));
    res.status(ok ? 200 : 404).json(ok ? { ok: true } : { error: 'unknown' });
  });

  // ---- TENZA PILOT's experiences -------------------------------------------
  const experiencesFor = async (req: Request, res: Response) => {
    if (!(await guard(req, res))) return null;
    const { store } = await experiences;
    if (!store) res.status(503).json({ error: 'no-experiences' });
    return store;
  };
  router.get('/experiences', async (req, res) => {
    const xs = await experiencesFor(req, res);
    if (xs) res.json(await experienceReport(xs));
  });
  // (by pages: the page puts them together in one file for ai/learn)
  router.get('/experiences/export', async (req, res) => {
    const xs = await experiencesFor(req, res);
    if (!xs) return;
    const list = await xs.read(Math.max(0, Number(req.query.after) || 0), 200);
    res.json({ experiences: list, next: list.length === 200 ? list[199].id : null });
  });
  router.post('/experiences/clear', async (req, res) => {
    const xs = await experiencesFor(req, res);
    if (xs) res.json({ ok: true, erased: await xs.clear() });
  });

  // ---- TENZA AI CONTROL CENTER ----------------------------------------------
  router.get('/pilot', async (req, res) => {
    if (!(await guard(req, res))) return;
    try {
      res.json(await control((await experiences).store, nights));
    } catch (e) {
      console.error(`control centre: ${(e as Error).message}`);
      res.status(500).json({ error: 'server' });
    }
  });

  app.use('/api/admin', router);
  app.get('/admin/pilot', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.type('html').send(controlPage());
  });
  app.get('/admin', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.type('html').send(page(enabled, keyOn, admins.length > 0));
  });
}

function page(enabled: boolean, keyOn: boolean, accountsOn: boolean): string {
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>TENZA HOVER · Admin</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; font: 14px/1.5 system-ui, sans-serif; background: #070910; color: #e6f1ff; }
  main { max-width: 900px; margin: 0 auto; padding: 24px 16px; }
  h1 { font-size: 22px; margin: 0 0 4px; } h2 { font-size: 16px; margin: 28px 0 8px; }
  p.note { color: #9fb3c8; margin: 0 0 16px; }
  form { display: flex; gap: 8px; flex-wrap: wrap; }
  input { flex: 1; min-width: 200px; padding: 8px 10px; border-radius: 8px; border: 1px solid #2a3a50; background: #0e1522; color: inherit; }
  button { padding: 8px 12px; border-radius: 8px; border: 1px solid #22d3ee66; background: #22d3ee22; color: #cffafe; cursor: pointer; }
  button.del { border-color: #f43f5e66; background: #f43f5e22; color: #fecdd3; padding: 4px 8px; }
  table { width: 100%; border-collapse: collapse; } th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid #1c2738; vertical-align: top; }
  th { color: #9fb3c8; font-weight: 600; } .muted { color: #7b8ea5; } .err { color: #fda4af; }
  .wrap { overflow-x: auto; } .ok { color: #86efac; } .code { font-family: ui-monospace, Menlo, Consolas, monospace; letter-spacing: 0.5px; } td.code { white-space: nowrap; }
  .box { border: 1px solid #22d3ee55; border-radius: 12px; padding: 12px; background: #0b1322; margin: 10px 0; }
  .box p { margin: 4px 0 10px; } .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding: 6px 0; border-bottom: 1px solid #1c2738; }
  .row .code { font-size: 16px; flex: 1; min-width: 220px; } label { display: flex; flex-direction: column; gap: 4px; color: #9fb3c8; font-size: 12px; }
  label input { min-width: 0; } button { min-height: 40px; } button.del { min-height: 32px; }
  .comment { border: 1px solid #1c2738; border-left: 4px solid #22d3ee; border-radius: 10px; padding: 10px 12px; margin: 8px 0; background: #0b1322; }
  .comment.done { border-left-color: #2a3a50; opacity: .65; } .comment p { white-space: pre-wrap; overflow-wrap: anywhere; margin: 6px 0 10px; } .comment b { color: #cffafe; } .stars { color: #fbbf24; }
  select { padding: 8px 10px; border-radius: 8px; border: 1px solid #2a3a50; background: #0e1522; color: inherit; }
  details { margin-top: 12px; } summary { cursor: pointer; color: #9fb3c8; }
</style></head>
<body><main>
<h1>TENZA HOVER · Comptes</h1>
<p class="note">Liste des comptes en ligne. « Donner de l’argent » ajoute la somme au compte : le jeu du joueur la récupère dès qu’il est connecté (tout de suite s’il joue, sinon à sa prochaine connexion) et affiche « Cadeau de l’équipe TENZA ». Les mots de passe ne sont jamais affichés : ils sont enregistrés chiffrés et personne ne peut les relire. Un compte supprimé est mis de côté (pas effacé) et son joueur voit « Désolé, votre compte a été supprimé par les administrateurs ».</p>
${enabled ? `${accountsOn ? `<form id="fa"><input id="u" placeholder="Compte administrateur" autocomplete="username"><input id="pw" type="password" placeholder="Mot de passe" autocomplete="current-password"><button>Se connecter</button></form>` : ''}
${keyOn ? `<form id="f" style="margin-top:8px"><input id="k" type="password" placeholder="ou la clé administrateur (ADMIN_KEY)" autocomplete="off"><button>Afficher</button></form>` : ''}
<p id="who" class="muted"></p>
<p id="msg" class="err"></p>
<div id="out"></div>` : `<p class="err">Page administrateur désactivée : ajoutez un compte administrateur (ADMIN_ACCOUNTS) ou la variable ADMIN_KEY (12 caractères ou plus) dans Render › Environment, puis redéployez.</p>`}
</main>
<script>
(() => {
  const f = document.getElementById('f'), fa = document.getElementById('fa'); if (!f && !fa) return;
  const k = document.getElementById('k') || { value: '' }, msg = document.getElementById('msg'), out = document.getElementById('out'), whoEl = document.getElementById('who');
  let session = '';
  try { k.value = sessionStorage.getItem('tenzaAdminKey') || ''; session = sessionStorage.getItem('tenzaAdminSession') || ''; whoEl.textContent = sessionStorage.getItem('tenzaAdminWho') || ''; } catch {}
  const day = (t) => (t ? new Date(t).toLocaleString('fr-FR') : '—');
  const reason = (r) => r.startsWith('same name as ') ? 'doublon de ' + r.slice(13) : r === 'removed by the administrators' ? 'supprimé par un administrateur' : r;
  const cell = (tr, text, cls) => { const td = document.createElement('td'); td.textContent = text; if (cls) td.className = cls; tr.appendChild(td); return td; };
  const table = (heads) => { const t = document.createElement('table'); const tr = document.createElement('tr'); heads.forEach((h) => { const th = document.createElement('th'); th.textContent = h; tr.appendChild(th); }); t.appendChild(tr); return t; };
  const api = (path, body) => fetch('/api/admin' + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Admin-Key': k.value, 'X-Admin-Session': session }, body: body ? JSON.stringify(body) : undefined });
  async function load() {
    msg.textContent = '';
    const r = await api('/accounts');
    if (!r.ok) { msg.textContent = r.status === 401 ? (session ? 'Session terminée : reconnectez-vous.' : 'Clé incorrecte.') : r.status === 429 ? 'Trop d’essais : réessayez dans 15 minutes.' : r.status === 503 ? 'Les comptes en ligne sont désactivés sur ce serveur.' : 'Erreur ' + r.status; out.textContent = ''; return; }
    try { if (k.value) sessionStorage.setItem('tenzaAdminKey', k.value); } catch {}
    const j = await r.json();
    // (the Supporter Pack: off without the accounts' database)
    const rs = await api('/supporter');
    const sup = rs.ok ? await rs.json() : null;
    const packOf = (name) => (sup ? sup.packs.find((p) => p.username === name && !p.revokedAt && !p.gone) : null);
    const rc = await api('/comments');
    const com = rc.ok ? await rc.json() : null;
    out.textContent = '';
    commentsSection(com, rc.status);
    const h1 = document.createElement('h2'); h1.textContent = 'Comptes (' + j.accounts.length + ')'; out.appendChild(h1);
    const t = table(['Nom', 'Créé le', 'Dernière sauvegarde', 'Appareils', 'Cadeau en attente', 'Pack Supporter', '']);
    j.accounts.forEach((a) => {
      const tr = document.createElement('tr');
      cell(tr, a.admin ? a.username + ' ★ admin' : a.username); cell(tr, day(a.createdAt), 'muted'); cell(tr, day(a.savedAt), 'muted');
      cell(tr, a.devices.length ? a.devices.map((d) => d.name).join(', ') : '—', 'muted');
      cell(tr, a.grants ? a.grants.toLocaleString('fr-FR') + ' $' : '—', 'muted');
      const pk = packOf(a.username);
      cell(tr, pk ? '★ Supporter depuis le ' + day(pk.at) : '—', pk ? 'ok' : 'muted');
      const g = document.createElement('button'); g.textContent = 'Donner de l’argent';
      g.onclick = async () => {
        const v = prompt('Montant à donner à « ' + a.username + ' » (en $) :', '');
        if (v == null) return;
        const amount = Number(String(v).replace(/[\\s$]/g, '').replace(',', '.'));
        if (!(amount > 0)) { msg.textContent = 'Montant invalide.'; return; }
        const note = prompt('Message (facultatif) :', '') || '';
        if (!confirm('Donner ' + amount.toLocaleString('fr-FR') + ' $ à « ' + a.username + ' » ?')) return;
        const d = await api('/accounts/grant', { username: a.username, amount, note });
        msg.textContent = d.ok ? '' : 'Don impossible (' + d.status + ')';
        load();
      };
      const b = document.createElement('button'); b.className = 'del'; b.textContent = 'Supprimer';
      b.onclick = async () => { if (!confirm('Supprimer le compte « ' + a.username + ' » ? Son joueur ne pourra plus s’y connecter.')) return; const d = await api('/accounts/delete', { username: a.username }); if (!d.ok) msg.textContent = 'Suppression impossible (' + d.status + ')'; load(); };
      const actions = cell(tr, ''); actions.style.whiteSpace = 'nowrap'; actions.appendChild(g); if (!a.admin) { actions.appendChild(document.createTextNode(' ')); actions.appendChild(b); }
      if (sup && !pk) {
        const s = document.createElement('button'); s.textContent = 'Donner le pack';
        s.onclick = async () => {
          const note = prompt('Donner le Pack Supporter à « ' + a.username + ' » sans code. Raison (facultatif) :', '');
          if (note == null) return;
          const d = await api('/supporter/packs/grant', { username: a.username, note });
          msg.textContent = d.ok ? '' : d.status === 409 ? 'Ce compte a déjà le pack.' : 'Impossible (' + d.status + ')';
          load();
        };
        actions.appendChild(document.createTextNode(' ')); actions.appendChild(s);
      }
      t.appendChild(tr);
    });
    const w = document.createElement('div'); w.className = 'wrap'; w.appendChild(t); out.appendChild(w);
    supporterSection(sup, rs.status);
    const rx = await api('/experiences');
    experiencesSection(rx.ok ? await rx.json() : null, rx.status);
    const h2 = document.createElement('h2'); h2.textContent = 'Comptes supprimés (' + j.archived.length + ')'; out.appendChild(h2);
    const t2 = table(['Nom', 'Supprimé le', 'Raison']);
    j.archived.forEach((a) => { const tr = document.createElement('tr'); cell(tr, a.username); cell(tr, day(a.at), 'muted'); cell(tr, reason(a.reason), 'muted'); t2.appendChild(tr); });
    const w2 = document.createElement('div'); w2.className = 'wrap'; w2.appendChild(t2); out.appendChild(w2);
  }

  // ---- The players' comments (text only: never read as HTML) ----
  const KIND = { idea: '💡 Idée', bug: '🐞 Bug', love: '❤️ J’aime', other: '💬 Autre' };
  let filter = 'todo';
  function commentsSection(com, status) {
    const h = document.createElement('h2'); h.id = 'commentaires'; h.textContent = 'Commentaires des joueurs' + (com ? ' (' + com.todo + ' à lire sur ' + com.total + ')' : ''); out.appendChild(h);
    if (!com) { const e = document.createElement('p'); e.className = 'err'; e.textContent = status === 503 ? 'Les commentaires ont besoin de la base de données (DATABASE_URL dans Render › Environment).' : 'Commentaires indisponibles (' + status + ').'; out.appendChild(e); return; }
    const intro = document.createElement('p'); intro.className = 'note'; intro.textContent = 'Envoyés depuis le jeu (téléphone › Commentaires). Le nom est celui affiché par le jeu du joueur : il n’est pas vérifié.'; out.appendChild(intro);
    const sel = document.createElement('select'); sel.id = 'cf'; sel.setAttribute('aria-label', 'Filtrer les commentaires');
    [['todo', 'À lire'], ['all', 'Tous'], ['idea', 'Idées'], ['bug', 'Bugs'], ['love', 'J’aime'], ['other', 'Autres']].forEach((o) => { const x = document.createElement('option'); x.value = o[0]; x.textContent = o[1]; sel.appendChild(x); });
    sel.value = filter; out.appendChild(sel);
    const list = document.createElement('div'); list.id = 'comments'; out.appendChild(list);
    const draw = () => {
      list.textContent = '';
      const shown = com.comments.filter((c) => filter === 'all' || (filter === 'todo' ? !c.done : c.kind === filter));
      if (!shown.length) { const e = document.createElement('p'); e.className = 'muted'; e.textContent = filter === 'todo' && com.total ? 'Tout est lu.' : 'Aucun commentaire.'; list.appendChild(e); }
      shown.forEach((c) => {
        const d = document.createElement('div'); d.className = 'comment' + (c.done ? ' done' : '');
        const top = document.createElement('div');
        const who = document.createElement('b'); who.textContent = c.name || 'Invité'; top.appendChild(who);
        top.appendChild(document.createTextNode(' · ' + (KIND[c.kind] || c.kind) + ' '));
        if (c.stars) { const s = document.createElement('span'); s.className = 'stars'; s.textContent = '★'.repeat(c.stars) + '☆'.repeat(5 - c.stars); top.appendChild(s); }
        const meta = document.createElement('div'); meta.className = 'muted'; meta.textContent = day(c.at) + (c.version ? ' · version ' + c.version : '') + (c.lang ? ' · ' + c.lang.toUpperCase() : '');
        const p = document.createElement('p'); p.textContent = c.text;
        const b1 = document.createElement('button'); b1.textContent = c.done ? 'Remettre à lire' : 'Marquer comme lu';
        b1.onclick = async () => { const r = await api('/comments/done', { id: c.id, done: !c.done }); if (!r.ok) msg.textContent = 'Impossible (' + r.status + ')'; load(); };
        const b2 = document.createElement('button'); b2.className = 'del'; b2.textContent = 'Supprimer';
        b2.onclick = async () => { if (!confirm('Supprimer ce commentaire pour de bon ?')) return; const r = await api('/comments/delete', { id: c.id }); if (!r.ok) msg.textContent = 'Suppression impossible (' + r.status + ')'; load(); };
        d.appendChild(top); d.appendChild(meta); d.appendChild(p); d.appendChild(b1); d.appendChild(document.createTextNode(' ')); d.appendChild(b2);
        list.appendChild(d);
      });
    };
    sel.onchange = () => { filter = sel.value; draw(); };
    draw();
  }

  // ---- TENZA PILOT's experiences (from the players who agreed) ----
  const XK = { good: 'Bonne conduite (exemple)', avoided: 'Danger bien évité (exemple)', hit: 'Choc', fall: 'Chute', guard: 'Le garde-fou a freiné', takeover: 'Le joueur a repris la main', stuck: 'PNJ bloqué' };
  function experiencesSection(x, status) {
    const h = document.createElement('h2'); h.id = 'experiences'; h.textContent = 'TENZA PILOT : expériences' + (x ? ' (' + x.total + ')' : ''); out.appendChild(h); const cc = document.createElement('p'), ca = document.createElement('a'); ca.href = '/admin/pilot'; ca.textContent = 'Ouvrir TENZA AI CONTROL CENTER : est-ce que l’IA progresse ?'; ca.style.color = '#7cc4ff'; cc.appendChild(ca); out.appendChild(cc);
    const p = (text, cls) => { const e = document.createElement('p'); e.textContent = text; e.className = cls || 'note'; out.appendChild(e); return e; };
    if (!x) { p(status === 503 ? 'La collecte a besoin de la base de données (DATABASE_URL dans Render › Environment). Sans elle, rien n’est reçu.' : 'Expériences indisponibles (' + status + ').', 'err'); return; }
    p('Quelques secondes de conduite, envoyées seulement par les joueurs qui ont donné leur accord. Aucun nom, compte, lieu ni heure. Au plus ' + x.perKind + ' par sorte, effacées après ' + x.days + ' jours.');
    const t = table(['Ce qui s’est passé', 'Joueurs', 'TENZA Pilote', 'PNJ']);
    x.kinds.forEach((k) => { const tr = document.createElement('tr'); cell(tr, XK[k.kind] || k.kind); cell(tr, String(k.player)); cell(tr, String(k.pilot)); cell(tr, String(k.npc)); t.appendChild(tr); });
    const w = document.createElement('div'); w.className = 'wrap'; w.appendChild(t); out.appendChild(w);
    if (!x.total) { p('Rien reçu pour l’instant.', 'muted'); return; }
    p('Du ' + x.oldest + ' au ' + x.newest + ' · ' + (x.bytes / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' Mo', 'muted');
    const b1 = document.createElement('button'); b1.id = 'xp-get'; b1.textContent = 'Télécharger pour le laboratoire';
    b1.onclick = async () => {
      b1.disabled = true; const lines = []; let after = 0;
      try {
        while (after !== null) { const r = await api('/experiences/export?after=' + after); if (!r.ok) throw new Error(r.status); const j = await r.json(); j.experiences.forEach((e) => lines.push(JSON.stringify(e))); after = j.next; b1.textContent = lines.length + '…'; }
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([lines.join('\\n') + '\\n'], { type: 'application/x-ndjson' })); a.download = 'tenza-experiences.jsonl'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      } catch (e) { msg.textContent = 'Téléchargement impossible (' + e.message + ')'; }
      b1.disabled = false; b1.textContent = 'Télécharger pour le laboratoire';
    };
    const b2 = document.createElement('button'); b2.className = 'del'; b2.textContent = 'Tout effacer';
    b2.onclick = async () => { if (!confirm('Effacer pour de bon les ' + x.total + ' expériences ?')) return; const r = await api('/experiences/clear', {}); if (!r.ok) msg.textContent = 'Impossible (' + r.status + ')'; load(); };
    out.appendChild(b1); out.appendChild(document.createTextNode(' ')); out.appendChild(b2);
  }

  // ---- Pack Supporter: codes made here, shown once, then sent by hand ----
  let fresh = [];
  const copy = async (text, btn) => {
    try { await navigator.clipboard.writeText(text); } catch { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch {} ta.remove(); }
    const was = btn.textContent; btn.textContent = 'Copié ✓'; setTimeout(() => { btn.textContent = was; }, 1500);
  };
  const letter = (c) => 'Merci pour ton soutien à TENZA HOVER ! Voici ton code Pack Supporter : ' + c.code + '\\n'
    + 'Dans le jeu : connecte-toi à ton compte en ligne, puis Boutique › Pack Supporter › « J’ai déjà un code ».' + '\\n'
    + 'Le code ne sert qu’une seule fois.' + (c.expiresAt ? ' Il est valable jusqu’au ' + new Date(c.expiresAt).toLocaleDateString('fr-FR') + '.' : '');
  const STATE = { free: 'Libre', used: 'Utilisé', expired: 'Expiré', revoked: 'Révoqué' };
  const VIA = { code: 'code', admin: 'donné par un admin', stripe: 'paiement Stripe' };
  function supporterSection(sup, status) {
    const h = document.createElement('h2'); h.textContent = 'Pack Supporter'; out.appendChild(h);
    const sec = document.createElement('div'); out.appendChild(sec);
    const p = (text, cls) => { const e = document.createElement('p'); e.textContent = text; e.className = cls || 'note'; sec.appendChild(e); return e; };
    if (!sup) { p(status === 503 ? 'Le Pack Supporter a besoin des comptes en ligne (DATABASE_URL dans Render › Environment).' : 'Pack Supporter indisponible (' + status + ').', 'err'); return; }
    p('Générez un code, copiez-le, puis envoyez-le à la main à la personne qui a payé. Le code n’est montré qu’une seule fois : le serveur n’en garde qu’une empreinte et personne ne peut le relire. Un code ne sert qu’une fois et active le pack sur le compte en ligne de celui qui le tape.');
    p(sup.paymentUrl ? 'Lien de paiement : réglé (SUPPORTER_PACK_PAYMENT_URL).' : 'Lien de paiement : pas encore réglé. Ajoutez SUPPORTER_PACK_PAYMENT_URL dans Render › Environment. En attendant, le bouton « Acheter » du jeu affiche « Bientôt disponible ».', sup.paymentUrl ? 'ok' : 'err');
    // Generate
    const f = document.createElement('form');
    f.innerHTML = '<label>Nombre de codes<input id="sc-n" type="number" min="1" max="50" value="1" inputmode="numeric"></label>'
      + '<label>Valable (jours, 0 = sans limite)<input id="sc-d" type="number" min="0" max="3650" value="90" inputmode="numeric"></label>'
      + '<label style="flex:2">Note (facultatif, ex. « commande du 19 déc. »)<input id="sc-note" maxlength="80"></label>'
      + '<button style="align-self:flex-end">Générer</button>';
    f.onsubmit = async (e) => {
      e.preventDefault();
      const count = Number(document.getElementById('sc-n').value), days = Number(document.getElementById('sc-d').value), note = document.getElementById('sc-note').value;
      if (!(count >= 1 && count <= 50) || !(days >= 0 && days <= 3650)) { msg.textContent = 'De 1 à 50 codes, valables de 0 à 3650 jours.'; return; }
      const r = await api('/supporter/codes', { count, days, note });
      if (!r.ok) { msg.textContent = 'Génération impossible (' + r.status + ')'; return; }
      fresh = (await r.json()).codes.concat(fresh);
      load();
    };
    sec.appendChild(f);
    // The new codes (this page only: gone once hidden or reloaded)
    if (fresh.length) {
      const box = document.createElement('div'); box.className = 'box';
      const warn = document.createElement('p'); warn.className = 'err'; warn.textContent = 'Copiez ces codes maintenant : ils ne seront plus jamais affichés.'; box.appendChild(warn);
      fresh.forEach((c) => {
        const row = document.createElement('div'); row.className = 'row';
        const code = document.createElement('span'); code.className = 'code'; code.textContent = c.code; row.appendChild(code);
        const b1 = document.createElement('button'); b1.textContent = 'Copier le code'; b1.onclick = () => copy(c.code, b1); row.appendChild(b1);
        const b2 = document.createElement('button'); b2.textContent = 'Copier le message'; b2.onclick = () => copy(letter(c), b2); row.appendChild(b2);
        box.appendChild(row);
      });
      const all = document.createElement('button'); all.textContent = 'Copier tous les codes'; all.style.marginTop = '10px'; all.onclick = () => copy(fresh.map((c) => c.code).join('\\n'), all); box.appendChild(all);
      box.appendChild(document.createTextNode(' '));
      const hide = document.createElement('button'); hide.className = 'del'; hide.textContent = 'J’ai copié les codes : les masquer'; hide.onclick = () => { if (confirm('Masquer les codes ? Ils ne pourront plus être affichés.')) { fresh = []; load(); } }; box.appendChild(hide);
      sec.appendChild(box);
    }
    // Codes
    const hc = document.createElement('h2'); hc.textContent = 'Codes (' + sup.codes.length + ')'; sec.appendChild(hc);
    const tc = table(['Code', 'Créé le', 'Expire le', 'Note', 'État', 'Utilisé par', '']);
    sup.codes.forEach((c) => {
      const tr = document.createElement('tr');
      cell(tr, 'TENZA-••••-••••-' + c.tail, 'code'); cell(tr, day(c.createdAt), 'muted'); cell(tr, c.expiresAt ? day(c.expiresAt) : 'jamais', 'muted'); cell(tr, c.note || '—', 'muted');
      cell(tr, STATE[c.state] + (c.usedAt ? ' le ' + day(c.usedAt) : ''), c.state === 'free' ? 'ok' : 'muted'); cell(tr, c.usedBy || '—', 'muted');
      const act = cell(tr, '');
      if (c.state === 'free') {
        const b = document.createElement('button'); b.className = 'del'; b.textContent = 'Révoquer';
        b.onclick = async () => { if (!confirm('Révoquer le code TENZA-••••-••••-' + c.tail + ' ? Il ne pourra plus être utilisé.')) return; const d = await api('/supporter/codes/revoke', { id: c.id }); if (!d.ok) msg.textContent = 'Révocation impossible (' + d.status + ')'; load(); };
        act.appendChild(b);
      }
      tc.appendChild(tr);
    });
    const wc = document.createElement('div'); wc.className = 'wrap'; wc.appendChild(tc); sec.appendChild(wc);
    // Packs
    const hp = document.createElement('h2'); hp.textContent = 'Packs activés (' + sup.packs.filter((x) => !x.revokedAt).length + ')'; sec.appendChild(hp);
    const tp = table(['Compte', 'Activé le', 'Par', 'Bonus de personnalisation', 'État', '']);
    sup.packs.forEach((x) => {
      const tr = document.createElement('tr');
      cell(tr, x.username + (x.gone ? ' (compte supprimé)' : '')); cell(tr, day(x.at), 'muted'); cell(tr, VIA[x.via] || x.via, 'muted');
      cell(tr, x.bonusClaimed ? 'remis au jeu' : x.credit ? x.credit.toLocaleString('fr-FR') + ' $ en attente' : '—', 'muted');
      cell(tr, x.revokedAt ? 'Retiré le ' + day(x.revokedAt) + (x.reason ? ' (' + x.reason + ')' : '') : 'Actif', x.revokedAt ? 'muted' : 'ok');
      const act = cell(tr, '');
      if (!x.revokedAt) {
        const b = document.createElement('button'); b.className = 'del'; b.textContent = 'Retirer le pack';
        b.onclick = async () => {
          const why = prompt('Retirer le Pack Supporter de « ' + x.username + ' » (remboursement, contestation…) ? Ses objets se reverrouillent dans le jeu. Raison :', 'remboursement');
          if (why == null) return;
          const d = await api('/supporter/packs/revoke', { username: x.username, reason: why });
          if (!d.ok) msg.textContent = 'Impossible (' + d.status + ')';
          load();
        };
        act.appendChild(b);
      }
      tp.appendChild(tr);
    });
    const wp = document.createElement('div'); wp.className = 'wrap'; wp.appendChild(tp); sec.appendChild(wp);
    // Log (no names, no codes)
    const det = document.createElement('details'); const sum = document.createElement('summary'); sum.textContent = 'Journal (40 dernières actions, sans nom ni code)'; det.appendChild(sum);
    const tl = table(['Date', 'Action', 'Résultat', 'Compte (empreinte)']);
    sup.log.forEach((e) => { const tr = document.createElement('tr'); cell(tr, day(e.at), 'muted'); cell(tr, e.event); cell(tr, e.result); cell(tr, e.who, 'muted code'); tl.appendChild(tr); });
    const wl = document.createElement('div'); wl.className = 'wrap'; wl.appendChild(tl); det.appendChild(wl); sec.appendChild(det);
  }
  if (f) f.onsubmit = (e) => { e.preventDefault(); session = ''; load(); };
  if (fa) fa.onsubmit = async (e) => {
    e.preventDefault();
    msg.textContent = '';
    const r = await fetch('/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: document.getElementById('u').value, password: document.getElementById('pw').value }) });
    if (!r.ok) { msg.textContent = r.status === 429 ? 'Trop d’essais : réessayez dans 15 minutes.' : r.status === 503 ? 'Les comptes en ligne sont désactivés sur ce serveur.' : 'Nom ou mot de passe incorrect, ou ce compte n’est pas administrateur.'; return; }
    const j = await r.json();
    session = j.session; k.value = '';
    whoEl.textContent = 'Connecté : ' + j.username + ' (administrateur, 12 h)';
    try { sessionStorage.setItem('tenzaAdminSession', session); sessionStorage.setItem('tenzaAdminWho', whoEl.textContent); sessionStorage.removeItem('tenzaAdminKey'); } catch {}
    document.getElementById('pw').value = '';
    load();
  };
  if (k.value || session) load();
})();
</script>
</body></html>`;
}
