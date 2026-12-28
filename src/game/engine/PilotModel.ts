// The rider (the player's pilot, and the other players'): the designer's
// TENZA character (perso_01_modele.py in Blender: black tech jacket with cyan
// neon piping, black tee under a white chest plate, cyan visor, cargo
// trousers with straps and knee pads, fingerless gloves, white sneakers on
// glowing soles), posed by the game:
// - geometry: the .glb embedded in the code (src/assets/models/pilotModel.ts,
//   see scripts/pilot-export.py and scripts/pilot-asset.mjs), read with no
//   network request and no WebAssembly (the claude.ai page refuses both);
// - materials: those of the model (colours, roughness, clear coats; the cyan
//   neon and the green logo glowing; lips and mouth drawn on the face where
//   the model draws them);
// - joints: one skin over 12 bones (torso, head, upper arms, forearms,
//   thighs, shins, feet) carrying the designer's own weights: the jacket and
//   the trousers bend at the shoulders, elbows, hips and knees (the knees:
//   two-bone IK, feet flat);
// - on the deck: the riding stance of the designer's renders (tenza_ride.blend,
//   the pilot on the VOLT-X): side-on, feet wide apart, knees bent, head
//   looking ahead; a little lower and leaning towards the nose with the
//   speed. On a board on two wheels (the RIDE-X) the rider faces the front,
//   one foot on each pad. On foot the legs step under the hips; getting on
//   or off, the body turns into or out of the stance.
// The procedural rider of PlayerModel stays until the model is read (or if
// it cannot be).
import * as THREE from 'three';
import type { FallFrame, FallMode } from './FallMotion';
import { ARREST_DATA, ARREST_FPS, ARREST_FRAMES, ARREST_STRIDE } from './arrestMotion';
import { LOOK_PARTS, type CharacterLook, type LookPart } from '../../data/character';

// The model's joints, glTF axes (y up, the rider faces +z), as built.
// Side -1: the rider's right; side +1: the left.
/**
 * The model is slim: the game fills it out to a sturdier build (same 1.80 m,
 * same head), each part thickened around its bone, the shoulders and hips
 * wider (the limbs follow them out). Torso: across, front to back.
 */
const BODY_X = 1.22;
const BODY_Z = 1.18;
/** Limbs: how much thicker around their bone (the hands and shoes only a little). */
const THICK = { upperArm: 1.25, forearm: 1.2, hand: 1.06, thigh: 1.22, shin: 1.2, foot: 1.08 };
/** The model's own shoulders, hips, knees and ankles (half widths). */
const MODEL_SHOULDER_X = 0.17;
const MODEL_HIP_X = 0.092;
const MODEL_KNEE = new THREE.Vector3(0.105, 0.5, 0.008);
const MODEL_ANKLE_X = 0.115;
const TORSO_Y = 1.235;
/** Head pivot (the neck) above the torso's. */
const NECK = 0.295;
/** Shoulders: half width, height above the torso pivot. */
const SHOULDER_X = MODEL_SHOULDER_X * BODY_X;
const SHOULDER_Y = 0.18;
/** Hips: half width, depth under the torso pivot. */
const HIP_X = MODEL_HIP_X * BODY_X;
const HIP_Y = -0.3;
/** Ankles as built (the soles on the ground under them). */
const ANKLE_X = MODEL_ANKLE_X + HIP_X - MODEL_HIP_X;
const ANKLE_Y = 0.09;
const ANKLE_Z = -0.018;
const THIGH = 0.4353;
const SHIN = 0.411;
const LEG = THIGH + SHIN;
/** The upper arm as built: 30° out from the body (A-pose); its length; the forearm (to the wrist). */
const ARM_DIR = new THREE.Vector3(0.5, -0.866, 0.02).normalize();
const UPPER_ARM = 0.29;
const FORE_DIR = new THREE.Vector3(0.45, -0.885, 0.12).normalize();
const FOREARM = 0.255;
/** At rest the game holds the arms hanging 10° out (the A-pose turned down to it). */
const ARM_REST = THREE.MathUtils.degToRad(10);

export interface Part {
  geo: THREE.BufferGeometry;
  mat: string;
}
type Pair<T> = [T, T];
interface PilotTemplate {
  /** The whole rider, one skinned geometry per material (the rider's frame, as built). */
  skin: Part[];
  /** Each bone as built (the rider's frame): the skin's bind pose. */
  bind: THREE.Matrix4[];
  /** Elbow, from the shoulder (the upper arm's frame). */
  elbow: Pair<THREE.Vector3>;
  /** The right forearm, its sleeve and glove (the forearm's frame): the hand holding the phone in first person. */
  forearm: Part[];
}

/** The skin's bones, in the .glb (scripts/pilot-export.py) and in the game: [right, left] for the pairs. */
const BONES = ['Torso', 'Head', 'UpperArm_R', 'UpperArm_L', 'Forearm_R', 'Forearm_L', 'Thigh_R', 'Thigh_L', 'Shin_R', 'Shin_L', 'Foot_R', 'Foot_L'];
const FOREARM_R = 4;

