// A window on the training lab: one trip in 3D, ridden by the pilot at any step of
// its training, by the reference driver or by hand, and the marks of the training.
// For the developer (npm run lab); not part of the published game.
// `python ai/train/watch.py` gives it the training's data and makes a page of it.
import * as THREE from 'three';
import { getGroundHeight } from '../../src/data/world';
import { ahead } from '../../src/ai/observation';
import { HOVERBOARD_MODELS } from '../../src/data/hoverboards';
import { DECISION, LabEnv, type Outcome } from './LabEnv';
import { network, type Drive, type PilotFile } from './network';
import { referenceDrive } from './reference';
import { AROUND, FOLLOW, ICE, KINDS, makeScenario, type Kind } from './scenarios';

const NAMES: Record<Kind, string> = {
  straight: 'Ligne droite', curves: 'Courbes', tight: 'Virages serrés', circuit: 'Circuit complexe', obstacles: 'Obstacles', stops: 'Feux et STOP',
  traffic: 'Circulation', people: 'Piétons', surprise: 'Imprévus', weather: 'Pluie et neige', slopes: 'Pentes', city: 'Vraie ville', follow: 'Distance de sécurité', around: 'Piétons immobiles sur la voie', together: 'Plusieurs IA ensemble', siren: 'Police pressée', plow: 'Déneigeuse', ice: 'Glace',
};
const ENDS: Record<Outcome, string> = {
  running: '', arrived: 'Arrivé', crash: 'Choc contre un obstacle', hitVehicle: 'Choc avec un véhicule', hitPerson: 'Piéton touché', fell: 'Chute',
  offTrack: 'Sorti de la voie', tooLong: 'Trop lent',
};
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const kindEl = $<HTMLSelectElement>('kind'), seedEl = $<HTMLInputElement>('seed'), hardEl = $<HTMLInputElement>('hard'), lookEl = $<HTMLSelectElement>('look');
const q = new URLSearchParams(location.search);
const ALL: readonly Kind[] = [...KINDS, FOLLOW, AROUND, ICE];
for (const k of ALL) kindEl.add(new Option(NAMES[k], k));
kindEl.value = q.get('kind') ?? 'people';
seedEl.value = q.get('seed') ?? '3';
hardEl.value = q.get('hard') ?? '0.7';
lookEl.value = q.get('view') ?? 'chase';

// --- Who drives ------------------------------------------------------------------------
interface Mark { trips: number; success: number; reward: number; time: number; failures: Record<string, number> }
interface Stage { step: 'start' | 'imitate' | 'improve'; run: number; label: string; moments: number; minutes: number; marks: Record<string, Mark>; file: string; version?: number; /** it learnt with the game's guard */ guard?: boolean }
/** The training of the moment (ai/train/live.py). */
interface Live { name: string; state: 'training' | 'judging' | 'accepted' | 'refused'; planned: number; done: number; updated: string; text: string }
interface Training { title: string; lead: string; note: string; reference: Record<string, Mark>; stages: Stage[]; live?: Live }

const keys = new Set<string>();
addEventListener('keydown', (e) => (keys.add(e.key), e.key.startsWith('Arrow') && e.target === document.body && who === 'keys' && e.preventDefault()));
addEventListener('keyup', (e) => keys.delete(e.key));
const byHand: Drive = () => ({ drive: (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0), steer: 0.6 * ((keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0)) });
const byRule: Drive = (e) => referenceDrive(e.sense());

let training: Training | null = null;
let who = q.get('pilot') ?? 'ref';
let drive: Drive = byRule;
const pilots = new Map<string, Drive>();

const box = $('view');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
box.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x061a2e);
scene.fog = new THREE.Fog(0x061a2e, 90, 260);
scene.add(new THREE.HemisphereLight(0xdbeafe, 0x1e3a5f, 2.4));
const sun = new THREE.DirectionalLight(0xffffff, 1.8);
sun.position.set(30, 60, 20);
scene.add(sun);
const camera = new THREE.PerspectiveCamera(58, 1, 0.5, 600);
function fit() {
  renderer.setSize(box.clientWidth, box.clientHeight, false);
  camera.aspect = box.clientWidth / Math.max(1, box.clientHeight);
  camera.updateProjectionMatrix();
}
new ResizeObserver(fit).observe(box);
fit();

