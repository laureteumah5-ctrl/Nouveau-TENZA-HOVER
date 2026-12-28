// Powder snow and water thrown in the air: each grain or drop is born with a
// speed, and the graphics card works out where it is now (a grain is soon stopped
// by the air, then sinks slowly and sails with the wind; a drop falls straight).
// Adapted from the flight of wobble-fx/snow `Powder` (MIT, © 2026 dxu,
// docs/licences/wobble-fx.txt).
import * as THREE from 'three';

const enum Kind { Powder = 0, Puff = 1, Drop = 2, Drift = 3 }

export class SnowSpray {
  readonly points: THREE.Points;
  private start: Float32Array;
  private push: Float32Array;
  private look: Float32Array;
  private next = 0;
  private clock = 0;
  private until = 0;
  private from = -1;
  private wrapped = false;
  private mat: THREE.ShaderMaterial;
  private size = new THREE.Vector2();

  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer, readonly most: number) {
    this.start = new Float32Array(most * 4).fill(-100);
    this.push = new Float32Array(most * 4);
    this.look = new Float32Array(most * 3);
    const g = new THREE.BufferGeometry();
    const add = (name: string, data: Float32Array, n: number) => {
      const a = new THREE.BufferAttribute(data, n);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
    };
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(most * 3), 3));
    add('aStart', this.start, 4);
    add('aPush', this.push, 4);
    add('aLook', this.look, 3);
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false,
      uniforms: { uClock: { value: 0 }, uScale: { value: 500 }, uWind: { value: new THREE.Vector2() }, uLight: { value: new THREE.Color(1, 1, 1) } },
      vertexShader: /* glsl */ `
attribute vec4 aStart, aPush;
attribute vec3 aLook; // size, kind, luck
uniform float uClock, uScale;
uniform vec2 uWind;
varying float vA, vKind;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  gl_PointSize = 1.0;
  float age = uClock - aStart.w, life = aPush.w, luck = aLook.z;
  if (age <= 0.0 || age > life) return;
  bool drop = aLook.y > 1.5 && aLook.y < 2.5;
  vec3 p;
  float size = aLook.x;
  if (drop) p = aStart.xyz + aPush.xyz * age - vec3(0.0, 4.9 * age * age, 0.0);
  else {
    // (how long the air takes to stop it: the heavy ones fly further and fall faster)
    float heavy = 0.16 + 0.4 * luck * luck, slowed = heavy * (1.0 - exp(-age / heavy));
    p = aStart.xyz + aPush.xyz * slowed;
    p.y -= (0.22 + 1.5 * heavy) * (age - slowed) * (aLook.y > 2.5 ? 0.15 : 1.0);
    p.xz += uWind * (0.95 - 0.9 * heavy) * (age - slowed);
    p += 0.09 * vec3(sin(age * 2.3 + luck * 40.0), 0.6 * sin(age * 3.1 + luck * 17.0), cos(age * 2.7 + luck * 29.0)) * min(1.0, age);
    if (aLook.y > 0.5 && aLook.y < 1.5) size *= 1.0 + 2.6 * (1.0 - exp(-age * 2.2));
  }
  // (snow settles where it was thrown from; a drop lives until it lands)
  if (!drop && p.y < aStart.y - 0.35) return;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  if (mv.z > -0.25) return;
  float px = size * uScale / -mv.z;
  vKind = aLook.y;
  float t = age / life;
  vA = smoothstep(1.0, 0.5, t) * smoothstep(0.0, 0.04, age) * min(1.0, px / 1.4) * smoothstep(0.25, 1.4, -mv.z);
  if (vKind > 0.5 && vKind < 1.5) vA *= 0.34 * (1.0 - t);
  else if (vKind > 2.5) vA *= 0.5 * smoothstep(0.0, 0.2, t);
  else vA *= 0.85;
  gl_PointSize = clamp(px, 1.4, 260.0);
  gl_Position = projectionMatrix * mv;
  if (vKind > 0.5 && vKind < 1.5) {
    // (a cloud is round: the ground must not cut its picture in a straight line)
    vec4 front = projectionMatrix * vec4(mv.xy, min(mv.z + size * 1.1, -0.2), 1.0);
    gl_Position.z = front.z / front.w * gl_Position.w;
  }
}`,
      fragmentShader: /* glsl */ `
uniform vec3 uLight;
varying float vA, vKind;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float d = dot(q, q);
  if (d > 1.0 || vA <= 0.004) discard;
  bool puff = vKind > 0.5 && vKind < 1.5, drop = vKind > 1.5 && vKind < 2.5;
  float soft = puff ? (1.0 - d) * (1.0 - d) : 1.0 - d * d;
  // (a drop: dark in its middle, bright on its rim and at one spot)
  vec3 c = drop ? mix(vec3(0.55, 0.7, 0.78), vec3(1.0), smoothstep(0.25, 0.9, d) * 0.6 + smoothstep(0.3, 0.0, length(q - vec2(-0.35, -0.4)))) : vec3(1.22, 1.26, 1.32);
  gl_FragColor = vec4(c * uLight, vA * soft);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    this.points.visible = false;
    scene.add(this.points);
  }

  private add(kind: Kind, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number) {
    const i = this.next;
    if (this.from < 0) this.from = i;
    this.next = (i + 1) % this.most;
    if (this.next === 0) this.wrapped = true;
    this.start.set([x, y, z, this.clock + Math.random() * 0.012], i * 4);
    this.push.set([vx, vy, vz, life], i * 4);
    this.look.set([size, kind, Math.random()], i * 3);
    this.until = Math.max(this.until, this.clock + life + 0.1);
  }

  /** Powder: `n` grains (one in five a soft puff) from round a point, thrown along (vx, vy, vz) and scattered. */
  powder(n: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, spread: number, wide = 0.25) {
    for (let i = this.rounded(n); i > 0; i--) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()), s = spread * (0.3 + Math.random());
      const puff = Math.random() < 0.26;
      this.add(puff ? Kind.Puff : Kind.Powder, x + Math.cos(a) * r * wide, y + Math.random() * 0.05, z + Math.sin(a) * r * wide,
        vx * (0.5 + Math.random() * 0.8) + Math.cos(a) * s, vy * (0.35 + Math.random()) + Math.random() * spread * 0.4, vz * (0.5 + Math.random() * 0.8) + Math.sin(a) * s,
        puff ? 0.18 + Math.random() * 0.26 : 0.014 + 0.03 * Math.random() ** 3, puff ? 0.8 + Math.random() * 0.9 : 0.7 + Math.random() * 1.3);
    }
  }

  /** Water: `n` drops thrown up from round a point. */
  drops(n: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, spread: number, wide = 0.2, size = 1) {
    for (let i = this.rounded(n); i > 0; i--) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()), up = Math.max(0.1, vy * (0.4 + Math.random() * 0.8));
      this.add(Kind.Drop, x + Math.cos(a) * r * wide, y, z + Math.sin(a) * r * wide, vx * (0.4 + Math.random()) + Math.cos(a) * spread * Math.random(), up, vz * (0.4 + Math.random()) + Math.sin(a) * spread * Math.random(),
        (0.014 + 0.03 * Math.random() ** 2) * size, up / 4.9 + 0.06);
    }
  }

  /** One drop falling (a fountain): from a height, for the time it takes. */
  fall(x: number, y: number, z: number, vx: number, vz: number, height: number) {
    this.add(Kind.Drop, x, y, z, vx, 0, vz, 0.02 + Math.random() * 0.022, Math.sqrt(height / 4.9));
  }

  /** Snow blown low over the ground by the wind. */
  drift(n: number, x: number, y: number, z: number, reach: number) {
    for (let i = this.rounded(n); i > 0; i--) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * reach;
      this.add(Kind.Drift, x + Math.cos(a) * r, y + 0.04 + Math.random() * Math.random() * 0.5, z + Math.sin(a) * r, 0, 0, 0, 0.014 + Math.random() * 0.02, 1.2 + Math.random() * 1.4);
    }
  }

  private rounded(n: number) {
    return Math.min(140, Math.floor(n) + (Math.random() < n % 1 ? 1 : 0));
  }

  update(dt: number, camera: THREE.PerspectiveCamera, windX: number, windZ: number, light: number) {
    this.clock += dt;
    const busy = this.clock < this.until;
    this.points.visible = busy;
    if (!busy) {
      // (nothing in the air: the clock starts again, it stays precise)
      if (this.clock > 600) {
        this.clock = this.until = 0;
        this.start.fill(-100);
        this.push.fill(0);
        this.from = 0;
        this.wrapped = true;
      } else return;
    }
    const u = this.mat.uniforms;
    u.uClock.value = this.clock;
    this.renderer.getDrawingBufferSize(this.size);
    u.uScale.value = this.size.y / (2 * Math.tan((camera.fov * Math.PI) / 360));
    u.uWind.value.set(windX, windZ);
    u.uLight.value.setRGB(0.92, 0.95, 1).multiplyScalar(0.12 + 0.88 * light);
    if (this.from >= 0) {
      // (only the grains just born go to the card)
      for (const [name, n] of [['aStart', 4], ['aPush', 4], ['aLook', 3]] as const) {
        const a = this.points.geometry.getAttribute(name) as THREE.BufferAttribute;
        if (this.wrapped) a.addUpdateRange(0, this.most * n);
        else a.addUpdateRange(this.from * n, (this.next - this.from) * n);
        a.needsUpdate = true;
      }
      this.from = -1;
      this.wrapped = false;
    }
  }

  dispose() {
    this.scene.remove(this.points);
    this.points.geometry.dispose();
    this.mat.dispose();
  }
}
