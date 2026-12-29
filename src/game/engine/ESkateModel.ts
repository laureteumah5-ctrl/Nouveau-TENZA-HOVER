// TENZA E-SKATE in 3D: the electric skateboard of the designer's sheet (a
// faceted carbon deck with a brushed-metal rim, the TENZA logo, blue LED
// strips that come on one after the other at power-on, a lit power button on
// the side, a white light bar in front and a red one behind, the battery
// gauge, four wheels with blue LED rings on trucks with springs) and its
// X-REMOTE (a handheld remote with a thumb wheel and a screen).
//
// Built in code from the sheet; when the designer's files are put in
// public/models (skateboard.glb, remote.glb) they are used instead (scaled
// to the same size, their wheels — meshes named "wheel" / "roue" — turning).
import * as THREE from 'three';
import { boardLogoMesh } from './BoardLogo';

/** Deck length (m: a longboard's, 56"), half its width, wheel radius, wheelbase and track (half), deck thickness. */
export const SKATE_LENGTH = 1.42;
const HALF_W = 0.165;
/** (the sheet's details were placed on a 1.16 m deck: along it, they stretch with the deck) */
const K = SKATE_LENGTH / 1.16;
export const SKATE_WHEEL_R = 0.06;
const AXLE_Z = 0.48;
const HALF_TRACK = 0.15;
const DECK_T = 0.035;
/** Height of the board's origin above the ground: the deck's top 0.07 above it, as on every board. */
export const ESKATE_HEIGHT = 0.105;
/** The deck's top (where the feet stand), above the origin. */
const TOP = 0.07;
/** The ground, below the origin. */
const GROUND = -ESKATE_HEIGHT;
const AXLE_Y = GROUND + SKATE_WHEEL_R;

/** The deck's outline (x across, z along), faceted like the sheet's. */
function deckShape(half: number, len: number, inset = 0): THREE.Shape {
  const L = len / 2 - inset, W = half - inset;
  const s = new THREE.Shape();
  const pts: [number, number][] = [
    [-W * 0.55, L], [W * 0.55, L], [W, L - 0.1], [W, L - 0.3], [W * 0.92, 0], [W, -L + 0.3], [W, -L + 0.1], [W * 0.55, -L],
    [-W * 0.55, -L], [-W, -L + 0.1], [-W, -L + 0.3], [-W * 0.92, 0], [-W, L - 0.3], [-W, L - 0.1],
  ];
  s.moveTo(pts[0][0], pts[0][1]);
  for (const [x, z] of pts.slice(1)) s.lineTo(x, z);
  s.closePath();
  return s;
}
const extrude = (shape: THREE.Shape, depth: number) => {
  // (the shape is drawn in x / z; extruded down from y = 0)
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 });
  g.rotateX(Math.PI / 2);
  return g;
};

let carbonTex: THREE.Texture | null = null;
/** A carbon weave for the deck (a little canvas, repeated). */
function carbon(): THREE.Texture | null {
  if (carbonTex || typeof document === 'undefined') return carbonTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#121316';
  g.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 8) for (let x = 0; x < 64; x += 8) {
    const on = ((x + y) / 8) % 2 === 0;
    const grd = g.createLinearGradient(x, y, on ? x + 8 : x, on ? y : y + 8);
    grd.addColorStop(0, '#1d1f24');
    grd.addColorStop(0.5, '#33363d');
    grd.addColorStop(1, '#1a1c20');
    g.fillStyle = grd;
    g.fillRect(x + 0.5, y + 0.5, 7, 7);
  }
  carbonTex = new THREE.CanvasTexture(c);
  carbonTex.wrapS = carbonTex.wrapT = THREE.RepeatWrapping;
  carbonTex.repeat.set(6, 22);
  carbonTex.colorSpace = THREE.SRGBColorSpace;
  return carbonTex;
}

/** What the skate shows each frame. */
export interface SkateMotion {
  dt: number;
  /** Forward speed (m/s, negative backwards), turn rate (rad/s, + left). */
  speed: number;
  yawRate: number;
  /** LEDs lit 0 … 1 (the power-on sequence), the power button's light 0 … 1, the LED strips switched on by the rider. */
  leds: number;
  button: number;
  ledsOn: boolean;
  led: THREE.Color;
  /** Braking 0 … 1 (the red light brightens), battery 0 … 1 (the gauge). */
  brake: number;
  battery: number;
  /** A jolt for the suspension (landing, a kerb): m/s downwards. */
  bump: number;
}

