// The snowplow (public/models/camion-deneigeur.glb, the designer's Blender
// model: front towards +Z, metres, ground at 0): drawn where the traffic's
// snowplows are (TrafficSystem.plows), its wheels turning, its four beacons
// flashing one after the other and its hazard lights (every amber light)
// blinking together while it works, and the snow its blade pushes off the
// road thrown out to the right.
import * as THREE from 'three';
import { getGlowTexture } from '../world/textures';

const FILE = 'models/camion-deneigeur.glb';
/** Snowplows drawn at most (the traffic never has more near the player). */
const MAX_PLOWS = 3;
const WHEEL_R = 0.515;
/** Snow thrown by the blade: flakes per truck. */
const SPRAY = 90;

const isGlb = (b: ArrayBuffer) => b.byteLength > 12 && new Uint32Array(b, 0, 1)[0] === 0x46546c67;
let loading: Promise<THREE.Group | null> | null = null;
/** The model, loaded once (null if the file is missing). */
export function loadSnowPlow(): Promise<THREE.Group | null> {
  if (loading) return loading;
  loading = (async () => {
    if (typeof document === 'undefined') return null;
    try {
      let buf: ArrayBuffer | null = null;
      try {
        const r = await fetch(new URL(FILE, document.baseURI).href);
        const b = r.ok ? await r.arrayBuffer() : null;
        buf = b && isGlb(b) ? b : null;
      } catch { buf = null; }
      // (where .glb files are not served — the online preview — the same bytes as a script)
      if (!buf) {
        try {
          const m = await import(/* @vite-ignore */ new URL(`${FILE}.js`, document.baseURI).href) as { default: string };
          const bin = atob(m.default);
          const u8 = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
          buf = isGlb(u8.buffer) ? u8.buffer : null;
        } catch { buf = null; }
      }
      if (!buf) return null;
      const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
      const gltf = await new GLTFLoader().parseAsync(buf, '');
      return gltf.scene;
    } catch {
      return null;
    }
  })();
  return loading;
}

interface Plow {
  root: THREE.Group;
  wheels: THREE.Object3D[];
  beacons: THREE.MeshStandardMaterial[];
  hazard: THREE.MeshStandardMaterial | null;
  lastX: number;
  lastZ: number;
}

const _q = new THREE.Quaternion();
const _x = new THREE.Vector3(1, 0, 0);

const _v = new THREE.Vector3();

export class SnowPlowFleet {
  readonly group = new THREE.Group();
  private src: THREE.Group | null = null;
  private pool: Plow[] = [];
  // the snow thrown off the road (world coordinates): position, speed, life left
  private sprayPos = new Float32Array(MAX_PLOWS * SPRAY * 3).fill(-500);
  private sprayVel = new Float32Array(MAX_PLOWS * SPRAY * 3);
  private sprayLife = new Float32Array(MAX_PLOWS * SPRAY);
  private spray: THREE.Points;
  private lastTime = NaN;

