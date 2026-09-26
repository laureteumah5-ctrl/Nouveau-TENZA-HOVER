// Autopilot: drives the board through the same physics as the player
// (steer / throttle / brake), instead of teleporting it as the original did.
// - GPS route (from the waypoint) offset into the right-hand lane,
// - free-roam city driving with queued turns (A / D while engaged),
// - highway loop with lane keeping and (Pro) overtaking,
// - adaptive cruise control on vehicles, pedestrians and static obstacles,
// - red lights, slowing down before corners, stuck detection.
import { BLOCK_SIZE, CITY_HALF, HW_LANE_OFFSETS, LANE_OUTER_CENTER, ROAD_HALF, isOnHighwayZone } from '../../data/world';
import { HIGHWAY_LOOP_LENGTH, getHighwayPointAtS, getHighwayS } from '../../utils/navigation';
import { getSignal } from '../world/signals';
import type { ControlInput } from './HoverboardPhysics';

export type AutopilotModule = 'basic' | 'advanced' | 'pro';

interface P { x: number; z: number }

export interface AutopilotContext {
  x: number;
  z: number;
  heading: number;
  speed: number; // m/s
  boardMaxSpeed: number; // m/s
  module: AutopilotModule;
  cruiseKmh: number;
  safetyDistance: number;
  highwayLane: 'left' | 'center' | 'right';
  route: P[] | null;
  queuedTurn: 'left' | 'right' | null;
  time: number;
  obstacleAhead: (range: number, lateral: number) => number;
  pedestrianAhead: (range: number) => boolean;
  staticAhead: (range: number) => number;
}

export interface AutopilotOutput {
  control: ControlInput;
  targetKmh: number;
  status: string; // i18n key
  statusParams?: Record<string, string | number>;
  routeIndex: number;
  arrived: boolean;
  turnConsumed: boolean;
  disengage: string | null;
  mode: 'city' | 'highway' | 'route';
}

export interface NavGuide {
  nextTurn: 'left' | 'right' | 'straight' | 'arrive';
  distToTurn: number;
  remaining: number;
}

const wrap = (a: number) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

/** Offsets a polyline to the right by `off` using mitred joints. */
function offsetRight(points: P[], offsetOf: (a: P, b: P) => number): P[] {
  if (points.length < 2) return points.slice();
  const out: P[] = [];
  const rightOf = (a: P, b: P) => {
    const dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    return { x: -dz / len, z: dx / len }; // right(θ) = (-cosθ, sinθ) for dir (sinθ, cosθ)
  };
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (i === 0 || i === points.length - 1) {
      const [a, b] = i === 0 ? [points[0], points[1]] : [points[i - 1], points[i]];
      const r = rightOf(a, b);
      const o = offsetOf(a, b);
      out.push({ x: p.x + r.x * o, z: p.z + r.z * o });
      continue;
    }
    const r1 = rightOf(points[i - 1], p), r2 = rightOf(p, points[i + 1]);
    const o = Math.min(offsetOf(points[i - 1], p), offsetOf(p, points[i + 1]));
    const dot = r1.x * r2.x + r1.z * r2.z;
    const k = o / Math.max(0.3, 1 + dot);
    out.push({ x: p.x + (r1.x + r2.x) * k, z: p.z + (r1.z + r2.z) * k });
  }
  return out;
}

const inCity = (p: P) => Math.max(Math.abs(p.x), Math.abs(p.z)) <= CITY_HALF + ROAD_HALF;

export class AutopilotSystem {
  private path: P[] = [];
  private pathKey = '';
  private idx = 0;
  private stuckTime = 0;
  private laneOffset = HW_LANE_OFFSETS[1];
  private laneChangeCooldown = 0;
  private committed: { path: P[]; corner: P } | null = null;

  reset() {
    this.path = [];
    this.pathKey = '';
    this.idx = 0;
    this.stuckTime = 0;
    this.committed = null;
  }

  /** Lane-offset path for a GPS route (city segments shifted into the right lane). */
  private routePath(route: P[]): P[] {
    return offsetRight(route, (a, b) => (inCity(a) && inCity(b) ? LANE_OUTER_CENTER : 0));
  }

