// The ground answers what moves on it: snow that brakes the board, keeps the
// tracks and flies up; puddles that ripple; water that makes waves and carries the
// boards. One place for the game's engine; each part is on its own:
// systems/snowRide and systems/waterSurface (the rules), GroundTracks (the maps
// round the player), SnowSpray (what flies), WaterFx (ponds, pools, fountains).
// The snow and the water come from wobble-fx (MIT, © 2026 dxu,
// docs/licences/wobble-fx.txt).
import * as THREE from 'three';
import { getGroundHeight, getSurfaceKind, zoneAt } from '../../data/world';
import { mountainSurface } from '../../data/mountain';
import { POND, pondDepth } from '../../data/waters';
import { pressShare, SnowRide, snowDepthM, type SnowRideState } from '../../systems/snowRide';
import { audioEngine } from '../../utils/audio';
import { GroundRipples, GroundTracks } from './GroundTracks';
import type { QualityProfile } from './quality';
import { groundMaps, setGroundDetail } from './SnowLayer';
import { SnowSpray } from './SnowSpray';
import { WaterFx, type Swimmer } from './WaterFx';

export type TreadKind = 'board' | 'wheels' | 'car' | 'plow' | 'foot';
/** Something that goes over the ground. `key`: always the same for the same one. */
export interface Tread { key: string; kind: TreadKind; x: number; z: number; y?: number; heading: number; speed: number; w?: number }

export interface GroundState {
  /** Fresh snow (0..1 each, see Environment): on the land, on the roads; piled up. */
  snowCover: number;
  snowDeep: number;
  roadSnow: number;
  roadDeep: number;
  snowFalling: number;
  /** Water on the roads, rain falling (0..1). */
  water: number;
  rain: number;
  windX: number;
  windZ: number;
  /** How lit it is (0 night … 1 day); towards the sun; how much of it gets through. */
  light: number;
  sun: THREE.Vector3;
  sunlight: number;
  /** A Christmas tree stands on each park's fountain: their water stays still. */
  dressed: boolean;
}

export interface GroundRider {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  heading: number;
  speed: number;
  mounted: boolean;
  fallen: boolean;
  airborne: boolean;
  /** How hard they landed this frame (m/s, 0: they did not). */
  landing: number;
  lateralG: number;
  /** 1 riding forwards, -1 backwards. */
  forwardWay: 1 | -1;
  wheeled: boolean;
  hoverCm: number;
  /** Under a roof: no snow there. */
  sheltered: boolean;
}

const HALF_TRACK = 0.17;
const isRoad = (x: number, z: number) => {
  const k = getSurfaceKind(x, z);
  return k === 'road' || k === 'highway';
};

export class GroundPhysics {
  readonly ride = new SnowRide();
  readonly water: WaterFx;
  private tracks: GroundTracks | null = null;
  private ripples: GroundRipples | null = null;
  private spray: SnowSpray | null = null;
  private was = new Map<string, { x: number; z: number; walked: number; left: boolean; seen: number }>();
  private frame = 0;
  private snowNow: SnowRideState = { drag: 0, sink: 0, fresh: 0, lift: 0 };
  private depth = 0;
  private overWater = false;
  private lastSplash = 0;
  private q: QualityProfile;

