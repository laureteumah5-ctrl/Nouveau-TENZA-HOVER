// The rider (the player's pilot, and the other players'): the designer's 3D
// model (tenza_pilot.glb, from pilot.py in Blender), with the look of its
// renders, posed by the game:
// - geometry: the .glb embedded in the code (src/assets/models/pilotModel.ts,
//   see scripts/pilot-asset.mjs), read with no network request and no
//   WebAssembly (the claude.ai page refuses both);
// - materials: those of pilot.py (colours, roughness, clear coats, sheen;
//   the cyan glow as bright as on the renders);
// - joints: the model's parts are regrouped into torso, head, upper arms,
//   forearms, thighs, shins and feet, each one around its joint (shoulder,
//   elbow, hip, knee, ankle; the knees bend: two-bone IK, feet flat);
// - on the deck: the riding stance of the designer's renders (tenza_ride.blend,
//   the pilot on the VOLT-X): side-on, feet wide apart, knees bent, head
//   looking ahead; a little lower and leaning towards the nose with the
//   speed. On a board on two wheels (the RIDE-X) the rider faces the front,
//   one foot on each pad. On foot the legs step under the hips; getting on
//   or off, the body turns into or out of the stance.
// The procedural rider of PlayerModel stays until the model is read (or if
// it cannot be).
import * as THREE from 'three';
import { LOOK_PARTS, type CharacterLook, type LookPart } from '../../data/character';

// pilot.py's joints, glTF axes (y up, the rider faces +z), as the model is
// built (standing, one foot ahead). Side -1: left; side +1: right.
const TORSO_Y = 1.25;
/** Head pivot above the torso's. */
const NECK = 0.61;
/** Shoulders: half width, height above the torso pivot. */
const SHOULDER_X = 0.36;
const SHOULDER_Y = 0.31;
/** Hips: half width, depth under the torso pivot, stagger. */
const HIP_X = 0.13;
const HIP_Y = -0.3;
const HIP_Z = 0.06;
/** Ankles (the leg's length; the shoes are rebuilt around them). */
const ANKLE_X = 0.16;
const ANKLE_Y = 0.12;
const ANKLE_Z = 0.28;
const LEG = Math.hypot(ANKLE_X - HIP_X, TORSO_Y + HIP_Y - ANKLE_Y, ANKLE_Z - HIP_Z);
const THIGH = 0.44;
const SHIN = LEG - THIGH;

export interface Part {
  geo: THREE.BufferGeometry;
  mat: string;
}
type Pair<T> = [T, T];
interface PilotTemplate {
  torso: Part[];
  head: Part[];
  /** The hair spikes (hidden under a helmet). */
  spikes: Part[];
  upperArm: Pair<Part[]>;
  forearm: Pair<Part[]>;
  /** Elbow, from the shoulder. */
  elbow: Pair<THREE.Vector3>;
  thigh: Pair<Part[]>;
  shin: Pair<Part[]>;
  foot: Pair<Part[]>;
}

type Segment = 'torso' | 'head' | 'spikes' | 'upperArm' | 'forearm' | 'thigh' | 'shin' | 'foot';

/** Copy of a mesh's geometry with plain float positions and normals, moved by `m`. */
export function bake(src: THREE.BufferGeometry, m: THREE.Matrix4): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal']) {
    const a = src.getAttribute(name);
    const out = new Float32Array(a.count * 3);
    for (let i = 0; i < a.count; i++) {
      out[i * 3] = a.getX(i);
      out[i * 3 + 1] = a.getY(i);
      out[i * 3 + 2] = a.getZ(i);
    }
    g.setAttribute(name, new THREE.BufferAttribute(out, 3));
  }
  if (src.index) g.setIndex(Array.from(src.index.array));
  return g.applyMatrix4(m);
}

/** One geometry per material. */
export function merge(list: Part[]): Part[] {
  const byMat = new Map<string, THREE.BufferGeometry[]>();
  for (const p of list) {
    if (!byMat.has(p.mat)) byMat.set(p.mat, []);
    byMat.get(p.mat)!.push(p.geo);
  }
  const out: Part[] = [];
  for (const [mat, geos] of byMat) {
    let verts = 0;
    let idx = 0;
    for (const g of geos) {
      verts += g.getAttribute('position').count;
      idx += g.index!.count;
    }
    const pos = new Float32Array(verts * 3);
    const nor = new Float32Array(verts * 3);
    const index = verts > 65535 ? new Uint32Array(idx) : new Uint16Array(idx);
    let v = 0;
    let i = 0;
    for (const g of geos) {
      pos.set(g.getAttribute('position').array as Float32Array, v * 3);
      nor.set(g.getAttribute('normal').array as Float32Array, v * 3);
      const src = g.index!.array;
      for (let k = 0; k < src.length; k++) index[i + k] = src[k] + v;
      v += g.getAttribute('position').count;
      i += src.length;
      g.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.computeBoundingSphere();
    out.push({ geo, mat });
  }
  return out;
}

/**
 * In tenza_pilot.glb both sneakers stand in the middle, under the rider, one
 * inside the other (pilot.py reads their placement before Blender has
 * computed it, so they lose it): each part goes back where pilot.py puts it,
 * around its ankle. A file with the shoes already on the feet is used as is.
 */
function shoeFix(mesh: THREE.Mesh, side: number): THREE.Matrix4 {
  const fix = new THREE.Matrix4();
  const centre = new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3());
  if (Math.abs(centre.x) > 0.06) return fix;
  const x = side * ANKLE_X;
  const z = side * ANKLE_Z;
  const n = mesh.name;
  const lace = /^Shoe_Lace_[LR](\d*)$/.exec(n);
  if (lace) {
    const k = Number(lace[1] || 0);
    return fix.makeTranslation(x, 0.142 - 0.012 * k, z + 0.07 + 0.035 * k);
  }
  if (n.startsWith('Shoe_Collar')) return fix.makeTranslation(x, 0.15, z - 0.02);
  if (n.startsWith('Shoe_HeelTab')) return fix.makeTranslation(x, 0.17, z - 0.105);
  return fix.makeTranslation(x, 0, z + 0.06); // sole, band, upper
}

