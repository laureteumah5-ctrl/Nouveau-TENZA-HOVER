// A window on the training lab: one trip in 3D, ridden by the pilot at any step of
// its training, by the reference driver or by hand, and the marks of the training.
// For the developer (npm run lab); not part of the published game.
// `python ai/train/watch.py` gives it the training's data and makes a page of it.
import * as THREE from 'three';
import { getGroundHeight } from '../../src/data/world';
import { OBS_SIZE, ahead } from '../../src/ai/observation';
import { HOVERBOARD_MODELS } from '../../src/data/hoverboards';
import { DECISION, LabEnv, type Outcome } from './LabEnv';
import { referenceDrive } from './reference';
import { KINDS, makeScenario, type Kind } from './scenarios';

const NAMES: Record<Kind, string> = {
  straight: 'Ligne droite', curves: 'Courbes', tight: 'Virages serrés', circuit: 'Circuit complexe', obstacles: 'Obstacles', stops: 'Feux et STOP',
  traffic: 'Circulation', people: 'Piétons', surprise: 'Imprévus', weather: 'Pluie et neige', slopes: 'Pentes', city: 'Vraie ville',
};
const ENDS: Record<Outcome, string> = {
  running: '', arrived: 'Arrivé', crash: 'Choc contre un obstacle', hitVehicle: 'Choc avec un véhicule', hitPerson: 'Piéton touché', fell: 'Chute',
  offTrack: 'Sorti de la voie', tooLong: 'Trop lent',
};
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const kindEl = $<HTMLSelectElement>('kind'), seedEl = $<HTMLInputElement>('seed'), hardEl = $<HTMLInputElement>('hard'), lookEl = $<HTMLSelectElement>('look');
const q = new URLSearchParams(location.search);
for (const k of KINDS) kindEl.add(new Option(NAMES[k], k));
kindEl.value = q.get('kind') ?? 'obstacles';
seedEl.value = q.get('seed') ?? '3';
hardEl.value = q.get('hard') ?? '0.7';
lookEl.value = q.get('view') ?? 'chase';

// --- Who drives ------------------------------------------------------------------------
interface Mark { trips: number; success: number; reward: number; time: number; failures: Record<string, number> }
interface Stage { step: 'start' | 'imitate' | 'improve'; moments: number; minutes: number; marks: Record<string, Mark>; file: string }
interface Training { title: string; lead: string; note: string; reference: Record<string, Mark>; stages: Stage[] }
type Drive = (e: LabEnv) => { drive: number; steer: number };

const keys = new Set<string>();
addEventListener('keydown', (e) => (keys.add(e.key), e.key.startsWith('Arrow') && e.target === document.body && who === 'keys' && e.preventDefault()));
addEventListener('keyup', (e) => keys.delete(e.key));
const byHand: Drive = () => ({ drive: (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0), steer: 0.6 * ((keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0)) });
const byRule: Drive = (e) => referenceDrive(e.sense());

/** A trained pilot: its network, worked out here (the file: layer sizes, then the numbers of each layer). */
function network(d: { sizes: number[]; data: string }): Drive {
  const raw = Uint8Array.from(atob(d.data), (c) => c.charCodeAt(0)), w = new Float32Array(raw.buffer);
  const obs = new Float32Array(OBS_SIZE);
  const layers: { a: Float32Array; b: Float32Array; n: number; m: number }[] = [];
  for (let i = 0, at = 0; i < d.sizes.length - 1; i++) {
    const n = d.sizes[i], m = d.sizes[i + 1];
    layers.push({ a: w.subarray(at, at + n * m), b: w.subarray(at + n * m, at + n * m + m), n, m });
    at += n * m + m;
  }
  return (e) => {
    e.observe(obs);
    let x = obs;
    layers.forEach(({ a, b, n, m }, i) => {
      const y = new Float32Array(m);
      for (let j = 0; j < m; j++) {
        let v = b[j];
        for (let k = 0; k < n; k++) v += a[j * n + k] * x[k];
        // (as in ai/train/model.py: a ramp after the first layer, tanh after the others)
        y[j] = i === 0 ? Math.max(0, v) : Math.tanh(v);
      }
      x = y;
    });
    return { drive: x[0], steer: x[1] };
  };
}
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
let acc = 0, before = performance.now(), first = true, ready = false;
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
const STEPS = { start: 'Avant', imitate: 'Imitation', improve: 'Essais et erreurs' };
const el = (tag: string, text: string) => Object.assign(document.createElement(tag), { textContent: text });

