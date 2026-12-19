// The boards set down in the world besides the equipped one (systems/BoardsOut):
// drawn where they stand, hovering low (on their wheels for the e-skate and
// the RIDE-X), lit while their battery lasts. The TENZA app's remote drives
// one at walking pace (remoteStep, shared with the equipped parked board).
import * as THREE from 'three';
import { boardLook, createBoardMesh, type BoardMesh } from './BoardMesh';
import type { BoardOut } from '../../systems/BoardsOut';
import type { HoverboardCustomization } from '../../types';
import { getHoverboard } from '../../data/hoverboards';
import { getGroundHeight } from '../../data/world';
import { ESKATE_ID } from '../../data/eskate';
import { NY_HEIGHT, NY_ID } from '../../data/newYear';
import { ESKATE_HEIGHT } from './ESkateModel';
import { RIDE_X_HEIGHT } from './RideXModel';

/** Remote: top speed forwards / backwards (m/s), acceleration (m/s²), turn rate (rad/s), range (m). */
export const REMOTE_FWD = 2.5;
export const REMOTE_BACK = 1.2;
export const REMOTE_ACCEL = 2.5;
export const REMOTE_TURN = 1.5;
export const REMOTE_RANGE = 80;

/** A board seen from above: a capsule along its heading (the classic deck is 0.95 × 2.3 m). */
export const BOARD_HALF = 0.7;
export const BOARD_R = 0.48;

type Pose = { x: number; z: number; heading: number };
function ends(p: Pose): [number, number, number, number] {
  const fx = Math.sin(p.heading) * BOARD_HALF, fz = Math.cos(p.heading) * BOARD_HALF;
  return [p.x - fx, p.z - fz, p.x + fx, p.z + fz];
}
function pointSeg(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const k = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  return Math.hypot(px - ax - dx * k, pz - az - dz * k);
}
const side = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number) => Math.sign((bx - ax) * (cz - az) - (bz - az) * (cx - ax));
/** Distance from a point to a board's centre line (touching: < BOARD_R + its own radius). */
export function pointToBoard(x: number, z: number, b: Pose): number {
  const [ax, az, bx, bz] = ends(b);
  return pointSeg(x, z, ax, az, bx, bz);
}
/** Distance between two boards' centre lines (they touch below 2 × BOARD_R). */
export function boardGap(a: Pose, b: Pose): number {
  const [ax, az, bx, bz] = ends(a), [cx, cz, dx, dz] = ends(b);
  if (side(ax, az, bx, bz, cx, cz) * side(ax, az, bx, bz, dx, dz) < 0 && side(cx, cz, dx, dz, ax, az) * side(cx, cz, dx, dz, bx, bz) < 0) return 0;
  return Math.min(pointSeg(ax, az, cx, cz, dx, dz), pointSeg(bx, bz, cx, cz, dx, dz), pointSeg(cx, cz, ax, az, bx, bz), pointSeg(dx, dz, ax, az, bx, bz));
}
/** The nose, the middle and the tail of a board (to test walls along its length). */
export function boardPoints(p: Pose): [number, number][] {
  const [ax, az, bx, bz] = ends(p);
  return [[ax, az], [p.x, p.z], [bx, bz]];
}

export interface RemotePose {
  x: number;
  z: number;
  heading: number;
  speed: number;
}

/**
 * One step of a board driven by the remote: towards the throttle's speed
 * (−1 … 1), turning with `steer` (+1 = right, as the keys; on the spot more
 * slowly). `blocked(x, z, heading)`: the move is refused there (it stops, as it was).
 */
export function remoteStep(p: RemotePose, throttle: number, steer: number, dt: number, blocked: (x: number, z: number, heading: number) => boolean): RemotePose {
  const th = Math.max(-1, Math.min(1, throttle)), st = Math.max(-1, Math.min(1, steer));
  const want = th >= 0 ? th * REMOTE_FWD : th * REMOTE_BACK;
  const dv = want - p.speed;
  // (brakes harder than it speeds up)
  const rate = REMOTE_ACCEL * (Math.abs(want) < Math.abs(p.speed) ? 1.8 : 1);
  let speed = p.speed + Math.sign(dv) * Math.min(Math.abs(dv), rate * dt);
  const heading = p.heading - st * REMOTE_TURN * (Math.abs(speed) > 0.1 ? 1 : 0.6) * dt;
  const nx = p.x + Math.sin(heading) * speed * dt, nz = p.z + Math.cos(heading) * speed * dt;
  if ((speed !== 0 || heading !== p.heading) && blocked(nx, nz, heading)) return { x: p.x, z: p.z, heading: p.heading, speed: 0 };
  if (Math.abs(speed) < 1e-3 && want === 0) speed = 0;
  return { x: nx, z: nz, heading, speed };
}

