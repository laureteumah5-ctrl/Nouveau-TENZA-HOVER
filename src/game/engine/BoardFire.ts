// A board overheating (systems/Hospital): sparks while it scrapes the road, grey smoke rising from it, thicker
// as the fire nears, then flames, an orange light and black smoke while it
// burns. Sprites from small pools (no allocation once made).
import * as THREE from 'three';
import { getGlowTexture } from '../world/textures';

export interface FireView {
  x: number;
  y: number;
  z: number;
  stage: 'smoke' | 'fire';
  /** How far along the stage (0 … 1). */
  k: number;
  /** The board scraping the ground (0 … 1: its speed): sparks behind it. */
  scrape?: number;
  /** Night (0 … 1): the smoke (unlit sprites) darker. */
  night?: number;
}

interface Puff { s: THREE.Sprite; m: THREE.SpriteMaterial; life: number; max: number; vx: number; vy: number; vz: number; size: number }

let smokeTex: THREE.CanvasTexture | null = null;
/** A soft round puff (white, its alpha fading out from the middle). */
function puffTexture(): THREE.CanvasTexture {
  if (smokeTex) return smokeTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  r.addColorStop(0, 'rgba(255,255,255,0.9)');
  r.addColorStop(0.5, 'rgba(255,255,255,0.45)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  smokeTex = new THREE.CanvasTexture(c);
  return smokeTex;
}

export class BoardFireFx {
  readonly group = new THREE.Group();
  private smoke: Puff[] = [];
  private flames: Puff[] = [];
  private light = new THREE.PointLight(0xff7a1a, 0, 14, 2);
  private acc = 0;
  private accF = 0;
  private accS = 0;

  constructor(scene: THREE.Scene) {
    this.group.name = 'board-fire';
    const mk = (n: number, tex: THREE.Texture, blending: THREE.Blending, out: Puff[]) => {
      for (let i = 0; i < n; i++) {
        const m = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending, opacity: 0 });
        const s = new THREE.Sprite(m);
        s.visible = false;
        this.group.add(s);
        out.push({ s, m, life: 0, max: 1, vx: 0, vy: 0, vz: 0, size: 1 });
      }
    };
    mk(46, puffTexture(), THREE.NormalBlending, this.smoke);
    mk(34, getGlowTexture(), THREE.AdditiveBlending, this.flames);
    this.group.add(this.light);
    scene.add(this.group);
  }

  private emit(pool: Puff[], x: number, y: number, z: number, spread: number, vy: number, max: number, size: number, color: number) {
    const p = pool.find((q) => q.life <= 0);
    if (!p) return;
    p.life = p.max = max * (0.75 + Math.random() * 0.5);
    p.vx = (Math.random() - 0.5) * 0.6;
    p.vz = (Math.random() - 0.5) * 0.6;
    p.vy = vy * (0.8 + Math.random() * 0.4);
    p.size = size * (0.8 + Math.random() * 0.4);
    p.s.position.set(x + (Math.random() - 0.5) * spread, y, z + (Math.random() - 0.5) * spread);
    p.m.color.setHex(color);
    p.s.visible = true;
  }

  /** A few sparks there (a car running into something). */
  sparks(x: number, y: number, z: number, n: number) {
    for (let i = 0; i < n; i++) this.emit(this.flames, x, y, z, 0.7, 1 + Math.random() * 2, 0.35, 0.1, Math.random() < 0.5 ? 0xffd070 : 0xff8a20);
  }

  /** Each frame: the board's place and stage (null: nothing burning: what is in the air fades away). */
  update(dt: number, v: FireView | null) {
    if (v) {
      const fire = v.stage === 'fire';
      // smoke: a thin wisp at first, a thick column just before the fire, black while it burns
      const rate = fire ? 26 : 3 + 20 * v.k * v.k;
      this.acc += dt * rate;
      const g0 = fire ? 0x2b : v.k > 0.6 ? 0x5a : 0x9a;
      const g = Math.round(g0 * (1 - 0.45 * (v.night ?? 0)));
      const grey = (g << 16) | (g << 8) | g;
      while (this.acc >= 1) {
        this.acc -= 1;
        this.emit(this.smoke, v.x, v.y + (fire ? 0.9 : 0.25), v.z, fire ? 0.9 : 0.5, fire ? 2.2 : 1.1 + v.k, fire ? 3.2 : 2.4, fire ? 1.6 : 0.6 + v.k * 0.8, grey);
      }
      // (on the ground, no levitation left: sparks where it rubs)
      if (!fire && v.scrape) {
        this.accS += dt * 22 * v.scrape;
        while (this.accS >= 1) {
          this.accS -= 1;
          this.emit(this.flames, v.x, v.y + 0.03, v.z, 0.8, 0.8 + Math.random(), 0.22, 0.07, Math.random() < 0.5 ? 0xffb030 : 0xff7a10);
        }
      }
      if (fire) {
        this.accF += dt * 60;
        while (this.accF >= 1) {
          this.accF -= 1;
          this.emit(this.flames, v.x, v.y + 0.1, v.z, 1.1, 2.6, 0.55, 0.9, Math.random() < 0.5 ? 0xff6a00 : 0xffb020);
        }
        this.light.position.set(v.x, v.y + 1, v.z);
        this.light.intensity = 9 + Math.sin(performance.now() * 0.031) * 2.5 + Math.random() * 2;
      } else this.light.intensity = 0;
    } else {
      this.light.intensity = 0;
      this.acc = this.accF = this.accS = 0;
    }
    const step = (pool: Puff[], grow: number, alpha: number) => {
      for (const p of pool) {
        if (p.life <= 0) continue;
        p.life -= dt;
        if (p.life <= 0) {
          p.s.visible = false;
          continue;
        }
        const a = 1 - p.life / p.max;
        p.s.position.x += p.vx * dt;
        p.s.position.y += p.vy * dt;
        p.s.position.z += p.vz * dt;
        const sz = p.size * (1 + a * grow);
        p.s.scale.set(sz, sz, 1);
        p.m.opacity = alpha * Math.min(1, a * 6) * (1 - a);
      }
    };
    step(this.smoke, 2.6, 0.7);
    step(this.flames, -0.5, 1);
  }

  dispose() {
    this.group.parent?.remove(this.group);
    for (const p of [...this.smoke, ...this.flames]) p.m.dispose();
  }
}
