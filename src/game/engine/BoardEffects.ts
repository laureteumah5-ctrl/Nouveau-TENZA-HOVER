// Hoverboard visual effects (from the original: particle trail + dual neon
// ribbon), now driven by speed, boost, drive mode, thruster glow, weather,
// battery state and landings. All buffers are pre-allocated.
import * as THREE from 'three';
import { getGlowTexture } from '../world/textures';
import { SupporterTrail } from './SupporterTrail';

export interface EffectsState {
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  speedRatio: number;
  riding: boolean;
  boosting: boolean;
  driveMode: 'eco' | 'standard' | 'sport';
  glow: string;
  wet: number;
  lowBattery: boolean;
  time: number;
  /** TENZA VOLT-X energy trail (0 none … 1 full: from 40 km/h, full at 55). */
  energy?: number;
  /** Its colour (the core's). */
  energyColor?: THREE.Color;
  /** Supporter Pack light trail equipped. */
  supporterTrail?: boolean;
}

const RIBBON = 26;
/** Points of the VOLT-X energy trail, ENERGY_STEP metres apart (≈ 12 m behind the board, whatever the frame rate). */
const ENERGY = 34;
const ENERGY_STEP = 0.35;

export class BoardEffects {
  private points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private base: Float32Array;
  private grav: Float32Array;
  private next = 0;
  private count: number;
  private ribbon: THREE.Mesh;
  private ribbonTail = 1;
  private rPos: Float32Array;
  private rCol: Float32Array;
  private history: number[][] = [];
  private tmp = new THREE.Color();
  private energy: THREE.Mesh;
  private ePos: Float32Array;
  private eCol: Float32Array;
  private eHistory: number[][] = [];
  private supporter: SupporterTrail | null = null;

  constructor(private scene: THREE.Scene, count: number, supporterSegments = 0) {
    this.count = count;
    this.setSupporterSegments(supporterSegments);
    this.pos = new Float32Array(count * 3).fill(-1000);
    this.col = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.life = new Float32Array(count).fill(1);
    this.maxLife = new Float32Array(count).fill(1);
    this.base = new Float32Array(count * 3);
    this.grav = new Float32Array(count);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.points = new THREE.Points(g, new THREE.PointsMaterial({ map: getGlowTexture(), size: 0.45, vertexColors: true, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.points.frustumCulled = false;
    scene.add(this.points);

    this.rPos = new Float32Array(RIBBON * 4 * 3);
    this.rCol = new Float32Array(RIBBON * 4 * 3);
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(this.rPos, 3));
    rg.setAttribute('color', new THREE.BufferAttribute(this.rCol, 3));
    const idx: number[] = [];
    for (let i = 0; i < RIBBON - 1; i++) {
      const a = i * 4, b = (i + 1) * 4;
      idx.push(a, b, a + 1, a + 1, b, b + 1, a + 2, b + 2, a + 3, a + 3, b + 2, b + 3);
    }
    rg.setIndex(idx);
    this.ribbon = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false }));
    this.ribbon.frustumCulled = false;
    scene.add(this.ribbon);

