// Tracks in the snow of TENZA City and in the wet red earth of Yaoundé. The
// ground's behaviour (the prints, their banks, how they settle) is GroundsJS
// (src/vendor/groundsjs, Apache 2.0); drawn here as a thin sheet over the game's
// own ground, seen only where something passed. A 12 m square that follows.
import * as THREE from 'three';
import { createField, type TrackStamp } from '../../vendor/groundsjs/field';

export type TrackKind = 'snow' | 'mud';
export interface Walker {
  x: number;
  z: number;
  heading: number;
  speed: number;
  /** On foot, on the e-skate's wheels, or on a floating board. */
  how: 'foot' | 'wheels' | 'board';
}

const SIZE = 12, STEP = 0.5, GRID = SIZE / STEP + 1;
/** How much slower one goes in it (on foot, on wheels). */
export const TRACK_DRAG: Record<TrackKind, number> = { snow: 0.2, mud: 0.25 };

/** The marks left between two places (pure: tested). `gone`: metres walked since the last footprint. */
export function trackStamps(from: { x: number; z: number }, w: Walker, gone: number, side: -1 | 1): { marks: TrackStamp[]; gone: number; side: -1 | 1 } {
  const d = Math.hypot(w.x - from.x, w.z - from.z), marks: TrackStamp[] = [];
  // (standing, or moved there at once: nothing)
  if (d < 0.02 || d > 4) return { marks, gone, side };
  const dx = Math.sin(w.heading), dz = Math.cos(w.heading), px = dz, pz = -dx;
  gone += d;
  if (w.how === 'foot') {
    while (gone >= 0.65) {
      gone -= 0.65;
      marks.push({ kind: 'foot', x: w.x + px * 0.13 * side, z: w.z + pz * 0.13 * side, dx, dz, width: 0.16, length: 0.32, side, pressure: 0.95 });
      side = side === 1 ? -1 : 1;
    }
  } else if (w.how === 'wheels') {
    for (const s of [-1, 1]) marks.push({ kind: 'tyre', x: w.x + px * 0.2 * s, z: w.z + pz * 0.2 * s, fromX: from.x + px * 0.2 * s, fromZ: from.z + pz * 0.2 * s, dx, dz, width: 0.09, length: 0.16, pressure: 0.9, travel: gone });
  } else {
    // (the air under a floating board: a wide, shallow sweep)
    marks.push({ kind: 'body', x: w.x, z: w.z, fromX: from.x, fromZ: from.z, dx, dz, width: 0.45, length: 0.9, pressure: 0.22 });
  }
  return { marks, gone, side };
}

const VERT = /* glsl */`
uniform sampler2D track; uniform sampler2D heights; uniform vec2 corner; uniform float cell, res, depth;
varying vec2 vW; varying vec2 vEdge;
#include <fog_pars_vertex>
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xz; vEdge = position.xz;
  vec2 g = (w.xz - corner) / ${STEP.toFixed(2)};
  float y = texture2D(heights, (g + 0.5) / ${GRID.toFixed(1)}).r;
  float d = (texture2D(track, (w.xz / cell + 0.5) / res).r * 255.0 - 128.0) / 127.0 * depth;
  w.y = y + 0.015 + max(d, 0.0);
  vec4 mvPosition = viewMatrix * w;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FRAG = /* glsl */`
