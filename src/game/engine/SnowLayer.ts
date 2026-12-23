// Snow lying on the ground and the roads: the city's tarmac, its pavements and
// grass, the highway and its land, Les Érables. One shared amount (the
// weather's snow cover, 0..1, building up while it snows and melting after);
// each material gets a white, slightly patchy layer on its faces that look up,
// a little thinner on the roads (the traffic packs it down), and turns matt
// under it (after the vertex colours: the green of a lawn does not tint it).
// The vehicles have it too (addVehicleSnow): a film on their own surfaces, each
// with its own amount, that moves with them, as on the hoverboards.
// On the roads, once it rains, puddles gather in the hollows (`puddleLayer`).
// Rain on the snow turns it into slush (`slushLayer`).
// The grip it costs is in systems/Grime (groundGrip).
import * as THREE from 'three';

/** The snow lying now (0..1), set by Environment every frame; on the roads (the plows clear them). */
export const snowLayer = { value: 0 };
export const snowRoadLayer = { value: 0 };
/** How soaked by the rain the snow lying there is (0..1): slush, grey, wet and holed. */
export const slushLayer = { value: 0 };
/** Puddles on the roads (0..1). */
export const puddleLayer = { value: 0 };

const done = new WeakSet<THREE.Material>();

/** Adds the snow layer to a material (once). `amount`: 1 on land and pavements, less on roads; `road`: it follows the roads' snow (cleared by the plows); `above`: only higher than this (m, world: a roof, not the floors under it). */
export function addSnowLayer(mat: THREE.MeshStandardMaterial, amount = 1, road = false, above = -1e4) {
  if (done.has(mat)) return;
  done.add(mat);
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.call(mat, shader, renderer);
    shader.uniforms.uSnowCover = road ? snowRoadLayer : snowLayer;
    shader.uniforms.uSnowAmount = { value: amount };
    shader.uniforms.uSnowAbove = { value: above };
    shader.uniforms.uSlush = slushLayer;
    if (road) shader.uniforms.uPuddle = puddleLayer;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSnowW;\nvarying float vSnowUp;')
      .replace('#include <project_vertex>', `#include <project_vertex>
  {
    vec4 sw = vec4(transformed, 1.0);
    vec3 sn = objectNormal;
    #ifdef USE_INSTANCING
      sw = instanceMatrix * sw;
      sn = mat3(instanceMatrix) * sn;
    #endif
    sw = modelMatrix * sw;
    vSnowW = sw.xyz;
    // (some ground is drawn with its faces wound the other way: flat either way counts)
    vSnowUp = abs(normalize(mat3(modelMatrix) * sn).y);
  }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uSnowCover;
uniform float uSnowAmount;
uniform float uSnowAbove;
uniform float uSlush;
${road ? 'uniform float uPuddle;' : ''}
varying vec3 vSnowW;
varying float vSnowUp;
float tzSnowHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float tzSnowNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(tzSnowHash(i), tzSnowHash(i + vec2(1.0, 0.0)), f.x), mix(tzSnowHash(i + vec2(0.0, 1.0)), tzSnowHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  float tzSnow = 0.0, tzWetSnow = 0.0;
  ${road ? PUDDLES : ''}
  if (uSnowCover > 0.001) {
    float patchy = tzSnowNoise(vSnowW.xz * 0.12) * 0.6 + tzSnowNoise(vSnowW.xz * 0.9) * 0.4;
    // (it covers the flat ground first, the patches last; nothing on walls)
    float cover = uSnowCover * uSnowAmount * 1.25 - (1.0 - patchy) * 0.45;
    tzSnow = clamp(cover, 0.0, 1.0) * smoothstep(0.55, 0.85, vSnowUp) * step(uSnowAbove, vSnowW.y);
    // (rained on: slush, grey and lumpy, the ground showing through its holes; dirtier on the roads)
    float lump = 0.5;
    if (uSlush > 0.01) {
      lump = tzSnowNoise(vSnowW.xz * 1.7 + 3.7) * 0.5 + tzSnowNoise(vSnowW.xz * 5.3) * 0.32 + tzSnowNoise(vSnowW.xz * 14.0) * 0.18;
      tzWetSnow = uSlush * ${road ? '1.0' : '0.5'};
      tzSnow *= 1.0 - tzWetSnow * 0.9 * smoothstep(0.52, 0.34, lump);
    }
    vec3 slushCol = mix(vec3(0.17, 0.18, 0.195), vec3(0.55, 0.585, 0.64), smoothstep(0.36, 0.7, lump));
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.88, 0.91, 0.95), slushCol, tzWetSnow), tzSnow);
  }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  ${road ? 'roughnessFactor = mix(roughnessFactor, 0.05, tzPuddle * (1.0 - tzSnow));' : ''}
  roughnessFactor = mix(roughnessFactor, mix(0.92, 0.3, tzWetSnow), tzSnow);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
  metalnessFactor *= 1.0 - tzSnow;`);
  };
  // (the variants are not the same program)
  mat.customProgramCacheKey = () => `snow${road ? 'R' : ''}${key}`;
  mat.needsUpdate = true;
}