    // VOLT-X energy trail: a streak of light along the path, under the
    // middle of the board, bright in the middle with soft edges (3 vertices
    // across: dark, lit, dark with additive blending), fading out behind it
    this.ePos = new Float32Array(ENERGY * 3 * 3);
    this.eCol = new Float32Array(ENERGY * 3 * 3);
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.BufferAttribute(this.ePos, 3));
    eg.setAttribute('color', new THREE.BufferAttribute(this.eCol, 3));
    const eIdx: number[] = [];
    for (let i = 0; i < ENERGY - 1; i++) {
      const a = i * 3, b = (i + 1) * 3;
      eIdx.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
    }
    eg.setIndex(eIdx);
    this.energy = new THREE.Mesh(eg, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
    this.energy.frustumCulled = false;
    this.energy.visible = false;
    scene.add(this.energy);
  }

  /** Supporter light trail detail (from the quality mode; 0 removes it). */
  setSupporterSegments(n: number) {
    if ((this.supporter?.segments ?? 0) === n) return;
    this.supporter?.dispose();
    this.supporter = n > 0 ? new SupporterTrail(this.scene, n) : null;
  }

  private trailColor(s: EffectsState): [number, number, number] {
    let lo: [number, number, number] = [0.02, 0.75, 0.98];
    let hi: [number, number, number] = [0.85, 0.95, 1];
    if (s.driveMode === 'eco') { lo = [0.05, 0.85, 0.4]; hi = [0.85, 0.95, 0.15]; }
    if (s.driveMode === 'sport') { lo = [0.95, 0.1, 0.85]; hi = [1, 0.35, 0.05]; }
    const k = s.speedRatio * 0.85;
    let c: [number, number, number] = [lo[0] + (hi[0] - lo[0]) * k, lo[1] + (hi[1] - lo[1]) * k, lo[2] + (hi[2] - lo[2]) * k];
    const glowTint: Record<string, [number, number, number]> = {
      hyper_plasma: [0.98, 0.1, 0.85], overdrive_vortex: [0.65, 0.1, 1], antimatter_gold: [1, 0.82, 0.15], cosmic_tachyon: [0.05, 0.98, 0.8],
      supporter_trail: [0, 0.9, 1],
    };
    const t = glowTint[s.glow];
    if (t) c = [c[0] * 0.25 + t[0] * 0.75, c[1] * 0.25 + t[1] * 0.75, c[2] * 0.25 + t[2] * 0.75];
    if (s.boosting) c = [1, 0.25 + Math.sin(s.time * 20) * 0.15, 0.85];
    if (s.lowBattery) c = [c[0] * 0.6 + 0.4, c[1] * 0.5, c[2] * 0.4];
    return c;
  }

  update(dt: number, s: EffectsState) {
    const [r, g, b] = this.trailColor(s);
    const sinH = Math.sin(s.heading), cosH = Math.cos(s.heading);
    const moving = s.riding && (Math.abs(s.speed) > 0.4 || s.boosting);
    // Riding backwards the trail leaves from the board's nose, now its tail
    // (the rider faces that way too): it streams behind whichever way it goes.
    const tail = s.speed < -0.4 ? -1 : 1;

    // Emit trail particles from both rear thrusters
    if (moving) {
      const n = Math.min(10, Math.floor(3 + s.speedRatio * 5 + (s.boosting ? 3 : 0)));
      for (let k = 0; k < n; k++) {
        const i = this.next;
        this.next = (this.next + 1) % this.count;
        const side = k % 2 === 0 ? -0.35 : 0.35;
        const ox = sinH * -1.1 * tail + cosH * side;
        const oz = cosH * -1.1 * tail - sinH * side;
        this.pos[i * 3] = s.x + ox + (Math.random() - 0.5) * 0.2;
        this.pos[i * 3 + 1] = s.y + 0.15 + (Math.random() - 0.5) * 0.15;
        this.pos[i * 3 + 2] = s.z + oz + (Math.random() - 0.5) * 0.2;
        const back = s.speed * (0.25 + s.speedRatio * 0.2);
        this.vel[i * 3] = -sinH * back + (Math.random() - 0.5) * 0.8;
        this.vel[i * 3 + 1] = (Math.random() - 0.2) * 0.6;
        this.vel[i * 3 + 2] = -cosH * back + (Math.random() - 0.5) * 0.8;
        this.life[i] = 0;
        this.maxLife[i] = 0.3 + Math.random() * (0.35 + s.speedRatio * 0.25);
        this.grav[i] = 0.5;
        this.base[i * 3] = r;
        this.base[i * 3 + 1] = g;
        this.base[i * 3 + 2] = b;
      }
      // Rain spray: white-blue droplets kicked up by the levitation field
      if (s.wet > 0.3 && Math.abs(s.speed) > 4) {
        for (let k = 0; k < 3; k++) {
          const i = this.next;
          this.next = (this.next + 1) % this.count;
          this.pos[i * 3] = s.x + (Math.random() - 0.5) * 0.8;
          this.pos[i * 3 + 1] = s.y + 0.02;
          this.pos[i * 3 + 2] = s.z + (Math.random() - 0.5) * 0.8;
          this.vel[i * 3] = -sinH * s.speed * 0.3 + (Math.random() - 0.5) * 2.5;
          this.vel[i * 3 + 1] = 1.5 + Math.random() * 2;
          this.vel[i * 3 + 2] = -cosH * s.speed * 0.3 + (Math.random() - 0.5) * 2.5;
          this.life[i] = 0;
          this.maxLife[i] = 0.5;
          this.grav[i] = 9;
          this.base[i * 3] = 0.55;
          this.base[i * 3 + 1] = 0.7;
          this.base[i * 3 + 2] = 0.85;
        }
      }
    }
    for (let i = 0; i < this.count; i++) {
      if (this.life[i] >= this.maxLife[i]) {
        this.pos[i * 3 + 1] = -1000;
        continue;
      }
      this.life[i] += dt;
      this.vel[i * 3 + 1] -= this.grav[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const f = Math.max(0, 1 - this.life[i] / this.maxLife[i]);
      this.col[i * 3] = this.base[i * 3] * f;
      this.col[i * 3 + 1] = this.base[i * 3 + 1] * f;
      this.col[i * 3 + 2] = this.base[i * 3 + 2] * f;
    }
    const pg = this.points.geometry;
    (pg.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (pg.attributes.color as THREE.BufferAttribute).needsUpdate = true;

    // Ribbons
    if (s.riding) {
      // (the ribbon starts again from the other end when the board changes way)
      if (tail !== this.ribbonTail) this.history.length = 0;
      this.ribbonTail = tail;
      const ox = sinH * -1.1 * tail, oz = cosH * -1.1 * tail;
      this.history.unshift([
        s.x + ox - cosH * 0.35, s.y + 0.15, s.z + oz + sinH * 0.35,
        s.x + ox + cosH * 0.35, s.y + 0.15, s.z + oz - sinH * 0.35,
      ]);
      if (this.history.length > RIBBON) this.history.pop();
    } else {
      this.history.length = 0;
    }
    const width = 0.04 + 0.08 * s.speedRatio + (s.boosting ? 0.07 : 0);
    for (let i = 0; i < RIBBON; i++) {
      const h = this.history[i];
      const o = i * 12;
      if (!h || this.history.length < 2 || !moving) {
        for (let k = 0; k < 12; k++) {
          this.rPos[o + k] = k % 3 === 1 ? -1000 : 0;
          this.rCol[o + k] = 0;
        }
        continue;
      }
      const t = i / RIBBON;
      const fade = Math.pow(1 - t, 1.4);
      const core = Math.max(0, (1 - t * 2.5) * (0.35 + s.speedRatio * 0.55));
      const w = width * (1 - t * 0.35);
      this.rPos.set([h[0], h[1] - w, h[2], h[0], h[1] + w, h[2], h[3], h[4] - w, h[5], h[3], h[4] + w, h[5]], o);
      this.tmp.setRGB(Math.min(1, r + core) * fade, Math.min(1, g + core) * fade, Math.min(1, b + core) * fade);
      for (let v = 0; v < 4; v++) {
        this.rCol[o + v * 3] = this.tmp.r;
        this.rCol[o + v * 3 + 1] = this.tmp.g;
        this.rCol[o + v * 3 + 2] = this.tmp.b;
      }
    }
    const rg = this.ribbon.geometry;
    (rg.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (rg.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    this.updateEnergy(s);
    this.supporter?.update(s.riding && Boolean(s.supporterTrail), s.x, s.y, s.z, s.heading, s.speed, s.speedRatio);
  }

  private updateEnergy(s: EffectsState) {
    const e = s.riding ? s.energy ?? 0 : 0;
    if (e <= 0.001) {
      this.eHistory.length = 0;
      this.energy.visible = false;
      return;
    }
    const sinH = Math.sin(s.heading), cosH = Math.cos(s.heading);
    const p = [s.x - sinH * 0.9, s.y + 0.06, s.z - cosH * 0.9, cosH, -sinH];
    const head = this.eHistory[1] ?? this.eHistory[0];
    // A new point every ENERGY_STEP metres; meanwhile the first one follows the board
    if (!head || Math.hypot(p[0] - head[0], p[2] - head[2]) >= ENERGY_STEP || this.eHistory.length < 2) this.eHistory.unshift(p);
    else this.eHistory[0] = p;
    if (this.eHistory.length > ENERGY) this.eHistory.pop();
    const n = this.eHistory.length;
    this.energy.visible = n >= 2;
    const c = s.energyColor ?? this.tmp.setRGB(0.3, 0.6, 1);
    const flicker = 0.85 + Math.sin(s.time * 37) * 0.1 + Math.sin(s.time * 23) * 0.05;
    for (let i = 0; i < ENERGY; i++) {
      const o = i * 9;
      const h = this.eHistory[Math.min(i, n - 1)];
      const t = i / (ENERGY - 1);
      // Wide and bright at the board, thin and faint further back
      const w = (0.1 + 0.22 * e) * (1 - t * 0.75);
      const f = i < n ? e * 0.9 * Math.pow(1 - t, 1.5) * flicker : 0;
      this.ePos[o] = h[0] + h[3] * w;
      this.ePos[o + 1] = h[1];
      this.ePos[o + 2] = h[2] + h[4] * w;
      this.ePos[o + 3] = h[0];
      this.ePos[o + 4] = h[1];
      this.ePos[o + 5] = h[2];
      this.ePos[o + 6] = h[0] - h[3] * w;
      this.ePos[o + 7] = h[1];
      this.ePos[o + 8] = h[2] - h[4] * w;
      // edges dark (invisible when added), the middle lit
      for (const v of [0, 2]) this.eCol[o + v * 3] = this.eCol[o + v * 3 + 1] = this.eCol[o + v * 3 + 2] = 0;
      this.eCol[o + 3] = Math.min(1.5, c.r) * f;
      this.eCol[o + 4] = Math.min(1.5, c.g) * f;
      this.eCol[o + 5] = Math.min(1.5, c.b) * f;
    }
    const g = this.energy.geometry;
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }
}
