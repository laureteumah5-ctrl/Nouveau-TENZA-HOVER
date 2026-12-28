// Dirt, snow and motifs on the board's own surfaces:
// - dirt (systems/Grime.ts): mud-brown blotches grow over the paint (thickest
//   low on the sides and underneath, a few splashes on top), matt instead of
//   shiny, the lights under it dimmed; snow whitens the faces looking up;
// - a motif (the shop's patterns) projected from above onto the deck's top,
//   on the boards whose model has no deck texture of its own to swap (the
//   Hoverboard-X line).
// Added to the board's materials by patching their shaders. Each board has
// its own materials (the models' shared ones are copied for it), whose
// uniforms read its own values.
import * as THREE from 'three';

/** What one board shows (the rider's board: set by the game each frame). */
export class GrimeState {
  dirt = 0;
  snow = 0;
  /** The skin of ice of a freezing rain (0 … 1). */
  ice = 0;
  /** The motif projected on the deck's top (null: none), and its scroll (plasma). */
  motif: THREE.Texture | null = null;
  scroll = 0;
  /** How much the motif glows by itself (the Supporter Pack's neon skin; 0: painted). */
  motifGlow = 0;
  /** The deck's top in the board's space: x / z box (min x, min z, size x, size z) and height. */
  readonly deck = new THREE.Vector4(-0.45, -1.1, 0.9, 2.2);
  top = 0.07;
  /** World → board space (updated each frame by the board). */
  readonly inv = new THREE.Matrix4();
  /** The board's group: positions are taken in its space. */
  constructor(readonly root: THREE.Object3D) {}
  private syncedFrame = -1;
  /** Before each of its meshes is drawn (the scene's matrices are then up to date): world → board space. */
  sync(frame: number) {
    if (frame === this.syncedFrame) return;
    this.syncedFrame = frame;
    this.inv.copy(this.root.matrixWorld).invert();
  }
  /** The uniforms of this board's materials (reading these values). */
  readonly uniforms = (() => {
    const st = this;
    return {
      uDirt: { get value() { return st.dirt; } },
      uSnow: { get value() { return st.snow; } },
      uBoardIce: { get value() { return st.ice; } },
      uMotifOn: { get value() { return st.motif ? 1 : 0; } },
      uMotif: { get value() { return st.motif; } },
      uMotifGlow: { get value() { return st.motifGlow; } },
      // (a picture drawn from the nose down is read the other way)
      uMotifFlip: { get value() { return st.motif && !st.motif.flipY ? 1 : 0; } },
      uMotifScroll: { get value() { return st.scroll; } },
      uDeck: { get value() { return st.deck; } },
      uDeckTop: { get value() { return st.top; } },
      uBoardInv: { get value() { return st.inv; } },
    };
  })();
}