/** The model's parts regrouped around the game's joints. */
function buildTemplate(scene: THREE.Object3D): PilotTemplate {
  scene.updateMatrixWorld(true);
  const node = (name: string) => {
    const o = scene.getObjectByName(name);
    if (!o) throw new Error(`pilot: no ${name}`);
    return o;
  };
  const sides = ['L', 'R'] as const;
  const at = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);
  const pos = (o: THREE.Object3D) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
  // Each segment's frame: where its joint is (thighs and shins along the leg
  // as the model holds it, feet square with the rider)
  const frames: Record<string, THREE.Matrix4> = {
    torso: at(0, TORSO_Y, 0),
    head: at(0, TORSO_Y + NECK, 0),
  };
  frames.spikes = frames.head;
  node('Pilot_Torso');
  node('Pilot_Head');
  const elbow = [] as unknown as Pair<THREE.Vector3>;
  sides.forEach((s, i) => {
    const shoulder = pos(node(`Pilot_Arm_${s}`));
    const el = pos(node(`Pilot_Forearm_${s}`));
    elbow[i] = el.clone().sub(shoulder);
    frames[`upperArm${s}`] = at(shoulder.x, shoulder.y, shoulder.z);
    frames[`forearm${s}`] = at(el.x, el.y, el.z);
    const leg = node(`Pilot_Leg_${s}`).matrixWorld;
    frames[`thigh${s}`] = leg.clone();
    frames[`shin${s}`] = leg.clone().multiply(at(0, -THIGH, 0));
    const ankle = new THREE.Vector3(0, -LEG, 0).applyMatrix4(leg);
    frames[`foot${s}`] = at(ankle.x, ankle.y, ankle.z);
  });

  const parts: Record<string, Part[]> = {};
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    let seg: Segment | null = null;
    let side = '';
    for (let p: THREE.Object3D | null = mesh.parent; p && !seg; p = p.parent) {
      const m = /^Pilot_(Torso|Head|Forearm|Arm|Leg)(?:_([LR]))?$/.exec(p.name);
      if (!m) continue;
      side = m[2] ?? '';
      const n = mesh.name;
      if (m[1] === 'Torso') seg = 'torso';
      else if (m[1] === 'Head') seg = n.startsWith('Hair_Spike') ? 'spikes' : 'head';
      else if (m[1] === 'Forearm') seg = 'forearm';
      else if (m[1] === 'Arm') seg = 'upperArm';
      else seg = n.startsWith('Shoe') ? 'foot' : n.startsWith('Shin') ? 'shin' : 'thigh';
    }
    if (!seg) return;
    const key = seg + side;
    const rel = frames[key].clone().invert();
    if (seg === 'foot') rel.multiply(shoeFix(mesh, side === 'R' ? 1 : -1));
    rel.multiply(mesh.matrixWorld);
    (parts[key] ??= []).push({ geo: bake(mesh.geometry, rel), mat: (mesh.material as THREE.Material).name });
  });
  const get = (k: string) => merge(parts[k] ?? []);
  const pair = (k: string): Pair<Part[]> => [get(`${k}L`), get(`${k}R`)];
  return {
    torso: get('torso'),
    head: get('head'),
    spikes: get('spikes'),
    upperArm: pair('upperArm'),
    forearm: pair('forearm'),
    elbow,
    thigh: pair('thigh'),
    shin: pair('shin'),
    foot: pair('foot'),
  };
}

let template: Promise<PilotTemplate | null> | null = null;

