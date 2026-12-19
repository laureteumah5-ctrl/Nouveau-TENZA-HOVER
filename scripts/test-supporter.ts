// Pack Supporter TENZA (npm test) : le serveur avec de vraies requêtes HTTP,
// sur des comptes de test dans un dossier temporaire (jamais les vrais).
// Avec TEST_DATABASE_URL, les mêmes règles sont vérifiées sur Postgres.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { attachAccounts, FileStore } from '../server/accounts';
import { attachAdmin } from '../server/admin';
import {
  FileSupporterStore, SupporterService, attachSupporterConfig, attachSupporterPaidPage, makeSupporterCode, openPgSupporterStore, paymentUrlOf, supporterRoutes,
  type SupporterStore,
} from '../server/supporter';
import { SUPPORTER_BONUS, SUPPORTER_CODE_RE, looksLikeSupporterCode, normalizeSupporterCode } from '../src/data/supporter';

let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`  ✗ ${name}\n    ${(e as Error).message.split('\n').join('\n    ')}`);
  }
}

console.log('Pack Supporter');

// ---------------------------------------------------------------------------
// Format des codes
// ---------------------------------------------------------------------------
await test('codes : format TENZA-XXXX-XXXX-XXXX, tirés au hasard, saisie tolérante', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 300; i++) {
    const c = makeSupporterCode();
    assert.match(c, SUPPORTER_CODE_RE);
    seen.add(c);
  }
  assert.equal(seen.size, 300, 'jamais deux fois le même');
  // (codes d'exemple écrits en morceaux : le test « aucun code dans le dépôt » ne les prend pas)
  const ex = ['TENZA', 'AB12', 'CD34', 'EF56'].join('-');
  assert.equal(normalizeSupporterCode(` ${ex.toLowerCase()} `), ex);
  assert.equal(normalizeSupporterCode(ex.replace(/-/g, '')), ex);
  // (O → 0, I et L → 1 : l'alphabet n'a pas ces lettres)
  assert.equal(normalizeSupporterCode(['TENZA', 'OOOO', 'IIII', 'LLLL'].join('-')), ['TENZA', '0000', '1111', '1111'].join('-'));
  assert.equal(normalizeSupporterCode('TENZA-AB12-CD34'), null);
  assert.equal(normalizeSupporterCode('TENZA-UUUU-AAAA-BBBB'), null, 'U n’est pas dans l’alphabet');
  assert.equal(normalizeSupporterCode('NOEL2026'), null);
  assert.ok(looksLikeSupporterCode('tenza-ab12'));
  assert.ok(!looksLikeSupporterCode('NOËL'));
  assert.ok(!looksLikeSupporterCode('NEW-YEAR'));
});

