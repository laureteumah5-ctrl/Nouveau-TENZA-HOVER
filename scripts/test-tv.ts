// The home TV: YouTube browser (server routes with a fake YouTube), the list
// that follows, the remote's buttons and the player's messages.
import { strict as assert } from 'node:assert';
import http from 'node:http';
import express from 'express';
import { attachYoutube, googleError, isoSeconds, tvVideoOf, unescapeHtml } from '../server/youtube';
import { tvDuration, tvPageOf } from '../src/systems/tvBrowse';
import { homeTvScreen, type TvCommand } from '../src/game/homeTvScreen';
import { playerInfo } from '../src/game/HomeTvScreenLayer';
import { tvRemote } from '../src/components/HomeTvRemote';
import { youtubeEmbedUrl } from '../src/systems/youtube';
import { TV_PICKS, TV_PICKS_ALL, searchPicks } from '../src/data/tvPicks';
import { homeTvSync, TV_SYNC_DRIFT } from '../src/game/homeTvSync';
import { homeShare } from '../src/game/homeShare';

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`✓ ${name}`);
}

const vid = (n: number) => `vid${String(n).padStart(8, '0')}`;

await test('TV : lecture des réponses de YouTube', () => {
  assert.equal(isoSeconds('PT3M7S'), 187);
  assert.equal(isoSeconds('PT1H2M3S'), 3723);
  assert.equal(isoSeconds('P1DT1S'), 86401);
  assert.equal(isoSeconds('nope'), 0);
  assert.equal(unescapeHtml('Rock &amp; Roll &#39;live&#39; &quot;x&quot; &#x263A;'), 'Rock & Roll \'live\' "x" ☺');
  assert.equal(unescapeHtml('&bogus; &#0;'), '&bogus; &#0;');
  const s = tvVideoOf({ id: { kind: 'youtube#video', videoId: vid(1) }, snippet: { title: 'A &amp; B', channelTitle: 'Chaîne' } });
  assert.deepEqual(s, { id: vid(1), title: 'A & B', channel: 'Chaîne', thumb: `https://i.ytimg.com/vi/${vid(1)}/mqdefault.jpg`, seconds: 0 });
  assert.equal(tvVideoOf({ id: vid(2), snippet: { title: 'x' }, contentDetails: { duration: 'PT10S' } })?.seconds, 10);
  assert.equal(tvVideoOf({ id: 'bad id!' }), null);
  assert.equal(tvVideoOf({ id: vid(3), snippet: { liveBroadcastContent: 'upcoming' } }), null);
  assert.equal(tvDuration(187), '3:07');
  assert.equal(tvDuration(3723), '1:02:03');
  assert.equal(tvDuration(0), '');
  const p = tvPageOf({ items: [{ id: vid(1), title: 't', channel: 'c', seconds: 5, thumb: 'https://evil.example/x.png' }, { id: '<script>' }], next: 'CAoQAA' });
  assert.equal(p.items.length, 1);
  assert.ok(p.items[0].thumb.startsWith('https://i.ytimg.com/'), 'miniature toujours de YouTube');
  assert.equal(p.next, 'CAoQAA');
  assert.equal(tvPageOf({ items: 'x', next: 'a b' }).next, '');
});

