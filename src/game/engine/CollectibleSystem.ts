// Energy orbs floating over the city's roads, the highway and the streets of
// Les Érables (20 active, as in the original). Collecting one plays a burst + sound; two new orbs appear 5 s
// later (never more than 20 on the map). Instanced: 3 draw calls.
import * as THREE from 'three';
import { BLOCK_SIZE, CITY_HALF, HOVER_LANE_CENTER, LANE_INNER_CENTER, LANE_OUTER_CENTER, getGroundHeight } from '../../data/world';
import { HIGHWAY_LENGTH, getHighwayPointAtS } from '../../utils/navigation';
import { HW_KM0, HW_LANE_OFFSETS } from '../../data/highway';
import { ER_EDGES, erWorld } from '../../data/erables';
import { createGlowTexture } from '../world/textures';

export const TOTAL_ORBS = 20;
const COLORS = [0x00f0ff, 0xfacc15, 0xf43f5e, 0x10b981, 0xa855f7, 0x38bdf8];

interface Orb {
  x: number;
  z: number;
  y: number;
  active: boolean;
  color: THREE.Color;
  spin: number;
}

export function randomRoadPosition(): { x: number; z: number } {
  const r = Math.random();
  const lanes = [LANE_INNER_CENTER, LANE_OUTER_CENTER, HOVER_LANE_CENTER];
  const lane = lanes[Math.floor(Math.random() * lanes.length)] * (Math.random() < 0.5 ? -1 : 1);
  if (r < 0.34) {
    const k = Math.floor(Math.random() * 19) - 9;
    return { x: k * BLOCK_SIZE + lane, z: (Math.random() - 0.5) * (CITY_HALF * 2 - 40) };
  }
  if (r < 0.68) {
    const k = Math.floor(Math.random() * 19) - 9;
    return { x: (Math.random() - 0.5) * (CITY_HALF * 2 - 40), z: k * BLOCK_SIZE + lane };
  }
  if (r < 0.86) {
    // The A1: in a lane of either carriageway, between the interchange and the end
    const s = HW_KM0 + 400 + Math.random() * (HIGHWAY_LENGTH - HW_KM0 - 700);
    return getHighwayPointAtS(s, (Math.random() < 0.5 ? 1 : -1) * HW_LANE_OFFSETS[Math.random() < 0.5 ? 0 : 1]);
  }
  // Les Érables: along one of its streets, in a lane
  const e = ER_EDGES[Math.floor(Math.random() * ER_EDGES.length)];
  const i = 1 + Math.floor(Math.random() * (e.pts.length - 1));
  const a = e.pts[i - 1], b = e.pts[i];
  const t = 0.25 + Math.random() * 0.5, l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  const side = (Math.random() < 0.5 ? 1 : -1) * e.lane;
  return erWorld(a.x + (b.x - a.x) * t - ((b.z - a.z) / l) * side, a.z + (b.z - a.z) * t + ((b.x - a.x) / l) * side);
}