// ---------------------------------------------------------------------------
// Serveur de test : comptes + pack + page admin, dans un dossier temporaire
// ---------------------------------------------------------------------------
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenza-sup-'));
const accounts = new FileStore(dir);
const store = new FileSupporterStore(dir);
const service = new SupporterService(store, 'test-env-secret-0123456789', 'test-db-secret');
const svc = Promise.resolve(service);
const app = express();
await attachAccounts(app, Promise.resolve({ store: accounts, why: 'file' }), [], (api) => supporterRoutes(api, svc));
const ADMIN = 'test-admin-key-123';
attachAdmin(app, Promise.resolve({ store: accounts }), ADMIN, [], svc);
// (une adresse d'exemple, pas un vrai lien de paiement)
attachSupporterConfig(app, svc, { SUPPORTER_PACK_PAYMENT_URL: 'https://pay.example.com/tenza-supporter' });
// Un faux Stripe : les sessions Checkout que l'API rendrait (aucune vraie clé, aucun appel réseau)
const fakeSessions: Record<string, { status: string; payment_status: string; amount_total: number; currency: string }> = {
  cs_test_paid0000000000000001: { status: 'complete', payment_status: 'paid', amount_total: 499, currency: 'cad' },
  cs_test_paid0000000000000002: { status: 'complete', payment_status: 'paid', amount_total: 499, currency: 'cad' },
  cs_test_open0000000000000001: { status: 'open', payment_status: 'unpaid', amount_total: 499, currency: 'cad' },
  cs_test_other000000000000001: { status: 'complete', payment_status: 'paid', amount_total: 2500, currency: 'cad' },
};
const stripeCalls: { url: string; auth: string }[] = [];
const fakeStripe = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = String(url);
  stripeCalls.push({ url: u, auth: String((init?.headers as Record<string, string>)?.Authorization ?? '') });
  const id = u.split('/').pop()!;
  if (id === 'cs_test_down0000000000000001') return new Response('{}', { status: 500 });
  const s = fakeSessions[id];
  return s ? new Response(JSON.stringify({ id, object: 'checkout.session', ...s }), { status: 200 }) : new Response('{"error":{}}', { status: 404 });
}) as typeof fetch;
const FAKE_KEY = ['sk', 'test', 'fakekeyfortests0000'].join('_');
attachSupporterPaidPage(app, svc, { STRIPE_SECRET_KEY: FAKE_KEY }, fakeStripe);
const noKeyApp = express();
attachSupporterPaidPage(noKeyApp, svc, {}, fakeStripe);
const server = http.createServer(app);
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