await test('TV : routes /api/tv (clé côté serveur, cache, quota, sans clé)', async () => {
  const calls: string[] = [];
  let mode: 'ok' | 'quota' = 'ok';
  const fake = async (url: string) => {
    calls.push(url);
    if (mode === 'quota') return { ok: false, status: 403, json: async () => ({ error: { errors: [{ reason: 'quotaExceeded' }] } }) };
    const u = new URL(url);
    if (u.pathname.endsWith('/search')) {
      return { ok: true, status: 200, json: async () => ({ items: [{ id: { videoId: vid(1) }, snippet: { title: `Résultat ${u.searchParams.get('q')}`, channelTitle: 'C' } }], nextPageToken: 'NEXT1' }) };
    }
    return { ok: true, status: 200, json: async () => ({ items: [{ id: vid(2), snippet: { title: 'Top', channelTitle: 'C' }, contentDetails: { duration: 'PT4M' } }] }) };
  };
  const app = express();
  attachYoutube(app, { YOUTUBE_API_KEY: 'test-key' }, fake);
  const off = express();
  attachYoutube(off, {}, fake);
  const listen = async (a: express.Express) => {
    const s = http.createServer(a);
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    return { s, base: `http://127.0.0.1:${(s.address() as { port: number }).port}` };
  };
  const on = await listen(app), no = await listen(off);
  try {
    let r = await fetch(`${on.base}/api/tv/search?q=chats&lang=fr`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('access-control-allow-origin'), '*');
    let j = await r.json() as { items: { title: string }[]; next: string };
    assert.equal(j.items[0].title, 'Résultat chats');
    assert.equal(j.next, 'NEXT1');
    const u = new URL(calls[0]);
    assert.equal(u.origin + u.pathname, 'https://www.googleapis.com/youtube/v3/search');
    assert.equal(u.searchParams.get('key'), 'test-key');
    assert.equal(u.searchParams.get('videoEmbeddable'), 'true');
    assert.equal(u.searchParams.get('type'), 'video');
    assert.ok(!JSON.stringify(j).includes('test-key'), 'la clé ne sort jamais');
    // kept: the same search does not ask YouTube again
    await fetch(`${on.base}/api/tv/search?q=Chats&lang=fr`);
    assert.equal(calls.length, 1);
    r = await fetch(`${on.base}/api/tv/popular?cat=music`);
    j = await r.json() as { items: { title: string }[]; next: string };
    assert.equal(j.items[0].title, 'Top');
    const pu = new URL(calls[1]);
    assert.equal(pu.searchParams.get('chart'), 'mostPopular');
    assert.equal(pu.searchParams.get('videoCategoryId'), '10');
    assert.equal((await fetch(`${on.base}/api/tv/popular?cat=nope`)).status, 400);
    assert.equal((await fetch(`${on.base}/api/tv/search?q=`)).status, 400);
    assert.equal((await fetch(`${on.base}/api/tv/search?q=x&page=a%20b`)).status, 400);
    mode = 'quota';
    r = await fetch(`${on.base}/api/tv/search?q=autre`);
    assert.equal(r.status, 429);
    assert.deepEqual(await r.json(), { error: 'quota' });
    // no key: off, YouTube never asked
    const before = calls.length;
    r = await fetch(`${no.base}/api/tv/search?q=chats`);
    assert.equal(r.status, 503);
    assert.deepEqual(await r.json(), { error: 'off' });
    assert.deepEqual(await (await fetch(`${no.base}/api/tv/status`)).json(), { on: false });
    assert.deepEqual(await (await fetch(`${on.base}/api/tv/status`)).json(), { on: true });
    assert.equal(calls.length, before);
  } finally {
    on.s.close();
    no.s.close();
  }
});