async function choose(id: string) {
  who = id;
  const s = training?.stages.find((x) => x.file === id);
  if (!s) drive = id === 'keys' ? byHand : byRule;
  else {
    if (!pilots.has(id)) pilots.set(id, network(await (await fetch(id)).json()));
    if (who !== id) return; // (another one was chosen meanwhile)
    drive = pilots.get(id)!;
  }
  document.querySelectorAll<HTMLElement>('#stages button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === id)));
  marks(s ? s.marks : id === 'ref' ? training?.reference : undefined, s ? `${STEPS[s.step]}, ${when(s.minutes)}` : 'conducteur de référence');
  chart();
  start();
}
function marks(m: Record<string, Mark> | undefined, name: string) {
  if (!m) return;
  $('kindsTitle').textContent = `Réussite par situation : ${name}`;
  $('kinds').replaceChildren(...KINDS.filter((k) => m[k]).map((k) => {
    const row = el('div', ''), bar = document.createElement('i'), fill = document.createElement('span');
    fill.style.width = `${100 * m[k].success}%`;
    bar.append(fill);
    row.append(el('span', NAMES[k]), bar, el('em', pct(m[k].success)));
    return row;
  }));
}
const svg = document.getElementById('chart') as unknown as SVGSVGElement;
function chart() {
  if (!training?.stages.length) return;
  const st = training.stages, W = svg.clientWidth || 600, H = 300, L = 46, R = W - 16, T = 24, B = H - 34;
  const last = Math.max(1, st[st.length - 1].minutes);
  const x = (m: number) => L + (m / last) * (R - L), y = (v: number) => B - v * (B - T);
  const every = [1, 2, 5, 10, 20, 30, 60].find((e) => last / e <= 6) ?? 120;
  let g = '';
  for (const v of [0, 0.25, 0.5, 0.75, 1]) g += `<line x1="${L}" x2="${R}" y1="${y(v)}" y2="${y(v)}" stroke="#2b5078"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v * 100} %</text>`;
  for (let m = 0; m <= last; m += every) g += `<text x="${x(m)}" y="${H - 10}" text-anchor="${m ? 'middle' : 'start'}">${m} min</text>`;
  const turn = st.findIndex((s) => s.step === 'improve');
  if (turn > 0) {
    const m = x(st[turn - 1].minutes);
    g += `<line x1="${m}" x2="${m}" y1="${T}" y2="${B}" stroke="#b9d2ea" stroke-dasharray="3 4"/><text x="${m - 6}" y="${B - 8}" text-anchor="end">Imitation</text><text x="${m + 6}" y="${B - 8}">Essais et erreurs</text>`;
  }
  const ref = training.reference.all.success;
  g += `<line x1="${L}" x2="${R}" y1="${y(ref)}" y2="${y(ref)}" stroke="#fff" stroke-dasharray="6 5" stroke-width="1.5"/><text x="${R}" y="${y(ref) - 8}" text-anchor="end">Conducteur de référence ${pct(ref)}</text>`;
  g += `<polyline points="${st.map((s) => `${x(s.minutes)},${y(s.marks.all.success)}`).join(' ')}" fill="none" stroke="#8fd3ff" stroke-width="2" stroke-linejoin="round"/>`;
  for (const s of st) {
    const on = s.file === who;
    g += `<circle cx="${x(s.minutes)}" cy="${y(s.marks.all.success)}" r="${on ? 7 : 4}" fill="${on ? '#ff5c8a' : '#8fd3ff'}" stroke="#0a2540" stroke-width="2"/>`;
  }
  svg.innerHTML = g;
  const near = (e: PointerEvent | MouseEvent) => {
    const px = e.clientX - svg.getBoundingClientRect().left;
    return st.reduce((a, b) => (Math.abs(x(b.minutes) - px) < Math.abs(x(a.minutes) - px) ? b : a));
  };
  const say = (s: Stage | undefined) => ($('tip').textContent = s ? `${STEPS[s.step]}, ${when(s.minutes)} : ${pct(s.marks.all.success)} de réussite` : '');
  svg.onpointermove = (e) => say(near(e));
  svg.onpointerleave = () => say(st.find((s) => s.file === who));
  svg.onclick = (e) => void choose(near(e).file);
  say(st.find((s) => s.file === who));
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
    ...(training?.stages ?? []).map((s) => mk(s.file, pct(s.marks.all.success), s.step === 'start' ? 'Avant l\'entraînement' : `${STEPS[s.step]}, ${when(s.minutes)}`)),
    mk('ref', training ? pct(training.reference.all.success) : 'Référence', 'Conducteur écrit à la main'), mk('keys', 'Toi', 'Avec les flèches du clavier'),
  );
}

async function boot() {
  try {
    const r = await fetch('training.json');
    if (r.ok && r.headers.get('content-type')?.includes('json')) training = (await r.json()) as Training;
  } catch {
    // no training data beside the page: the lab alone
  }
  if (training) {
    $('title').textContent = training.title;
    $('lead').textContent = training.lead;
    $('note').textContent = training.note;
    $('marks').hidden = false;
    $('rows').replaceChildren(...training.stages.map((s) => {
      const tr = document.createElement('tr');
      tr.append(el('td', STEPS[s.step]), el('td', when(s.minutes)), el('td', s.moments.toLocaleString('fr')), el('td', pct(s.marks.all.success)));
      return tr;
    }));
    new ResizeObserver(chart).observe(svg);
  }
  steps();
  const best = training?.stages.reduce((a, b) => (b.marks.all.success >= a.marks.all.success ? b : a));
  await choose(q.get('pilot') ?? best?.file ?? 'ref');
  document.querySelector('#stages [aria-pressed=true]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  $('wait').textContent = '';
  ready = true;
}
(window as unknown as { __LAB__: LabEnv }).__LAB__ = env;
requestAnimationFrame(frame);
void boot();
