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
// Round the player the snow keeps its tracks and the puddles their ripples (the
// maps of GroundTracks): hollows, piled-up edges, the road showing through; the
// fresh snow glitters where a crystal mirrors the sun (after wobble-fx/snow, MIT,
// © 2026 dxu, docs/licences/wobble-fx.txt).
// In the cold the water on the ground turns to ice (`iceLayer`): sheets of it,
// the same ones as those the boards and the cars slide on (systems/Climate).
// The grip it costs is in systems/Grime (groundGrip), its drag in systems/snowRide.
import * as THREE from 'three';
import { ICE_EDGE, ICE_N, ICE_TILE, icePattern } from '../../systems/Climate';

/** The snow lying now (0..1), set by Environment every frame; on the roads (the plows clear them). */
export const snowLayer = { value: 0 };
export const snowRoadLayer = { value: 0 };
/** How soaked by the rain the snow lying there is (0..1): slush, grey, wet and holed. */
export const slushLayer = { value: 0 };
/** Puddles on the roads (0..1). */
export const puddleLayer = { value: 0 };

/** How much of the ground is under ice (0..1), and where its sheets are (systems/Climate, made the first time it is needed). */
export const iceLayer = { value: 0 };
const iceMap = { value: null as THREE.Texture | null };
function iceTexture(): { value: THREE.Texture | null } {
  if (!iceMap.value) {
    const t = iceMap.value = new THREE.DataTexture(icePattern(), ICE_N, ICE_N, THREE.RedFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.needsUpdate = true;
  }
  return iceMap;
}

/** The maps round the player (GroundTracks), read by every ground below. */
export const groundMaps = {
  /** Snow moved (m, r) and packed (a); the map's middle, 1 / its width, on (0, 1); its cell (m). */
  tracks: { value: null as THREE.Texture | null },
  trackWin: { value: new THREE.Vector4(0, 0, 1, 0) },
  trackCell: { value: 0.05 },
  /** Fresh snow (m) on the roads and beside them; the height (y) the maps are at. */
  depthRoad: { value: 0.09 },
  depthLand: { value: 0.09 },
  y: { value: 0 },
  ripples: { value: null as THREE.Texture | null },
  rippleWin: { value: new THREE.Vector4(0, 0, 1, 0) },
  rippleCell: { value: 0.08 },
  /** Towards the sun, and how much the snow glitters (0: not at all). */
  sun: { value: new THREE.Vector4(0, 1, 0, 0) },
};

/** Are the tracks, the ripples and the glitter in the materials at all? (not on the light qualities: their shader stays as short as before) */
let rich = false;
const layered: THREE.Material[] = [];
export function setGroundDetail(on: boolean) {
  if (on === rich) return;
  rich = on;
  for (const m of layered) m.needsUpdate = true;
}

const done = new WeakSet<THREE.Material>();

/** Adds the snow layer to a material (once). `white`: ground that is snow already (the mountain's): its white takes the tracks too. `amount`: 1 on land and pavements, less on roads; `road`: it follows the roads' snow (cleared by the plows); `above`: only higher than this (m, world: a roof, not the floors under it). */
export function addSnowLayer(mat: THREE.MeshStandardMaterial, amount = 1, road = false, above = -1e4, white = false) {
  if (done.has(mat)) return;
  done.add(mat);
  layered.push(mat);
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.call(mat, shader, renderer);
    shader.uniforms.uSnowCover = road ? snowRoadLayer : snowLayer;
    shader.uniforms.uSnowAmount = { value: amount };
    shader.uniforms.uSnowAbove = { value: above };
    shader.uniforms.uSlush = slushLayer;
    shader.uniforms.uIce = iceLayer;
    shader.uniforms.uIceMap = iceTexture();
    if (road) shader.uniforms.uPuddle = puddleLayer;
    if (rich) {
      const G = groundMaps;
      Object.assign(shader.uniforms, {
        uTracks: G.tracks, uTrackWin: G.trackWin, uTrackCell: G.trackCell, uTrackY: G.y, uSnowDeep: road ? G.depthRoad : G.depthLand, uSnowSun: G.sun,
        ...(road ? { uRipples: G.ripples, uRippleWin: G.rippleWin, uRippleCell: G.rippleCell } : {}),
      });
    }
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
uniform float uIce;
uniform sampler2D uIceMap;
${road ? 'uniform float uPuddle;' : ''}
${rich ? 'uniform sampler2D uTracks;\nuniform vec4 uTrackWin, uSnowSun;\nuniform float uTrackCell, uTrackY, uSnowDeep;' : ''}
${road && rich ? 'uniform sampler2D uRipples;\nuniform vec4 uRippleWin;\nuniform float uRippleCell;' : ''}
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
  ${rich ? '// (relief of the ground: how it climbs along x and z)\n  float tzGlint = 0.0;\n  vec2 tzRelief = vec2(0.0);' : ''}
  ${road ? puddles(rich) : ''}
  ${white && rich ? 'float tzWhite = smoothstep(0.55, 0.78, min(diffuseColor.r, diffuseColor.g)) * smoothstep(0.35, 0.7, vSnowUp);' : ''}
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
    ${rich ? TRACKS('tzSnow') + (road ? 'tzSnow *= smoothstep(0.02, 0.4, tzLeft);' : 'tzSnow *= 0.5 + 0.5 * smoothstep(0.0, 0.45, tzLeft);') : ''}
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.88, 0.91, 0.95), slushCol, tzWetSnow)${rich ? ' * tzShade' : ''}, tzSnow);
    ${rich ? GLINTS : ''}
  }${white && rich ? `
  // (snow all year: its own white keeps the tracks)
  if (tzSnow < 0.5 && tzWhite > 0.02) {
    ${TRACKS('tzWhite')}
    diffuseColor.rgb *= tzShade;
  }` : ''}
  ${ICE(rich)}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  ${road ? 'roughnessFactor = mix(roughnessFactor, 0.05, tzPuddle * (1.0 - tzSnow));' : ''}
  roughnessFactor = mix(roughnessFactor, mix(0.92, 0.3, tzWetSnow), tzSnow);
  roughnessFactor = mix(roughnessFactor, 0.09, tzIce);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
  metalnessFactor *= 1.0 - tzSnow;`);
    if (rich) shader.fragmentShader = shader.fragmentShader
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  if (tzRelief != vec2(0.0)) normal = normalize(normal - (viewMatrix * vec4(tzRelief.x, 0.0, tzRelief.y, 0.0)).xyz);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += vec3(1.0, 0.97, 0.9) * tzGlint;`);
  };
  // (the variants are not the same program)
  mat.customProgramCacheKey = () => `snow${road ? 'R' : ''}${white ? 'W' : ''}${rich ? '+' : ''}${key}`;
  mat.needsUpdate = true;
}

