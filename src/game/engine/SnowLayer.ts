// Snow lying on the ground and the roads: the city's tarmac, its pavements and
// grass, the highway and its land, Les Érables. One shared amount (the
// weather's snow cover, 0..1, building up while it snows and melting after);
// each material gets a white, slightly patchy layer on its faces that look up,
// a little thinner on the roads (the traffic packs it down), and turns matt
// under it (after the vertex colours: the green of a lawn does not tint it).
// The grip it costs is in systems/Grime (groundGrip).
import * as THREE from 'three';

/** The snow lying now (0..1), set by Environment every frame; on the roads (the plows clear them). */
export const snowLayer = { value: 0 };
export const snowRoadLayer = { value: 0 };

const done = new WeakSet<THREE.Material>();

/** Adds the snow layer to a material (once). `amount`: 1 on land and pavements, less on roads; `road`: it follows the roads' snow (cleared by the plows). */
export function addSnowLayer(mat: THREE.MeshStandardMaterial, amount = 1, road = false) {
  if (done.has(mat)) return;
  done.add(mat);
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.call(mat, shader, renderer);
    shader.uniforms.uSnowCover = road ? snowRoadLayer : snowLayer;
    shader.uniforms.uSnowAmount = { value: amount };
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
varying vec3 vSnowW;
varying float vSnowUp;
float tzSnowHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float tzSnowNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(tzSnowHash(i), tzSnowHash(i + vec2(1.0, 0.0)), f.x), mix(tzSnowHash(i + vec2(0.0, 1.0)), tzSnowHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  float tzSnow = 0.0;
  if (uSnowCover > 0.001) {
    float patchy = tzSnowNoise(vSnowW.xz * 0.12) * 0.6 + tzSnowNoise(vSnowW.xz * 0.9) * 0.4;
    // (it covers the flat ground first, the patches last; nothing on walls)
    float cover = uSnowCover * uSnowAmount * 1.25 - (1.0 - patchy) * 0.45;
    tzSnow = clamp(cover, 0.0, 1.0) * smoothstep(0.55, 0.85, vSnowUp);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.91, 0.95), tzSnow);
  }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = mix(roughnessFactor, 0.92, tzSnow);`);
  };
  mat.needsUpdate = true;
}
