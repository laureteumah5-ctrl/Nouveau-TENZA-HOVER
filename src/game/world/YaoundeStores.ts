// The look of Yaoundé's TENZA Stores (data/yaoundeStores): white walls, a cyan
// band, a dark glass front with its door, an awning, the sign. All fifty drawn
// in two goes (the buildings, the signs).
import * as THREE from 'three';
import { DKR_STORES, YDE_STORES, type YdeStore, YDE_STORE_D as D, YDE_STORE_H as H, YDE_STORE_W as W } from '../../data/yaoundeStores';
import { createLabelTexture } from './textures';

function body(): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], c = new THREE.Color();
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number) => {
    const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed();
    c.set(hex);
    pos.push(...(g.attributes.position.array as Float32Array));
    nor.push(...(g.attributes.normal.array as Float32Array));
    for (let i = 0; i < g.attributes.position.count; i++) col.push(c.r, c.g, c.b);
    g.dispose();
  };
  // (the foundation goes down to the land, the forecourt in front)
  box(W + 0.3, 1.1, D + 0.3, 0, -0.52, 0, 0x8d9096);
  box(W, 0.9, 1.6, 0, -0.42, D / 2 + 0.8, 0xc9cbd0);
  box(W, H, D, 0, H / 2, 0, 0xf1f3f6);
  box(W + 0.5, 0.3, D + 0.5, 0, H + 0.15, 0, 0x2b2f38);
  box(W + 0.06, 0.45, D + 0.06, 0, H - 0.32, 0, 0x22d3ee);
  box(W - 0.8, 2.1, 0.08, 0, 1.15, D / 2 + 0.02, 0x16222e);
  box(1.5, 2.2, 0.1, 0, 1.1, D / 2 + 0.05, 0x2f4a5e);
  for (const x of [-0.78, 0, 0.78]) box(0.06, 2.2, 0.14, x, 1.1, D / 2 + 0.07, 0xd7dbe0);
  box(W - 0.4, 0.12, 1.1, 0, 2.42, D / 2 + 0.55, 0x0ea5b7);
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}

export const yaoundeStoresView = (shadows: boolean) => storesView(shadows, YDE_STORES, 'yaounde');
export const dakarStoresView = (shadows: boolean) => storesView(shadows, DKR_STORES, 'dakar');
function storesView(shadows: boolean, YDE_STORES: YdeStore[], town: string): THREE.Group {
  const g = new THREE.Group();
  g.name = `${town}:stores`;
  const walls = new THREE.InstancedMesh(body(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.05 }), YDE_STORES.length);
  const sign = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(5.2, (5.2 * 160) / 768).translate(0, H + 0.85, D / 2 - 0.1),
    new THREE.MeshBasicMaterial({ map: createLabelTexture('TENZA STORE', 'HOVERBOARDS', '#22d3ee', 768, 160), transparent: true, toneMapped: false }),
    YDE_STORES.length,
  );
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  YDE_STORES.forEach((s, i) => {
    m.compose(p.set(s.x, s.y, s.z), q.setFromAxisAngle(up, s.facing), one);
    walls.setMatrixAt(i, m);
    sign.setMatrixAt(i, m);
  });
  walls.castShadow = walls.receiveShadow = shadows;
  walls.computeBoundingSphere();
  sign.computeBoundingSphere();
  g.add(walls, sign);
  return g;
}
