// What the ground remembers round the player, kept by the graphics card in maps
// seen from above that follow the player:
// - the tracks in the snow: trenches pressed by the boards, the tyres and the
//   boots, the snow piled up on their edges, walls that slump, falling snow and
//   wind that fill them again;
// - the ripples of the puddles (GroundRipples), pushed by whatever rolls through.
// The snow layer (SnowLayer) reads them: thinner snow, relief, shade.
// Adapted from wobble-fx/snow `Tracks` and wobble-fx/realistic-water `wave-grid`
// (MIT, © 2026 dxu, docs/licences/wobble-fx.txt).
import * as THREE from 'three';
import { groundMaps } from './SnowLayer';

/** Most shapes pressed in one frame. */
const MOST = 96;
const NOISE = /* glsl */ `
float tH(vec2 p) { p = mod(p, 289.0); return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float tN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(tH(i), tH(i + vec2(1, 0)), f.x), mix(tH(i + vec2(0, 1)), tH(i + vec2(1, 1)), f.x), f.y) * 2.0 - 1.0; }`;

const STAMP_VERTEX = /* glsl */ `
attribute vec4 aWay, aHow;
uniform vec3 uWin;
varying vec2 vP;
varying vec4 vWay, vHow;
void main() {
  bool boot = aHow.w > 0.5;
  vec2 far = boot ? aWay.xy : aWay.zw;
  float reach = boot ? 0.34 : aHow.x * 2.6 + 0.12;
  vP = mix(min(aWay.xy, far) - reach, max(aWay.xy, far) + reach, position.xy * 0.5 + 0.5);
  vWay = aWay;
  vHow = aHow;
  gl_Position = vec4((vP - uWin.xy) * uWin.z * 2.0, 0.0, 1.0);
}`;

const SHAPE = /* glsl */ `
varying vec2 vP;
varying vec4 vWay, vHow;
${NOISE}
// How far a boot sole reaches: below zero is inside it.
float sole(vec2 q) {
  float toe = length(vec2(q.x - 0.006 * (1.0 - q.y * 6.0), max(0.0, abs(q.y - 0.062) - 0.045))) - 0.054;
  float heel = length(vec2(q.x, max(0.0, abs(q.y + 0.098) - 0.018))) - 0.042;
  float arch = max(abs(q.x) - 0.031, abs(q.y + 0.03) - 0.06);
  return min(min(toe, heel), arch);
}
float bootEdge() {
  vec2 d = (vP - vWay.xy) / 1.18, q = vec2(d.x * vWay.w - d.y * vWay.z, d.x * vWay.z + d.y * vWay.w);
  if (vHow.w > 1.5) q.x = -q.x;
  return sole(q) + 0.005 * tN(vP * 13.0);
}
// Distance to the way a body took; along it (0..1, beyond at its ends)
float wayEdge(out float along) {
  vec2 w = vWay.zw - vWay.xy;
  float l = max(dot(w, w), 1e-9);
  along = dot(vP - vWay.xy, w) / l;
  return distance(vP, vWay.xy + w * clamp(along, 0.0, 1.0));
}`;

// (the floor of the trench: kept where it is the lowest)
const CORE = /* glsl */ `
${SHAPE}
void main() {
  if (vHow.w > 0.5) {
    float e = bootEdge();
    if (e > 0.0) discard;
    gl_FragColor = vec4(vec3(-vHow.y * smoothstep(0.0, -0.022, e)), 0.9);
    return;
  }
  float t, d = wayEdge(t), R = vHow.x * (1.0 + 0.10 * tN(vP * 5.0) + 0.05 * tN(vP * 17.0));
  if (d > R) discard;
  float floor_ = smoothstep(R, R * 0.5, d);
  gl_FragColor = vec4(vec3(-vHow.y * floor_ * (0.94 + 0.06 * tN(vP * 9.0))), 0.75 * floor_);
}`;

