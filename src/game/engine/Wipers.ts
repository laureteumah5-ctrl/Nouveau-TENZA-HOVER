// Windscreen wipers of the vehicles: two blades on the windscreen, one on the
// rear window, for every car of the traffic (parked ones too) and the two of
// the snowplow. They sweep while the engine runs and something falls, faster
// the harder it falls, each vehicle at its own moment; a sweep begun is always
// finished, then they rest at the bottom of the glass.
// What lies on the glass is drawn by the glass itself (addGlassFilm): drops of
// water, snow, ice. Nothing is painted or kept in a texture: each point of a
// pane works out from its angle round the pivot how long ago the blade passed
// over it, and how much has fallen on it since; what no blade reaches keeps all
// of it. One number per car says where its wipers are (WiperState.k).
// All the blades are one instanced mesh: one draw call.
import * as THREE from 'three';

// --- Where the blades are ------------------------------------------------------------------

/** A wiper on its pane: the pivot (across the pane, ÷ reach), and its angle at rest and at the end of its sweep (rad, from the pane's right to its left through the top). */
export interface WiperSpot { at: number; from: number; to: number }

const DEG = Math.PI / 180;
/** The panes, seen in their own frame: U across, V up the glass, N outwards (right-handed). The car's left is +U in front, -U at the back. */
export const CAR_FRONT: WiperSpot[] = [{ at: 1.1, from: 177.5 * DEG, to: 94 * DEG }, { at: -0.18, from: 177.5 * DEG, to: 56 * DEG }];
export const CAR_REAR: WiperSpot[] = [{ at: 0, from: 176 * DEG, to: 14 * DEG }];
/** (the snowplow's rest on the other side, as its designer drew them) */
export const TRUCK_FRONT: WiperSpot[] = [{ at: -0.93, from: 3 * DEG, to: 97 * DEG }, { at: 0.33, from: 3 * DEG, to: 97 * DEG }];

/** Part of the reach the rubber covers (the rest is the bare arm, near the pivot). */
export const RUBBER_FROM = 0.24;
/** Height of the pivots above the lower edge of the glass (m); reach of a blade ÷ the height of the glass. */
const PIVOT_UP = 0.052;
const REACH = 0.88;