  constructor() {
    this.group.name = 'snowplows';
    void loadSnowPlow().then((m) => { this.src = m; });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.sprayPos, 3));
    this.spray = new THREE.Points(g, new THREE.PointsMaterial({ map: getGlowTexture(), color: 0xf4f8ff, size: 0.35, transparent: true, opacity: 0.85, depthWrite: false }));
    this.spray.frustumCulled = false;
    this.spray.visible = false;
    this.group.add(this.spray);
  }

  private make(): Plow | null {
    if (!this.src) return null;
    const root = this.src.clone(true);
    const wheels: THREE.Object3D[] = [];
    const beacons: THREE.MeshStandardMaterial[] = [];
    let hazard: THREE.MeshStandardMaterial | null = null;
    root.traverse((o) => {
      if (/^Roue_/.test(o.name)) wheels.push(o);
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      const swap = (m: THREE.Material) => {
        const sm = m as THREE.MeshStandardMaterial;
        // each beacon its own (they flash in turn); the amber lights one per truck (the hazards blink together)
        if (sm.name === 'Gyrophare_Ambre') {
          const c = sm.clone();
          c.toneMapped = false;
          beacons.push(c);
          return c;
        }
        if (sm.name === 'Feu_Ambre') {
          if (!hazard) {
            hazard = sm.clone();
            hazard.toneMapped = false;
          }
          return hazard;
        }
        if (sm.emissiveIntensity > 2) {
          // (the designer's strengths are for Blender's bloom: the lamps here at about 1.5)
          const c = sm.clone();
          c.emissiveIntensity = 1.5;
          c.toneMapped = false;
          return c;
        }
        return sm;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
    });
    this.group.add(root);
    return { root, wheels, beacons, hazard, lastX: NaN, lastZ: NaN };
  }

  /**
   * Places the snowplows of the traffic; the others of the pool are hidden.
   * `snow` (0 … 1): snow lying on the ground — the blades throw it aside.
   */
  update(list: { x: number; y: number; z: number; heading: number; speed: number; pitch: number; appear: number }[], time: number, snow = 0) {
    const dt = Number.isNaN(this.lastTime) ? 0 : Math.min(0.1, Math.max(0, time - this.lastTime));
    this.lastTime = time;
    let spraying = false;
    for (let i = 0; i < MAX_PLOWS; i++) {
      const q = list[i];
      let p = this.pool[i];
      if (q && !p) {
        const made = this.make();
        if (made) this.pool[i] = p = made;
      }
      if (!p) continue;
      if (!q) {
        p.root.visible = false;
        p.lastX = NaN;
        continue;
      }
      p.root.visible = true;
      p.root.position.set(q.x, q.y, q.z);
      p.root.rotation.set(-q.pitch, q.heading, 0, 'YXZ');
      p.root.scale.setScalar(Math.max(1e-3, Math.min(1, q.appear)));
      // the wheels roll as far as it went
      const d = Number.isNaN(p.lastX) ? 0 : Math.hypot(q.x - p.lastX, q.z - p.lastZ);
      p.lastX = q.x;
      p.lastZ = q.z;
      if (d > 0 && d < 5) {
        _q.setFromAxisAngle(_x, d / WHEEL_R);
        for (const w of p.wheels) w.quaternion.premultiply(_q);
      }
      // four beacons sweeping in turn, the hazard lights blinking (1.5 a second)
      p.beacons.forEach((m, k) => {
        const s = Math.max(0, Math.sin(time * 9 + k * 1.6 + i));
        m.emissiveIntensity = 0.25 + 2.6 * s * s * s;
      });
      if (p.hazard) p.hazard.emissiveIntensity = (time * 1.5 + i * 0.2) % 1 < 0.55 ? 2.2 : 0.08;
      // the blade's snow: thrown out at its right end (the truck's right is -X), more the faster it goes
      if (snow > 0.05 && q.speed > 1.5 && q.appear > 0.9) {
        spraying = true;
        const sin = Math.sin(q.heading), cos = Math.cos(q.heading);
        let want = Math.min(8, Math.round(q.speed * snow * dt * 6 + Math.random() * 0.8));
        for (let j = i * SPRAY; j < (i + 1) * SPRAY && want > 0; j++) {
          if (this.sprayLife[j] > 0) continue;
          want--;
          // local spot: right end of the blade, ground level
          const lx = -1.7 - Math.random() * 0.3, lz = 4.6 + Math.random() * 0.4;
          this.sprayPos[j * 3] = q.x + lx * cos + lz * sin;
          this.sprayPos[j * 3 + 1] = q.y + 0.3 + Math.random() * 0.4;
          this.sprayPos[j * 3 + 2] = q.z - lx * sin + lz * cos;
          // out to the right and up, plus a little of the truck's speed
          _v.set(-(2.5 + Math.random() * 3), 2 + Math.random() * 2.5, Math.random() * 1.5);
          this.sprayVel[j * 3] = _v.x * cos + _v.z * sin + sin * q.speed * 0.3;
          this.sprayVel[j * 3 + 1] = _v.y;
          this.sprayVel[j * 3 + 2] = -_v.x * sin + _v.z * cos + cos * q.speed * 0.3;
          this.sprayLife[j] = 0.7 + Math.random() * 0.5;
        }
      }
    }
    // the flakes fly, fall and settle
    let alive = false;
    for (let j = 0; j < this.sprayLife.length; j++) {
      if (this.sprayLife[j] <= 0) continue;
      this.sprayLife[j] -= dt;
      if (this.sprayLife[j] <= 0) {
        this.sprayPos[j * 3 + 1] = -500;
        continue;
      }
      alive = true;
      this.sprayVel[j * 3 + 1] -= 9.8 * dt;
      this.sprayPos[j * 3] += this.sprayVel[j * 3] * dt;
      this.sprayPos[j * 3 + 1] += this.sprayVel[j * 3 + 1] * dt;
      this.sprayPos[j * 3 + 2] += this.sprayVel[j * 3 + 2] * dt;
    }
    this.spray.visible = alive || spraying;
    if (this.spray.visible) (this.spray.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }
}
