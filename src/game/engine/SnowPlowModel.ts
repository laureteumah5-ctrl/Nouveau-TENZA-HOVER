// The snowplow (public/models/camion-deneigeur.glb, the designer's Blender
// model: front towards +Z, metres, ground at 0): drawn where the traffic's
// snowplows are (TrafficSystem.plows), its wheels turning, its four beacons
// flashing one after the other and its hazard lights (every amber light)
// blinking together while it works, and the snow its blade pushes off the
// road thrown out to the side: its blade turned to throw it to the right in
// the right lane, to the left in the left lane. Its two wipers sweep as the
// cars' do (Wipers: in place of the still ones of the model).
import * as THREE from 'three';
import { addVehicleSnow, snowLayer } from './SnowLayer';
import { getGlowTexture } from '../world/textures';
import { readGlb } from './glbFile';
import { PLOW_DEPOT_BAYS } from '../../data/plowDepot';
import { show } from './CarModels';
import { farView } from './farView';
import { NEVER, TRUCK_FRONT, WiperBlades, addGlassFilm, findPane, markPanes, stepWipers, type Pane, type WiperState } from './Wipers';

const FILE = 'models/camion-deneigeur.glb';
/** Snowplows drawn at most (the traffic never has more near the player). */
const MAX_PLOWS = 6;
const WHEEL_R = 0.515;
/** The blade's angle (rad, about the pivot): turned 22° (the designer's), to the right or the left. */
const BLADE_ANGLE = 0.384;
/** How fast it turns from one side to the other (rad/s). */
const BLADE_TURN = 0.6;
/** Snow thrown by the blade: flakes per truck. */
const SPRAY = 90;

