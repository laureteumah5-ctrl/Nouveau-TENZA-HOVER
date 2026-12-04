// Golden fireworks round the rider (TENZA NEW YEAR 2027, "Golden Fireworks"):
// a few rockets go up round the board, burst into golden, champagne and blue
// sparks that fall and fade, and little golden stars twinkle round the board.
// One Points mesh (additive), rebuilt each frame while a show is on.
import * as THREE from 'three';

const MAX = 900;
const GOLD = [new THREE.Color(1, 0.78, 0.3), new THREE.Color(1, 0.9, 0.62), new THREE.Color(0.25, 0.6, 1), new THREE.Color(1, 0.62, 0.18)];

interface Spark { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; age: number; c: THREE.Color; rocket?: { burstAt: number; done: boolean } }

/** A little round glow for the sparks. */
function dotTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.35, 'rgba(255,255,255,0.7)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 32, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Fireworks {
  readonly points: THREE.Points;
  private pos = new Float32Array(MAX * 3);
  private col = new Float32Array(MAX * 3);
  private sparks: Spark[] = [];
  private pending: { at: number; x: number; y: number; z: number }[] = [];
  private time = 0;
  private light: THREE.PointLight;

  constructor(scene: THREE.Scene) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setDrawRange(0, 0);
    const m = new THREE.PointsMaterial({
      size: 0.6, map: dotTexture() ?? undefined, vertexColors: true, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false, sizeAttenuation: true,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.visible = false;
    scene.add(this.points);
    this.light = new THREE.PointLight(0xffc24a, 0, 30, 1.6);
    scene.add(this.light);
  }

  /** Is a show going on? */
  get active(): boolean {
    return this.sparks.length > 0 || this.pending.length > 0;
  }

  /** A show round (x, y, z): rockets one after the other round the board, stars round it. */
  celebrate(x: number, y: number, z: number) {
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + Math.random() * 0.4;
      const r = 2.5 + Math.random() * 2;
      this.pending.push({ at: this.time + i * 0.32 + Math.random() * 0.1, x: x + Math.cos(a) * r, y, z: z + Math.sin(a) * r });
    }
    // little golden stars twinkling round the board at once
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * Math.PI * 2, r = 0.6 + Math.random() * 1.6;
      this.sparks.push({
        x: x + Math.cos(a) * r, y: y + 0.2 + Math.random() * 1.6, z: z + Math.sin(a) * r,
        vx: 0, vy: 0.3 + Math.random() * 0.5, vz: 0, life: 1.2 + Math.random() * 1.6, age: 0, c: GOLD[i % 2],
      });
    }
  }

  update(dt: number) {
    this.time += dt;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      if (this.time < p.at) continue;
      this.pending.splice(i, 1);
      // a rocket: up 7 to 11 m, a golden tail
      this.sparks.push({ x: p.x, y: p.y + 0.3, z: p.z, vx: (Math.random() - 0.5) * 1.2, vy: 12 + Math.random() * 3, vz: (Math.random() - 0.5) * 1.2, life: 2, age: 0, c: GOLD[1], rocket: { burstAt: 0.7 + Math.random() * 0.25, done: false } });
    }
    let flash = 0;
    const out: Spark[] = [];
    for (const s of this.sparks) {
      s.age += dt;
      if (s.rocket && !s.rocket.done && s.age >= s.rocket.burstAt) {
        // the burst: a sphere of sparks, golden, champagne and a little blue
        s.rocket.done = true;
        flash = 1;
        const tint = Math.random() < 0.35 ? GOLD[2] : GOLD[0];
        for (let k = 0; k < 90 && this.sparks.length + out.length < MAX; k++) {
          const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, sp = 5 + Math.random() * 3;
          const q = Math.sqrt(1 - u * u);
          out.push({ x: s.x, y: s.y, z: s.z, vx: q * Math.cos(th) * sp, vy: u * sp + 1, vz: q * Math.sin(th) * sp, life: 1.3 + Math.random() * 0.8, age: 0, c: k % 4 === 0 ? GOLD[1] : tint });
        }
        continue;
      }
      if (s.age >= s.life) continue;
      // falling, slowed by the air
      const drag = s.rocket ? 1 : Math.exp(-dt * 1.6);
      s.vx *= drag;
      s.vz *= drag;
      s.vy = s.vy * drag - (s.rocket ? 6 : 3.2) * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      out.push(s);
    }
    this.sparks = out;
    const n = Math.min(MAX, this.sparks.length);
    for (let i = 0; i < n; i++) {
      const s = this.sparks[i];
      const fade = Math.max(0, 1 - s.age / s.life);
      // (they twinkle as they fade)
      const k = fade * (0.75 + 0.25 * Math.sin(s.age * 40 + i));
      this.pos[i * 3] = s.x;
      this.pos[i * 3 + 1] = s.y;
      this.pos[i * 3 + 2] = s.z;
      this.col[i * 3] = s.c.r * k;
      this.col[i * 3 + 1] = s.c.g * k;
      this.col[i * 3 + 2] = s.c.b * k;
    }
    const g = this.points.geometry;
    g.setDrawRange(0, n);
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    this.points.visible = n > 0;
    // a golden flash on the ground at each burst
    if (n > 0) {
      const c = this.sparks.find((s) => s.rocket) ?? this.sparks[0];
      this.light.position.set(c.x, c.y, c.z);
    }
    this.light.intensity = Math.max(flash * 40, this.light.intensity * Math.exp(-dt * 5));
  }
}