type Res = { status: number; json: Record<string, unknown> };
let ipN = 0;
const call = async (method: string, p: string, body?: unknown, headers: Record<string, string> = {}): Promise<Res> => {
  const r = await fetch(`${base}${p}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, json: (await r.json().catch(() => ({}))) as Record<string, unknown> };
};
/** Un joueur : son compte en ligne et son appareil (une adresse à lui, pour les limites d'essais). */
const player = async (name: string) => {
  const device = `device-${name}-0001`;
  const ip = `10.0.0.${++ipN}`;
  const reg = await call('POST', '/api/accounts/register', { username: name, password: 'secret1' }, { 'X-Tenza-Device': device, 'X-Forwarded-For': ip });
  assert.equal(reg.status, 201, `inscription de ${name}`);
  const h = { Authorization: `Bearer ${reg.json.token}`, 'X-Tenza-Device': device, 'X-Forwarded-For': ip };
  return {
    name,
    status: async () => (await call('GET', '/api/accounts/supporter/status', undefined, h)).json,
    redeem: (code: string) => call('POST', '/api/accounts/supporter/redeem', { code }, h),
    claim: async () => Number((await call('POST', '/api/accounts/supporter/claim', {}, h)).json.credit),
    del: () => call('POST', '/api/accounts/delete', {}, h),
  };
};
const admin = (method: string, p: string, body?: unknown) => call(method, `/api/admin${p}`, body, { 'X-Admin-Key': ADMIN });
const newCodes = async (count = 1, days = 30, note = '') => {
  const r = await admin('POST', '/supporter/codes', { count, days, note });
  assert.equal(r.status, 200);
  return (r.json.codes as { code: string; id: string }[]);
};

try {
  await test('page admin : générer des codes (montrés une seule fois, gardés en empreinte seulement)', async () => {
    const page = await fetch(`${base}/admin`).then((r) => r.text());
    assert.ok(page.includes('Pack Supporter') || page.includes('supporterSection'), 'section Pack Supporter sur la page');
    assert.ok(page.includes('Copier le message'));
    assert.equal((await call('POST', '/api/admin/supporter/codes', { count: 1, days: 1 })).status, 401, 'sans la clé : refusé');
    assert.equal((await admin('POST', '/supporter/codes', { count: 51, days: 1 })).status, 400);
    const codes = await newCodes(3, 30, 'commande test');
    assert.equal(codes.length, 3);
    for (const c of codes) assert.match(c.code, SUPPORTER_CODE_RE);
    await new Promise((r) => setTimeout(r, 400));
    const file = fs.readFileSync(path.join(dir, 'supporter.json'), 'utf8');
    for (const c of codes) assert.ok(!file.includes(c.code) && !file.includes(c.code.replace(/-/g, '')), 'le code en clair n’est jamais gardé');
    const list = await admin('GET', '/supporter');
    const listed = list.json.codes as { tail: string; state: string; note: string }[];
    assert.equal(listed.length, 3);
    assert.ok(listed.every((c) => c.state === 'free' && c.note === 'commande test'));
    assert.ok(!JSON.stringify(list.json).includes(codes[0].code), 'la liste ne montre jamais le code entier');
  });

  await test('achat simulé : le code active le pack sur le compte, le bonus est remis une seule fois', async () => {
    const lea = await player('LeaTest');
    assert.equal((await lea.status()).active, false);
    const [c] = await newCodes();
    const r = await lea.redeem(c.code.toLowerCase());
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const st = r.json.status as { active: boolean; credit: number };
    assert.equal(st.active, true);
    assert.equal(st.credit, SUPPORTER_BONUS);
    assert.equal(await lea.claim(), SUPPORTER_BONUS);
    assert.equal(await lea.claim(), 0, 'pas deux fois');
    const again = await lea.status();
    assert.equal(again.active, true);
    assert.equal(again.credit, 0);
  });

  await test('codes refusés : invalide, déjà utilisé, expiré, révoqué, pack déjà activé', async () => {
    const a = await player('AnaTest');
    const b = await player('BenTest');
    const [c1, c2] = await newCodes(2);
    assert.deepEqual([(await a.redeem('TENZA-1234')).status, (await a.redeem('TENZA-1234')).json.error], [404, 'invalid']);
    const unknown = await a.redeem(makeSupporterCode());
    assert.equal(unknown.json.error, 'invalid');
    assert.equal((await a.redeem(c1.code)).status, 200);
    const used = await b.redeem(c1.code);
    assert.deepEqual([used.status, used.json.error], [410, 'used']);
    const already = await a.redeem(c2.code);
    assert.deepEqual([already.status, already.json.error], [409, 'already']);
    assert.equal(((await admin('GET', '/supporter')).json.codes as { id: string; state: string }[]).find((x) => x.id === c2.id)?.state, 'free', 'le 2e code reste libre');
    // expiré (fait il y a 3 jours, valable 1 jour)
    const [old] = await service.generate(1, 1, '', Date.now() - 3 * 24 * 3600 * 1000);
    const exp = await b.redeem(old.code);
    assert.deepEqual([exp.status, exp.json.error], [410, 'expired']);
    // révoqué
    assert.equal((await admin('POST', '/supporter/codes/revoke', { id: c2.id })).status, 200);
    assert.equal((await b.redeem(c2.code)).json.error, 'invalid');
    assert.equal((await b.status()).active, false);
  });

  await test('essais rapides répétés : bloqués (429)', async () => {
    const z = await player('ZoeTest');
    const got: number[] = [];
    for (let i = 0; i < 9; i++) got.push((await z.redeem(makeSupporterCode())).status);
    assert.ok(got.slice(0, 6).every((s) => s === 404), got.join(','));
    assert.ok(got.slice(6).every((s) => s === 429), got.join(','));
  });

  await test('même code tapé au même instant par deux comptes : un seul l’obtient', async () => {
    const p1 = await player('Duo1Test');
    const p2 = await player('Duo2Test');
    const [c] = await newCodes();
    const rs = await Promise.all([p1.redeem(c.code), p2.redeem(c.code)]);
    assert.deepEqual(rs.map((r) => r.status).sort(), [200, 410]);
    const actives = [(await p1.status()).active, (await p2.status()).active].filter(Boolean);
    assert.equal(actives.length, 1);
  });

  await test('remboursement : pack retiré par l’admin, puis réactivé sans nouveau bonus', async () => {
    const m = await player('MiaTest');
    const [c1, c2] = await newCodes(2);
    await m.redeem(c1.code);
    assert.equal(await m.claim(), SUPPORTER_BONUS);
    assert.equal((await admin('POST', '/supporter/packs/revoke', { username: 'MiaTest', reason: 'remboursement' })).status, 200);
    const st = await m.status();
    assert.deepEqual([st.active, st.revoked, st.credit], [false, true, 0]);
    assert.equal(await m.claim(), 0);
    assert.equal((await m.redeem(c2.code)).status, 200, 'racheté : réactivé');
    assert.equal((await m.status()).active, true);
    assert.equal(await m.claim(), 0, 'le bonus a déjà été remis à ce compte');
  });

  await test('retiré avant d’avoir reçu le bonus : le bonus revient à la réactivation', async () => {
    const n = await player('NoaTest');
    const [c1, c2] = await newCodes(2);
    await n.redeem(c1.code);
    await admin('POST', '/supporter/packs/revoke', { username: 'NoaTest', reason: 'contestation' });
    assert.equal(await n.claim(), 0);
    await n.redeem(c2.code);
    assert.equal(await n.claim(), SUPPORTER_BONUS);
  });

  await test('donné par l’admin sans code ; compte supprimé puis refait sous le même nom : pas de pack', async () => {
    const g = await player('GusTest');
    assert.equal((await admin('POST', '/supporter/packs/grant', { username: 'GusTest', note: 'geste' })).status, 200);
    assert.equal((await admin('POST', '/supporter/packs/grant', { username: 'GusTest' })).status, 409);
    assert.equal((await g.status()).active, true);
    assert.equal((await g.del()).status, 200);
    await new Promise((r) => setTimeout(r, 5));
    const g2 = await player('GusTest');
    assert.equal((await g2.status()).active, false, 'le nouveau compte n’hérite pas du pack');
  });

  await test('les comptes ne changent pas : le pack est gardé à part', async () => {
    const k = await player('KimTest');
    const before = JSON.parse(JSON.stringify(await accounts.get('kimtest')));
    const [c] = await newCodes();
    await k.redeem(c.code);
    await k.claim();
    const after = JSON.parse(JSON.stringify(await accounts.get('kimtest')));
    assert.deepEqual(Object.keys(after).sort(), Object.keys(before).sort());
    assert.equal(after.save, before.save);
    assert.equal(after.hash, before.hash);
  });

  await test('journal minimal : ni nom, ni code', async () => {
    const log = (await admin('GET', '/supporter')).json.log as { who: string; event: string }[];
    assert.ok(log.length > 5);
    const text = JSON.stringify(log).toLowerCase();
    for (const n of ['leatest', 'anatest', 'mia', 'tenza-']) assert.ok(!text.includes(n), `pas de « ${n} » dans le journal`);
    assert.ok(log.every((e) => e.who === 'admin' || /^[0-9a-f]{10}$/.test(e.who)));
  });

  await test('lien de paiement : seulement depuis la variable du serveur (https)', async () => {
    const r = await call('GET', '/api/supporter/config');
    assert.equal(r.json.paymentUrl, 'https://pay.example.com/tenza-supporter');
    assert.equal(r.json.price, '4,99 $ CAD');
    assert.equal(paymentUrlOf({}), '');
    assert.equal(paymentUrlOf({ SUPPORTER_PACK_PAYMENT_URL: 'javascript:alert(1)' }), '');
    assert.equal(paymentUrlOf({ SUPPORTER_PACK_PAYMENT_URL: 'http://pay.example.com/x' }), '');
  });

  await test('après le paiement : le code apparaît seulement quand Stripe confirme que le pack est payé', async () => {
    const page = async (id: string) => {
      const r = await fetch(`${base}/supporter/merci?session_id=${id}`);
      const html = await r.text();
      return { status: r.status, html, code: html.match(/TENZA-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}/)?.[0] ?? null };
    };
    const paid = await page('cs_test_paid0000000000000001');
    assert.equal(paid.status, 200);
    assert.ok(paid.code && SUPPORTER_CODE_RE.test(paid.code), 'code montré');
    assert.equal(paid.html.match(/TENZA-[0-9A-Z]{4}-/g)?.length, 1);
    assert.equal(stripeCalls.at(-1)!.url, 'https://api.stripe.com/v1/checkout/sessions/cs_test_paid0000000000000001');
    assert.equal(stripeCalls.at(-1)!.auth, `Basic ${Buffer.from(`${FAKE_KEY}:`).toString('base64')}`);
    assert.equal((await page('cs_test_paid0000000000000001')).code, paid.code, 'page rechargée : le même code');
    assert.notEqual((await page('cs_test_paid0000000000000002')).code, paid.code, 'un autre achat : un autre code');
    // pas payé, autre montant, Stripe en panne, session inconnue ou adresse inventée : aucun code
    for (const id of ['cs_test_open0000000000000001', 'cs_test_other000000000000001', 'cs_test_down0000000000000001', 'cs_test_unknown00000000000001', 'abc', '']) {
      const r = await page(id);
      assert.equal(r.code, null, `pas de code pour « ${id} »`);
    }
    assert.ok((await page('cs_test_open0000000000000001')).html.includes('Recharger'));
    assert.equal((await page('cs_test_unknown00000000000001')).status, 404);
    // sans clé Stripe sur le serveur : jamais de code (l'équipe l'envoie à la main)
    const s2 = http.createServer(noKeyApp);
    await new Promise<void>((r) => s2.listen(0, '127.0.0.1', r));
    try {
      const html = await (await fetch(`http://127.0.0.1:${(s2.address() as { port: number }).port}/supporter/merci?session_id=cs_test_paid0000000000000001`)).text();
      assert.ok(!/TENZA-[0-9A-Z]{4}-/.test(html) && html.includes('envoyé par l’équipe'));
    } finally {
      s2.close();
    }
    // le code de l'achat active le pack, une seule fois ; la page le dit ensuite
    const buyer = await player('AcheteurTest');
    assert.equal((await buyer.redeem(paid.code!)).status, 200);
    assert.equal(await buyer.claim(), SUPPORTER_BONUS);
    assert.ok((await page('cs_test_paid0000000000000001')).html.includes('déjà été activé'));
    assert.equal((await (await player('AutreTest')).redeem(paid.code!)).json.error, 'used');
    await new Promise((r) => setTimeout(r, 400));
    assert.ok(!fs.readFileSync(path.join(dir, 'supporter.json'), 'utf8').includes(paid.code!), 'gardé en empreinte seulement');
    const listed = (await admin('GET', '/supporter')).json.codes as { note: string; tail: string }[];
    assert.ok(listed.some((c) => c.note === 'Paiement Stripe' && c.tail === paid.code!.slice(-4)));
  });

  await test('serveur sans comptes en ligne : le pack dit « désactivé »', async () => {
    const off = express();
    await attachAccounts(off, Promise.resolve({ store: null, why: 'test' }), [], (api) => supporterRoutes(api, Promise.resolve(null)));
    attachSupporterConfig(off, Promise.resolve(null), {});
    const s = http.createServer(off);
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    const b = `http://127.0.0.1:${(s.address() as { port: number }).port}`;
    try {
      assert.equal((await fetch(`${b}/api/accounts/supporter/status`)).status, 503);
      const cfg = await (await fetch(`${b}/api/supporter/config`)).json();
      assert.deepEqual([cfg.enabled, cfg.paymentUrl], [false, '']);
    } finally {
      s.close();
    }
  });

  await test('aucun secret dans le dépôt public (clés Stripe, secret de webhook, liens de paiement, codes)', () => {
    const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n')
      .filter((f) => f && /\.(ts|tsx|js|cjs|mjs|json|ya?ml|md|html|env|txt)$/.test(f) && !f.startsWith('public/') && fs.existsSync(f));
    // (motifs écrits en morceaux : ce fichier ne se trouve pas lui-même)
    const bad = [
      new RegExp(['sk', '(live|test)', '[A-Za-z0-9]{16,}'].join('_')),
      new RegExp(['rk', '(live|test)', '[A-Za-z0-9]{16,}'].join('_')),
      new RegExp(['whsec', '[A-Za-z0-9]{16,}'].join('_')),
      new RegExp(['buy', 'stripe', 'com/[A-Za-z0-9_]{6,}'].join('\\.')),
      /TENZA-(?!XXXX-XXXX-XXXX)[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}\b/,
    ];
    const hits: string[] = [];
    for (const f of files) {
      const text = fs.readFileSync(f, 'utf8');
      for (const re of bad) if (re.test(text)) hits.push(`${f} (${re.source.slice(0, 14)}…)`);
    }
    assert.deepEqual(hits, []);
    assert.ok(!fs.existsSync('.env') || execFileSync('git', ['ls-files', '.env'], { encoding: 'utf8' }).trim() === '', '.env jamais dans le dépôt');
  });

  // -------------------------------------------------------------------------
  // Postgres (avec TEST_DATABASE_URL seulement : une base de test vide)
  // -------------------------------------------------------------------------
  const pgUrl = process.env.TEST_DATABASE_URL;
  if (pgUrl) {
    await test('Postgres : code pris une seule fois, crédit remis une seule fois, pack retiré puis remis', async () => {
      const pg = await openPgSupporterStore(pgUrl);
      const s2 = new SupporterService(pg as SupporterStore, '', 'pg-db-secret');
      // (des comptes à part pour chaque passage : rien n'est effacé dans la base)
      const run = Date.now().toString(36);
      const [k1, k2] = [`pgtest-${run}`, `pgtest2-${run}`];
      const rec = { username: k1, hash: '', salt: '', session: 's', save: null, savedAt: 0, createdAt: 42 };
      const rec2 = { ...rec, username: k2 };
      const [a, b] = await s2.generate(2, 30, 'pg');
      const both = await Promise.all([s2.redeem(k1, rec, a.code), s2.redeem(k2, rec2, a.code)]);
      assert.equal(both.filter((r) => r.ok).length, 1, 'un seul');
      const winner = both[0].ok ? k1 : k2;
      const wrec = winner === k1 ? rec : rec2;
      const credits = await Promise.all([s2.claim(winner, wrec), s2.claim(winner, wrec), s2.claim(winner, wrec)]);
      assert.deepEqual(credits.sort((x, y) => y - x), [SUPPORTER_BONUS, 0, 0]);
      assert.equal((await s2.redeem(winner, wrec, b.code)).ok, false, 'déjà activé');
      assert.ok(await s2.revokePack(winner, 'test'));
      assert.equal((await s2.status(winner, wrec)).active, false);
      assert.ok((await s2.redeem(winner, wrec, b.code)).ok, 'réactivé');
      assert.equal(await s2.claim(winner, wrec), 0);
      const [e] = await s2.generate(1, 1, '', Date.now() - 3 * 86400000);
      const loser = winner === k1 ? k2 : k1;
      assert.deepEqual(await s2.redeem(loser, winner === k1 ? rec2 : rec, e.code), { ok: false, error: 'expired' });
      assert.ok(await s2.revokeCode((await s2.generate(1, 0, ''))[0].id));
      assert.ok((await pg.recentLog(5)).length > 0);
    });
    // (le pool de connexions ne doit pas garder le test ouvert)
    setTimeout(() => process.exit(failures.length ? 1 : 0), 1000).unref();
  }
} finally {
  server.close();
  // (les fichiers sont écrits peu après chaque changement : attendre la dernière écriture)
  await new Promise((r) => setTimeout(r, 400));
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