// (water in the hollows of the tarmac: dark and smooth as a mirror)
const PUDDLES = `float tzPuddle = 0.0;
  if (uPuddle > 0.001) {
    float hollow = tzSnowNoise(vSnowW.xz * 0.21 + 7.3) * 0.65 + tzSnowNoise(vSnowW.xz * 0.83) * 0.35;
    tzPuddle = smoothstep(0.72 - 0.16 * uPuddle, 0.79 - 0.16 * uPuddle, hollow) * uPuddle * smoothstep(0.9, 0.99, vSnowUp);
    diffuseColor.rgb *= 1.0 - 0.5 * tzPuddle;
  }`;

/**
 * Snow on a vehicle: a film on its own surfaces (roof, bonnet, boot, a dusting
 * on the panes), in patches that grow together and move with it. `from`:
 * 'instance' (each car's amount in its geometry's attribute aSnow) or a shared
 * value (one model drawn alone). `most`: how much of it holds there.
 */
export function addVehicleSnow(mat: THREE.MeshStandardMaterial, most = 1, from: 'instance' | { value: number } = 'instance') {
  if (done.has(mat)) return;
  done.add(mat);
  const own = from === 'instance', prev = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.call(mat, shader, renderer);
    if (from !== 'instance') shader.uniforms.uCarSnow = from;
    shader.uniforms.uSnowMost = { value: most };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${own ? 'attribute float aSnow;' : 'uniform float uCarSnow;'}\nvarying vec3 vCarP;\nvarying float vCarUp;\nvarying float vCarSnow;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
  vCarP = position;
  vCarUp = normalize(objectNormal).y;
  vCarSnow = ${own ? 'aSnow' : 'uCarSnow'};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uSnowMost;
varying vec3 vCarP;
varying float vCarUp;
varying float vCarSnow;
float tzH(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float tzN(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(tzH(i), tzH(i + vec3(1,0,0)), f.x), mix(tzH(i + vec3(0,1,0)), tzH(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(tzH(i + vec3(0,0,1)), tzH(i + vec3(1,0,1)), f.x), mix(tzH(i + vec3(0,1,1)), tzH(i + vec3(1,1,1)), f.x), f.y), f.z);
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  float tzSnow = 0.0;
  if (vCarSnow > 0.01) {
    float n = tzN(vCarP * 3.0 + 3.1) * 0.55 + tzN(vCarP * 7.0) * 0.3 + tzN(vCarP * 17.0) * 0.15;
    // (thick on what is flat, thinner as it slopes; a light dusting low on the sides)
    float flat_ = smoothstep(0.3, 0.88, vCarUp);
    float amt = vCarSnow * uSnowMost;
    tzSnow = flat_ * smoothstep(1.0 - amt * 1.15, 1.0 - amt * 0.85, n + 0.28 * flat_ * amt);
    tzSnow = max(tzSnow, 0.4 * amt * smoothstep(-0.2, 0.1, vCarUp) * smoothstep(0.62, 0.2, vCarP.y) * smoothstep(0.35, 0.7, n));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.91, 0.95) * (0.84 + 0.2 * n), tzSnow);
  }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = mix(roughnessFactor, 0.92, tzSnow);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
  metalnessFactor *= 1.0 - tzSnow;`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
  #ifdef USE_CLEARCOAT
    material.clearcoat *= 1.0 - tzSnow;
  #endif`);
  };
  mat.customProgramCacheKey = () => `carsnow${own ? 'I' : 'U'}${key}`;
  mat.needsUpdate = true;
}