const env = new LabEnv();
env.frames = 6;
let decor = new THREE.Group();
let actors: THREE.Mesh[] = [];
let lights: THREE.Mesh[] = [];
const mat = (color: number, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...o });
const GROUND = mat(0x0c2c4c), ROAD = mat(0x35506e, { side: THREE.DoubleSide }), LINE = new THREE.MeshBasicMaterial({ color: 0x8fd3ff, side: THREE.DoubleSide });
const board = new THREE.Group();
board.add(new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.09, 1.7), mat(0x0f172a, { emissive: 0xff5c8a, emissiveIntensity: 0.55 })));
// (the rider stands sideways, as on a skateboard)
const WHITE = mat(0xf1f5f9), DARK = mat(0x1e293b);
const limb = (r: number, h: number, m: THREE.Material, x: number, y: number, z: number, tilt = 0) => {
  const o = new THREE.Mesh(new THREE.CapsuleGeometry(r, h, 4, 10), m);
  o.position.set(x, y, z);
  o.rotation.x = tilt;
  board.add(o);
};
limb(0.085, 0.55, DARK, 0, 0.42, 0.24, -0.28);
limb(0.085, 0.55, DARK, 0, 0.42, -0.24, 0.28);
limb(0.18, 0.36, WHITE, 0, 1.06, 0);
limb(0.06, 0.4, WHITE, 0, 1.08, 0.32, -0.6);
limb(0.06, 0.4, WHITE, 0, 1.08, -0.32, 0.6);
limb(0.13, 0.05, mat(0xff5c8a), 0, 1.58, 0);
scene.add(board);
const preview = Array.from({ length: 8 }, () => {
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), new THREE.MeshBasicMaterial({ color: 0xfacc15 }));
  scene.add(m);
  return m;
});

/** A flat band along the track between two sideways offsets. */
function band(from: number, to: number, lift: number, m: THREE.Material): THREE.Mesh {
  const t = env.sc.track, pos: number[] = [], idx: number[] = [];
  for (let s = 0, i = 0; s <= t.length; s += 1, i++) {
    const p = t.at(s);
    for (const l of [from, to]) {
      const x = p.x - p.hz * l, z = p.z + p.hx * l;
      pos.push(x, getGroundHeight(x, z) + lift, z);
    }
    if (i > 0) idx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return new THREE.Mesh(g, m);
}

interface AnyCollider { kind: 0 | 1 | 2; top: number; tag: string; minX: number; maxX: number; minZ: number; maxZ: number; x: number; z: number; r: number; x1: number; z1: number; x2: number; z2: number }
function start() {
  const sc = makeScenario(kindEl.value as Kind, Math.max(0, Math.floor(+seedEl.value || 0)), +hardEl.value);
  env.reset(sc);
  scene.remove(decor);
  decor.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
  decor = new THREE.Group();
  const t = sc.track;
  if (sc.kind !== 'slopes') {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000, 40, 40), GROUND);
    g.rotation.x = -Math.PI / 2;
    g.position.set(t.at(0).x, -0.12, t.at(0).z); // (well below the road: no flicker)
    decor.add(g);
  }
  decor.add(band(-t.halfWidth, t.halfWidth, 0.02, ROAD), band(-0.06, 0.06, 0.04, LINE));
  // What stands around the way, in its real size (as the collisions have it)
  const near = (x: number, z: number) => {
    for (let s = 0; s < t.length; s += 20) if (Math.hypot(t.at(s).x - x, t.at(s).z - z) < 60) return true;
    return false;
  };
  const cols: Record<string, THREE.Material> = { building: mat(0x3b4a68), rail: mat(0x94a3b8), prop: mat(0xf97316), barrier: mat(0xef4444), pole: mat(0x64748b), tree: mat(0x16a34a), station: mat(0x0ea5e9) };
  for (const c of (sc.world as unknown as { all: AnyCollider[] }).all) {
    const cx = c.kind === 0 ? (c.minX + c.maxX) / 2 : c.kind === 1 ? c.x : (c.x1 + c.x2) / 2, cz = c.kind === 0 ? (c.minZ + c.maxZ) / 2 : c.kind === 1 ? c.z : (c.z1 + c.z2) / 2;
    if (!near(cx, cz)) continue;
    const y = getGroundHeight(cx, cz), h = Math.max(0.2, Math.min(c.top - y, c.tag === 'building' ? 14 : 6));
    let m: THREE.Mesh;
    if (c.kind === 0) m = new THREE.Mesh(new THREE.BoxGeometry(c.maxX - c.minX, h, c.maxZ - c.minZ), cols[c.tag]);
    else if (c.kind === 1) m = new THREE.Mesh(new THREE.CylinderGeometry(c.r, c.r, h, 14), cols[c.tag]);
    else {
      m = new THREE.Mesh(new THREE.BoxGeometry(c.r * 2, h, Math.hypot(c.x2 - c.x1, c.z2 - c.z1)), cols[c.tag]);
      m.rotation.y = Math.atan2(c.x2 - c.x1, c.z2 - c.z1);
    }
    m.position.set(cx, y + h / 2, cz);
    decor.add(m);
  }
  const flat = (s: number, w: number, d: number, color: number) => {
    const p = t.at(s), m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, d), new THREE.MeshBasicMaterial({ color }));
    m.position.set(p.x, getGroundHeight(p.x, p.z) + 0.05, p.z);
    m.rotation.y = Math.atan2(p.hx, p.hz);
    decor.add(m);
    return m;
  };
  lights = sc.stops.map((l) => flat(l.s, t.halfWidth * 2, 0.45, 0xef4444));
  flat(t.length, t.halfWidth * 2, 0.8, 0x22c55e);
  actors = env.actors.map((a) => {
    const walk = a.plan.type === 'walker', h = walk ? 1.7 : a.plan.type === 'car' ? 1.45 : 1.8;
    const m = new THREE.Mesh(new THREE.BoxGeometry(a.hw * 2, h, a.hl * 2), mat(walk ? 0xfde047 : a.plan.type === 'car' ? 0x3b82f6 : 0xa855f7));
    m.userData.h = h;
    decor.add(m);
    return m;
  });
  scene.add(decor);
  first = true;
}

