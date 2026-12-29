// The light versions of the cars and passers-by (scripts/make-lods.ts): the
// same vertices with fewer triangles, added to the city models as `<key>@far`.
import * as THREE from 'three';
import type { CityModels } from './CityModels';

export const FAR = '@far';

/** `head`: where each piece's triangle list is in `data` (base64, 16 bits). */
export function addFarVersions(models: CityModels, head: { k: string; o: number; n: number }[], data: string) {
  const raw = atob(data);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const all = new Uint16Array(bytes.buffer);
  for (const h of head) {
    const g = models.get(h.k);
    if (g) models.set(h.k + FAR, withIndex(g, all.slice(h.o, h.o + h.n)));
  }
}

/** The same vertices, other triangles. */
export function withIndex(g: THREE.BufferGeometry, index: Uint16Array | Uint32Array): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) out.setAttribute(name, a);
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.boundingSphere = g.boundingSphere;
  return out;
}

/** Several pieces in one (position, normal, colour), only the vertices used: `color` instead of the piece's own colours. */
export function mergeColored(parts: { geo: THREE.BufferGeometry; color?: THREE.Color; at?: THREE.Matrix4 }[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [];
  const v = new THREE.Vector3(), nm = new THREE.Matrix3();
  for (const { geo, color, at } of parts) {
    const p = geo.attributes.position, n = geo.attributes.normal, c = geo.attributes.color, index = geo.index!;
    if (at) nm.getNormalMatrix(at);
    const map = new Map<number, number>();
    for (let i = 0; i < index.count; i++) {
      const a = index.getX(i);
      let b = map.get(a);
      if (b === undefined) {
        map.set(a, (b = pos.length / 3));
        v.fromBufferAttribute(p, a);
        if (at) v.applyMatrix4(at);
        pos.push(v.x, v.y, v.z);
        v.fromBufferAttribute(n, a);
        if (at) v.applyMatrix3(nm).normalize();
        nor.push(v.x, v.y, v.z);
        if (color || !c) col.push(color?.r ?? 1, color?.g ?? 1, color?.b ?? 1);
        else col.push(c.getX(a), c.getY(a), c.getZ(a));
      }
      idx.push(b);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.setIndex(idx);
  out.computeBoundingSphere();
  return out;
}