// (sheets of ice: a pale veil, blue on the tarmac, smooth as glass; near ones: white
// cracks and trapped air, a frosted edge)
const ICE = (fine: boolean) => `float tzIce = 0.0;
  if (uIce > 0.02 && vSnowUp > 0.8) {
    float sheet = texture2D(uIceMap, vSnowW.xz / ${ICE_TILE.toFixed(1)}).r;
    float t = 1.0 - uIce * ${(1 + ICE_EDGE).toFixed(3)};
    tzIce = clamp((sheet - t) / ${ICE_EDGE.toFixed(3)}, 0.0, 1.0) * step(uSnowAbove, vSnowW.y);
    vec3 iceCol = mix(vec3(0.3, 0.39, 0.48), vec3(0.66, 0.78, 0.88), tzSnow);
    ${fine ? `float eyeD = distance(vSnowW, cameraPosition);
    if (tzIce > 0.02 && eyeD < 40.0) {
      // (cracks: where the noise crosses its middle; trapped air: small pale blobs)
      float a = tzSnowNoise(vSnowW.xz * 0.9 + 11.0) + 0.35 * tzSnowNoise(vSnowW.xz * 3.7) - 0.67, b = tzSnowNoise(vSnowW.xz * 1.7 + 41.0) + 0.3 * tzSnowNoise(vSnowW.xz * 6.1 + 5.0) - 0.65;
      float crack = max(smoothstep(0.02, 0.0, abs(a)), 0.7 * smoothstep(0.016, 0.0, abs(b)));
      float air = smoothstep(0.74, 0.86, tzSnowNoise(vSnowW.xz * 4.3 + 2.0));
      float rim = smoothstep(1.0, 0.3, tzIce);
      iceCol += vec3(0.42, 0.45, 0.46) * max(max(crack * 0.8, air * 0.45), rim * 0.55) * smoothstep(40.0, 14.0, eyeD);
    }` : ''}
    diffuseColor.rgb = mix(diffuseColor.rgb, iceCol, tzIce * ${fine ? '0.5' : '0.42'});
  }`;
