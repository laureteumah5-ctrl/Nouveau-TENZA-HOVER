// Dirt shown on the rider's board (systems/Grime.ts): splashes of mud on its
// edges and underneath. The snow is only the film on the board's own
// surfaces (GrimeFilm), no lumps. Child of the
// board's group, sized to whatever board is shown (the classic deck or a
// model): its box is measured again when the board changes.
import * as THREE from 'three';
import { boardOutline, type EdgePoint } from './boardOutline';
import type { Grime } from '../../systems/Grime';

const DIRT_N = 48;
const rnd = (i: number, k: number) => {
  const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export class GrimeLayer {
  readonly group = new THREE.Group();
  private dirt: THREE.InstancedMesh;
  /** The board's box, in its own space (measured when the board changes). */
  readonly box = new THREE.Box3();
  /** The edge of its deck, all round (measured with it). */
  outline: EdgePoint[] = [];
  private outlined = '';
  private measuredFor = '';
  private lastMeasure = -10;
  private shown = -1;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor() {
    this.group.name = 'grime';
    this.dirt = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 1 }),
      DIRT_N,
    );
    this.dirt.count = 0;
    this.dirt.frustumCulled = false;
    this.dirt.castShadow = false;
    this.group.add(this.dirt);
    this.dirt.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(DIRT_N * 3), 3);
    for (let i = 0; i < DIRT_N; i++) this.dirt.setColorAt(i, new THREE.Color().setHSL(0.07 + rnd(i, 9) * 0.03, 0.35, 0.16 + rnd(i, 8) * 0.1));
  }

  /** The board's box (local to it), from the meshes shown under it. */
  private measure(board: THREE.Object3D) {
    board.updateWorldMatrix(true, true);
    const inv = new THREE.Matrix4().copy(board.matrixWorld).invert();
    const b = new THREE.Box3(), tmp = new THREE.Box3(), mm = new THREE.Matrix4(), parts: { geometry: THREE.BufferGeometry; at: THREE.Matrix4 }[] = [];
    board.traverseVisible((o) => {
      if (o === this.group || o.parent === this.group || o.parent?.name === 'ice') return;
      // (not the rings round the top boards, nor the pilot's cameras, nor the objects screwed on it: the lumps stay on the deck)
      for (let a: THREE.Object3D | null = o; a && a !== board; a = a.parent) if (a.name === 'wings' || a.name === 'sensors' || a.name === 'gear') return;
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      const mat = mesh.material as THREE.Material & { blending?: number; transparent?: boolean };
      // (not the glows, the halo, the light beams)
      if (mat.blending === THREE.AdditiveBlending || (mat.transparent && (mat as THREE.MeshBasicMaterial).opacity < 0.6)) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      tmp.copy(mesh.geometry.boundingBox!).applyMatrix4(mm.multiplyMatrices(inv, mesh.matrixWorld));
      b.union(tmp);
      if (!(mesh as THREE.InstancedMesh).isInstancedMesh) parts.push({ geometry: mesh.geometry, at: mm.clone() });
    });
    if (b.isEmpty() || b.max.x - b.min.x > 4 || b.max.z - b.min.z > 5) b.set(new THREE.Vector3(-0.48, -0.1, -1.15), new THREE.Vector3(0.48, 0.08, 1.15));
    this.box.copy(b);
    // (the models come late: again when the size is not the same)
    const key = `${this.measuredFor}|${b.min.x.toFixed(2)}|${b.max.x.toFixed(2)}|${b.min.z.toFixed(2)}|${b.max.z.toFixed(2)}`;
    if (key === this.outlined) return;
    this.outlined = key;
    this.outline = boardOutline(parts);
  }

  /** `iced`: ice hangs from it, its outline is needed (its model may come after it: measured again now and then). */
  update(g: Grime, boardKey: string, board: THREE.Object3D, time: number, iced = false) {
    if (boardKey !== this.measuredFor || (time - this.lastMeasure > (iced ? 1.5 : 3) && (this.shown > 0 || iced))) {
      this.measuredFor = boardKey;
      this.lastMeasure = time;
      this.group.visible = false;
      this.measure(board);
      this.group.visible = true;
      this.shown = -1;
    }
    const nd = Math.round(DIRT_N * Math.min(1, Math.pow(g.dirt, 0.8)));
    if (nd !== this.shown || Math.round(g.dirt * 20) !== Math.round(this.shownK * 20)) this.placeDirt(nd, g.dirt);
  }
  private shownK = 0;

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
    this.shown = n;
    this.shownK = amount;
  }
}
