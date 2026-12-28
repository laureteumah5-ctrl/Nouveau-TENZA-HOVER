// TENZA AI CONTROL CENTER (/admin/pilot): is the pilot driving, how good is it,
// when does it learn next. For the administrators (the same login as /admin).
// Every number comes from what the trainings and the judge wrote themselves
// (ai/brain, built with the server; the nights' rounds on GitHub, read in
// public without a key) and from the experiences' storage. What cannot be read
// is said to be unknown: nothing is made up here.
import versions from '../ai/brain/versions.json';
import sessionsHere from '../ai/brain/sessions.json';
import journal from '../ai/brain/journal.json';
import type { Marks } from '../ai/learn/judge';
import { allowed, type Book, type Line } from '../ai/learn/book';
import type { Session } from '../ai/learn/sessions';
import { experienceReport, needsOf, type ExperienceStore } from './experiences';

export const REPO = 'laureteumah5-ctrl/Nouveau-TENZA-HOVER';
export const WORKFLOW = 'tenza-pilot.yml';
export const REPORTS = 'tenza-pilot-reports';
/** When the robot trains, UTC (the same as the workflow's cron: scripts/test-control-center.ts). */
export const ROUNDS = { hour: 2, every: 4, minute: 17 };

export interface Robot { known: boolean; active: boolean; running: boolean; last: { at: string; ok: boolean; url: string } | null; next: string | null }
interface Exam { trips: number; success: number; time: number; hits: number }
export interface Control {
  state: 'driving' | 'stopped'; stopped: { date: string; why: string } | null; version: number; since: string;
  /** The best known marks of the pilot that drives, and where they come from. */
  marks: (Exam & { over: number | null; speed: number | null; from: 'fresh' | 'exam'; date: string }) | null;
  /** How often the pilot that drives keeps each distance asked for; null: never measured. */
  distances: { kept: Record<string, number>; date: string } | null;
  versions: { id: number; date: string; note: string; out: string | null; normal: Exam; hard: Exam }[];
  sessions: Session[]; journal: Line[];
  experiences: { total: number; good: number; bad: number; newest: string; needs: Record<string, number> } | null;
  robot: Robot; nightsKnown: boolean; repo: string;
}

const HITS = ['hitVehicle', 'hitPerson'];
const examOf = (m: Pick<Marks, 'trips' | 'success' | 'time'> & { failures: object }): Exam => ({ trips: m.trips, success: m.success, time: m.time, hits: HITS.reduce((s, k) => s + ((m.failures as Record<string, number>)[k] ?? 0), 0) });

/** The next time the robot trains, after `now`. */
export function nextRound(now: number): string {
  const d = new Date(now), first = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), ROUNDS.hour, ROUNDS.minute), step = ROUNDS.every * 3600_000;
  return new Date(first + Math.max(0, Math.floor((now - first) / step) + 1) * step).toISOString();
}

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** What came from GitHub, if it is what the robot writes (sessions.ts). */
export function nightsFrom(d: unknown): Session[] {
  if (!Array.isArray(d)) return [];
  return (d as Session[]).slice(-400).filter((s) => s && typeof s.id === 'string' && !Number.isNaN(Date.parse(s.date)) && isNumber(s.minutes) && Array.isArray(s.steps) && s.steps.length > 0 && s.steps.length < 1000
    && s.steps.every((x) => x && isNumber(x.success) && isNumber(x.seconds)) && (s.judged === null || (typeof s.judged === 'object' && typeof s.judged.accepted === 'boolean' && typeof s.judged.tests === 'object' && s.judged.tests !== null)));
}