await test('TV : liste qui suit, télécommande, messages du lecteur', () => {
  const sent: TvCommand[] = [];
  const offCmd = homeTvScreen.onCommand((c) => sent.push(c));
  const list = [0, 1, 2].map((n) => ({ id: vid(n), start: 0, title: `V${n}` }));
  homeTvScreen.playFrom(list, 1);
  assert.equal(homeTvScreen.video?.id, vid(1));
  assert.ok(homeTvScreen.hasNext && homeTvScreen.hasPrev);
  tvRemote.next();
  assert.equal(homeTvScreen.video?.id, vid(2));
  assert.ok(!homeTvScreen.hasNext);
  assert.equal(tvRemote.next(), false);
  tvRemote.prev();
  assert.equal(homeTvScreen.video?.id, vid(1));
  // past 5 s, « previous » goes back to the start of this video
  homeTvScreen.setPlayer({ state: 1, time: 42, duration: 100, volume: 50 });
  tvRemote.prev();
  assert.deepEqual(sent.at(-1), { func: 'seekTo', args: [0, true] });
  assert.equal(homeTvScreen.video?.id, vid(1));
  // play / pause by the state
  homeTvScreen.setPlayer({ state: 1 });
  tvRemote.toggle();
  assert.equal(sent.at(-1)?.func, 'pauseVideo');
  assert.equal(homeTvScreen.player.state, 2);
  tvRemote.toggle();
  assert.equal(sent.at(-1)?.func, 'playVideo');
  // ±10 s, kept inside the video
  homeTvScreen.setPlayer({ time: 95, duration: 100 });
  tvRemote.seek(10);
  assert.deepEqual(sent.at(-1), { func: 'seekTo', args: [99, true] });
  homeTvScreen.setPlayer({ time: 3 });
  tvRemote.seek(-10);
  assert.deepEqual(sent.at(-1), { func: 'seekTo', args: [0, true] });
  // volume
  homeTvScreen.setPlayer({ volume: 95, muted: false });
  tvRemote.volume(10);
  assert.deepEqual(sent.at(-1), { func: 'setVolume', args: [100] });
  tvRemote.mute();
  assert.equal(sent.at(-1)?.func, 'mute');
  assert.ok(homeTvScreen.player.muted);
  tvRemote.volume(10);
  assert.ok(sent.slice(-2).some((c) => c.func === 'unMute'));
  // the video ends: the next one starts by itself
  homeTvScreen.playFrom(list, 0);
  homeTvScreen.setPlayer({ state: 1 });
  homeTvScreen.setPlayer({ state: 0 });
  assert.equal(homeTvScreen.video?.id, vid(1));
  // the player's messages
  assert.deepEqual(playerInfo('{"event":"infoDelivery","info":{"currentTime":12.5,"duration":200,"playerState":1,"volume":130,"muted":false}}'), { time: 12.5, duration: 200, state: 1, volume: 100, muted: false });
  assert.deepEqual(playerInfo({ event: 'onStateChange', info: 2 }), { state: 2 });
  assert.equal(playerInfo('not json'), null);
  assert.equal(playerInfo('{"event":"onReady"}'), null);
  // power off: no list left, no command sent to nothing
  tvRemote.power();
  assert.ok(!homeTvScreen.on && homeTvScreen.queue.length === 0 && !homeTvScreen.hasNext);
  const n = sent.length;
  tvRemote.toggle();
  assert.equal(sent.length, n);
  offCmd();
});

await test('TV : lecteur pilotable, avec ou sans compte YouTube', () => {
  const v = { id: vid(7), start: 30 };
  const plain = new URL(youtubeEmbedUrl(v));
  assert.equal(plain.origin, 'https://www.youtube-nocookie.com');
  assert.equal(plain.searchParams.get('enablejsapi'), null);
  const api = new URL(youtubeEmbedUrl(v, { api: true, origin: 'https://tenza-hover.onrender.com' }));
  assert.equal(api.searchParams.get('enablejsapi'), '1');
  assert.equal(api.searchParams.get('origin'), 'https://tenza-hover.onrender.com');
  assert.equal(api.searchParams.get('start'), '30');
  assert.equal(new URL(youtubeEmbedUrl(v, { account: true })).origin, 'https://www.youtube.com');
  assert.equal(homeTvScreen.account, false);
  let heard = 0;
  const off = homeTvScreen.onVideo(() => heard++);
  homeTvScreen.setAccount(true);
  assert.ok(homeTvScreen.account && heard === 1);
  homeTvScreen.setAccount(false);
  off();
});