// (the tracks round the player: seen a little in depth, their walls catching or losing the light)
const TRACKS = (hold: string) => `float tzLeft = 1.0;
    vec3 tzShade = vec3(1.0);
    if (uTrackWin.w > 0.0 && ${hold} > 0.02 && abs(vSnowW.y - uTrackY) < 2.6) {
      vec2 tp = (vSnowW.xz - uTrackWin.xy) * uTrackWin.z;
      float edge = smoothstep(0.5, 0.44, max(abs(tp.x), abs(tp.y)));
      if (edge > 0.0) {
        tp += 0.5;
        vec3 eye = vSnowW - cameraPosition;
        // (one step along the look down into the hollow)
        tp += eye.xz / min(eye.y, -0.25 * length(eye.xz) - 0.05) * texture2D(uTracks, tp).r * uTrackWin.z;
        float e = uTrackCell * uTrackWin.z * 0.9;
        float h = texture2D(uTracks, tp).r;
        vec2 up = vec2(texture2D(uTracks, tp + vec2(e, 0.0)).r - texture2D(uTracks, tp - vec2(e, 0.0)).r,
                       texture2D(uTracks, tp + vec2(0.0, e)).r - texture2D(uTracks, tp - vec2(0.0, e)).r) / (1.8 * uTrackCell);
        tzRelief += up * edge * ${hold} * 1.9;
        tzLeft = mix(1.0, clamp(1.0 + h / max(uSnowDeep, 0.03), 0.0, 1.0), edge);
        // (less sky reaches the bottom of a hollow, and it is bluer)
        float low = smoothstep(0.0, 0.09, -h) * edge * ${hold};
        tzShade = mix(vec3(1.0), vec3(0.42, 0.51, 0.66), low);
      }
    }`;
// (a crystal here and there mirrors the sun into the eye; cells twice as large twice as far)
const GLINTS = `if (uSnowSun.w > 0.01 && tzWetSnow < 0.4) {
      vec3 eye = cameraPosition - vSnowW;
      float far = length(eye);
      if (far < 26.0) {
        float cell = 0.016 * exp2(floor(log2(max(far, 1.0))));
        vec2 g = vSnowW.xz / cell, c = mod(floor(g), 289.0);
        float a = tzSnowHash(c), b = tzSnowHash(c + 37.2);
        vec2 at = fract(g) - vec2(0.25 + 0.5 * a, 0.25 + 0.5 * b);
        float turn = 6.2832 * tzSnowHash(c + 11.9), lie = tzSnowHash(c + 71.3) * 1.1;
        vec3 face = normalize(vec3(cos(turn) * lie, 1.0, sin(turn) * lie));
        float lined = dot(face, normalize(uSnowSun.xyz + eye / far));
        tzGlint = smoothstep(0.985, 1.0, lined) * smoothstep(0.26, 0.05, length(at)) * uSnowSun.w * tzSnow * smoothstep(26.0, 14.0, far) * (0.4 + 5.0 * b * b * b * b);
      }
    }`;

// (water in the hollows of the tarmac: dark and smooth as a mirror; rippled by what goes through it)
const puddles = (ripples: boolean) => `float tzPuddle = 0.0;
  if (uPuddle > 0.001) {
    float hollow = tzSnowNoise(vSnowW.xz * 0.21 + 7.3) * 0.65 + tzSnowNoise(vSnowW.xz * 0.83) * 0.35;
    tzPuddle = smoothstep(0.72 - 0.16 * uPuddle, 0.79 - 0.16 * uPuddle, hollow) * uPuddle * smoothstep(0.9, 0.99, vSnowUp);
    diffuseColor.rgb *= 1.0 - 0.5 * tzPuddle;
    ${ripples ? `if (uRippleWin.w > 0.0 && tzPuddle > 0.02 && abs(vSnowW.y - uTrackY) < 2.6) {
      vec2 rp = (vSnowW.xz - uRippleWin.xy) * uRippleWin.z + 0.5;
      float re = uRippleCell * uRippleWin.z;
      if (all(greaterThan(rp, vec2(0.02))) && all(lessThan(rp, vec2(0.98)))) tzRelief += vec2(texture2D(uRipples, rp + vec2(re, 0.0)).r - texture2D(uRipples, rp - vec2(re, 0.0)).r,
        texture2D(uRipples, rp + vec2(0.0, re)).r - texture2D(uRipples, rp - vec2(0.0, re)).r) / (2.0 * uRippleCell) * tzPuddle;
    }` : ''}
  }`;

