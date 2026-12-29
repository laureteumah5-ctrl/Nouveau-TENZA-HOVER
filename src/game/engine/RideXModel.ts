// TENZA RIDE-X (Hoverboard-X line): a self-balancing hoverboard on two wheels,
// the designer's 3D model (tenza_ride_x.glb, from ride_x.py in Blender):
// - geometry: the .glb itself, embedded in the code (src/assets/models/
//   rideXModel.ts, see scripts/ridex-asset.mjs) and read with no network
//   request and no WebAssembly; joined by material when read: the chassis,
//   each wheel on its own (they turn) and the 4 segments of the battery gauge;
// - materials: those of ride_x.py (colours, metal, roughness, clear coats);
// - lights (ride_x.py: emission × "allume", all dark when it is off): blue
//   accents, wheel rings and power ring in the board's LED colour, white front
//   LEDs (brighter with the headlights), red rear lights (brighter when
//   braking), the battery gauge lit by the charge;
// - on the ground: the wheels touch it and turn with the distance, each at
//   its own speed in a turn (on the spot they turn opposite ways).
import * as THREE from 'three';
import { boardLogoMesh } from './BoardLogo';
import { bake, merge, type Part } from './PilotModel';

/** Id of the TENZA RIDE-X in HOVERBOARD_MODELS. */
export const RIDE_X_ID = 15;
/** Size in the game: the model is real size (0.7 m wide); a little more for the game's tall rider. */
export const RIDE_X_SCALE = 1.35;
/** ride_x.py (model units): wheel radius, wheel centre |x|, top of the foot pads, pressure sensors |x|. */
const WHEEL_R = 0.1075;
const WHEEL_X = 0.297;
const PAD_TOP = 0.1315;
const FOOT_X = 0.145;
/** The rider's feet stand 0.07 above the board's origin (as on every deck). */
const FEET_ABOVE_ORIGIN = 0.07;
/** Height of the board's origin above the ground: the wheels on the ground, the feet on the pads. */
export const RIDE_X_HEIGHT = PAD_TOP * RIDE_X_SCALE - FEET_ABOVE_ORIGIN;
/** Where the rider's feet go: |x| from the middle (one on each pad). */
export const RIDE_X_FOOT_X = FOOT_X * RIDE_X_SCALE;
/** Wheel radius and half track in the game (m). */
export const RIDE_X_WHEEL_R = WHEEL_R * RIDE_X_SCALE;
const HALF_TRACK = WHEEL_X * RIDE_X_SCALE;

interface RideXTemplate {
  chassis: Part[];
  /** The wheels, around their axle: [0] at +x (the rider's left), [1] at -x. */
  wheels: [Part[], Part[]];
  /** The battery gauge's segments, from -x to +x. */
  gauge: Part[][];
}

const GAUGE = /^Indicateur_Batterie/;

function buildTemplate(scene: THREE.Object3D): RideXTemplate {
  scene.updateMatrixWorld(true);
  const rootInv = scene.matrixWorld.clone().invert();
  const wheelNodes = ['Roue_D', 'Roue_G'].map((n) => {
    const o = scene.getObjectByName(n);
    if (!o) throw new Error(`ride-x: no ${n}`);
    return o;
  });
  // [0]: the wheel at +x (Roue_D in the file)
  if (new THREE.Vector3().setFromMatrixPosition(wheelNodes[0].matrixWorld).x < 0) wheelNodes.reverse();
  const chassis: Part[] = [];
  const wheels: [Part[], Part[]] = [[], []];
  const gauge: { x: number; parts: Part[] }[] = [];
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = (mesh.material as THREE.Material).name;
    let w = -1;
    for (let p: THREE.Object3D | null = mesh.parent; p && w < 0; p = p.parent) w = wheelNodes.indexOf(p);
    if (w >= 0) {
      const rel = wheelNodes[w].matrixWorld.clone().invert().multiply(mesh.matrixWorld);
      wheels[w].push({ geo: bake(mesh.geometry, rel), mat });
      return;
    }
    const part = { geo: bake(mesh.geometry, rootInv.clone().multiply(mesh.matrixWorld)), mat };
    if (GAUGE.test(mesh.name)) {
      part.geo.computeBoundingBox();
      gauge.push({ x: part.geo.boundingBox!.getCenter(new THREE.Vector3()).x, parts: [part] });
    } else chassis.push(part);
  });
  gauge.sort((a, b) => a.x - b.x);
  return { chassis: merge(chassis), wheels: [merge(wheels[0]), merge(wheels[1])], gauge: gauge.map((g) => merge(g.parts)) };
}