let loading: Promise<THREE.Group | null> | null = null;
/** The model, loaded once (null if the file is missing). */
export function loadSnowPlow(): Promise<THREE.Group | null> {
  if (loading) return loading;
  loading = (async () => {
    try {
      const buf = await readGlb(FILE);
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
  /** The blade's pivot and its angle now (negative: throws to the right). */
  blade: THREE.Object3D | null;
  bladeAngle: number;
  lastX: number;
  lastZ: number;
  wipe?: WiperState;
  /** The same for its windscreen's shader (k, rest). */
  glass: { value: THREE.Vector2 };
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
  /** The snowplows waiting in the depot's yard (lights off). */
  private parked: Plow[] = [];
  private pane: Pane | null = null;
  private blades = new WiperBlades((MAX_PLOWS + PLOW_DEPOT_BAYS.length) * TRUCK_FRONT.length);

  constructor() {
    this.group.name = 'snowplows';
    void loadSnowPlow().then((m) => { this.src = m; });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.sprayPos, 3));
    this.spray = new THREE.Points(g, new THREE.PointsMaterial({ map: getGlowTexture(), color: 0xf4f8ff, size: 0.35, transparent: true, opacity: 0.85, depthWrite: false }));
    this.spray.frustumCulled = false;
    this.spray.visible = false;
    this.group.add(this.spray, this.blades.mesh);
  }

  private make(): Plow | null {
    if (!this.src) return null;
    const root = this.src.clone(true);
    const wheels: THREE.Object3D[] = [];
    const beacons: THREE.MeshStandardMaterial[] = [];
    let hazard: THREE.MeshStandardMaterial | null = null;
    let blade: THREE.Object3D | null = null;
    const glass = { value: new THREE.Vector2(NEVER, 0) };
    root.traverse((o) => {
      // (a wheel's tyre and rim are meshes under its node: only the node turns, about the axle)
      if (/^Roue_/.test(o.name) && !/^Roue_/.test(o.parent?.name ?? '')) wheels.push(o);
      if (o.name === 'Lame_Pivot_Orientation') blade = o;
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      const part = `${o.name} ${o.parent?.name ?? ''}`;
      // (its own wipers do not move: those of Wipers are drawn instead)
      if (/Essuie_Glaces/.test(part)) mesh.visible = false;
      const swap = (m: THREE.Material) => {
        const sm = m as THREE.MeshStandardMaterial;
        // the windscreen: one per truck, wiped by its own wipers
        if (sm.name === 'Verre_Teinte' && /Pare_Brise/.test(part)) {
          this.pane ??= findPane(mesh.geometry, 1, TRUCK_FRONT);
          if (!mesh.geometry.attributes.aPane) markPanes(mesh.geometry, [this.pane]);
          const c = sm.clone();
          addVehicleSnow(c, 0.75, snowLayer);
          addGlassFilm(c, TRUCK_FRONT, [], glass);
          return c;
        }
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
        if (sm.isMeshStandardMaterial && !sm.transparent && !(sm.emissiveIntensity > 0 && sm.emissive.getHex())) addVehicleSnow(sm, 0.75, snowLayer);
        return sm;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
    });
    this.group.add(root);
    return { root, wheels, beacons, hazard, blade, bladeAngle: -BLADE_ANGLE, lastX: NaN, lastZ: NaN, glass };
  }

  /** Draws the wipers of a truck near the camera. */
  private wipers(p: Plow) {
    const q = p.root.position;
    if (!this.pane || !farView.within(q.x, q.y + 2, q.z, 60)) return;
    p.root.updateMatrix();
    this.blades.add(p.root.matrix, this.pane, p.glass.value.x);
  }

  /** Shows `n` snowplows waiting in the depot's yard (lights off, blade straight on). */
  setParked(n: number) {
    for (let i = 0; i < PLOW_DEPOT_BAYS.length; i++) {
      let p = this.parked[i];
      if (i < n && !p) {
        const made = this.make();
        if (!made) return;
        const b = PLOW_DEPOT_BAYS[i];
        made.root.position.set(b.x, 0.3, b.z);
        made.root.rotation.set(0, b.heading, 0);
        for (const m of made.beacons) m.emissiveIntensity = 0.05;
        if (made.hazard) made.hazard.emissiveIntensity = 0.05;
        made.blade?.rotation.set(0, 0, 0);
        this.parked[i] = p = made;
      }
      if (p) p.root.visible = i < n;
    }
  }

  /**
   * Places the snowplows of the traffic; the others of the pool are hidden.
   * `snow` (0 … 1): snow lying on the ground — the blades throw it aside.
   */
  update(list: { x: number; y: number; z: number; heading: number; speed: number; pitch: number; appear: number; left?: boolean }[], time: number, snow = 0) {
    const dt = Number.isNaN(this.lastTime) ? 0 : Math.min(0.1, Math.max(0, time - this.lastTime));
    this.lastTime = time;
    let spraying = false;
    this.blades.n = 0;
    for (const p of this.parked) if (p?.root.visible) this.wipers(p);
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
      // the blade: turned to throw the snow to the right (right lane) or the left (left lane);
      // a truck just shown has it already set
      const want = q.left ? BLADE_ANGLE : -BLADE_ANGLE;
      if (!p.root.visible || Number.isNaN(p.lastX)) p.bladeAngle = want;
      else p.bladeAngle += Math.max(-BLADE_TURN * dt, Math.min(BLADE_TURN * dt, want - p.bladeAngle));
      if (p.blade) p.blade.rotation.set(0, p.bladeAngle, 0);
      p.root.visible = true;
      p.root.position.set(q.x, q.y, q.z);
      p.root.rotation.set(-q.pitch, q.heading, 0, 'YXZ');
      p.root.scale.setScalar(Math.max(1e-3, Math.min(1, q.appear)));
      p.wipe = stepWipers(p.wipe, time, i * 7 + 3, true, snow > 0.15);
      p.glass.value.set(p.wipe.k, p.wipe.rest);
      this.wipers(p);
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
      // the blade's snow: thrown out at its trailing end (the truck's right is -X), more the faster it goes
      if (snow > 0.05 && q.speed > 1.5 && q.appear > 0.9) {
        spraying = true;
        const sin = Math.sin(q.heading), cos = Math.cos(q.heading);
        let want = Math.min(8, Math.round(q.speed * snow * dt * 6 + Math.random() * 0.8));
        for (let j = i * SPRAY; j < (i + 1) * SPRAY && want > 0; j++) {
          if (this.sprayLife[j] > 0) continue;
          want--;
          // local spot: trailing end of the blade, ground level
          const side = p.bladeAngle > 0 ? 1 : -1;
          const lx = side * (1.7 + Math.random() * 0.3), lz = 4.6 + Math.random() * 0.4;
          this.sprayPos[j * 3] = q.x + lx * cos + lz * sin;
          this.sprayPos[j * 3 + 1] = q.y + 0.3 + Math.random() * 0.4;
          this.sprayPos[j * 3 + 2] = q.z - lx * sin + lz * cos;
          // out to that side and up, plus a little of the truck's speed
          _v.set(side * (2.5 + Math.random() * 3), 2 + Math.random() * 2.5, Math.random() * 1.5);
          this.sprayVel[j * 3] = _v.x * cos + _v.z * sin + sin * q.speed * 0.3;
          this.sprayVel[j * 3 + 1] = _v.y;
          this.sprayVel[j * 3 + 2] = -_v.x * sin + _v.z * cos + cos * q.speed * 0.3;
          this.sprayLife[j] = 0.7 + Math.random() * 0.5;
        }
      }
    }
    show(this.blades.mesh, this.blades.n);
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
