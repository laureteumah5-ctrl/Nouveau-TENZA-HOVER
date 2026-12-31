// Sky, sun/moon, day-night cycle, weather (clear / rain / fog), wet roads,
// city lighting (windows, street lamps, neon) and a small pool of dynamic
// point lights that follow the nearest lamps (constant light count → no
// shader recompilation, unlike the ~45 permanent lights of the original).
import { puddleLayer, snowLayer, snowRoadLayer, iceLayer, slushLayer } from './SnowLayer';
import { DRY_ROAD, airStep, frostOf, glazeStep, roadIceStep, skyTemp, waterIceStep, type RoadIce } from '../../systems/Climate';
import { groundWaterStep, rainMelt, type GroundWater } from '../../systems/Grime';
import * as THREE from 'three';
import type { WeatherType } from '../../types';
import { MAX_DYNAMIC_LIGHTS, QualityProfile } from './quality';
import { WeatherFx, wander } from './WeatherFx';
import { SKYBOX_HORIZON, SKYBOX_IDS, skyboxUrl, skyboxWeights, type SkyboxId, type SkyboxMode } from '../../data/skybox';

interface SkyKey {
  h: number;
  top: THREE.Color;
  horizon: THREE.Color;
  sun: THREE.Color;
  sunI: number;
  hemiI: number;
  ground: THREE.Color;
}

const key = (h: number, top: number, horizon: number, sun: number, sunI: number, hemiI: number, ground: number): SkyKey => ({
  h, top: new THREE.Color(top), horizon: new THREE.Color(horizon), sun: new THREE.Color(sun), sunI, hemiI, ground: new THREE.Color(ground),
});

const SKY_KEYS: SkyKey[] = [
  key(0, 0x03060f, 0x0b1328, 0x8fa8ff, 0.22, 0.28, 0x05070c),
  key(4.8, 0x050a1a, 0x141a36, 0x8fa8ff, 0.2, 0.28, 0x05070c),
  key(6.0, 0x1e3a6e, 0xf59e6b, 0xffb070, 0.9, 0.5, 0x2a2016),
  key(7.5, 0x2f6fc4, 0xf6d6a8, 0xffe2b8, 2.0, 0.8, 0x3a3226),
  key(10, 0x1f6fd1, 0xa9d4f5, 0xfff6e8, 2.8, 1.0, 0x4a4436),
  key(15, 0x1f6fd1, 0xb3dbf7, 0xfff3e0, 2.7, 1.0, 0x4a4436),
  key(17.8, 0x2c3f8f, 0xf7a35c, 0xff9a4a, 1.6, 0.7, 0x3a2a20),
  key(19.2, 0x1b1f4d, 0xd9674a, 0xff7040, 0.6, 0.45, 0x1f1612),
  key(20.3, 0x080c20, 0x1c2242, 0x9db4ff, 0.25, 0.3, 0x06080e),
  key(24, 0x03060f, 0x0b1328, 0x8fa8ff, 0.22, 0.28, 0x05070c),
];

