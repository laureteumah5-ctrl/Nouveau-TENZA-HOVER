// TENZA HOVERBOARD-X: the designer's 3D model (Hoverboard.blend, converted by
// scripts/hoverboard-x-asset.py), shown as it is:
// - geometry: the file's own triangles, embedded in the code (src/assets/
//   models/hoverboardXModel.ts) and read with no network request, only when
//   the board is first shown (the classic deck meanwhile);
// - materials: the file has none of its own (its colours are the baked grey
//   shading of its vertices), so the model keeps those vertex colours;
// - no wheels in the file: nothing turns; instead a soft glow at the two rear
//   thrusters, brighter with the speed, in the board's LED colour.
// The rider stands on it as on every deck: the feet 0.07 above the origin, the
// board's underside HOVER_X_BOTTOM below it (see the constants of the asset).
import * as THREE from 'three';
import { HOVER_X_BOTTOM, HOVER_X_THRUSTERS } from '../../assets/models/hoverboardXModel';

/** Id of the HOVERBOARD-X in HOVERBOARD_MODELS. */
export const HOVERBOARD_X_ID = 16;
/** The board's origin above the ground when it is parked: its underside rests on the ground. */
export const HOVER_X_PARKED_HEIGHT = -HOVER_X_BOTTOM + 0.01;
/** Where the two rear thrusters are (the parts of the file that carry them), and the glow's offset behind them. */
const THRUSTER_PARTS = ['OBCylinder', 'OBCylinder.001'] as const;
const GLOW_BEHIND = -0.16;

let template: Promise<THREE.Group | null> | null = null;

/** The model, read on first use (null if it could not be: the classic deck stays). */
export function loadHoverboardX(): Promise<THREE.Group | null> {
  template ??= (async () => {
    try {
      const [{ GLTFLoader }, { gunzipSync }, { default: data }] = await Promise.all([
        import('three/examples/jsm/loaders/GLTFLoader.js'),
        import('three/examples/jsm/libs/fflate.module.js'),
        import('../../assets/models/hoverboardXModel'),
      ]);
      const raw = atob(data);
      const gz = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) gz[i] = raw.charCodeAt(i);
      const glb = gunzipSync(gz);
      const gltf = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer, '');
      // the file's vertex colours, with a plain material (its grey shading as it is)
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.15 });
      gltf.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.material = mat;
          m.castShadow = true;
          m.receiveShadow = true;
        }
      });
      return gltf.scene as THREE.Group;
    } catch (e) {
      console.warn('[TENZA] HOVERBOARD-X model not loaded', e);
      return null;
    }
  })();
  return template;
}

/** One HOVERBOARD-X in the game: the model (shared with the others) and its thruster glow. */
export class HoverboardXBoard {
  readonly group = new THREE.Group();
  /** The colour of the light it casts on the ground: its LED colour. */
  readonly glow = new THREE.Color();
  private glows: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];

  constructor(scene: THREE.Group, shadows: boolean) {
    const model = scene.clone(true);
    model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = shadows;
    });
    this.group.add(model);
    const geo = new THREE.SphereGeometry(0.12, 16, 12);
    for (const name of THRUSTER_PARTS) {
      const p = HOVER_X_THRUSTERS[name];
      if (!p) continue;
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(p[0], p[1], p[2] + GLOW_BEHIND);
      mesh.scale.set(1, 1, 0.7);
      this.group.add(mesh);
      this.glows.push({ mesh, mat });
    }
  }

  /** Each frame: the glow of the thrusters grows with the speed (off when the board is off). */
  update(m: { dt: number; time: number; speed: number; powered: boolean; led: THREE.Color }) {
    this.glow.copy(m.led);
    const r = Math.min(1, Math.abs(m.speed) / 18);
    const pulse = 0.92 + Math.sin(m.time * 23) * 0.08;
    for (const g of this.glows) {
      g.mat.color.copy(this.glow);
      g.mat.opacity = m.powered ? (0.12 + 0.5 * r) * pulse : 0;
      const s = 1 + 0.6 * r;
      g.mesh.scale.set(s, s, 0.7 * s);
      g.mesh.visible = m.powered;
    }
  }
}