// (the snow pushed out: piled up on both sides, more in some places than in others)
const RIM = /* glsl */ `
${SHAPE}
void main() {
  float ragged = 0.35 + 0.55 * tN(vP * 3.6) + 0.35 * tN(vP * 11.0) + 0.6;
  float out_, w;
  if (vHow.w > 0.5) {
    out_ = bootEdge();
    w = 0.024;
  } else {
    float t, d = wayEdge(t);
    if (t < -0.02 || t > 1.02) discard;
    out_ = d - vHow.x;
    w = 0.03 + vHow.x * 0.3;
  }
  if (out_ < 0.0 || out_ > w * 5.0) discard;
  float o = out_ / w, h = vHow.z * o * exp(1.0 - o) * clamp(ragged, 0.0, 1.8) * smoothstep(5.0, 3.0, o);
  if (h < 0.0008) discard;
  gl_FragColor = vec4(vec3(h), 0.0);
}`;

const FULL_VERTEX = /* glsl */ `void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// (walls too steep slump, falling and blown snow settle in the hollows and wear the rims down)
const SETTLE = /* glsl */ `
uniform sampler2D uMap;
uniform ivec2 uShift;
uniform vec3 uWin;
uniform float uCell, uFill, uSlump;
${NOISE}
ivec2 last;
vec4 look(ivec2 c) { return any(lessThan(c, ivec2(0))) || any(greaterThan(c, last)) ? vec4(0.0) : texelFetch(uMap, c, 0); }
void main() {
  last = textureSize(uMap, 0) - 1;
  ivec2 c = ivec2(gl_FragCoord.xy) + uShift;
  vec4 me = look(c);
  float gained = 0.0, round_ = 0.0;
  if (uSlump > 0.0 || uFill > 0.0) {
    vec2 p = (vec2(gl_FragCoord.xy) / vec2(last + 1) - 0.5) / uWin.z + uWin.xy;
    float holds = mix(0.55, 1.0, smoothstep(-0.4, 0.4, tN(p * 3.5)));
    for (int i = 0; i < 8; i++) {
      ivec2 s = ivec2(i == 0 || i == 4 || i == 6 ? 1 : i == 1 || i == 5 || i == 7 ? -1 : 0, i == 2 || i == 4 || i == 7 ? 1 : i == 3 || i == 5 || i == 6 ? -1 : 0);
      vec4 there = look(c + s);
      float drop = there.r - me.r, firm = max(me.a, there.a);
      // (packed snow stands almost upright, loose snow slides like sand)
      float limit = (holds + 1.6 * firm * firm) * uCell * length(vec2(s));
      gained += sign(drop) * max(0.0, abs(drop) - limit) * 0.12;
      round_ += there.r / 8.0;
    }
  }
  float h = me.r + gained * uSlump;
  if (uFill > 0.0) {
    // (a hollow lower than what is round it is sheltered: it fills faster)
    float sheltered = clamp((round_ - h) * 25.0, 0.0, 1.0);
    h += (h < 0.0 ? 1.0 + sheltered : -1.6) * uFill;
    if (abs(h) < uFill * 1.5) h = 0.0;
    me.a = max(0.0, me.a - uFill * 9.0);
  }
  gl_FragColor = vec4(vec3(h), me.a);
}`;

// (the wave equation, the same nine-point stencil as the pond's; the rain drops in it)
const RIPPLE = /* glsl */ `
uniform sampler2D uMap;
uniform ivec2 uShift;
uniform float uK, uRain, uSeed;
${NOISE}
ivec2 last;
vec4 look(ivec2 c) { return any(lessThan(c, ivec2(0))) || any(greaterThan(c, last)) ? vec4(0.0) : texelFetch(uMap, c, 0); }
void main() {
  last = textureSize(uMap, 0) - 1;
  ivec2 c = ivec2(gl_FragCoord.xy) + uShift;
  vec4 me = look(c);
  float sides = look(c + ivec2(1, 0)).r + look(c + ivec2(-1, 0)).r + look(c + ivec2(0, 1)).r + look(c + ivec2(0, -1)).r;
  float corners = look(c + ivec2(1, 1)).r + look(c + ivec2(-1, -1)).r + look(c + ivec2(1, -1)).r + look(c + ivec2(-1, 1)).r;
  float v = (me.g + uK * (4.0 * sides + corners - 20.0 * me.r) / 6.0) * 0.975;
  if (uRain > 0.0 && tH(vec2(c) * 0.731 + uSeed) > 1.0 - uRain) v -= 0.004;
  vec2 at = vec2(gl_FragCoord.xy) / vec2(last + 1);
  float edge = smoothstep(0.0, 0.05, min(min(at.x, at.y), min(1.0 - at.x, 1.0 - at.y)));
  gl_FragColor = vec4((me.r + v) * edge * 0.999, v * edge, 0.0, 1.0);
}`;
const KICK = /* glsl */ `
${SHAPE}
void main() {
  float t, d = wayEdge(t), u = 1.0 - d / (vHow.x * 1.8);
  if (u <= 0.0) discard;
  // (pressure before it, a hollow behind it)
  gl_FragColor = vec4(0.0, vHow.y * u * u * (t - 0.6), 0.0, 0.0);
}`;

const quad = new THREE.BufferGeometry();
quad.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
quad.setIndex([0, 1, 2, 0, 2, 3]);
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

/** A map seen from above that follows a point by whole cells. */
class FollowingMap {
  private now: THREE.WebGLRenderTarget;
  private next: THREE.WebGLRenderTarget;
  private scene = new THREE.Scene();
  private mesh: THREE.Mesh;
  protected stamps: THREE.Mesh;
  protected way = new Float32Array(MOST * 4);
  protected how = new Float32Array(MOST * 4);
  protected count = 0;
  /** Middle of the map (world) and the cells still to shift. */
  cx = 0;
  cz = 0;
  private sx = 0;
  private sz = 0;
  readonly cell: number;
  readonly win = { value: new THREE.Vector3() };
  private placed = false;

  constructor(protected renderer: THREE.WebGLRenderer, readonly px: number, readonly span: number, protected pass: THREE.ShaderMaterial) {
    this.cell = span / px;
    const make = () => new THREE.WebGLRenderTarget(px, px, {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, stencilBuffer: false, generateMipmaps: false,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping,
    });
    this.now = make();
    this.next = make();
    this.mesh = new THREE.Mesh(quad, pass);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', quad.getAttribute('position'));
    g.setIndex(quad.getIndex());
    for (const [name, data] of [['aWay', this.way], ['aHow', this.how]] as const) {
      const a = new THREE.InstancedBufferAttribute(data, 4);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
    }
    this.stamps = new THREE.Mesh(g);
    this.stamps.frustumCulled = false;
    this.scene.add(this.stamps);
    this.clear();
  }

  get texture() { return this.now.texture; }

  /** Runs `draw` with the renderer aimed at a map, then puts it back as it was. */
  private aimed(target: THREE.WebGLRenderTarget, draw: () => void) {
    const r = this.renderer, had = r.getRenderTarget(), auto = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(target);
    draw();
    r.setRenderTarget(had);
    r.autoClear = auto;
  }

  clear() {
    const c = this.renderer.getClearColor(new THREE.Color()), a = this.renderer.getClearAlpha();
    this.renderer.setClearColor(0x000000, 0);
    for (const t of [this.now, this.next]) this.aimed(t, () => this.renderer.clear(true, false, false));
    this.renderer.setClearColor(c, a);
    this.count = 0;
    this.placed = false;
  }

  /** Follows a point: true when the map has to shift (its middle is `lag` of its width away). */
  follow(x: number, z: number, lag = 0.08): boolean {
    if (!this.placed || Math.hypot(x - this.cx, z - this.cz) > this.span * 0.9) {
      if (this.placed) this.clear();
      this.cx = Math.round(x / this.cell) * this.cell;
      this.cz = Math.round(z / this.cell) * this.cell;
      this.sx = this.sz = 0;
      this.placed = true;
      this.win.value.set(this.cx, this.cz, 1 / this.span);
      return false;
    }
    if (Math.max(Math.abs(x - this.cx), Math.abs(z - this.cz)) < this.span * lag) return false;
    this.sx = Math.round((x - this.cx) / this.cell);
    this.sz = Math.round((z - this.cz) / this.cell);
    this.cx += this.sx * this.cell;
    this.cz += this.sz * this.cell;
    this.win.value.set(this.cx, this.cz, 1 / this.span);
    return true;
  }

  holds(x: number, z: number, margin = 1) {
    return Math.abs(x - this.cx) < this.span / 2 - margin && Math.abs(z - this.cz) < this.span / 2 - margin;
  }

  protected add(way: [number, number, number, number], how: [number, number, number, number]) {
    if (this.count >= MOST) return;
    this.way.set(way, this.count * 4);
    this.how.set(how, this.count * 4);
    this.count++;
  }

  /** One pass over the whole map (and the shift that is due). */
  protected turn() {
    const u = this.pass.uniforms;
    u.uMap.value = this.now.texture;
    (u.uShift.value as THREE.Vector2).set(this.sx, this.sz);
    this.sx = this.sz = 0;
    this.mesh.visible = true;
    this.stamps.visible = false;
    this.aimed(this.next, () => this.renderer.render(this.scene, camera));
    [this.now, this.next] = [this.next, this.now];
  }

  /** Draws the shapes of this frame with each material in turn. */
  protected press(materials: THREE.ShaderMaterial[]) {
    if (!this.count) return;
    const g = this.stamps.geometry as THREE.InstancedBufferGeometry;
    g.instanceCount = this.count;
    for (const n of ['aWay', 'aHow']) (g.getAttribute(n) as THREE.InstancedBufferAttribute).needsUpdate = true;
    this.mesh.visible = false;
    this.stamps.visible = true;
    for (const m of materials) {
      this.stamps.material = m;
      this.aimed(this.now, () => this.renderer.render(this.scene, camera));
    }
    this.count = 0;
  }

  dispose() {
    this.now.dispose();
    this.next.dispose();
    this.stamps.geometry.dispose();
    this.pass.dispose();
  }
}

const stampMaterial = (fragmentShader: string, win: { value: THREE.Vector3 }, eq: THREE.BlendingEquation, alpha: THREE.BlendingEquation) => new THREE.ShaderMaterial({
  uniforms: { uWin: win }, vertexShader: STAMP_VERTEX, fragmentShader, depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide, toneMapped: false,
  blending: THREE.CustomBlending, blendEquation: eq, blendEquationAlpha: alpha, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
});

/** The tracks in the snow round the player. */
export class GroundTracks extends FollowingMap {
  private core: THREE.ShaderMaterial;
  private rim: THREE.ShaderMaterial;
  private slumping = 0;
  private due = 0;
  private filled = 0;

  constructor(renderer: THREE.WebGLRenderer, px: number, span: number) {
    super(renderer, px, span, new THREE.ShaderMaterial({
      uniforms: { uMap: { value: null }, uShift: { value: new THREE.Vector2() }, uWin: { value: null }, uCell: { value: span / px }, uFill: { value: 0 }, uSlump: { value: 0 } },
      vertexShader: FULL_VERTEX, fragmentShader: SETTLE, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
    }));
    this.pass.uniforms.uWin = this.win;
    this.core = stampMaterial(CORE, this.win, THREE.MinEquation, THREE.MaxEquation);
    this.rim = stampMaterial(RIM, this.win, THREE.MaxEquation, THREE.MaxEquation);
  }

  /** Something pressed the snow from (x0, z0) to (x1, z1): how wide (radius), how deep, how high its rims (m). */
  roll(x0: number, z0: number, x1: number, z1: number, radius: number, depth: number, rim: number) {
    if (depth < 0.004 || (!this.holds(x1, z1) && !this.holds(x0, z0))) return;
    this.add([x0, z0, x1, z1], [radius, depth, rim, 0]);
  }

  /** A boot print, toes towards `heading`. */
  boot(x: number, z: number, heading: number, left: boolean, depth: number) {
    if (depth < 0.004 || !this.holds(x, z)) return;
    this.add([x, z, Math.sin(heading), Math.cos(heading)], [0.1, depth, depth * 0.3, left ? 2 : 1]);
  }

  /** `fill`: what falls or blows into the tracks (m/s). */
  update(dt: number, x: number, z: number, fill: number) {
    const shift = this.follow(x, z);
    this.filled += fill * dt;
    this.due -= dt;
    if (this.count) this.slumping = 1.1;
    this.slumping -= dt;
    if (shift || (this.due <= 0 && (this.slumping > 0 || this.filled > 0.0006))) {
      const u = this.pass.uniforms;
      u.uSlump.value = this.slumping > 0 ? 1 : 0;
      u.uFill.value = this.filled > 0.0006 ? this.filled : 0;
      if (u.uFill.value > 0) this.filled = 0;
      this.due = 0.1;
      this.turn();
    }
    this.press([this.rim, this.core]);
    groundMaps.tracks.value = this.texture;
    groundMaps.trackWin.value.set(this.cx, this.cz, 1 / this.span, 1);
    groundMaps.trackCell.value = this.cell;
  }

  override dispose() {
    super.dispose();
    this.core.dispose();
    this.rim.dispose();
  }
}

/** The ripples of the puddles round the player. */
export class GroundRipples extends FollowingMap {
  private kick: THREE.ShaderMaterial;
  private left = 0;
  private quiet = 0;

  constructor(renderer: THREE.WebGLRenderer, px: number, span: number) {
    const cell = span / px;
    super(renderer, px, span, new THREE.ShaderMaterial({
      uniforms: { uMap: { value: null }, uShift: { value: new THREE.Vector2() }, uK: { value: Math.min(0.4, (1.15 / 60 / cell) ** 2) }, uRain: { value: 0 }, uSeed: { value: 0 } },
      vertexShader: FULL_VERTEX, fragmentShader: RIPPLE, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
    }));
    this.kick = stampMaterial(KICK, this.win, THREE.AddEquation, THREE.AddEquation);
  }

  /** Something rolled or slid through the water (its way over this frame, its width, its strength). */
  push(x0: number, z0: number, x1: number, z1: number, radius: number, power: number) {
    if (!this.holds(x1, z1)) return;
    this.add([x0, z0, x1, z1], [radius, power, 0, 0]);
    this.quiet = 0;
  }

  update(dt: number, x: number, z: number, rain: number) {
    const shift = this.follow(x, z);
    this.quiet += dt;
    this.left = Math.min(this.left + dt, 2.5 / 60);
    const pushed = this.count > 0;
    this.press([this.kick]);
    const u = this.pass.uniforms;
    u.uRain.value = rain > 0.05 ? 0.00035 * rain : 0;
    let n = this.quiet > 6 && rain < 0.05 ? 0 : Math.floor(this.left * 60);
    if ((shift || pushed) && n === 0) n = 1;
    this.left = Math.max(0, this.left - n / 60);
    for (let i = 0; i < Math.min(2, n); i++) {
      u.uSeed.value = Math.random() * 280;
      this.turn();
    }
    groundMaps.ripples.value = this.texture;
    groundMaps.rippleWin.value.set(this.cx, this.cz, 1 / this.span, 1);
    groundMaps.rippleCell.value = this.cell;
  }

  override dispose() {
    super.dispose();
    this.kick.dispose();
  }
}