let template: Promise<RideXTemplate | null> | null = null;

/** The model, read on first use (null if it could not be: the classic deck stays). */
export function loadRideX(): Promise<RideXTemplate | null> {
  template ??= (async () => {
    try {
      const [{ GLTFLoader }, { gunzipSync }, { default: data }] = await Promise.all([
        import('three/examples/jsm/loaders/GLTFLoader.js'),
        import('three/examples/jsm/libs/fflate.module.js'),
        import('../../assets/models/rideXModel'),
      ]);
      const raw = atob(data);
      const gz = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) gz[i] = raw.charCodeAt(i);
      const glb = gunzipSync(gz);
      const gltf = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer, '');
      const t = buildTemplate(gltf.scene);
      gltf.scene.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      return t;
    } catch (e) {
      console.warn('[TENZA] RIDE-X model not loaded', e);
      return null;
    }
  })();
  return template;
}

// ride_x.py's materials (its hex colours, sRGB), shared by every RIDE-X
let shared: Record<string, THREE.Material> | null = null;
function sharedMaterials(): Record<string, THREE.Material> {
  const std = (color: number, roughness: number, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const coat = (color: number, roughness: number, metalness: number, clearcoat: number) =>
    new THREE.MeshPhysicalMaterial({ color, roughness, metalness, clearcoat, clearcoatRoughness: 0.08 });
  shared ??= {
    Polymere_Noir_Satine: coat(0x141518, 0.45, 0, 0.25),
    // brushed dark metal of the top shells
    Gris_Metal_Fonce: new THREE.MeshPhysicalMaterial({ color: 0x3a3e44, roughness: 0.32, metalness: 0.85, clearcoat: 0.3, clearcoatRoughness: 0.1, anisotropy: 0.4 }),
    Aluminium_Brosse: new THREE.MeshPhysicalMaterial({ color: 0x9ea3aa, roughness: 0.26, metalness: 1, anisotropy: 0.6 }),
    Argent: std(0xc5c9cf, 0.18, 1),
    Metal_Moteur: std(0x24272c, 0.35, 0.9),
    Caoutchouc: std(0x0d0d0e, 0.88),
    Pneu: std(0x111112, 0.82),
    Blanc_Accent: coat(0xecedef, 0.35, 0, 0.4),
    Cable_Cuivre: std(0xb4532a, 0.4, 0.6),
    Prise_Noire: std(0x050505, 0.6),
    // carbon cover of the joint (the checker of ride_x.py is not in the .glb)
    Fibre_Carbone: coat(0x101012, 0.35, 0, 0.6),
    Caoutchouc_Antiderapant: std(0x111113, 0.85),
  };
  return shared;
}

/** Parts that cast no shadow (lights, small parts). */
const NO_SHADOW = new Set(['LED_Bleue', 'LED_Blanche', 'LED_Rouge', 'LED_Batterie_Eteinte', 'Cable_Cuivre', 'Prise_Noire']);

/**
 * Cycles emission (colour × strength) as shown on screen, like the renders'
 * view transform: the hue is kept, brightness saturates, strong emitters
 * whiten.
 */
function emit(out: THREE.Color, c: THREE.Color, strength: number): THREE.Color {
  const peak = Math.max(c.r, c.g, c.b, 1e-4);
  const m = peak * strength * 0.5;
  const level = (1 - Math.exp(-m)) / peak;
  const white = Math.min(0.55, Math.max(0, (m - 1) / 9));
  return out.setRGB(c.r * level, c.g * level, c.b * level).lerp(WHITE, white);
}
const WHITE = new THREE.Color(1, 1, 1);
const FRONT_WHITE = new THREE.Color().setRGB(0.905, 0.93, 1);
const REAR_RED = new THREE.Color().setRGB(1, 0.0144, 0.008);
const DIM_BLUE = new THREE.Color().setRGB(0.0033, 0.0232, 0.0908);
const OFF = new THREE.Color(0x05070a);

/** What the board shows each frame. */
export interface RideXMotion {
  dt: number;
  /** Forward speed (m/s, negative in reverse) and turn rate (rad/s, positive to the left). */
  speed: number;
  yawRate: number;
  powered: boolean;
  /** The board's LED colour (the design's blue, or the rider's own). */
  led: THREE.Color;
  headlights: boolean;
  /** Battery charge 0…1 (null: not known, another player's board). */
  battery: number | null;
}

/** One RIDE-X (the rider's, or another player's). */
export class RideXBoard {
  readonly group = new THREE.Group();
  /** Colour of the light it casts on the ground (wheel rings and accents). */
  readonly glow = new THREE.Color();
  /** The two wheels (they turn about their axle, x). */
  private wheels: THREE.Group[] = [];
  private gauge: THREE.Mesh[] = [];
  private led = new THREE.MeshBasicMaterial({ toneMapped: false });
  private front = new THREE.MeshBasicMaterial({ toneMapped: false });
  private rear = new THREE.MeshBasicMaterial({ toneMapped: false });
  private dim = new THREE.MeshBasicMaterial({ toneMapped: false });
  private gaugeOn = new THREE.MeshBasicMaterial({ toneMapped: false });
  private lastSpeed = 0;
  /** 0…1: braking (the rear lights brighten). */
  private brake = 0;
  private tint = new THREE.Color();

  constructor(t: RideXTemplate, shadows: boolean) {
    const own: Record<string, THREE.Material> = { LED_Bleue: this.led, LED_Blanche: this.front, LED_Rouge: this.rear, LED_Batterie_Eteinte: this.dim };
    const mats = sharedMaterials();
    const fill = (g: THREE.Object3D, parts: Part[]) => {
      for (const p of parts) {
        const m = new THREE.Mesh(p.geo, own[p.mat] ?? mats[p.mat] ?? mats.Polymere_Noir_Satine);
        m.castShadow = shadows && !NO_SHADOW.has(p.mat);
        g.add(m);
      }
      return g;
    };
    const board = new THREE.Group();
    fill(board, t.chassis);
    t.wheels.forEach((parts, i) => {
      const w = fill(new THREE.Group(), parts) as THREE.Group;
      w.position.set((i ? -1 : 1) * WHEEL_X, WHEEL_R, 0);
      w.userData.turns = true; // (nothing is screwed on it: BoardGear)
      board.add(w);
      this.wheels.push(w);
    });
    for (const parts of t.gauge) {
      for (const p of parts) {
        const m = new THREE.Mesh(p.geo, this.dim);
        board.add(m);
        this.gauge.push(m);
      }
    }
    // The file's axes are the game's (y up, the front towards +z); its origin
    // is on the ground: the feet go on the pads, 0.07 above the board's origin
    board.scale.setScalar(RIDE_X_SCALE);
    board.position.y = -RIDE_X_HEIGHT;
    this.group.add(board);
    // the TENZA logo on top, between the foot pads (at the feet's height)
    this.group.add(boardLogoMesh(0.3, 0.072));
  }

  update(m: RideXMotion) {
    const { dt } = m;
    // Wheels: each turns with the distance its own side covers
    for (let i = 0; i < 2; i++) {
      const v = m.speed + (i ? 1 : -1) * m.yawRate * HALF_TRACK;
      this.wheels[i].rotation.x = (this.wheels[i].rotation.x + (v * dt) / RIDE_X_WHEEL_R) % (Math.PI * 2);
    }
    // Braking: the speed drops (the rear lights brighten)
    const decel = dt > 0 ? (Math.abs(this.lastSpeed) - Math.abs(m.speed)) / dt : 0;
    this.lastSpeed = m.speed;
    this.brake += ((m.powered && decel > 1.2 && Math.abs(m.speed) > 0.3 ? 1 : 0) - this.brake) * Math.min(1, dt * 8);
    if (!m.powered) {
      for (const mat of [this.led, this.front, this.rear, this.dim, this.gaugeOn]) mat.color.copy(OFF);
      this.rear.color.setRGB(0.04, 0.005, 0.005);
      for (const g of this.gauge) g.material = this.dim;
      this.glow.setRGB(0, 0, 0);
      return;
    }
    this.tint.copy(m.led);
    // ride_x.py strengths: blue 9, white 10, red 6, dim 1
    emit(this.led.color, this.tint, 9);
    emit(this.front.color, FRONT_WHITE, m.headlights ? 16 : 8);
    emit(this.rear.color, REAR_RED, 5 + 12 * this.brake);
    emit(this.dim.color, DIM_BLUE, 1);
    this.gaugeOn.color.copy(this.led.color);
    // Battery gauge: one segment per quarter of charge (3 lit when not known)
    const lit = m.battery === null ? 3 : Math.max(1, Math.ceil(m.battery * 4 - 1e-6));
    this.gauge.forEach((g, i) => (g.material = i < lit ? this.gaugeOn : this.dim));
    this.glow.copy(this.tint).multiplyScalar(0.55);
  }
}