const OFF = new THREE.Color(0x06080c);
const RED = new THREE.Color(0xff2020);
const WHITE = new THREE.Color(0xf1f5ff);
const GREEN = new THREE.Color(0x22e06b);

/** One e-skate (the rider's, a shop display, another player's). */
/** In a full turn: the deck's lean and each truck's steer (rad). */
const DECK_LEAN = 0.26;
const TRUCK_STEER = 0.24;

export class ESkateBoard {
  readonly group = new THREE.Group();
  /** The light it casts on the ground (its LED rings). */
  readonly glow = new THREE.Color();
  /** The deck (tilts on its trucks in turns, bobs on its springs). */
  private deck = new THREE.Group();
  private wheels: THREE.Object3D[] = [];
  private hangers: THREE.Group[] = [];
  private springs: THREE.Mesh[] = [];
  /** LED segments along the sides, lit one after the other at power-on. */
  private segs: { mat: THREE.MeshBasicMaterial; k: number }[] = [];
  private ringMat = new THREE.MeshBasicMaterial({ toneMapped: false });
  private buttonMat = new THREE.MeshBasicMaterial({ toneMapped: false });
  private frontMat = new THREE.MeshBasicMaterial({ toneMapped: false });
  private rearMat = new THREE.MeshBasicMaterial({ toneMapped: false });
  private gauge: THREE.MeshBasicMaterial[] = [];
  private spin = 0;
  private roll = 0;
  /** How hard it turns, -1 … 1 (+ left): the deck leans, the trucks steer. */
  private turn = 0;
  private sus = 0;
  private susV = 0;
  private c = new THREE.Color();
  /** The designer's model in place of this one (once loaded). */
  private glb: { group: THREE.Group; wheels: THREE.Object3D[] } | null = null;

