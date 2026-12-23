// A window on the training lab: one trip in 3D, ridden by the reference driver
// or by hand. For the developer (npm run lab); not part of the published game.
import * as THREE from 'three';
import { getGroundHeight } from '../../src/data/world';
import { ahead } from '../../src/ai/observation';
import { HOVERBOARD_MODELS } from '../../src/data/hoverboards';
import { DECISION, LabEnv, type Outcome } from './LabEnv';
import { referenceDrive } from './reference';
import { KINDS, makeScenario, type Kind } from './scenarios';

const NAMES: Record<Kind, string> = {
  straight: 'Ligne droite', curves: 'Courbes', tight: 'Virages serrés', circuit: 'Circuit complexe', obstacles: 'Obstacles', stops: 'Feux et STOP',
  traffic: 'Circulation', people: 'Piétons', surprise: 'Imprévus', weather: 'Pluie et neige', slopes: 'Pentes (Mont Givré)', city: 'Ville (vraies rues)',
};
const ENDS: Record<Outcome, string> = {
  running: '', arrived: 'Arrivé', crash: 'Choc contre un obstacle', hitVehicle: 'Choc avec un véhicule', hitPerson: 'Piéton touché', fell: 'Chute',
  offTrack: 'Sorti de la voie', tooLong: 'Trop lent',
};
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const kindEl = $<HTMLSelectElement>('kind'), seedEl = $<HTMLInputElement>('seed'), hardEl = $<HTMLInputElement>('hard');
const q = new URLSearchParams(location.search);
for (const k of KINDS) kindEl.add(new Option(NAMES[k], k));
kindEl.value = q.get('kind') ?? 'obstacles';
seedEl.value = q.get('seed') ?? '3';
hardEl.value = q.get('hard') ?? '0.7';
$<HTMLSelectElement>('view').value = q.get('view') ?? 'chase';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b1020);
scene.fog = new THREE.Fog(0x0b1020, 90, 260);
scene.add(new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(30, 60, 20);
scene.add(sun);
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 600);
function fit() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', fit);
fit();

const env = new LabEnv();
env.frames = 6;
let decor = new THREE.Group();
let actors: THREE.Mesh[] = [];
let lights: THREE.Mesh[] = [];
const mat = (color: number, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...o });
const GROUND = mat(0x141c30), ROAD = mat(0x334155, { side: THREE.DoubleSide }), LINE = new THREE.MeshBasicMaterial({ color: 0x22d3ee, side: THREE.DoubleSide });
const board = new THREE.Group();
board.add(new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.09, 1.7), mat(0x0f172a, { emissive: 0x22d3ee, emissiveIntensity: 0.35 })));
const rider = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 1.15, 4, 12), mat(0xf8fafc));
rider.position.y = 0.85;
board.add(rider);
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
    const g = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), GROUND);
    g.rotation.x = -Math.PI / 2;
    g.position.set(t.at(0).x, -0.03, t.at(0).z);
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
  $('end').textContent = '';
}

const keys = new Set<string>();
addEventListener('keydown', (e) => (keys.add(e.key), e.key.startsWith('Arrow') && e.target === document.body && e.preventDefault()));
addEventListener('keyup', (e) => keys.delete(e.key));
$('again').onclick = start;
$('next').onclick = () => { seedEl.value = String(+seedEl.value + 1); start(); };
for (const e of [kindEl, seedEl, hardEl]) e.onchange = start;

const cam = new THREE.Vector3();
let acc = 0, before = performance.now(), first = true;
const info = $('info');
function frame(now: number) {
  acc = Math.min(0.3, acc + (now - before) / 1000);
  before = now;
  while (acc >= DECISION && env.outcome === 'running') {
    acc -= DECISION;
    const a = $<HTMLSelectElement>('pilot').value === 'ref' ? referenceDrive(env.sense())
      : { drive: (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0), steer: 0.6 * ((keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0)) };
    env.step(a.drive, a.steer);
  }
  const b = env.phys, t = env.sc.track, fx = Math.sin(b.heading), fz = Math.cos(b.heading);
  board.position.set(b.x, b.y, b.z);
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
  const top = $<HTMLSelectElement>('view').value === 'top';
  const want = top ? cam.set(b.x - fx * 2, b.y + 55, b.z - fz * 2) : cam.set(b.x - fx * 7, b.y + 3.4, b.z - fz * 7);
  camera.position.lerp(want, first ? 1 : 0.15);
  camera.lookAt(b.x + fx * (top ? 0 : 5), b.y + 1, b.z + fz * (top ? 0 : 5));
  first = false;
  const p = env.params;
  info.innerHTML = [
    ['Planche', HOVERBOARD_MODELS.find((m) => m.id === env.sc.board.id)!.name], ['Vitesse', `${(b.speed * 3.6).toFixed(0)} km/h`], ['Permise ici', `${(t.speedAt(env.s, p.steerRate) * 3.6).toFixed(0)} km/h`],
    ['Trajet', `${env.s.toFixed(0)} / ${t.length} m`], ['Écart à la ligne', `${env.lat.toFixed(1)} m`], ['Adhérence', `${Math.round((p.grip / 8) * 100)} %`], ['Équilibre', b.balance.toFixed(2)], ['Temps', `${env.t.toFixed(1)} s`],
  ].map(([a, c]) => `<dt>${a}</dt><dd>${c}</dd>`).join('');
  if (env.outcome !== 'running') $('end').textContent = ENDS[env.outcome] + (env.reds ? `, ${env.reds} feu ou STOP grillé` : '');
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
start();
(window as unknown as { __LAB__: LabEnv }).__LAB__ = env;
requestAnimationFrame(frame);
