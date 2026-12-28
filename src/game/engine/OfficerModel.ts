// The police officer on foot, Agent Lucas (public/models/agent-lucas.glb, the
// designer's Blender model: front towards +Z, metres, ground at 0; the -hd
// file for the high qualities), drawn where PoliceOfficer says: standing,
// running (his run's own pace follows how fast he goes), and the arrest, in
// step with the rider's (PilotModel.arrested). Loaded at the first star.
import * as THREE from 'three';
import { CUFF_SECS, type PoliceOfficer } from './PoliceOfficer';
import { readGlb } from './glbFile';

/** The run's speed as animated (m/s), and how much faster it may be played. */
const RUN_SPEED = 3.4, RUN_FASTEST = 1.55;

interface Agent {
  scene: THREE.Group;
  clips: THREE.AnimationClip[];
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
        const gltf = await new GLTFLoader().parseAsync(buf, '');
        return { scene: gltf.scene, clips: gltf.animations };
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
  /** How much of each is shown: running, the arrest (the rest: standing). */
  private runK = 0;
  private cuffK = 0;
  private asked = false;
  private last: { x: number; z: number } | null = null;
  private pace = 0;

  constructor(private shadows: boolean) {
    this.group.name = 'officer';
    this.group.visible = false;
  }

  /** The model is fetched (once), ready before he gets out. */
  preload(hd: boolean) {
    if (this.asked) return;
    this.asked = true;
    void loadAgent(hd ? 'models/agent-lucas-hd.glb' : 'models/agent-lucas.glb').then((a) => a ?? loadAgent('models/agent-lucas.glb')).then((a) => {
      if (!a) return;
      a.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.castShadow = this.shadows;
        // (one person, its bones far from where it was built: always drawn)
        m.frustumCulled = false;
        const mat = m.material as THREE.MeshStandardMaterial;
        if (mat.emissiveIntensity > 1.4) mat.emissiveIntensity = 1.4;
      });
      this.group.add(a.scene);
      const mixer = this.mixer = new THREE.AnimationMixer(a.scene);
      const action = (name: string) => {
        const c = a.clips.find((k) => k.name === name);
        if (!c) return null;
        const act = mixer.clipAction(c).play();
        act.setEffectiveWeight(0);
        return act;
      };
      this.idle = action('Attente');
      this.run = action('Course');
      this.cuff = action('Arrestation');
      if (this.cuff) {
        this.cuff.setLoop(THREE.LoopOnce, 1);
        this.cuff.clampWhenFinished = true;
      }
    });
  }

  update(dt: number, o: Readonly<PoliceOfficer> | null) {
    this.group.visible = o !== null && this.mixer !== null;
    if (!o) {
      this.last = null;
      this.runK = this.cuffK = this.pace = 0;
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
    this.runK += Math.max(-ease, Math.min(ease, Math.min(1, this.pace / 1.6) - this.runK));
    this.cuff?.setEffectiveWeight(this.cuffK);
    this.run?.setEffectiveWeight((1 - this.cuffK) * this.runK);
    this.idle?.setEffectiveWeight((1 - this.cuffK) * (1 - this.runK));
    this.run?.setEffectiveTimeScale(Math.max(0.45, Math.min(RUN_FASTEST, this.pace / RUN_SPEED)));
    // (the arrest: exactly where the rider's is)
    if (this.cuff) {
      this.cuff.paused = true;
      this.cuff.enabled = true;
      if (t !== null) this.cuff.time = Math.min(CUFF_SECS - 1e-3, t);
    }
    this.mixer.update(dt);
  }
}