/** The snow and the ice on a car in one number (its attribute aSnow): the ice in steps of 1/50. */
export const packFilm = (snow: number, ice: number) => 2 * Math.round(Math.max(0, Math.min(1, ice)) * 50) + Math.max(0, Math.min(1, snow));

/**
 * Snow on a vehicle: a film on its own surfaces (roof, bonnet, boot, a dusting
 * on the panes), in patches that grow together and move with it. `from`:
 * 'instance' (each car's amount in its geometry's attribute aSnow) or a shared
 * value (one model drawn alone). `most`: how much of it holds there.
 * The ice of a freezing rain with it: a glassy skin that runs down the sides
 * in icicles, frosted over the panes.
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
      .replace('#include <common>', `#include <common>\n${own ? 'attribute float aSnow;' : 'uniform float uCarSnow;'}\nvarying vec3 vCarP;\nvarying float vCarUp;\nvarying float vCarSnow;
varying float vCarIce;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
  vCarP = position;
  vCarUp = normalize(objectNormal).y;
  ${own ? 'vCarIce = floor(aSnow * 0.5) / 50.0;\n  vCarSnow = aSnow - 2.0 * floor(aSnow * 0.5);' : 'vCarIce = 0.0;\n  vCarSnow = uCarSnow;'}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uSnowMost;
varying vec3 vCarP;
varying float vCarUp;
varying float vCarSnow;
varying float vCarIce;
float tzH(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float tzN(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(tzH(i), tzH(i + vec3(1,0,0)), f.x), mix(tzH(i + vec3(0,1,0)), tzH(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(tzH(i + vec3(0,0,1)), tzH(i + vec3(1,0,1)), f.x), mix(tzH(i + vec3(0,1,1)), tzH(i + vec3(1,1,1)), f.x), f.y), f.z);
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  float carSnow = vCarSnow, carIce = vCarIce;
  float tzSnow = 0.0;
  if (carSnow > 0.01) {
    float n = tzN(vCarP * 3.0 + 3.1) * 0.55 + tzN(vCarP * 7.0) * 0.3 + tzN(vCarP * 17.0) * 0.15;
    // (thick on what is flat, thinner as it slopes; a light dusting low on the sides)
    float flat_ = smoothstep(0.3, 0.88, vCarUp);
    float amt = carSnow * uSnowMost;
    tzSnow = flat_ * smoothstep(1.0 - amt * 1.15, 1.0 - amt * 0.85, n + 0.28 * flat_ * amt);
    tzSnow = max(tzSnow, 0.4 * amt * smoothstep(-0.2, 0.1, vCarUp) * smoothstep(0.62, 0.2, vCarP.y) * smoothstep(0.35, 0.7, n));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.91, 0.95) * (0.84 + 0.2 * n), tzSnow);
  }
  float tzIce = 0.0;
  if (carIce > 0.01) {
    // (a clear skin: icicles down the sides, thicker towards the bottom; soft frost and a few cracks on what is flat)
    float run = tzN(vec3(vCarP.x * 13.0, vCarP.y * 1.3, vCarP.z * 13.0)), veil = smoothstep(0.25, 0.85, tzN(vCarP * 1.7 + 9.0) * 0.7 + tzN(vCarP * 4.3) * 0.3);
    float crack = smoothstep(0.025, 0.0, abs(tzN(vCarP * 2.9 + 21.0) - 0.5));
    float side = smoothstep(0.5, 0.2, abs(vCarUp));
    float white = max(side * smoothstep(0.55, 0.85, run + 0.2 * smoothstep(1.3, 0.3, vCarP.y)), (1.0 - 0.6 * side) * (0.5 * veil + 0.35 * crack));
    tzIce = carIce * (1.0 - tzSnow);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.7, 0.82, 0.92), tzIce * (0.16 + 0.62 * white));
  }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = mix(mix(roughnessFactor, 0.92, tzSnow), 0.12, tzIce * 0.85);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
  metalnessFactor *= (1.0 - tzSnow) * (1.0 - 0.6 * tzIce);`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
  #ifdef USE_CLEARCOAT
    material.clearcoat *= 1.0 - tzSnow;
  #endif`);
  };
  mat.customProgramCacheKey = () => `carsnow${own ? 'I' : 'U'}${key}`;
  mat.needsUpdate = true;
}