  private closestIndex(path: P[], x: number, z: number, from: number): number {
    let best = from, bestD = Infinity;
    for (let i = Math.max(0, from); i < Math.min(path.length - 1, from + 30); i++) {
      const a = path[i], b = path[i + 1];
      const dx = b.x - a.x, dz = b.z - a.z;
      const len2 = dx * dx + dz * dz || 1e-6;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / len2));
      const d = Math.hypot(a.x + dx * t - x, a.z + dz * t - z);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  private lookahead(path: P[], i: number, x: number, z: number, dist: number): P {
    let remaining = dist;
    let cur: P = { x, z };
    for (let k = i + 1; k < path.length; k++) {
      const p = path[k];
      const d = Math.hypot(p.x - cur.x, p.z - cur.z);
      if (d >= remaining) {
        const t = remaining / d;
        return { x: cur.x + (p.x - cur.x) * t, z: cur.z + (p.z - cur.z) * t };
      }
      remaining -= d;
      cur = p;
    }
    return path[path.length - 1];
  }

  /** Heading change along the path within the next `dist` metres. */
  private upcomingTurn(path: P[], i: number, x: number, z: number, dist: number): number {
    const a = this.lookahead(path, i, x, z, 2);
    const b = this.lookahead(path, i, x, z, dist * 0.5);
    const c = this.lookahead(path, i, x, z, dist);
    const h1 = Math.atan2(b.x - a.x, b.z - a.z);
    const h2 = Math.atan2(c.x - b.x, c.z - b.z);
    return Math.abs(wrap(h2 - h1));
  }

  /** Free-roam city path: current lane, straight or queued turn at the next intersection. */
  private freeCityPath(ctx: AutopilotContext): { path: P[]; key: string; turnAt: string | null } {
    const h = ctx.heading;
    const axis: 'x' | 'z' = Math.abs(Math.sin(h)) > Math.abs(Math.cos(h)) ? 'x' : 'z';
    const dir: 1 | -1 = axis === 'x' ? (Math.sin(h) >= 0 ? 1 : -1) : Math.cos(h) >= 0 ? 1 : -1;
    const along = axis === 'x' ? ctx.x : ctx.z;
    const road = Math.max(-CITY_HALF, Math.min(CITY_HALF, Math.round((axis === 'x' ? ctx.z : ctx.x) / BLOCK_SIZE) * BLOCK_SIZE));
    let next = dir > 0 ? Math.ceil((along + 14) / BLOCK_SIZE) * BLOCK_SIZE : Math.floor((along - 14) / BLOCK_SIZE) * BLOCK_SIZE;
    next = Math.max(-CITY_HALF, Math.min(CITY_HALF, next));
    const centre = (a: number): P => (axis === 'x' ? { x: a, z: road } : { x: road, z: a });
    let turn = ctx.queuedTurn;
    const beyond = Math.abs(next + dir * BLOCK_SIZE) > CITY_HALF;
    if (!turn && beyond) turn = 'right';
    const pts: P[] = [centre(along - dir * 5), centre(next)];
    if (turn) {
      // Right turn: heading - 90°
      const newH = h + (turn === 'right' ? -Math.PI / 2 : Math.PI / 2);
      const nAxis: 'x' | 'z' = axis === 'x' ? 'z' : 'x';
      const nDir: 1 | -1 = nAxis === 'x' ? (Math.sin(newH) >= 0 ? 1 : -1) : Math.cos(newH) >= 0 ? 1 : -1;
      const ic = centre(next);
      let target = (nAxis === 'x' ? ic.x : ic.z) + nDir * BLOCK_SIZE;
      if (Math.abs(target) > CITY_HALF) {
        // Cannot turn this way at the city edge: go the other way.
        target = (nAxis === 'x' ? ic.x : ic.z) - nDir * BLOCK_SIZE;
        turn = turn === 'right' ? 'left' : 'right';
      }
      const p2 = nAxis === 'x' ? { x: target, z: ic.z } : { x: ic.x, z: target };
      pts.push(p2);
      const p3 = nAxis === 'x' ? { x: target + Math.sign(target - ic.x) * BLOCK_SIZE, z: ic.z } : { x: ic.x, z: target + Math.sign(target - ic.z) * BLOCK_SIZE };
      if (Math.abs(p3.x) <= CITY_HALF && Math.abs(p3.z) <= CITY_HALF) pts.push(p3);
    } else {
      pts.push(centre(next + dir * BLOCK_SIZE));
    }
    return { path: offsetRight(pts, () => LANE_OUTER_CENTER), key: `${axis}${dir}${road}${next}${turn}`, turnAt: turn ? `${next}` : null };
  }

