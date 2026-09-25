// Hoverboard visual effects (from the original: particle trail + dual neon
// ribbon), now driven by speed, boost, drive mode, thruster glow, weather,
// battery state and landings. All buffers are pre-allocated.
import * as THREE from 'three';
import { getGlowTexture } from '../world/textures';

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
}

const RIBBON = 26;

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
  private rPos: Float32Array;
  private rCol: Float32Array;
  private history: number[][] = [];
  private tmp = new THREE.Color();

  constructor(scene: THREE.Scene, count: number) {
    this.count = count;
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
    const moving = s.riding && (s.speed > 0.4 || s.boosting);

    // Emit trail particles from both rear thrusters
    if (moving) {
      const n = Math.min(10, Math.floor(3 + s.speedRatio * 5 + (s.boosting ? 3 : 0)));
      for (let k = 0; k < n; k++) {
        const i = this.next;
        this.next = (this.next + 1) % this.count;
        const side = k % 2 === 0 ? -0.35 : 0.35;
        const ox = sinH * -1.1 + cosH * side;
        const oz = cosH * -1.1 - sinH * side;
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
      if (s.wet > 0.3 && s.speed > 4) {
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
      const ox = sinH * -1.1, oz = cosH * -1.1;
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
  }
}