/** The model's materials, gathered into the game's (fewer draw calls). */
const MATERIAL_OF: Record<string, string> = {
  Peau_Visage: 'Pilot_Face', Peau_Mains: 'Pilot_Skin', Cheveux_Boucles: 'Pilot_Hair',
  Veste_Tech_Noire: 'Pilot_Jacket', Veste_Bord_Cotes: 'Pilot_Jacket', Veste_Doublure: 'Pilot_Jacket',
  Veste_Panneaux_Tech: 'Pilot_Panel', Genouilleres_Noir_Rigide: 'Pilot_Panel', Gants_Plaque: 'Pilot_Panel', Visiere_Monture_Noire: 'Pilot_Panel',
  Sangles_Poches_Noir: 'Pilot_Strap', Baskets_Noir: 'Pilot_Strap', Semelle_Gomme: 'Pilot_Strap',
  Tshirt_Noir: 'Pilot_Shirt', Panneau_Poitrine_Blanc: 'Pilot_Plate', Logo_TENZA_Vert: 'Pilot_Logo', Neon_Cyan: 'Pilot_Cyan_Glow',
  Pantalon_Tech_Gris: 'Pilot_Pants', Pantalon_Bord_Cotes: 'Pilot_Pants', Metal_Boucles: 'Pilot_Gunmetal', Gants_Noirs: 'Pilot_Glove',
  Baskets_Blanc: 'Pilot_Shoe', Baskets_Gris: 'Pilot_Shoe_Trim', Semelle_Intermediaire: 'Pilot_Sole', Visiere_Verre_Cyan: 'Pilot_Visor',
};

const DOWN = new THREE.Vector3(0, -1, 0);
const FWD = new THREE.Vector3(0, 0, 1);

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

const _ld = new THREE.Vector3();
const _lp = new THREE.Vector3();
const _lt = new THREE.Vector3();
const _lk = new THREE.Vector3();
const _lq = new THREE.Quaternion();

/** Leg from the hip to the ankle, the knee bending forwards (two-bone IK): the thigh's rotation, and the knee's from the thigh. */
function solveLeg(hip: THREE.Vector3, ankle: THREE.Vector3, thighQ: THREE.Quaternion, kneeQ: THREE.Quaternion) {
  _ld.subVectors(ankle, hip);
  const dist = THREE.MathUtils.clamp(_ld.length(), 0.25, LEG - 1e-4);
  _ld.normalize();
  // forwards, square to the hip → ankle line: where the knee goes
  _lp.copy(FWD).addScaledVector(_ld, -_ld.dot(FWD)).normalize();
  const cosA = THREE.MathUtils.clamp((THIGH * THIGH + dist * dist - SHIN * SHIN) / (2 * THIGH * dist), -1, 1);
  _lt.copy(_ld).multiplyScalar(cosA).addScaledVector(_lp, Math.sqrt(1 - cosA * cosA));
  _lk.copy(hip).addScaledVector(_lt, THIGH);
  thighQ.setFromUnitVectors(DOWN, _lt);
  // shin direction, seen from the thigh
  _lp.copy(hip).addScaledVector(_ld, dist).sub(_lk).normalize();
  _lq.copy(thighQ).invert();
  kneeQ.setFromUnitVectors(DOWN, _lp.applyQuaternion(_lq));
}

/** The upper arm at rest (hanging 10° out), side -1 / +1. */
const armRest = (side: number) => new THREE.Vector3(side * Math.sin(ARM_REST), -Math.cos(ARM_REST), 0);

let arrestValues: Int16Array | null = null;
/** The arrested rider `t` s into the officer's animation (hands up, turned to the handcuffs), into `p`. */
function arrestPose(p: Pose, q: Pose, t: number): Pose {
  arrestValues ??= new Int16Array(Uint8Array.from(atob(ARREST_DATA), (c) => c.charCodeAt(0)).buffer);
  const at = Math.max(0, Math.min(ARREST_FRAMES - 1.001, t * ARREST_FPS)), f = Math.floor(at);
  const read = (o: Pose, frame: number) => {
    let i = frame * ARREST_STRIDE;
    const v = (to: THREE.Vector3) => to.set(arrestValues![i++], arrestValues![i++], arrestValues![i++]).multiplyScalar(1e-4);
    const r = (to: THREE.Quaternion) => to.set(arrestValues![i++], arrestValues![i++], arrestValues![i++], arrestValues![i++]).normalize();
    v(o.torso);
    r(o.torsoQ);
    r(o.headQ);
    for (let a = 0; a < 2; a++) {
      r(o.armQ[a]);
      r(o.foreQ[a]);
    }
    v(o.hip[0]);
    v(o.hip[1]);
    v(o.ankle[0]);
    v(o.ankle[1]);
    o.yaw = 0;
    return o;
  };
  read(p, f);
  return p.mix(p, read(q, f + 1), at - f);
}

/**
 * Where each bone is as built, in the frames the game moves them in: torso,
 * head and feet upright; the arms along the A-pose (the game's rest turned
 * out to it, so at rest they hang down); the legs as the IK sets them.
 */
function bindPose(): THREE.Matrix4[] {
  const one = new THREE.Vector3(1, 1, 1);
  const m: THREE.Matrix4[] = [new THREE.Matrix4().makeTranslation(0, TORSO_Y, 0), new THREE.Matrix4().makeTranslation(0, TORSO_Y + NECK, 0)];
  for (let i = 0; i < 2; i++) {
    const side = i ? 1 : -1;
    const shoulder = new THREE.Vector3(side * SHOULDER_X, TORSO_Y + SHOULDER_Y, 0);
    const dir = ARM_DIR.clone().setX(side * ARM_DIR.x);
    const turn = new THREE.Quaternion().setFromUnitVectors(armRest(side), dir);
    m[2 + i] = new THREE.Matrix4().compose(shoulder, turn, one);
    m[4 + i] = new THREE.Matrix4().compose(shoulder.clone().addScaledVector(dir, UPPER_ARM), turn, one);
    const hip = new THREE.Vector3(side * HIP_X, TORSO_Y + HIP_Y, 0);
    const tq = new THREE.Quaternion();
    const kq = new THREE.Quaternion();
    solveLeg(hip, new THREE.Vector3(side * ANKLE_X, ANKLE_Y, ANKLE_Z), tq, kq);
    m[6 + i] = new THREE.Matrix4().compose(hip, tq, one);
    m[8 + i] = m[6 + i].clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(0, -THIGH, 0), kq, one));
    const ankle = new THREE.Vector3(0, -SHIN, 0).applyMatrix4(m[8 + i]);
    m[10 + i] = new THREE.Matrix4().makeTranslation(ankle.x, ankle.y, ankle.z);
  }
  return m;
}

