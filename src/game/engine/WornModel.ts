// The worn accessories skinned on the character's rig: the designer's
// fingerless TENZA gloves (public/models/gants-*.glb, scripts/gants-export.py)
// and backpack (public/models/sac-a-dos-*.glb, scripts/sac-export.py), each in
// three rarities, exported on the game's 12 bones. Fitted to the rider (filled
// out like it, PilotModel.fitToRider) and skinned on its skeleton, they follow
// every pose over its clothes; the first-person forearm gets their right-hand
// share. The legendary ones play their animation (the file's morph targets:
// energy wave, thruster flames) and scroll their rainbow neons.
import * as THREE from 'three';
import { BACKPACK_FILES, GLOVE_FILES } from '../../data/accessories';
import { readGlb } from './glbFile';
import { type FittedPart, type PilotRig, fitToRider } from './PilotModel';

export interface WornAsset {
  parts: FittedPart[];
  /** The animation: the morph targets' weights over time (null: none). */
  wave: { track: THREE.KeyframeTrack; duration: number } | null;
  /** The rainbow neon textures (scrolled). */
  rainbow: THREE.Texture[];
}

/** Rainbow neons: one full turn of their colours in this time (s). */
const RAINBOW_PERIOD = 4;
/** The neons' glow (Blender: 6 to 9, for its bloom): without bloom, more turns them white. */
const MAX_GLOW = 1.4;

const cache = new Map<number, Promise<WornAsset | null>>();

/** A pair of gloves or a backpack (by accessory id), loaded once (null if its file is missing). */
export function loadWorn(id: number): Promise<WornAsset | null> {
  const file = GLOVE_FILES[id] ?? BACKPACK_FILES[id];
  if (!file) return Promise.resolve(null);
  let p = cache.get(id);
  if (!p) {
    p = (async () => {
      try {
        const buf = await readGlb(file);
        if (!buf) return null;
        const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
        const gltf = await new GLTFLoader().parseAsync(buf, '');
        const parts = fitToRider(gltf.scene);
        const rainbow = new Set<THREE.Texture>();
        for (const { material } of parts) {
          const m = material as THREE.MeshStandardMaterial;
          m.emissiveIntensity = Math.min(m.emissiveIntensity, MAX_GLOW);
          if (!/Arc_En_Ciel/.test(m.name)) continue;
          for (const t of [m.map, m.emissiveMap]) {
            if (!t) continue;
            t.wrapS = THREE.RepeatWrapping;
            t.needsUpdate = true;
            rainbow.add(t);
          }
        }
        const clip = gltf.animations[0];
        const track = clip?.tracks.find((t) => t.name.endsWith('.morphTargetInfluences'));
        gltf.scene.traverse((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.dispose());
        return { parts, wave: track ? { track, duration: clip.duration } : null, rainbow: [...rainbow] };
      } catch (e) {
        console.warn('[TENZA] accessory not loaded', id, e);
        return null;
      }
    })();
    cache.set(id, p);
  }
  return p;
}

/** One worn accessory on a rider (and on its first-person forearm). */
export class Worn {
  private asset: WornAsset;
  private rider: THREE.Group | null = null;
  private fp: THREE.Group | null = null;
  private meshes: THREE.Mesh[] = [];
  private time = 0;
  private sample: THREE.Interpolant | null;

  constructor(a: WornAsset) {
    this.asset = a;
    const t = a.wave?.track;
    this.sample = t ? new THREE.LinearInterpolant(t.times, t.values, t.getValueSize(), new Float32Array(t.getValueSize())) : null;
  }

  /** On the rider (its model, once read) and on the first-person forearm (when there is one). */
  attach(pilot: PilotRig | null, fpArm: THREE.Object3D | null) {
    if (pilot && this.rider?.parent !== pilot.group) {
      this.rider?.removeFromParent();
      this.rider = pilot.wear(this.asset.parts);
      this.collect();
    }
    if (fpArm && this.fp?.parent !== fpArm) {
      this.fp?.removeFromParent();
      this.fp = new THREE.Group();
      for (const p of this.asset.parts) if (p.fore) this.fp.add(new THREE.Mesh(p.fore, p.material));
      fpArm.add(this.fp);
      this.collect();
    }
  }

  private collect() {
    this.meshes = [];
    for (const g of [this.rider, this.fp]) g?.traverse((o) => (o as THREE.Mesh).isMesh && this.meshes.push(o as THREE.Mesh));
  }

  update(dt: number) {
    const { wave, rainbow } = this.asset;
    if (wave && this.sample) {
      this.time = (this.time + dt) % wave.duration;
      const k = this.sample.evaluate(this.time);
      for (const m of this.meshes) {
        const inf = m.morphTargetInfluences;
        if (!inf) continue;
        for (let i = 0; i < inf.length; i++) inf[i] = k[i] ?? 0;
      }
    }
    for (const t of rainbow) t.offset.x = (t.offset.x + dt / RAINBOW_PERIOD) % 1;
  }

  /** Taken off. */
  remove() {
    this.rider?.removeFromParent();
    this.fp?.removeFromParent();
    this.rider = this.fp = null;
    this.meshes = [];
  }
}
