// The police officer on foot, Agent Lucas (public/models/agent-lucas.glb, the
// designer's Blender model: front towards +Z, metres, ground at 0; the -hd
// file for the high qualities), drawn where PoliceOfficer says: standing,
// running (his run's own pace follows how fast he goes), and the arrest, in
// step with the rider's (PilotModel.arrested). Loaded at the first star. Also
// drawn after the other players online (RemotePlayers), and filling up a police
// car at a gas station (GasLife): one model, a copy each.
import * as THREE from 'three';
import { CUFF_SECS } from './PoliceOfficer';
import { readGlb } from './glbFile';

/** The run's speed as animated (m/s), and how much faster it may be played. */
const RUN_SPEED = 3.4, RUN_FASTEST = 1.55;

/** Where to draw him: PoliceOfficer, or another player's (multiplayer/service SharedOfficer). */
export interface OfficerPose {
  x: number; y: number; z: number; heading: number; sink: number; cuffT: number | null;
  /** At ease: he walks, never runs. */
  calm?: boolean;
  /** What his right hand holds (world), if anything. */
  grip?: { x: number; y: number; z: number };
}

/** How much of the run's swing a walk keeps, by bone; the strides are shorter by as much. */
const WALK = { legs: 0.52, arms: 0.3, rest: 0.22 };
/** His walk: the run's movements, much smaller, round the way he stands. */
function walkOf(idle: THREE.AnimationClip, run: THREE.AnimationClip): THREE.AnimationClip {
  const N = 16, a = new THREE.Quaternion(), b = new THREE.Quaternion(), tracks: THREE.KeyframeTrack[] = [];
  const times = Array.from({ length: N + 1 }, (_, i) => (run.duration * i) / N);
  for (const r of run.tracks) {
    const still = idle.tracks.find((t) => t.name === r.name);
    if (!still) continue;
    const size = r.getValueSize(), at = (size === 4 ? new THREE.QuaternionLinearInterpolant(r.times, r.values, size, new Float32Array(size)) : new THREE.LinearInterpolant(r.times, r.values, size, new Float32Array(size))), from = Array.from(still.values.slice(0, size));
    const k = /^(UpLeg|Leg|Foot|Toe)/.test(r.name) ? WALK.legs : /^(Arm|ForeArm)/.test(r.name) ? WALK.arms : WALK.rest;
    const out: number[] = [];
    for (const t of times) {
      const v = at.evaluate(t);
      if (size === 4) out.push(...a.fromArray(from).slerp(b.set(v[0], v[1], v[2], v[3]), k).toArray());
      else for (let i = 0; i < size; i++) out.push(from[i] + (v[i] - from[i]) * k);
    }
    tracks.push(size === 4 ? new THREE.QuaternionKeyframeTrack(r.name, times, out) : new THREE.VectorKeyframeTrack(r.name, times, out));
  }
  return new THREE.AnimationClip('Marche', run.duration, tracks);
}

const _s = new THREE.Vector3(), _e = new THREE.Vector3(), _w = new THREE.Vector3(), _t = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3();
const _q = new THREE.Quaternion(), _r = new THREE.Quaternion();
/** Turns `bone` by the rotation (world) that brings direction `a` onto `b`, by part `k`. */
function swing(bone: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, k: number) {
  _q.setFromUnitVectors(a.normalize(), b.normalize());
  _q.slerp(_r.identity(), 1 - k);
  bone.parent!.getWorldQuaternion(_r);
  // (world turn, seen from its parent)
  bone.quaternion.premultiply(_r.clone().invert().multiply(_q).multiply(_r));
  bone.updateMatrixWorld(true);
}

interface Agent {
  /** A new one of him (his geometry and materials shared). */
  make: () => THREE.Object3D;
  clips: THREE.AnimationClip[];
  walk?: THREE.AnimationClip;
}
const loading = new Map<string, Promise<Agent | null>>();
function loadAgent(file: string): Promise<Agent | null> {
  let l = loading.get(file);
  if (!l) {
    l = (async () => {
      try {
        const buf = await readGlb(file);
        if (!buf) return null;
        const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
        const { clone } = await import('three/examples/jsm/utils/SkeletonUtils.js');
        const gltf = await new GLTFLoader().parseAsync(buf, '');
        return { make: () => clone(gltf.scene), clips: gltf.animations };
      } catch {
        return null;
      }
    })();
    loading.set(file, l);
  }
  return l;
}

export class OfficerModel {
  readonly group = new THREE.Group();
  private mixer: THREE.AnimationMixer | null = null;
  private idle: THREE.AnimationAction | null = null;
  private run: THREE.AnimationAction | null = null;
  private cuff: THREE.AnimationAction | null = null;
  private walk: THREE.AnimationAction | null = null;
  /** His right arm, and how far it is on its way to what it holds (and where that was). */
  private arm: { upper: THREE.Object3D; fore: THREE.Object3D; hand: THREE.Object3D } | null = null;
  private gripK = 0;
  private grip = new THREE.Vector3();
  /** How much of each is shown: running, the arrest (the rest: standing). */
  private runK = 0;
  private cuffK = 0;
  private asked = false;
  private gone = false;
  private last: { x: number; z: number } | null = null;
  private pace = 0;

  /** Where he is (null: no officer). */
  get at(): { x: number; z: number } | null {
    return this.last;
  }

  /** He can be drawn. */
  get ready(): boolean {
    return this.mixer !== null;
  }

  constructor(private shadows: boolean) {
    this.group.name = 'officer';
    this.group.visible = false;
  }

