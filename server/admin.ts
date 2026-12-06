// Administrators' page (/admin): the list of the online accounts and taking
// one out. Never the passwords: they are kept hashed (scrypt) and cannot be
// read back by anyone. Open only with the ADMIN_KEY set on the server
// (Render › Environment, 12 characters or more); without it the page says
// it is off. An account taken out is archived (not erased) and its player
// is told so when they try to log in.
import express, { type Express, type Request, type Response } from 'express';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { Limiter, type AccountStore } from './accounts';

const sha = (s: string) => createHash('sha256').update(s).digest();
/** The most money one gift can carry. */
export const GRANT_MAX = 1_000_000_000;

export function attachAdmin(app: Express, opened: Promise<{ store: AccountStore | null }>, adminKey = process.env.ADMIN_KEY ?? '') {
  const enabled = adminKey.length >= 12;
  const fails = new Limiter(10, 15 * 60 * 1000); // wrong keys, per address
  const router = express.Router();
  router.use(express.json({ limit: '10kb' }));
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  /** The account store when the admin key is right, else null (answer sent). */
  const guard = async (req: Request, res: Response): Promise<AccountStore | null> => {
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    if (!enabled) {
      res.status(404).json({ error: 'disabled' });
      return null;
    }
    if (fails.blocked(ip)) {
      res.status(429).json({ error: 'busy' });
      return null;
    }
    if (!timingSafeEqual(sha(String(req.headers['x-admin-key'] || '')), sha(adminKey))) {
      fails.hit(ip);
      res.status(401).json({ error: 'key' });
      return null;
    }
    const o = await opened;
    if (!o.store) {
      res.status(503).json({ error: 'no-accounts' });
      return null;
    }
    return o.store;
  };

  router.get('/accounts', async (req, res) => {
    const st = await guard(req, res);
    if (!st) return;
    const accounts = await Promise.all((await st.list()).map(async (e) => {
      const rec = await st.get(e.key);
      return {
        username: e.username, createdAt: e.createdAt, savedAt: e.savedAt,
        devices: (rec?.devices ?? []).map((d) => ({ name: d.name, lastSeen: d.lastSeen })),
        grants: (rec?.grants ?? []).reduce((sum, g) => sum + g.amount, 0),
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
    res.type('html').send(page(enabled));
  });
}

function page(enabled: boolean): string {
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
${enabled ? `<form id="f"><input id="k" type="password" placeholder="Clé administrateur (ADMIN_KEY)" autocomplete="off"><button>Afficher</button></form>
<p id="msg" class="err"></p>
<div id="out"></div>` : `<p class="err">Page administrateur désactivée : ajoutez la variable ADMIN_KEY (12 caractères ou plus) dans Render › Environment, puis redéployez.</p>`}
</main>
<script>
(() => {
  const f = document.getElementById('f'); if (!f) return;
  const k = document.getElementById('k'), msg = document.getElementById('msg'), out = document.getElementById('out');
  try { k.value = sessionStorage.getItem('tenzaAdminKey') || ''; } catch {}
  const day = (t) => (t ? new Date(t).toLocaleString('fr-FR') : '—');
  const reason = (r) => r.startsWith('same name as ') ? 'doublon de ' + r.slice(13) : r === 'removed by the administrators' ? 'supprimé par un administrateur' : r;
  const cell = (tr, text, cls) => { const td = document.createElement('td'); td.textContent = text; if (cls) td.className = cls; tr.appendChild(td); return td; };
  const table = (heads) => { const t = document.createElement('table'); const tr = document.createElement('tr'); heads.forEach((h) => { const th = document.createElement('th'); th.textContent = h; tr.appendChild(th); }); t.appendChild(tr); return t; };
  const api = (path, body) => fetch('/api/admin' + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Admin-Key': k.value }, body: body ? JSON.stringify(body) : undefined });
  async function load() {
    msg.textContent = '';
    const r = await api('/accounts');
    if (!r.ok) { msg.textContent = r.status === 401 ? 'Clé incorrecte.' : r.status === 429 ? 'Trop d’essais : réessayez dans 15 minutes.' : r.status === 503 ? 'Les comptes en ligne sont désactivés sur ce serveur.' : 'Erreur ' + r.status; out.textContent = ''; return; }
    try { sessionStorage.setItem('tenzaAdminKey', k.value); } catch {}
    const j = await r.json();
    out.textContent = '';
    const h1 = document.createElement('h2'); h1.textContent = 'Comptes (' + j.accounts.length + ')'; out.appendChild(h1);
    const t = table(['Nom', 'Créé le', 'Dernière sauvegarde', 'Appareils', 'Cadeau en attente', '']);
    j.accounts.forEach((a) => {
      const tr = document.createElement('tr');
      cell(tr, a.username); cell(tr, day(a.createdAt), 'muted'); cell(tr, day(a.savedAt), 'muted');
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
      const actions = cell(tr, ''); actions.style.whiteSpace = 'nowrap'; actions.appendChild(g); actions.appendChild(document.createTextNode(' ')); actions.appendChild(b);
      t.appendChild(tr);
    });
    out.appendChild(t);
    const h2 = document.createElement('h2'); h2.textContent = 'Comptes supprimés (' + j.archived.length + ')'; out.appendChild(h2);
    const t2 = table(['Nom', 'Supprimé le', 'Raison']);
    j.archived.forEach((a) => { const tr = document.createElement('tr'); cell(tr, a.username); cell(tr, day(a.at), 'muted'); cell(tr, reason(a.reason), 'muted'); t2.appendChild(tr); });
    out.appendChild(t2);
  }
  f.onsubmit = (e) => { e.preventDefault(); load(); };
  if (k.value) load();
})();
</script>
</body></html>`;
}