interface Build {
  pos: number[];
  nor: number[];
  idx: number[];
  si: number[];
  sw: number[];
}
const newBuild = (): Build => ({ pos: [], nor: [], idx: [], si: [], sw: [] });

function geometry(b: Build, skinned: boolean): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
  if (skinned) {
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(b.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(b.sw, 4));
  }
  g.setIndex(b.idx);
  g.computeBoundingSphere();
  return g;
}

/** How one bone fills its part out: about `o`, along `axis`, `scale(along)` = [across, front to back], then moved by `off`. */
interface Fill {
  o: THREE.Vector3;
  axis: THREE.Vector3;
  u: THREE.Vector3;
  v: THREE.Vector3;
  scale: (along: number) => [number, number];
  off: THREE.Vector3;
}

/** The fill of each bone (BONES' order), around the model's own joints. */
function fills(): Fill[] {
  const fill = (o: THREE.Vector3, axis: THREE.Vector3, scale: Fill['scale'], off = new THREE.Vector3(), up = new THREE.Vector3(1, 0, 0)): Fill => {
    const a = axis.clone().normalize();
    const u = up.clone().addScaledVector(a, -up.dot(a)).normalize();
    return { o, axis: a, u, v: new THREE.Vector3().crossVectors(a, u), scale, off };
  };
  const out: Fill[] = [];
  out[0] = fill(new THREE.Vector3(), new THREE.Vector3(0, 1, 0), () => [BODY_X, BODY_Z]);
  out[1] = fill(new THREE.Vector3(), new THREE.Vector3(0, 1, 0), () => [1, 1]);
  for (let i = 0; i < 2; i++) {
    const side = i ? 1 : -1;
    const shoulder = new THREE.Vector3(side * MODEL_SHOULDER_X, TORSO_Y + SHOULDER_Y, 0);
    const arm = new THREE.Vector3(side * (SHOULDER_X - MODEL_SHOULDER_X), 0, 0);
    const dir = ARM_DIR.clone().setX(side * ARM_DIR.x);
    const elbow = shoulder.clone().addScaledVector(dir, UPPER_ARM);
    const t = THICK;
    out[2 + i] = fill(shoulder, dir, () => [t.upperArm, t.upperArm], arm);
    out[4 + i] = fill(elbow, FORE_DIR.clone().setX(side * FORE_DIR.x), (a) => {
      const k = THREE.MathUtils.lerp(t.forearm, t.hand, THREE.MathUtils.smoothstep(a, FOREARM - 0.05, FOREARM + 0.02));
      return [k, k];
    }, arm);
    const hip = new THREE.Vector3(side * MODEL_HIP_X, TORSO_Y + HIP_Y, 0);
    const knee = MODEL_KNEE.clone().setX(side * MODEL_KNEE.x);
    const ankle = new THREE.Vector3(side * MODEL_ANKLE_X, ANKLE_Y, ANKLE_Z);
    const leg = new THREE.Vector3(side * (HIP_X - MODEL_HIP_X), 0, 0);
    out[6 + i] = fill(hip, knee.clone().sub(hip), () => [t.thigh, t.thigh], leg);
    out[8 + i] = fill(knee, ankle.clone().sub(knee), () => [t.shin, t.shin], leg);
    // the sneakers only wider (their soles stay on the ground)
    out[10 + i] = fill(ankle, new THREE.Vector3(0, 1, 0), () => [t.foot, 1], leg, new THREE.Vector3(1, 0, 0));
  }
  return out;
}

const _fr = new THREE.Vector3();
const _fp = new THREE.Vector3();
const _fn = new THREE.Vector3();

/** A vertex (and its normal) filled out by the bones it hangs on: each bone's fill, blended by the weights. */
function fillOut(f: Fill[], p: THREE.Vector3, n: THREE.Vector3, j: number[], w: number[]) {
  _fp.set(0, 0, 0);
  _fn.set(0, 0, 0);
  for (let k = 0; k < 4; k++) {
    if (w[k] <= 0) continue;
    const b = f[j[k]];
    _fr.subVectors(p, b.o);
    const along = _fr.dot(b.axis);
    const [su, sv] = b.scale(along);
    const ru = _fr.dot(b.u);
    const rv = _fr.dot(b.v);
    _fp.addScaledVector(b.o, w[k]).addScaledVector(b.axis, along * w[k]).addScaledVector(b.u, ru * su * w[k]).addScaledVector(b.v, rv * sv * w[k]).addScaledVector(b.off, w[k]);
    // normals: the inverse scale
    _fn.addScaledVector(b.axis, n.dot(b.axis) * w[k]).addScaledVector(b.u, (n.dot(b.u) / su) * w[k]).addScaledVector(b.v, (n.dot(b.v) / sv) * w[k]);
  }
  p.copy(_fp);
  n.copy(_fn).normalize();
}