/** The model, read on first use (null if it could not be: the procedural rider stays). */
export function loadPilot(): Promise<PilotTemplate | null> {
  template ??= (async () => {
    try {
      const [{ GLTFLoader }, { gunzipSync }, { default: data }] = await Promise.all([
        import('three/examples/jsm/loaders/GLTFLoader.js'),
        import('three/examples/jsm/libs/fflate.module.js'),
        import('../../assets/models/pilotModel'),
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
      console.warn('[TENZA] rider model not loaded', e);
      return null;
    }
  })();
  return template;
}

// pilot.py's materials, shared by every rider
let shared: Record<string, THREE.Material> | null = null;
function materials(): Record<string, THREE.Material> {
  const side = THREE.DoubleSide;
  const std = (color: number, roughness: number, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness, side });
  const coat = (color: number, roughness: number, clearcoat: number, clearcoatRoughness = 0.03) =>
    new THREE.MeshPhysicalMaterial({ color, roughness, clearcoat, clearcoatRoughness, side });
  const fabric = (color: number, roughness: number, sheen: number) =>
    new THREE.MeshPhysicalMaterial({ color, roughness, sheen, sheenRoughness: 0.5, sheenColor: 0xffffff, side });
  shared ??= {
    Pilot_Skin: std(0xdfa082, 0.55),
    Pilot_Hair: coat(0x1f1f23, 0.45, 0.25, 0.3),
    Pilot_Jacket: fabric(0x111625, 0.5, 0.12),
    Pilot_Pants: fabric(0x18181b, 0.72, 0.1),
    Pilot_Shirt: std(0xf8fafc, 0.5),
    Pilot_Sole: std(0xffffff, 0.3),
    Pilot_Shoe: coat(0x18181b, 0.45, 0.3),
    Pilot_Glove: std(0x18181b, 0.5),
    Pilot_Eye: coat(0x0f172a, 0.08, 1),
    Pilot_Mouth: std(0x5a2a22, 0.6),
    Pilot_Gunmetal: std(0x2a2e36, 0.3, 1),
    // cyan emission 6: whitened by the renders' view transform (#daf7fd on them)
    Pilot_Cyan_Glow: new THREE.MeshBasicMaterial({ color: 0xdaf7fd, toneMapped: false, side }),
    Pilot_Eye_Spark: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, side }),
  };
  return shared;
}
/** The material of each part of the rider's looks (shop › Character). */
const LOOK_MATERIALS: Record<LookPart, string> = {
  skin: 'Pilot_Skin', hair: 'Pilot_Hair', jacket: 'Pilot_Jacket', shirt: 'Pilot_Shirt', pants: 'Pilot_Pants', shoes: 'Pilot_Shoe', gloves: 'Pilot_Glove', glow: 'Pilot_Cyan_Glow',
};

/** Small or glowing parts cast no shadow. */
const NO_SHADOW = new Set(['Pilot_Cyan_Glow', 'Pilot_Eye_Spark', 'Pilot_Eye', 'Pilot_Mouth']);

const DOWN = new THREE.Vector3(0, -1, 0);
const FWD = new THREE.Vector3(0, 0, 1);
const AX = new THREE.Vector3(1, 0, 0);
const AY = new THREE.Vector3(0, 1, 0);
const AZ = new THREE.Vector3(0, 0, 1);
const _d = new THREE.Vector3();
const _p = new THREE.Vector3();
const _t = new THREE.Vector3();
const _k = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _e = new THREE.Euler();
const _a = new THREE.Vector3();
const _f = new THREE.Vector3();
const _h = new THREE.Vector3();
const _s = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _hq = new THREE.Quaternion();
const _pq = new THREE.Quaternion();
const _hpos = new THREE.Vector3();
const _ppos = new THREE.Vector3();

/** A rotation as Blender gives it (XYZ Euler, degrees, z up), in the game's axes. */
function blender(x: number, y: number, z: number): THREE.Quaternion {
  const r = THREE.MathUtils.degToRad;
  // Blender: Rz · Ry · Rx; its X, Y, Z axes are the game's x, -z, y
  return new THREE.Quaternion().setFromAxisAngle(AY, r(z))
    .multiply(new THREE.Quaternion().setFromAxisAngle(AZ, -r(y)))
    .multiply(new THREE.Quaternion().setFromAxisAngle(AX, r(x)));
}

// The riding stance of the designer's renders (tenza_ride.blend: the pilot
// on the VOLT-X), in the rider's frame: side-on on the deck (turned a quarter
// left, the left foot towards the nose), feet wide apart on the two grip
// pads, knees bent, torso leaning and turned towards the nose, head looking
// ahead, left arm reaching forwards, right arm out behind.
const RIDE_YAW = Math.PI / 2;
const RIDE_TORSO_Y = 1.08;
const RIDE_TORSO = blender(10, 0, -15);
const RIDE_HEAD = blender(4, 0, -55);
/** Arms: their rotation in the stance, from the one the model is built with. */
const RIDE_ARM = [
  blender(-20, 50, -15).multiply(blender(0, 10, 0).invert()),
  blender(15, -35, -15).multiply(blender(0, -10, 0).invert()),
];
const RIDE_HIP = new THREE.Vector3(0.12, 0.78, 0);
const RIDE_ANKLE = new THREE.Vector3(0.45, ANKLE_Y, -0.06);
/** Getting on / off the deck: the body turns into (out of) the stance in this time (s). */
const STANCE_TIME = 0.4;
// Facing the front (a self-balancing board on two wheels, the RIDE-X): one
// foot on each pad, knees a little bent, the body leaning into the speed (it
// is what makes such a board go), arms loose and a little out.
const FACE_TORSO_Y = 1.19;
const FACE_FOOT_X = 0.17;
// The phone in the right hand (the arm at -x: the rider faces +z): held in
// front of the chest a little to the right, the elbow down and out, the palm
// turned up under it, the head bent down 25-30° and turned towards it.
/** The palm (the glove's middle) when holding the phone, in the torso's frame. */
const PHONE_PALM = new THREE.Vector3(-0.2, 0.13, 0.33);
/** Where the elbow points (torso frame): down, out and a little back. */
const PHONE_ELBOW = new THREE.Vector3(-0.55, -1, -0.3).normalize();
/** Head bent down to the phone (rad). */
const PHONE_HEAD_DOWN = 0.5;
/** The forearm turned so the palm faces up under the phone (rad, about its own axis). */
export const PHONE_TWIST = 1.2;
/** The phone rests on the palm: its back this far from the glove's middle, towards the eyes (m). */
export const PALM_FRONT = 0.045;
/** The screen faces this point (torso frame: under the chin): tilted back about 45°, as a phone is held. */
const PHONE_FACE = new THREE.Vector3(0, 0.42, 0.12);
/** The right front pocket, on the thigh (thigh frame): where the phone comes out of. */
const POCKET = new THREE.Vector3(-0.08, -0.1, 0.07);
/** Taking it out: the phone goes from the pocket to the hand in this part of the move. */
const POCKET_OUT = 0.45;