  constructor(shadows: boolean) {
    const deckMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: carbon(), roughness: 0.42, metalness: 0.25 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xb8bec8, roughness: 0.28, metalness: 0.95 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.5, metalness: 0.6 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.35, metalness: 0.9 });
    const tyreMat = new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.85 });
    const springMat = new THREE.MeshStandardMaterial({ color: 0x9aa1ab, roughness: 0.3, metalness: 1 });
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, cast = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = cast && shadows;
      m.receiveShadow = shadows;
      parent.add(m);
      return m;
    };
    this.group.add(this.deck);
    // the deck: metal rim (a little wider, under it), carbon top, the logo
    add(this.deck, extrude(deckShape(HALF_W + 0.005, SKATE_LENGTH), 0.012), rimMat, 0, TOP - DECK_T + 0.004, 0);
    add(this.deck, extrude(deckShape(HALF_W, SKATE_LENGTH - 0.01), DECK_T - 0.008), deckMat, 0, TOP, 0);
    const logo = boardLogoMesh(0.24, TOP + 0.002, 0.08 * K);
    this.deck.add(logo);
    // LED strips: along both sides in segments, the front bar, the rear light
    for (const side of [-1, 1]) {
      for (let i = 0; i < 6; i++) {
        const z = (-0.42 + i * 0.17) * K;
        const mat = new THREE.MeshBasicMaterial({ toneMapped: false });
        // (front to back, the order they come on in)
        this.segs.push({ mat, k: (5 - i) / 6 });
        add(this.deck, new THREE.BoxGeometry(0.006, 0.008, 0.12 * K), mat, side * (HALF_W + 0.002), TOP - 0.018, z, false);
      }
    }
    add(this.deck, new THREE.BoxGeometry(0.16, 0.012, 0.006), this.frontMat, 0, TOP - 0.016, SKATE_LENGTH / 2 - 0.004, false);
    add(this.deck, new THREE.BoxGeometry(0.12, 0.012, 0.006), this.rearMat, 0, TOP - 0.016, -SKATE_LENGTH / 2 + 0.004, false);
    // the power button on the right side, near the back (a ring around it)
    add(this.deck, new THREE.CylinderGeometry(0.014, 0.014, 0.01, 18).rotateZ(Math.PI / 2), darkMat, HALF_W + 0.007, TOP - 0.02, -0.3 * K, false);
    add(this.deck, new THREE.TorusGeometry(0.016, 0.0028, 6, 20).rotateY(Math.PI / 2), this.buttonMat, HALF_W + 0.012, TOP - 0.02, -0.3 * K, false);
    // the battery box under the deck, its gauge (4 bars) on the side
    add(this.deck, new THREE.BoxGeometry(0.2, 0.032, 0.5 * K), darkMat, 0, TOP - DECK_T - 0.018, 0);
    for (let i = 0; i < 4; i++) {
      const m = new THREE.MeshBasicMaterial({ toneMapped: false });
      this.gauge.push(m);
      add(this.deck, new THREE.BoxGeometry(0.003, 0.01, 0.026), m, 0.101, TOP - DECK_T - 0.018, -0.06 + i * 0.034, false);
    }
    // trucks: a baseplate under the deck, springs, the hanger with its two wheels
    for (const zs of [1, -1]) {
      const z = zs * AXLE_Z;
      add(this.deck, new THREE.BoxGeometry(0.09, 0.012, 0.11), metalMat, 0, TOP - DECK_T - 0.01, z);
      const hanger = new THREE.Group();
      hanger.position.set(0, AXLE_Y, z);
      this.group.add(hanger);
      this.hangers.push(hanger);
      add(hanger, new THREE.CylinderGeometry(0.012, 0.012, HALF_TRACK * 2, 10).rotateZ(Math.PI / 2), metalMat);
      add(hanger, new THREE.BoxGeometry(0.07, 0.03, 0.05), metalMat, 0, 0.015, 0);
      for (const sx of [-1, 1]) {
        const sp = add(this.group, new THREE.CylinderGeometry(0.009, 0.009, 1, 8), springMat, sx * 0.03, 0, z - zs * 0.02);
        this.springs.push(sp);
      }
      for (const sx of [-1, 1]) {
        const w = new THREE.Group();
        w.position.set(sx * HALF_TRACK, 0, 0);
        w.userData.turns = true; // (nothing is screwed on it: BoardGear)
        hanger.add(w);
        add(w, new THREE.CylinderGeometry(SKATE_WHEEL_R, SKATE_WHEEL_R, 0.05, 22).rotateZ(Math.PI / 2), tyreMat);
        add(w, new THREE.TorusGeometry(SKATE_WHEEL_R * 0.68, 0.006, 6, 24).rotateY(Math.PI / 2), this.ringMat, sx * 0.026, 0, 0, false);
        for (let k = 0; k < 5; k++) {
          const spoke = add(w, new THREE.BoxGeometry(0.004, SKATE_WHEEL_R * 1.1, 0.01), metalMat, sx * 0.027, 0, 0, false);
          spoke.rotation.x = (k / 5) * Math.PI;
        }
        this.wheels.push(w);
      }
    }
    void loadSkateGlb().then((g) => {
      if (!g) return;
      // the designer's model: the built one hides, its wheels turn instead
      const clone = g.scene.clone(true);
      clone.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.castShadow = shadows;
      });
      const wheels: THREE.Object3D[] = [];
      clone.traverse((o) => {
        if (/wheel|roue/i.test(o.name) && !wheels.some((w) => isAncestor(w, o))) wheels.push(o);
      });
      for (const w of wheels) w.userData.turns = true;
      this.glb = { group: clone, wheels };
      this.group.add(clone);
      this.deck.visible = false;
      for (const h of this.hangers) h.visible = false;
      for (const s of this.springs) s.visible = false;
    });
  }

  /** The deck's roll on its trucks (rad) and its lift on its springs (m): the rider's feet follow them. */
  get deckRoll() {
    return this.roll;
  }
  get deckLift() {
    return this.deck.position.y;
  }

  update(m: SkateMotion) {
    const dt = Math.min(0.05, Math.max(0, m.dt));
    // wheels: turning with the distance
    this.spin += (m.speed * dt) / SKATE_WHEEL_R;
    for (const w of this.wheels) w.rotation.x = this.spin;
    if (this.glb) for (const w of this.glb.wheels) w.rotation.x = this.spin;
    // Turning like a skateboard: the rider leans the deck into the turn and the
    // trucks steer, the front one into the turn, the back one the other way
    const want = THREE.MathUtils.clamp(m.yawRate * (0.25 + 0.03 * Math.abs(m.speed)), -1, 1);
    this.turn += (want - this.turn) * Math.min(1, dt * 7);
    this.roll = -this.turn * DECK_LEAN;
    // suspension: a spring under the deck, a jolt makes it dip and settle
    this.susV += (-120 * this.sus - 12 * this.susV) * dt - m.bump;
    this.sus = THREE.MathUtils.clamp(this.sus + this.susV * dt, -0.018, 0.012);
    // (a light road buzz at speed)
    const buzz = Math.sin(performance.now() * 0.05) * 0.0008 * Math.min(1, Math.abs(m.speed) / 8);
    this.deck.position.y = this.sus + buzz;
    this.deck.rotation.z = this.roll;
    this.hangers.forEach((h, i) => {
      h.rotation.z = this.roll * 0.35;
      h.rotation.y = (i === 0 ? 1 : -1) * this.turn * TRUCK_STEER;
    });
    for (const s of this.springs) {
      const top = TOP - DECK_T - 0.016 + this.deck.position.y, bot = AXLE_Y + 0.02;
      s.scale.y = Math.max(0.005, top - bot);
      s.position.y = (top + bot) / 2;
    }
    if (this.glb) {
      this.glb.group.position.y = this.deck.position.y;
      this.glb.group.rotation.z = this.roll;
    }
    // lights: the LED strips come on one after the other (front to back)
    const ledsOn = m.ledsOn ? 1 : 0.15;
    for (const s of this.segs) {
      const k = THREE.MathUtils.clamp((m.leds - s.k * 0.8) / 0.2, 0, 1) * ledsOn;
      s.mat.color.copy(OFF).lerp(this.c.copy(m.led).multiplyScalar(1.6), k);
    }
    this.ringMat.color.copy(OFF).lerp(this.c.copy(m.led).multiplyScalar(1.5), m.leds * ledsOn);
    this.buttonMat.color.copy(OFF).lerp(this.c.copy(m.led).multiplyScalar(2), m.button);
    this.frontMat.color.copy(OFF).lerp(WHITE, m.leds);
    this.rearMat.color.copy(OFF).lerp(RED, m.leds * (0.35 + 0.65 * m.brake));
    this.gauge.forEach((g, i) => g.color.copy(OFF).lerp(m.battery > i / 4 + 0.02 ? (m.battery < 0.25 ? RED : GREEN) : OFF, m.leds));
    this.glow.copy(m.led).multiplyScalar(m.leds * ledsOn);
  }
}