/** GitHub, asked at most every ten minutes whoever looks. */
export class Nights {
  private kept: { at: number; got: Promise<{ robot: Robot; sessions: Session[] | null }> } | null = null;
  constructor(private get: typeof fetch = (url, init) => fetch(url, init), private now = Date.now) {}
  read() {
    if (!this.kept || this.now() - this.kept.at > 600e3) this.kept = { at: this.now(), got: this.ask() };
    return this.kept.got;
  }
  private async json(url: string): Promise<{ status: number; body: unknown }> {
    try {
      const r = await this.get(url, { headers: { 'User-Agent': 'node', Accept: 'application/json' }, signal: AbortSignal.timeout(6000) });
      return { status: r.status, body: r.ok ? await r.json() : null };
    } catch {
      return { status: 0, body: null };
    }
  }
  private async ask() {
    const api = `https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}`;
    const [flow, runs, file] = await Promise.all([this.json(api), this.json(`${api}/runs?per_page=10`), this.json(`https://raw.githubusercontent.com/${REPO}/${REPORTS}/sessions.json`)]);
    const list = (runs.body as { workflow_runs?: { status: string; conclusion: string | null; run_started_at: string; html_url: string }[] } | null)?.workflow_runs;
    const active = (flow.body as { state?: string } | null)?.state === 'active', done = list?.find((r) => r.status === 'completed' && r.conclusion !== 'skipped' && r.conclusion !== 'cancelled');
    const known = Array.isArray(list) && flow.body !== null;
    const robot: Robot = {
      known, active: known && active, running: Boolean(list?.some((r) => r.status !== 'completed')),
      last: done ? { at: done.run_started_at, ok: done.conclusion === 'success', url: String(done.html_url).startsWith('https://github.com/') ? done.html_url : '' } : null,
      next: known && active ? nextRound(this.now()) : null,
    };
    // (404: no night has been written down yet)
    return { robot, sessions: file.status === 404 ? [] : file.body === null ? null : nightsFrom(file.body) };
  }
}

export async function control(store: ExperienceStore | null, nights: Nights, book = versions as unknown as Book, here = sessionsHere as unknown as Session[], lines = journal as unknown as Line[]): Promise<Control> {
  const night = await nights.read();
  const now = book.versions.find((v) => v.id === book.current)!;
  const ids = new Set(here.map((s) => s.id));
  const sessions = [...here, ...(night.sessions ?? []).filter((s) => !ids.has(s.id))].sort((a, b) => a.date.localeCompare(b.date));
  // The latest marks of the pilot that drives: it takes the exams again each time a candidate is judged
  let marks: Control['marks'] = null;
  const own = (now as { distances?: Record<string, { kept?: number }> }).distances;
  let distances: Control['distances'] = own ? { kept: Object.fromEntries(Object.entries(own).map(([k, m]) => [k, m.kept ?? 0])), date: now.date } : null;
  for (const s of sessions) {
    const t = s.trial ? undefined : s.judged?.tests.fresh, m = s.judged?.against === now.id ? t?.current : undefined;
    if (m) marks = { ...examOf(m), over: m.over ?? null, speed: m.speed ?? null, from: 'fresh', date: s.date };
    const d = !s.trial && s.judged?.against === now.id ? s.judged.distances : undefined;
    if (d && Object.values(d).every((x) => isNumber(x?.current))) distances = { kept: Object.fromEntries(Object.entries(d).map(([k, x]) => [k, x.current])), date: s.date };
  }
  const exams = (v: (typeof book.versions)[number]) => v.exams as { normal: { all: Marks }; hard: { all: Marks } };
  if (!marks) {
    const own = (now.tests as Record<string, { candidate: Marks }> | undefined)?.fresh?.candidate, m = own ?? exams(now).normal.all;
    marks = { ...examOf(m), over: m.over ?? null, speed: m.speed ?? null, from: own ? 'fresh' : 'exam', date: now.date };
  }
  let experiences: Control['experiences'] = null;
  if (store) {
    const r = await experienceReport(store), n = (k: { player: number; pilot: number; npc: number }) => k.player + k.pilot + k.npc;
    const good = r.kinds.filter((k) => k.kind === 'good' || k.kind === 'avoided').reduce((s, k) => s + n(k), 0);
    experiences = { total: r.total, good, bad: r.total - good, newest: r.newest, needs: r.total - good >= 20 ? (await needsOf(store)).needs : {} };
  }
  return {
    state: book.stopped ? 'stopped' : 'driving', stopped: book.stopped ?? null, version: now.id, since: now.date, marks, distances,
    versions: book.versions.filter((v) => allowed(v) && v.exams).map((v) => ({ id: v.id, date: v.date, note: v.note ?? '', out: v.withdrawn?.why ?? null, normal: examOf(exams(v).normal.all), hard: examOf(exams(v).hard.all) })),
    sessions, journal: lines, experiences, robot: night.robot, nightsKnown: night.sessions !== null, repo: REPO,
  };
}