/** Vertex `i` of a skinned mesh made on the model's rig, as the game's skin: where it is as built, filled out (`v`, `n`), on the game's bones (`j`, `w`). */
function riderVertex(mesh: THREE.SkinnedMesh, joint: number[], fill: Fill[], i: number, v: THREE.Vector3, n: THREE.Vector3, j: number[], w: number[]) {
  const g = mesh.geometry;
  const ia = g.getAttribute('skinIndex');
  const wa = g.getAttribute('skinWeight');
  // where the vertex is as built (whatever the quantization did to the file)
  v.fromBufferAttribute(g.getAttribute('position'), i);
  mesh.applyBoneTransform(i, v).applyMatrix4(mesh.matrixWorld);
  n.fromBufferAttribute(g.getAttribute('normal'), i).transformDirection(mesh.matrixWorld);
  for (let k = 0; k < 4; k++) {
    w[k] = wa.getComponent(i, k);
    j[k] = Math.max(0, joint[ia.getComponent(i, k)] ?? 0);
  }
  const sum = w[0] + w[1] + w[2] + w[3] || 1;
  for (let k = 0; k < 4; k++) w[k] /= sum;
  fillOut(fill, v, n, j, w);
}

/** The model's meshes as the game's skin (one geometry per material), and the right forearm cut out of it. */
function buildTemplate(scene: THREE.Object3D): PilotTemplate {
  scene.updateMatrixWorld(true);
  const bind = bindPose();
  const fill = fills();
  const foreInv = bind[FOREARM_R].clone().invert();
  const foreRot = new THREE.Matrix3().setFromMatrix4(foreInv);
  const skin = new Map<string, Build>();
  const fore = new Map<string, Build>();
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  let found = 0;
  scene.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const mat = MATERIAL_OF[(mesh.material as THREE.Material).name];
    if (!mat) return;
    found++;
    const joint = mesh.skeleton.bones.map((b) => BONES.indexOf(b.name));
    const g = mesh.geometry;
    const pa = g.getAttribute('position');
    const out = skin.get(mat) ?? newBuild();
    skin.set(mat, out);
    const base = out.pos.length / 3;
    const onFore: boolean[] = [];
    for (let i = 0; i < pa.count; i++) {
      const j = [0, 0, 0, 0];
      const w = [0, 0, 0, 0];
      riderVertex(mesh, joint, fill, i, v, n, j, w);
      out.pos.push(v.x, v.y, v.z);
      out.nor.push(n.x, n.y, n.z);
      out.si.push(...j);
      out.sw.push(...w);
      let best = 0;
      for (let k = 1; k < 4; k++) if (w[k] > w[best]) best = k;
      onFore.push(j[best] === FOREARM_R);
    }
    const index = g.index ? Array.from(g.index.array) : Array.from({ length: pa.count }, (_, i) => i);
    for (const k of index) out.idx.push(base + k);
    // the right forearm (all three corners on it), in its own frame
    const f = fore.get(mat) ?? newBuild();
    const remap = new Map<number, number>();
    for (let t = 0; t < index.length; t += 3) {
      const tri = [index[t], index[t + 1], index[t + 2]];
      if (!tri.every((k) => onFore[k])) continue;
      fore.set(mat, f);
      for (const k of tri) {
        let r = remap.get(k);
        if (r === undefined) {
          r = f.pos.length / 3;
          remap.set(k, r);
          v.fromArray(out.pos, (base + k) * 3).applyMatrix4(foreInv);
          n.fromArray(out.nor, (base + k) * 3).applyMatrix3(foreRot).normalize();
          f.pos.push(v.x, v.y, v.z);
          f.nor.push(n.x, n.y, n.z);
        }
        f.idx.push(r);
      }
    }
  });
  if (!found) throw new Error('pilot: no skinned mesh');
  const elbow = [armRest(-1).multiplyScalar(UPPER_ARM), armRest(1).multiplyScalar(UPPER_ARM)] as Pair<THREE.Vector3>;
  return {
    skin: [...skin].map(([mat, b]) => ({ geo: geometry(b, true), mat })),
    bind,
    elbow,
    forearm: [...fore].map(([mat, b]) => ({ geo: geometry(b, false), mat })),
  };
}

/** Something made on the model's rig (the gloves), fitted to the game's rider. */
export interface FittedPart {
  /** Skinned on the rider's bones (its frame, as built: filled out like the rider), with its UVs and morph targets. */
  geo: THREE.BufferGeometry;
  /** What of it hangs on the right forearm, in the forearm's frame (first person: the hand holding the phone). */
  fore: THREE.BufferGeometry | null;
  material: THREE.Material;
}

/**
 * Clothes exported on the game's 12 bones like the model (scripts/gants-export.py),
 * filled out the way the rider is, so they stay on it whatever the pose.
 */
