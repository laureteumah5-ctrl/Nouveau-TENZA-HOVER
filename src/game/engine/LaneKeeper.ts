// Automatic lane keeping (key J, available on every hoverboard).
//
// The rider keeps control of the speed (throttle lever, cruise control); the
// board steers itself to stay in the chosen lane:
// - town: the four lanes of the street for this direction (hover lane on the
//   left, left car lane, right car lane, hover lane on the right, same lanes
//   as the autopilot),
// - highway: left or right lane of the carriageway the board is on.
// Z / X move one lane to the left / right; the change waits until the lane
// beside is free (nobody alongside, no faster car catching up). Steering by
// hand (feet / A-D) always wins; once released, the board keeps the lane it is
// then in. Off the streets and carriageways (ramps, grass, squares) it waits.
import { BLOCK_SIZE, CITY_HALF, ROAD_HALF, HW_LANE_OFFSETS } from '../../data/world';
import {
  CITY_LANES, CITY_LANE_OFFSET, highwayFrame, highwayLanePoint, highwayOffset, isOnHighwayCarriageway,
  type CityLane, type P, type Pose,
} from './RoutePlanner';
import type { NearbyVehicle } from './AutopilotSystem';
import { steerSpeedFactor } from './HoverboardPhysics';

export type HighwayKeepLane = 'hwLeft' | 'hwRight';
export type KeepLane = CityLane | HighwayKeepLane;
/** lk_city / lk_highway: holding the lane; lk_wait: lane change waiting for a gap;
 *  lk_manual: rider steering; lk_none: not on a street or carriageway. */
export type LaneKeepStatus = 'lk_city' | 'lk_highway' | 'lk_wait' | 'lk_manual' | 'lk_none';

export interface LaneKeepOutput {
  /** Steering to apply, or null to leave the rider's input alone. */
  steer: number | null;
  status: LaneKeepStatus;
  lane: KeepLane | null;
}

const HW_LANES: HighwayKeepLane[] = ['hwLeft', 'hwRight'];
const HW_OFF: Record<HighwayKeepLane, number> = { hwLeft: HW_LANE_OFFSETS[0], hwRight: HW_LANE_OFFSETS[1] };
const MAX_ALIGN = 0.7; // rad: further from the road axis the board is turning, not following a lane
const SHIFT_RATE = 1.7; // m/s: sideways speed of a lane change
const RELEASE_DELAY = 0.35; // s after the rider lets go before the lane is taken over again

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Where the board is, seen from the road it follows. */
interface RoadFrame {
  kind: 'city' | 'highway';
  /** Distance right of the road reference (town: centre line, highway: median). */
  offRight: number;
  /** Travel direction along the road. */
  dir: P;
  /** Point `ahead` metres further along the road, `offRight` to the right of the reference. */
  point(ahead: number, offRight: number): P;
}

function cityFrame(pose: Pose): RoadFrame | null {
  const { x, z } = pose;
  if (Math.max(Math.abs(x), Math.abs(z)) > CITY_HALF + ROAD_HALF) return null;
  const fx = Math.sin(pose.heading), fz = Math.cos(pose.heading);
  const alongX = Math.abs(fx) >= Math.abs(fz);
  const lat = alongX ? z : x;
  const c = Math.round(lat / BLOCK_SIZE) * BLOCK_SIZE;
  if (Math.abs(lat - c) > ROAD_HALF) return null;
  if (Math.abs(c) > CITY_HALF) return null;
  if (Math.acos(Math.min(1, alongX ? Math.abs(fx) : Math.abs(fz))) > MAX_ALIGN) return null;
  if (alongX) {
    const sg = fx >= 0 ? 1 : -1;
    return {
      kind: 'city', offRight: (z - c) * sg, dir: { x: sg, z: 0 },
      point: (ahead, off) => ({ x: x + sg * ahead, z: c + off * sg }),
    };
  }
  const sg = fz >= 0 ? 1 : -1;
  return {
    kind: 'city', offRight: -(x - c) * sg, dir: { x: 0, z: sg },
    point: (ahead, off) => ({ x: c - off * sg, z: z + sg * ahead }),
  };
}

function highwayRoadFrame(pose: Pose): RoadFrame | null {
  if (!isOnHighwayCarriageway(pose.x, pose.z)) return null;
  const { s, off } = highwayOffset(pose.x, pose.z);
  const f = highwayFrame(s);
  const fx = Math.sin(pose.heading), fz = Math.cos(pose.heading);
  const along = fx * f.t.x + fz * f.t.z;
  if (Math.abs(along) < Math.cos(MAX_ALIGN)) return null;
  const side: 1 | -1 = along >= 0 ? 1 : -1;
  // Right-hand traffic: the median is on the left, so the distance from it is
  // the distance to the right. Only on the carriageway of this direction.
  const offRight = off * side;
  if (offRight < 0.5 || offRight > 14) return null;
  return {
    kind: 'highway', offRight, dir: { x: f.t.x * side, z: f.t.z * side },
    point: (ahead, o) => highwayLanePoint(s + side * ahead, o * side),
  };
}

export function laneOffset(lane: KeepLane): number {
  return lane === 'hwLeft' || lane === 'hwRight' ? HW_OFF[lane] : CITY_LANE_OFFSET[lane];
}

