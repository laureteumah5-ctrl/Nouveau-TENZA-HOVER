// What the camera sees, for the crowds of instanced things (cars, passers-by,
// traffic lights): those out of the picture are not drawn at all, those far
// away with their light version (see cityLods.ts). Shared by the systems,
// set once a frame.
import * as THREE from 'three';
import type { QualityMode } from '../../types';

/** Distance from which the light versions are drawn (m). */
export const FAR_FROM: Record<QualityMode, number> = { mobile: 32, light: 42, standard: 80, high: 120, ultra: 170 };

/** 0: out of the picture, 1: in full, 2: the light version. */
export type ViewLevel = 0 | 1 | 2;

const _m = new THREE.Matrix4();

export class FarView {
  private frustum = new THREE.Frustum();
  private eye = new THREE.Vector3();
  private sphere = new THREE.Sphere();
  private ready = false;
  private from = 80;
  /** Things nearer than this always count (their shadow may fall into the picture). */
  private keep = 6;

  /** `shadowRange`: 0 without shadows. */
  set(camera: THREE.PerspectiveCamera, mode: QualityMode, shadowRange: number) {
    this.frustum.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.from = FAR_FROM[mode] ?? 80;
    this.keep = Math.max(6, shadowRange);
    this.ready = true;
  }

  /** Until the next set(): everything is drawn in full. */
  clear() {
    this.ready = false;
  }

  /** `r`: how large the thing is (radius, m). */
  level(x: number, y: number, z: number, r: number): ViewLevel {
    if (!this.ready) return 1;
    const d = Math.hypot(x - this.eye.x, y - this.eye.y, z - this.eye.z);
    if (d > this.keep) {
      // (a margin: the camera of this frame is not placed yet, it may be turning)
      this.sphere.center.set(x, y, z);
      this.sphere.radius = r + 1 + d * 0.12;
      if (!this.frustum.intersectsSphere(this.sphere)) return 0;
    }
    return d > this.from ? 2 : 1;
  }

  /** Within `d` (m) of the camera? */
  within(x: number, y: number, z: number, d: number): boolean {
    return !this.ready || Math.hypot(x - this.eye.x, y - this.eye.y, z - this.eye.z) < d;
  }
}

export const farView = new FarView();
