// Third-person chase camera with mouse orbit, speed-based distance / FOV,
// automatic recentering and building avoidance (closer and under the ceiling
// inside a TENZA Store); or the rider's own eyes (first person, key C), the
// mouse looking around; or the free camera (F8 / B) that flies anywhere on its
// own while the board waits; or the presentation camera turning round a board
// on display in a store (the mouse / a finger turns it, the wheel zooms).
import * as THREE from 'three';
import { insideYaounde } from '../../data/yaounde';
import { insideDakar } from '../../data/dakar';
import { CollisionWorld } from './CollisionSystem';
import { fpScreenPoint } from './PhoneModel';

const _fpA = new THREE.Vector3();
const _fpB = new THREE.Vector3();

/** Free camera speed (m/s): the wheel steps it ×1.25 between these. */
export const FREE_SPEED_MIN = 1;
export const FREE_SPEED_MAX = 150;
export const FREE_SPEED_DEFAULT = 12;
/**
 * Free camera altitude limits (m), from the ground under it (the city's
 * streets, the summit of the Mont Givré at 1 950 m): just above it, and up to
 * 1 500 m over it.
 */
export const FREE_Y_MIN = 0.3;
export const FREE_Y_MAX = 1500;

export interface FreeMove {
  forward: boolean; back: boolean; left: boolean; right: boolean;
  up: boolean; down: boolean; fast: boolean; slow: boolean;
  /** Analog moves (touch joystick): x = sideways, y = up, z = forwards, each -1 … 1. */
  ax?: number; ay?: number; az?: number;
}

export class CameraController {
  yawOffset = 0;
  /**
   * Riding backwards: the rider has turned round to face the way the board
   * goes (PlayerModel), so the chase camera's "behind" is the board's front;
   * the camera swings round to the rider's back (same thresholds as the hop).
   */
  reversing = false;
  pitch = 0.32; // radians above horizon
  distance = 7.5;
  zoom = 1;
  firstPerson = false;
  /** First person, phone out: how far the eyes go down to its screen (0 … 1), and how far it is held (m), set each frame. */
  phoneLook = 0;
  phoneDist = 0.3;
  /** First person: where the eyes are and which way they look (the phone is held in front of them). */
  readonly fpEye = new THREE.Vector3();
  fpYaw = 0;
  /** Inside a building (a TENZA Store): the chase camera comes closer and stays under the ceiling. */
  indoor = false;
  /** Inside a home: under its ceiling (world y), or null. */
  ceiling: number | null = null;
  /** In the metro: the room the chase camera stays in (world x, z), or null. */
  box: { x0: number; x1: number; z0: number; z1: number } | null = null;
  /**
   * Height of the land under a point (the mountain's slopes), or null where
   * the ground is flat: the chase camera stays above it and is not hidden
   * behind a bank between it and the rider.
   */
  groundAt: ((x: number, z: number) => number | null) | null = null;
  /**
   * Mode tournage: the cinematic camera's pose this frame (src/game/cinematic.ts),
   * or null (the normal camera). `cut`: a new shot, jump to it.
   */
  cine: { pos: THREE.Vector3; look: THREE.Vector3; fov: number; smooth: boolean; cut: boolean } | null = null;
  private cineLook = new THREE.Vector3();
  /** Presentation: the point turned round (a board on display), or null. */
  present: THREE.Vector3 | null = null;
  private pYaw = 0;
  private pPitch = 0.32;
  private pDist = 3.1;
  private pTouched = 0;
  /** Free camera: flies on its own (ZQSD / WASD, Space / C), the mouse looks around. */
  free = false;
  freeSpeed = FREE_SPEED_DEFAULT;
  private freePos = new THREE.Vector3();
  private freeVel = new THREE.Vector3();
  private freeYaw = 0;
  private freePitch = 0;
  private freeFov = 62;
  private freeStarted = false;
  private freeReset = false;
  private lastLookTime = 0;
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private initialized = false;
  private shake = 0;
  /** The speed effect (degrees added to the view): the pull of the speed, the kick of a step reached. */
  rush = 0;
  private kick = 0;
  private fovBase = 62;

  /**
   * The view's proportions (width / height). A tall screen (a phone held
   * upright) widens the vertical angle so the road still fills the view
   * sideways (about 50° across, at most 84° up and down); wide screens keep 62°.
   */
  setViewAspect(aspect: number) {
    const a = Math.max(0.2, aspect || 1);
    const across = 50 * (Math.PI / 180);
    const tall = (2 * Math.atan(Math.tan(across / 2) / a) * 180) / Math.PI;
    this.fovBase = a >= 1 ? 62 : Math.max(62, Math.min(84, tall));
  }
  private baseYaw = 0;

