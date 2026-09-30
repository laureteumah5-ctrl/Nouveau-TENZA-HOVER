// Third-person chase camera with mouse orbit, speed-based distance / FOV,
// automatic recentering, cinematic drone mode and building avoidance; or the
// rider's own eyes (first person, key C), the mouse looking around.
import * as THREE from 'three';
import { CollisionWorld } from './CollisionSystem';

export class CameraController {
  yawOffset = 0;
  pitch = 0.32; // radians above horizon
  distance = 7.5;
  zoom = 1;
  cinematic = false;
  firstPerson = false;
  private lastLookTime = 0;
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private initialized = false;
  private shake = 0;
  private fovBase = 62;
  private baseYaw = 0;

  constructor(private camera: THREE.PerspectiveCamera, private world: CollisionWorld) {}

  addLook(dx: number, dy: number, sensitivity: number, invertY: boolean) {
    this.yawOffset -= dx * 0.0042 * sensitivity;
    this.pitch += (invertY ? -dy : dy) * 0.0032 * sensitivity;
    this.pitch = Math.max(-0.15, Math.min(1.25, this.pitch));
    this.lastLookTime = performance.now();
  }

  zoomBy(f: number) {
    this.zoom = Math.max(0.45, Math.min(3.2, this.zoom * f));
  }

  addShake(amount: number) {
    this.shake = Math.min(1.2, this.shake + amount);
  }

  snap() {
    this.initialized = false;
  }

  update(dt: number, target: { x: number; y: number; z: number; heading: number; speed: number; maxSpeed: number; boosting: boolean; mounted: boolean; ragdoll: boolean }, time: number) {
    const cam = this.camera;
    const speedRatio = Math.min(1.4, target.speed / Math.max(8, target.maxSpeed));

    if (this.cinematic) {
      const a = time * 0.18;
      const r = 14 + Math.sin(time * 0.12) * 5;
      this.pos.set(target.x + Math.cos(a) * r, target.y + 3.5 + Math.sin(time * 0.25) * 2.5, target.z + Math.sin(a) * r);
      cam.position.lerp(this.pos, 1 - Math.exp(-dt * 3));
      cam.lookAt(target.x, target.y + 1.2, target.z);
      return;
    }

    // Recentre behind the board when the player is moving and has not touched the mouse recently.
    const idle = performance.now() - this.lastLookTime > 1600;
    if (idle && target.speed > 2 && target.mounted) this.yawOffset *= Math.exp(-dt * 1.8);
    if (idle && target.speed > 2) this.pitch += (0.32 - this.pitch) * (1 - Math.exp(-dt * 1.2));
    while (this.yawOffset > Math.PI) this.yawOffset -= Math.PI * 2;
    while (this.yawOffset < -Math.PI) this.yawOffset += Math.PI * 2;

    if (this.firstPerson && !target.ragdoll) {
      // The rider's eyes: same yaw as the chase camera (looking where it looks),
      // the mouse pitch turned into looking up / down
      if (target.mounted) this.baseYaw = target.heading + Math.PI;
      const look = this.baseYaw + this.yawOffset + Math.PI;
      const down = 0.1 + (this.pitch - 0.32) * 0.9;
      const eye = target.y + (target.mounted ? 1.78 : 1.62);
      const fx = Math.sin(look), fz = Math.cos(look);
      this.pos.set(target.x + fx * 0.12, eye, target.z + fz * 0.12);
      cam.position.copy(this.pos);
      if (this.shake > 0.001) {
        cam.position.y += (Math.random() - 0.5) * this.shake * 0.12;
        this.shake *= Math.exp(-dt * 6);
      }
      this.look.set(this.pos.x + fx * Math.cos(down) * 10, eye - Math.sin(down) * 10, this.pos.z + fz * Math.cos(down) * 10);
      cam.lookAt(this.look);
      // Back to the chase camera without a jump
      this.initialized = false;
      const fov = this.fovBase + 6 + speedRatio * 10 + (target.boosting ? 8 : 0);
      if (Math.abs(cam.fov - fov) > 0.1) {
        cam.fov += (fov - cam.fov) * (1 - Math.exp(-dt * 4));
        cam.updateProjectionMatrix();
      }
      return;
    }

    const dist = (this.distance + speedRatio * 3.5) * this.zoom * (target.mounted ? 1 : 0.8);
    // Riding: the camera follows the board heading. Walking: it keeps its own
    // yaw (movement is camera-relative, following the heading would spin).
    if (target.mounted || target.ragdoll) this.baseYaw = target.heading + Math.PI;
    const yaw = this.baseYaw + this.yawOffset;
    const horiz = Math.cos(this.pitch) * dist;
    const desired = new THREE.Vector3(
      target.x + Math.sin(yaw) * horiz,
      target.y + 1.4 + Math.sin(this.pitch) * dist,
      target.z + Math.cos(yaw) * horiz,
    );

    // Pull the camera in front of buildings between it and the rider.
    const dx = desired.x - target.x, dz = desired.z - target.z;
    const len = Math.hypot(dx, dz);
    if (len > 0.5 && desired.y < 60) {
      const hit = this.world.raycast(target.x, target.z, dx / len, dz / len, len, 0.35, desired.y * 0.6);
      if (hit < len) {
        const k = Math.max(1.2, hit - 0.4) / len;
        desired.x = target.x + dx * k;
        desired.z = target.z + dz * k;
        desired.y += (1 - k) * 2.5;
      }
    }

    if (!this.initialized) {
      this.pos.copy(desired);
      this.look.set(target.x, target.y + 1.2, target.z);
      this.initialized = true;
    }
    const follow = 1 - Math.exp(-dt * (target.ragdoll ? 3 : 8));
    this.pos.lerp(desired, follow);
    // Look slightly ahead of the board at speed.
    const ahead = target.mounted ? speedRatio * 4 : 0;
    const lx = target.x + Math.sin(target.heading) * ahead;
    const lz = target.z + Math.cos(target.heading) * ahead;
    this.look.lerp(new THREE.Vector3(lx, target.y + 1.2, lz), 1 - Math.exp(-dt * 10));

    cam.position.copy(this.pos);
    if (this.shake > 0.001) {
      cam.position.x += (Math.random() - 0.5) * this.shake * 0.4;
      cam.position.y += (Math.random() - 0.5) * this.shake * 0.4;
      this.shake *= Math.exp(-dt * 6);
    }
    cam.lookAt(this.look);

    const targetFov = this.fovBase + speedRatio * 12 + (target.boosting ? 10 : 0);
    if (Math.abs(cam.fov - targetFov) > 0.1) {
      cam.fov += (targetFov - cam.fov) * (1 - Math.exp(-dt * 4));
      cam.updateProjectionMatrix();
    }
  }
}