uniform sampler2D track; uniform float cell, res, depth, light; uniform vec3 low, high;
varying vec2 vW; varying vec2 vEdge;
#include <fog_pars_fragment>
float delta(vec2 p) { return (texture2D(track, (p / cell + 0.5) / res).r * 255.0 - 128.0) / 127.0 * depth; }
void main() {
  float d = delta(vW), pack = texture2D(track, (vW / cell + 0.5) / res).g;
  vec2 slope = vec2(delta(vW + vec2(cell, 0.0)) - delta(vW - vec2(cell, 0.0)), delta(vW + vec2(0.0, cell)) - delta(vW - vec2(0.0, cell))) / (2.0 * cell);
  float shown = clamp(abs(d) / (depth * 0.12) + pack * 2.0 + length(slope) * 1.5, 0.0, 1.0);
  shown *= 1.0 - smoothstep(4.6, 5.7, max(abs(vEdge.x), abs(vEdge.y)));
  if (shown < 0.02) discard;
  vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
  float sun = dot(n, normalize(vec3(-0.55, 0.7, -0.45)));
  vec3 col = mix(high, low, clamp(-d / depth * 1.4 + pack * 0.4, 0.0, 1.0)) * (0.45 + 0.75 * sun) * light;
  gl_FragColor = vec4(col, shown * 0.92);
  #include <fog_fragment>
  #include <colorspace_fragment>
}`;

export class TrackGround {
  private field: ReturnType<typeof createField> | null = null;
  private kind: TrackKind | null = null;
  private mesh: THREE.Mesh;
  private data = new Uint8Array(256 * 256 * 4);
  private track = new THREE.DataTexture(this.data, 256, 256, THREE.RGBAFormat);
  private heightData = new Float32Array(GRID * GRID);
  private heights = new THREE.DataTexture(this.heightData, GRID, GRID, THREE.RedFormat, THREE.FloatType);
  private uniforms;
  private seen = -1;
  private last: { x: number; z: number } | null = null;
  private gone = 0;
  private side: -1 | 1 = 1;
  private depth = 0.1;

  constructor(scene: THREE.Scene) {
    this.track.wrapS = this.track.wrapT = THREE.RepeatWrapping;
    this.track.magFilter = this.track.minFilter = THREE.LinearFilter;
    this.uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      track: { value: null }, heights: { value: null }, corner: { value: new THREE.Vector2() },
      cell: { value: SIZE / 256 }, res: { value: 256 }, depth: { value: 0.1 }, light: { value: 1 },
      low: { value: new THREE.Color() }, high: { value: new THREE.Color() },
    }]);
    this.uniforms.track.value = this.track;
    this.uniforms.heights.value = this.heights;
    const geo = new THREE.PlaneGeometry(SIZE, SIZE, 160, 160).rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, fog: true, polygonOffset: true, polygonOffsetFactor: -2 }));
    this.mesh.name = 'tracks';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** The marks taken since it opened. */
  get stamps() {
    return this.field?.api.stats.stamps ?? 0;
  }

  /** The kind of ground that takes tracks here (null: none). */
  get on(): TrackKind | null {
    return this.kind;
  }

  private open(kind: TrackKind, x: number, z: number) {
    this.field?.api.dispose();
    this.depth = kind === 'snow' ? 0.11 : 0.07;
    this.field = createField({ material: kind, height: () => 0, relief: 0, depth: this.depth, quality: 'low', size: SIZE, centre: [x, z] });
    this.uniforms.depth.value = this.depth;
    this.uniforms.cell.value = this.field.api.cell;
    this.uniforms.low.value.set(kind === 'snow' ? 0x8ea2bd : 0x3c2014);
    this.uniforms.high.value.set(kind === 'snow' ? 0xf4f8ff : 0x8a4c2c);
    this.kind = kind;
    this.seen = -1;
    this.last = null;
    this.heightData.fill(NaN);
  }

  /** A boot set down in the snow, where the game's own track has it. */
  boot(x: number, z: number, heading: number, left: boolean) {
    if (this.kind !== 'snow') return;
    this.field!.api.stamp({ kind: 'foot', x, z, dx: Math.sin(heading), dz: Math.cos(heading), width: 0.16, length: 0.32, side: left ? 1 : -1, pressure: 0.95 });
  }

  close() {
    this.field?.api.dispose();
    this.field = null;
    this.kind = null;
    this.last = null;
    this.mesh.visible = false;
  }

  update(dt: number, kind: TrackKind | null, w: Walker, ground: (x: number, z: number) => number, night: number) {
    if (!kind) {
      if (this.field) this.close();
      return;
    }
    if (kind !== this.kind) this.open(kind, w.x, w.z);
    const api = this.field!.api;
    api.move(w.x, w.z);
    if (this.last) {
      const r = trackStamps(this.last, w, this.gone, this.side);
      this.gone = r.gone;
      this.side = r.side;
      // (in the snow the game places the boots: see boot())
      if (!(kind === 'snow' && w.how === 'foot')) for (const m of r.marks) api.stamp(m);
    }
    this.last = { x: w.x, z: w.z };
    api.step(Math.min(0.1, dt));
    this.follow(w.x, w.z, ground);
    if (api.stats.revision !== this.seen) {
      this.seen = api.stats.revision;
      const s = this.field!.near.data, out = this.data;
      for (let k = 0; k < 256 * 256; k++) {
        out[k * 4] = Math.round(128 + Math.max(-1, Math.min(1, s[k * 4 + 1] / this.depth)) * 127);
        out[k * 4 + 1] = Math.round(s[k * 4 + 2] * 255);
      }
      this.track.needsUpdate = true;
    }
    this.uniforms.light.value = 1 - 0.65 * night;
    this.mesh.visible = true;
  }

  /** The sheet and the heights under it, moved half a metre at a time. */
  private follow(x: number, z: number, ground: (x: number, z: number) => number) {
    const cx = Math.round(x / STEP) * STEP, cz = Math.round(z / STEP) * STEP;
    if (this.mesh.position.x === cx && this.mesh.position.z === cz && !Number.isNaN(this.heightData[0])) return;
    this.mesh.position.set(cx, 0, cz);
    const x0 = cx - SIZE / 2, z0 = cz - SIZE / 2;
    this.uniforms.corner.value.set(x0, z0);
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) this.heightData[j * GRID + i] = ground(x0 + i * STEP, z0 + j * STEP);
    this.heights.needsUpdate = true;
  }

  dispose() {
    this.close();
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.track.dispose();
    this.heights.dispose();
  }
}
