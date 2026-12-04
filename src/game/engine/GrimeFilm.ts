// Dirt and snow on the board's own surfaces (systems/Grime.ts): the paint
// itself gets dirty — mud-brown blotches grow over it (thickest low on the
// sides and underneath, a few splashes on top), matt instead of shiny; the
// snow whitens the faces that look up. Added to the board's materials (the
// code-built deck and the designer models) by patching their shaders; the
// lumps of GrimeLayer go on top of it.
import * as THREE from 'three';

/** The amounts shown (0 … 1), shared by every material of one board. */
export interface GrimeUniforms {
  uDirt: { value: number };
  uSnow: { value: number };
}
export const grimeUniforms = (): GrimeUniforms => ({ uDirt: { value: 0 }, uSnow: { value: 0 } });

const NOISE = /* glsl */ `
varying vec3 vGrimePos;
varying vec3 vGrimeN;
uniform float uDirt;
uniform float uSnow;
float gHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float gNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(gHash(i), gHash(i + vec3(1,0,0)), f.x), mix(gHash(i + vec3(0,1,0)), gHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(gHash(i + vec3(0,0,1)), gHash(i + vec3(1,0,1)), f.x), mix(gHash(i + vec3(0,1,1)), gHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float gFbm(vec3 p) { return gNoise(p) * 0.55 + gNoise(p * 2.3) * 0.3 + gNoise(p * 5.1) * 0.15; }
`;

/** The grime cover at this point (0 … 1) and the snow cover. */
const COVER = /* glsl */ `
  float gN = gFbm(vGrimePos * 7.0);
  // more dirt low down and underneath (the spray from the ground), less on top
  float gLow = clamp(0.55 - vGrimeN.y * 0.45, 0.0, 1.0);
  float gDirt = smoothstep(1.0 - uDirt * (0.75 + gLow * 0.6), 1.05 - uDirt * (0.55 + gLow * 0.6), gN) * min(1.0, uDirt * 1.6);
  float gSnow = smoothstep(0.35, 0.8, vGrimeN.y) * smoothstep(1.0 - uSnow * 1.1, 1.0 - uSnow * 0.8, gFbm(vGrimePos * 4.0 + 3.1)) * min(1.0, uSnow * 1.5);
`;

const patched = new WeakSet<THREE.Material>();

/** Puts the grime film on a lit (standard / physical) material, once. */
export function addGrimeFilm(mat: THREE.Material, u: GrimeUniforms) {
  const m = mat as THREE.MeshStandardMaterial;
  if (!m.isMeshStandardMaterial || patched.has(m)) return;
  patched.add(m);
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (shader, r) => {
    prev?.call(m, shader, r);
    shader.uniforms.uDirt = u.uDirt;
    shader.uniforms.uSnow = u.uSnow;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGrimePos;\nvarying vec3 vGrimeN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGrimePos = position;\nvGrimeN = normalize(normal);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + NOISE)
      .replace('#include <color_fragment>', `#include <color_fragment>
${COVER}
  vec3 gMud = mix(vec3(0.035, 0.024, 0.014), vec3(0.11, 0.075, 0.042), gNoise(vGrimePos * 23.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, gMud, gDirt * 0.9);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.96, 1.0), gSnow);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 1.0, max(gDirt, gSnow * 0.8));')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - max(gDirt, gSnow) * 0.9;')
      // (the lights under the mud are dimmed)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= 1.0 - max(gDirt, gSnow) * 0.85;');
  };
  const key = m.customProgramCacheKey?.bind(m);
  m.customProgramCacheKey = () => (key ? key() : '') + '|grime';
  m.needsUpdate = true;
}