  /** Path length still to travel from the projection of (x, z) on segment idx. */
  private remainingLength(path: P[], idx: number, x: number, z: number): number {
    const i = Math.min(idx, path.length - 2);
    const a = path[i], b = path[i + 1];
    const sx = b.x - a.x, sz = b.z - a.z;
    const len2 = sx * sx + sz * sz || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * sx + (z - a.z) * sz) / len2));
    let d = Math.sqrt(len2) * (1 - t);
    for (let k = i + 1; k < path.length - 1; k++) d += Math.hypot(path[k + 1].x - path[k].x, path[k + 1].z - path[k].z);
    return d;
  }

  update(dt: number, ctx: AutopilotContext): AutopilotOutput {
    const out: AutopilotOutput = {
      control: { throttle: 0, brake: 0, steer: 0, jump: false, feetActive: true },
      targetKmh: 0, status: 'ap_status_city', routeIndex: this.idx, arrived: false, turnConsumed: false, disengage: null, mode: 'city',
    };
    const onHighway = isOnHighwayZone(ctx.x, ctx.z);
    const moduleCity = ctx.module === 'basic' ? 40 : 50;
    const moduleHw = ctx.module === 'basic' ? 90 : ctx.module === 'advanced' ? 110 : 130;
    const sensor = ctx.module === 'basic' ? 22 : ctx.module === 'advanced' ? 32 : 45;
    let capKmh: number;
    let path: P[];

    if (ctx.route && ctx.route.length >= 2) {
      const key = `${ctx.route.length}:${ctx.route[ctx.route.length - 1].x},${ctx.route[ctx.route.length - 1].z}:${ctx.route[0].x},${ctx.route[0].z}`;
      if (key !== this.pathKey) {
        this.pathKey = key;
        this.path = this.routePath(ctx.route);
        this.idx = 0;
      }
      path = this.path;
      out.mode = 'route';
      capKmh = onHighway ? highwayCap(moduleHw, ctx.cruiseKmh) : Math.min(moduleCity, Math.max(20, ctx.cruiseKmh));
      out.status = onHighway ? 'ap_status_route_highway' : 'ap_status_route_city';
    } else if (onHighway) {
      this.pathKey = '';
      out.mode = 'highway';
      const want = ctx.highwayLane === 'left' ? HW_LANE_OFFSETS[0] : ctx.highwayLane === 'center' ? (HW_LANE_OFFSETS[0] + HW_LANE_OFFSETS[1]) / 2 : HW_LANE_OFFSETS[1];
      this.laneChangeCooldown -= dt;
      if (this.laneChangeCooldown <= 0 && Math.abs(this.laneOffset - want) > 0.1 && ctx.module !== 'pro') this.laneOffset = want;
      if (ctx.module === 'pro' && this.laneChangeCooldown <= 0) {
        const blocked = ctx.obstacleAhead(40, 1.8) < 40;
        if (blocked) {
          this.laneOffset = this.laneOffset === HW_LANE_OFFSETS[1] ? HW_LANE_OFFSETS[0] : HW_LANE_OFFSETS[1];
          this.laneChangeCooldown = 6;
        } else if (Math.abs(this.laneOffset - want) > 0.1) {
          this.laneOffset = want;
          this.laneChangeCooldown = 4;
        }
      }
      const s = getHighwayS(ctx.x, ctx.z);
      path = [];
      for (let k = -1; k <= 10; k++) path.push(getHighwayPointAtS((s + k * 12 + HIGHWAY_LOOP_LENGTH) % HIGHWAY_LOOP_LENGTH, this.laneOffset));
      this.path = path;
      this.idx = 0;
      capKmh = highwayCap(moduleHw, ctx.cruiseKmh);
      out.status = 'ap_status_highway';
    } else {
      out.mode = 'city';
      if (this.committed) {
        // Finish the committed turn before planning anything else.
        path = this.committed.path;
        const c = this.committed.corner;
        const i = this.closestIndex(path, ctx.x, ctx.z, 0);
        if (i >= 1 && Math.hypot(ctx.x - c.x, ctx.z - c.z) > 12) {
          this.committed = null;
          out.turnConsumed = true;
        }
      } else {
        const free = this.freeCityPath(ctx);
        path = free.path;
        const corner = free.path[1];
        if (free.turnAt && ctx.queuedTurn && Math.hypot(corner.x - ctx.x, corner.z - ctx.z) < 22) {
          this.committed = { path: free.path, corner };
        }
      }
      this.path = path;
      this.idx = 0;
      capKmh = Math.min(moduleCity, Math.max(20, ctx.cruiseKmh));
      out.status = ctx.queuedTurn ? (ctx.queuedTurn === 'left' ? 'ap_status_turn_left' : 'ap_status_turn_right') : 'ap_status_city';
    }

    if (path.length < 2) {
      out.disengage = 'ap_msg_no_path';
      return out;
    }

    // --- Steering (pure pursuit) -------------------------------------------------
    this.idx = this.closestIndex(path, ctx.x, ctx.z, Math.max(0, this.idx - 2));
    out.routeIndex = this.idx;
    const ld = 4 + ctx.speed * 0.55;
    const target = this.lookahead(path, this.idx, ctx.x, ctx.z, ld);
    const desired = Math.atan2(target.x - ctx.x, target.z - ctx.z);
    const err = wrap(desired - ctx.heading);
    out.control.steer = Math.max(-1, Math.min(1, -err * 2.4));

    // --- Speed planning -------------------------------------------------------------
    let targetKmh = Math.min(capKmh, (ctx.boardMaxSpeed * 3.6) * 0.98);
    const turn = this.upcomingTurn(path, this.idx, ctx.x, ctx.z, 22 + ctx.speed * 1.2);
    if (turn > 1.2) targetKmh = Math.min(targetKmh, onHighway ? 60 : 16);
    else if (turn > 0.5) targetKmh = Math.min(targetKmh, onHighway ? 90 : 24);
    if (Math.abs(err) > 0.6) targetKmh = Math.min(targetKmh, 14);
    // Smooth stop at the destination
    let remaining = Infinity;
    if (out.mode === 'route') {
      remaining = this.remainingLength(path, this.idx, ctx.x, ctx.z);
      targetKmh = Math.min(targetKmh, Math.sqrt(2 * 2.2 * Math.max(0, remaining - 1.2)) * 3.6 + 2);
    }

    // Adaptive cruise control
    const minGap = 3.5 + ctx.speed * 0.45 + Math.min(ctx.safetyDistance, onHighway ? 60 : 15) * 0.25;
    const veh = ctx.obstacleAhead(sensor + ctx.speed, 1.7);
    const stat = ctx.staticAhead(Math.min(sensor, 25));
    const obstacle = Math.min(veh, stat);
    if (obstacle < Infinity) {
      const free = Math.max(0, obstacle - minGap);
      const allowed = Math.sqrt(2 * 5 * free) * 3.6;
      if (allowed < targetKmh) {
        targetKmh = allowed;
        out.status = 'ap_status_acc';
      }
    }
    if (ctx.pedestrianAhead(12)) {
      targetKmh = 0;
      out.status = 'ap_status_pedestrian';
    }

    // Red lights (city)
    if (!onHighway) {
      const h = ctx.heading;
      const axis: 'x' | 'z' = Math.abs(Math.sin(h)) > Math.abs(Math.cos(h)) ? 'x' : 'z';
      const dir = axis === 'x' ? Math.sign(Math.sin(h)) : Math.sign(Math.cos(h));
      const along = axis === 'x' ? ctx.x : ctx.z;
      const nextI = dir > 0 ? Math.ceil((along + 0.5) / BLOCK_SIZE) * BLOCK_SIZE : Math.floor((along - 0.5) / BLOCK_SIZE) * BLOCK_SIZE;
      const stopDist = (nextI - dir * (ROAD_HALF + 4.6) - along) * dir;
      const perp = Math.round((axis === 'x' ? ctx.z : ctx.x) / BLOCK_SIZE) * BLOCK_SIZE;
      if (Math.abs(nextI) < CITY_HALF && Math.abs(perp) < CITY_HALF && stopDist > 0.3 && stopDist < 35) {
        const ix = axis === 'x' ? nextI : perp;
        const iz = axis === 'x' ? perp : nextI;
        const sig = getSignal(ix, iz, axis === 'x' ? 'ew' : 'ns', ctx.time);
        if (sig === 'red' || (sig === 'yellow' && stopDist > ctx.speed * 1.5)) {
          const allowed = Math.sqrt(2 * 4 * Math.max(0, stopDist - 0.5)) * 3.6;
          if (allowed < targetKmh) {
            targetKmh = allowed < 3 ? 0 : allowed;
            out.status = 'ap_status_red_light';
          }
        }
      }
    }

    out.targetKmh = targetKmh;
    const diff = targetKmh / 3.6 - ctx.speed;
    out.control.throttle = diff > 0 ? Math.min(1, diff * 0.6 + 0.15) : 0;
    out.control.brake = diff < -0.3 ? Math.min(1, -diff * 0.35) : 0;

    // Arrival
    if (out.mode === 'route') {
      const last = path[path.length - 1];
      if (remaining < 2 || Math.hypot(last.x - ctx.x, last.z - ctx.z) < 2 || (this.idx >= path.length - 2 && remaining < 6 && ctx.speed < 0.8)) {
        out.arrived = true;
        out.control.throttle = 0;
        out.control.brake = 1;
      }
    }

    // Stuck detection
    if (targetKmh > 8 && ctx.speed < 0.4) this.stuckTime += dt;
    else this.stuckTime = Math.max(0, this.stuckTime - dt);
    if (this.stuckTime > 5) {
      this.stuckTime = 0;
      out.disengage = 'ap_msg_stuck';
    }
    return out;
  }
}