export interface Pane {
  /** Middle of its lower edge, across, up the glass, outwards. */
  o: THREE.Vector3;
  u: THREE.Vector3;
  v: THREE.Vector3;
  n: THREE.Vector3;
  /** Height up the slope, half its width at the bottom and at the top (m). */
  h: number;
  half: [number, number];
  /** Length of the blades from the pivot (m). */
  reach: number;
  wipers: WiperSpot[];
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();

/** The front (side 1) or rear (-1) pane of a glass: its large flat face that way. */
export function findPane(geo: THREE.BufferGeometry, side: 1 | -1, wipers: WiperSpot[]): Pane | null {
  const p = geo.attributes.position, index = geo.index!;
  const n = new THREE.Vector3(), lo = new THREE.Vector3(0, 1e9, 0), hi = new THREE.Vector3(0, -1e9, 0);
  for (let i = 0; i < index.count; i += 3) {
    _a.fromBufferAttribute(p, index.getX(i));
    _b.fromBufferAttribute(p, index.getX(i + 1)).sub(_a);
    _c.fromBufferAttribute(p, index.getX(i + 2)).sub(_a);
    _b.cross(_c);
    const area = _b.length() / 2;
    _b.normalize();
    if (area < 0.1 || _b.z * side < 0.3 || Math.abs(_b.x) > 0.05) continue;
    n.copy(_b);
    for (let k = 0; k < 3; k++) {
      _a.fromBufferAttribute(p, index.getX(i + k));
      if (_a.y < lo.y) lo.copy(_a);
      if (_a.y > hi.y) hi.copy(_a);
    }
  }
  if (hi.y < lo.y) return null;
  const u = new THREE.Vector3(side, 0, 0), v = new THREE.Vector3().crossVectors(n.setX(0).normalize(), u);
  const o = new THREE.Vector3(0, lo.y, lo.z), h = _a.set(0, hi.y - lo.y, hi.z - lo.z).length();
  return { o, u, v, n, h, half: [Math.abs(lo.x), Math.abs(hi.x)], reach: h * REACH, wipers };
}

/** Writes on a glass where each of its points is on its panes (attribute aPane: across and up from the pivots' line, ÷ reach; 1 front, -1 rear, 0 neither). `loose`: only its first points, those of a light version (its corners are the rounded edge's). */
export function markPanes(geo: THREE.BufferGeometry, panes: (Pane | null)[], loose?: number) {
  const p = geo.attributes.position, nor = geo.attributes.normal;
  const out = new Float32Array(p.count * 3);
  for (let i = 0; i < (loose ?? p.count); i++) {
    _a.fromBufferAttribute(p, i);
    _b.fromBufferAttribute(nor, i);
    panes.forEach((q, k) => {
      if (!q || (!loose && _b.dot(q.n) < 0.97)) return;
      _c.copy(_a).sub(q.o);
      if (Math.abs(_c.dot(q.n)) > (loose ? 0.035 : 0.01)) return;
      out[i * 3] = _c.dot(q.u) / q.reach;
      out[i * 3 + 1] = (_c.dot(q.v) - PIVOT_UP) / q.reach;
      out[i * 3 + 2] = k ? -1 : 1;
    });
  }
  geo.setAttribute('aPane', new THREE.BufferAttribute(out, 3));
}

// --- When they sweep -----------------------------------------------------------------------

/** What falls (0 … 1): rain (freezing rain too), snow, and how much of a blizzard it is. */
export interface Fall { rain: number; snow: number; blizzard: number }
/** A sweep up and back (s), and the wait before the next one. */
export interface WiperPace { sweep: number; pause: number }

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** How fast the wipers go in this weather (null: nothing falls). */
export function wiperPace(f: Fall): WiperPace | null {
  if (Math.max(f.rain, f.snow) < 0.04) return null;
  const snow = f.snow * (0.4 + 0.6 * f.blizzard);
  // (a light rain: a sweep now and then; a downpour or a blizzard: without a stop)
  const r = clamp01((f.rain - 0.04) / 0.96), s = clamp01((snow - 0.02) / 0.98);
  const rain: WiperPace = { sweep: mix(1.7, 0.95, r), pause: 4.5 * Math.pow(clamp01(1 - r / 0.62), 1.5) };
  const cold: WiperPace = { sweep: mix(2, 1.2, s), pause: 5 * Math.pow(clamp01(1 - s / 0.95), 1.6) };
  if (f.rain < 0.04) return cold;
  if (snow < 0.02) return rain;
  return rain.sweep + rain.pause < cold.sweep + cold.pause ? rain : cold;
}

/**
 * The weather on the panes, the same for all: how fast the wipers go, the
 * water on a glass nobody wipes, how fast the drops and the snow come back
 * behind a blade. Set once a frame (update), read by the glass' shader.
 */
export const windscreens = {
  pace: null as WiperPace | null,
  /** Water on a glass that is not wiped (0 … 1). */
  wet: { value: 0 },
  /** Coming back on a wiped glass: water and snow (per second); how long a sweep lasts (s). */
  fall: { value: new THREE.Vector3(0, 0, 1.4) },
  update(dt: number, f: Fall) {
    this.pace = wiperPace(f);
    if (this.pace) this.fall.value.z = this.pace.sweep;
    this.fall.value.x = 0.9 * Math.pow(clamp01(f.rain), 1.3);
    this.fall.value.y = clamp01(f.snow) * (0.09 + 0.3 * f.blizzard);
    // (soaked in a few seconds; dry half a minute after the rain)
    const full = Math.min(1, f.rain * 1.6);
    this.wet.value += Math.max(-dt * 0.035, Math.min(dt * (0.05 + 0.25 * f.rain), full - this.wet.value));
  },
};

/** Longer ago than any car is seen: the glass has never been wiped. */
export const NEVER = 1e4;

/** The wipers of a vehicle. */
export interface WiperState {
  /** Below 1: where its sweep is (up and back). From 1: 1 + the seconds at rest since. */
  k: number;
  /** How long they had rested before the last sweep (s). */
  rest: number;
  /** Seconds until the next sweep. */
  wait: number;
  /** When it was last seen to (s). */
  at: number;
}

/** A vehicle's own number (0 … 1): not two in step. */
const own = (id: number) => Math.abs(Math.sin(id * 12.9898 + 4.1) * 43758.5453) % 1;

/**
 * A moment of a vehicle's wipers. `now`: the traffic's clock (s); `on`: its
 * engine runs; `covered`: something lies on its glass. Seen again after a while (or for the
 * first time): somewhere in their cycle, or, the engine off, never wiped.
 */
export function stepWipers(w: WiperState | undefined, now: number, id: number, on: boolean, covered = false): WiperState {
  const { pace } = windscreens, sweep = windscreens.fall.value.z, mine = own(id);
  if (!w || now - w.at > 3 || now < w.at) {
    w ??= { k: 0, rest: 0, wait: 0, at: now };
    w.at = now;
    const pause = pace ? pace.pause : 2;
    if (!on) w.k = NEVER;
    else if (pace) {
      const t = mine * (sweep + pause);
      w.k = t < sweep ? t / sweep : 1 + t - sweep;
      w.wait = Math.max(0, sweep + pause - t);
    } else w.k = 1 + mine;
    w.rest = pause;
    return w;
  }
  const dt = now - w.at;
  w.at = now;
  if (w.k < 1) {
    w.k += dt / (sweep * (0.93 + 0.14 * mine));
    if (w.k < 1) return w;
    w.k = 1;
    w.wait = pace ? pace.pause * (0.88 + 0.24 * mine) : 0;
    if (w.wait > 0) return w;
  } else w.k = Math.min(NEVER, w.k + dt);
  // (starting off with a covered glass, nothing falling any more: a sweep clears it)
  if (!on || !(pace || (covered && w.k >= NEVER))) {
    w.wait = mine * 2.4;
    return w;
  }
  w.wait = Math.min(w.wait - dt, (pace ? pace.pause : 0) + 2.4);
  if (w.wait <= 0) {
    w.rest = w.k - 1;
    w.k = 0;
  }
  return w;
}

/** Where the blades are for a WiperState.k: 0 at rest, 1 at the end of their sweep. */
export const sweepAt = (k: number): number => (k >= 1 ? 0 : 0.5 - 0.5 * Math.cos(2 * Math.PI * k));

/** How long ago (s) the blade passed over a point it wipes, `p` (0 … 1) along its sweep. The shader's sums (below). */
export function wipedAgo(p: number, k: number, rest: number, sweep: number): number {
  const up = Math.acos(1 - 2 * p) / (2 * Math.PI), down = 1 - up;
  return k < up ? (k + up) * sweep + rest : k < down ? (k - up) * sweep : k < 1 ? (k - down) * sweep : up * sweep + k - 1;
}

// --- The blades ----------------------------------------------------------------------------

/** A wiper along +x from its pivot (x: ÷ reach; y across and z off the glass: m): the arm, the frame it holds, the rubber on the glass. */
export function wiperGeometry(): THREE.BufferGeometry {
  const ARM = [0.05, 0.055, 0.062], FRAME = [0.012, 0.013, 0.015], RUBBER = [0.004, 0.004, 0.005];
  // x from, to; half width at each end; bottom and top
  const parts: [number, number, number, number, number, number, number[]][] = [
    [-0.028, 0.028, 0.017, 0.017, 0.001, 0.036, FRAME],
    [0, 0.64, 0.014, 0.008, 0.022, 0.034, ARM],
    [RUBBER_FROM + 0.01, 0.99, 0.011, 0.011, 0.01, 0.023, FRAME],
    [RUBBER_FROM, 1, 0.006, 0.006, 0, 0.011, RUBBER],
  ];
  const pos: number[] = [], nor: number[] = [], col: number[] = [];
  const quad = (q: number[][], c: number[]) => {
    _a.fromArray(q[1]).sub(_b.fromArray(q[0]));
    _c.fromArray(q[2]).sub(_b);
    _a.cross(_c).normalize();
    for (const i of [0, 1, 2, 0, 2, 3]) {
      pos.push(...q[i]);
      nor.push(_a.x, _a.y, _a.z);
      col.push(...c);
    }
  };
  for (const [x0, x1, w0, w1, z0, z1, c] of parts) {
    const A = (z: number) => [x0, -w0, z], B = (z: number) => [x1, -w1, z], C = (z: number) => [x1, w1, z], D = (z: number) => [x0, w0, z];
    quad([A(z1), B(z1), C(z1), D(z1)], c);
    quad([A(z0), B(z0), B(z1), A(z1)], c);
    quad([C(z0), D(z0), D(z1), C(z1)], c);
    quad([B(z0), C(z0), C(z1), B(z1)], c);
    quad([D(z0), A(z0), A(z1), D(z1)], c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

const _m = new THREE.Matrix4();

/** A wiper in its vehicle's frame, `p` (0 … 1) along its sweep. */
export function wiperMatrix(pane: Pane, w: WiperSpot, p: number, out: THREE.Matrix4): THREE.Matrix4 {
  const a = w.from + (w.to - w.from) * p, c = Math.cos(a), s = Math.sin(a), { u, v, n, o, reach } = pane, x = w.at * reach;
  return out.set(
    (c * u.x + s * v.x) * reach, c * v.x - s * u.x, n.x, o.x + x * u.x + PIVOT_UP * v.x,
    (c * u.y + s * v.y) * reach, c * v.y - s * u.y, n.y, o.y + x * u.y + PIVOT_UP * v.y,
    (c * u.z + s * v.z) * reach, c * v.z - s * u.z, n.z, o.z + x * u.z + PIVOT_UP * v.z,
    0, 0, 0, 1,
  );
}

/** All the blades drawn this frame. */
export class WiperBlades {
  readonly mesh: THREE.InstancedMesh;
  n = 0;

  constructor(private capacity: number) {
    this.mesh = new THREE.InstancedMesh(wiperGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.15 }), capacity);
    this.mesh.name = 'wipers';
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }

  /** The wipers of a pane of a vehicle at `car`, at `k` of their cycle. */
  add(car: THREE.Matrix4, pane: Pane, k: number) {
    const p = sweepAt(k);
    for (const w of pane.wipers) {
      if (this.n >= this.capacity) return;
      this.mesh.setMatrixAt(this.n++, _m.multiplyMatrices(car, wiperMatrix(pane, w, p, _m)));
    }
  }
}

// --- The glass -----------------------------------------------------------------------------

/** Drops one by one, bending the light (not on the light qualities: a veil of water there). */
let fine = false;
const glasses: THREE.Material[] = [];
export function setGlassDetail(on: boolean) {
  if (on === fine) return;
  fine = on;
  for (const m of glasses) m.needsUpdate = true;
}

const num = (x: number) => x.toFixed(4);
/** The passes of these wipers, one line each. */
const passes = (list: WiperSpot[]) => list.map((w) => `tzPass(vPane.xy - vec2(${num(w.at)}, 0.0), ${num(w.from)}, ${num(w.to - w.from)}, water, snow, ice, tzWater, tzFlakes, tzFrost);`).join('\n      ');

/**
 * What lies on the panes of a glass (after addVehicleSnow, whose snow and ice
 * it takes over there), wiped by the blades. `wipe`: each car's k and rest in
 * the instanced attribute aWipe, or one vehicle's own. `far`: never the drops
 * one by one (the light version of the cars).
 */
export function addGlassFilm(mat: THREE.MeshStandardMaterial, front: WiperSpot[], rear: WiperSpot[], wipe: 'instance' | { value: THREE.Vector2 } = 'instance', far = false) {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey, inst = wipe === 'instance';
  if (!far) glasses.push(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    const drops = fine && !far;
    shader.uniforms.uGlassWet = windscreens.wet;
    shader.uniforms.uGlassFall = windscreens.fall;
    if (wipe !== 'instance') shader.uniforms.uWipe = wipe;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec3 aPane;\n${inst ? 'attribute vec2 aWipe;' : 'uniform vec2 uWipe;'}\nvarying vec3 vPane;\nvarying vec2 vWipe;`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n  vPane = aPane;\n  vWipe = ${inst ? 'aWipe' : 'uWipe'};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uGlassWet;
uniform vec3 uGlassFall;
varying vec3 vPane;
varying vec2 vWipe;
// (a blade's way over the point d from its pivot: what has fallen there since)
void tzPass(vec2 d, float from, float turn, float water, float snow, float ice, inout float w, inout float s, inout float f) {
  float r = length(d), p = (atan(d.y, d.x) - from) / turn, q = clamp(p, 0.0, 1.0);
  float on = smoothstep(${num(RUBBER_FROM - 0.02)}, ${num(RUBBER_FROM + 0.02)}, r) * smoothstep(1.01, 0.985, r) * smoothstep(-0.012, 0.004, p) * smoothstep(1.012, 0.996, p);
  if (on <= 0.0) return;
  float up = acos(1.0 - 2.0 * q) / 6.2831853, down = 1.0 - up, k = vWipe.x, D = uGlassFall.z;
  float ago = k < up ? (k + up) * D + vWipe.y : k < down ? (k - up) * D : k < 1.0 ? (k - down) * D : up * D + k - 1.0;
  if (ago > ${num(NEVER * 0.9)}) return;
  w = min(w, mix(water, min(water, uGlassFall.x * ago), on));
  s = min(s, mix(snow, min(snow, uGlassFall.y * ago), on));
  f = min(f, mix(ice, ice * min(0.6, uGlassFall.x * ago * 0.4), on));
}
float tzGlassHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }`)
      .replace('float carSnow = vCarSnow, carIce = vCarIce;', `float carSnow = vCarSnow, carIce = vCarIce;
  float tzWater = 0.0, tzFlakes = 0.0, tzFrost = 0.0;
  bool onPane = abs(vPane.z) > 0.98;
  if (onPane && uGlassWet + vCarSnow + vCarIce > 0.01) {
    float water = uGlassWet, snow = min(1.0, vCarSnow * 2.0), ice = vCarIce;
    tzWater = water; tzFlakes = snow; tzFrost = ice;
    if (vPane.z > 0.0) {
      ${passes(front)}
    }${rear.length ? ` else {
      ${passes(rear)}
    }` : ''}
    carSnow = 0.0;
    carIce = tzFrost;
  }`)
      .replace('#include <roughnessmap_fragment>', `${film(drops)}\n  #include <roughnessmap_fragment>`);
    if (drops) shader.fragmentShader = shader.fragmentShader
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  // (across and up the pane, as seen)
  vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
  vec2 ux = dFdx(vPane.xy), uy = dFdy(vPane.xy);
  if (tzBend != vec2(0.0)) {
    vec3 T = normalize(px * uy.y - py * ux.y), B = normalize(py * ux.x - px * uy.x);
    normal = normalize(normal + (T * tzBend.x + B * tzBend.y) * sign(ux.x * uy.y - uy.x * ux.y));
  }`);
  };
  mat.customProgramCacheKey = () => `glass${inst ? 'I' : 'U'}${front.length}${rear.length}${fine && !far ? '+' : ''}${key.call(mat)}`;
  mat.needsUpdate = true;
}

/** The look of it: snow in patches that close up, water as a veil with trickles and, near, drops. */
const film = (drops: boolean) => `vec2 tzStep = fwidth(vPane.xy);${drops ? '\n  vec2 tzBend = vec2(0.0);' : ''}
  if (onPane) {
    if (tzWater > 0.01) {
      float run = tzN(vec3(vPane.x * 9.0, vPane.y * 2.2, vPane.z * 3.0)), veil = tzWater * (0.2 + 0.5 * run);
      ${drops ? `for (int i = 0; i < 3; i++) {
        // (three sizes of drops, in cells turned and shifted; each shows up once enough has fallen)
        float many = i == 0 ? 9.0 : i == 1 ? 17.0 : 31.0, near = 1.0 - smoothstep(0.3, 0.75, max(tzStep.x, tzStep.y) * many);
        if (near <= 0.0) break;
        vec2 g = mat2(0.88, 0.47, -0.47, 0.88) * vPane.xy * many + float(i) * 5.3;
        g.x += 0.5 * mod(floor(g.y), 2.0);
        vec2 c = floor(g);
        float h = tzGlassHash(c), h2 = tzGlassHash(c + 31.7), h3 = tzGlassHash(c + 77.1);
        float size = (0.1 + 0.24 * h2 * h2) * smoothstep(h, h + 0.2, tzWater * (i == 0 ? 0.75 : 1.1));
        vec2 e = (fract(g) - 0.5 - 0.5 * (vec2(h2, h3) - 0.5)) / max(size, 0.02);
        float r = dot(e, e);
        if (r < 1.0 && size > 0.03) {
          // (a drop shows the sky upside down: bright at its foot, dark on top)
          float foot = dot(e, vec2(0.47, 0.88));
          veil = mix(veil, 0.1 + 1.0 * smoothstep(0.35, -0.85, foot) * smoothstep(1.0, 0.6, r), near);
          tzBend = e * 0.75 * near;
        }
      }` : ''}
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.58, 0.65), veil * 0.62);
      diffuseColor.a = mix(diffuseColor.a, 1.0, veil * 0.5);
    }
    if (tzFlakes > 0.01) {
      float n = tzN(vCarP * 4.0 + 3.1) * 0.45 + tzN(vCarP * 11.0) * 0.33 + tzN(vCarP * 29.0) * 0.22;
      tzSnow = 0.97 * smoothstep(1.0 - tzFlakes * 1.12, 1.0 - tzFlakes * 0.8, n + 0.3 * tzFlakes);
      // (the first flakes after the blade: one here, one there; seen from far, a dusting)
      float dust = 0.0;
      for (int i = 0; i < ${drops ? 3 : 1}; i++) {
        float many = i == 0 ? 15.0 : i == 1 ? 24.0 : 38.0, near = 1.0 - smoothstep(0.4, 0.9, max(tzStep.x, tzStep.y) * many);
        vec2 g = mat2(0.88, 0.47, -0.47, 0.88) * vPane.xy * many + float(i) * 9.1;
        g.x += 0.5 * mod(floor(g.y), 2.0);
        vec2 c = floor(g);
        float h = tzGlassHash(c + 3.3), h2 = tzGlassHash(c + 51.7), h3 = tzGlassHash(c + 13.9);
        float size = (0.2 + 0.2 * h2) * smoothstep(h * 0.8, h * 0.8 + 0.15, tzFlakes);
        float there = smoothstep(size, size * 0.45, length(fract(g) - 0.5 - 0.45 * (vec2(h2, h3) - 0.5)) + 0.12 * (n - 0.5)) * step(0.02, size);
        dust = max(dust, mix(0.35 * tzFlakes, there, near));
      }
      tzSnow = max(tzSnow, 0.92 * dust);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.91, 0.95) * (0.84 + 0.2 * n), tzSnow);
      diffuseColor.a = mix(diffuseColor.a, 1.0, tzSnow);
      tzIce *= 1.0 - tzSnow;
    }
  }`;