/** Where every joint is: the torso, and the rotations and targets hanging from it. */
class Pose {
  torso = new THREE.Vector3(0, TORSO_Y, 0);
  torsoQ = new THREE.Quaternion();
  headQ = new THREE.Quaternion();
  armQ = [new THREE.Quaternion(), new THREE.Quaternion()];
  foreQ = [new THREE.Quaternion(), new THREE.Quaternion()];
  hip = [new THREE.Vector3(), new THREE.Vector3()];
  ankle = [new THREE.Vector3(), new THREE.Vector3()];
  /** The whole body turned on the deck (side-on stance). */
  yaw = 0;

  copy(p: Pose): this {
    this.torso.copy(p.torso);
    this.torsoQ.copy(p.torsoQ);
    this.headQ.copy(p.headQ);
    for (let i = 0; i < 2; i++) {
      this.armQ[i].copy(p.armQ[i]);
      this.foreQ[i].copy(p.foreQ[i]);
      this.hip[i].copy(p.hip[i]);
      this.ankle[i].copy(p.ankle[i]);
    }
    this.yaw = p.yaw;
    return this;
  }

  /** The same pose mirrored left ↔ right (the other foot in front). */
  mirror(): this {
    this.torso.x = -this.torso.x;
    mirrorQ(this.torsoQ);
    mirrorQ(this.headQ);
    const a0 = this.armQ[0].clone(), f0 = this.foreQ[0].clone(), h0 = this.hip[0].clone(), k0 = this.ankle[0].clone();
    this.armQ[0].copy(mirrorQ(this.armQ[1]));
    this.armQ[1].copy(mirrorQ(a0));
    this.foreQ[0].copy(mirrorQ(this.foreQ[1]));
    this.foreQ[1].copy(mirrorQ(f0));
    this.hip[0].copy(this.hip[1]).setX(-this.hip[1].x);
    this.hip[1].copy(h0).setX(-h0.x);
    this.ankle[0].copy(this.ankle[1]).setX(-this.ankle[1].x);
    this.ankle[1].copy(k0).setX(-k0.x);
    this.yaw = -this.yaw;
    return this;
  }

  /** `a` blended into `b` (t: 0 → a, 1 → b). */
  mix(a: Pose, b: Pose, t: number): this {
    this.torso.lerpVectors(a.torso, b.torso, t);
    this.torsoQ.slerpQuaternions(a.torsoQ, b.torsoQ, t);
    this.headQ.slerpQuaternions(a.headQ, b.headQ, t);
    for (let i = 0; i < 2; i++) {
      this.armQ[i].slerpQuaternions(a.armQ[i], b.armQ[i], t);
      this.foreQ[i].slerpQuaternions(a.foreQ[i], b.foreQ[i], t);
      this.hip[i].lerpVectors(a.hip[i], b.hip[i], t);
      this.ankle[i].lerpVectors(a.ankle[i], b.ankle[i], t);
    }
    this.yaw = a.yaw + (b.yaw - a.yaw) * t;
    return this;
  }
}

interface Leg {
  thigh: THREE.Group;
  knee: THREE.Group;
  foot: THREE.Group;
}
interface Arm {
  arm: THREE.Group;
  fore: THREE.Group;
}

/** What PlayerModel tells the rider each frame. */
export interface PilotMotion {
  dt: number;
  /** On the deck (else on foot). */
  mounted: boolean;
  /** Crouch with the speed, 0…1.3 (more in the air). */
  crouch: number;
  /** Board pitch (rad): the body leans with it. */
  pitch: number;
  /** Small arm sway at speed (rad). */
  sway: number;
  airborne: boolean;
  /** Walking cycle phase, and whether the rider walks. */
  phase: number;
  walking: boolean;
  /** How high the body rises at this step (the feet stay on the ground). */
  bob: number;
  /** Riding facing the front, one foot on each side (|x| of the feet): a board on two wheels. */
  facing?: number;
  /** Leaning into the push on the deck: forwards (+) when speeding up, back (-) when braking (rad). */
  drive?: number;
  /** Fighting for the balance, 0 … 1: the arms wave out. */
  flail?: number;
  /** Self-balancing board: how far the body rocks forwards (+) or backwards (-), rad. */
  balance?: number;
  /** The phone in the right hand: 0 put away … 1 held in front of the chest, looked at (eased). */
  phone?: number;
  /** Looking up from the phone to the road (0 … 1), at speed or on autopilot. */
  glance?: number;
  /**
   * Side-on stance with the left foot towards the nose (regular; the
   * default stance has the right foot there: goofy): the body mirrored.
   */
  regular?: boolean;
  /** Holding the e-skate's remote in the right hand (the remote slot is placed on the palm). */
  remote?: boolean;
}

