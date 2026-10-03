// TENZA VOLT-X (first board of the Hoverboard-X line): the designer's 3D
// model (src/assets/models/tenza-volt-x.gltf.json: the .glb merged per material, compressed
// with meshopt and embedded: 490 KB, 10 draw calls), loaded once when a VOLT-X is shown,
// and its visible energy core, lit by the speed:
//   0–20 km/h  faint blue light,
//   20–40 km/h the core's energy rises (core, conduits, emitters),
//   40–55 km/h core blazing white-blue (+ the energy trail, BoardEffects).
// The side bands follow the acceleration, the cooling glow the load.
import * as THREE from 'three';

/** Id of the TENZA VOLT-X in HOVERBOARD_MODELS. */
export const VOLT_X_ID = 14;

/** Energy trail strength (0…1) at this speed: from 40 km/h, full at 55. */
export function voltXTrail(speedMs: number): number {
  return Math.max(0, Math.min(1, (Math.abs(speedMs) * 3.6 - 40) / 15));
}

/** Core energy (0…1) at this speed: faint up to 20 km/h, rising to 40, blazing at 55. */
export function voltXEnergy(speedMs: number): number {
  const k = Math.abs(speedMs) * 3.6;
  if (k <= 20) return 0.12 + 0.08 * (k / 20);
  if (k <= 40) return 0.2 + 0.5 * ((k - 20) / 20);
  return 0.7 + 0.3 * Math.min(1, (k - 40) / 15);
}

let template: Promise<THREE.Object3D | null> | null = null;

/** The model, loaded on first use (null if it could not be loaded: the classic board stays). */
export function loadVoltX(): Promise<THREE.Object3D | null> {
  template ??= (async () => {
    try {
      const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
        import('three/examples/jsm/loaders/GLTFLoader.js'),
        import('three/examples/jsm/libs/meshopt_decoder.module.js'),
      ]);
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      const gltf = await loader.loadAsync(new URL('../../assets/models/tenza-volt-x.gltf.json', import.meta.url).href);
      return gltf.scene;
    } catch (e) {
      console.warn('[TENZA] VOLT-X model not loaded', e);
      return null;
    }
  })();
  return template;
}

// Plain materials in place of the file's (no transmission pass, clear-coat or
// anisotropy: the same look for a fraction of the cost); shared by all VOLT-X.
let shared: Record<string, THREE.Material> | null = null;
function sharedMaterials(): Record<string, THREE.Material> {
  shared ??= {
    Satin_Black_Metal: new THREE.MeshStandardMaterial({ color: 0x24262a, metalness: 0.6, roughness: 0.42 }),
    Carbon_Fiber_Matte: new THREE.MeshStandardMaterial({ color: 0x15171b, metalness: 0.15, roughness: 0.62 }),
    Dark_Tech_Glass: new THREE.MeshStandardMaterial({ color: 0x0f2236, metalness: 0.2, roughness: 0.06, transparent: true, opacity: 0.42, depthWrite: false }),
    Dark_Gunmetal: new THREE.MeshStandardMaterial({ color: 0x42454c, metalness: 0.95, roughness: 0.28 }),
    Brushed_Titanium: new THREE.MeshStandardMaterial({ color: 0xc4c3c1, metalness: 1, roughness: 0.32 }),
    Grip_AntiSlip: new THREE.MeshStandardMaterial({ color: 0x1d1d20, metalness: 0, roughness: 0.95 }),
  };
  return shared;
}

const WHITE = new THREE.Color(0xe8f6ff);

/** One VOLT-X (the rider's, or another player's): its own glowing parts. */
export class VoltXBoard {
  readonly group = new THREE.Group();
  /** Colour of the core's light (for the board's point light and ground halo). */
  readonly glow = new THREE.Color();
  /** Colour of the energy trail (bluer than the core). */
  readonly trail = new THREE.Color();
  private core = new THREE.MeshBasicMaterial({ toneMapped: false });
  private conduits = new THREE.MeshBasicMaterial({ toneMapped: false });
  private sides = new THREE.MeshBasicMaterial({ toneMapped: false });
  private cooling = new THREE.MeshBasicMaterial({ toneMapped: false });
  private energy = 0;
  /** Core energy now (0…1, smoothed). */
  get level(): number {
    return this.energy;
  }
  private push = 0;
  private lastSpeed = 0;
  private tmp = new THREE.Color();

  constructor(model: THREE.Object3D, shadows: boolean) {
    const own: Record<string, THREE.Material> = {
      Energy_Core: this.core, LED_Electric_Blue: this.conduits, LED_Side_Throttle: this.sides, LED_Dim: this.cooling,
    };
    const mats = sharedMaterials();
    const board = model.clone(true);
    board.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const name = (m.material as THREE.Material).name;
      m.material = own[name] ?? mats[name] ?? mats.Dark_Gunmetal;
      m.castShadow = shadows && !own[name];
    });
    // The file is 1 m long, nose towards +x: the game's deck is 2.3 m long, nose towards +z
    board.rotation.y = -Math.PI / 2;
    board.scale.setScalar(2.25);
    board.position.y = -0.04;
    this.group.add(board);
  }

  /** `led`: the board's LED colour (electric blue, or the rider's own; it blinks on a low battery). */
  update(dt: number, time: number, speed: number, powered: boolean, led: THREE.Color) {
    // Smoothed: the light swells and fades rather than jumping
    const k = Math.min(1, dt * 4);
    this.energy += ((powered ? voltXEnergy(speed) : 0) - this.energy) * k;
    // Speeding up: the side bands light up with the push (speed gained)
    const gain = dt > 0 ? (Math.abs(speed) - this.lastSpeed) / dt : 0;
    this.lastSpeed = Math.abs(speed);
    this.push += ((powered ? Math.max(0, Math.min(1, gain / 2.5)) : 0) - this.push) * Math.min(1, dt * 6);
    if (!powered) {
      for (const m of [this.core, this.conduits, this.sides, this.cooling]) m.color.setHex(0x05070a);
      this.glow.setHex(0x000000);
      this.trail.setHex(0x000000);
      return;
    }
    const e = this.energy;
    // Faster pulse as the energy rises
    const pulse = 1 + Math.sin(time * (3 + e * 14)) * (0.06 + e * 0.1);
    // Core: blue, whitening as it blazes
    this.tmp.copy(led).lerp(WHITE, Math.max(0, (e - 0.2) / 0.8) * 0.85);
    this.core.color.copy(this.tmp).multiplyScalar((0.25 + e * 1.6) * pulse);
    this.glow.copy(this.tmp).multiplyScalar(0.4 + e * 0.9);
    this.trail.copy(led).lerp(WHITE, 0.3).multiplyScalar(0.55 + e * 0.45);
    // Conduits and emitters: the energy flowing out of the core
    this.conduits.color.copy(led).lerp(WHITE, e * 0.35).multiplyScalar(0.3 + e * 1.2);
    // Side bands: the push when speeding up
    this.sides.color.copy(led).multiplyScalar(0.3 + e * 0.4 + this.push * 1.1);
    this.cooling.color.copy(led).multiplyScalar(0.18 + e * 0.5);
  }
}