const VERT_HEAD = /* glsl */ `
uniform mat4 uBoardInv;
varying vec3 vGrimePos;
varying vec3 vGrimeN;
`;
const VERT_BODY = /* glsl */ `
{
  vec4 gW = modelMatrix * vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  gW = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
  #endif
  vGrimePos = (uBoardInv * gW).xyz;
  vGrimeN = normalize(mat3(uBoardInv) * mat3(modelMatrix) * objectNormal);
}
`;
const FRAG_HEAD = /* glsl */ `
varying vec3 vGrimePos;
varying vec3 vGrimeN;
uniform float uDirt;
uniform float uSnow;
uniform float uBoardIce;
uniform float uMotifOn;
uniform sampler2D uMotif;
uniform float uMotifScroll;
uniform float uMotifGlow;
uniform float uMotifFlip;
uniform vec4 uDeck;
uniform float uDeckTop;
float gHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float gNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(gHash(i), gHash(i + vec3(1,0,0)), f.x), mix(gHash(i + vec3(0,1,0)), gHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(gHash(i + vec3(0,0,1)), gHash(i + vec3(1,0,1)), f.x), mix(gHash(i + vec3(0,1,1)), gHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float gFbm(vec3 p) { return gNoise(p) * 0.55 + gNoise(p * 2.3) * 0.3 + gNoise(p * 5.1) * 0.15; }
`;
const FRAG_COLOR = /* glsl */ `
  float gMotifA = 0.0;
  vec3 gMotifE = vec3(0.0);
  if (uMotifOn > 0.5) {
    // the deck's top: faces looking up, at its height, inside its outline
    vec2 gUv = (vGrimePos.xz - uDeck.xy) / uDeck.zw;
    float gIn = step(0.0, gUv.x) * step(gUv.x, 1.0) * step(0.0, gUv.y) * step(gUv.y, 1.0);
    float gUp = smoothstep(0.75, 0.9, abs(vGrimeN.y)) * smoothstep(uDeckTop - 0.07, uDeckTop - 0.055, vGrimePos.y) * step(vGrimePos.y, uDeckTop + 0.005) * gIn;
    if (gUp > 0.0) {
      vec4 gM = texture2D(uMotif, vec2(gUv.x, mix(gUv.y, 1.0 - gUv.y, uMotifFlip) + uMotifScroll));
      gMotifA = gUp * 0.92;
      diffuseColor.rgb = mix(diffuseColor.rgb, gM.rgb * gM.rgb, gMotifA);
      gMotifE = gM.rgb * gM.rgb * gMotifA * uMotifGlow;
    }
  }
  float gN = gFbm(vGrimePos * 7.0);
  // more dirt low down and underneath (the spray from the ground), less on top
  float gLow = clamp(0.55 - vGrimeN.y * 0.45, 0.0, 1.0);
  float gDirt = smoothstep(1.0 - uDirt * (0.75 + gLow * 0.6), 1.05 - uDirt * (0.55 + gLow * 0.6), gN) * min(1.0, uDirt * 1.6);
  float gSnow = smoothstep(0.35, 0.8, vGrimeN.y) * smoothstep(1.0 - uSnow * 1.1, 1.0 - uSnow * 0.8, gFbm(vGrimePos * 4.0 + 3.1)) * min(1.0, uSnow * 1.5);
  vec3 gMud = mix(vec3(0.035, 0.024, 0.014), vec3(0.11, 0.075, 0.042), gNoise(vGrimePos * 23.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, gMud, gDirt * 0.9);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.96, 1.0), gSnow);
  float gIce = 0.0;
  if (uBoardIce > 0.01) {
    // (a clear skin: frozen drips down the sides, soft frost and a few cracks on the deck)
    float run = gNoise(vec3(vGrimePos.x * 22.0, vGrimePos.y * 3.0, vGrimePos.z * 22.0)), side = smoothstep(0.55, 0.25, abs(vGrimeN.y));
    float veil = smoothstep(0.3, 0.8, gNoise(vGrimePos * vec3(3.1, 3.1, 1.9) + 9.0) * 0.7 + gNoise(vGrimePos * 7.3) * 0.3);
    float crack = smoothstep(0.02, 0.0, abs(gNoise(vGrimePos * vec3(5.3, 5.3, 3.1) + 21.0) - 0.5)) + 0.5 * smoothstep(0.02, 0.0, abs(gNoise(vGrimePos * 9.7 + 4.0) - 0.5));
    float white = max(side * smoothstep(0.45, 0.75, run), (1.0 - side) * (0.55 * veil + 0.35 * crack));
    gIce = uBoardIce;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.70, 0.84, 0.94), gIce * (0.2 + 0.7 * white));
  }
`;

const patched = new WeakSet<THREE.Material>();

/** Puts the film on a lit (standard / physical) material of this board, once. */
function patch(m: THREE.MeshStandardMaterial, st: GrimeState) {
  if (patched.has(m)) return;
  patched.add(m);
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (shader, r) => {
    prev?.call(m, shader, r);
    Object.assign(shader.uniforms, st.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_HEAD)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_BODY);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_HEAD)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 1.0, max(gDirt, gSnow * 0.8));\nroughnessFactor = mix(roughnessFactor, max(roughnessFactor, 0.55), gMotifA * (1.0 - gDirt));\nroughnessFactor = mix(roughnessFactor, 0.1, gIce * 0.8);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - max(max(gDirt, gSnow) * 0.9, gMotifA);')
      // (the lights under the mud are dimmed)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += gMotifE;\ntotalEmissiveRadiance *= 1.0 - max(max(gDirt, gSnow) * 0.85, gIce * 0.5);');
  };
  const key = m.customProgramCacheKey?.bind(m);
  m.customProgramCacheKey = () => (key ? key() : '') + '|grime';
  m.needsUpdate = true;
}

/**
 * The film on every lit, opaque material under `part`, with this board's
 * dirt, snow and motif. `copy`: the part's materials are shared with other
 * boards (a model's): each gets this board's own copy (not the glowing ones,
 * which the models light themselves). `skip`: materials left as they are.
 */