/** A rotation mirrored in the body's middle plane (x → -x). */
const mirrorQ = (q: THREE.Quaternion) => q.set(q.x, -q.y, -q.z, q.w);

/** Balance spring (stiffness, damping): under-damped (ζ ≈ 0.4), it rocks then settles. */
const BALANCE_K = 55;
const BALANCE_C = 6;

/**
 * Self-balancing board (RIDE-X): the rider rocks forwards when the board
 * speeds up and backwards when it brakes (signed speed: backing up leans the
 * other way), overshoots a little and settles, like on a real one.
 */
export class RiderBalance {
  /** Body angle (rad, + forwards) and its rate. */
  angle = 0;
  private rate = 0;
  private accel = 0;
  private lastSpeed: number | null = null;

  reset() {
    this.angle = this.rate = this.accel = 0;
    this.lastSpeed = null;
  }

  /** `speed` in m/s, signed; returns the angle. */
  update(dt: number, speed: number): number {
    const h = Math.min(0.05, Math.max(0, dt));
    if (this.lastSpeed === null || h <= 0) {
      this.lastSpeed = speed;
      return this.angle;
    }
    const acc = (speed - this.lastSpeed) / h;
    this.lastSpeed = speed;
    this.accel += (THREE.MathUtils.clamp(acc, -12, 12) - this.accel) * (1 - Math.exp(-h * 6));
    const target = THREE.MathUtils.clamp(this.accel * 0.07, -0.32, 0.26);
    this.rate += (BALANCE_K * (target - this.angle) - BALANCE_C * this.rate) * h;
    this.angle = THREE.MathUtils.clamp(this.angle + this.rate * h, -0.4, 0.34);
    return this.angle;
  }
}

/** One rider, posed each frame by PlayerModel. */
export class PilotRig {
  readonly group = new THREE.Group();
  readonly torso = new THREE.Group();
  readonly head = new THREE.Group();
  private spikes = new THREE.Group();
  private arms: Arm[] = [];
  private legs: Leg[] = [];
  private a = new Pose();
  private b = new Pose();
  /** The phone pose, blended over the others. */
  private c = new Pose();
  /** The phone (PhoneModel), put in the right hand by `pose`: this group is where it is. */
  readonly phoneSlot = new THREE.Group();
  /** The e-skate's remote, in the right hand while riding it (its frame: y along the forearm, out of the fist). */
  readonly remoteSlot = new THREE.Group();
  /** The phone's grip point (the palm holds it there) and its pocket edge, from its middle (the slot's frame). */
  readonly phoneGrip = new THREE.Vector3(0, -0.04, -0.006);
  readonly phonePocket = new THREE.Vector3(0, -0.105, 0);
  /** Right arm (index 0): upper arm (its direction as built, length), the glove's middle from the elbow, the forearm's direction as built. */
  readonly elbowVec: THREE.Vector3;
  readonly palm: THREE.Vector3;
  readonly foreRest: THREE.Vector3;
  private upperRest: THREE.Vector3;
  private upperLen: number;
  private foreLen: number;
  /** The pose shown, and the one the rider was in when the fall began. */
  private now = new Pose();
  private fallFrom = new Pose();
  private falling = false;
  /** 0 on foot … 1 in the riding stance. */
  private stance = 0;

  /** This rider's own materials (its colours can be its own). */
  private mats: Record<string, THREE.Material>;
  private lookKey = '';

  constructor(t: PilotTemplate, shadows: boolean) {
    const mats = Object.fromEntries(Object.entries(materials()).map(([k, m]) => [k, m.clone()]));
    this.mats = mats;
    const fill = (g: THREE.Object3D, parts: Part[]) => {
      for (const p of parts) {
        const m = new THREE.Mesh(p.geo, mats[p.mat] ?? mats.Pilot_Jacket);
        m.castShadow = shadows && !NO_SHADOW.has(p.mat);
        g.add(m);
      }
      return g;
    };
    fill(this.torso, t.torso);
    fill(this.head, t.head);
    this.head.add(fill(this.spikes, t.spikes));
    this.group.add(this.torso, this.head);
    for (let i = 0; i < 2; i++) {
      const arm = fill(new THREE.Group(), t.upperArm[i]) as THREE.Group;
      const fore = fill(new THREE.Group(), t.forearm[i]) as THREE.Group;
      fore.position.copy(t.elbow[i]);
      arm.add(fore);
      this.group.add(arm);
      this.arms.push({ arm, fore });
      const thigh = fill(new THREE.Group(), t.thigh[i]) as THREE.Group;
      const knee = fill(new THREE.Group(), t.shin[i]) as THREE.Group;
      const foot = fill(new THREE.Group(), t.foot[i]) as THREE.Group;
      knee.position.y = -THIGH;
      foot.position.y = -SHIN;
      thigh.add(knee);
      knee.add(foot);
      this.group.add(thigh);
      this.legs.push({ thigh, knee, foot });
    }
    // The right arm's measures (holding the phone)
    this.elbowVec = t.elbow[0].clone();
    this.upperLen = this.elbowVec.length();
    this.upperRest = this.elbowVec.clone().normalize();
    const glove = t.forearm[0].filter((p) => p.mat === 'Pilot_Glove');
    const box = new THREE.Box3();
    for (const p of glove) {
      p.geo.computeBoundingBox();
      box.union(p.geo.boundingBox!);
    }
    this.palm = glove.length ? box.getCenter(new THREE.Vector3()) : new THREE.Vector3(-0.056, -0.318, 0.092);
    this.foreLen = this.palm.length();
    this.foreRest = this.palm.clone().normalize();
    this.phoneSlot.visible = false;
    this.group.add(this.phoneSlot);
    this.remoteSlot.visible = false;
    this.group.add(this.remoteSlot);
  }