function sampleSky(hour: number, out: SkyKey) {
  let a = SKY_KEYS[0], b = SKY_KEYS[1];
  for (let i = 0; i < SKY_KEYS.length - 1; i++) {
    if (hour >= SKY_KEYS[i].h && hour <= SKY_KEYS[i + 1].h) {
      a = SKY_KEYS[i];
      b = SKY_KEYS[i + 1];
      break;
    }
  }
  const t = (hour - a.h) / Math.max(1e-4, b.h - a.h);
  out.top.copy(a.top).lerp(b.top, t);
  out.horizon.copy(a.horizon).lerp(b.horizon, t);
  out.sun.copy(a.sun).lerp(b.sun, t);
  out.ground.copy(a.ground).lerp(b.ground, t);
  out.sunI = a.sunI + (b.sunI - a.sunI) * t;
  out.hemiI = a.hemiI + (b.hemiI - a.hemiI) * t;
}

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * p;
  gl_Position.z = gl_Position.w; // always at the far plane
}`;

const SKY_FRAG = /* glsl */ `
uniform vec3 topColor;
uniform vec3 horizonColor;
uniform vec3 groundColor;
uniform vec3 sunDir;
uniform vec3 sunColor;
uniform float night;
uniform float overcast;
uniform float time;
// the painted skies (data/skybox): two pictures crossfading over the gradient
uniform sampler2D panoA;
uniform sampler2D panoB;
uniform float panoMix;
uniform float panoAmt;
uniform float panoHzA;
uniform float panoHzB;
uniform float panoYaw;
uniform float panoLight;
// the haze (the colour of the fog) the sky fades into; a lightning flash in the clouds
uniform vec3 hazeColor;
uniform float haze;
uniform float dense;
uniform float storm;
uniform float flash;
// golden hour: the sky turns gold, most of all low down
uniform float gold;
varying vec3 vDir;
// (a panorama round the horizon: its bottom edge a little below it, its top at the zenith)
vec2 panoUv(vec3 d, float hz) {
  float e = asin(clamp(d.y, -1.0, 1.0)) / 1.5707963;
  float u = fract(atan(d.z, d.x) / 6.2831853 + 0.5 + panoYaw);
  float v = e >= 0.0 ? hz + (1.0 - hz) * pow(e, 0.8) : hz + e * 2.5 * hz;
  return vec2(u, clamp(v, 0.002, 0.998));
}
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(horizonColor, topColor, pow(clamp(h, 0.0, 1.0), 0.55));
  col = mix(col, groundColor, smoothstep(0.0, -0.12, h));
  if (panoAmt > 0.001) {
    vec3 pa = texture2D(panoA, panoUv(d, panoHzA)).rgb;
    vec3 pb = panoMix > 0.001 ? texture2D(panoB, panoUv(d, panoHzB)).rgb : pa;
    vec3 p = mix(pa, pb, panoMix) * panoLight;
    p = mix(p, groundColor, smoothstep(-0.02, -0.2, h));
    // (a storm: the painted sky goes behind the clouds)
    col = mix(col, p, panoAmt * (1.0 - 0.85 * storm));
  }
  float sd = max(dot(d, normalize(sunDir)), 0.0);
  float disc = smoothstep(0.9993, 0.9997, sd);
  col += sunColor * (pow(sd, 90.0) * 0.6 + disc * 2.0) * (1.0 - overcast * 0.85);
  // Moon on the opposite side at night
  float md = max(dot(d, normalize(-sunDir)), 0.0);
  col += vec3(0.8, 0.85, 1.0) * smoothstep(0.9990, 0.9995, md) * night * (1.0 - overcast);
  // Stars
  if (night > 0.01 && h > 0.0) {
    vec3 cell = floor(d * 220.0);
    float s = hash(cell);
    float tw = 0.6 + 0.4 * sin(time * 2.0 + s * 40.0);
    col += vec3(step(0.9965, s) * tw * night * (1.0 - overcast) * smoothstep(0.0, 0.25, h));
  }
  col *= mix(vec3(1.0), vec3(1.22, 0.9, 0.58), gold * (1.0 - smoothstep(0.0, 0.8, h) * 0.6));
  col = mix(col, vec3(dot(col, vec3(0.3, 0.5, 0.2))) * 0.8 + horizonColor * 0.15, overcast * 0.7);
  if (storm > 0.001) {
    // (heavy grey clouds, darker overhead)
    vec3 st = horizonColor * vec3(0.92, 0.97, 1.05) * mix(0.95, 0.5, smoothstep(0.0, 0.7, h));
    col = mix(col, st, storm * 0.8);
  }
  col += vec3(0.32, 0.36, 0.52) * flash * (0.35 + 0.65 * smoothstep(-0.05, 0.5, h));
  {
    // (as the fog shows on the buildings: tone mapped, in the screen's colours)
    vec3 hz = hazeColor;
    #ifdef TONE_MAPPING
      hz = toneMapping(hz);
    #endif
    hz = linearToOutputTexel(vec4(hz, 1.0)).rgb;
    float low = exp(-max(h, 0.0) * 7.0);
    // (the horizon is always in the haze: the far buildings, lost in the fog, melt into it
    // instead of standing as a pale skyline on the blue; below it, the haze too, no bare ground)
    float band = 1.0 - smoothstep(0.03, 0.32, h);
    col = mix(col, hz, clamp(max(haze * mix(low, 1.0, dense), band), 0.0, 1.0));
  }
  gl_FragColor = vec4(col, 1.0);
}`;

export interface CityLightingRefs {
  facadeMaterials: THREE.MeshStandardMaterial[];
  groundMaterials: THREE.MeshStandardMaterial[];
  neonMaterial: THREE.MeshBasicMaterial;
  lampMaterials: THREE.MeshBasicMaterial[];
  lightPoolMaterial: THREE.MeshBasicMaterial;
  /** Ground that only whitens under the snow (the land round the highway, Les Érables). */
  snowMaterials?: THREE.MeshStandardMaterial[];
  beaconMaterial: THREE.MeshBasicMaterial;
  railGlowMaterial: THREE.MeshStandardMaterial;
}

const WARM_SUN = new THREE.Color(0xffc98a), WARM_SKY = new THREE.Color(0xffe2bd), WARM_GROUND = new THREE.Color(0x9a8a5a);
/** The low sun of the golden hour. */
const GOLD = new THREE.Color(0xffab4d);
const BLIZZARD_FOG = new THREE.Color(0xdfe5ec);

/** A lightning strike: where, and how far (m), for the thunder that follows. */
export interface Strike { x: number; z: number; dist: number }
/** The least time between two flashes (s): never a strobe. */
const FLASH_GAP = 5;

export class Environment {
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  ambient: THREE.AmbientLight;
  fog: THREE.Fog;
  nightFactor = 0;
  /** Les Érables: 0 (elsewhere) … 1 (in the neighbourhood): a warm, soft late-afternoon light. */
  warmth = 0;
  wetness = 0;
  fogFactor = 0;
  rainFactor = 0;
  /** Snow: falling now (0 … 1), and lying on the ground (it builds up and melts slowly). */
  snowFactor = 0;
  snowCover = 0;
  /** The blizzard weather (0 … 1): snow falling hard on a strong wind, the view closing in. */
  blizzardFactor = 0;
  /**
   * Deep snow (0 … 1): once the ground is white, a snowfall that goes on
   * keeps piling up (a blizzard past 0.5); it melts slowly after.
   */
  snowDepth = 0;
  /** How much of the roads the snowplows have cleared (0 … 1): new snow covers them again. */
  roadClear = 0;
  /** The temperature the season gives now (set by the engine; systems/Climate), and the air's (°C): it follows it and the sky. */
  natural = 8;
  air = 8;
  /** Freezing rain (0 … 1; `rainFactor` counts it too). */
  freezeFactor = 0;
  /** The ice on the roads and the water on them that may freeze; on the ponds and the fountains; on what stands outside (0 … 1). */
  roadIce: RoadIce = { ...DRY_ROAD };
  waterIce = 0;
  glaze = 0;
  /** Water standing on the roads after hard rain, and how much of the snow lying there it has turned to slush (0 … 1; systems/Grime). */
  ground: GroundWater = { water: 0, slush: 0 };
  /** Snowplows at work now (set by the engine): they clear the roads. */
  plowsAtWork = 0;
  /** Snow on the roads (0 … 1): the cover and the deep snow, less what the plows cleared. */
  get roadSnow(): number {
    return Math.min(1, this.snowCover + this.snowDepth * 0.5) * (1 - this.roadClear);
  }
  /** Deep snow left on the roads (0 … 1): it slows everyone down (jams) and costs grip. */
  get roadDeep(): number {
    return this.snowDepth * (1 - this.roadClear);
  }
  /** A blizzard: the blizzard weather, or a snowfall that goes on with the snow already deep. */
  get blizzard(): boolean {
    return this.blizzardFactor > 0.5 || (this.snowFactor > 0.5 && this.snowDepth > 0.5);
  }
  /** More view (m) when the camera is high up (the mountain road): the fog draws back. */
  extraView = 0;
  private weatherInitialised = false;
  private sky: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  private clouds: THREE.Mesh;
  private cloudMat: THREE.MeshBasicMaterial;
  private fx: WeatherFx;
  /** How hard it rains now (0 … 1): showers come and go under the rain weather. */
  rainStrength = 0;
  /** The wind's gusts (0 … 1), and the wind (m/s, x and z). */
  gust = 0;
  /** Towards the sun (the moon at night), and how much of the sun gets through (0 … 1). */
  readonly toSun = new THREE.Vector3(0, 1, 0);
  sunlight = 1;
  windX = 0;
  windZ = 0;
  /** Under a roof (set by the engine): nothing falls round the camera. */
  sheltered = false;
  /** In the metro: neither rain nor snow nor fog down there. */
  underground = false;
  private dry = 0;
  /** The strikes since the engine last asked (the thunder is played later). */
  private strikes: Strike[] = [];
  private flashT = 99;
  private skyFlash = 0;
  private pool: THREE.PointLight[] = [];
  private candidates: THREE.Vector3[] = [];
  private lastPoolUpdate = 0;
  private cur: SkyKey = key(12, 0, 0, 0, 1, 1, 0);
  private nextLightning = 6;
  private flashK = 0;
  private boltK = 0;
  private look = new THREE.Vector3();
  private envTarget: THREE.WebGLRenderTarget | null = null;
  private pmrem: THREE.PMREMGenerator;
  private envScene = new THREE.Scene();
  private envSkyMat: THREE.ShaderMaterial;
  private lastEnvHour = -10;
  private lastEnvWeather = '';
  /** The painted sky chosen in the settings (data/skybox). */
  skyboxMode: SkyboxMode = 'auto';
  private pano: Partial<Record<SkyboxId, { tex: THREE.Texture; horizon: THREE.Color; top: THREE.Color }>> = {};
  private panoW: Record<SkyboxId, number> = { matin: 0, midi: 0, soir: 0 };
  private panoAmt = 0;
  private panoLight = 1;
  private panoStarted = false;
  private panoSnapped = false;
  private envSkyAt = 0;
  private panoHorizon = new THREE.Color();
  private panoTop = new THREE.Color();
  private lastEnvSky = '';
  shadowRange = 70;

  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer, private quality: QualityProfile) {
    this.fog = new THREE.Fog(0xa9d4f5, 200, quality.viewDistance);
    scene.fog = this.fog;

    this.ambient = new THREE.AmbientLight(0xffffff, 0.15);
    scene.add(this.ambient);
    this.hemi = new THREE.HemisphereLight(0xbfdcff, 0x3a3226, 1.0);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.5);
    this.sun.castShadow = quality.shadows;
    this.configureShadows(quality);
    scene.add(this.sun);
    scene.add(this.sun.target);

    const uniforms = {
      topColor: { value: new THREE.Color() },
      horizonColor: { value: new THREE.Color() },
      groundColor: { value: new THREE.Color() },
      sunDir: { value: new THREE.Vector3(0, 1, 0) },
      sunColor: { value: new THREE.Color() },
      gold: { value: 0 },
      night: { value: 0 },
      overcast: { value: 0 },
      time: { value: 0 },
      panoA: { value: null as THREE.Texture | null },
      panoB: { value: null as THREE.Texture | null },
      panoMix: { value: 0 },
      panoAmt: { value: 0 },
      panoHzA: { value: 0.2 },
      panoHzB: { value: 0.2 },
      panoYaw: { value: 0 },
      panoLight: { value: 1 },
      hazeColor: { value: new THREE.Color() },
      haze: { value: 0 },
      dense: { value: 0 },
      storm: { value: 0 },
      flash: { value: 0 },
    };
    this.skyMat = new THREE.ShaderMaterial({ uniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 16), this.skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    scene.add(this.sky);

    // Environment map for reflections (glass towers, cars, board)
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envSkyMat = new THREE.ShaderMaterial({ uniforms: THREE.UniformsUtils.clone(uniforms), vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false });
    this.envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 24, 12), this.envSkyMat));

    // Cloud layer
    const cc = document.createElement('canvas');
    cc.width = cc.height = 256;
    const cx = cc.getContext('2d')!;
    cx.fillStyle = 'rgba(0,0,0,0)';
    cx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 90; i++) {
      const x = Math.random() * 256, y = Math.random() * 256, r = 12 + Math.random() * 38;
      const g = cx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.32)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      cx.fillStyle = g;
      for (const [ox, oy] of [[0, 0], [256, 0], [-256, 0], [0, 256], [0, -256]]) {
        cx.save();
        cx.translate(ox, oy);
        cx.beginPath();
        cx.arc(x, y, r, 0, Math.PI * 2);
        cx.fill();
        cx.restore();
      }
    }
    const ctex = new THREE.CanvasTexture(cc);
    ctex.wrapS = ctex.wrapT = THREE.RepeatWrapping;
    ctex.repeat.set(6, 6);
    this.cloudMat = new THREE.MeshBasicMaterial({ map: ctex, transparent: true, opacity: 0.5, depthWrite: false, fog: false });
    // (fading out before the camera's far plane cuts them: no line across the sky)
    this.cloudMat.onBeforeCompile = (sh) => {
      sh.vertexShader = 'varying vec2 vFromEye;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFromEye = position.xz;');
      sh.fragmentShader = 'varying vec2 vFromEye;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.a *= smoothstep(610.0, 260.0, length(vFromEye));');
    };
    this.clouds = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000).rotateX(Math.PI / 2), this.cloudMat);
    this.clouds.position.y = 320;
    this.clouds.renderOrder = -9;
    scene.add(this.clouds);

    // Rain, its rings on the ground, snowflakes, lightning
    this.fx = new WeatherFx(scene, renderer);
    this.setLightPoolSize(quality.dynamicLights);
    this.setParticles(quality);
  }

  /** How many raindrops, rings and snowflakes the quality draws (changed while playing too). */
  setParticles(q: QualityProfile) {
    this.fx.setCounts(q.rainParticles, q.rainRings, q.snowParticles);
  }

  /** The strikes since the last call. */
  drainStrikes(): Strike[] {
    const s = this.strikes;
    this.strikes = [];
    return s;
  }

  configureShadows(q: QualityProfile) {
    this.quality = q;
    this.sun.castShadow = q.shadows;
    this.shadowRange = q.shadowRange;
    const cam = this.sun.shadow.camera;
    cam.left = -q.shadowRange;
    cam.right = q.shadowRange;
    cam.top = q.shadowRange;
    cam.bottom = -q.shadowRange;
    cam.near = 1;
    cam.far = 600;
    cam.updateProjectionMatrix();
    if (this.sun.shadow.mapSize.x !== q.shadowMapSize) {
      this.sun.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;
    this.fog.far = q.viewDistance;
  }

  setLightPoolSize(n: number) {
    const count = Math.max(0, Math.min(MAX_DYNAMIC_LIGHTS, n));
    while (this.pool.length < count) {
      const l = new THREE.PointLight(0xffd9a0, 0, 48, 1.5); // wide warm pools under the lamps
      l.position.set(0, -100, 0);
      this.scene.add(l);
      this.pool.push(l);
    }
    while (this.pool.length > count) {
      const l = this.pool.pop()!;
      this.scene.remove(l);
      l.dispose();
    }
  }

  setLightCandidates(points: THREE.Vector3[]) {
    this.candidates = points;
  }

  update(dt: number, time: number, hour: number, weather: WeatherType, camera: THREE.Camera, player: THREE.Vector3, city: CityLightingRefs | null) {
    // --- Weather factors (smooth transitions) ----------------------------------
    const tgtRain = weather === 'rain' || weather === 'freezing' ? 1 : 0;
    const tgtFreeze = weather === 'freezing' ? 1 : 0;
    const tgtFog = weather === 'fog' ? 1 : weather === 'blizzard' ? 0.85 : weather === 'snow' ? 0.3 : 0;
    const tgtWet = weather === 'rain' ? 1 : weather === 'fog' || weather === 'freezing' ? 0.25 : 0;
    const tgtSnow = weather === 'snow' || weather === 'blizzard' ? 1 : 0;
    const tgtBliz = weather === 'blizzard' ? 1 : 0;
    if (!this.weatherInitialised) {
      // The weather loaded from the save applies immediately (no fade-in at start).
      this.weatherInitialised = true;
      this.rainFactor = tgtRain;
      this.snowFactor = this.snowCover = tgtSnow;
      this.snowDepth = tgtSnow * (0.3 + tgtBliz * 0.3);
      this.blizzardFactor = tgtBliz;
      this.fogFactor = tgtFog;
      this.wetness = tgtWet;
      this.ground = { water: (tgtRain - tgtFreeze) * 0.6, slush: 0 };
      this.freezeFactor = tgtFreeze;
      this.air = skyTemp(this.natural, weather);
      // (in the cold already: the ponds are frozen, the freezing rain has begun its work)
      this.waterIce = this.air < -7 ? 1 : 0;
      this.roadIce = { ice: Math.max(tgtFreeze * 0.7, tgtSnow * 0.45 * frostOf(this.air)), damp: tgtRain - tgtFreeze };
      this.glaze = tgtFreeze * 0.7;
    }
    this.air = airStep(this.air, skyTemp(this.natural, weather), dt);
    this.freezeFactor += (tgtFreeze - this.freezeFactor) * Math.min(1, dt * 0.5);
    this.rainFactor += (tgtRain - this.rainFactor) * Math.min(1, dt * 0.6);
    this.snowFactor += (tgtSnow - this.snowFactor) * Math.min(1, dt * 0.5);
    this.blizzardFactor += (tgtBliz - this.blizzardFactor) * Math.min(1, dt * 0.4);
    // (what falls as water; the freezing rain turns to ice; the snow melts slower in the cold, faster in mild air)
    const liquid = this.rainStrength * (1 - 0.9 * this.freezeFactor), thaw = Math.max(0.4, Math.min(2, 0.9 + this.air * 0.07));
    // (the snow builds up on the ground over a few minutes, as hard as it falls — three times faster in a blizzard — and melts slowly once it has stopped)
    const hard = 1 + 2 * this.blizzardFactor;
    if (tgtSnow > this.snowCover) this.snowCover = Math.min(1, this.snowCover + dt * 0.006 * hard * Math.max(0.2, this.snowFactor));
    else this.snowCover = Math.max(0, this.snowCover - dt * 0.0035 * rainMelt(liquid) * thaw);
    // (deep snow: piling up once the ground is white, about 4 min to full depth — 1 min 40 in a blizzard; melting over ~10 min)
    if (tgtSnow > 0 && this.snowCover > 0.9) this.snowDepth = Math.min(1, this.snowDepth + dt * 0.0042 * (1 + 1.4 * this.blizzardFactor) * this.snowFactor);
    else if (tgtSnow === 0) this.snowDepth = Math.max(0, this.snowDepth - dt * 0.0017 * rainMelt(liquid) ** 2 * thaw);
    // (hard rain: water on the roads, and the snow soaked into slush)
    this.ground = groundWaterStep(this.ground, dt, { rain: liquid, snowFalling: this.snowFactor, snowCover: this.snowCover });
    // --- The cold: the water on the roads freezes, the ponds too; the freezing rain glazes everything (systems/Climate) ---
    const frost = frostOf(this.air);
    this.roadIce = roadIceStep(this.roadIce, dt, { temp: this.air, rain: liquid, freezing: this.freezeFactor, snowCover: this.snowCover, slush: this.ground.slush, plows: this.plowsAtWork });
    if (frost > 0) this.ground = { water: Math.max(0, this.ground.water - (dt * frost) / 25), slush: Math.max(0, this.ground.slush - (dt * frost) / 90) };
    this.waterIce = waterIceStep(this.waterIce, dt, this.air);
    this.glaze = glazeStep(this.glaze, dt, this.freezeFactor, this.air);
    iceLayer.value = this.roadIce.ice;
    // (the plows clear the roads, each one some; falling snow covers them again, faster in a blizzard)
    this.roadClear = Math.max(0, Math.min(1, this.roadClear + dt * (this.plowsAtWork * 0.0045 - 0.004 * this.snowFactor * (1 + 0.6 * this.blizzardFactor))));
    if (this.snowCover < 0.02 && this.snowDepth < 0.02) this.roadClear = 0;
    snowLayer.value = this.snowCover;
    snowRoadLayer.value = this.roadSnow;
    slushLayer.value = this.ground.slush;
    puddleLayer.value = this.wetness * this.quality.puddles;
    this.fogFactor += (tgtFog - this.fogFactor) * Math.min(1, dt * 0.5);
    this.wetness += (tgtWet - this.wetness) * Math.min(1, dt * (tgtWet > this.wetness ? 0.25 : 0.06));
    // --- The storm breathes: showers harder and lighter, the wind turning, in gusts ---
    const blow = Math.max(this.blizzardFactor, this.rainFactor * 0.75, this.snowFactor * 0.3);
    this.rainStrength = this.rainFactor * (0.5 + 0.5 * wander(time / 17, 1) ** 0.8);
    this.gust = blow * Math.min(1, 0.25 + 0.75 * wander(time / 5.5, 2) * (0.5 + 0.7 * wander(time / 23, 3)));
    const dir = 0.6 + (wander(time / 70, 4) - 0.5) * 2.2, speed = this.blizzardFactor * 7 + this.gust * (5 + 9 * this.blizzardFactor);
    this.windX = Math.cos(dir) * speed;
    this.windZ = Math.sin(dir) * speed;
    const overcast = Math.min(1, this.rainFactor * 0.9 + this.fogFactor * 0.7 + this.snowFactor * 0.55);

    // --- Sun position & sky ------------------------------------------------------
    sampleSky(((hour % 24) + 24) % 24, this.cur);
    const dayAngle = ((hour - 6) / 12) * Math.PI; // 0 at 6h, PI at 18h
    const elev = Math.sin(dayAngle);
    const azim = dayAngle * 0.9 - 0.6;
    const sunDir = new THREE.Vector3(Math.cos(azim) * Math.cos(Math.asin(Math.max(-1, Math.min(1, elev)))), elev, Math.sin(azim) * 0.6 + 0.4).normalize();
    this.nightFactor = THREE.MathUtils.clamp(1 - (elev + 0.08) / 0.3, 0, 1);
    const lightDir = elev > -0.05 ? sunDir : sunDir.clone().multiplyScalar(-1).setY(Math.abs(sunDir.y) + 0.35).normalize();

    this.toSun.copy(lightDir);
    this.sunlight = (1 - this.nightFactor) * (1 - overcast * 0.85);

    const u = this.skyMat.uniforms;
    u.topColor.value.copy(this.cur.top).lerp(new THREE.Color(0x5b6573), overcast * 0.6 * (1 - this.nightFactor * 0.7));
    u.horizonColor.value.copy(this.cur.horizon).lerp(new THREE.Color(this.fogFactor > 0.5 ? 0x9aa5b4 : 0x6b7684), overcast * 0.7 * (1 - this.nightFactor * 0.85));
    u.groundColor.value.copy(this.cur.ground);
    // (high up the mountain, below the horizon is the valley in the haze, not a dark ground)
    if (this.extraView > 0) u.groundColor.value.lerp(u.horizonColor.value, Math.min(0.9, this.extraView / 250));
    u.sunDir.value.copy(sunDir);
    u.sunColor.value.copy(this.cur.sun);
    u.night.value = this.nightFactor;
    u.overcast.value = overcast;
    u.time.value = time;
    const pano = this.updatePano(dt, ((hour % 24) + 24) % 24, u);
    // (by day the light under the painted sky takes a little of its colour)
    const panoDay = pano * (1 - this.nightFactor) * (1 - overcast);
    this.sky.position.copy(camera.position);

    const flash = this.updateLightning(dt, camera);
    this.sun.color.copy(this.cur.sun);
    // (golden hour in every world: a touch of gold all day, full gold when the sun is low;
    // Les Érables stay warm at noon too; by day only, the night stays the night)
    const low = THREE.MathUtils.clamp(1 - (elev - 0.1) / 0.65, 0, 1);
    const gold = low * (1 - this.nightFactor) * (1 - overcast * 0.8);
    const warm = Math.max(this.warmth, 0.2 + 0.8 * low) * (1 - this.nightFactor) * (1 - overcast * 0.6);
    u.gold.value = gold;
    if (warm > 0) this.sun.color.lerp(WARM_SUN, warm * 0.65);
    if (gold > 0) this.sun.color.lerp(GOLD, gold * 0.6);
    this.sun.intensity = this.cur.sunI * (1 - overcast * 0.65) + flash * 3;
    this.sun.position.set(player.x + lightDir.x * 300, lightDir.y * 300, player.z + lightDir.z * 300);
    this.sun.target.position.set(player.x, 0, player.z);
    this.hemi.color.copy(u.topColor.value).lerp(new THREE.Color(0xffffff), 0.35);
    this.hemi.groundColor.copy(this.cur.ground);
    if (warm > 0) {
      this.hemi.color.lerp(WARM_SKY, warm * 0.35);
      this.hemi.groundColor.lerp(WARM_GROUND, warm * 0.4);
    }
    if (panoDay > 0) this.hemi.color.lerp(this.panoTop, 0.18 * panoDay);
    if (gold > 0) this.hemi.color.lerp(GOLD, gold * 0.3);
    this.hemi.intensity = this.cur.hemiI * (1 - overcast * 0.3) + flash * 0.7;
    this.ambient.intensity = 0.08 + this.nightFactor * 0.18;

    // --- Fog --------------------------------------------------------------------
    // (up the mountain the view opens: the valley far below is seen through the haze)
    const vd = this.quality.viewDistance + this.extraView;
    const fogNear = THREE.MathUtils.lerp(vd * 0.35, 25, Math.max(this.fogFactor, this.rainFactor * 0.6));
    const fogFar = THREE.MathUtils.lerp(vd, this.fogFactor > this.rainFactor ? 150 : vd * 0.55, Math.max(this.fogFactor, this.rainFactor));
    this.fog.near = fogNear;
    this.fog.far = Math.max(fogNear + 20, fogFar);
    this.fog.color.copy(u.horizonColor.value).lerp(new THREE.Color(0xaab4c0), this.fogFactor * (1 - this.nightFactor * 0.93));
    if (warm > 0) this.fog.color.lerp(WARM_SKY, warm * 0.3);
    // (the haze far away the colour of the painted sky's horizon)
    if (panoDay > 0) this.fog.color.lerp(this.panoHorizon, 0.45 * panoDay);
    if (gold > 0) this.fog.color.lerp(GOLD, gold * 0.25);
    // (a blizzard: a white wall a few dozen metres away)
    if (this.blizzardFactor > 0.01) {
      const b = this.blizzardFactor;
      // (closing in with the gusts)
      this.fog.near = THREE.MathUtils.lerp(this.fog.near, 6, b);
      this.fog.far = THREE.MathUtils.lerp(this.fog.far, 92 - 38 * this.gust, b);
      this.fog.color.lerp(BLIZZARD_FOG, b * 0.7 * (1 - this.nightFactor * 0.96));
    }
    if (this.nightFactor > 0.5) this.fog.color.lerp(new THREE.Color(0x0b1020), (this.nightFactor - 0.5) * 1.2);
    if (flash > 0) this.fog.color.lerp(new THREE.Color(0x9fb0dc), flash * 0.35);
    if (this.underground) {
      this.fog.near = 200;
      this.fog.far = 500;
    }
    // (the sky meets the haze: the same colour at the horizon, all over in a thick fog — no pale towers on a black sky)
    u.hazeColor.value.copy(this.fog.color);
    u.haze.value = Math.min(1, Math.max(this.fogFactor * 1.4, this.rainFactor * 0.85, this.snowFactor * 0.9, this.nightFactor * 0.75));
    u.dense.value = Math.min(1, Math.max(0, this.fogFactor - 0.3) * 1.4);
    u.flash.value = this.skyFlash;
    u.storm.value = Math.min(1, Math.max(this.rainFactor * (0.75 + 0.25 * this.rainStrength), this.blizzardFactor, this.snowFactor * 0.7));

    // --- Clouds -----------------------------------------------------------------
    // (the painted skies have their own clouds: fewer of the drawn ones)
    this.cloudMat.opacity = (0.35 + overcast * 0.55) * (1 - 0.8 * pano * (1 - overcast)) * (1 - u.dense.value * 0.9);
    this.cloudMat.color.copy(this.cur.horizon).lerp(new THREE.Color(0xffffff), 0.5 - this.nightFactor * 0.4).lerp(new THREE.Color(0x4b5563), overcast * 0.6);
    if (this.cloudMat.map) this.cloudMat.map.offset.set(time * 0.002, time * 0.001);
    this.clouds.position.set(camera.position.x, 320, camera.position.z);

    // --- Rain, snow (drawn by the graphics card, see WeatherFx) -----------------------
    this.dry += ((this.sheltered ? 11 : 0) - this.dry) * Math.min(1, dt * 5);
    const out = this.underground ? 0 : 1;
    this.fx.update(dt, time, camera, {
      rain: this.rainStrength * out, snow: this.snowFactor * out, blizzard: this.blizzardFactor * out, windX: this.windX, windZ: this.windZ,
      ground: player.y, dry: this.dry < 0.3 ? 0 : this.dry, light: Math.min(1, 1 - this.nightFactor * 0.8 + flash * 0.6),
    });

    // --- City lighting -------------------------------------------------------------
    const night = this.nightFactor;
    const gloom = Math.min(1, night + overcast * 0.45);
    if (city) {
      for (const m of city.facadeMaterials) m.emissiveIntensity = 0.04 + gloom * 0.95;
      for (const m of city.groundMaterials) {
        m.roughness = THREE.MathUtils.lerp(0.88, 0.28, this.wetness);
        m.metalness = THREE.MathUtils.lerp(0.05, 0.35, this.wetness);
        // (the snow lying on it: the shared snow layer, see SnowLayer)
        m.color.setScalar(1 - this.wetness * 0.35);
        m.emissive.setScalar(0);
      }
      for (const m of city.snowMaterials ?? []) {
        m.color.setScalar(1);
        m.emissive.setScalar(0);
      }
      const flicker = 0.92 + Math.sin(time * 23) * 0.04 + Math.sin(time * 7) * 0.04;
      city.neonMaterial.color.setScalar((0.45 + gloom * 1.3) * flicker);
      const lampOn = gloom > 0.35;
      for (const lm of city.lampMaterials) lm.color.setHex(lampOn ? 0xfff1c1 : 0x3a3a3a);
      city.lightPoolMaterial.opacity = lampOn ? 0.7 * Math.min(1, (gloom - 0.35) * 2.5) : 0;
      const blink = Math.sin(time * 3.2) > 0.2;
      city.beaconMaterial.color.setHex(night > 0.3 ? (blink ? 0xff2020 : 0x330000) : 0x7f1d1d);
      city.railGlowMaterial.emissiveIntensity = 0.3 + gloom * 1.6;
    }

    // --- Dynamic light pool -------------------------------------------------------------
    if (time - this.lastPoolUpdate > 0.2) {
      this.lastPoolUpdate = time;
      const lampOn = gloom > 0.35;
      const n = this.pool.length;
      if (!lampOn || n === 0) {
        for (const l of this.pool) l.intensity = 0;
      } else {
        const best: { d: number; p: THREE.Vector3 }[] = [];
        for (const c of this.candidates) {
          const dx = c.x - player.x, dz = c.z - player.z;
          if (Math.abs(dx) > 70 || Math.abs(dz) > 70) continue;
          const d = dx * dx + dz * dz;
          if (best.length < n) {
            best.push({ d, p: c });
            best.sort((a, b) => a.d - b.d);
          } else if (d < best[n - 1].d) {
            best[n - 1] = { d, p: c };
            best.sort((a, b) => a.d - b.d);
          }
        }
        const intensity = 80 * Math.min(1, (gloom - 0.35) * 2.5);
        for (let i = 0; i < n; i++) {
          const l = this.pool[i];
          if (best[i]) {
            l.position.copy(best[i].p);
            l.position.y -= 0.5;
            l.intensity = intensity;
          } else {
            l.intensity = 0;
          }
        }
      }
    }

    // --- Reflections (regenerated when the sky changed noticeably) ------------------------
    // (another painted sky, or the pictures just loaded: the reflections once the fade is over)
    const skyKey = `${this.skyboxMode}:${Object.keys(this.pano).length}`;
    if (skyKey !== this.lastEnvSky && this.envSkyAt === 0) this.envSkyAt = time + 2.5;
    const skyDue = this.envSkyAt > 0 && time >= this.envSkyAt;
    if (Math.abs(hour - this.lastEnvHour) > (this.quality.shadows ? 0.75 : 1.5) || this.lastEnvWeather !== weather || skyDue) {
      this.envSkyAt = 0;
      this.lastEnvHour = hour;
      this.lastEnvWeather = weather;
      this.lastEnvSky = skyKey;
      const eu = this.envSkyMat.uniforms;
      for (const k of Object.keys(eu)) {
        const v = (u as Record<string, { value: unknown }>)[k].value;
        if (v instanceof THREE.Color || v instanceof THREE.Vector3) (eu[k].value as THREE.Color).copy(v as THREE.Color);
        else eu[k].value = v;
      }
      eu.night.value = 0; // no stars in reflections
      eu.flash.value = 0;
      const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 50);
      this.scene.environment = rt.texture;
      this.envTarget?.dispose();
      this.envTarget = rt;
    }
  }

  /**
   * Lightning in a hard shower: a double flash that lights the city, the bolt
   * in the sky (the better qualities) and the thunder told to the engine.
   * Returns how bright it is now.
   */
  private updateLightning(dt: number, camera: THREE.Camera): number {
    this.flashT += dt;
    this.nextLightning -= dt * (this.rainStrength * (1 - this.freezeFactor) > 0.55 ? 1 + this.rainStrength : 0);
    if (this.nextLightning <= 0 && this.flashT > FLASH_GAP) {
      this.nextLightning = 9 + Math.random() * 24;
      this.flashT = 0;
      camera.getWorldDirection(this.look);
      // (mostly ahead, where it is seen; as near as the haze lets the bolt show, or far behind it)
      const near = Math.random() < 0.6, reach = Math.max(140, this.fog.far * 0.85);
      const a = Math.atan2(this.look.x, this.look.z) + (Math.random() - 0.5) * (Math.random() < 0.75 ? 0.8 : 6.28);
      const dist = near ? 90 + Math.random() * (reach - 90) : 700 + Math.random() * 2200;
      const x = camera.position.x + Math.sin(a) * dist, z = camera.position.z + Math.cos(a) * dist;
      this.strikes.push({ x, z, dist });
      this.flashK = near ? 1 : 0.4;
      this.boltK = near && this.quality.lightningBolts ? 1 : 0;
      if (this.boltK) this.fx.strike(x, z, Math.min(420, 160 + dist * 0.7), camera.position);
    }
    // (two pulses, the second softer, then the glow in the clouds)
    const t = this.flashT;
    const pulse = t < 1.2 ? Math.exp(-t * 11) + (t > 0.16 ? 0.7 * Math.exp(-(t - 0.16) * 8) : 0) : 0;
    this.skyFlash = pulse * this.flashK;
    this.fx.setBolt(pulse * this.boltK * 1.4);
    return this.skyFlash;
  }

  /**
   * The three painted skies, loaded once (the light ones, 1024 × 512, on phones
   * and light quality). Each picture's colour at its horizon and high up is
   * read once too: the fog and the sky light lean towards them.
   */
  loadSkyboxes(light: boolean) {
    if (this.panoStarted) return;
    this.panoStarted = true;
    const loader = new THREE.TextureLoader();
    for (const id of SKYBOX_IDS) {
      loader.load(skyboxUrl(id, light), (tex) => {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        // (no mipmaps: no seam where the panorama closes)
        tex.generateMipmaps = false;
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        const horizon = new THREE.Color(0x9fb8d8), top = new THREE.Color(0x3f7fd0);
        try {
          const c = document.createElement('canvas');
          c.width = 32;
          c.height = 16;
          const g = c.getContext('2d', { willReadFrequently: true })!;
          g.drawImage(tex.image as CanvasImageSource, 0, 0, 32, 16);
          const avg = (row: number, out: THREE.Color) => {
            const d = g.getImageData(0, row, 32, 1).data;
            let r = 0, gg = 0, b = 0;
            for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
            const n = d.length / 4;
            out.setRGB(r / n / 255, gg / n / 255, b / n / 255, THREE.SRGBColorSpace);
          };
          avg(Math.max(0, Math.round((1 - SKYBOX_HORIZON[id]) * 16) - 2), horizon);
          avg(2, top);
        } catch {
          // (colours unreadable: the defaults)
        }
        this.pano[id] = { tex, horizon, top };
      }, undefined, () => undefined);
    }
  }

  /** The painted skies for this hour: the two strongest pictures and how much they show. */
  private updatePano(dt: number, hour: number, u: Record<string, THREE.IUniform>) {
    const tgt = skyboxWeights(hour, this.skyboxMode);
    const loaded = SKYBOX_IDS.filter((id) => this.pano[id]);
    const amountT = loaded.length ? tgt.amount : 0;
    // (a change in the settings: a soft crossfade, ~1 s; the hours already change slowly)
    // (the first time the pictures are all there: straight to them, no fade from the old sky)
    let k = Math.min(1, dt * 1.5);
    if (!this.panoSnapped && loaded.length === SKYBOX_IDS.length) {
      this.panoSnapped = true;
      k = 1;
    }
    for (const id of SKYBOX_IDS) this.panoW[id] += (tgt.w[id] - this.panoW[id]) * k;
    this.panoAmt += (amountT - this.panoAmt) * k;
    this.panoLight += (tgt.light - this.panoLight) * k;
    if (this.panoAmt < 0.002) this.panoAmt = amountT === 0 ? 0 : this.panoAmt;
    const order = loaded.sort((a, b) => this.panoW[b] - this.panoW[a]);
    const a = order[0], b = order[1];
    if (!a) {
      u.panoAmt.value = 0;
      return 0;
    }
    const wa = this.panoW[a], wb = b ? this.panoW[b] : 0;
    const mix = wa + wb > 1e-4 ? wb / (wa + wb) : 0;
    const pa = this.pano[a]!, pb = b ? this.pano[b]! : pa;
    u.panoA.value = pa.tex;
    u.panoB.value = pb.tex;
    u.panoHzA.value = SKYBOX_HORIZON[a];
    u.panoHzB.value = b ? SKYBOX_HORIZON[b] : SKYBOX_HORIZON[a];
    u.panoMix.value = mix;
    u.panoAmt.value = this.panoAmt;
    u.panoLight.value = this.panoLight;
    this.panoHorizon.copy(pa.horizon).lerp(pb.horizon, mix);
    this.panoTop.copy(pa.top).lerp(pb.top, mix);
    return this.panoAmt;
  }

  dispose() {
    this.fx.dispose();
    this.envTarget?.dispose();
    this.pmrem.dispose();
    for (const l of this.pool) l.dispose();
  }
}