/** Highway speed: a city cruise setting (< 60 km/h) never limits the highway;
 *  a cruise speed chosen on the highway is respected up to the module limit. */
function highwayCap(moduleHw: number, cruiseKmh: number): number {
  return cruiseKmh >= 60 ? Math.min(moduleHw, cruiseKmh) : moduleHw;
}

/** Turn-by-turn guidance for the HUD (works with or without autopilot). */
export function computeNavGuide(route: P[] | undefined | null, x: number, z: number, heading: number): NavGuide | null {
  if (!route || route.length < 2) return null;
  // Closest point index
  let best = 0, bestD = Infinity;
  for (let i = 0; i < route.length; i++) {
    const d = Math.hypot(route[i].x - x, route[i].z - z);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  let remaining = bestD;
  for (let i = best; i < route.length - 1; i++) remaining += Math.hypot(route[i + 1].x - route[i].x, route[i + 1].z - route[i].z);
  // Next corner with a significant heading change
  let dist = Math.hypot(route[Math.min(best + 1, route.length - 1)].x - x, route[Math.min(best + 1, route.length - 1)].z - z);
  for (let i = best + 1; i < route.length - 1; i++) {
    const a = route[i - 1], b = route[i], c = route[i + 1];
    const h1 = Math.atan2(b.x - a.x, b.z - a.z);
    const h2 = Math.atan2(c.x - b.x, c.z - b.z);
    const d = wrap(h2 - h1);
    if (Math.abs(d) > 0.6) {
      return { nextTurn: d < 0 ? 'right' : 'left', distToTurn: dist, remaining };
    }
    dist += Math.hypot(c.x - b.x, c.z - b.z);
  }
  void heading;
  return { nextTurn: remaining < 30 ? 'arrive' : 'straight', distToTurn: remaining, remaining };
}