  /** A copy of the right forearm and glove, in this rider's colours (first person: the hand holding the phone). */
  forearmCopy(): THREE.Group {
    const g = new THREE.Group();
    for (const c of this.arms[0].fore.children) {
      const m = c as THREE.Mesh;
      if (!m.isMesh) continue;
      const k = new THREE.Mesh(m.geometry, m.material);
      k.position.copy(m.position);
      k.quaternion.copy(m.quaternion);
      g.add(k);
    }
    return g;
  }

  /** The rider's looks: the colour of each part (skin, hair, jacket…). */
  setLook(look: CharacterLook) {
    const key = LOOK_PARTS.map((p) => look[p]).join();
    if (key === this.lookKey) return;
    this.lookKey = key;
    for (const part of LOOK_PARTS) {
      const m = this.mats[LOOK_MATERIALS[part]] as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial | undefined;
      m?.color.set(look[part]);
    }
  }

  /** Under a helmet the hair spikes are not drawn. */
  set helmet(on: boolean) {
    this.spikes.visible = !on;
  }

  /**
   * Leg from the hip to the ankle, the knee bending forwards (two-bone IK);
   * the foot stays square with the rider.
   */
  private reach(leg: Leg, hip: THREE.Vector3, ankle: THREE.Vector3) {
    _d.subVectors(ankle, hip);
    const dist = THREE.MathUtils.clamp(_d.length(), 0.25, LEG - 1e-4);
    _d.normalize();
    // forwards, square to the hip → ankle line: where the knee goes
    _p.copy(FWD).addScaledVector(_d, -_d.dot(FWD)).normalize();
    const cosA = THREE.MathUtils.clamp((THIGH * THIGH + dist * dist - SHIN * SHIN) / (2 * THIGH * dist), -1, 1);
    _t.copy(_d).multiplyScalar(cosA).addScaledVector(_p, Math.sqrt(1 - cosA * cosA));
    _k.copy(hip).addScaledVector(_t, THIGH);
    leg.thigh.position.copy(hip);
    leg.thigh.quaternion.setFromUnitVectors(DOWN, _t);
    // shin direction, seen from the thigh
    _p.copy(hip).addScaledVector(_d, dist).sub(_k).normalize();
    _q.copy(leg.thigh.quaternion).invert();
    leg.knee.quaternion.setFromUnitVectors(DOWN, _p.applyQuaternion(_q));
    leg.foot.quaternion.copy(leg.thigh.quaternion).multiply(leg.knee.quaternion).invert();
  }

  /** Puts every part where `p` says: head and shoulders ride on the torso. */
  private apply(p: Pose) {
    this.now.copy(p);
    this.group.rotation.set(0, p.yaw, 0);
    this.torso.position.copy(p.torso);
    this.torso.quaternion.copy(p.torsoQ);
    this.head.position.set(0, NECK, 0).applyQuaternion(p.torsoQ).add(p.torso);
    this.head.quaternion.copy(p.headQ);
    this.arms.forEach(({ arm, fore }, i) => {
      arm.position.set((i ? 1 : -1) * SHOULDER_X, SHOULDER_Y, 0).applyQuaternion(p.torsoQ).add(p.torso);
      arm.quaternion.copy(p.armQ[i]);
      fore.quaternion.copy(p.foreQ[i]);
    });
    this.legs.forEach((leg, i) => this.reach(leg, p.hip[i], p.ankle[i]));
  }

  /** Torso upright (tilted forwards by `tilt`), hips under it. */
  private upright(p: Pose, tilt: number) {
    p.torso.set(0, TORSO_Y, 0);
    p.torsoQ.setFromAxisAngle(AX, tilt);
    p.headQ.identity();
    for (let i = 0; i < 2; i++) p.hip[i].set((i ? 1 : -1) * HIP_X, HIP_Y, 0).applyQuaternion(p.torsoQ).add(p.torso);
    p.yaw = 0;
  }

