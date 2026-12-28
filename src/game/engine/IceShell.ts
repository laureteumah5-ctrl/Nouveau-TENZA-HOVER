// The ice a freezing rain leaves on the rider's board: icicles that hang from its
// edges down to the ground, lumps frozen round it. The more ice, the more of
// them; each blow breaks some off in shards. Child of the board's group, sized to
// whatever board is shown (its box, measured by GrimeLayer). The clear skin on the
// board itself is GrimeFilm's. When it is stuck: systems/Climate (BOARD_STUCK).
import * as THREE from 'three';

const ICICLES = 44, LUMPS = 14, SHARDS = 26;
const rnd = (i: number, k: number) => {
  const s = Math.sin(i * 91.7 + k * 237.3) * 43758.5453;
  return s - Math.floor(s);
};

export class IceShell {
  readonly group = new THREE.Group();
  /** The bits flying off: in the world, not on the board. */
  readonly shards: THREE.InstancedMesh;
  private icicles: THREE.InstancedMesh;
  private lumps: THREE.InstancedMesh;
  private shown = '';
  private bits: { x: number; y: number; z: number; vx: number; vy: number; vz: number; r: number; t: number }[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor() {
    this.group.name = 'ice';
    const mat = new THREE.MeshStandardMaterial({ color: 0xcfe8f7, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.72, flatShading: true });
    // (hanging from its base, one unit long)
    const cone = new THREE.ConeGeometry(1, 1, 5).rotateX(Math.PI).translate(0, -0.5, 0);
    const mk = (g: THREE.BufferGeometry, n: number) => {
      const im = new THREE.InstancedMesh(g, mat, n);
      im.count = 0;
      im.frustumCulled = false;
      return im;
    };
    this.icicles = mk(cone, ICICLES);
    this.lumps = mk(new THREE.IcosahedronGeometry(1, 0), LUMPS);
    this.shards = mk(new THREE.TetrahedronGeometry(1, 0), SHARDS);
    this.group.add(this.icicles, this.lumps);
  }

  /** `ground`: the height of the ground in the board's frame. */
  update(ice: number, box: THREE.Box3, ground: number) {
    const k = Math.max(0, Math.min(1, (ice - 0.12) / 0.88));
    const key = k <= 0 ? '' : `${Math.round(k * 40)}|${box.min.x.toFixed(2)}|${box.min.z.toFixed(2)}|${box.min.y.toFixed(2)}|${ground.toFixed(2)}`;
    this.group.visible = k > 0;
    if (key === this.shown) return;
    this.shown = key;
    const n = Math.round(ICICLES * Math.min(1, 0.25 + k)), hang = Math.max(0.03, box.min.y + (box.max.y - box.min.y) * 0.45 - ground);
    const w = box.max.x - box.min.x, l = box.max.z - box.min.z;
    if (k > 0) {
      for (let i = 0; i < n; i++) {
        // (round the edge, shared out by its length)
        let d = ((i + 0.6 * rnd(i, 1)) / ICICLES) * 2 * (w + l), x: number, z: number;
        if (d < l) [x, z] = [box.min.x, box.min.z + d];
        else if ((d -= l) < w) [x, z] = [box.min.x + d, box.max.z];
        else if ((d -= w) < l) [x, z] = [box.max.x, box.max.z - d];
        else [x, z] = [box.max.x - (d - l), box.min.z];
        const long = Math.min(hang, (0.05 + 0.2 * rnd(i, 2) + 0.3 * k * rnd(i, 3)) * (0.5 + k)), r = (0.012 + 0.03 * rnd(i, 4)) * (0.6 + 0.9 * k);
        // (a little inside the box: under the rounded noses too)
        this.m.compose(this.v.set(x * 0.93, ground + hang, z * 0.94), this.q.identity(), this.s.set(r, long, r));
        this.icicles.setMatrixAt(i, this.m);
      }
      const on = Math.round(LUMPS * k);
      for (let i = 0; i < on; i++) {
        // (along the sides, a few at the nose and the tail, half way up the board)
        this.e.set(0, rnd(i, 5) * 6, 0);
        const r = (0.03 + 0.04 * rnd(i, 7)) * (0.5 + 0.7 * k), end = i % 4 === 3, s = rnd(i, 6) < 0.5 ? -1 : 1;
        const x = end ? w * 0.3 * (rnd(i, 8) - 0.5) * 2 : s * w * 0.46, z = end ? s * l * 0.48 : l * 0.4 * (rnd(i, 9) - 0.5) * 2;
        this.m.compose(this.v.set((box.min.x + box.max.x) / 2 + x, ground + hang * (0.7 + 0.3 * rnd(i, 10)), (box.min.z + box.max.z) / 2 + z), this.q.setFromEuler(this.e), this.s.set(r * 1.2, r * 0.8, r * 1.4));
        this.lumps.setMatrixAt(i, this.m);
      }
      this.icicles.count = n;
      this.lumps.count = on;
      this.icicles.instanceMatrix.needsUpdate = this.lumps.instanceMatrix.needsUpdate = true;
    }
  }

  /** A blow: shards thrown up round a point of the world. */
  burst(x: number, y: number, z: number, n: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = 0.7 + Math.random() * 1.8;
      this.bits.push({ x: x + Math.cos(a) * 0.35 * Math.random(), y: y + 0.05 + Math.random() * 0.1, z: z + Math.sin(a) * 0.7 * Math.random(), vx: Math.cos(a) * v, vy: 1.2 + Math.random() * 2.2, vz: Math.sin(a) * v, r: 0.018 + Math.random() * 0.045, t: 0 });
    }
    while (this.bits.length > SHARDS) this.bits.shift();
  }

  /** The shards fall, lie a moment, melt. `ground`: its height (world). */
  fly(dt: number, ground: number) {
    if (!this.bits.length && !this.shards.count) return;
    let n = 0;
    for (const b of this.bits) {
      b.t += dt;
      b.vy -= 9.81 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      if (b.y < ground + b.r * 0.4) {
        b.y = ground + b.r * 0.4;
        b.vy *= -0.25;
        b.vx *= 0.8;
        b.vz *= 0.8;
      }
      const r = b.r * Math.max(0.001, Math.min(1, (2.6 - b.t) / 0.6)), spin = Math.min(b.t, 0.9) * 9;
      this.e.set(spin + b.r * 100, spin * 0.7, b.r * 60);
      this.m.compose(this.v.set(b.x, b.y, b.z), this.q.setFromEuler(this.e), this.s.set(r, r * 0.6, r * 1.3));
      this.shards.setMatrixAt(n++, this.m);
    }
    this.bits = this.bits.filter((b) => b.t < 2.6);
    this.shards.count = this.bits.length ? n : 0;
    this.shards.instanceMatrix.needsUpdate = true;
  }
}
