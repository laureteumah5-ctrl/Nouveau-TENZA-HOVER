// The water nearest to the player (the pond, a pool, a fountain), moved by its
// waves: a sheet of water over the painted one, that boards, legs, drops and rain
// push; what rides on the pond is lifted by it. The rest of the waters stay still
// and painted; on the lighter qualities all of them do. After
// wobble-fx/realistic-water (MIT, © 2026 dxu, docs/licences/wobble-fx.txt).
import * as THREE from 'three';
import { POND, POND_FLAT, pondDepth, pondRadius, shoreOf, WATERS, type WaterBody } from '../../data/waters';
import { WaterSurface } from '../../systems/waterSurface';
import { WATER_BEARS } from '../../systems/Climate';
import type { SnowSpray } from './SnowSpray';

/** Water is awake this near (m from its edge). */
const REACH = 42;
/** The most the drawn surface moves (m), and how far the sheet stands above the painted water. */
const LIMIT = { pond: 0.2, pool: 0.06, fountain: 0.05 } as const;
const RAISE = { pond: 0.05, pool: 0.03, fountain: 0.025 } as const;

export interface Swimmer { x: number; z: number; vx: number; vz: number; /** radius of what touches the water (m) */ r: number; /** how hard it presses (m/s²: a board's cushion) */ weight: number }

export class WaterFx {
  body: WaterBody | null = null;
  /** The parks' fountains carry the season's trees: they do not run. */
  dressed = false;
  /** The ice on every water (0 … 1): from WATER_BEARS on, still, and it carries people. */
  ice = 0;
  get frozen(): boolean {
    return this.ice >= WATER_BEARS;
  }
  /** The light qualities, where the waters are only painted: a sheet of ice over the pond. */
  private sheet: THREE.Mesh | null = null;
  private wasFrozen = false;
  surface: WaterSurface | null = null;
  private mesh: THREE.Mesh | null = null;
  private mat: THREE.MeshStandardMaterial;
  private u = { uShape: { value: new THREE.Vector4() }, uTime: { value: 0 }, uDeep: { value: new THREE.Color(0x07343f) }, uShallow: { value: new THREE.Color(0x2f8f92) }, uCore: { value: 0 }, uKind: { value: 0 }, uIce: { value: 0 } };
  private falling: { x: number; z: number; t: number }[] = [];
  private pour = 0;

  /** `cells`: of the waves along the pond (0: every water stays still). */
  constructor(private scene: THREE.Scene, private cells: number) {
    this.mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.07, metalness: 0, envMapIntensity: 1.25 });
    this.mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.u);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float aFoam;\nvarying float vFoam;\nvarying vec2 vPond;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFoam = aFoam;\n  vPond = position.xz;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