export function fitToRider(scene: THREE.Object3D): FittedPart[] {
  scene.updateMatrixWorld(true);
  const fill = fills();
  const foreInv = bindPose()[FOREARM_R].clone().invert();
  const foreRot = new THREE.Matrix3().setFromMatrix4(foreInv);
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const d = new THREE.Vector3();
  const dn = new THREE.Vector3();
  const base = new THREE.Vector3();
  const j = [0, 0, 0, 0];
  const w = [0, 0, 0, 0];
  const out: FittedPart[] = [];
  scene.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const joint = mesh.skeleton.bones.map((b) => BONES.indexOf(b.name));
    const g = mesh.geometry;
    const pa = g.getAttribute('position');
    const count = pa.count;
    const pos = new Float32Array(count * 3);
    const nor = new Float32Array(count * 3);
    const si = new Uint16Array(count * 4);
    const sw = new Float32Array(count * 4);
    const targets = g.morphAttributes.position ?? [];
    const morph = targets.map(() => new Float32Array(count * 3));
    const onFore: boolean[] = [];
    for (let i = 0; i < count; i++) {
      riderVertex(mesh, joint, fill, i, v, n, j, w);
      v.toArray(pos, i * 3);
      n.toArray(nor, i * 3);
      si.set(j, i * 4);
      sw.set(w, i * 4);
      // the morph targets moved the same way (as offsets from the vertex)
      targets.forEach((t, k) => {
        d.fromBufferAttribute(t, i);
        if (g.morphTargetsRelative) d.add(base.fromBufferAttribute(pa, i));
        mesh.applyBoneTransform(i, d).applyMatrix4(mesh.matrixWorld);
        fillOut(fill, d, dn.set(0, 1, 0), j, w);
        d.sub(v).toArray(morph[k], i * 3);
      });
      let best = 0;
      for (let k = 1; k < 4; k++) if (w[k] > w[best]) best = k;
      onFore.push(j[best] === FOREARM_R);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    const uv = g.getAttribute('uv');
    if (uv) geo.setAttribute('uv', uv);
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    const index = g.index ? Array.from(g.index.array) : Array.from({ length: count }, (_, i) => i);
    geo.setIndex(index);
    if (morph.length) {
      geo.morphAttributes.position = morph.map((a) => new THREE.BufferAttribute(a, 3));
      geo.morphTargetsRelative = true;
    }
    geo.computeBoundingSphere();
    // the right forearm's share, in its frame (unskinned)
    const foreIdx: number[] = [];
    for (let t = 0; t < index.length; t += 3) if (onFore[index[t]] && onFore[index[t + 1]] && onFore[index[t + 2]]) foreIdx.push(index[t], index[t + 1], index[t + 2]);
    let fore: THREE.BufferGeometry | null = null;
    if (foreIdx.length) {
      fore = new THREE.BufferGeometry();
      fore.setAttribute('position', new THREE.BufferAttribute(pos.slice(), 3).applyMatrix4(foreInv));
      fore.setAttribute('normal', new THREE.BufferAttribute(nor.slice(), 3).applyNormalMatrix(foreRot));
      if (uv) fore.setAttribute('uv', uv);
      fore.setIndex(foreIdx);
      if (morph.length) {
        fore.morphAttributes.position = morph.map((a) => new THREE.BufferAttribute(a.slice(), 3).applyMatrix3(foreRot));
        fore.morphTargetsRelative = true;
      }
      fore.computeBoundingSphere();
    }
    out.push({ geo, fore, material: mesh.material as THREE.Material });
  });
  return out;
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

/**
 * The face's lips and mouth, where perso_01_modele.py draws them (from the
 * position as built: the skin follows the head), darker shades of the skin
 * whatever its colour.
 */