$('again').onclick = start;
$('next').onclick = () => {
  seedEl.value = String(+seedEl.value + 1);
  start();
};
for (const e of [kindEl, seedEl, hardEl]) e.onchange = start;

const cam = new THREE.Vector3();
let over = 0, acc = 0, before = performance.now(), first = true, ready = false;
const kmh = (v: number) => `${Math.round(v * 3.6)} km/h`;
function frame(now: number) {
  requestAnimationFrame(frame);
  acc = Math.min(0.3, acc + (now - before) / 1000);
  before = now;
  if (!ready) return;
  while (acc >= DECISION && env.outcome === 'running') {
    acc -= DECISION;
    const a = drive(env);
    env.step(a.drive, a.steer);
  }
  const b = env.phys, t = env.sc.track, fx = Math.sin(b.heading), fz = Math.cos(b.heading);
  // (between two decisions the board goes on smoothly)
  const ease = first ? 1 : 0.35;
  board.position.lerp(cam.set(b.x, b.y, b.z), ease);
  board.rotation.set(-b.pitch, b.heading, -b.roll, 'YXZ');
  env.actors.forEach((a, i) => {
    actors[i].position.set(a.x, getGroundHeight(a.x, a.z) + actors[i].userData.h / 2, a.z);
    actors[i].rotation.y = a.heading;
  });
  env.stops.forEach((l, i) => (lights[i].material as THREE.MeshBasicMaterial).color.setHex(l.red ? 0xef4444 : 0x22c55e));
  preview.forEach((m, i) => {
    const p = t.at(env.s + ahead(i, b.forwardSpeed));
    m.position.set(p.x, getGroundHeight(p.x, p.z) + 0.25, p.z);
  });
  const top = lookEl.value === 'top', o = board.position;
  camera.position.lerp(top ? cam.set(o.x - fx * 2, o.y + 48, o.z - fz * 2) : cam.set(o.x - fx * 6.5, o.y + 3.1, o.z - fz * 6.5), first ? 1 : 0.12);
  camera.lookAt(o.x + fx * (top ? 0 : 5), o.y + 1, o.z + fz * (top ? 0 : 5));
  first = false;
  hud([
    [kmh(b.speed), `permis ${kmh(t.speedAt(env.s, env.params.steerRate))}`], [`${Math.min(100, Math.round((env.s / t.length) * 100))} %`, 'du trajet'],
    [HOVERBOARD_MODELS.find((m) => m.id === env.sc.board.id)!.name, `adhérence ${Math.min(100, Math.round((env.params.grip / 8) * 100))} %`],
  ]);
  if (env.outcome === 'running') over = 0;
  else if (!over) over = now;
  else if (now - over > 2600 && $<HTMLInputElement>('auto').checked && who !== 'keys') $('next').click();
  $('end').textContent = env.outcome === 'running' ? '' : ENDS[env.outcome] + (env.reds ? `, ${env.reds} feu ou STOP grillé` : '');
  renderer.render(scene, camera);
}
const hudEl = $('hud');
function hud(l: [string, string][]) {
  while (hudEl.children.length < l.length) hudEl.append(Object.assign(document.createElement('span'), { innerHTML: '<b></b><span></span>' }));
  l.forEach(([a, b], i) => {
    hudEl.children[i].children[0].textContent = a;
    hudEl.children[i].children[1].textContent = b;
  });
}

