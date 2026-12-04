// Snow and dirt shown on the rider's board (systems/Grime.ts): lumps of snow
// on the deck, splashes of mud on its edges and underneath. Child of the
// board's group, sized to whatever board is shown (the classic deck or a
// model): its box is measured again when the board changes.
import * as THREE from 'three';
import type { Grime } from '../../systems/Grime';

const SNOW_N = 42;
const DIRT_N = 48;
const rnd = (i: number, k: number) => {
  const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export class GrimeLayer {
  readonly group = new THREE.Group();
  private snow: THREE.InstancedMesh;
  private dirt: THREE.InstancedMesh;
  private box = new THREE.Box3();
  private measuredFor = '';
  private lastMeasure = -10;
  private shown = { snow: -1, dirt: -1 };
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor() {
    this.group.name = 'grime';
    this.snow = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshStandardMaterial({ color: 0xf7fbff, roughness: 0.95, emissive: 0x334155, emissiveIntensity: 0.12 }),
      SNOW_N,
    );
    this.dirt = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 1 }),
      DIRT_N,
    );
    for (const im of [this.snow, this.dirt]) {
      im.count = 0;
      im.frustumCulled = false;
      im.castShadow = false;
      this.group.add(im);
    }
    this.dirt.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(DIRT_N * 3), 3);
    for (let i = 0; i < DIRT_N; i++) this.dirt.setColorAt(i, new THREE.Color().setHSL(0.07 + rnd(i, 9) * 0.03, 0.35, 0.16 + rnd(i, 8) * 0.1));
  }

  /** The board's box (local to it), from the meshes shown under it. */
  private measure(board: THREE.Object3D) {
    board.updateWorldMatrix(true, true);
    const inv = new THREE.Matrix4().copy(board.matrixWorld).invert();
    const b = new THREE.Box3(), tmp = new THREE.Box3(), mm = new THREE.Matrix4();
    board.traverseVisible((o) => {
      if (o === this.group || o.parent === this.group) return;
      // (not the rings round the top boards: the lumps stay on the deck)
      for (let a: THREE.Object3D | null = o; a && a !== board; a = a.parent) if (a.name === 'wings') return;
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      const mat = mesh.material as THREE.Material & { blending?: number; transparent?: boolean };
      // (not the glows, the halo, the light beams)
      if (mat.blending === THREE.AdditiveBlending || (mat.transparent && (mat as THREE.MeshBasicMaterial).opacity < 0.6)) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      tmp.copy(mesh.geometry.boundingBox!).applyMatrix4(mm.multiplyMatrices(inv, mesh.matrixWorld));
      b.union(tmp);
    });
    if (b.isEmpty() || b.max.x - b.min.x > 4 || b.max.z - b.min.z > 5) b.set(new THREE.Vector3(-0.48, -0.1, -1.15), new THREE.Vector3(0.48, 0.08, 1.15));
    this.box.copy(b);
  }

  update(g: Grime, boardKey: string, board: THREE.Object3D, time: number) {
    if (boardKey !== this.measuredFor || (time - this.lastMeasure > 3 && this.shown.snow + this.shown.dirt > 0)) {
      if (boardKey !== this.measuredFor) this.shown = { snow: -1, dirt: -1 };
      this.measuredFor = boardKey;
      this.lastMeasure = time;
      this.group.visible = false;
      this.measure(board);
      this.group.visible = true;
      this.shown = { snow: -1, dirt: -1 };
    }
    const ns = Math.round(SNOW_N * Math.min(1, Math.pow(g.snow, 0.7) * 1.05));
    const nd = Math.round(DIRT_N * Math.min(1, Math.pow(g.dirt, 0.8)));
    const ks = Math.round(g.snow * 20), kd = Math.round(g.dirt * 20);
    if (ns !== this.shown.snow || ks !== Math.round(this.shownK.snow * 20)) this.placeSnow(ns, g.snow);
    if (nd !== this.shown.dirt || kd !== Math.round(this.shownK.dirt * 20)) this.placeDirt(nd, g.dirt);
  }
  private shownK = { snow: 0, dirt: 0 };

  private placeSnow(n: number, amount: number) {
    const b = this.box;
    const w = b.max.x - b.min.x, l = b.max.z - b.min.z;
    for (let i = 0; i < n; i++) {
      // spread over the deck, a little in from its edges; thicker in the middle
      const u = rnd(i, 1) * 0.84 + 0.08, t = rnd(i, 2) * 0.9 + 0.05;
      const x = b.min.x + u * w, z = b.min.z + t * l;
      const r = (0.05 + 0.11 * amount) * (0.6 + rnd(i, 3) * 0.7) * Math.min(1, w / 0.9);
      const th = (0.015 + 0.075 * amount) * (0.6 + rnd(i, 4) * 0.6);
      this.e.set(0, rnd(i, 5) * 6.28, 0);
      this.q.setFromEuler(this.e);
      this.m.compose(this.v.set(x, b.max.y - th * 0.25, z), this.q, this.s.set(r * 1.3, th, r));
      this.snow.setMatrixAt(i, this.m);
    }
    this.snow.count = n;
    this.snow.instanceMatrix.needsUpdate = true;
    this.shown.snow = n;
    this.shownK.snow = amount;
  }

  private placeDirt(n: number, amount: number) {
    const b = this.box;
    for (let i = 0; i < n; i++) {
      // on the edges (sides, nose, tail), underneath, a few on the deck
      const k = rnd(i, 1);
      const r = (0.025 + 0.05 * amount) * (0.5 + rnd(i, 2));
      let x: number, y: number, z: number;
      if (k < 0.5) {
        x = rnd(i, 3) < 0.5 ? b.min.x : b.max.x;
        y = b.min.y + (b.max.y - b.min.y) * rnd(i, 4) * 0.8;
        z = b.min.z + (b.max.z - b.min.z) * rnd(i, 5);
      } else if (k < 0.75) {
        x = b.min.x + (b.max.x - b.min.x) * rnd(i, 3);
        y = b.min.y;
        z = b.min.z + (b.max.z - b.min.z) * rnd(i, 5);
      } else if (k < 0.9) {
        x = b.min.x + (b.max.x - b.min.x) * rnd(i, 3);
        y = b.min.y + (b.max.y - b.min.y) * rnd(i, 4);
        z = rnd(i, 6) < 0.5 ? b.min.z : b.max.z;
      } else {
        x = b.min.x + (b.max.x - b.min.x) * (0.15 + rnd(i, 3) * 0.7);
        y = b.max.y;
        z = b.min.z + (b.max.z - b.min.z) * rnd(i, 5);
      }
      this.e.set(rnd(i, 7) * 3, rnd(i, 8) * 6.28, 0);
      this.q.setFromEuler(this.e);
      this.m.compose(this.v.set(x, y, z), this.q, this.s.set(r * 1.4, r * 0.45, r));
      this.dirt.setMatrixAt(i, this.m);
    }
    this.dirt.count = n;
    this.dirt.instanceMatrix.needsUpdate = true;
    if (this.dirt.instanceColor) this.dirt.instanceColor.needsUpdate = true;
    this.shown.dirt = n;
    this.shownK.dirt = amount;
  }
}
