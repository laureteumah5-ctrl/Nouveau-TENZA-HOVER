// Where the phone lies when it is put on the board: a spot on top of the deck,
// in front of the rider's front foot, found on the model shown (code-built
// deck or designer model) by casting rays down onto its opaque surfaces.
// Works for every board, whatever its height or shape (kicks, pads, wheels):
// lengthwise (its top towards the nose) where the deck is long enough in
// front of the foot, else across a narrow deck (skateboards), its whole
// outline on the deck.
import * as THREE from 'three';

export interface DeckSpot {
  /** On the deck's surface, in the board's space. */
  pos: THREE.Vector3;
  /** The surface's normal there (pointing up), in the board's space. */
  normal: THREE.Vector3;
  /** Lying across the deck (else lengthwise). */
  across: boolean;
}

/** Where the rider stands, and the phone's size (m, half width and half length as it lies). */
export interface DeckRule {
  /** Riding side-on: how far forward the front foot reaches (z); facing the front (two wheels, the feet left and right): null. */
  frontFoot: number | null;
  half: { w: number; l: number };
  /** Something is screwed there already (x, z, half sizes; BoardGear): looked for elsewhere, unless there is no other place. */
  taken?: (x: number, z: number, hx: number, hz: number) => boolean;
}

/** Side-on stance (the rider model's ankle at 0.45 m, the shoe's half width) and the phone at the game's size. */
export const DEFAULT_RULE: DeckRule = { frontFoot: 0.55, half: { w: 0.058, l: 0.124 } };

/** Along the board (share of its half-length towards the nose): the last resort, wherever the feet are. */
const ALONG = [0.62, 0.52, 0.72, 0.4, 0];
/** A deck is about this high above the board's origin (m): higher is a fender, a fin or a wing. */
const MAX_UP = 0.35;
/** Steepest surface it lies on (normal's y). */
const MIN_FLAT = 0.8;
/** Gap between the foot and the phone, the phone and the nose (m). */
const GAP = 0.02;
/** The phone's ends may sit this much higher or lower than its middle (a curved deck). */
const STEP = 0.035;

/** Opaque, drawn meshes under `root` (not inside `skip`). */
export function deckMeshes(root: THREE.Object3D, skip: readonly THREE.Object3D[] = []): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  const walk = (o: THREE.Object3D) => {
    // (not the mud lumps, nor the pilot's cameras, nor the rings round the top boards, nor the objects screwed on it)
    if (!o.visible || skip.includes(o) || o.name === 'grime' || o.name === 'sensors' || o.name === 'wings' || o.name === 'gear') return;
    const m = o as THREE.Mesh;
    if (m.isMesh && m.geometry && o.name !== 'halo') {
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      if (mats.some((x) => x && x.visible && !x.transparent && x.depthWrite !== false)) out.push(m);
    }
    for (const c of o.children) walk(c);
  };
  walk(root);
  return out;
}

const _inv = new THREE.Matrix4();
const _m = new THREE.Matrix4();
const _box = new THREE.Box3();
const _b = new THREE.Box3();
const _o = new THREE.Vector3();
const _d = new THREE.Vector3();
const ray = new THREE.Raycaster();

/** The spot for the phone on `board` (its own space), or null if no deck was found. */
export function deckSpot(board: THREE.Object3D, skip: readonly THREE.Object3D[] = [], rule: DeckRule = DEFAULT_RULE): DeckSpot | null {
  const meshes = deckMeshes(board, skip);
  if (!meshes.length) return null;
  board.updateWorldMatrix(true, true);
  _inv.copy(board.matrixWorld).invert();
  // the board's size in its own space
  _box.makeEmpty();
  for (const m of meshes) {
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    _b.copy(m.geometry.boundingBox!).applyMatrix4(_m.multiplyMatrices(_inv, m.matrixWorld));
    _box.union(_b);
  }
  if (_box.isEmpty()) return null;
  const top = Math.min(_box.max.y, MAX_UP) + 0.5;
  const far = top - _box.min.y + 0.5;

  /** The deck's top under (x, z): the highest flat surface below MAX_UP, or null. */
  const deckAt = (x: number, z: number): { pos: THREE.Vector3; normal: THREE.Vector3 } | null => {
    _o.set(x, top, z).applyMatrix4(board.matrixWorld);
    _d.set(0, -1, 0).transformDirection(board.matrixWorld);
    ray.set(_o, _d);
    ray.far = far;
    for (const h of ray.intersectObjects(meshes, false)) {
      if (!h.face) continue;
      const pos = h.point.clone().applyMatrix4(_inv);
      if (pos.y > MAX_UP) continue;
      const normal = h.face.normal.clone().transformDirection(h.object.matrixWorld).transformDirection(_inv);
      if (normal.y < 0) normal.negate(); // (some files have their normals flipped)
      return normal.y >= MIN_FLAT ? { pos, normal } : null;
    }
    return null;
  };
  const taken = (z: number, across: boolean) => Boolean(rule.taken?.(0, z, across ? rule.half.l : rule.half.w, across ? rule.half.w : rule.half.l));
  /** The phone lies flat at (0, z): its middle and both ends on the deck. */
  const lies = (z: number, across: boolean): DeckSpot | null => {
    if (taken(z, across)) return null;
    const mid = deckAt(0, z);
    if (!mid) return null;
    const l = rule.half.l - 0.01;
    for (const [x, zz] of across ? [[-l, z], [l, z]] : [[0, z - l], [0, z + l]]) {
      const end = deckAt(x, zz);
      if (!end || Math.abs(end.pos.y - mid.pos.y) > STEP) return null;
    }
    return { ...mid, across };
  };

  const nose = Math.max(0.05, _box.max.z);
  if (rule.frontFoot === null) {
    // facing the front: between the feet, lengthwise
    const s = taken(0, false) ? null : deckAt(0, 0);
    if (s) return { ...s, across: false };
  } else {
    // in front of the front foot: lengthwise, else across
    for (const [across, half] of [[false, rule.half.l], [true, rule.half.w]] as const) {
      for (let z = rule.frontFoot + half + GAP; z <= nose - half - GAP + 1e-6; z += 0.03) {
        const s = lies(z, across);
        if (s) return s;
      }
    }
  }
  // (objects screwed in front: between the feet, wherever it lies clear of them)
  if (rule.taken) for (let i = 0; i <= 16; i++) {
    const s = lies((i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.03, i % 4 > 1);
    if (s) return s;
  }
  for (const k of ALONG) {
    const s = deckAt(0, nose * k);
    if (s) return { ...s, across: false };
  }
  return null;
}