function lanesOf(kind: RoadFrame['kind']): KeepLane[] {
  return kind === 'city' ? CITY_LANES : HW_LANES;
}

function nearestLane(kind: RoadFrame['kind'], offRight: number): KeepLane {
  let best = lanesOf(kind)[0], bestD = Infinity;
  for (const l of lanesOf(kind)) {
    const d = Math.abs(laneOffset(l) - offRight);
    if (d < bestD) {
      bestD = d;
      best = l;
    }
  }
  return best;
}

export class LaneKeeper {
  private kind: RoadFrame['kind'] | null = null;
  private lane: KeepLane | null = null;
  /** Lateral target now (glides to the lane centre during a change). */
  private offNow = 0;
  private pending: KeepLane | null = null;
  private manualT = 0;

  reset() {
    this.kind = null;
    this.lane = null;
    this.pending = null;
    this.manualT = 0;
  }

  /** Lane held (or about to be) — for the HUD. */
  get currentLane(): KeepLane | null {
    return this.pending ?? this.lane;
  }

  /**
   * Z (-1) / X (+1): one lane to the left / right. Returns the lane asked for,
   * 'edge' when there is no lane further that way, null when no lane is held.
   */
  shift(dir: -1 | 1): KeepLane | 'edge' | null {
    if (!this.kind || !this.lane) return null;
    const lanes = lanesOf(this.kind);
    const from = lanes.indexOf(this.pending ?? this.lane);
    const i = from + dir;
    if (i < 0 || i >= lanes.length) return 'edge';
    const next = lanes[i];
    // Asking for the lane being left cancels a change still waiting
    this.pending = next === this.lane ? null : next;
    return next;
  }

  /** `steerRate`: the board's yaw rate at full steer and low speed (rad/s). */
  update(pose: Pose, speed: number, manual: boolean, dt: number, vehicles: () => NearbyVehicle[], steerRate = 2.3): LaneKeepOutput {
    const road = cityFrame(pose) ?? highwayRoadFrame(pose);
    if (manual) {
      // The rider steers: follow them, take over again once released.
      this.manualT = RELEASE_DELAY;
      this.lane = null;
      this.pending = null;
      return { steer: null, status: 'lk_manual', lane: null };
    }
    if (!road) {
      this.kind = null;
      this.lane = null;
      this.pending = null;
      return { steer: null, status: 'lk_none', lane: null };
    }
    if (this.manualT > 0) {
      this.manualT -= dt;
      return { steer: null, status: 'lk_manual', lane: null };
    }
    if (road.kind !== this.kind || !this.lane) {
      // Taking over (switched on, after a manual turn, onto another road): the
      // lane the board is in, reached smoothly from where it is.
      this.kind = road.kind;
      this.lane = nearestLane(road.kind, road.offRight);
      this.pending = null;
      this.offNow = road.offRight;
    }
    let status: LaneKeepStatus = road.kind === 'city' ? 'lk_city' : 'lk_highway';
    if (this.pending) {
      const target = road.point(0, laneOffset(this.pending));
      if (laneClear(vehicles(), target, road.dir, speed)) {
        this.lane = this.pending;
        this.pending = null;
      } else status = 'lk_wait';
    }
    const goal = laneOffset(this.lane);
    const step = SHIFT_RATE * dt;
    this.offNow += Math.max(-step, Math.min(step, goal - this.offNow));

    // Reversing: the rider steers
    if (speed < -0.2) return { steer: null, status, lane: this.pending ?? this.lane };
    // Pure pursuit on the lane: curvature to the point ahead, turned into the
    // share of this board's steering that gives that yaw rate (holds the lane
    // in the highway curves at full speed too).
    const v = Math.max(0, speed);
    const ld = Math.max(4, Math.min(24, 3 + v * 0.5));
    const t = road.point(ld, this.offNow);
    const alpha = wrap(Math.atan2(t.x - pose.x, t.z - pose.z) - pose.heading);
    const yawWanted = (2 * Math.max(v, 1.5) * Math.sin(alpha)) / ld;
    const yawMax = Math.max(0.2, steerRate * steerSpeedFactor(v));
    const steer = Math.max(-1, Math.min(1, -yawWanted / yawMax));
    return { steer, status, lane: this.pending ?? this.lane };
  }
}

/**
 * Is the lane through `c` free to move into (travel direction `dir`)? Nobody
 * from 8 m behind to 12 m ahead, and no faster car further back in that lane
 * about to catch up (it goes past first).
 */
export function laneClear(vehicles: NearbyVehicle[], c: P, dir: P, v: number): boolean {
  const l = { x: dir.z, z: -dir.x };
  for (const car of vehicles) {
    const dx = car.x - c.x, dz = car.z - c.z;
    if (Math.abs(dx * l.x + dz * l.z) > (car.rider ? 1.2 : 2.2)) continue;
    const along = dx * dir.x + dz * dir.z;
    if (along > -8 && along < 12) return false;
    if (along <= -8 && along > -120) {
      const vAlong = car.speed * (Math.sin(car.heading) * dir.x + Math.cos(car.heading) * dir.z);
      const closing = vAlong - v;
      if (vAlong > 0.5 && (-along < 20 || (closing > 0.3 && -along / closing < 4))) return false;
    }
  }
  return true;
}
