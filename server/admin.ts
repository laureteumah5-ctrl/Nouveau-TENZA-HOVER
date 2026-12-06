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
import express, { type Express, type Request, type Response } from 'express';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { createHmac } from 'crypto';
import { Limiter, deviceHash, nameNorm, passwordMatches, type AccountRecord, type AccountStore } from './accounts';
import { adminList } from '../src/systems/admins';

const sha = (s: string) => createHash('sha256').update(s).digest();
/** The most money one gift can carry. */
export const GRANT_MAX = 1_000_000_000;

/** How long a session opened on the page with an administrator account lasts. */
const SESSION_MS = 12 * 3600 * 1000;

export function attachAdmin(app: Express, opened: Promise<{ store: AccountStore | null }>, adminKey = process.env.ADMIN_KEY ?? '', admins = adminList(process.env.ADMIN_ACCOUNTS)) {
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

  app.use('/api/admin', router);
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
    out.textContent = '';
    const h1 = document.createElement('h2'); h1.textContent = 'Comptes (' + j.accounts.length + ')'; out.appendChild(h1);
    const t = table(['Nom', 'Créé le', 'Dernière sauvegarde', 'Appareils', 'Cadeau en attente', '']);
    j.accounts.forEach((a) => {
      const tr = document.createElement('tr');
      cell(tr, a.admin ? a.username + ' ★ admin' : a.username); cell(tr, day(a.createdAt), 'muted'); cell(tr, day(a.savedAt), 'muted');
      cell(tr, a.devices.length ? a.devices.map((d) => d.name).join(', ') : '—', 'muted');
      cell(tr, a.grants ? a.grants.toLocaleString('fr-FR') + ' $' : '—', 'muted');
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
      t.appendChild(tr);
    });
    out.appendChild(t);
    const h2 = document.createElement('h2'); h2.textContent = 'Comptes supprimés (' + j.archived.length + ')'; out.appendChild(h2);
    const t2 = table(['Nom', 'Supprimé le', 'Raison']);
    j.archived.forEach((a) => { const tr = document.createElement('tr'); cell(tr, a.username); cell(tr, day(a.at), 'muted'); cell(tr, reason(a.reason), 'muted'); t2.appendChild(tr); });
    out.appendChild(t2);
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