export class CollectibleSystem {
  private orbs: Orb[] = [];
  private cores: THREE.InstancedMesh;
  private cages: THREE.InstancedMesh;
  private halos: THREE.InstancedMesh;
  private pending: { t: number; count: number }[] = [];
  private burst: THREE.Points;
  private burstVel: Float32Array;
  private burstLife = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.cores = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.55, 0), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), TOTAL_ORBS);
    this.cages = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.95, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.8, toneMapped: false }), TOTAL_ORBS);
    this.halos = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(4, 4).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: createGlowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffffff }),
      TOTAL_ORBS,
    );
    for (const im of [this.cores, this.cages, this.halos]) {
      im.frustumCulled = false;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(im);
    }
    for (let i = 0; i < TOTAL_ORBS; i++) {
      const p = randomRoadPosition();
      const color = new THREE.Color(COLORS[i % COLORS.length]);
      this.orbs.push({ x: p.x, z: p.z, y: getGroundHeight(p.x, p.z) + 1.3, active: true, color, spin: 1.5 + (i % 5) * 0.4 });
      this.cores.setColorAt(i, color);
      this.cages.setColorAt(i, color);
      this.halos.setColorAt(i, color);
    }
    const n = 80;
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.burstVel = new Float32Array(n * 3);
    this.burst = new THREE.Points(bg, new THREE.PointsMaterial({ color: 0xffffff, size: 0.35, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.burst.frustumCulled = false;
    scene.add(this.burst);
  }

  get activeCount() {
    return this.orbs.filter((o) => o.active).length;
  }

  getPositions(): { x: number; z: number }[] {
    return this.orbs.filter((o) => o.active).map((o) => ({ x: o.x, z: o.z }));
  }

  /** Returns how many orbs were collected this frame. */
  update(dt: number, time: number, player: { x: number; y: number; z: number }): number {
    let collected = 0;
    // Respawn queue
    for (let i = this.pending.length - 1; i >= 0; i--) {
      this.pending[i].t -= dt;
      if (this.pending[i].t > 0) continue;
      let toSpawn = this.pending[i].count;
      this.pending.splice(i, 1);
      for (const o of this.orbs) {
        if (toSpawn <= 0) break;
        if (o.active) continue;
        for (let k = 0; k < 5; k++) {
          const p = randomRoadPosition();
          if (Math.hypot(p.x - player.x, p.z - player.z) < 20) continue;
          o.x = p.x;
          o.z = p.z;
          o.y = getGroundHeight(p.x, p.z) + 1.3;
          o.active = true;
          toSpawn--;
          break;
        }
      }
    }

    for (let i = 0; i < this.orbs.length; i++) {
      const o = this.orbs[i];
      if (o.active) {
        const dx = player.x - o.x, dz = player.z - o.z;
        const dy = player.y + 0.8 - o.y;
        if (dx * dx + dz * dz < 2.4 * 2.4 && Math.abs(dy) < 2.6) {
          o.active = false;
          collected++;
          this.pending.push({ t: 5, count: 2 });
          this.emitBurst(o);
        }
      }
      const y = o.y + Math.sin(time * 3 + i * 1.3) * 0.25;
      if (!o.active) {
        this.m.makeScale(0, 0, 0);
        this.cores.setMatrixAt(i, this.m);
        this.cages.setMatrixAt(i, this.m);
        this.halos.setMatrixAt(i, this.m);
        continue;
      }
      this.e.set(time * o.spin * 0.4, time * o.spin, 0);
      this.q.setFromEuler(this.e);
      this.v.set(o.x, y, o.z);
      this.s.set(1, 1, 1);
      this.m.compose(this.v, this.q, this.s);
      this.cores.setMatrixAt(i, this.m);
      this.e.set(-time * 0.6, -time * o.spin * 0.7, 0.3);
      this.q.setFromEuler(this.e);
      this.m.compose(this.v, this.q, this.s);
      this.cages.setMatrixAt(i, this.m);
      const pulse = 1 + Math.sin(time * 4 + i) * 0.12;
      this.m.makeScale(pulse, 1, pulse).setPosition(o.x, getGroundHeight(o.x, o.z) + 0.05, o.z);
      this.halos.setMatrixAt(i, this.m);
    }
    for (const im of [this.cores, this.cages, this.halos]) im.instanceMatrix.needsUpdate = true;

    // Burst particles
    if (this.burstLife > 0) {
      this.burstLife -= dt;
      const pos = this.burst.geometry.attributes.position as THREE.BufferAttribute;
      const a = pos.array as Float32Array;
      for (let i = 0; i < a.length; i += 3) {
        this.burstVel[i + 1] -= 6 * dt;
        a[i] += this.burstVel[i] * dt;
        a[i + 1] += this.burstVel[i + 1] * dt;
        a[i + 2] += this.burstVel[i + 2] * dt;
      }
      pos.needsUpdate = true;
      (this.burst.material as THREE.PointsMaterial).opacity = Math.max(0, this.burstLife / 0.9);
    }
    return collected;
  }

  private emitBurst(o: Orb) {
    const pos = this.burst.geometry.attributes.position as THREE.BufferAttribute;
    const a = pos.array as Float32Array;
    for (let i = 0; i < a.length; i += 3) {
      a[i] = o.x;
      a[i + 1] = o.y;
      a[i + 2] = o.z;
      const th = Math.random() * Math.PI * 2, ph = Math.random() * Math.PI;
      const sp = 3 + Math.random() * 5;
      this.burstVel[i] = Math.cos(th) * Math.sin(ph) * sp;
      this.burstVel[i + 1] = Math.abs(Math.cos(ph)) * sp;
      this.burstVel[i + 2] = Math.sin(th) * Math.sin(ph) * sp;
    }
    pos.needsUpdate = true;
    (this.burst.material as THREE.PointsMaterial).color.copy(o.color);
    this.burstLife = 0.9;
  }
}
