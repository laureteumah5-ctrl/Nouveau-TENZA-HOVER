// Bakes the arrested character's animation (the designer's suspect-arrestation.glb,
// clip « Arrestation_Suspect ») onto the game's rider, who has the same build on
// 12 bones (src/game/engine/PilotModel.ts): so the player keeps their own look.
//   node scripts/bake-arrest.mjs suspect-arrestation.glb
// writes src/game/engine/arrestMotion.ts.
import { readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const FPS = 15;
/** The rider's measures (PilotModel.ts). */
const TORSO_Y = 1.235, SHOULDER_X = 0.17 * 1.22, SHOULDER_Y = 0.18, HIP_X = 0.092 * 1.22, HIP_Y = -0.3, UPPER = 0.29, FORE = 0.255, NECK = 0.295;
const ARM_DIR = new THREE.Vector3(0.5, -0.866, 0.02).normalize(), REST = THREE.MathUtils.degToRad(10);

globalThis.self ??= globalThis;
/** The file without its pictures (nothing to draw here). */
async function load(file) {
  const b = readFileSync(file), jl = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + jl).toString());
  for (const k of ['images', 'textures', 'samplers', 'extensionsRequired', 'extensionsUsed']) delete j[k];
  j.materials = (j.materials ?? []).map((m) => ({ name: m.name }));
  let js = Buffer.from(JSON.stringify(j));
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, ' ')]);
  const rest = b.subarray(20 + jl), out = Buffer.alloc(20 + js.length + rest.length);
  b.copy(out, 0, 0, 12);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(js.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  js.copy(out, 20);
  rest.copy(out, 20 + js.length);
  return new GLTFLoader().parseAsync(out.buffer.slice(out.byteOffset, out.byteOffset + out.length), '');
}

const g = await load(process.argv[2]);
const clip = g.animations.find((c) => c.name === 'Arrestation_Suspect');
const bone = (n) => g.scene.getObjectByName(n);
const wq = (n) => bone(n).getWorldQuaternion(new THREE.Quaternion());
const wp = (n) => bone(n).getWorldPosition(new THREE.Vector3());
g.scene.updateMatrixWorld(true);
const names = ['Chest', 'Head', 'Hips', 'ArmR', 'ArmL', 'ForeArmR', 'ForeArmL', 'HandR', 'HandL', 'UpLegR', 'UpLegL', 'FootR', 'FootL'];
const rest = Object.fromEntries(names.map((n) => [n, { q: wq(n).invert(), p: wp(n) }]));
/** How a bone has turned since the character was built (world). */
const turned = (n) => wq(n).multiply(rest[n].q);

const mixer = new THREE.AnimationMixer(g.scene);
mixer.clipAction(clip).play();
const frames = Math.round(clip.duration * FPS) + 1, vals = [];
let worst = 0;
for (let f = 0; f < frames; f++) {
  mixer.setTime(Math.min(clip.duration - 1e-4, f / FPS));
  g.scene.updateMatrixWorld(true);
  const torsoQ = turned('Chest'), headQ = turned('Head');
  const torso = wp('Chest').add(new THREE.Vector3(0, TORSO_Y, 0).sub(rest.Chest.p).setX(0).setZ(0).applyQuaternion(torsoQ));
  const pos = (v) => v.toArray().map((x) => Math.round(x * 1e4)), quat = (q) => q.toArray().map((x) => Math.round(x * 32767));
  const out = [...pos(torso), ...quat(torsoQ), ...quat(headQ)];
  const arms = [], hips = turned('Hips');
  for (const [i, k] of ['R', 'L'].entries()) {
    const side = i ? 1 : -1;
    const bind = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(side * Math.sin(REST), -Math.cos(REST), 0), ARM_DIR.clone().setX(side * ARM_DIR.x));
    // the rider's shoulders are wider: the arm bends (its elbow on the same side) so that the wrist is where the cuffs are
    const s = new THREE.Vector3(side * SHOULDER_X, SHOULDER_Y, 0).applyQuaternion(torsoQ).add(torso), w = wp(`Hand${k}`), e = wp(`ForeArm${k}`), s0 = wp(`Arm${k}`);
    const line = w.clone().sub(s), d = Math.min(UPPER + FORE - 1e-3, Math.max(Math.abs(UPPER - FORE) + 1e-3, line.length()));
    worst = Math.max(worst, line.length() - d);
    line.normalize();
    const pole = e.clone().sub(s0.clone().lerp(w, 0.5));
    pole.addScaledVector(line, -pole.dot(line)).normalize();
    const cos = (UPPER * UPPER + d * d - FORE * FORE) / (2 * UPPER * d);
    const upper = line.clone().multiplyScalar(cos).addScaledVector(pole, Math.sqrt(Math.max(0, 1 - cos * cos)));
    const elbow = s.clone().addScaledVector(upper, UPPER), fore = s.clone().addScaledVector(line, d).sub(elbow).normalize();
    const to = (from, dir, q) => new THREE.Quaternion().setFromUnitVectors(from.normalize(), dir).multiply(q);
    const armQ = to(e.clone().sub(s0), upper, turned(`Arm${k}`)).multiply(bind);
    const foreQ = to(w.clone().sub(e), fore, turned(`ForeArm${k}`)).multiply(bind);
    arms.push(armQ, armQ.clone().invert().multiply(foreQ));
  }
  for (const q of arms) out.push(...quat(q.normalize()));
  for (const side of [-1, 1]) out.push(...pos(wp('Hips').add(new THREE.Vector3(side * HIP_X, TORSO_Y + HIP_Y, 0).sub(rest.Hips.p).setZ(0).applyQuaternion(hips))));
  for (const [i, k] of ['R', 'L'].entries()) out.push(...pos(wp(`Foot${k}`).add(new THREE.Vector3((i ? 1 : -1) * (HIP_X - 0.092), 0, 0))));
  vals.push(...out);
}
const per = vals.length / frames;
const text = Buffer.from(new Int16Array(vals).buffer).toString('base64');
writeFileSync(new URL('../src/game/engine/arrestMotion.ts', import.meta.url), `// The arrested rider's pose over time, made by scripts/bake-arrest.mjs from the designer's
// animation (the officer's clip « Arrestation » goes with it, from the same instant).
// Do not edit by hand.
export const ARREST_FPS = ${FPS};
export const ARREST_FRAMES = ${frames};
/** Values per frame: torso (m × 10⁴), torso, head, both arms and forearms (quaternions × 32767), hips and ankles (m × 10⁴); right then left. */
export const ARREST_STRIDE = ${per};
export const ARREST_DATA = '${text}';
`);
console.log(`${frames} frames, ${per} values each, ${(text.length / 1024).toFixed(1)} kB; arms short by ${(worst * 100).toFixed(1)} cm at worst; neck ${NECK}`);