uniform vec4 uShape;
uniform vec3 uDeep, uShallow;
uniform float uTime, uCore, uKind, uIce;
float wHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), f.x), mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
varying float vFoam;
varying vec2 vPond;
float wShore() {
  if (uKind < 0.5) { vec2 q = vec2(vPond.x, vPond.y / uShape.z); return (14.0 + 1.6 * sin(3.0 * atan(q.y, q.x)) - length(q)) * 0.9; }
  if (uKind < 1.5) return min(uShape.x - abs(vPond.x), uShape.y - abs(vPond.y));
  float r = length(vPond);
  return min(uShape.x - r, r - uCore * 0.8);
}
// (the small wind ripples no grid of waves is fine enough for: how they climb along x and z)
vec2 wRipples(vec2 p) {
  vec2 g = vec2(0.0);
  g += vec2(4.7, -3.05) * cos(dot(p, vec2(4.7, -3.05)) + uTime * 3.6) * 0.0035;
  g += vec2(-3.9, -7.1) * cos(dot(p, vec2(-3.9, -7.1)) + uTime * 5.1) * 0.0018;
  g += vec2(11.3, 5.7) * cos(dot(p, vec2(11.3, 5.7)) + uTime * 6.2) * 0.0009;
  g += vec2(-9.2, 15.7) * cos(dot(p, vec2(-9.2, 15.7)) + uTime * 8.3) * 0.0006;
  return g;
}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
  float shore = wShore();
  if (shore < 0.0) discard;
  diffuseColor.rgb = mix(uShallow, uDeep, smoothstep(0.0, uShape.w, shore));
  float foam = clamp(vFoam * 1.3, 0.0, 1.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.93, 0.95), foam * 0.75);
  float wIce = 0.0;
  if (uIce > 0.01) {
    // (it takes from the shore; then a sheet: cracks, frost, the dark water under it)
    wIce = smoothstep(0.0, 0.25, uIce * 1.5 - 0.5 * smoothstep(0.0, uShape.w, shore) - 0.25 * wNoise(vPond * 1.3));
    float a = wNoise(vPond * 0.75 + 11.0) + 0.35 * wNoise(vPond * 3.1) - 0.67, b = wNoise(vPond * 1.6 + 41.0) + 0.3 * wNoise(vPond * 5.7) - 0.65;
    float white = max(max(smoothstep(0.018, 0.0, abs(a)), 0.6 * smoothstep(0.014, 0.0, abs(b))), 0.5 * smoothstep(0.55, 0.85, wNoise(vPond * 2.3 + 5.0)));
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb, vec3(0.42, 0.62, 0.72), 0.62) + white * vec3(0.38, 0.4, 0.41), wIce);
  }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(mix(roughnessFactor, 0.6, foam), 0.13, wIce);')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  vec2 rip = wRipples(vPond) * smoothstep(60.0, 12.0, length(vViewPosition)) * (1.0 - wIce);
  normal = normalize(normal - (viewMatrix * vec4(rip.x, 0.0, rip.y, 0.0)).xyz);`);
    };
    this.mat.customProgramCacheKey = () => 'tzWater';
  }

  setDetail(cells: number) {
    if (cells === this.cells) return;
    this.cells = cells;
    this.sleep();
  }

  private sleep() {
    if (this.mesh) {
      this.scene.remove(this.mesh);
      this.mesh.geometry.dispose();
    }
    this.mesh = null;
    this.body = this.surface = null;
    this.falling = [];
  }

  private wake(b: WaterBody) {
    this.sleep();
    this.body = b;
    const cells = b.kind === 'pond' ? this.cells : Math.max(20, Math.round(this.cells * 0.45));
    const s = this.surface = new WaterSurface({ hx: b.hx, hz: b.hz, depth: b.depth, shore: (x, z) => shoreOf(b, x, z) }, cells, LIMIT[b.kind], RAISE[b.kind] * 0.9);
    const g = new THREE.BufferGeometry(), n = s.nx * s.nz;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), idx: number[] = [];
    for (let j = 0; j < s.nz; j++) {
      for (let i = 0; i < s.nx; i++) {
        const q = j * s.nx + i;
        pos.set([s.xOf(i), 0, s.zOf(j)], q * 3);
        nor[q * 3 + 1] = 1;
        if (i < s.nx - 1 && j < s.nz - 1) idx.push(q, q + s.nx, q + 1, q + 1, q + s.nx, q + s.nx + 1);
      }
    }
    for (const [name, data, k] of [['position', pos, 3], ['normal', nor, 3], ['aFoam', new Float32Array(n), 1]] as const) {
      const a = new THREE.BufferAttribute(data, k);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
    }
    g.setIndex(idx);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Math.hypot(b.hx, b.hz) + 1);
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.position.set(b.x, b.y + RAISE[b.kind], b.z);
    this.mesh.receiveShadow = true;
    this.scene.add(this.mesh);
    this.u.uKind.value = b.kind === 'pond' ? 0 : b.kind === 'pool' ? 1 : 2;
    this.u.uShape.value.set(b.hx, b.hz, 0.8, b.kind === 'pond' ? 4.5 : b.kind === 'pool' ? 0.9 : 0.8);
    this.u.uCore.value = b.core;
    this.u.uDeep.value.set(b.kind === 'pond' ? 0x0a3a40 : b.kind === 'pool' ? 0x0d86a8 : 0x0f6f80);
    this.u.uShallow.value.set(b.kind === 'pond' ? 0x3a7a63 : b.kind === 'pool' ? 0x46c3d6 : 0x2d9aa6);
  }

  /** Height (world) of the pond's surface at a point, waves included; null when there is no water there. */
  level(x: number, z: number): number | null {
    if (pondDepth(x, z) <= 0.02) return null;
    const wave = !this.frozen && this.body === POND && this.surface ? this.surface.sample(x - POND.x, z - POND.z) : 0;
    return POND.y + wave;
  }

  /** Something falls in the water at a world point (`power` 1: a person); false when no water is awake there. */
  splash(x: number, z: number, power: number, radius: number, spray: SnowSpray | null): boolean {
    const b = this.body, s = this.surface;
    if (!b || !s || this.frozen || !s.inside(x - b.x, z - b.z)) return false;
    s.impact(x - b.x, z - b.z, power, radius);
    spray?.drops(30 * power, x, b.y + 0.05, z, 0, 2.6 * Math.min(1.6, 0.6 + power), 0, 1.6 * power, radius, 1.2);
    return true;
  }

  update(dt: number, x: number, z: number, y: number, bodies: Swimmer[], rain: number, spray: SnowSpray | null) {
    let best: WaterBody | null = null, bd = REACH;
    if (this.cells > 0 && Math.abs(y) < 12) {
      for (const b of WATERS) {
        const dx = Math.abs(b.x - x), dz = Math.abs(b.z - z);
        if (dx > 70 || dz > 70 || (this.dressed && b.id.startsWith('park'))) continue;
        // (the one already awake is kept while it is about as near)
        const d = Math.hypot(dx, dz) - Math.max(b.hx, b.hz) - (b === this.body ? 4 : 0);
        if (d < bd) [bd, best] = [d, b];
      }
    }
    this.u.uIce.value = this.ice;
    if (this.frozen !== this.wasFrozen) {
      // (it sets flat)
      this.wasFrozen = this.frozen;
      this.sleep();
    }
    if (best !== this.body) {
      if (best) this.wake(best);
      else this.sleep();
    }
    const b = this.body, s = this.surface;
    if (!b || !s || this.frozen) return;
    this.u.uTime.value = (this.u.uTime.value + dt) % 3600;
    const near = bodies.filter((o) => s.inside(o.x - b.x, o.z - b.z));
    if (b.fall) this.pourFountain(dt, b, spray);
    const area = 4 * b.hx * b.hz;
    const moved = s.step(dt, (ago) => {
      // (where each was then: a slow frame leaves one long wake, not a string of holes)
      for (const o of near) s.moveBody(o.x - o.vx * ago - b.x, o.z - o.vz * ago - b.z, o.r, o.vx, o.vz, o.weight);
      // (a breath of wind, the rain's drops)
      if (Math.random() < 0.05) s.push((Math.random() - 0.5) * 2 * b.hx, (Math.random() - 0.5) * 2 * b.hz, 0.8, (Math.random() - 0.5) * 0.12);
      for (let n = rain * area * 0.02 + Math.random(); n >= 1; n--) s.push((Math.random() - 0.5) * 2 * b.hx, (Math.random() - 0.5) * 2 * b.hz, 0.12, -0.55, 0.04);
    });
    if (moved && this.mesh) this.draw(s);
  }

  /** The water of the upper bowl spills all round it and rings where it lands. */
  private pourFountain(dt: number, b: WaterBody, spray: SnowSpray | null) {
    const f = b.fall!, time = Math.sqrt(f.h / 4.9);
    if (spray) {
      for (this.pour += Math.min(dt, 0.05) * 230; this.pour >= 1; this.pour--) {
        // (in a dozen threads more than a curtain)
        const a = (Math.floor(Math.random() * 16) / 16) * Math.PI * 2 + (Math.random() - 0.5) * 0.12, v = 0.55 + Math.random() * 0.15;
        const c = Math.cos(a), sn = Math.sin(a);
        spray.fall(b.x + c * f.r, b.y + f.h, b.z + sn * f.r, c * v, sn * v, f.h);
        if (Math.random() < 0.35) this.falling.push({ x: c * (f.r + v * time), z: sn * (f.r + v * time), t: time });
      }
    } else for (let i = 0; i < 2; i++) {
      const a = Math.random() * Math.PI * 2;
      this.falling.push({ x: Math.cos(a) * (f.r + 0.35), z: Math.sin(a) * (f.r + 0.35), t: 0 });
    }
    for (const d of this.falling) if ((d.t -= dt) <= 0) this.surface!.push(d.x, d.z, 0.16, -0.5, 0.05);
    this.falling = this.falling.filter((d) => d.t > 0);
  }

  private draw(s: WaterSurface) {
    const g = this.mesh!.geometry;
    const pos = g.getAttribute('position') as THREE.BufferAttribute, nor = g.getAttribute('normal') as THREE.BufferAttribute, foam = g.getAttribute('aFoam') as THREE.BufferAttribute;
    const P = pos.array as Float32Array, N = nor.array as Float32Array, { nx, nz } = s, two = 2 * s.spacing;
    for (let i = nx * nz - 1; i >= 0; i--) P[i * 3 + 1] = s.heightOf(i);
    for (let j = 1; j < nz - 1; j++) {
      for (let i = j * nx + 1, end = (j + 1) * nx - 1; i < end; i++) {
        N[i * 3] = (s.reliefOf(i - 1) - s.reliefOf(i + 1)) / two;
        N[i * 3 + 2] = (s.reliefOf(i - nx) - s.reliefOf(i + nx)) / two;
      }
    }
    (foam.array as Float32Array).set(s.foam);
    pos.needsUpdate = nor.needsUpdate = foam.needsUpdate = true;
  }

  /** The light qualities: the pond's ice is a plain sheet, there only while it is frozen. */
  showSheet(near: boolean) {
    const on = near && this.cells === 0 && this.ice > 0.1;
    if (!on && !this.sheet) return;
    if (!this.sheet) {
      const shape = new THREE.Shape();
      for (let i = 0; i <= 24; i++) {
        const a = (i / 24) * Math.PI * 2, r = pondRadius(a);
        if (i) shape.lineTo(Math.cos(a) * r, -Math.sin(a) * r * POND_FLAT);
        else shape.moveTo(Math.cos(a) * r, -Math.sin(a) * r * POND_FLAT);
      }
      this.sheet = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xbfdcea, roughness: 0.2, transparent: true }));
      this.sheet.position.set(POND.x, POND.y + 0.02, POND.z);
      this.scene.add(this.sheet);
    }
    this.sheet.visible = on;
    (this.sheet.material as THREE.MeshStandardMaterial).opacity = 0.85 * Math.min(1, this.ice);
  }

  dispose() {
    this.sleep();
    if (this.sheet) {
      this.scene.remove(this.sheet);
      this.sheet.geometry.dispose();
      (this.sheet.material as THREE.Material).dispose();
      this.sheet = null;
    }
    this.mat.dispose();
  }
}
