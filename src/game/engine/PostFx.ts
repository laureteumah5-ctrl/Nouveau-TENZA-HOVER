// The picture worked over after it is drawn (HIGH and ULTRA only): what is
// brighter than white glows (lamps, neons, headlights, the sun), then the
// tone curve, then a light colour grade and vignette. The scene is drawn
// into the picture as it would be on the screen (tone mapped, screen colours:
// the sky and the game's own shaders count on it), so the glow works on what
// shows white, more at night than by day. Off (bloom 0): the
// game draws straight to the screen as before, at no cost.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import type { QualityLook } from './quality';

/** The glow drawn at a fraction of the screen's size (cheaper). */
class ScaledBloom extends UnrealBloomPass {
  scale = 1;
  setSize(width: number, height: number) {
    super.setSize(Math.max(2, Math.round(width * this.scale)), Math.max(2, Math.round(height * this.scale)));
  }
}

/**
 * A picture drawn like the screen: tone mapped, in screen colours, stored as
 * is (three.js does this for the headsets' pictures; the flag asks for it).
 */
class ScreenTarget extends THREE.WebGLRenderTarget {
  readonly isXRRenderTarget = true;
  constructor(w: number, h: number, samples: number) {
    super(w, h, { samples });
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.internalFormat = 'RGBA8';
  }
}

const GRADE = {
  uniforms: { tDiffuse: { value: null }, saturation: { value: 1 }, contrast: { value: 1 }, vignette: { value: 0 } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float saturation, contrast, vignette;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      vec3 rgb = mix(vec3(l), c.rgb, saturation);
      rgb = (rgb - 0.5) * contrast + 0.5;
      vec2 d = vUv - 0.5;
      rgb *= 1.0 - vignette * smoothstep(0.25, 0.75, dot(d, d) * 2.0);
      gl_FragColor = vec4(clamp(rgb, 0.0, 1.0), c.a);
    }`,
};

export class PostFx {
  private composer: EffectComposer | null = null;
  private bloom: ScaledBloom | null = null;
  private grade: ShaderPass | null = null;
  private look: QualityLook | null = null;
  private size = '';
  /** 0 by day … 1 at night: the glow stronger in the dark. */
  night = 0;

  constructor(private renderer: THREE.WebGLRenderer) {}

  /** On for this look (bloom > 0), off otherwise. */
  get on(): boolean {
    return !!this.look && this.look.bloom > 0;
  }

  setLook(look: QualityLook) {
    const samples = this.look?.samples;
    this.look = look;
    if (!this.on) {
      this.dispose();
      return;
    }
    if (this.composer && samples !== look.samples) this.dispose();
    if (this.bloom && this.grade) this.tune(look);
  }

  /** By day only the sun and what is truly white glow, a little: the sky is bright. */
  private byNight() {
    const b = this.bloom!, look = this.look!, n = this.night;
    b.strength = look.bloom * (0.1 + 0.9 * n);
    b.threshold = 0.97 + (look.bloomThreshold - 0.97) * n;
  }

  private tune(look: QualityLook) {
    const b = this.bloom!, g = this.grade!;
    this.byNight();
    b.radius = look.bloomRadius;
    if (b.scale !== look.bloomScale) {
      b.scale = look.bloomScale;
      this.size = '';
    }
    g.uniforms.saturation.value = look.saturation;
    g.uniforms.contrast.value = look.contrast;
    g.uniforms.vignette.value = look.vignette;
  }

  private build(scene: THREE.Scene, camera: THREE.Camera) {
    const look = this.look!, sz = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const target = new ScreenTarget(sz.x, sz.y, look.samples);
    const composer = new EffectComposer(this.renderer, target);
    composer.addPass(new RenderPass(scene, camera));
    this.bloom = new ScaledBloom(new THREE.Vector2(sz.x, sz.y), look.bloom, look.bloomRadius, look.bloomThreshold);
    this.bloom.scale = look.bloomScale;
    composer.addPass(this.bloom);
    this.grade = new ShaderPass(GRADE);
    composer.addPass(this.grade);
    this.composer = composer;
    this.tune(look);
    this.size = '';
  }

  /** Draws the frame worked over; false when off (draw it straight). */
  render(scene: THREE.Scene, camera: THREE.Camera): boolean {
    if (!this.on) return false;
    if (!this.composer) this.build(scene, camera);
    const c = this.composer!, r = this.renderer, el = r.domElement;
    const key = `${el.width}x${el.height}@${r.getPixelRatio()}`;
    if (key !== this.size) {
      this.size = key;
      const css = r.getSize(new THREE.Vector2());
      c.setPixelRatio(r.getPixelRatio());
      c.setSize(css.x, css.y);
    }
    this.byNight();
    c.render();
    return true;
  }

  dispose() {
    if (!this.composer) return;
    for (const p of this.composer.passes) (p as { dispose?: () => void }).dispose?.();
    this.composer.renderTarget1.dispose();
    this.composer.renderTarget2.dispose();
    this.composer.dispose();
    this.composer = null;
    this.bloom = null;
    this.grade = null;
  }
}