// --- The training: its steps, its curve, its marks -----------------------------------------
const pct = (v: number) => `${(100 * v).toLocaleString('fr', { maximumFractionDigits: 1 })} %`;
const when = (m: number) => (m < 1 ? `${Math.round(m * 60)} s` : `${m.toLocaleString('fr', { maximumFractionDigits: 1 })} min`);
const name = (s: Stage) => (s.step === 'start' ? 'Avant' : `${s.version ? `Version ${s.version} retenue` : s.label}, ${when(s.minutes)}`);
/** People and vehicles hit, out of all the trips. */
const hits = (m: Record<string, Mark>) => (m.all.failures.hitPerson ?? 0) + (m.all.failures.hitVehicle ?? 0);
const el = (tag: string, text: string) => Object.assign(document.createElement(tag), { textContent: text });

async function choose(id: string) {
  who = id;
  const s = training?.stages.find((x) => x.file === id);
  if (!s) drive = id === 'keys' ? byHand : byRule;
  else {
    if (!pilots.has(id)) pilots.set(id, network((await (await fetch(id)).json()) as PilotFile));
    if (who !== id) return; // (another one was chosen meanwhile)
    drive = pilots.get(id)!;
  }
  env.guarded = Boolean(s?.guard);
  document.querySelectorAll<HTMLElement>('#stages button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === id)));
  marks(s ? s.marks : id === 'ref' ? training?.reference : undefined, s ? name(s) : 'conducteur de référence');
  chart();
  start();
}
function marks(m: Record<string, Mark> | undefined, name: string) {
  if (!m) return;
  $('kindsTitle').textContent = `Réussite par situation : ${name}`;
  $('kinds').replaceChildren(...ALL.filter((k) => m[k]).map((k) => {
    const row = el('div', ''), bar = document.createElement('i'), fill = document.createElement('span');
    fill.style.width = `${100 * m[k].success}%`;
    bar.append(fill);
    row.append(el('span', NAMES[k]), bar, el('em', pct(m[k].success)));
    return row;
  }));
}
const svgs = ['chart', 'hits'].map((id) => document.getElementById(id) as unknown as SVGSVGElement);
function chart() {
  if (!training?.stages.length) return;
  const st = training.stages, ref = training.reference;
  const most = Math.max(4, ...st.map((s) => (s.step === 'start' || s.minutes < 4 ? 0 : hits(s.marks)))), top = Math.ceil(most / 4) * 4;
  draw(svgs[0], (s) => s.marks.all.success, 1, [0, 0.25, 0.5, 0.75, 1], (v) => `${v * 100} %`, ref.all.success, `Conducteur de référence ${pct(ref.all.success)}`);
  // (the first minutes, where it hits everything, would crush the rest)
  draw(svgs[1], (s) => hits(s.marks), top, [0, top / 4, top / 2, (3 * top) / 4, top], String, hits(ref), '');
  $('hitsRef').textContent = `Conducteur de référence : ${hits(ref)}.${training.live ? '' : ' Les premières minutes, bien plus hautes, ne sont pas montrées.'}`;
  $('trips').textContent = String(st[st.length - 1].marks.all.trips);
  $('tip').textContent = say(st.find((s) => s.file === who));
}
const say = (s: Stage | undefined) => (s ? `${name(s)} : ${pct(s.marks.all.success)} de réussite, ${hits(s.marks)} piétons ou véhicules touchés` : '');
function draw(svg: SVGSVGElement, value: (s: Stage) => number, top: number, ticks: number[], label: (v: number) => string, ref: number, refLabel: string) {
  const all = training!.stages, W = svg.clientWidth || 600, H = svg.clientHeight || 300, L = 46, R = W - 16, T = 24, B = H - 34;
  const last = Math.max(1, ...all.map((s) => s.minutes));
  const x = (m: number) => L + (m / last) * (R - L), y = (v: number) => B - (v / top) * (B - T);
  // (starts where the values come down for good into the picture)
  const st = all.slice(all.reduce((n, s, i) => (value(s) > top ? i + 1 : n), 0));
  const every = [1, 2, 5, 10, 20, 30, 60].find((e) => last / e <= 6) ?? 120;
  let g = '';
  for (const v of ticks) g += `<line x1="${L}" x2="${R}" y1="${y(v)}" y2="${y(v)}" stroke="#2b5078"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${label(v)}</text>`;
  for (let m = 0; m <= last; m += every) g += `<text x="${x(m)}" y="${H - 10}" text-anchor="${m ? 'middle' : 'start'}">${m} min</text>`;
  g += `<line x1="${L}" x2="${R}" y1="${y(ref)}" y2="${y(ref)}" stroke="#fff" stroke-dasharray="6 5" stroke-width="1.5"/><text x="${L + 6}" y="${y(ref) - 8}">${refLabel}</text>`;
  // The imitation, then each run from its end: the last one counts, the others stay behind it
  const runs = [...new Set(st.map((s) => s.run))], base = st.filter((s) => s.run === 0), main = runs[runs.length - 1];
  for (const r of [...runs.filter((r) => r !== 0 && r !== main), 0, ...(main ? [main] : [])]) {
    const l = st.filter((s) => s.run === r), pts = r ? [base[base.length - 1], ...l] : l, color = r === 0 || r === main ? '#8fd3ff' : '#7f9bb8';
    g += `<polyline points="${pts.map((s) => `${x(s.minutes)},${y(value(s))}`).join(' ')}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>`;
    for (const s of l) {
      const on = s.file === who;
      g += `<circle cx="${x(s.minutes)}" cy="${y(value(s))}" r="${on ? 7 : 4}" fill="${on ? '#ff5c8a' : color}" stroke="#0a2540" stroke-width="2"/>`;
    }
  }
  svg.innerHTML = g;
  const near = (e: PointerEvent | MouseEvent) => {
    const r = svg.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    const d = (s: Stage) => Math.hypot(x(s.minutes) - px, y(value(s)) - py);
    return st.reduce((a, b) => (d(b) < d(a) ? b : a));
  };
  svg.onpointermove = (e) => ($('tip').textContent = say(near(e)));
  svg.onpointerleave = () => ($('tip').textContent = say(all.find((s) => s.file === who)));
  svg.onclick = (e) => void choose(near(e).file);
}
function steps() {
  const mk = (id: string, big: string, small: string) => {
    const b = el('button', small) as HTMLButtonElement;
    b.prepend(el('b', big));
    b.dataset.id = id;
    b.onclick = () => void choose(id);
    return b;
  };
  $('stages').replaceChildren(
    ...(training?.stages ?? []).map((s) => mk(s.file, pct(s.marks.all.success), s.step === 'start' ? 'Avant l\'entraînement' : name(s))),
    mk('ref', training ? pct(training.reference.all.success) : 'Référence', 'Conducteur écrit à la main'), mk('keys', 'Toi', 'Avec les flèches du clavier'),
  );
}

async function read(file: string): Promise<Training | null> {
  try {
    const r = await fetch(file);
    return r.ok && r.headers.get('content-type')?.includes('json') ? ((await r.json()) as Training) : null;
  } catch {
    return null; // no training data beside the page: the lab alone
  }
}
const STATES = { training: 'En direct : l’IA s’entraîne', judging: 'En direct : le juge regarde l’IA', accepted: 'Terminé : le juge a accepté l’IA', refused: 'Terminé : le juge a refusé l’IA' };
function liveNow(t: Training) {
  const l = t.live!, s = t.stages[t.stages.length - 1], on = l.state === 'training' || l.state === 'judging';
  $('live').classList.toggle('on', on);
  $('liveTitle').textContent = STATES[l.state];
  $('liveText').textContent = l.text || l.name;
  $('liveDone').style.width = `${l.state === 'training' ? Math.min(100, (100 * l.done) / l.planned) : 100}%`;
  const ago = Math.max(0, Math.round((Date.now() - Date.parse(l.updated)) / 60000));
  $('liveWhen').textContent = `${l.state === 'training' ? `${Math.round(l.done)} min sur ${l.planned}. ` : ''}Mesuré ${ago < 1 ? 'à l’instant' : ago < 60 ? `il y a ${ago} min` : `le ${new Date(l.updated).toLocaleString('fr', { dateStyle: 'long', timeStyle: 'short' })}`}.`;
  if (!s) return;
  const people = s.marks[AROUND], ice = s.marks[ICE];
  $('liveNow').replaceChildren(...([[pct(s.marks.all.success), 'trajets réussis'], ...(people ? [[pct(people.success), 'piétons immobiles contournés']] : []), ...(ice ? [[pct(ice.success), 'trajets réussis sur la glace']] : []), [String(hits(s.marks)), `piétons ou véhicules touchés sur ${s.marks.all.trips} trajets`]] as [string, string][]).map(([a, b]) => {
    const d = el('div', b);
    d.prepend(el('b', a));
    return d;
  }));
}
let past: Training | null = null, live: Training | null = null;
async function show(t: Training | null) {
  training = t;
  $('live').hidden = !t?.live;
  if (t?.live) liveNow(t);
  for (const b of $('which').children) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.id === (t === live ? 'live' : 'past')));
  if (training) {
    $('title').textContent = past?.title ?? training.title;
    $('lead').hidden = !training.lead;
    $('lead').textContent = training.lead;
    $('note').textContent = training.note;
    $('marks').hidden = false;
    const labels = [...new Map(training.stages.filter((s) => s.run).map((s) => [s.run, s.label])).values()];
    $('runs').textContent = labels.length < 2 ? '' : `En clair : ${labels[labels.length - 1]}. En gris, abandonné : ${labels.slice(0, -1).join(', ')}.`;
    $('rows').replaceChildren(...training.stages.map((s) => {
      const tr = document.createElement('tr');
      tr.append(el('td', s.step === 'start' ? 'Avant' : s.label), el('td', when(s.minutes)), el('td', pct(s.marks.all.success)), el('td', String(hits(s.marks))));
      return tr;
    }));
  }
  steps();
  // (first shown: the pilot kept, else the best of the run that counts, hitting someone weighing twice as much)
  const last = training ? Math.max(...training.stages.map((s) => s.run)) : 0, worth = (s: Stage) => s.marks.all.success - hits(s.marks) / s.marks.all.trips;
  const newest = training?.live && training.stages[training.stages.length - 1];
  const best = newest || (training?.stages.find((s) => s.version) ?? training?.stages.filter((s) => s.run === last).reduce((a, b) => (worth(b) >= worth(a) ? b : a)));
  await choose(q.get('pilot') ?? best?.file ?? 'ref');
  const on = document.querySelector<HTMLElement>('#stages [aria-pressed=true]');
  if (on) $('stages').scrollLeft = on.offsetLeft - $('stages').offsetLeft - ($('stages').clientWidth - on.offsetWidth) / 2;
}
async function boot() {
  [past, live] = await Promise.all([read('training.json'), read('live.json')]);
  if (past && live) {
    $('which').hidden = false;
    $('which').append(...([['live', live, 'Entraînement du moment'], ['past', past, 'Premiers entraînements']] as [string, Training, string][]).map(([id, t, text]) => {
      const b = el('button', text) as HTMLButtonElement;
      b.dataset.id = id;
      b.onclick = () => void show(t);
      return b;
    }));
  }
  if (live) {
    if (!q.has('kind')) kindEl.value = AROUND;
    setInterval(() => training?.live && liveNow(training), 20000);
  }
  if (past || live) new ResizeObserver(chart).observe(svgs[0]);
  await show(live ?? past);
  $('wait').textContent = '';
  ready = true;
}
(window as unknown as { __LAB__: LabEnv }).__LAB__ = env;
requestAnimationFrame(frame);
void boot();