function drawFace(m: THREE.Material) {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFace;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFace = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFace;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          float ax = abs(vFace.x);
          float front = smoothstep(0.078, 0.086, vFace.z);
          vec2 l = vec2(ax / 0.0215, (vFace.y - 1.5834) / 0.0082);
          vec2 mo = vec2(ax / 0.0222, (vFace.y - 1.5836) / 0.0012);
          float lip = (1.0 - smoothstep(0.62, 1.0, dot(l, l))) * front;
          float mouth = (1.0 - smoothstep(0.3, 1.0, dot(mo, mo))) * front;
          diffuseColor.rgb *= mix(vec3(1.0), vec3(0.58, 0.47, 0.62), lip);
          diffuseColor.rgb *= mix(vec3(1.0), vec3(0.09, 0.07, 0.1), mouth * 0.75);
        }`,
      );
  };
  m.customProgramCacheKey = () => 'tenza-face';
}

// The model's materials, shared by every rider
let shared: Record<string, THREE.Material> | null = null;
function materials(): Record<string, THREE.Material> {
  const side = THREE.DoubleSide;
  const std = (color: number, roughness: number, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness, side });
  const coat = (color: number, roughness: number, clearcoat: number, clearcoatRoughness = 0.08) =>
    new THREE.MeshPhysicalMaterial({ color, roughness, clearcoat, clearcoatRoughness, side });
  const fabric = (color: number, roughness: number, sheen: number) =>
    new THREE.MeshPhysicalMaterial({ color, roughness, sheen, sheenRoughness: 0.5, sheenColor: 0xffffff, side });
  // emission 5 (neon, logo): glowing as on the renders
  const glow = (color: number) => new THREE.MeshBasicMaterial({ color, toneMapped: false, side });
  shared ??= {
    Pilot_Face: std(0x8a5a3b, 0.46),
    Pilot_Skin: std(0x8a5a3b, 0.48),
    Pilot_Hair: std(0x0a0a0a, 0.8),
    Pilot_Jacket: fabric(0x111318, 0.55, 0.15),
    Pilot_Panel: coat(0x181b21, 0.3, 0.35),
    Pilot_Strap: std(0x15171b, 0.62),
    Pilot_Shirt: fabric(0x0e0f12, 0.88, 0.1),
    Pilot_Plate: coat(0xf2f4f7, 0.28, 0.5),
    Pilot_Pants: fabric(0x2e3138, 0.82, 0.1),
    Pilot_Gunmetal: std(0xadb0b5, 0.32, 1),
    Pilot_Glove: std(0x101114, 0.55),
    Pilot_Shoe: std(0xf2f4f7, 0.42),
    Pilot_Shoe_Trim: std(0x9aa0a8, 0.55),
    Pilot_Sole: std(0xe9ecf0, 0.55),
    Pilot_Visor: new THREE.MeshPhysicalMaterial({ color: 0x0d94a6, metalness: 0.5, roughness: 0.05, clearcoat: 1, emissive: 0x00e5ff, emissiveIntensity: 0.3, side }),
    Pilot_Cyan_Glow: glow(0x6ff0ff),
    Pilot_Logo: glow(0x00e676),
  };
  return shared;
}
/** The materials of each part of the rider's looks (shop › Character). */
const LOOK_MATERIALS: Record<LookPart, string[]> = {
  skin: ['Pilot_Skin', 'Pilot_Face'], hair: ['Pilot_Hair'], jacket: ['Pilot_Jacket'], shirt: ['Pilot_Shirt'], pants: ['Pilot_Pants'], shoes: ['Pilot_Shoe'], gloves: ['Pilot_Glove'], glow: ['Pilot_Cyan_Glow'],
};

/** Glowing parts cast no shadow. */
const NO_SHADOW = new Set(['Pilot_Cyan_Glow', 'Pilot_Logo']);
/** The rider's bounds (it never leaves them, whatever the pose): culling without measuring the skin. */
const BOUNDS = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.6);
const NO_BIND = new THREE.Matrix4();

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
const RIDE_TORSO_Y = 1.065;
const RIDE_TORSO = blender(10, 0, -15);
const RIDE_HEAD = blender(4, 0, -55);
/** Arms: their rotation in the stance, from the one the model is built with. */
const RIDE_ARM = [
  blender(-20, 50, -15).multiply(blender(0, 10, 0).invert()),
  blender(15, -35, -15).multiply(blender(0, -10, 0).invert()),
];
const RIDE_HIP = new THREE.Vector3(0.11, 0.765, 0);
const RIDE_ANKLE = new THREE.Vector3(0.45, ANKLE_Y, -0.06);
/** Getting on / off the deck: the body turns into (out of) the stance in this time (s). */
const STANCE_TIME = 0.4;
// Facing the front (a self-balancing board on two wheels, the RIDE-X): one
// foot on each pad, knees a little bent, the body leaning into the speed (it
// is what makes such a board go), arms loose and a little out.
const FACE_TORSO_Y = 1.175;
const FACE_FOOT_X = 0.17;
// The phone in the right hand (the arm at -x: the rider faces +z): held in
// front of the chest a little to the right, the elbow down and out, the palm
// turned up under it, the head bent down 25-30° and turned towards it.
/** The palm (the glove's middle) when holding the phone, in the torso's frame. */
const PHONE_PALM = new THREE.Vector3(-0.12, 0.06, 0.3);
/** Where the elbow points (torso frame): down, out and a little back. */
const PHONE_ELBOW = new THREE.Vector3(-0.55, -1, -0.3).normalize();
/** Head bent down to the phone (rad). */
const PHONE_HEAD_DOWN = 0.5;
/** The forearm turned so the palm faces up under the phone (rad, about its own axis). */
export const PHONE_TWIST = 1.2;
/** The phone rests on the palm: its back this far from the glove's middle, towards the eyes (m). */
export const PALM_FRONT = 0.045;
/** The screen faces this point (torso frame: under the chin): tilted back about 45°, as a phone is held. */
const PHONE_FACE = new THREE.Vector3(0, 0.34, 0.1);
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
  /** Shivering with cold (0 … 1): arms held tight, the whole body trembling; `at`: the time (s). */
  chill?: { k: number; at: number };
  /** A blow of the fist on the ice at one's feet: how far through it (0 … 1). */
  blow?: number;
  /** Holding the e-skate's remote in the right hand (the remote slot is placed on the palm). */
  remote?: boolean;
  /**
   * The e-skate's deck under the feet: its roll on the trucks (rad, about the
   * board's length, through the board's origin) and how far its springs lift it (m).
   */
  deck?: { roll: number; lift: number };
}

/** The board's origin under the deck's top (where the soles stand), in the rider's frame. */
const DECK_PIVOT_Y = -0.07;
/** How much of the deck's roll the body follows (the feet follow all of it). */
const DECK_BODY = 0.45;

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
  /** Where the head accessories (helmet, goggles…) and the back ones (backpack, wingsuit) sit, at the model's size. */
  readonly headGear = new THREE.Group();
  readonly torsoGear = new THREE.Group();
  /** The head in the model's own frame: what is fitted on the model's head (the visors) goes here. */
  readonly modelHead = new THREE.Group();
  /** The hair (hidden under a helmet). */
  private hair: THREE.Object3D | null = null;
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
  private held = false;
  /** 0 on foot … 1 in the riding stance. */
  private stance = 0;
  /** The feet's tilt with the deck (rider's frame). */
  private footTilt = new THREE.Quaternion();

  /** This rider's own materials (its colours can be its own). */
  private mats: Record<string, THREE.Material>;
  /** The right forearm, sleeve and glove (first person). */
  private forearmParts: Part[];
  private lookKey = '';
  /** The skin's bones (what is fitted to the rider is skinned on them too). */
  private skeleton: THREE.Skeleton;

  constructor(t: PilotTemplate, shadows: boolean) {
    const mats = Object.fromEntries(Object.entries(materials()).map(([k, m]) => [k, m.clone()]));
    drawFace(mats.Pilot_Face);
    this.mats = mats;
    this.forearmParts = t.forearm;
    this.group.add(this.torso, this.head);
    // the accessories were made for a bigger head and chest: at the model's size, on its head and back
    this.headGear.position.set(0, 0.16, 0);
    this.headGear.scale.setScalar(0.52);
    this.head.add(this.headGear);
    this.modelHead.position.set(0, -(TORSO_Y + NECK), 0);
    this.head.add(this.modelHead);
    this.torsoGear.position.set(0, -0.06, 0);
    this.torsoGear.scale.set(0.88, 0.75, 0.85);
    this.torso.add(this.torsoGear);
    for (let i = 0; i < 2; i++) {
      const arm = new THREE.Group();
      const fore = new THREE.Group();
      fore.position.copy(t.elbow[i]);
      arm.add(fore);
      this.group.add(arm);
      this.arms.push({ arm, fore });
      const thigh = new THREE.Group();
      const knee = new THREE.Group();
      const foot = new THREE.Group();
      knee.position.y = -THIGH;
      foot.position.y = -SHIN;
      thigh.add(knee);
      knee.add(foot);
      this.group.add(thigh);
      this.legs.push({ thigh, knee, foot });
    }
    // The skin's bones ride on the parts the poses move (BONES' order)
    const [a, l] = [this.arms, this.legs];
    const owners = [this.torso, this.head, a[0].arm, a[1].arm, a[0].fore, a[1].fore, l[0].thigh, l[1].thigh, l[0].knee, l[1].knee, l[0].foot, l[1].foot];
    const bones = owners.map((o) => o.add(new THREE.Bone()).children.at(-1) as THREE.Bone);
    const skeleton = new THREE.Skeleton(bones, t.bind.map((m) => m.clone().invert()));
    this.skeleton = skeleton;
    for (const p of t.skin) {
      const m = new THREE.SkinnedMesh(p.geo, mats[p.mat] ?? mats.Pilot_Jacket);
      m.bind(skeleton, NO_BIND);
      m.boundingSphere = BOUNDS;
      m.castShadow = shadows && !NO_SHADOW.has(p.mat);
      if (p.mat === 'Pilot_Hair') this.hair = m;
      this.group.add(m);
    }
    // The right arm's measures (holding the phone)
    this.elbowVec = t.elbow[0].clone();
    this.upperLen = this.elbowVec.length();
    this.upperRest = this.elbowVec.clone().normalize();
    const glove = t.forearm.filter((p) => p.mat === 'Pilot_Glove');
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

  /** Puts on clothes fitted to the rider (fitToRider): skinned on its bones, they follow every pose. */
  wear(parts: FittedPart[]): THREE.Group {
    const g = new THREE.Group();
    for (const p of parts) {
      const m = new THREE.SkinnedMesh(p.geo, p.material);
      m.bind(this.skeleton, NO_BIND);
      m.boundingSphere = BOUNDS;
      g.add(m);
    }
    this.group.add(g);
    return g;
  }

  /** A copy of the right forearm and glove, in this rider's colours (first person: the hand holding the phone). */
  forearmCopy(): THREE.Group {
    const g = new THREE.Group();
    for (const p of this.forearmParts) g.add(new THREE.Mesh(p.geo, this.mats[p.mat] ?? this.mats.Pilot_Jacket));
    return g;
  }

  /** The rider's looks: the colour of each part (skin, hair, jacket…). */
  setLook(look: CharacterLook) {
    const key = LOOK_PARTS.map((p) => look[p]).join();
    if (key === this.lookKey) return;
    this.lookKey = key;
    for (const part of LOOK_PARTS) {
      for (const name of LOOK_MATERIALS[part]) (this.mats[name] as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial | undefined)?.color.set(look[part]);
    }
  }

  /** Under a helmet the hair is not drawn. */
  set helmet(on: boolean) {
    if (this.hair) this.hair.visible = !on;
  }

  /**
   * Leg from the hip to the ankle, the knee bending forwards (two-bone IK);
   * the foot stays square with the rider.
   */
  private reach(leg: Leg, hip: THREE.Vector3, ankle: THREE.Vector3) {
    solveLeg(hip, ankle, leg.thigh.quaternion, leg.knee.quaternion);
    leg.thigh.position.copy(hip);
    leg.foot.quaternion.copy(leg.thigh.quaternion).multiply(leg.knee.quaternion).invert().multiply(this.footTilt);
  }

  /**
   * On the e-skate: the feet roll and rise with the deck (soles flat on it),
   * the body follows part of the roll (knees bending to the toes or the heels).
   */
  private onDeck(p: Pose, deck: { roll: number; lift: number }, k: number) {
    const roll = deck.roll * k;
    // the board's length in the rider's frame (the group turns by the yaw)
    _a.set(-Math.sin(p.yaw), 0, Math.cos(p.yaw));
    _v.set(0, DECK_PIVOT_Y, 0);
    this.footTilt.setFromAxisAngle(_a, roll);
    _q.setFromAxisAngle(_a, roll * DECK_BODY);
    const about = (pt: THREE.Vector3, q: THREE.Quaternion, lift: number) => pt.sub(_v).applyQuaternion(q).add(_v).setY(pt.y + lift);
    for (let i = 0; i < 2; i++) {
      about(p.ankle[i], this.footTilt, deck.lift * k);
      about(p.hip[i], _q, deck.lift * k);
      p.armQ[i].premultiply(_q);
    }
    about(p.torso, _q, deck.lift * k);
    p.torsoQ.premultiply(_q);
    p.headQ.premultiply(_q2.setFromAxisAngle(_a, roll * DECK_BODY * 0.4));
  }

  /** Arrested: `t` s into the officer's animation, from the pose they were in (`ease` 0 … 1). */
  arrested(t: number, ease: number) {
    if (!this.held) {
      this.fallFrom.copy(this.now);
      this.held = true;
    }
    this.falling = false;
    this.stance = 0;
    this.footTilt.identity();
    this.phoneSlot.visible = this.remoteSlot.visible = false;
    const p = arrestPose(this.b, this.a, t);
    this.apply(ease < 1 ? this.a.mix(this.fallFrom, p, ease) : p);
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
      p.ankle[i].set(side * 0.135, ANKLE_Y + lift - m.bob, side * 0.2 * Math.sin(m.phase) * w);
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
    this.falling = this.held = false;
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
    if (m.deck && k > 0 && !m.facing) this.onDeck(this.a, m.deck, k);
    else this.footTilt.identity();
    if (m.chill) this.shiverPose(this.a, m.chill.k, m.chill.at, k);
    if (m.blow !== undefined) this.blowPose(this.a, m.blow);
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

  /** Cold: the arms across the chest (on foot; a little closer when riding), the shoulders up, all of it trembling. */
  private shiverPose(p: Pose, cold: number, at: number, riding: number) {
    const hug = cold * (1 - 0.65 * riding), tr = 0.028 * cold, w = (f: number, o: number) => Math.sin(at * f + o) * Math.sin(at * f * 0.37 + o * 2);
    p.torsoQ.multiply(_q2.setFromEuler(_e.set(0.13 * hug + tr * w(41, 0), tr * w(37, 1), tr * w(47, 2))));
    p.headQ.multiply(_q2.setFromEuler(_e.set(0.1 * hug + tr * w(53, 3), 1.4 * tr * w(43, 4), 0)));
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      p.armQ[i].slerp(_q2.setFromEuler(_e.set(-0.5 - 0.12 * i, side * -0.75, side * 0.08)), hug);
      p.foreQ[i].slerp(_q2.setFromEuler(_e.set(-1.95, 0, 0)), hug);
      p.armQ[i].multiply(_q2.setFromEuler(_e.set(2 * tr * w(45, 5 + i), 0, 2 * tr * w(39, 7 + i))));
    }
  }
  /** The fist raised, then brought down on the ice, the knees bent. */
  private blowPose(p: Pose, t: number) {
    const up = THREE.MathUtils.smoothstep(t, 0, 0.35) * (1 - THREE.MathUtils.smoothstep(t, 0.35, 0.52)), down = THREE.MathUtils.smoothstep(t, 0.35, 0.52) * (1 - THREE.MathUtils.smoothstep(t, 0.7, 1));
    const drop = 0.1 * up + 0.42 * down;
    p.torso.y -= drop;
    p.torso.z -= 0.16 * down;
    for (const h of p.hip) {
      h.y -= drop;
      h.z -= 0.16 * down;
    }
    p.torsoQ.multiply(_q2.setFromAxisAngle(AX, 0.75 * down - 0.1 * up));
    p.headQ.multiply(_q2.setFromAxisAngle(AX, 0.15 * down));
    const k = Math.min(1, up + down);
    p.armQ[0].slerp(_q2.setFromEuler(_e.set(-2.7 * up - 0.75 * down, 0, 0.1)), k);
    p.foreQ[0].slerp(_q2.setFromAxisAngle(AX, -1.1 * up - 0.1 * down), k);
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
   * Falling with the whole body (FallMotion's frame), from the pose the rider
   * was in (`ease` 0 … 1 out of it): the knees give way, the arms reach out to
   * break the fall, then lying on the front, the back or a side (`sign`: the
   * side), then up on the hands and knees and standing. The character's own
   * rotation tips it over.
   */
  fall(f: FallFrame, mode: FallMode, sign: number, ease: number) {
    if (!this.falling) {
      this.fallFrom.copy(this.now);
      this.falling = true;
    }
    this.stance = 0;
    this.footTilt.identity();
    // (a fall: the phone is away at once, the remote stays in the hand)
    this.phoneSlot.visible = false;
    const p = this.b;
    const c = f.crumple * (1 - f.kneel);
    const down = THREE.MathUtils.smoothstep(f.tip, 0.6, 1);
    const reach = f.brace * (1 - down);
    // torso: down with the knees, curling towards the ground; on the knees it leans over the hands
    const lean = mode === 'back' ? 0.25 * c - 0.15 * reach : 0.35 * c + 0.1 * reach;
    this.upright(p, lean * (1 - f.kneel) + 1.15 * f.kneel);
    const dropY = 0.24 * c * (1 - 0.6 * down) + 0.62 * f.kneel;
    const shiftZ = -0.05 * c + 0.2 * f.kneel;
    p.torso.y -= dropY;
    p.torso.z += shiftZ;
    // head: up from the ground when lying on the front, chin tucked on the back
    p.headQ.setFromAxisAngle(AX, mode === 'front' ? -0.35 * down : mode === 'back' ? 0.35 * reach + 0.2 * down : 0.1 * c);
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1;
      p.hip[i].y -= dropY;
      p.hip[i].z += shiftZ;
      // (falling to a side: that arm goes out to catch it, the other crosses over)
      const under = mode === 'side' && s === sign;
      let ax: number, az: number, bend: number;
      if (mode === 'front') {
        ax = -1.5 * reach - 2.5 * down;
        az = s * (0.25 * reach + 0.35 * down);
        bend = -0.35 * reach - 0.9 * down;
      } else if (mode === 'back') {
        ax = 0.9 * reach + 0.15 * down;
        az = s * (0.35 * reach + 1.05 * down);
        bend = -0.15 * reach - 0.35 * down;
      } else {
        ax = under ? -0.4 * reach - 1.3 * down : -0.9 * reach - 0.7 * down;
        az = under ? s * (1.1 * reach + 0.5 * down) : s * 0.15 * reach;
        bend = under ? -0.3 : -0.9 * down;
      }
      // (the knees giving way, the arms fly up)
      ax -= 0.7 * c * (1 - reach) * (1 - down);
      az += s * 0.35 * c * (1 - down);
      const k = f.kneel;
      p.armQ[i].setFromEuler(_e.set(ax * (1 - k) - 0.3 * k, 0, az * (1 - k) + s * 0.12 * k));
      p.foreQ[i].setFromAxisAngle(AX, (-0.15 + bend) * (1 - k) - 0.05 * k);
      // feet: planted as it goes; lying, a leg bent; on the knees, the shins along the ground
      const kneeUp = i === 1 ? (mode === 'side' ? 0.28 : 0.16) * down : 0;
      p.ankle[i].set(
        s * (0.13 + 0.05 * down),
        ANKLE_Y + kneeUp * (mode === 'back' ? 1 : 1.2) * (1 - k),
        ((mode === 'back' ? kneeUp : -kneeUp * 0.9) + 0.04 * c * s) * (1 - k) - 0.46 * k,
      );
    }
    this.apply(ease < 1 ? this.a.mix(this.fallFrom, p, ease) : p);
  }
}