  constructor(private camera: THREE.PerspectiveCamera, private world: CollisionWorld) {}

  /** Starts (or ends: null) turning round a point, from the side `yaw` (radians, as the chase camera's). */
  setPresent(p: THREE.Vector3 | null, yaw = 0) {
    this.present = p;
    if (p) {
      this.pYaw = yaw;
      this.pPitch = 0.32;
      this.pDist = 3.1;
      this.pTouched = performance.now();
    }
    this.initialized = false;
  }

  presentLook(dx: number, dy: number) {
    this.pYaw -= dx * 0.008;
    this.pPitch = Math.max(-0.15, Math.min(1.2, this.pPitch + dy * 0.006));
    this.pTouched = performance.now();
  }

  presentZoom(f: number) {
    this.pDist = Math.max(1.5, Math.min(6, this.pDist * f));
    this.pTouched = performance.now();
  }

  addLook(dx: number, dy: number, sensitivity: number, invertY: boolean) {
    if (this.present) {
      this.presentLook(dx * sensitivity, (invertY ? -dy : dy) * sensitivity);
      return;
    }
    if (this.free) {
      this.freeYaw -= dx * 0.0032 * sensitivity;
      this.freePitch -= (invertY ? -dy : dy) * 0.0032 * sensitivity;
      this.freePitch = Math.max(-1.5, Math.min(1.5, this.freePitch));
      return;
    }
    this.yawOffset -= dx * 0.0042 * sensitivity;
    this.pitch += (invertY ? -dy : dy) * 0.0032 * sensitivity;
    this.pitch = Math.max(-0.15, Math.min(1.25, this.pitch));
    this.lastLookTime = performance.now();
  }

  zoomBy(f: number) {
    if (this.present) {
      this.presentZoom(f);
      return;
    }
    if (this.free) {
      // I / O: the free camera zooms with its field of view
      this.freeFov = Math.max(15, Math.min(100, this.freeFov * f));
      return;
    }
    this.zoom = Math.max(0.45, Math.min(3.2, this.zoom * f));
  }

  /** A step of speed reached: the view opens at once, then settles. */
  addKick(deg: number) {
    this.kick = Math.max(this.kick, deg);
  }
  /** At least this much trembling (the wind at high speed). */
  tremble(amount: number) {
    this.shake = Math.max(this.shake, amount);
  }
  addShake(amount: number) {
    this.shake = Math.min(1.2, this.shake + amount);
  }

  /** Someone on foot set down somewhere: the camera behind them, or on the side with the most room. */
  behind(x: number, z: number, heading: number, free = false) {
    let best = 0, room = -1;
    if (free) for (const o of [0, 0.7, -0.7, 1.3, -1.3, 1.9, -1.9]) {
      const a = heading + Math.PI + o, d = Math.min(6, this.world.raycast(x, z, Math.sin(a), Math.cos(a), 6, 0.35, 1.5, 0.6));
      if (d > room + 0.5) {
        room = d;
        best = o;
      }
    }
    this.baseYaw = heading + Math.PI + best;
    this.yawOffset = 0;
  }

  /** Round to see someone from in front, a little to the side: the side with the most room; the player looks round freely again as soon as they want. */
  showFrom(x: number, z: number, heading: number) {
    let best = 0, room = -1;
    for (const o of [0.85, -0.85, 1.3, -1.3, 0.4, -0.4]) {
      const a = heading + o, d = Math.min(5, this.world.raycast(x, z, Math.sin(a), Math.cos(a), 5, 0.35, 1.5, 0.6));
      // (the shorter way round when both have room)
      const turn = Math.abs(Math.atan2(Math.sin(a - this.baseYaw - this.yawOffset), Math.cos(a - this.baseYaw - this.yawOffset)));
      if (d - turn * 0.2 > room) {
        room = d - turn * 0.2;
        best = o;
      }
    }
    this.turnTo = { yaw: heading + best, t: 0 };
  }
  private turnTo: { yaw: number; t: number } | null = null;
  /** Nearer (the arrest). */
  closeUp = false;
  private closeK = 0;

  /** Everything moved along x (a train carries the rider): the camera goes with it. */
  shift(dx: number) {
    this.pos.x += dx;
    this.look.x += dx;
  }