  /** The model is fetched (once), ready before he gets out. */
  preload(hd: boolean) {
    if (this.asked) return;
    this.asked = true;
    void loadAgent(hd ? 'models/agent-lucas-hd.glb' : 'models/agent-lucas.glb').then((a) => a ?? loadAgent('models/agent-lucas.glb')).then((a) => {
      if (!a || this.gone) return;
      const body = a.make();
      body.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.castShadow = this.shadows;
        // (one person, its bones far from where it was built: always drawn)
        m.frustumCulled = false;
        const mat = m.material as THREE.MeshStandardMaterial;
        if (mat.emissiveIntensity > 1.4) mat.emissiveIntensity = 1.4;
      });
      this.group.add(body);
      const mixer = this.mixer = new THREE.AnimationMixer(body);
      const action = (name: string) => {
        const c = a.clips.find((k) => k.name === name);
        if (!c) return null;
        const act = mixer.clipAction(c).play();
        act.setEffectiveWeight(0);
        return act;
      };
      this.idle = action('Attente');
      const idle = a.clips.find((k) => k.name === 'Attente'), run = a.clips.find((k) => k.name === 'Course');
      if (idle && run) {
        this.walk = mixer.clipAction(a.walk ??= walkOf(idle, run)).play();
        this.walk.setEffectiveWeight(0);
      }
      // (the loader takes the dots out of the bones' names)
      const [upper, fore, hand] = ['ArmR', 'ForeArmR', 'HandR'].map((n) => body.getObjectByName(n));
      if (upper && fore && hand) this.arm = { upper, fore, hand };
      this.run = action('Course');
      this.cuff = action('Arrestation');
      if (this.cuff) {
        this.cuff.setLoop(THREE.LoopOnce, 1);
        this.cuff.clampWhenFinished = true;
      }
    });
  }

  /** Out of the scene for good (what he is made of is shared: kept). */
  dispose() {
    this.gone = true;
    this.mixer?.stopAllAction();
    this.group.removeFromParent();
    this.group.traverse((o) => (o as THREE.SkinnedMesh).skeleton?.dispose());
  }

  update(dt: number, o: Readonly<OfficerPose> | null) {
    this.group.visible = o !== null && this.mixer !== null;
    if (!o) {
      this.last = null;
      this.runK = this.cuffK = this.pace = this.gripK = 0;
      return;
    }
    this.group.position.set(o.x, o.y - o.sink, o.z);
    this.group.rotation.y = o.heading;
    // how fast he really goes (stepping up behind the rider too)
    const v = this.last && dt > 0 ? Math.min(7, Math.hypot(o.x - this.last.x, o.z - this.last.z) / dt) : 0;
    this.last = { x: o.x, z: o.z };
    this.pace += (v - this.pace) * Math.min(1, dt * 12);
    if (!this.mixer) return;
    const t = o.cuffT, ease = Math.min(1, dt / 0.22);
    this.cuffK += Math.max(-ease, Math.min(ease, (t !== null ? 1 : 0) - this.cuffK));
    this.runK += Math.max(-ease, Math.min(ease, Math.min(1, this.pace / (o.calm ? 0.7 : 1.6)) - this.runK));
    this.cuff?.setEffectiveWeight(this.cuffK);
    this.run?.setEffectiveWeight(o.calm ? 0 : (1 - this.cuffK) * this.runK);
    this.walk?.setEffectiveWeight(o.calm ? this.runK : 0);
    this.walk?.setEffectiveTimeScale(Math.max(0.35, this.pace / (RUN_SPEED * WALK.legs)));
    this.idle?.setEffectiveWeight((1 - this.cuffK) * (1 - this.runK));
    this.run?.setEffectiveTimeScale(Math.max(0.45, Math.min(RUN_FASTEST, this.pace / RUN_SPEED)));
    // (the arrest: exactly where the rider's is)
    if (this.cuff) {
      this.cuff.paused = true;
      this.cuff.enabled = true;
      if (t !== null) this.cuff.time = Math.min(CUFF_SECS - 1e-3, t);
    }
    this.mixer.update(dt);
    if (o.grip) this.grip.set(o.grip.x, o.grip.y, o.grip.z);
    this.gripK = Math.max(0, Math.min(1, this.gripK + (o.grip ? dt : -dt) / 0.45));
    if (this.gripK > 0) this.hold(this.gripK * this.gripK * (3 - 2 * this.gripK));
  }

  /** The right hand taken to `grip`, by part `k`: the elbow bent as it needs, low and outwards. */
  private hold(k: number) {
    if (!this.arm) return;
    const { upper, fore, hand } = this.arm;
    this.group.updateMatrixWorld(true);
    upper.getWorldPosition(_s);
    fore.getWorldPosition(_e);
    hand.getWorldPosition(_w);
    const a = _s.distanceTo(_e), b = _e.distanceTo(_w);
    _d.subVectors(this.grip, _s);
    const l = Math.max(Math.abs(a - b) + 0.02, Math.min(a + b - 0.01, _d.length()));
    _d.normalize();
    // the elbow's place: on the way to the hand, then off it downwards and to his right
    const x = (l * l + a * a - b * b) / (2 * l), y = Math.sqrt(Math.max(0, a * a - x * x));
    const h = this.group.rotation.y;
    _p.set(-Math.cos(h) * 0.55, -1, Math.sin(h) * 0.55).addScaledVector(_d, -_p.dot(_d)).normalize();
    _t.copy(_s).addScaledVector(_d, l);
    swing(upper, _e.sub(_s), _p.multiplyScalar(y).addScaledVector(_d, x), k);
    fore.getWorldPosition(_e);
    hand.getWorldPosition(_w);
    swing(fore, _w.sub(_e), _t.sub(_e), k);
  }
}
