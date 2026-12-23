// The anime speed lines: long thin spikes from the edges of the picture towards
// the point the board runs to, streaming outwards; a ring and a burst of lines
// when a step of speed is reached. Drawn straight on the screen, over the
// scene, as thin triangles: only their own pixels cost anything, so weak
// devices have them too (fewer). They stream and never blink as a whole.
import * as THREE from 'three';
import type { QualityMode } from '../../types';
import { RUSH_COLORS } from './speedColors';

export const LINES: Record<QualityMode, number> = { mobile: 44, light: 64, standard: 110, high: 150, ultra: 190 };
const MAX_LINES = 190;

const LINE_VERT = /* glsl */ `
attribute vec2 seed;
uniform float uTime, uLevel, uBurst, uAspect;
uniform vec2 uCentre;
varying vec2 vUv;
varying float vAlpha, vKind;
float hash(float n) { return fract(sin(n) * 43758.5453); }
void main() {
  float phase = uTime * (1.5 + seed.y * 1.6) + seed.x * 17.0;
  float turn = floor(phase), t = fract(phase);
  float h1 = hash(turn * 7.31 + seed.x * 91.7), h2 = hash(turn * 3.77 + seed.y * 57.1);
  // evenly round the picture, moved a little at each pass
  float a = (seed.x + (h1 - 0.5) * 0.06) * 6.2831853;
  float power = min(1.0, uLevel + uBurst);
  float shown = step(h2, 0.12 + 0.88 * power);
  // from its tip (inside) out past the corners
  float tip = mix(0.95, 0.42, power) + h2 * 0.3 + t * 0.35;
  float r = mix(tip, 2.1, position.y);
  float width = (0.012 + 0.075 * h1 * h1) * (0.5 + 0.9 * power) * position.y;
  vec2 dir = vec2(cos(a), sin(a));
  vec2 side = vec2(-dir.y / uAspect, dir.x);
  gl_Position = vec4(uCentre * (1.0 - position.y * 0.6) + dir * r + side * position.x * width * 2.0, 0.0, 1.0);
  vUv = vec2(position.x, position.y);
  vKind = hash(seed.x * 311.7 + turn);
  vAlpha = shown * sin(t * 3.14159265) * smoothstep(0.0, 0.12, power) * (0.55 + 0.45 * power);
}`;
const LINE_FRAG = /* glsl */ `
uniform vec3 uColor;
varying vec2 vUv;
varying float vAlpha, vKind;
void main() {
  if (vAlpha < 0.01) discard;
  // white ones, ones in the colour of the step, dark ink ones (they show on snow and a bright sky)
  vec3 c = vKind < 0.42 ? vec3(1.0) : vKind < 0.76 ? uColor : vec3(0.03, 0.07, 0.16);
  float ink = vKind < 0.76 ? 1.0 : 0.6;
  gl_FragColor = vec4(c, vAlpha * ink * smoothstep(0.0, 0.16, vUv.y) * (1.0 - abs(vUv.x) * 0.5));
}`;
const RING_VERT = /* glsl */ `
uniform float uRing, uAspect;
uniform vec2 uCentre;
varying float vEdge;
void main() {
  // position: the angle, inside or outside
  float r = 0.15 + uRing * 1.9;
  float w = 0.16 * (1.0 - uRing) + 0.01;
  vec2 dir = vec2(cos(position.x) / uAspect, sin(position.x));
  gl_Position = vec4(uCentre + dir * (r + position.y * w), 0.0, 1.0);
  vEdge = position.y;
}`;
const RING_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uRing;
varying float vEdge;
void main() {
  float a = (1.0 - uRing) * (1.0 - uRing) * smoothstep(0.0, 0.7, vEdge) * (1.0 - smoothstep(0.85, 1.0, vEdge));
  gl_FragColor = vec4(mix(uColor, vec3(1.0), vEdge * 0.6), a * 0.8);
}`;

export class SpeedLines {
  readonly group = new THREE.Group();
  private lines: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private ring: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private level = 0;
  private burstLeft = 0;
  private ringT = 1;
  private color = new THREE.Color(RUSH_COLORS[0]);
  private target = new THREE.Color();
  private shown = new THREE.Color();
  private centre = new THREE.Vector2();
  private v = new THREE.Vector3();

  constructor() {
    this.group.name = 'speed-lines';
    const shared = { uCentre: { value: this.centre }, uAspect: { value: 1.6 }, uColor: { value: new THREE.Vector3(1, 1, 1) } };
    const material = (vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({
      vertexShader, fragmentShader, uniforms: { ...shared, ...uniforms }, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    });
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, -1, 1, 0, 1, 1, 0]), 3));
    const seeds = new Float32Array(MAX_LINES * 2);
    for (let i = 0; i < MAX_LINES; i++) {
      // (golden ratio: any first n of them go evenly round)
      seeds[i * 2] = (i * 0.61803399) % 1;
      seeds[i * 2 + 1] = (i * 0.7548777) % 1;
    }
    g.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 2));
    this.lines = new THREE.Mesh(g, material(LINE_VERT, LINE_FRAG, { uTime: { value: 0 }, uLevel: { value: 0 }, uBurst: { value: 0 } }));
    const N = 72, pos = new Float32Array((N + 1) * 6), idx: number[] = [];
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      pos.set([a, 0, 0, a, 1, 0], i * 6);
      if (i < N) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    rg.setIndex(idx);
    this.ring = new THREE.Mesh(rg, material(RING_VERT, RING_FRAG, { uRing: { value: 1 } }));
    for (const m of [this.ring, this.lines]) {
      m.frustumCulled = false;
      m.renderOrder = 10000;
      m.visible = false;
      this.group.add(m);
    }
  }

  /** A step of speed reached: the ring goes out, the lines burst for a moment. */
  burst() {
    this.burstLeft = 1;
    this.ringT = 0;
  }

  /** `level` 0 … 1 (0: fades out); `tier`: its colour; (dx, dz): where the board goes. */
  update(dt: number, level: number, tier: number, dx: number, dz: number, camera: THREE.PerspectiveCamera, quality: QualityMode) {
    this.level += (level - this.level) * (1 - Math.exp(-dt * (level > this.level ? 5 : 3.5)));
    if (level === 0 && this.level < 0.01) this.level = 0;
    this.burstLeft = Math.max(0, this.burstLeft - dt / 0.7);
    this.ringT = Math.min(1, this.ringT + dt / 0.55);
    this.lines.visible = this.level > 0.01 || this.burstLeft > 0;
    this.ring.visible = this.ringT < 1;
    if (!this.lines.visible && !this.ring.visible) return;

    // the point run to, on the screen (the middle when it is behind the camera: looking back)
    camera.updateMatrixWorld();
    this.v.set(camera.position.x + dx * 500, camera.position.y, camera.position.z + dz * 500).applyMatrix4(camera.matrixWorldInverse);
    let x = 0, y = 0;
    if (this.v.z < -1) {
      this.v.applyMatrix4(camera.projectionMatrix);
      x = Math.max(-0.45, Math.min(0.45, this.v.x));
      y = Math.max(-0.3, Math.min(0.3, this.v.y));
    }
    const k = 1 - Math.exp(-dt * 6);
    this.centre.x += (x - this.centre.x) * k;
    this.centre.y += (y - this.centre.y) * k;

    this.target.setHex(RUSH_COLORS[Math.max(0, Math.min(RUSH_COLORS.length - 1, tier))]);
    this.color.lerp(this.target, 1 - Math.exp(-dt * 4));
    const u = this.lines.material.uniforms;
    // (written to the screen as they are: sRGB)
    this.shown.copy(this.color).convertLinearToSRGB();
    (u.uColor.value as THREE.Vector3).set(this.shown.r, this.shown.g, this.shown.b);
    u.uAspect.value = camera.aspect;
    // (wrapped: the shader's numbers stay small)
    u.uTime.value = (u.uTime.value + dt * (0.8 + this.level * 0.7)) % 1000;
    u.uLevel.value = this.level;
    u.uBurst.value = this.burstLeft * this.burstLeft * 0.8;
    this.ring.material.uniforms.uRing.value = this.ringT;
    this.lines.geometry.instanceCount = LINES[quality] ?? LINES.standard;
  }

  /** What is drawn (tests). */
  get state() {
    return { level: Math.round(this.level * 100) / 100, lines: this.lines.visible ? this.lines.geometry.instanceCount : 0, ring: this.ring.visible, centre: [this.centre.x, this.centre.y] };
  }

  dispose() {
    for (const m of [this.lines, this.ring]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}