export const controlPage = () => `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>TENZA AI CONTROL CENTER</title>
<style>
  :root { color-scheme: dark; --bg: #070910; --surface: #0b1322; --line: #1c2738; --text: #e6f1ff; --soft: #9fb3c8; --s1: #338ced; --s2: #e76624; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 15px/1.5 system-ui, sans-serif; background: var(--bg); color: var(--text); }
  main { max-width: 980px; margin: 0 auto; padding: 24px 16px 48px; }
  h1 { font-size: 20px; margin: 0; } h2 { font-size: 17px; margin: 36px 0 4px; } p { margin: 4px 0; }
  a { color: #7cc4ff; } .soft { color: var(--soft); } .top { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; align-items: baseline; }
  .state { display: flex; gap: 14px; align-items: flex-start; background: var(--surface); border: 1px solid var(--line); border-radius: 14px; padding: 18px; margin: 18px 0 12px; }
  .state b { font-size: 24px; line-height: 1.25; display: block; } .dot { width: 14px; height: 14px; border-radius: 50%; margin-top: 9px; flex: none; background: #0aac23; } .dot.off { background: #eb6263; }
  .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 10px; }
  .tile, .card { background: var(--surface); border: 1px solid var(--line); border-radius: 14px; padding: 14px; }
  .tile span { color: var(--soft); font-size: 13px; display: block; } .tile strong { font-size: 26px; font-weight: 650; display: block; line-height: 1.3; } .tile small { color: var(--soft); } .tile strong.w { font-size: 18px; line-height: 1.9; }
  .charts { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 400px), 1fr)); gap: 10px; margin-top: 10px; } .card h3 { font-size: 14px; margin: 0; }
  .chart { position: relative; margin-top: 8px; } svg { display: block; width: 100%; height: auto; } svg text { fill: var(--soft); font-size: 12px; font-family: inherit; } svg text.v { fill: var(--text); font-weight: 600; }
  .tip { position: absolute; pointer-events: none; background: #131f33; border: 1px solid #2a3a50; border-radius: 8px; padding: 6px 9px; font-size: 13px; white-space: nowrap; display: none; z-index: 2; }
  .key { display: inline-flex; align-items: center; gap: 6px; margin-right: 14px; color: var(--soft); font-size: 13px; } .key i { width: 14px; height: 3px; border-radius: 2px; }
  .wrap { overflow-x: auto; } table { width: 100%; border-collapse: collapse; margin-top: 6px; font-variant-numeric: tabular-nums; } th, td { text-align: left; padding: 7px 8px; border-bottom: 1px solid var(--line); vertical-align: top; } th { color: var(--soft); font-weight: 600; font-size: 13px; }
  select { font: inherit; padding: 8px 10px; border-radius: 8px; border: 1px solid #2a3a50; background: #0e1522; color: inherit; max-width: 100%; margin-top: 8px; } details { margin-top: 8px; } summary { cursor: pointer; color: var(--soft); font-size: 13px; min-height: 28px; }
  .err { color: #fda4af; }
</style></head>
<body><main>
<div class="top"><h1>TENZA AI CONTROL CENTER</h1><a href="/admin">Retour à la page admin</a></div>
<div id="out"><p class="soft">Chargement…</p></div>
</main>
<script>
(() => {
  const out = document.getElementById('out');
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const put = (to, ...l) => { l.forEach((x) => to.appendChild(x)); return to; };
  const NS = 'http://www.w3.org/2000/svg';
  const sv = (tag, at, text) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); if (text !== undefined) e.textContent = text; return e; };
  const num = (v, d = 0) => v.toLocaleString('fr-CA', { minimumFractionDigits: d, maximumFractionDigits: d });
  const pct = (v) => num(100 * v, 1) + ' %';
  const day = (t) => new Date(t.length === 10 ? t + 'T12:00:00Z' : t).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric' });
  const hour = (t) => new Date(t).toLocaleString('fr-CA', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  const TEST = { 'exam normal': 'Examen normal', 'exam hard': 'Examen difficile', 'exam normal, 60 a second': 'Examen normal, 60 images/s', 'exam hard, 60 a second': 'Examen difficile, 60 images/s', autopilot: 'En ville avec l’autopilote', fresh: 'Trajets nouveaux', distances: 'Distances de sécurité', 'standing people': 'Piétons immobiles sur la voie', together: 'Plusieurs IA ensemble', ice: 'Sur la glace', 'autopilot on ice': 'En ville sur la glace, avec l’autopilote', overtaking: 'Dépasser un véhicule lent', 'chosen speed': 'Vitesse choisie par le joueur' };
  const SKILL = { straight: 'ligne droite', curves: 'virages', tight: 'virages serrés', circuit: 'circuit', obstacles: 'obstacles', stops: 'feux et STOP', traffic: 'circulation', people: 'piétons', surprise: 'imprévus', weather: 'pluie et neige', slopes: 'côtes', city: 'ville' };

  // The judge writes in English (ai/learn/verdict.ts)
  const SAID = [[/chosen speed of (\\d+) km\\/h held ([\\d.]+ %) of the time only \\(([\\d.]+ %) wanted\\)/, 'vitesse choisie de $1 km/h tenue $2 du temps seulement ($3 demandés)'], [/([\\d.]+) km\\/h above the chosen speed of (\\d+) km\\/h/, '$1 km/h au-dessus de la vitesse choisie de $2 km/h'], [/more than 5 km\\/h over the limit on (\\d+) trips/, 'plus de 5 km/h au-dessus de la limite sur $1 trajets'], [/safety distance of (\\d+) m kept ([\\d.]+ %) of the time only \\(([\\d.]+ %) wanted\\)/, 'distance de sécurité de $1 m respectée $2 du temps seulement ($3 demandés)'], [/too slow: /, 'trop lent : '], [/goes past ([\\d.]+ %) of the slow vehicles only \\(([\\d.]+ %) wanted\\)/, 'dépasse $1 des véhicules lents seulement ($2 demandés)'], [/safety distance of (\\d+) m kept less often/, 'distance de sécurité de $1 m moins souvent respectée'], [/the safety distance is kept far more often/, 'la distance de sécurité est respectée bien plus souvent'], [/for as many new trips done/, 'pour autant de trajets nouveaux réussis'], [/exam normal, 60 a second/g, 'examen normal, 60 images/s'], [/exam hard, 60 a second/g, 'examen difficile, 60 images/s'], [/exam normal/g, 'examen normal'], [/exam hard/g, 'examen difficile'], [/^fresh/, 'trajets nouveaux'],
    [/vehicles or people touched \\(the current pilot: /, 'véhicules ou personnes touchés (le pilote actuel : '], [/not better than the current pilot by more than luck on (\\d+) new trips/, 'pas meilleur que le pilote actuel, au-delà de la chance, sur $1 trajets nouveaux'],
    [/more trips on ice succeed: /, 'plus de trajets réussis sur la glace : '], [/for as many new trips done/, 'pour autant de trajets nouveaux réussis'], [/more new trips succeed: /, 'plus de trajets nouveaux réussis : '], [/as many new trips succeed/, 'autant de trajets nouveaux réussis'], [/ and it rides better/, ' et il roule mieux'], [/new trips, /, 'trajets nouveaux, '], [/rides less well/, 'roule moins bien'], [/out of/, 'sur'],
    [/the guard brakes for it more often/, 'le garde-fou freine plus souvent pour lui'], [/over the speed limits more often/, 'plus souvent au-dessus des limites'], [/ of the time against /, ' du temps contre '], [/s stopped for nothing/, 's arrêté pour rien'], [/town/, 'ville'], [/reward/g, 'récompense'], [/trips lost/, 'trajets perdus'], [/ against /g, ' contre '], [/ lost/g, ' perdus'], [/ won/g, ' gagnés'], [/(\\d)\\.(\\d)/g, '$1,$2'], [/ ?: /g, ' : ']];
  const french = (t) => SAID.reduce((s, r) => s.replace(r[0], r[1]), t);

  const table = (heads, rows) => { const t = el('table'), h = el('tr'); heads.forEach((x) => h.appendChild(el('th', '', x))); t.appendChild(h); rows.forEach((r) => { const tr = el('tr'); r.forEach((c) => { const td = el('td'); if (c && c.nodeType) td.appendChild(c); else td.textContent = c; tr.appendChild(td); }); t.appendChild(tr); }); return put(el('div', 'wrap'), t); };
  const asTable = (heads, rows) => { const d = el('details'); d.appendChild(el('summary', '', 'Voir les chiffres')); d.appendChild(table(heads, rows)); return d; };

  /** Lines or columns, one axis. series: [{ name, color, values }], names: under each place. */
  function chart(o) {
    const W = 460, H = 220, L = 46, R = 58, T = 14, B = 28, n = o.names.length, box = el('div', 'chart');
    const all = o.series.flatMap((s) => s.values), top = o.max ?? Math.max(1, ...all), low = o.min ?? 0;
    const y = (v) => T + (H - T - B) * (1 - (v - low) / (top - low || 1)), band = (W - L - R) / (o.bars ? n : Math.max(1, n - 1)), x = (i) => (o.bars ? L + band * (i + 0.5) : n === 1 ? (L + W - R) / 2 : L + band * i);
    const g = sv('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': o.title });
    for (let k = 0; k <= 4; k++) { const v = low + ((top - low) * k) / 4; g.appendChild(sv('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: k || !o.bars ? '#1c2738' : '#3a4d66', 'stroke-width': 1 })); g.appendChild(sv('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, o.tick(v))); }
    const every = Math.max(1, Math.ceil(n / 5));
    o.names.forEach((t, i) => { if (i % every === 0 || (i === n - 1 && i % every > every / 2)) g.appendChild(sv('text', { x: x(i), y: H - 8, 'text-anchor': 'middle' }, t)); });
    const cross = sv('line', { y1: T, y2: H - B, stroke: '#9fb3c8', 'stroke-width': 1, visibility: 'hidden' }); if (!o.bars) g.appendChild(cross);
    const ends = [];
    o.series.forEach((s, k) => {
      if (o.bars) {
        const w = Math.min(24, band / o.series.length - 6);
        s.values.forEach((v, i) => { const h = y(low) - y(v), a = x(i) + (k - o.series.length / 2) * (w + 2) + 1; if (h > 0) { const r = Math.min(4, h); g.appendChild(sv('path', { fill: s.color, d: 'M' + a + ' ' + y(low) + 'V' + (y(v) + r) + 'q0 ' + -r + ' ' + r + ' ' + -r + 'h' + (w - 2 * r) + 'q' + r + ' 0 ' + r + ' ' + r + 'V' + y(low) + 'Z' })); } g.appendChild(sv('text', { class: 'v', x: a + w / 2, y: y(v) - 5, 'text-anchor': 'middle' }, o.show(v))); });
        return;
      }
      if (n > 1) g.appendChild(sv('path', { fill: 'none', stroke: s.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', d: s.values.map((v, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(v)).join('') }));
      s.values.forEach((v, i) => { if (n <= 8 || i === n - 1) g.appendChild(sv('circle', { cx: x(i), cy: y(v), r: 4.5, fill: s.color, stroke: '#0b1322', 'stroke-width': 2 })); });
      ends.push({ y: y(s.values[n - 1]) + 4, v: s.values[n - 1] });
    });
    // (two ends too close: one above the other)
    ends.sort((a, b) => a.y - b.y).forEach((e, i) => { if (i && e.y - ends[i - 1].y < 15) e.y = ends[i - 1].y + 15; g.appendChild(sv('text', { class: 'v', x: W - R + 9, y: e.y }, o.show(e.v))); });
    const tip = el('div', 'tip'); put(box, g, tip);
    const at = (e) => {
      const b = g.getBoundingClientRect(), px = ((e.clientX - b.left) / b.width) * W, i = Math.max(0, Math.min(n - 1, o.bars ? Math.floor((px - L) / band) : Math.round((px - L) / band)));
      cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
      tip.textContent = ''; tip.appendChild(el('div', 'soft', (o.at || '') + o.names[i]));
      o.series.forEach((s) => { const l = el('div'), c = el('span', 'key'), m = el('i'); m.style.background = s.color; c.appendChild(m); c.style.marginRight = '6px'; put(l, c, document.createTextNode((o.series.length > 1 ? s.name + ' : ' : '') + o.show(s.values[i]))); tip.appendChild(l); });
      tip.style.display = 'block'; const left = (x(i) / W) * b.width; tip.style.left = Math.max(0, Math.min(b.width - tip.offsetWidth, left + (left > b.width / 2 ? -tip.offsetWidth - 10 : 10))) + 'px'; tip.style.top = '8px';
    };
    g.addEventListener('pointermove', at); g.addEventListener('pointerdown', at);
    g.addEventListener('pointerleave', () => { tip.style.display = 'none'; cross.setAttribute('visibility', 'hidden'); });
    const card = el('div', 'card'); card.appendChild(el('h3', '', o.title)); if (o.note) card.appendChild(el('p', 'soft', o.note));
    if (o.series.length > 1) { const l = el('div'); o.series.forEach((s) => { const c = el('span', 'key'), m = el('i'); m.style.background = s.color; put(c, m, document.createTextNode(s.name)); l.appendChild(c); }); card.appendChild(l); }
    put(card, box, asTable([o.first, ...o.series.map((s) => s.name)], o.names.map((t, i) => [t, ...o.series.map((s) => o.show(s.values[i]))])));
    return card;
  }
  // (four even steps of whole percents under 100 %)
  const floor = (l) => { const gap = 100 * (1 - Math.min(...l)); return 1 - ([1, 2, 5, 10, 25].find((x) => 4 * x >= gap) * 4) / 100; };

  function draw(c) {
    out.textContent = '';
    const st = el('div', 'state'), words = el('div'), d = el('span', 'dot' + (c.state === 'stopped' ? ' off' : '')); put(st, d, words); out.appendChild(st);
    words.appendChild(el('b', '', c.state === 'stopped' ? 'L’IA est arrêtée' : 'L’IA conduit : version ' + c.version));
    words.appendChild(el('span', 'soft', c.state === 'stopped' ? 'Depuis le ' + day(c.stopped.date) + ' (' + c.stopped.why + '). L’autopilote et les PNJ habituels roulent à sa place.' : 'Elle conduit les PNJ proches et les joueurs qui ont TENZA Pilote. Dans le jeu depuis le ' + day(c.since) + '.'));

    const m = c.marks, tiles = el('div', 'tiles'), tile = (a, b, s) => { const t = el('div', 'tile'); put(t, el('span', '', a), el('strong', b.length > 9 ? 'w' : '', b), el('small', '', s)); tiles.appendChild(t); };
    const src = m.from === 'fresh' ? 'sur ' + num(m.trips) + ' trajets jamais vus' : 'sur ' + num(m.trips) + ' trajets d’examen';
    tile('Trajets réussis', pct(m.success), src);
    tile('Véhicules ou personnes touchés', num(m.hits), src);
    tile('Temps moyen pour arriver', num(m.time) + ' s', m.speed ? 'à ' + num(m.speed * 3.6) + ' km/h de moyenne' : 'en simulation');
    tile('Temps au-dessus de la limite', m.over === null ? 'pas encore mesuré' : pct(m.over), 'de vitesse affichée');
    const real = c.sessions.filter((s) => !s.trial), judged = real.filter((s) => s.judged), yes = judged.filter((s) => s.judged.accepted).length;
    tile('Séances d’entraînement', num(real.length), num(real.reduce((s, x) => s + x.minutes, 0)) + ' minutes en tout');
    tile('Expériences des joueurs', c.experiences ? num(c.experiences.total) : 'inconnu', c.experiences ? num(c.experiences.good) + ' bonnes conduites, ' + num(c.experiences.bad) + ' moments difficiles' : 'pas de base de données');
    tile('Dernière mise à jour', day(c.since), 'version ' + c.version);
    const r = c.robot; tile('Prochain entraînement', r.running ? 'en cours' : !r.known ? 'inconnu' : r.active ? hour(r.next) : 'en pause', !r.known ? 'GitHub ne répond pas' : r.last ? 'dernier passage : ' + (r.last.ok ? 'bien fini' : 'arrêté par une erreur') + ', ' + hour(r.last.at) : 'aucun passage encore');
    out.appendChild(tiles);
    if (!c.nightsKnown) out.appendChild(el('p', 'err', 'Les séances du robot n’ont pas pu être lues sur GitHub : elles manquent dans les chiffres ci-dessous.'));

    out.appendChild(el('h2', '', 'Est-ce que l’IA progresse ?'));
    out.appendChild(el('p', 'soft', 'Chaque version passe les deux mêmes examens avant d’entrer. Les notes sont celles du jour de son examen.'));
    const g = el('div', 'charts'), vs = c.versions, names = vs.map((v) => 'v' + v.id), ok = [...vs.map((v) => v.normal.success), ...vs.map((v) => v.hard.success)];
    g.appendChild(chart({ title: 'Trajets réussis, version par version', first: 'Version', names, min: floor(ok), max: 1, tick: (v) => num(100 * v) + ' %', show: pct, series: [{ name: 'Examen normal', color: 'var(--s1)', values: vs.map((v) => v.normal.success) }, { name: 'Examen difficile', color: 'var(--s2)', values: vs.map((v) => v.hard.success) }] }));
    const hits = vs.map((v) => v.normal.hits + v.hard.hits), most = Math.max(4, Math.ceil(Math.max(...hits) / 4) * 4);
    g.appendChild(chart({ title: 'Véhicules ou personnes touchés aux examens', first: 'Version', names, bars: true, max: most, tick: (v) => num(v), show: (v) => num(v), series: [{ name: 'Touchés', color: 'var(--s1)', values: hits }] }));
    out.appendChild(g);

    out.appendChild(el('h2', '', 'Respecte-t-elle la distance de sécurité ?'));
    if (!c.distances) out.appendChild(el('p', 'soft', 'Pas encore mesuré pour la version ' + c.version + '.'));
    else {
      const ks = Object.keys(c.distances.kept).sort((a, b) => parseFloat(a) - parseFloat(b)), b = el('div', 'charts');
      b.appendChild(chart({ title: 'Temps passé à la bonne distance, derrière quelqu’un', note: 'On lui demande 5, 10, 25, 40 puis 60 mètres. Version ' + c.version + ', mesurée le ' + day(c.distances.date) + '.', first: 'Distance demandée', names: ks, bars: true, max: 1, tick: (v) => num(100 * v) + ' %', show: (v) => num(100 * v) + ' %', series: [{ name: 'À la bonne distance', color: 'var(--s1)', values: ks.map((k) => c.distances.kept[k]) }] }));
      out.appendChild(b);
    }

    out.appendChild(el('h2', '', 'Comment se passe une séance ?'));
    const list = c.sessions.slice().reverse(), sel = el('select'); sel.setAttribute('aria-label', 'Séance'); const verdictOf = (s) => (s.trial ? 'essai du robot' : !s.judged ? 'pas passée devant le juge' : s.judged.accepted ? 'acceptée' : 'refusée');
    list.forEach((s, i) => { const o = el('option', '', hour(s.date) + ' · ' + s.minutes + ' min · ' + verdictOf(s)); o.value = i; sel.appendChild(o); });
    const one = el('div', 'charts'), about = el('p', 'soft');
    const show = () => {
      const s = list[sel.value]; one.textContent = '';
      about.textContent = (s.way === 'imitate' ? 'L’IA débutante copiait un bon conducteur.' : 'L’IA s’entraînait seule, avec des récompenses.') + (s.judged && !s.judged.accepted ? ' Le jeu a gardé son pilote.' : '');
      const at = s.steps.map((x) => num(x.seconds / 60) + ' min'), l = s.steps.map((x) => x.success);
      one.appendChild(chart({ title: 'Trajets réussis pendant la séance', first: 'Après', names: at, min: floor(l), max: 1, tick: (v) => num(100 * v) + ' %', show: pct, series: [{ name: 'Trajets réussis', color: 'var(--s1)', values: l }] }));
      if (s.steps.every((x) => typeof x.over === 'number')) { const v = s.steps.map((x) => x.over); one.appendChild(chart({ title: 'Temps passé au-dessus de la limite de vitesse', first: 'Après', names: at, max: [0.04, 0.08, 0.2, 0.4, 1].find((m) => m >= Math.max(...v)), tick: (x) => num(100 * x) + ' %', show: pct, series: [{ name: 'Au-dessus de la limite', color: 'var(--s1)', values: v }] })); }
      if (s.steps.every((x) => typeof x.gaps === 'number')) one.appendChild(chart({ title: 'Distance de sécurité respectée pendant la séance', first: 'Après', names: at, max: 1, tick: (x) => num(100 * x) + ' %', show: pct, series: [{ name: 'À la bonne distance', color: 'var(--s1)', values: s.steps.map((x) => x.gaps) }] }));
    };
    sel.onchange = show; if (list.length) { put(out, sel, about, one); show(); } else out.appendChild(el('p', 'soft', 'Aucune séance encore.'));

    out.appendChild(el('h2', '', 'Les examens des candidats'));
    out.appendChild(el('p', 'soft', 'Un candidat n’entre dans le jeu que s’il ne touche personne, s’il n’est moins bon nulle part, et s’il est vraiment meilleur que le pilote actuel.'));
    const js = list.filter((s) => s.judged);
    if (!js.length) out.appendChild(el('p', 'soft', 'Aucun candidat jugé encore.'));
    js.slice(0, 20).forEach((s) => {
      const j = s.judged, box = el('details', 'card'); box.style.marginTop = '8px'; const h = el('summary', '', (j.accepted ? '✓ Accepté' : '✕ Refusé') + (s.trial ? ' (essai du robot, sur peu de trajets)' : '') + ' · ' + hour(s.date)); h.style.color = 'var(--text)'; box.appendChild(h);
      const old = j.against === null ? 'Pilote actuel' : 'Version ' + j.against, hit = (x) => ((x.failures && x.failures.hitVehicle) || 0) + ((x.failures && x.failures.hitPerson) || 0);
      const rows = Object.entries(j.tests).map(([k, t]) => [(TEST[k] || k) + ' (' + num(t.candidate.trips) + ')', pct(t.candidate.success), pct(t.current.success), hit(t.candidate) + ' / ' + hit(t.current), t.candidate.speed ? pct(t.candidate.over) + ' / ' + pct(t.current.over) : '–']);
      if (j.town) rows.push(['PNJ en ville (' + j.town.minutes + ' min)', '–', '–', j.town.candidate + ' / ' + j.town.current, '–']);
      box.appendChild(table(['Test (nombre de trajets)', 'Candidat', old, 'Touchés (candidat / actuel)', 'Au-dessus de la limite'], rows)); if (j.distances) { const dt = table(['Distance demandée', 'Candidat : à la bonne distance', old], Object.entries(j.distances).map(([k, x]) => [k, pct(x.candidate), pct(x.current)])); dt.style.marginTop = '8px'; box.appendChild(dt); } const w = el('p', 'soft', 'Raison donnée par le juge : ' + french(j.why)); w.style.marginTop = '8px'; box.appendChild(w); out.appendChild(box);
    });

    const needs = c.experiences ? Object.entries(c.experiences.needs).filter((x) => x[1] > 1).sort((a, b) => b[1] - a[1]) : [];
    out.appendChild(el('h2', '', 'Ce que les joueurs lui apprennent'));
    out.appendChild(el('p', 'soft', !c.experiences ? 'Inconnu : ce serveur n’a pas de base de données.' : needs.length ? 'Elle s’entraînera davantage sur : ' + needs.map((x) => SKILL[x[0]] || x[0]).join(', ') + '.' : 'Pas encore assez de moments difficiles reçus pour choisir quoi travailler (il en faut 20 ; reçus : ' + c.experiences.bad + ').'));

    out.appendChild(el('h2', '', 'Revenir en arrière ou arrêter'));
    const p = el('p', 'soft', 'Sur GitHub, choisis « Run workflow », puis « retour », « arreter » ou « reprendre ». Une proposition s’ouvre ; le jeu change quand elle est fusionnée. '), a = el('a', '', 'Ouvrir les commandes sur GitHub'); a.href = 'https://github.com/' + c.repo + '/actions/workflows/tenza-pilot.yml'; a.target = '_blank'; a.rel = 'noopener'; p.appendChild(a); out.appendChild(p);
    const WHAT = { accepted: 'Accepté', refused: 'Refusé', chosen: 'Choisi malgré le refus', back: 'Retour en arrière', stopped: 'Arrêt', resumed: 'Reprise' };
    if (c.journal.length) out.appendChild(table(['Date', 'Décision', 'Version', 'Pourquoi'], c.journal.slice(-30).reverse().map((l) => [day(l.date), WHAT[l.what] || l.what, l.version === null ? '–' : 'v' + l.version, french(l.why)])));
  }

  let key = '', session = ''; try { key = sessionStorage.getItem('tenzaAdminKey') || ''; session = sessionStorage.getItem('tenzaAdminSession') || ''; } catch {}
  const say = (t) => { out.textContent = ''; const p = el('p', 'err', t + ' '), a = el('a', '', 'Ouvrir la page admin'); a.href = '/admin'; p.appendChild(a); out.appendChild(p); };
  if (!key && !session) { say('Connecte-toi d’abord sur la page admin, dans ce même onglet.'); return; }
  fetch('/api/admin/pilot', { headers: { 'X-Admin-Key': key, 'X-Admin-Session': session } }).then(async (r) => { if (r.ok) draw(await r.json()); else say(r.status === 401 ? 'Session terminée : reconnecte-toi.' : r.status === 429 ? 'Trop d’essais : réessaie dans 15 minutes.' : 'La page n’a pas pu se charger (erreur ' + r.status + ').'); }).catch(() => say('Le serveur ne répond pas.'));
})();
</script>
</body></html>`;
