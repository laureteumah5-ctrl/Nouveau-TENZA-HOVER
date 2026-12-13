// The visor accessories (the designer's TENZA visor in three rarities:
// public/models/visiere-*.glb, see scripts/visiere-export.py). Each one is
// exported in the character's frame, fitted on its head over the character's
// own visor: it goes as it is into PilotRig.modelHead and follows the head.
// The legendary one plays its holographic sweep (the file's animation) and
// scrolls its rainbow LEDs.
import * as THREE from 'three';
import { VISOR_FILES } from '../../data/accessories';
import { readGlb } from './glbFile';
import { type HudValues, VisorHud } from './VisorHud';

export interface VisorAsset {
  scene: THREE.Group;
  sweep: THREE.AnimationClip | null;
  /** The rainbow LED textures (scrolled along the temples). */
  rainbow: THREE.Texture[];
}

/** Rainbow LEDs: one full turn of their colours in this time (s). */
const RAINBOW_PERIOD = 4;

const cache = new Map<number, Promise<VisorAsset | null>>();

/** A visor's model, loaded once (null if its file is missing). */
export function loadVisor(id: number): Promise<VisorAsset | null> {
  const file = VISOR_FILES[id];
  if (!file) return Promise.resolve(null);
  let p = cache.get(id);
  if (!p) {
    p = (async () => {
      try {
        const buf = await readGlb(file);
        if (!buf) return null;
        const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
        const gltf = await new GLTFLoader().parseAsync(buf, '');
        const rainbow = new Set<THREE.Texture>();
        gltf.scene.traverse((o) => {
          const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
          if (!m) return;
          // (small and close to the face: no shadow)
          o.castShadow = o.receiveShadow = false;
          // the holographic display: see-through, it does not hide what is behind it
          if (m.transparent) m.depthWrite = false;
          if (/Arc_En_Ciel/.test(m.name)) {
            for (const t of [m.map, m.emissiveMap]) {
              if (!t) continue;
              t.wrapS = THREE.RepeatWrapping;
              t.needsUpdate = true;
              rainbow.add(t);
            }
          }
        });
        return { scene: gltf.scene, sweep: gltf.animations[0] ?? null, rainbow: [...rainbow] };
      } catch {
        return null;
      }
    })();
    cache.set(id, p);
  }
  return p;
}

/** One visor on a rider's head. */
export class Visor {
  readonly object: THREE.Object3D;
  private mixer: THREE.AnimationMixer | null = null;
  private rainbow: THREE.Texture[];

  /** The live HUD on the lens (Pulse, Aurora): its own material and canvas. */
  private hud: VisorHud | null = null;

  constructor(a: VisorAsset) {
    this.object = a.scene.clone(true);
    this.rainbow = a.rainbow;
    this.object.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const m = mesh.material as THREE.MeshStandardMaterial | undefined;
      if (!m || !/HUD/.test(m.name) || typeof document === 'undefined') return;
      const gold = /Or\b|Or$/.test(m.name);
      this.hud ??= new VisorHud(gold ? '#fdc654' : '#00e5ff', gold);
      const live = m.clone();
      live.map = this.hud.texture;
      live.emissiveMap = this.hud.texture;
      mesh.material = live;
    });
    if (a.sweep) {
      this.mixer = new THREE.AnimationMixer(this.object);
      this.mixer.clipAction(a.sweep).play();
    }
  }

  /** `hud`: what the lens shows (the board's speed and battery). */
  update(dt: number, hud?: HudValues) {
    this.mixer?.update(dt);
    if (hud) this.hud?.draw(hud);
    for (const t of this.rainbow) t.offset.x = (t.offset.x + dt / RAINBOW_PERIOD) % 1;
  }
}