/** How high a board rests (powered or not) above the ground. */
export function restHeight(id: number, powered: boolean, time: number): number {
  const b = getHoverboard(id);
  if (id === ESKATE_ID) return ESKATE_HEIGHT;
  if (id === NY_ID) return NY_HEIGHT;
  if (b.wheelInches) return RIDE_X_HEIGHT;
  if (!powered) return 0.06;
  return Math.max(0.05, ((b.floatingHeightCm ?? 10) / 100) * 0.6) + Math.sin(time * 2 + id) * 0.02;
}

interface Shown {
  mesh: BoardMesh;
  key: string;
  look: ReturnType<typeof boardLook>;
  pose: RemotePose;
  /** Seconds since it was set down (it grows in), and since it last moved. */
  born: number;
  moved: boolean;
}

/** Draws the boards out; the engine reads and moves them. */
export class OutBoards {
  private shown = new Map<number, Shown>();
  private led = new THREE.Color();
  /** Boards to show at once when they appear (left behind by a swap: no growing in). */
  private now = new Set<number>();

  constructor(private scene: THREE.Scene) {}

  /** Follows the state's list: new boards appear (from their saved place), the ones gone are removed. */
  sync(list: BoardOut[], customs: Record<number, HoverboardCustomization | undefined> | undefined) {
    const ids = new Set<number>();
    for (const b of list) {
      ids.add(b.id);
      const custom = customs?.[b.id] ?? null;
      const key = JSON.stringify(custom);
      const cur = this.shown.get(b.id);
      // (the state's place is taken when it appears; then the engine moves it and saves where it stops)
      if (cur && cur.key === key) continue;
      const pose = cur ? cur.pose : { x: b.x, z: b.z, heading: b.heading, speed: 0 };
      if (cur) this.remove(b.id);
      const mesh = createBoardMesh(b.id, custom);
      mesh.group.remove(mesh.ledLight);
      this.scene.add(mesh.group);
      const now = Boolean(cur) || this.now.delete(b.id);
      this.shown.set(b.id, { mesh, key, look: boardLook(b.id, custom), pose, born: now ? 1 : 0, moved: false });
    }
    for (const id of [...this.shown.keys()]) if (!ids.has(id)) this.remove(id);
  }

  private remove(id: number) {
    const s = this.shown.get(id);
    if (!s) return;
    this.scene.remove(s.mesh.group);
    s.mesh.dispose();
    this.shown.delete(id);
  }

  placeNow(id: number) {
    this.now.add(id);
  }

  ids(): number[] {
    return [...this.shown.keys()];
  }

  pose(id: number): RemotePose | null {
    return this.shown.get(id)?.pose ?? null;
  }

  setPose(id: number, p: RemotePose) {
    const s = this.shown.get(id);
    if (!s) return;
    s.pose = p;
    if (p.speed !== 0) s.moved = true;
  }

  /** The boards that moved and have now stopped (their new places to save); clears the flag. */
  takeStopped(): BoardOut[] {
    const out: BoardOut[] = [];
    for (const [id, s] of this.shown) {
      if (s.moved && s.pose.speed === 0) {
        s.moved = false;
        out.push({ id, x: s.pose.x, z: s.pose.z, heading: s.pose.heading });
      }
    }
    return out;
  }

  /** The nearest board out within `r` m of (x, z). */
  nearest(x: number, z: number, r: number): { id: number; d: number } | null {
    let best: { id: number; d: number } | null = null;
    for (const [id, s] of this.shown) {
      const d = Math.hypot(s.pose.x - x, s.pose.z - z);
      if (d <= r && (!best || d < best.d)) best = { id, d };
    }
    return best;
  }

  /** Places and animates them (far ones are hidden). `powered(id)`: battery left. */
  update(dt: number, time: number, viewX: number, viewZ: number, powered: (id: number) => boolean) {
    for (const [id, s] of this.shown) {
      const g = s.mesh.group;
      const far = Math.hypot(s.pose.x - viewX, s.pose.z - viewZ) > 250;
      g.visible = !far;
      if (far) continue;
      s.born = Math.min(1, s.born + dt / 0.45);
      // (beyond 60 m only placed: no animation to run for many boards out)
      const near = Math.hypot(s.pose.x - viewX, s.pose.z - viewZ) < 60;
      const on = powered(id);
      const y = getGroundHeight(s.pose.x, s.pose.z) + restHeight(id, on, time);
      const k = s.born;
      g.position.set(s.pose.x, y + (1 - k) * 0.6, s.pose.z);
      g.rotation.set(0, s.pose.heading + (1 - k) * 4, 0);
      g.scale.setScalar(Math.max(0.05, k * (2 - k)));
      if (!near && k >= 1 && s.pose.speed === 0) continue;
      this.led.set(s.look.led);
      s.mesh.update({
        time, dt, boardId: id, ...s.look, ledColor: this.led, lowBattery: false, powered: on, mounted: false, ragdoll: false,
        speed: s.pose.speed, speedRatio: Math.min(1, Math.abs(s.pose.speed) / 10), overdrive: false, headlightOn: false, groundOffset: 0.3, yawRate: 0,
        parkedRoll: s.pose.speed,
      });
    }
  }

  dispose() {
    for (const id of [...this.shown.keys()]) this.remove(id);
  }
}