function isAncestor(a: THREE.Object3D, b: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = b.parent; p; p = p.parent) if (p === a) return true;
  return false;
}

// --- The designer's files (optional) -------------------------------------------------------------
type Loaded = { scene: THREE.Group } | null;
const cache = new Map<string, Promise<Loaded>>();
/**
 * public/models/<file>, if it is there: scaled so its longest side is `size`
 * m, lying along z, its bottom at `bottom` (null when the file is missing).
 */
function loadModel(file: string, size: number, bottom: number): Promise<Loaded> {
  let p = cache.get(file);
  if (p) return p;
  p = (async (): Promise<Loaded> => {
    if (typeof document === 'undefined') return null;
    try {
      const url = new URL(`models/${file}`, document.baseURI).href;
      const head = await fetch(url, { method: 'HEAD' });
      if (!head.ok || !/gltf|octet|model|binary/i.test(head.headers.get('content-type') ?? 'model')) return null;
      const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
      const gltf = await new GLTFLoader().loadAsync(url);
      const scene = gltf.scene;
      const box = new THREE.Box3().setFromObject(scene);
      const dim = box.getSize(new THREE.Vector3());
      // (its length along z: turned a quarter if it lies along x)
      if (dim.x > dim.z) scene.rotation.y = Math.PI / 2;
      const outer = new THREE.Group();
      outer.add(scene);
      const b2 = new THREE.Box3().setFromObject(outer);
      const d2 = b2.getSize(new THREE.Vector3());
      const k = size / Math.max(d2.x, d2.y, d2.z);
      outer.scale.setScalar(k);
      const b3 = new THREE.Box3().setFromObject(outer);
      const c = b3.getCenter(new THREE.Vector3());
      outer.position.set(-c.x, bottom - b3.min.y, -c.z);
      const wrap = new THREE.Group();
      wrap.add(outer);
      return { scene: wrap };
    } catch {
      return null;
    }
  })();
  cache.set(file, p);
  return p;
}
export const loadSkateGlb = () => loadModel('skateboard.glb', SKATE_LENGTH, GROUND);
export const loadRemoteGlb = () => loadModel('remote.glb', 0.15, -0.075);

// --- The X-REMOTE ---------------------------------------------------------------------------------
export interface RemoteShow {
  on: boolean;
  speedKmh: number;
  battery: number;
  mode: string;
  link: string;
  bars: number;
  /** -1 … 1: the thumb wheel turned. */
  wheel: number;
}

/** The handheld remote (held in the right hand): its body, the thumb wheel, the screen. */
export class XRemote {
  readonly group = new THREE.Group();
  private wheel = new THREE.Group();
  private screenTex: THREE.CanvasTexture | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private screenMat = new THREE.MeshBasicMaterial({ color: 0x050608, toneMapped: false });
  private ledMat = new THREE.MeshBasicMaterial({ color: 0x0a0c10, toneMapped: false });
  private last = '';
  private built = new THREE.Group();