  /** Each boot the player sets in the snow (the close-up prints go to the same place). */
  onBoot: ((x: number, z: number, heading: number, left: boolean) => void) | null = null;
  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer, quality: QualityProfile) {
    this.q = quality;
    this.water = new WaterFx(scene, quality.waterCells);
    this.setQuality(quality);
  }

  setQuality(q: QualityProfile) {
    this.q = q;
    this.tracks?.dispose();
    this.ripples?.dispose();
    this.tracks = this.ripples = null;
    groundMaps.trackWin.value.w = groundMaps.rippleWin.value.w = 0;
    if (this.spray && this.spray.most !== q.sprayGrains) {
      this.spray.dispose();
      this.spray = null;
    }
    if (!this.spray && q.sprayGrains > 0) this.spray = new SnowSpray(this.scene, this.renderer, q.sprayGrains);
    this.water.setDetail(q.waterCells);
    setGroundDetail(q.trackMap > 0);
  }

  /** Fresh snow (m) lying at a point. */
  snowAt(x: number, z: number, g: GroundState): number {
    const lying = isRoad(x, z) ? snowDepthM(g.roadSnow, g.roadDeep) : snowDepthM(g.snowCover, g.snowDeep);
    const mt = zoneAt(x, z) === 'mountain' ? mountainSurface(x, z).snow : 0;
    return Math.max(lying, mt > 0 ? 0.05 + 0.09 * mt : 0);
  }

  /** The snow under the board now: what it takes off its speed, how high it holds it (before the ride moves). */
  stepRide(dt: number, r: GroundRider, g: GroundState): SnowRideState {
    this.depth = r.mounted && !r.fallen && !r.sheltered ? this.snowAt(r.x, r.z, g) : 0;
    this.snowNow = r.mounted && !r.fallen
      ? this.ride.step(dt, { x: r.x, z: r.z, speed: r.speed, depth: this.depth, wheeled: r.wheeled, hoverCm: r.hoverCm, falling: g.snowFalling, wind: Math.hypot(g.windX, g.windZ), airborne: r.airborne })
      : { drag: 0, sink: 0, fresh: 0, lift: 0 };
    return this.snowNow;
  }

  /** The board's height over the pond; how deep it is under someone on foot (see HoverboardPhysics.water). */
  readonly under = {
    level: (x: number, z: number) => this.water.level(x, z),
    // (frozen: one stands on it)
    depth: (x: number, z: number) => (this.water.frozen ? 0 : pondDepth(x, z)),
  };

  update(dt: number, r: GroundRider, g: GroundState, others: () => Tread[], camera: THREE.PerspectiveCamera) {
    this.frame++;
    this.water.showSheet(Math.hypot(r.x - POND.x, r.z - POND.z) < 160);
    // (the light qualities: the board still feels the snow and floats on the pond; nothing more is worked out)
    if (!this.q.trackMap && !this.q.rippleMap && !this.q.waterCells && !this.spray) return;
    const wind = Math.hypot(g.windX, g.windZ);
    const land = snowDepthM(g.snowCover, g.snowDeep), road = snowDepthM(g.roadSnow, g.roadDeep);
    const mt = zoneAt(r.x, r.z) === 'mountain' ? mountainSurface(r.x, r.z).snow : 0, mtDepth = mt > 0 ? 0.05 + 0.09 * mt : 0;
    const snowy = Math.max(land, road, mtDepth) > 0.012, wet = g.water > 0.12;
    groundMaps.depthLand.value = Math.max(land, mtDepth);
    groundMaps.depthRoad.value = Math.max(road, mtDepth);
    groundMaps.y.value = getGroundHeight(r.x, r.z, r.y);
    groundMaps.sun.value.set(g.sun.x, g.sun.y, g.sun.z, this.q.snowGlints * g.sunlight);

    // --- the maps, only while there is something to keep in them ---
    if (snowy && this.q.trackMap > 0) this.tracks ??= new GroundTracks(this.renderer, this.q.trackMap, this.q.trackSpan);
    else if (this.tracks && !snowy) {
      this.tracks.dispose();
      this.tracks = null;
      groundMaps.trackWin.value.w = 0;
    }
    if (wet && this.q.rippleMap > 0) this.ripples ??= new GroundRipples(this.renderer, this.q.rippleMap, 34);
    else if (this.ripples && g.water < 0.06) {
      this.ripples.dispose();
      this.ripples = null;
      groundMaps.rippleWin.value.w = 0;
    }

    // --- what presses the ground ---
    const reach = Math.max(this.tracks ? this.q.trackSpan / 2 : 0, this.ripples ? 17 : 0);
    const swimmers: Swimmer[] = [];
    const awake = this.water.body !== null;
    const me: Tread = { key: 'me', kind: r.fallen ? 'plow' : r.mounted ? (r.wheeled ? 'wheels' : 'board') : 'foot', x: r.x, z: r.z, y: r.y, heading: r.heading, speed: r.speed, w: 0.7 };
    if (reach > 0 || awake || (this.spray && snowy)) {
      if (!r.airborne && !r.sheltered) this.tread(dt, me, g, r);
      else this.was.delete('me');
      for (const t of others()) {
        if (reach > 0 && Math.abs(t.x - r.x) < reach + 4 && Math.abs(t.z - r.z) < reach + 4 && Math.abs((t.y ?? r.y) - r.y) < 2.5) this.tread(dt, t, g, null);
        if (awake && t.kind !== 'car') swimmers.push(this.swimmer(t));
      }
    }
    if (this.frame % 120 === 0) for (const [k, w] of this.was) if (this.frame - w.seen > 60) this.was.delete(k);

    this.tracks?.update(dt, r.x, r.z, 0.00016 * g.snowFalling + 0.00003 * Math.max(0, wind - 3) * (snowy ? 1 : 0));
    this.ripples?.update(dt, r.x, r.z, g.rain);
    this.rideWater(r, swimmers);
    this.water.dressed = g.dressed;
    this.water.update(dt, r.x, r.z, r.y, swimmers, g.rain, this.spray);

    if (this.spray) {
      this.rideSpray(dt, r, g);
      if (snowy && land > 0.05 && wind > 4 && this.q.snowGlints > 0) this.spray.drift(dt * wind * 0.03 * Math.min(1400, this.q.sprayGrains) * 0.22, r.x, r.y - 0.05, r.z, 15);
      this.spray.update(dt, camera, g.windX, g.windZ, g.light);
    }
  }

  private swimmer(t: Tread): Swimmer {
    const vx = Math.sin(t.heading) * t.speed, vz = Math.cos(t.heading) * t.speed;
    return { x: t.x, z: t.z, vx, vz, r: t.kind === 'foot' ? 0.24 : 0.5, weight: t.kind === 'foot' ? 0.02 : 0.07 };
  }

  /** The player over or in the pond: a wake, a splash when they fall or jump in. */
  private rideWater(r: GroundRider, bodies: Swimmer[]) {
    const depth = this.water.frozen ? 0 : pondDepth(r.x, r.z), level = depth > 0.02 ? this.water.level(r.x, r.z) : null;
    const over = level !== null && r.y < level + (r.mounted && !r.fallen ? 0.6 : 0.1);
    if (over) {
      bodies.push({ x: r.x, z: r.z, vx: r.vx, vz: r.vz, r: r.mounted && !r.fallen ? 0.55 : 0.26, weight: r.mounted && !r.fallen ? 0.1 : 0.025 });
      const now = performance.now(), hard = r.landing > 2.5 ? r.landing / 7 : !this.overWater && !r.mounted ? 0.35 : !this.overWater && r.fallen ? 1 : 0;
      if (hard > 0 && now - this.lastSplash > 300) {
        this.lastSplash = now;
        this.water.splash(r.x, r.z, Math.min(2, hard), r.mounted ? 0.6 : 0.4, this.spray);
        audioEngine.playSplash(Math.min(1, hard));
      }
    }
    this.overWater = over;
  }

  private tread(dt: number, t: Tread, g: GroundState, me: GroundRider | null) {
    const was = this.was.get(t.key);
    if (!was) {
      this.was.set(t.key, { x: t.x, z: t.z, walked: 0, left: false, seen: this.frame });
      return;
    }
    was.seen = this.frame;
    const dx = t.x - was.x, dz = t.z - was.z, moved = Math.hypot(dx, dz);
    if (moved < (t.kind === 'foot' ? 0.002 : 0.03)) return;
    const [x0, z0] = [was.x, was.z];
    was.x = t.x;
    was.z = t.z;
    // (put somewhere else, not ridden there)
    if (moved > 6 + t.speed * dt * 2) return;
    const T = this.tracks, depth = T || t.kind === 'foot' ? this.snowAt(t.x, t.z, g) : 0;
    const s = Math.sin(t.heading), c = Math.cos(t.heading);
    if (T && depth > 0.008) {
      if (t.kind === 'board') T.roll(x0, z0, t.x, t.z, 0.29, depth * (me ? Math.max(0.5, Math.min(0.9, this.snowNow.sink / depth + 0.25)) : pressShare(false, 12) + 0.15), depth * 0.32);
      else if (t.kind === 'wheels') T.roll(x0, z0, t.x, t.z, 0.15, depth * 0.85, depth * 0.35);
      else if (t.kind === 'plow') T.roll(x0, z0, t.x, t.z, (t.w ?? 2) / 2, depth * 0.95, depth * 0.7);
      else if (t.kind === 'car') {
        const o = (t.w ?? 1.9) / 2 - HALF_TRACK;
        for (const k of [-o, o]) T.roll(x0 + c * k, z0 - s * k, t.x + c * k, t.z - s * k, 0.14, depth * 0.88, depth * 0.3);
      }
    }
    if (t.kind === 'foot') {
      was.walked += moved;
      const stride = t.speed > 3 ? 1.15 : 0.62;
      if (was.walked > stride) {
        was.walked = 0;
        was.left = !was.left;
        const side = was.left ? 0.1 : -0.1, bx = t.x + c * side, bz = t.z - s * side;
        if (depth > 0.008) {
          T?.boot(bx, bz, t.heading, was.left, Math.min(0.17, depth * 0.85));
          if (me) this.onBoot?.(bx, bz, t.heading, was.left);
          if (me && this.spray) this.spray.powder(4 + 60 * depth, bx, me.y + 0.03, bz, s * t.speed * 0.4, 0.5, c * t.speed * 0.4, 0.5, 0.09);
        }
        this.ripples?.push(bx - s * 0.1, bz - c * 0.1, bx, bz, 0.12, -0.004);
      }
    } else if (this.ripples && t.speed > 0.5) {
      const k = Math.min(1, t.speed / 7);
      if (t.kind === 'car' || t.kind === 'plow') {
        const o = (t.w ?? 1.9) / 2 - HALF_TRACK;
        for (const e of [-o, o]) this.ripples.push(x0 + c * e, z0 - s * e, t.x + c * e, t.z - s * e, 0.2, 0.011 * k);
      } else this.ripples.push(x0, z0, t.x, t.z, 0.34, 0.009 * k);
    }
    // (what the cars throw up behind them, near the player)
    if (this.spray && t.kind === 'car' && this.q.snowGlints >= 1 && t.speed > 4) {
      const o = (t.w ?? 1.9) / 2 - HALF_TRACK, y = (t.y ?? getGroundHeight(t.x, t.z)) + 0.05, n = moved * 0.9;
      for (const e of [-o, o]) {
        const wx = t.x + c * e - s * 1.6, wz = t.z - s * e - c * 1.6;
        if (depth > 0.03) this.spray.powder(n * Math.min(2, depth * 14), wx, y, wz, s * t.speed * 0.3, 0.7 + t.speed * 0.05, c * t.speed * 0.3, 0.7, 0.15);
        else if (g.water > 0.3 && depth < 0.01) this.spray.drops(n * g.water * 1.6, wx, y, wz, s * t.speed * 0.45, 0.9 + t.speed * 0.05, c * t.speed * 0.45, 0.8, 0.12);
      }
    }
  }

  /** The powder and the water the player throws up. */
  private rideSpray(dt: number, r: GroundRider, g: GroundState) {
    const S = this.spray!, s = Math.sin(r.heading), c = Math.cos(r.heading), on = r.mounted && !r.fallen, much = Math.min(1.6, this.q.sprayGrains / 1400);
    const d = this.snowNow;
    if (on && this.depth > 0.015 && !this.overWater) {
      if (r.landing > 2.5) {
        const p = Math.min(1.5, r.landing / 8) * Math.min(1, this.depth * 8);
        S.powder(90 * p * much, r.x, r.y, r.z, r.vx * 0.3, 1.8 * p, r.vz * 0.3, 2.4 * p, 0.5);
      } else if (!r.airborne && r.speed > 1.5) {
        // (thrown back and up; carving, a plume to the outside of the turn)
        const carve = Math.max(-1.6, Math.min(1.6, r.lateralG)), side = Math.abs(carve);
        const n = dt * r.speed * 15 * much * Math.min(1.6, 0.25 + d.sink * 14) * (0.18 + 0.82 * d.fresh) * (1 + 2.2 * side);
        const back = r.forwardWay, out = carve * 1.9;
        const x = r.x - s * 0.55 * back + c * carve * 0.2, z = r.z - c * 0.55 * back - s * carve * 0.2;
        S.powder(n, x, r.y - 0.02, z, r.vx * 0.42 + c * out, 0.7 + r.speed * 0.055 + side * 0.9, r.vz * 0.42 - s * out, 0.7 + side * 0.5, 0.24);
      }
    }
    if (this.overWater && on && r.speed > 1.2) {
      const n = dt * r.speed * 14 * much, side = Math.max(-1.6, Math.min(1.6, r.lateralG));
      for (const e of [-0.32, 0.32]) S.drops(n / 2, r.x - s * 0.5 * r.forwardWay + c * e, r.y - 0.03, r.z - c * 0.5 * r.forwardWay - s * e, r.vx * 0.4 + c * (e * 3 + side), 1 + r.speed * 0.09, r.vz * 0.4 - s * (e * 3 + side), 0.6, 0.12);
    }
  }

  dispose() {
    this.tracks?.dispose();
    this.ripples?.dispose();
    this.spray?.dispose();
    this.water.dispose();
    groundMaps.trackWin.value.w = groundMaps.rippleWin.value.w = 0;
    groundMaps.tracks.value = groundMaps.ripples.value = null;
  }
}