export function dressWithGrime(part: THREE.Object3D, st: GrimeState, copy: boolean, skip?: (m: THREE.Material) => boolean) {
  const copies = new Map<THREE.Material, THREE.Material>();
  const one = (mat: THREE.Material): THREE.Material => {
    const m = mat as THREE.MeshStandardMaterial;
    if (!m?.isMeshStandardMaterial || m.transparent || skip?.(m) || patched.has(m)) return mat;
    if (!copy) {
      patch(m, st);
      return m;
    }
    // (the lights a model drives itself, drawn in their own colour: left to it)
    if (m.toneMapped === false && m.emissive && m.emissive.r + m.emissive.g + m.emissive.b > 0.001) return mat;
    let c = copies.get(m) as THREE.MeshStandardMaterial | undefined;
    if (!c) {
      c = m.clone();
      patch(c, st);
      copies.set(m, c);
    }
    return c;
  };
  part.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(one) : one(mesh.material);
    if (mesh.userData.grimeSync || !(Array.isArray(mesh.material) ? mesh.material : [mesh.material]).some((m) => patched.has(m))) return;
    mesh.userData.grimeSync = true;
    const prev = mesh.onBeforeRender;
    mesh.onBeforeRender = function (r, sc, cam, geo, mat, grp) {
      prev.call(this, r, sc, cam, geo, mat, grp);
      st.sync(r.info.render.frame);
    };
  });
}

/** Where the rider's feet are on most boards (its deck's top), above the board's origin. */
const FEET = 0.07;
/**
 * Where a model's deck top is, in the board's space: the height (near the
 * rider's feet) carrying the most upward-facing surface — the deck, not the
 * fins, the wings or the wheels' tops — and the outline of that surface.
 * `deck`: the deck's own meshes, on a model whose wings are at the same height.
 */
export function measureDeckTop(model: THREE.Object3D, root: THREE.Object3D, st: GrimeState, deck?: RegExp) {
  root.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  type Tri = { y: number; area: number; x0: number; x1: number; z0: number; z1: number };
  const tris: Tri[] = [];
  const bins = new Map<number, number>();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3(), mm = new THREE.Matrix4();
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry || (deck && !deck.test(mesh.name))) return;
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.Material;
    if (mat.transparent) return;
    const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!pos) return;
    mm.multiplyMatrices(inv, mesh.matrixWorld);
    const idx = mesh.geometry.getIndex();
    const tri = idx ? idx.count / 3 : pos.count / 3;
    for (let t = 0; t < tri; t++) {
      a.fromBufferAttribute(pos, idx ? idx.getX(t * 3) : t * 3).applyMatrix4(mm);
      b.fromBufferAttribute(pos, idx ? idx.getX(t * 3 + 1) : t * 3 + 1).applyMatrix4(mm);
      c.fromBufferAttribute(pos, idx ? idx.getX(t * 3 + 2) : t * 3 + 2).applyMatrix4(mm);
      n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a));
      const area = n.length() / 2;
      // (up-facing whichever way it is wound: some files have their normals flipped)
      if (area < 1e-7 || Math.abs(n.y) / (area * 2) < 0.75) continue;
      const y = (a.y + b.y + c.y) / 3;
      if (y < FEET - 0.2 || y > FEET + 0.05) continue;
      tris.push({ y, area, x0: Math.min(a.x, b.x, c.x), x1: Math.max(a.x, b.x, c.x), z0: Math.min(a.z, b.z, c.z), z1: Math.max(a.z, b.z, c.z) });
      const k = Math.round(y / 0.02);
      bins.set(k, (bins.get(k) ?? 0) + area);
    }
  });
  let pick: number | null = null, best = 0;
  for (const [k, v] of bins) if (v > best) { best = v; pick = k; }
  if (pick === null || best < 0.02) return;
  const centre = pick * 0.02;
  let top = -Infinity, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const t of tris) {
    if (Math.abs(t.y - centre) > 0.03) continue;
    top = Math.max(top, t.y);
    x0 = Math.min(x0, t.x0); x1 = Math.max(x1, t.x1); z0 = Math.min(z0, t.z0); z1 = Math.max(z1, t.z1);
  }
  st.top = top + 0.012;
  st.deck.set(x0, z0, Math.max(0.05, x1 - x0), Math.max(0.05, z1 - z0));
}