await test('TV sans clé : la sélection TENZA (miniatures et vidéos), vérifiée par oEmbed', async () => {
  const ids = TV_PICKS_ALL.map((v) => v.id);
  assert.ok(ids.every((id) => /^[A-Za-z0-9_-]{11}$/.test(id)), 'identifiants valides');
  assert.equal(new Set(ids).size, ids.length, 'pas de doublon');
  assert.ok(TV_PICKS[''].length >= 12 && TV_PICKS.music.length >= 12 && TV_PICKS.films.length >= 6);
  assert.ok(TV_PICKS_ALL.every((v) => v.thumb === `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`));
  assert.deepEqual(searchPicks('STROMAE').map((v) => v.title), ['Alors on danse']);
  assert.ok(searchPicks('blender').length >= 6);
  assert.equal(searchPicks('   ').length, 0);
  const asked: string[] = [];
  const fake = async (url: string) => {
    asked.push(url);
    const id = new URL(new URL(url).searchParams.get('url') ?? 'https://x/').searchParams.get('v');
    if (id === 'kJQP7kiw5Fk') return { ok: true, status: 200, json: async () => ({ title: 'Luis Fonsi - Despacito ft. Daddy Yankee', author_name: 'LuisFonsiVEVO' }) };
    if (id === 'JGwWNGJdvx8') return { ok: false, status: 401, json: async () => null };
    if (id === 'OPf0YbXqDm0') throw new Error('network');
    return { ok: false, status: 404, json: async () => null };
  };
  const app = express();
  attachYoutube(app, {}, fake);
  const s = http.createServer(app);
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(s.address() as { port: number }).port}`;
  try {
    const j = await (await fetch(`${base}/api/tv/picks?cat=music`)).json() as { items: { id: string; title: string; channel: string }[]; picks: boolean };
    assert.equal(j.picks, true);
    assert.ok(asked.every((u) => u.startsWith('https://www.youtube.com/oembed?')));
    assert.ok(asked.every((u) => !u.includes('key=')), 'aucune clé');
    assert.deepEqual(j.items.map((v) => v.id), ['kJQP7kiw5Fk', 'OPf0YbXqDm0'], 'inexistante ou non intégrable : retirée ; YouTube injoignable : gardée');
    assert.equal(j.items[0].title, 'Luis Fonsi - Despacito ft. Daddy Yankee');
    const n = asked.length;
    await fetch(`${base}/api/tv/picks?cat=music`);
    assert.equal(asked.length, n + 1, 'vérifications gardées 24 h (seule celle restée sans réponse est redemandée)');
    const q = await (await fetch(`${base}/api/tv/picks?q=despacito`)).json() as { items: { id: string }[] };
    assert.deepEqual(q.items.map((v) => v.id), ['kJQP7kiw5Fk']);
    assert.equal((await fetch(`${base}/api/tv/picks?cat=nope`)).status, 400);
  } finally {
    s.close();
  }
});

await test('TV : la raison du refus de Google est dite (clé, API non activée, restrictions, quota)', () => {
  const g = (status: number, error: object) => googleError(status, { error });
  assert.equal(g(400, { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT', errors: [{ reason: 'badRequest' }], details: [{ reason: 'API_KEY_INVALID' }] }), 'key');
  assert.equal(g(403, { message: 'YouTube Data API v3 has not been used in project 1 before or it is disabled.', status: 'PERMISSION_DENIED', errors: [{ reason: 'accessNotConfigured' }], details: [{ reason: 'SERVICE_DISABLED' }] }), 'api');
  assert.equal(g(403, { message: 'Requests from referer <empty> are blocked.', status: 'PERMISSION_DENIED', errors: [{ reason: 'forbidden' }], details: [{ reason: 'API_KEY_HTTP_REFERRER_BLOCKED' }] }), 'restricted');
  assert.equal(g(403, { message: 'Requests to this API youtube method are blocked.', status: 'PERMISSION_DENIED', details: [{ reason: 'API_KEY_SERVICE_BLOCKED' }] }), 'restricted');
  assert.equal(g(403, { message: 'The request cannot be completed because you have exceeded your quota.', errors: [{ reason: 'quotaExceeded' }] }), 'quota');
  assert.equal(g(500, { message: 'Backend Error' }), 'down');
  assert.equal(googleError(502, null), 'down');
});

await test('télé vue ensemble : chez un autre joueur, sa vidéo, calée sur lui (±3 s), pause avec lui ; éteinte pour moi jusqu’à sa vidéo suivante', () => {
  homeTvScreen.setVideo(null);
  homeTvSync._reset();
  const sent: TvCommand[] = [];
  const offCmd = homeTvScreen.onCommand((c) => sent.push(c));
  const tok = homeTvScreen.watchToken;
  const A = 'dQw4w9WgXcQ', B = 'kJQP7kiw5Fk';
  const host = (tv: { id: string; time: number; playing: boolean } | null) => [{ id: 12, code: 'ABCD-EFGH', tv }, { id: 12, code: 'WXYZ-2345', tv: { id: B, time: 1, playing: true } }];
  // not at anyone's home: nothing
  homeTvSync.tick(host({ id: A, time: 40, playing: true }));
  assert.equal(homeTvScreen.video, null);
  // at Alice's home, unlocked: her video comes on, at her position, not framed by itself
  homeShare.setHere({ id: 12, code: 'ABCD-EFGH', name: 'Alice', locked: false, tv: true });
  homeTvSync.tick(host({ id: A, time: 40, playing: true }));
  assert.equal(homeTvScreen.video?.id, A);
  assert.equal(homeTvScreen.video?.start, 40);
  assert.equal(homeTvScreen.shared, 'Alice');
  assert.equal(homeTvScreen.watchToken, tok, 'not framed by itself');
  // the remote: no list of my own
  assert.equal(homeTvScreen.hasNext, false);
  // in step: within 3 s, nothing; past it, a jump to hers
  homeTvScreen.setPlayer({ state: 1, time: 41, duration: 200 });
  homeTvSync.tick(host({ id: A, time: 42, playing: true }));
  assert.deepEqual(sent, []);
  homeTvSync.tick(host({ id: A, time: 41 + TV_SYNC_DRIFT + 2, playing: true }));
  assert.deepEqual(sent.at(-1), { func: 'seekTo', args: [41 + TV_SYNC_DRIFT + 2, true] });
  // she pauses, plays again
  homeTvSync.tick(host({ id: A, time: 46, playing: false }));
  assert.equal(sent.at(-1)!.func, 'pauseVideo');
  homeTvSync.tick(host({ id: A, time: 46, playing: true }));
  assert.equal(sent.at(-1)!.func, 'playVideo');
  // R by the TV: framed
  homeTvSync.watch();
  homeTvSync.tick(host({ id: A, time: 46, playing: true }));
  assert.equal(homeTvScreen.watchToken, tok + 1);
  // I switch it off: off for me, even as she watches on…
  homeTvSync.stopWatching();
  homeTvSync.tick(host({ id: A, time: 50, playing: true }));
  assert.equal(homeTvScreen.video, null);
  // …till she picks another video
  homeTvSync.tick(host({ id: B, time: 0, playing: true }));
  assert.equal(homeTvScreen.video?.id, B);
  // her TV off: mine too; she locks her door: not for me any more
  homeTvSync.tick(host(null));
  assert.equal(homeTvScreen.video, null);
  homeTvSync.tick(host({ id: A, time: 5, playing: true }));
  assert.equal(homeTvScreen.video?.id, A);
  homeShare.setHere({ id: 12, code: 'ABCD-EFGH', name: 'Alice', locked: true, tv: true });
  homeTvSync.tick(host({ id: A, time: 6, playing: true }));
  assert.equal(homeTvScreen.video, null);
  // leaving with it on: off; my own TV is never touched
  homeShare.setHere({ id: 12, code: 'ABCD-EFGH', name: 'Alice', locked: false, tv: true });
  homeTvSync.tick(host({ id: A, time: 7, playing: true }));
  homeShare.setHere(null);
  homeTvSync.tick([]);
  assert.equal(homeTvScreen.video, null);
  homeTvScreen.playFrom([{ id: B, start: 0 }], 0);
  assert.equal(homeTvScreen.shared, null);
  homeTvSync.tick([]);
  assert.equal(homeTvScreen.video?.id, B, 'mine stays on');
  homeTvScreen.setVideo(null);
  offCmd();
});

await test('HoverHome › contrôles : sonnette notée (5 dernières), ordre du garage pris une fois', () => {
  let told = 0;
  const off = homeShare.subscribe(() => told++);
  for (let i = 0; i < 7; i++) homeShare.rang(`P${i}`, 1000 + i);
  assert.deepEqual(homeShare.bells.map((b) => b.name), ['P6', 'P5', 'P4', 'P3', 'P2']);
  assert.equal(told, 7);
  homeShare.orderGarage(true);
  assert.equal(homeShare.takeGarageOrder(), true);
  assert.equal(homeShare.takeGarageOrder(), null);
  homeShare.setMine(true, true);
  assert.ok(homeShare.atHome && homeShare.garageOpen);
  homeShare.setMine(true, true);
  assert.equal(told, 8, 'told on change only');
  homeShare.setMine(false, false);
  off();
});

console.log(`\n${passed} réussis`);