  snap() {
    this.initialized = false;
  }

  /** Free camera on / off. On: it starts where the camera is, looking the same way. */
  setFree(on: boolean) {
    if (on === this.free) return;
    this.free = on;
    this.freeStarted = false;
    this.freeReset = false;
    if (!on) this.initialized = false; // back to the chase camera without a jump
  }

  /** Touch double tap: the chase camera back behind the rider. */
  recenter() {
    this.yawOffset = 0;
    this.pitch = 0.32;
    this.zoom = 1;
    this.initialized = false;
  }

  /** R: the free camera goes back behind the player. */
  resetFree() {
    this.freeReset = true;
  }

  /** Wheel notches: free camera speed ×1.25 per notch. */
  freeSpeedBy(notches: number) {
    this.freeSpeed = Math.max(FREE_SPEED_MIN, Math.min(FREE_SPEED_MAX, this.freeSpeed * Math.pow(1.25, notches)));
  }

  private updateFree(dt: number, target: { x: number; y: number; z: number; heading: number }, move: FreeMove) {
    const cam = this.camera;
    if (!this.freeStarted) {
      this.freeStarted = true;
      this.freePos.copy(cam.position);
      this.freeVel.set(0, 0, 0);
      const d = cam.getWorldDirection(new THREE.Vector3());
      this.freeYaw = Math.atan2(d.x, d.z);
      this.freePitch = Math.asin(Math.max(-1, Math.min(1, d.y)));
      this.freeFov = cam.fov;
    }
    if (this.freeReset) {
      // Behind the player, a little above, looking the way they face
      this.freeReset = false;
      const back = 7.5;
      this.freePos.set(target.x - Math.sin(target.heading) * back, target.y + 3.2, target.z - Math.cos(target.heading) * back);
      this.freeVel.set(0, 0, 0);
      this.freeYaw = target.heading;
      this.freePitch = -0.25;
      this.freeFov = this.fovBase;
    }
    const fx = Math.sin(this.freeYaw), fz = Math.cos(this.freeYaw);
    // forward on the ground plane, right = forward × up
    const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));
    const ix = clamp1((move.forward ? 1 : 0) - (move.back ? 1 : 0) + (move.az ?? 0));
    const iz = clamp1((move.right ? 1 : 0) - (move.left ? 1 : 0) + (move.ax ?? 0));
    const iy = clamp1((move.up ? 1 : 0) - (move.down ? 1 : 0) + (move.ay ?? 0));
    const speed = this.freeSpeed * (move.fast ? 3 : 1) * (move.slow ? 0.25 : 1);
    const want = new THREE.Vector3(fx * ix - fz * iz, iy, fz * ix + fx * iz);
    if (want.lengthSq() > 1) want.normalize();
    want.multiplyScalar(speed);
    this.freeVel.lerp(want, 1 - Math.exp(-dt * 8));
    this.freePos.addScaledVector(this.freeVel, dt);
    const ground = Math.max(0, this.groundAt?.(this.freePos.x, this.freePos.z) ?? 0);
    this.freePos.y = Math.max(ground + FREE_Y_MIN, Math.min(ground + FREE_Y_MAX, this.freePos.y));
    cam.position.copy(this.freePos);
    const cp = Math.cos(this.freePitch);
    this.look.set(this.freePos.x + fx * cp, this.freePos.y + Math.sin(this.freePitch), this.freePos.z + fz * cp);
    cam.lookAt(this.look);
    if (Math.abs(cam.fov - this.freeFov) > 0.05) {
      cam.fov += (this.freeFov - cam.fov) * (1 - Math.exp(-dt * 10));
      cam.updateProjectionMatrix();
    }
  }

  update(dt: number, target: { x: number; y: number; z: number; heading: number; speed: number; maxSpeed: number; boosting: boolean; mounted: boolean; ragdoll: boolean }, move: FreeMove | null) {
    const cam = this.camera;
    const speedRatio = Math.min(1.4, Math.abs(target.speed) / Math.max(8, target.maxSpeed));
    // Reversing on the board: the rider faces the way it goes. Flipping the
    // side keeps the camera where it is (the offset takes the half turn), then
    // the recentring brings it round behind the rider's back.
    const wasReversing = this.reversing;
    if (!target.mounted) this.reversing = false;
    else if (target.speed < -0.8) this.reversing = true;
    else if (target.speed > -0.3) this.reversing = false;
    if (this.reversing !== wasReversing) this.yawOffset += Math.PI;
    const facing = target.heading + (this.reversing ? Math.PI : 0);

    if (this.free) {
      this.updateFree(dt, target, move ?? { forward: false, back: false, left: false, right: false, up: false, down: false, fast: false, slow: false });
      return;
    }

    if (this.cine) {
      // Mode tournage: the shot's camera (soft on the shots round the rider, exact on the flights)
      const c = this.cine;
      if (c.cut || !c.smooth) {
        cam.position.copy(c.pos);
        this.cineLook.copy(c.look);
        c.cut = false;
      } else {
        cam.position.lerp(c.pos, 1 - Math.exp(-dt * 3.5));
        this.cineLook.lerp(c.look, 1 - Math.exp(-dt * 6));
      }
      cam.lookAt(this.cineLook);
      if (Math.abs(cam.fov - c.fov) > 0.05) {
        cam.fov += (c.fov - cam.fov) * (1 - Math.exp(-dt * 3));
        cam.updateProjectionMatrix();
      }
      // back to the chase camera without a jump
      this.initialized = false;
      return;
    }

    if (this.present) {
      // Turning round the board on display (by itself after a moment untouched)
      const p = this.present;
      if (performance.now() - this.pTouched > 2500) this.pYaw += dt * 0.35;
      const h = Math.cos(this.pPitch) * this.pDist;
      this.pos.set(p.x + Math.sin(this.pYaw) * h, p.y + 0.15 + Math.sin(this.pPitch) * this.pDist, p.z + Math.cos(this.pYaw) * h);
      if (!this.initialized) {
        this.initialized = true;
        cam.position.lerp(this.pos, 0.5);
      } else cam.position.lerp(this.pos, 1 - Math.exp(-dt * 8));
      cam.lookAt(p);
      if (Math.abs(cam.fov - this.fovBase) > 0.1) {
        cam.fov += (this.fovBase - cam.fov) * (1 - Math.exp(-dt * 4));
        cam.updateProjectionMatrix();
      }
      this.initialized = true;
      return;
    }

    // Recentre behind the board when the player is moving and has not touched the mouse recently.
    const idle = performance.now() - this.lastLookTime > 1600;
    if (idle && Math.abs(target.speed) > 2 && target.mounted) this.yawOffset *= Math.exp(-dt * 1.8);
    if (idle && Math.abs(target.speed) > 2) this.pitch += (0.32 - this.pitch) * (1 - Math.exp(-dt * 1.2));
    while (this.yawOffset > Math.PI) this.yawOffset -= Math.PI * 2;
    while (this.yawOffset < -Math.PI) this.yawOffset += Math.PI * 2;

    if (this.firstPerson && !target.ragdoll) {
      // The rider's eyes: same yaw as the chase camera (looking where it looks),
      // the mouse pitch turned into looking up / down
      if (target.mounted) this.baseYaw = facing + Math.PI;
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
      this.fpEye.copy(this.pos);
      this.fpYaw = look;
      if (this.phoneLook > 0) {
        // the head goes down to the phone's screen (ANC_Ecran), held in front of the eyes
        _fpA.subVectors(this.look, this.pos).normalize();
        _fpB.subVectors(fpScreenPoint(this.pos, look, this.phoneDist, _fpB), this.pos).normalize();
        _fpA.lerp(_fpB, Math.min(1, this.phoneLook)).normalize();
        this.look.copy(this.pos).addScaledVector(_fpA, 10);
      }
      cam.lookAt(this.look);
      // Back to the chase camera without a jump
      this.initialized = false;
      this.kick *= Math.exp(-dt * 2.5);
      const fov = this.fovBase + 6 + speedRatio * 10 + (target.boosting ? 8 : 0) + this.rush + this.kick;
      if (Math.abs(cam.fov - fov) > 0.1) {
        cam.fov += (fov - cam.fov) * (1 - Math.exp(-dt * 4));
        cam.updateProjectionMatrix();
      }
      return;
    }

    this.closeK += ((this.closeUp ? 1 : 0) - this.closeK) * (1 - Math.exp(-dt * 2.4));
    const dist = (this.distance + speedRatio * 3.5) * this.zoom * (target.mounted ? 1 : 0.8) * (this.indoor ? 0.62 : 1) * (1 - 0.4 * this.closeK);
    // Riding: the camera follows the board heading. Walking: it keeps its own
    // yaw (movement is camera-relative, following the heading would spin).
    if (target.mounted || target.ragdoll) this.baseYaw = facing + Math.PI;
    // (standing in a train: it turns to look along the car, the nearest way)
    if (this.box && this.box.z1 - this.box.z0 < 4 && idle && Math.abs(target.speed) < 0.3) {
      const now = this.baseYaw + this.yawOffset;
      let d = (Math.sin(now) >= 0 ? Math.PI / 2 : -Math.PI / 2) - now;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.baseYaw += d * (1 - Math.exp(-dt * 2));
    }
    if (this.turnTo) {
      const d = this.turnTo.yaw - this.baseYaw - this.yawOffset, e = Math.atan2(Math.sin(d), Math.cos(d));
      this.yawOffset += e * (1 - Math.exp(-dt * 2.6));
      this.pitch += (0.2 - this.pitch) * (1 - Math.exp(-dt * 2));
      if (!idle || Math.abs(e) < 0.02 || (this.turnTo.t += dt) > 4 || target.mounted) this.turnTo = null;
    }
    const yaw = this.baseYaw + this.yawOffset;
    const horiz = Math.cos(this.pitch) * dist;
    const desired = new THREE.Vector3(
      target.x + Math.sin(yaw) * horiz,
      target.y + 1.4 + Math.sin(this.pitch) * dist,
      target.z + Math.cos(yaw) * horiz,
    );

    // Inside a store: under its ceiling (7.4 m over the floor)
    if (this.indoor) desired.y = Math.min(desired.y, target.y + 5.4);
    // Pull the camera in front of buildings between it and the rider (in fine
    // steps: the stores' walls and glass are thin).
    const dx = desired.x - target.x, dz = desired.z - target.z;
    const len = Math.hypot(dx, dz);
    // (in the metro its box alone holds it: against the glass doors a rider is always near a wall)
    // (the hills of Yaoundé and Dakar: heights from the ground there)
    const base = target.y > 20 && (insideYaounde(target.x, target.z) || insideDakar(target.x, target.z)) ? target.y : 0;
    if (len > 0.5 && desired.y - base < 60 && !this.box) {
      const hit = this.world.raycast(target.x, target.z, dx / len, dz / len, len, 0.35, base + (desired.y - base) * 0.6, 0.6);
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
    const lx = target.x + Math.sin(facing) * ahead;
    const lz = target.z + Math.cos(facing) * ahead;
    this.look.lerp(new THREE.Vector3(lx, target.y + 1.2, lz), 1 - Math.exp(-dt * 10));
    // Never under the land (the mountain's banks and slopes): above the ground
    // at the camera, and over the land half-way to the rider (so a bank does
    // not hide the rider).
    if (this.groundAt) {
      const g = this.groundAt(this.pos.x, this.pos.z);
      if (g !== null && this.pos.y < g + 1.3) this.pos.y = g + 1.3;
      const mx = (this.pos.x + target.x) / 2, mz = (this.pos.z + target.z) / 2;
      const gm = this.groundAt(mx, mz);
      if (gm !== null) {
        const midY = (this.pos.y + target.y + 1.2) / 2;
        if (midY < gm + 0.8) this.pos.y += (gm + 0.8 - midY) * 2;
      }
    }

    if (this.box) {
      this.pos.x = Math.max(this.box.x0, Math.min(this.box.x1, this.pos.x));
      this.pos.z = Math.max(this.box.z0, Math.min(this.box.z1, this.pos.z));
    }
    // Inside a home: under its ceiling, whatever pulled the camera up
    if (this.ceiling !== null) this.pos.y = Math.min(this.pos.y, Math.max(this.ceiling, target.y + 0.9));
    cam.position.copy(this.pos);
    if (this.shake > 0.001) {
      cam.position.x += (Math.random() - 0.5) * this.shake * 0.4;
      cam.position.y += (Math.random() - 0.5) * this.shake * 0.4;
      this.shake *= Math.exp(-dt * 6);
    }
    cam.lookAt(this.look);

    this.kick *= Math.exp(-dt * 2.5);
    const targetFov = this.fovBase + speedRatio * 12 + (target.boosting ? 10 : 0) + this.rush + this.kick;
    if (Math.abs(cam.fov - targetFov) > 0.1) {
      cam.fov += (targetFov - cam.fov) * (1 - Math.exp(-dt * 4));
      cam.updateProjectionMatrix();
    }
  }
}
