// What falls from the sky, drawn by the graphics card: the rain (streaks
// slanted by the wind), its rings on the ground, the snowflakes, and the
// lightning bolts. Each drop has a fixed place in a box that repeats round
// the camera; the card moves them all from a few shared numbers, so there can
// be thousands of them at no cost to the game's own work.
import * as THREE from 'three';

/** The most of each that any quality draws (ultra). */
export const MAX_RAIN = 12000;
export const MAX_RINGS = 900;
export const MAX_SNOW = 9000;

const rnd = (n: number) => {
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = Math.random();
  return a;
};

/** A slow, smooth wander between 0 and 1 (the same for everyone at the same `t`). */
export function wander(t: number, seed = 0): number {
  const h = (i: number) => {
    const s = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const i = Math.floor(t), f = t - i, k = f * f * (3 - 2 * f);
  return h(i) * (1 - k) + h(i + 1) * k;
}

/** Points of a lightning bolt from (0, `top`) down to the ground, side to side; its branches start on it. */
export function boltPath(top: number, rand: () => number = Math.random): { main: [number, number][]; branches: [number, number][][] } {
  const steps = 14, main: [number, number][] = [[0, top]];
  let x = 0;
  for (let i = 1; i <= steps; i++) {
    x += (rand() - 0.5) * (top / steps) * 1.5;
    main.push([x, top * (1 - i / steps)]);
  }
  const branches: [number, number][][] = [];
  for (let i = 3; i < steps - 3; i++) {
    if (rand() > 0.42) continue;
    const side = rand() < 0.5 ? -1 : 1, b: [number, number][] = [main[i]];
    let [bx, by] = main[i];
    for (let k = 0, n = 2 + Math.floor(rand() * 4); k < n; k++) {
      bx += side * (4 + rand() * (top / steps));
      by = Math.max(0, by - (top / steps) * (0.4 + rand() * 0.7));
      b.push([bx, by]);
    }
    branches.push(b);
  }
  return { main, branches };
}

const END = '#include <tonemapping_fragment>\n#include <colorspace_fragment>';

export class WeatherFx {
  private rain: THREE.Mesh;
  private rings: THREE.Mesh;
  private snow: THREE.Points;
  private bolt: THREE.Mesh;
  private rainMat: THREE.ShaderMaterial;
  private ringMat: THREE.ShaderMaterial;
  private snowMat: THREE.ShaderMaterial;
  private boltMat: THREE.MeshBasicMaterial;
  private rainCount = 0;
  private ringCount = 0;
  private snowCount = 0;
  private size = new THREE.Vector2();
  private c = new THREE.Color();

  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer) {
    const v3 = () => ({ value: new THREE.Vector3() });
    // --- rain: a thin upright quad per drop, along the way it falls ---
    const rg = new THREE.InstancedBufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    rg.setIndex([0, 1, 2, 0, 2, 3]);
    rg.setAttribute('aSeed', new THREE.InstancedBufferAttribute(rnd(MAX_RAIN * 4), 4));
    this.rainMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
      uniforms: { uOff: v3(), uVel: v3(), uPx: { value: 0.001 }, uGround: { value: 0 }, uDry: { value: 0 }, uColor: { value: new THREE.Color() }, uOpacity: { value: 0.5 } },
      vertexShader: /* glsl */ `
attribute vec4 aSeed;
uniform vec3 uOff, uVel;
uniform float uPx, uGround, uDry;
varying float vA, vSide;
const vec3 B = vec3(46.0, 26.0, 46.0);
void main() {
  float w = 0.85 + 0.3 * aSeed.w;
  vec3 rel = mod(aSeed.xyz * B + uOff * w - cameraPosition, B) - B * vec3(0.5, 0.35, 0.5);
  vec3 head = cameraPosition + rel, tail = head - uVel * w * (0.026 + 0.016 * aSeed.w);
  vec3 a = (viewMatrix * vec4(head, 1.0)).xyz, b = (viewMatrix * vec4(tail, 1.0)).xyz;
  vec2 d = b.xy / -b.z - a.xy / -a.z;
  vec2 n = normalize(vec2(-d.y, d.x) + 1e-5);
  vec3 p = mix(a, b, position.y);
  float dist = length(rel);
  p.xy += n * position.x * max(0.0045, -p.z * uPx * 0.75);
  // (near drops are big and few: thinner to the eye than a wall of them)
  vA = smoothstep(23.0, 12.0, dist) * smoothstep(0.7, 2.2, dist) * step(uGround, tail.y) * step(uDry, length(rel.xz)) * (0.5 + 0.5 * aSeed.w) * (1.0 - 0.65 * position.y);
  if (a.z > -0.4 || b.z > -0.4 || vA <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vSide = position.x;
  gl_Position = projectionMatrix * vec4(p, 1.0);
}`,
      fragmentShader: /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying float vA, vSide;
void main() {
  gl_FragColor = vec4(uColor, vA * uOpacity * (1.0 - vSide * vSide * 0.6));
  ${END}
}`,
    });
    this.rain = new THREE.Mesh(rg, this.rainMat);

    // --- the rings the drops make on the ground ---
    const pg = new THREE.InstancedBufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1]), 3));
    pg.setIndex([0, 2, 1, 0, 3, 2]);
    pg.setAttribute('aSeed', new THREE.InstancedBufferAttribute(rnd(MAX_RINGS * 4), 4));
    this.ringMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      uniforms: { uTime: { value: 0 }, uGround: { value: 0 }, uDry: { value: 0 }, uColor: { value: new THREE.Color() }, uOpacity: { value: 0.5 } },
      vertexShader: /* glsl */ `
attribute vec4 aSeed;
uniform float uTime, uGround, uDry;
varying vec2 vUv2;
varying float vT, vA;
float h1(float n) { return fract(sin(n) * 43758.5453); }
void main() {
  float t = uTime * (1.8 + aSeed.w) + aSeed.z * 7.0, turn = floor(t);
  vT = t - turn;
  vec2 at = vec2(h1(aSeed.x * 91.7 + mod(turn, 97.0) * 1.37), h1(aSeed.y * 57.3 + mod(turn, 89.0) * 2.11)) * 44.0;
  vec2 rel = mod(at - cameraPosition.xz, 44.0) - 22.0;
  float dist = length(rel);
  vA = (1.0 - vT) * smoothstep(22.0, 9.0, dist) * step(uDry, dist);
  vUv2 = position.xz;
  vec3 p = vec3(cameraPosition.x + rel.x, uGround + 0.035, cameraPosition.z + rel.y) + position * (0.06 + 0.13 * aSeed.w) * (0.25 + vT);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
      fragmentShader: /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv2;
varying float vT, vA;
void main() {
  float r = length(vUv2);
  float ring = smoothstep(0.62, 0.82, r) * smoothstep(1.0, 0.86, r) + smoothstep(0.35, 0.0, r) * (1.0 - smoothstep(0.0, 0.35, vT));
  gl_FragColor = vec4(uColor, ring * vA * uOpacity);
  if (gl_FragColor.a < 0.01) discard;
  ${END}
}`,
    });
    this.rings = new THREE.Mesh(pg, this.ringMat);

    // --- snowflakes ---
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_SNOW * 3), 3));
    sg.setAttribute('aSeed', new THREE.BufferAttribute(rnd(MAX_SNOW * 4), 4));
    this.snowMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false,
      uniforms: { uOff: v3(), uTime: { value: 0 }, uScale: { value: 500 }, uSize: { value: 0.1 }, uGround: { value: 0 }, uDry: { value: 0 }, uColor: { value: new THREE.Color() }, uOpacity: { value: 0.8 } },
      vertexShader: /* glsl */ `
attribute vec4 aSeed;
uniform vec3 uOff;
uniform float uTime, uScale, uSize, uGround, uDry;
varying float vA;
const vec3 B = vec3(42.0, 22.0, 42.0);
void main() {
  float w = 0.75 + 0.5 * aSeed.w;
  vec3 sway = vec3(sin(uTime * 0.9 + aSeed.x * 40.0), 0.0, cos(uTime * 0.7 + aSeed.z * 40.0)) * 0.5;
  vec3 rel = mod(aSeed.xyz * B + uOff * w + sway - cameraPosition, B) - B * vec3(0.5, 0.4, 0.5);
  float dist = length(rel);
  vec4 p = viewMatrix * vec4(cameraPosition + rel, 1.0);
  vA = smoothstep(21.0, 12.0, dist) * smoothstep(0.5, 1.6, dist) * step(uGround, cameraPosition.y + rel.y) * step(uDry, length(rel.xz));
  gl_Position = projectionMatrix * p;
  gl_PointSize = max(1.5, uSize * (0.6 + 0.9 * aSeed.y) * uScale / max(0.3, -p.z));
}`,
      fragmentShader: /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying float vA;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = smoothstep(1.0, 0.25, r) * vA * uOpacity;
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor, a);
  ${END}
}`,
    });
    this.snow = new THREE.Points(sg, this.snowMat);

    // --- lightning ---
    this.boltMat = new THREE.MeshBasicMaterial({ color: 0xdfe6ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide, toneMapped: false });
    this.bolt = new THREE.Mesh(new THREE.BufferGeometry(), this.boltMat);
    this.bolt.name = 'lightning';

    for (const m of [this.rain, this.rings, this.snow, this.bolt]) {
      m.frustumCulled = false;
      m.visible = false;
      m.renderOrder = 5;
      scene.add(m);
    }
  }

  /** How many of each the quality draws. */
  setCounts(rain: number, rings: number, snow: number) {
    this.rainCount = Math.min(MAX_RAIN, rain);
    this.ringCount = Math.min(MAX_RINGS, rings);
    this.snowCount = Math.min(MAX_SNOW, snow);
  }

  /**
   * Each frame. `rain`, `snow`: how hard they fall (0 … 1); `wind` (m/s, x and
   * z); `ground`: its height under the rider; `dry`: nothing falls this near
   * the camera (m: under a roof); `light`: how bright the air is (0 … 1).
   */
  update(dt: number, time: number, camera: THREE.Camera, s: { rain: number; snow: number; blizzard: number; windX: number; windZ: number; ground: number; dry: number; light: number }) {
    const persp = camera as THREE.PerspectiveCamera;
    this.renderer.getDrawingBufferSize(this.size);
    const scale = (this.size.y / 2) * persp.projectionMatrix.elements[5];
    const wet = s.rain > 0.03;
    this.rain.visible = wet && this.rainCount > 0;
    this.rings.visible = wet && this.ringCount > 0;
    if (wet) {
      const u = this.rainMat.uniforms, fall = 21 + 7 * s.rain;
      const off = u.uOff.value as THREE.Vector3;
      off.x += s.windX * dt;
      off.y -= fall * dt;
      off.z += s.windZ * dt;
      u.uVel.value.set(s.windX, -fall, s.windZ);
      u.uPx.value = 1 / scale;
      u.uGround.value = s.ground;
      u.uDry.value = s.dry;
      this.c.setRGB(0.62, 0.72, 0.86).multiplyScalar(0.28 + 0.72 * s.light);
      u.uColor.value.copy(this.c);
      u.uOpacity.value = 0.42 + 0.33 * s.rain;
      (this.rain.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.ceil(this.rainCount * Math.min(1, s.rain));
      const r = this.ringMat.uniforms;
      r.uTime.value = time % 4000;
      r.uGround.value = s.ground;
      r.uDry.value = s.dry;
      r.uColor.value.copy(this.c);
      r.uOpacity.value = 0.55;
      (this.rings.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.ceil(this.ringCount * Math.min(1, s.rain));
    }
    this.snow.visible = s.snow > 0.03 && this.snowCount > 0;
    if (this.snow.visible) {
      const u = this.snowMat.uniforms, off = u.uOff.value as THREE.Vector3;
      off.x += s.windX * dt;
      off.y -= (1.7 + 2.4 * s.blizzard) * dt;
      off.z += s.windZ * dt;
      u.uTime.value = time % 4000;
      u.uScale.value = scale;
      u.uSize.value = 0.07 + 0.03 * s.blizzard;
      u.uGround.value = s.ground;
      u.uDry.value = s.dry;
      u.uColor.value.setRGB(0.92, 0.95, 1).multiplyScalar(0.35 + 0.65 * s.light);
      u.uOpacity.value = 0.75 + 0.15 * s.blizzard;
      this.snow.geometry.setDrawRange(0, Math.ceil(this.snowCount * Math.min(1, s.snow) * (0.55 + 0.45 * s.blizzard)));
    }
  }

  /** A bolt from the clouds to the ground at (x, z), seen from the camera. */
  strike(x: number, z: number, top: number, camera: THREE.Vector3) {
    const { main, branches } = boltPath(top);
    const dx = x - camera.x, dz = z - camera.z, d = Math.hypot(dx, dz) || 1;
    const sx = -dz / d, sz = dx / d; // across the view
    const pos: number[] = [];
    const ribbon = (pts: [number, number][], w0: number, w1: number) => {
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
        const wa = w0 + ((w1 - w0) * i) / (pts.length - 1), wb = w0 + ((w1 - w0) * (i + 1)) / (pts.length - 1);
        const P = (s: number, y: number) => [x + sx * s, y, z + sz * s];
        pos.push(...P(ax - wa, ay), ...P(ax + wa, ay), ...P(bx + wb, by), ...P(ax - wa, ay), ...P(bx + wb, by), ...P(bx - wb, by));
      }
    };
    const w = 0.5 + d / 420;
    ribbon(main, w, w * 0.6);
    for (const b of branches) ribbon(b, w * 0.5, w * 0.12);
    this.bolt.geometry.dispose();
    this.bolt.geometry = new THREE.BufferGeometry();
    this.bolt.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  }
  /** How bright the bolt is now (0: gone). */
  setBolt(k: number) {
    this.boltMat.opacity = Math.min(1, k);
    this.bolt.visible = k > 0.02;
  }

  dispose() {
    for (const m of [this.rain, this.rings, this.snow, this.bolt]) {
      this.scene.remove(m);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  }
}