  /** On foot: standing, or the walking cycle (legs stepping under the hips, arms swinging). */
  private walkPose(p: Pose, m: PilotMotion) {
    const w = m.walking ? 1 : 0;
    this.upright(p, 0.08 * w);
    const swing = Math.sin(m.phase) * 0.55 * w;
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      const ax = side * swing * 0.8;
      p.armQ[i].setFromEuler(_e.set(ax, 0, side * 0.03));
      p.foreQ[i].setFromAxisAngle(AX, -0.15 - 0.3 * Math.max(0, -ax));
      const lift = 0.08 * Math.max(0, side * Math.cos(m.phase)) * w;
      p.ankle[i].set(side * 0.14, ANKLE_Y + lift - m.bob, side * 0.2 * Math.sin(m.phase) * w);
    }
  }

  /**
   * On the deck: the stance of the renders, a little lower and leaning
   * towards the nose with the speed (and the board's pitch), feet planted.
   */
  private ridePose(p: Pose, m: PilotMotion) {
    const drop = 0.06 * m.crouch;
    const lean = 0.1 * m.crouch + m.pitch * 0.5 + (m.drive ?? 0);
    p.torso.set(0, RIDE_TORSO_Y - drop, 0);
    // the nose is on the left (-x): leaning there turns the torso about z
    p.torsoQ.setFromAxisAngle(AZ, lean).multiply(RIDE_TORSO);
    p.headQ.setFromAxisAngle(AZ, lean * 0.5).multiply(RIDE_HEAD);
    const lift = (m.airborne ? 0.35 : 0) + (m.flail ?? 0) * 0.7;
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      // in the air (and fighting for the balance) the arms rise out; at speed they sway a little
      p.armQ[i].setFromAxisAngle(AZ, side * lift).multiply(_q2.setFromAxisAngle(AX, side * m.sway)).multiply(RIDE_ARM[i]);
      p.foreQ[i].setFromAxisAngle(AX, -0.15 * m.crouch);
      p.hip[i].set(side * RIDE_HIP.x, RIDE_HIP.y - drop, RIDE_HIP.z);
      p.ankle[i].set(side * RIDE_ANKLE.x, RIDE_ANKLE.y, RIDE_ANKLE.z);
    }
    p.yaw = RIDE_YAW;
  }

  /**
   * Facing the front on a board on two wheels: feet side by side on the pads,
   * knees a little bent (more with the speed), leaning into the speed and
   * the board's pitch, head up, arms loose (out in the air, swaying at speed).
   */
  private facePose(p: Pose, m: PilotMotion) {
    // Balancing: leaning into the acceleration (forwards) or the braking
    // (backwards), the hips going the other way, knees bending a little more
    // and the arms swinging out in front to catch the balance when leaning back
    const bal = m.balance ?? 0;
    const drop = 0.05 * m.crouch + Math.abs(bal) * 0.12;
    const lean = 0.05 + 0.07 * m.crouch + m.pitch * 0.7 + bal;
    p.torso.set(0, FACE_TORSO_Y - drop, -bal * 0.14);
    p.torsoQ.setFromAxisAngle(AX, lean);
    p.headQ.setFromAxisAngle(AX, 0.04 - lean * 0.6);
    const lift = (m.airborne ? 0.5 : 0) + (m.flail ?? 0) * 0.6;
    const foot = m.facing ?? FACE_FOOT_X;
    const reach = Math.min(0, bal) * 1.6 + Math.max(0, bal) * 0.5;
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      p.armQ[i].setFromEuler(_e.set(-0.12 + reach + side * m.sway, 0, side * (0.2 + lift + Math.abs(bal) * 0.5)));
      p.foreQ[i].setFromAxisAngle(AX, -0.35 - 0.1 * m.crouch);
      p.hip[i].set(side * HIP_X, HIP_Y, 0).applyQuaternion(p.torsoQ).add(p.torso);
      p.ankle[i].set(side * foot, ANKLE_Y, 0.02);
    }
    p.yaw = 0;
  }

  /**
   * Holding the phone (arm 0, the right one): the palm in front of the chest
   * (two-bone IK, the elbow down and out, the forearm turned palm up), the
   * head turned to the phone and bent down (`glance`: back up to the road).
   */
  private phonePose(p: Pose, glance: number) {
    const tq = p.torsoQ;
    _s.set(-SHOULDER_X, SHOULDER_Y, 0).applyQuaternion(tq).add(p.torso);
    _t.copy(PHONE_PALM).applyQuaternion(tq).add(p.torso);
    _h.copy(PHONE_ELBOW).applyQuaternion(tq);
    const l1 = this.upperLen, l2 = this.foreLen;
    _d.subVectors(_t, _s);
    const dist = THREE.MathUtils.clamp(_d.length(), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
    _d.normalize();
    // the bend's plane: towards the elbow's direction, square to the shoulder → palm line
    _p.copy(_h).addScaledVector(_d, -_h.dot(_d)).normalize();
    const cosA = THREE.MathUtils.clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
    _a.copy(_d).multiplyScalar(cosA).addScaledVector(_p, Math.sqrt(1 - cosA * cosA));
    p.armQ[0].setFromUnitVectors(this.upperRest, _a);
    // forearm: elbow → palm, seen from the upper arm, then turned palm up
    _k.copy(_s).addScaledVector(_a, l1);
    _f.copy(_s).addScaledVector(_d, dist).sub(_k).normalize();
    _q.copy(p.armQ[0]).invert();
    _f.applyQuaternion(_q);
    p.foreQ[0].setFromUnitVectors(this.foreRest, _f).multiply(_q2.setFromAxisAngle(this.foreRest, PHONE_TWIST));
    // head: towards the phone, bent down to it
    _v.set(0, NECK, 0).applyQuaternion(tq).add(p.torso);
    _q.setFromAxisAngle(AY, Math.atan2(_t.x - _v.x, _t.z - _v.z)).multiply(_q2.setFromAxisAngle(AX, PHONE_HEAD_DOWN));
    p.headQ.slerp(_q, 1 - THREE.MathUtils.clamp(glance, 0, 1));
  }

  /**
   * Where the phone is: on the palm, its screen towards the eyes and upright
   * for them; taking it out, it comes from the right front pocket (upside
   * down along the thigh) to the hand.
   */
  private placePhone(p: Pose, show: number) {
    const slot = this.phoneSlot;
    slot.visible = show > 0;
    if (show <= 0) return;
    const tq = p.torsoQ;
    // palm: shoulder → elbow → glove's middle
    _s.set(-SHOULDER_X, SHOULDER_Y, 0).applyQuaternion(tq).add(p.torso);
    _k.copy(this.elbowVec).applyQuaternion(p.armQ[0]).add(_s);
    _q.copy(p.armQ[0]).multiply(p.foreQ[0]);
    _t.copy(this.palm).applyQuaternion(_q).add(_k);
    // the screen towards the face (tilted back), upright for the eyes
    _a.copy(PHONE_FACE).applyQuaternion(tq).add(p.torso);
    _z.subVectors(_a, _t).normalize();
    _y.set(0, 1, 0).applyQuaternion(tq);
    _y.addScaledVector(_z, -_y.dot(_z)).normalize();
    _x.crossVectors(_y, _z);
    _hq.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
    _hpos.copy(_t).addScaledVector(_z, PALM_FRONT).sub(_v.copy(this.phoneGrip).applyQuaternion(_hq));
    if (show >= POCKET_OUT) {
      slot.position.copy(_hpos);
      slot.quaternion.copy(_hq);
      return;
    }
    // in the pocket: upside down along the thigh, the screen outwards
    const thigh = this.legs[0].thigh;
    _y.set(0, -1, 0).applyQuaternion(thigh.quaternion);
    _z.set(-1, 0, 0).applyQuaternion(thigh.quaternion);
    _x.crossVectors(_y, _z);
    _pq.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
    _ppos.copy(POCKET).applyQuaternion(thigh.quaternion).add(thigh.position).sub(_v.copy(this.phonePocket).applyQuaternion(_pq));
    const t = THREE.MathUtils.smoothstep(show, 0, POCKET_OUT);
    slot.position.lerpVectors(_ppos, _hpos, t);
    slot.quaternion.slerpQuaternions(_pq, _hq, t);
  }

  /** Riding or on foot; getting on or off, the body turns into (out of) the stance; the phone in the hand over it. */
  pose(m: PilotMotion) {
    this.falling = false;
    this.stance = THREE.MathUtils.clamp(this.stance + (m.mounted ? 1 : -1) * (m.dt / STANCE_TIME), 0, 1);
    const k = this.stance * this.stance * (3 - 2 * this.stance);
    const ride = (p: Pose) => {
      if (m.facing) this.facePose(p, m);
      else {
        this.ridePose(p, m);
        if (m.regular) p.mirror();
      }
    };
    if (k <= 0) this.walkPose(this.a, m);
    else if (k >= 1) ride(this.a);
    else {
      this.walkPose(this.a, m);
      ride(this.b);
      this.a.mix(this.a, this.b, k);
    }
    const phone = THREE.MathUtils.clamp(m.phone ?? 0, 0, 1);
    if (phone > 0) {
      this.c.copy(this.a);
      this.phonePose(this.c, m.glance ?? 0);
      this.a.mix(this.a, this.c, phone);
    }
    this.apply(this.a);
    this.placePhone(this.a, phone);
    this.placeRemote(this.a, Boolean(m.remote) && phone <= 0);
  }

  /** The remote in the right fist: on the palm, along the forearm. */
  private placeRemote(p: Pose, show: boolean) {
    const slot = this.remoteSlot;
    slot.visible = show;
    if (!show) return;
    _s.set(-SHOULDER_X, SHOULDER_Y, 0).applyQuaternion(p.torsoQ).add(p.torso);
    _k.copy(this.elbowVec).applyQuaternion(p.armQ[0]).add(_s);
    _q.copy(p.armQ[0]).multiply(p.foreQ[0]);
    _t.copy(this.palm).applyQuaternion(_q).add(_k);
    slot.position.copy(_t);
    // y along the forearm (elbow → fist), the screen turned up towards the eyes
    _y.copy(this.foreRest).applyQuaternion(_q).normalize();
    _z.set(0, 1, 0).addScaledVector(_y, -_y.y);
    if (_z.lengthSq() < 1e-4) _z.set(0, 0, 1);
    _z.normalize();
    _x.crossVectors(_y, _z);
    slot.quaternion.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
  }

  /**
   * Falling: `ease` 0…1 through the fall (from the pose the rider was in),
   * `lying` 0…1 on the ground (back to 0 as the rider gets up, on foot).
   */
  fall(lying: number, ease: number) {
    if (!this.falling) {
      this.fallFrom.copy(this.now);
      this.falling = true;
    }
    this.stance = 0;
    // (a fall: the phone is away at once, the remote stays in the hand)
    this.phoneSlot.visible = false;
    const p = this.b;
    this.upright(p, 0);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      // arms thrown out, legs swinging apart
      p.armQ[i].setFromEuler(_e.set((i ? -1.0 : -1.2) * lying, 0, side * 0.8 * lying));
      p.foreQ[i].setFromAxisAngle(AX, -0.15 - 0.4 * lying);
      _e.set((i ? -0.3 : 0.5) * lying, 0, 0);
      p.ankle[i].set(0, -0.83, 0).applyEuler(_e).add(p.hip[i]);
    }
    this.apply(ease < 1 ? this.a.mix(this.fallFrom, p, ease) : p);
  }
}