  constructor() {
    const body = new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.45, metalness: 0.4 });
    const grip = new THREE.MeshStandardMaterial({ color: 0x0f1012, roughness: 0.8 });
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      this.built.add(m);
      return m;
    };
    // (local: y along the remote, its screen facing +z)
    add(new THREE.CapsuleGeometry(0.022, 0.09, 4, 12), body);
    add(new THREE.BoxGeometry(0.036, 0.1, 0.02), grip, 0, -0.01, -0.01);
    const scr = add(new THREE.PlaneGeometry(0.03, 0.05), this.screenMat, 0, 0.012, 0.0222);
    scr.renderOrder = 2;
    for (const [y, c] of [[-0.028, 0x23262c], [-0.046, 0x23262c]] as const) add(new THREE.CylinderGeometry(0.008, 0.008, 0.006, 16).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 }), 0, y, 0.021);
    add(new THREE.BoxGeometry(0.003, 0.06, 0.004), this.ledMat, 0.0225, -0.01, 0.008);
    // the thumb wheel at the top, ridged
    this.wheel.position.set(0, 0.07, 0.006);
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.02, 20).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.6, metalness: 0.5 }));
    this.wheel.add(w);
    for (let k = 0; k < 10; k++) {
      const r = new THREE.Mesh(new THREE.BoxGeometry(0.021, 0.003, 0.002), grip);
      const a = (k / 10) * Math.PI * 2;
      r.position.set(0, Math.cos(a) * 0.016, Math.sin(a) * 0.016);
      r.rotation.x = a;
      this.wheel.add(r);
    }
    this.built.add(this.wheel);
    this.group.add(this.built);
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = 96;
      c.height = 160;
      this.ctx = c.getContext('2d');
      this.screenTex = new THREE.CanvasTexture(c);
      this.screenTex.colorSpace = THREE.SRGBColorSpace;
    }
    void loadRemoteGlb().then((g) => {
      if (!g) return;
      this.built.visible = false;
      this.group.add(g.scene.clone(true));
    });
  }

  update(s: RemoteShow) {
    this.wheel.rotation.x = s.wheel * 0.6;
    this.ledMat.color.set(s.on ? (s.link === 'connected' ? 0x1e8bff : s.link === 'disconnected' ? 0x7f1d1d : 0xf59e0b) : 0x0a0c10);
    const key = `${s.on}|${Math.round(s.speedKmh)}|${Math.round(s.battery * 100)}|${s.mode}|${s.link}|${s.bars}`;
    if (key === this.last || !this.ctx || !this.screenTex) return;
    this.last = key;
    const g = this.ctx;
    g.fillStyle = '#05070b';
    g.fillRect(0, 0, 96, 160);
    if (s.on) {
      g.textAlign = 'center';
      g.fillStyle = '#e2e8f0';
      g.font = 'bold 44px sans-serif';
      g.fillText(String(Math.round(s.speedKmh)), 48, 62);
      g.font = '14px sans-serif';
      g.fillText('km/h', 48, 80);
      g.fillStyle = s.battery < 0.2 ? '#ef4444' : '#22c55e';
      g.fillRect(14, 92, 44 * s.battery, 14);
      g.strokeStyle = '#94a3b8';
      g.strokeRect(14, 92, 44, 14);
      g.fillStyle = '#e2e8f0';
      g.font = 'bold 13px sans-serif';
      g.fillText(`${Math.round(s.battery * 100)}%`, 76, 104);
      g.fillStyle = s.mode === 'ECO' ? '#22c55e' : s.mode === 'SPORT' ? '#f97316' : '#38bdf8';
      g.font = 'bold 18px sans-serif';
      g.fillText(s.mode, 48, 132);
      for (let i = 0; i < 4; i++) {
        g.fillStyle = i < s.bars ? '#38bdf8' : '#1e293b';
        g.fillRect(62 + i * 7, 22 - i * 4, 5, 6 + i * 4);
      }
      if (s.link !== 'connected') {
        g.fillStyle = s.link === 'disconnected' ? '#ef4444' : '#f59e0b';
        g.font = 'bold 11px sans-serif';
        g.fillText(s.link === 'connecting' ? 'CONNEXION…' : s.link === 'low' ? 'SIGNAL FAIBLE' : 'DÉCONNECTÉ', 48, 152);
      }
    }
    this.screenTex.needsUpdate = true;
    this.screenMat.map = this.screenTex;
    this.screenMat.color.set(0xffffff);
    this.screenMat.needsUpdate = true;
  }
}
