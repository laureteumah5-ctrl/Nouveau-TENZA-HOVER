// The passers-by drawn with the designer's characters (city_npcs.py's person(),
// see CityModels): each one cut at its joints (torso, head, upper arms,
// forearms, thighs, shins, feet) and posed every frame by two-bone IK (knees
// forward, elbows back), with the looks of the .blend: skin, shirt, trousers,
// hair (short, afro, bun, long, cap), long or short sleeves, backpack,
// headband, bike helmet; the bike of the .blend (its wheels and crank turning);
// the hoverboarders ride the game's own boards (deck and LEDs in the colours of
// their shop model).
// Everything is instanced (about 28 draw calls for 80 people); the colours of
// each person reach the shader per instance (a `chan` per vertex picks skin,
// shirt, trousers, hair or soles).
import * as THREE from 'three';
import type { CityModels } from './CityModels';
import { show } from './CarModels';
import { FAR } from './cityLods';
import { footShape, forearmShape, headShape, headbandShape, helmetShape, shinShape, thighShape, torsoShape, upperArmShape } from './PeopleShapes';
import { boardLogoGeometry, boardLogoMaterial } from './BoardLogo';

export type HairStyle = 'short' | 'afro' | 'bun' | 'long' | 'cap';
export const HAIR_STYLES: HairStyle[] = ['short', 'afro', 'bun', 'long', 'cap'];

/** How a person looks (fixed for their life). */
export interface Look {
  /** Woman's / man's body (the one of their name, NpcBrain). */
  body: 'f' | 'm';
  skin: THREE.Color;
  shirt: THREE.Color;
  pants: THREE.Color;
  hair: THREE.Color;
  sole: THREE.Color;
  style: HairStyle;
  sleeves: 'long' | 'short';
  /** What they wear or ride, in its colour (null: none). */
  pack: THREE.Color | null;
  headband: THREE.Color | null;
  helmet: THREE.Color | null;
  bike: THREE.Color | null;
  /** Second colour of the clothes (T-shirt under the jacket, stripes, print, cap, some shoes). */
  accent?: THREE.Color;
  /** Clothes, body, beard, eyes, shoes and a seed, in one number (styleCode). */
  code?: number;
  /** Height against the model's. */
  size?: number;
  /** A long skirt, a basin on the head, in their colours. */
  skirt?: THREE.Color;
  load?: THREE.Color;
  /** Senegal: a boubou, a headwrap, a kufi. */
  robe?: THREE.Color;
  wrap?: THREE.Color;
  kufi?: THREE.Color;
  /** A suitcase pulled along. */
  bag?: THREE.Color;
}

// person()'s joints (game axes: y up, facing +z), from the hip centre
export const HIP_Y = 0.92;
const NECK = 0.775; // head pivot above the hips
const SHOULDER = { x: 0.19, y: 0.5 };
const HIPJ = { x: 0.095, y: -0.02 };
export const UARM = 0.28;
export const FARM = 0.27;
export const THIGH = 0.44;
export const SHIN = 0.42;
/** Ankle height above the sole. */
export const ANKLE = 0.07;

const DOWN = new THREE.Vector3(0, -1, 0);
const AX = new THREE.Vector3(1, 0, 0);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _e = new THREE.Euler();
const ONE = new THREE.Vector3(1, 1, 1);

/** A person's joints this frame, in their own frame (feet on y = 0, facing +z). Side 0: -x, 1: +x. */
export class BodyPose {
  hip = new THREE.Vector3(0, HIP_Y, 0);
  torsoQ = new THREE.Quaternion();
  headQ = new THREE.Quaternion();
  /** Segment frames (position + rotation; limbs hang along their local -y). */
  torso = new THREE.Matrix4();
  head = new THREE.Matrix4();
  uarm = [new THREE.Matrix4(), new THREE.Matrix4()];
  farm = [new THREE.Matrix4(), new THREE.Matrix4()];
  thigh = [new THREE.Matrix4(), new THREE.Matrix4()];
  shin = [new THREE.Matrix4(), new THREE.Matrix4()];
  foot = [new THREE.Matrix4(), new THREE.Matrix4()];

  /** Shoulder / hip joint of a side, carried by the torso. */
  shoulder(i: number, out: THREE.Vector3) {
    return out.set((i ? 1 : -1) * SHOULDER.x, SHOULDER.y, 0).applyQuaternion(this.torsoQ).add(this.hip);
  }
  hipJoint(i: number, out: THREE.Vector3) {
    return out.set((i ? 1 : -1) * HIPJ.x, HIPJ.y, 0).applyQuaternion(this.torsoQ).add(this.hip);
  }

  /** Torso and head from the hips (head kept a little more upright than the torso). */
  setBody(hipX: number, hipY: number, hipZ: number, lean: number, headTurn = 0) {
    this.hip.set(hipX, hipY, hipZ);
    this.torsoQ.setFromAxisAngle(AX, lean);
    this.torso.compose(this.hip, this.torsoQ, ONE);
    this.headQ.setFromEuler(_e.set(lean * 0.35, headTurn, 0, 'XYZ'));
    _a.set(0, NECK, 0).applyQuaternion(this.torsoQ).add(this.hip);
    this.head.compose(_a, this.headQ, ONE);
  }

  /**
   * Two-bone limb from joint `p` towards `target` (lengths l1, l2), bending
   * towards `pole`; writes the two segment frames (and returns the end point).
   */
  private limb(p: THREE.Vector3, target: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3, upper: THREE.Matrix4, lower: THREE.Matrix4) {
    _b.subVectors(target, p);
    const d = THREE.MathUtils.clamp(_b.length(), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-4);
    _b.normalize();
    const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    // bend direction: the pole, square to the limb line
    _c.copy(pole).addScaledVector(_b, -pole.dot(_b));
    if (_c.lengthSq() < 1e-8) _c.set(0, 0, 1).addScaledVector(_b, -_b.z);
    _c.normalize();
    _d.copy(p).addScaledVector(_b, x).addScaledVector(_c, h); // middle joint
    _a.subVectors(_d, p).normalize();
    _q.setFromUnitVectors(DOWN, _a);
    upper.compose(p, _q, ONE);
    _a.copy(p).addScaledVector(_b, d).sub(_d).normalize();
    _q.setFromUnitVectors(DOWN, _a);
    lower.compose(_d, _q, ONE);
    return _a.copy(p).addScaledVector(_b, d);
  }

  /** Leg of side i reaching the ankle `ankle` (knee forwards); the foot flat, turned by `footYaw`. */
  leg(i: number, ankle: THREE.Vector3, footYaw = 0, pole?: THREE.Vector3) {
    const j = this.hipJoint(i, _s);
    const end = this.limb(j, ankle, THIGH, SHIN, pole ?? KNEE_POLE, this.thigh[i], this.shin[i]);
    this.foot[i].compose(end, _q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, footYaw), ONE);
  }

  /** Arm of side i reaching the hand position `hand` (elbow towards `pole`). */
  arm(i: number, hand: THREE.Vector3, pole: THREE.Vector3) {
    const s = this.shoulder(i, _s);
    this.limb(s, hand, UARM, FARM, pole, this.uarm[i], this.farm[i]);
  }

  /** Arm of side i hanging from the shoulder: swung forwards by `swing` (rad), out by `out`, elbow bent by `bend`. */
  armSwing(i: number, swing: number, out: number, bend: number) {
    const side = i ? 1 : -1;
    const s = this.shoulder(i, _s);
    _q.setFromEuler(_e.set(-swing, 0, side * out, 'XYZ'));
    this.uarm[i].compose(s, _q, ONE);
    _a.set(0, -UARM, 0).applyQuaternion(_q).add(s);
    _q2.setFromEuler(_e.set(-swing - bend, 0, side * out, 'XYZ'));
    this.farm[i].compose(_a, _q2, ONE);
  }
}
const KNEE_POLE = new THREE.Vector3(0, 0, 1);

// --------------------------------------------------------------------------------------------
// Poses (city_npcs.py's: walker, jogger, cyclist, hoverboarder) and their movement
// --------------------------------------------------------------------------------------------
const _t = new THREE.Vector3();
const _p = new THREE.Vector3();

const WALK_STRIDE = 0.3;
const JOG_STRIDE = 0.4;
/** poseWalk's phase per metre: walking, the foot on the ground stays put; jogging, the flight carries further. */
export const WALK_PHASE_PER_M = Math.PI / (2 * WALK_STRIDE);
export const JOG_PHASE_PER_M = Math.PI / (2 * JOG_STRIDE * 1.3);

/**
 * Walking / jogging: `phase` advances with the distance (a step per π, see
 * WALK_PHASE_PER_M), feet stepping under the hips, arms swinging the other way.
 */
export function poseWalk(b: BodyPose, phase: number, jog: boolean, moving: boolean, headTurn = 0) {
  const w = moving ? 1 : 0;
  const stride = (jog ? JOG_STRIDE : WALK_STRIDE) * w;
  const lift = (jog ? 0.16 : 0.07) * w;
  const bob = Math.abs(Math.cos(phase)) * (jog ? 0.05 : 0.025) * w;
  b.setBody(0, HIP_Y - (jog ? 0.05 : 0.015) + bob, 0, (jog ? 0.16 : 0.04) * (moving ? 1 : 0.5), headTurn);
  for (let i = 0; i < 2; i++) {
    const side = i ? 1 : -1;
    const s = Math.sin(phase + (i ? Math.PI : 0));
    const c = Math.cos(phase + (i ? Math.PI : 0));
    // forward while lifted (swing), backward on the ground (stance)
    _t.set(side * 0.1, ANKLE + lift * Math.max(0, c), stride * s);
    b.leg(i, _t);
    const swing = -s * (jog ? 0.55 : 0.4) * w;
    b.armSwing(i, swing, jog ? 0.12 : 0.06, jog ? 1.35 : 0.2 + 0.15 * Math.max(0, swing));
  }
}

/** On the bike of the .blend: leaning over the bar, hands on the grips, feet on the pedals (crank angle). */
export function poseCycle(b: BodyPose, crank: number, headTurn = 0) {
  b.setBody(0, 1.02, -0.24, 0.72, headTurn);
  for (let i = 0; i < 2; i++) {
    const side = i ? 1 : -1;
    // pedal on its 0.17 m crank arm round the bottom bracket (0, 0.36, -0.05), the
    // ankle just above it; at crank 0 the pedals are where the .blend has them
    const a = (i ? 0.75 : -0.25) * Math.PI - crank;
    _p.set(side * 0.12, 0.36 + 0.17 * Math.sin(a) + 0.03, -0.05 + 0.17 * Math.cos(a));
    b.leg(i, _p);
    _t.set(side * 0.25, 1.06, 0.47);
    b.arm(i, _t, _p.set(side * 0.5, -0.3, -0.5));
  }
}

/**
 * On a hoverboard, as in the .blend: feet staggered on the deck (left one
 * back), knees bent, arms out for balance; `sway` (-1 … 1) rocks the arms
 * and hips of those riding by themselves.
 */
export function poseRide(b: BodyPose, sway: number, crouch: number, headTurn = 0) {
  b.setBody(sway * 0.04, 0.8 - crouch * 0.08, 0, 0.18 + crouch * 0.1, headTurn);
  for (let i = 0; i < 2; i++) {
    const side = i ? 1 : -1;
    _t.set(side * 0.12, ANKLE, i ? 0.34 : -0.32);
    b.leg(i, _t);
    const up = sway * side * 0.12;
    _t.set(side * 0.57, 1.1 + up - crouch * 0.06, i ? 0.18 : -0.12);
    b.arm(i, _t, _p.set(side * 0.3, -0.8, -0.5));
  }
}

/** A body's joints for the fall, in its own frame (blended between the fall's stages). */
interface FallKey {
  hy: number; hz: number; lean: number;
  ay: number; az: number; ax: number; // ankles (x out from the middle)
  hx: number; hhy: number; hhz: number; // hands
}
const STAND: FallKey = { hy: HIP_Y, hz: 0, lean: 0, ay: ANKLE, az: 0, ax: 0.1, hx: 0.24, hhy: 0.88, hhz: 0.04 };
// knees giving way: hips down, arms coming up
const CRUMPLE: FallKey = { hy: HIP_Y - 0.24, hz: -0.06, lean: 0.25, ay: ANKLE, az: 0.02, ax: 0.13, hx: 0.36, hhy: 1.3, hhz: 0.3 };
// arms out to the ground ahead (front) / behind (back)
const BRACE_FRONT: FallKey = { hy: HIP_Y - 0.1, hz: 0, lean: 0.15, ay: ANKLE, az: -0.04, ax: 0.14, hx: 0.3, hhy: 1.45, hhz: 0.42 };
const BRACE_BACK: FallKey = { hy: HIP_Y - 0.12, hz: 0.02, lean: -0.2, ay: ANKLE, az: 0.05, ax: 0.15, hx: 0.42, hhy: 1.0, hhz: -0.4 };
// lying: on the front, hands by the head; on the back, arms spread, a knee up
const LIE_FRONT: FallKey = { hy: HIP_Y, hz: 0, lean: 0.05, ay: ANKLE + 0.02, az: -0.05, ax: 0.15, hx: 0.36, hhy: 1.6, hhz: 0.14 };
const LIE_BACK: FallKey = { hy: HIP_Y - 0.04, hz: 0, lean: -0.05, ay: ANKLE + 0.04, az: 0.12, ax: 0.17, hx: 0.66, hhy: 1.3, hhz: -0.1 };
// getting up: on the hands and knees
const KNEEL: FallKey = { hy: 0.5, hz: -0.12, lean: 1.25, ay: 0.08, az: -0.5, ax: 0.13, hx: 0.24, hhy: 0.06, hhz: 0.5 };
const _k1: FallKey = { ...STAND };
const _k2: FallKey = { ...STAND };
function mixKey(out: FallKey, a: FallKey, b: FallKey, t: number): FallKey {
  for (const k of Object.keys(a) as (keyof FallKey)[]) out[k] = a[k] + (b[k] - a[k]) * t;
  return out;
}
const KNEE_DOWN = new THREE.Vector3(0, -0.7, 1);

/**
 * The whole body through a fall (FallMotion's frame): knees giving way, arms
 * reaching out to break it, lying on the front or the back, then up on the
 * hands and knees and standing. The root tips it over (rootMatrix's tilt:
 * +tip on the front, -tip on the back), lifted off the ground by fallLift.
 */
export function poseFall(b: BodyPose, f: { tip: number; crumple: number; brace: number; kneel: number }, back = false) {
  const lie = back ? LIE_BACK : LIE_FRONT;
  // standing → knees giving way → arms out → lying, then lying → kneeling → standing
  let k = mixKey(_k1, STAND, CRUMPLE, f.crumple);
  k = mixKey(_k2, k, back ? BRACE_BACK : BRACE_FRONT, f.brace * (1 - f.tip));
  k = mixKey(_k1, k, lie, Math.max(0, (f.tip - 0.6) / 0.4) * (1 - f.kneel));
  if (f.kneel > 0) k = mixKey(_k2, k, KNEEL, f.kneel);
  b.setBody(0, k.hy, k.hz, k.lean);
  for (let i = 0; i < 2; i++) {
    const side = i ? 1 : -1;
    // (lying on the back, one knee up; on the knees, the shins along the ground)
    const kneeUp = back && i === 1 ? 0.18 * Math.max(0, f.tip - 0.6) * (1 - f.kneel) : 0;
    _t.set(side * k.ax, k.ay, k.az + kneeUp * (i ? 1 : 0));
    b.leg(i, _t, 0, f.kneel > 0.3 ? KNEE_DOWN : undefined);
    _t.set(side * k.hx, k.hhy, k.hhz);
    b.arm(i, _t, _p.set(side * 0.6, -0.4, back ? 0.3 : -0.3));
  }
}

/** Lying on the ground, the body's middle is about this high (its thickness): the root is lifted so it does not sink in. */
export function fallLift(tip: number, kneel: number): number {
  return 0.12 * Math.sin((tip * Math.PI) / 2) * (1 - kneel);
}

// --------------------------------------------------------------------------------------------
// Rendering
// --------------------------------------------------------------------------------------------
const PALETTE_VS = /* glsl */ `
attribute float chan;
attribute vec3 iSkin;
attribute vec3 iShirt;
attribute vec3 iPants;
attribute vec3 iHair;
attribute vec3 iSole;
attribute vec4 iStyle;
#ifdef PERSON_PART
varying vec3 vBody;
varying vec4 vWear;
varying vec4 vWho;
varying vec3 vHair;
#endif
`;
const PALETTE_COLOR = /* glsl */ `
#include <color_vertex>
float shoeOf = mod( floor( iStyle.w / 128.0 ), 4.0 );
vec3 shoeC = shoeOf < 0.5 ? vec3( 0.012, 0.014, 0.022 ) : shoeOf < 1.5 ? vec3( 0.75, 0.75, 0.73 ) : shoeOf < 2.5 ? vec3( 0.13, 0.055, 0.02 ) : iStyle.rgb * 0.7;
vec3 pal = chan < 0.5 ? iSkin : chan < 1.5 ? iShirt : chan < 2.5 ? iPants : chan < 3.5 ? iHair : chan < 4.5 ? iSole : chan < 5.5 ? iStyle.rgb : shoeC;
vColor.xyz *= pal;
#ifdef PERSON_PART
vBody = position;
vWear = vec4( iStyle.rgb, chan );
// who: clothes 0 … 7, woman, beard, seed
vWho = vec4( mod( floor( iStyle.w ), 8.0 ), mod( floor( iStyle.w / 8.0 ), 2.0 ), mod( floor( iStyle.w / 16.0 ), 2.0 ), fract( iStyle.w ) + mod( floor( iStyle.w / 32.0 ), 4.0 ) );
vHair = iHair;
#endif
`;
const PERSON_FS = /* glsl */ `
varying vec3 vBody;
varying vec4 vWear;
varying vec4 vWho;
varying vec3 vHair;
uniform float uBlink;
`;
/** The face, painted on the front of the head: eyes (they blink), brows, lips, a beard for some. */
const FACE = /* glsl */ `
#include <color_fragment>
if ( vWear.w < 0.5 && vBody.z > 0.045 && abs( vBody.x ) < 0.075 ) {
	vec3 skin = diffuseColor.rgb;
	float px = fwidth( vBody.y ) + fwidth( vBody.x ) + 1e-5;
	// (small on the screen: the features fade and stay apart, no dark band across the face)
	float seen = 1.0 - smoothstep( 0.003, 0.011, px );
	px = min( px, 0.004 );
	vec2 f = vec2( abs( vBody.x ), vBody.y );
	// beard: the jaw and round the mouth
	if ( vWho.z > 0.5 ) {
		float jaw = smoothstep( -0.03, -0.055, vBody.y + 0.35 * max( 0.0, 0.05 - f.x ) - 0.03 ) * smoothstep( 0.016, 0.022, length( vec2( vBody.x, ( vBody.y + 0.071 ) * 1.8 ) ) );
		skin = mix( skin, vHair * 0.8, jaw * 0.72 );
	}
	// cheeks, and a shadow under the brows
	skin *= 1.0 - 0.16 * exp( - dot( ( f - vec2( 0.034, 0.02 ) ) / vec2( 0.022, 0.014 ), ( f - vec2( 0.034, 0.02 ) ) / vec2( 0.022, 0.014 ) ) );
	skin = mix( skin, skin * vec3( 1.12, 0.82, 0.78 ), 0.45 * exp( - dot( ( f - vec2( 0.045, -0.03 ) ) / 0.018, ( f - vec2( 0.045, -0.03 ) ) / 0.018 ) ) );
	// eyes
	float closed = step( 0.975, fract( uBlink * 0.23 + vWho.w * 7.3 ) );
	vec2 e = f - vec2( 0.0345, 0.011 );
	e.y -= e.x * 0.14;
	float h = mix( 0.0074, 0.0012, closed );
	float eye = length( e / vec2( 0.0165, h ) ) - 1.0;
	float white = 1.0 - smoothstep( - px / h * 0.5, px / h * 0.5, eye );
	float ir = length( vec2( e.x + 0.001, e.y - 0.0004 ) );
	float hue = floor( vWho.w );
	vec3 iris = hue < 1.5 ? vec3( 0.05, 0.02, 0.008 ) : hue < 2.5 ? vec3( 0.06, 0.1, 0.05 ) : vec3( 0.07, 0.15, 0.26 );
	vec3 ball = mix( vec3( 0.6, 0.57, 0.54 ), iris, 1.0 - smoothstep( 0.0074 - px * 0.5, 0.0074 + px * 0.5, ir ) );
	ball = mix( ball, vec3( 0.004 ), 1.0 - smoothstep( 0.0036 - px * 0.5, 0.0036 + px * 0.5, ir ) );
	ball += 0.8 * ( 1.0 - smoothstep( 0.0012, 0.0012 + px, length( vec2( vBody.x - sign( vBody.x ) * 0.0345 - 0.0025, e.y - 0.003 ) ) ) );
	ball *= 0.5 + 0.5 * smoothstep( 0.0075, 0.001, e.y );
	// (seen small: the eye as one dark touch, not a white dot)
	ball = mix( ball, vec3( 0.06, 0.045, 0.04 ), smoothstep( 0.0025, 0.007, px ) );
	skin = mix( skin, ball, white * mix( 0.6, 1.0, seen ) );
	float lash = ( 1.0 - smoothstep( 0.0, px + 0.0011 + 0.0011 * vWho.y, abs( length( e / vec2( 0.0168, 0.0078 ) ) - 1.0 ) * 0.0078 ) ) * smoothstep( -0.001, 0.003, e.y + closed );
	skin = mix( skin, vec3( 0.015, 0.01, 0.01 ), lash * 0.9 * seen );
	// brows, lips
	vec2 b = f - vec2( 0.036, 0.0335 );
	b.y += b.x * b.x * 9.0 - 0.0015;
	float brow = 1.0 - smoothstep( -0.25, 0.25 + px / 0.004, length( b / vec2( 0.0195, mix( 0.0042, 0.0028, vWho.y ) ) ) - 1.0 );
	skin = mix( skin, vHair * 0.55, brow * mix( 0.4, 0.85, seen ) );
	vec2 m = vec2( vBody.x, vBody.y + 0.069 - 6.0 * vBody.x * vBody.x );
	float lips = 1.0 - smoothstep( -0.2, 0.2 + px / 0.007, length( m / vec2( 0.0225, m.y > 0.0 ? 0.0055 : 0.0075 ) ) - 1.0 );
	skin = mix( skin, skin * mix( vec3( 0.95, 0.62, 0.58 ), vec3( 1.0, 0.42, 0.44 ), vWho.y ), lips * mix( 0.5, 0.85, seen ) );
	skin *= 1.0 - 0.6 * lips * ( 1.0 - smoothstep( 0.0, 0.0011 + px * 0.6, abs( m.y ) ) );
	diffuseColor.rgb = skin;
}
`;
/** The shirt: a neckline, and what it is (jacket open on a T-shirt, stripes, buttons, a print…). */
const CLOTHES = /* glsl */ `
#include <color_fragment>
if ( vWear.w > 0.5 && vWear.w < 1.5 ) {
	float w = vWho.x, px = fwidth( vBody.y ) + 1e-5;
	vec3 c = diffuseColor.rgb, k = c / max( 0.001, max( c.r, max( c.g, c.b ) ) );
	float front = step( 0.0, vBody.z ), ax = abs( vBody.x );
	// the collar's ribbing
	float neck = smoothstep( 0.562 - px, 0.562 + px, vBody.y + 0.4 * max( 0.0, vBody.z ) * step( w, 5.5 ) );
	if ( w < 0.5 ) c *= 1.0 - 0.25 * neck;
	else if ( w < 1.5 ) {
		// open jacket: the T-shirt under it, the zip's edges, the pockets
		float open = 0.028 + 0.07 * smoothstep( 0.2, 0.56, vBody.y );
		float inside = front * ( 1.0 - smoothstep( open - 0.002, open + 0.002, ax ) );
		c = mix( c, vWear.rgb, inside );
		c *= 1.0 - 0.55 * front * ( 1.0 - smoothstep( 0.0, 0.004, abs( ax - open ) ) );
		c *= 1.0 - 0.4 * front * ( 1.0 - smoothstep( 0.0, 0.003, abs( vBody.y - 0.1 - ( ax - 0.1 ) * 0.9 ) ) ) * step( 0.07, ax ) * step( ax, 0.13 );
	} else if ( w < 2.5 ) {
		float s = abs( fract( vBody.y * 13.0 ) - 0.5 );
		c = mix( c, vWear.rgb, smoothstep( 0.27 - px * 13.0, 0.27 + px * 13.0, s ) );
	} else if ( w < 3.5 ) {
		// a print on the chest
		vec2 q = ( vBody.xy - vec2( 0.0, 0.37 ) ) / 0.062;
		float ring = min( abs( length( q ) - 0.86 ), max( abs( q.x ) * 1.1 + abs( q.y + 0.1 ) - 0.42, 0.0 ) );
		c = mix( c, vWear.rgb, front * ( 1.0 - smoothstep( 0.1, 0.1 + px / 0.062, ring ) ) );
		c *= 1.0 - 0.25 * neck;
	} else if ( w < 4.5 ) {
		// a shirt: the placket, its buttons, the collar and a chest pocket
		c *= 1.0 - 0.28 * front * ( 1.0 - smoothstep( 0.0, 0.0025, abs( ax - 0.014 ) ) );
		c = mix( c, vec3( 0.8 ), front * ( 1.0 - smoothstep( 0.0045, 0.0055, length( vec2( vBody.x, ( fract( vBody.y * 11.0 ) - 0.5 ) / 11.0 ) ) ) ) );
		c *= 1.0 - 0.3 * front * step( abs( abs( vBody.x - 0.075 ) - 0.034 ) , 0.0018 ) * step( 0.33, vBody.y ) * step( vBody.y, 0.41 );
		c = mix( c, c * 1.18 + 0.02, neck );
	} else if ( w < 5.5 ) {
		c = mix( c, vWear.rgb, smoothstep( 0.4 - px, 0.4 + px, vBody.y ) );
		c *= 1.0 - 0.3 * ( 1.0 - smoothstep( 0.0, 0.003 + px, abs( vBody.y - 0.4 ) ) );
	} else {
		// a quilted jacket, zipped up
		float q = abs( fract( vBody.y * 10.0 ) - 0.5 );
		c *= 0.72 + 0.34 * smoothstep( 0.5, 0.2, q );
		c *= 1.0 - 0.5 * front * ( 1.0 - smoothstep( 0.0, 0.0035, ax ) );
	}
	diffuseColor.rgb = c;
}
`;
/** The time the eyes blink by (s, set each frame). */
const blink = { value: 0 };
/** Lit material whose colours come per vertex and, for the `chan` parts, per person; heads get a face, torsos their clothes. */
function paletteMaterial(roughness: number, part: 'head' | 'torso' | 'limb'): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness: 0 });
  if (part !== 'limb') m.defines = { ...m.defines, PERSON_PART: 1 };
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = PALETTE_VS + sh.vertexShader.replace('#include <color_vertex>', PALETTE_COLOR);
    if (part === 'limb') return;
    sh.uniforms.uBlink = blink;
    sh.fragmentShader = PERSON_FS + sh.fragmentShader.replace('#include <color_fragment>', part === 'head' ? FACE : CLOTHES);
  };
  m.customProgramCacheKey = () => `tenza-palette-${part}`;
  return m;
}

const PAL = ['iSkin', 'iShirt', 'iPants', 'iHair', 'iSole'] as const;
const PLAIN = new THREE.Color(0xe8eaed);

/** One instanced piece (compact: the instances used this frame come first). */
class Piece {
  readonly mesh: THREE.InstancedMesh;
  n = 0;
  private pal: THREE.InstancedBufferAttribute[] = [];
  private style: THREE.InstancedBufferAttribute | null = null;

  constructor(model: THREE.BufferGeometry, mat: THREE.Material, capacity: number, cast: boolean, palette: boolean) {
    // its own geometry (sharing the model's buffers): the per-person colours are this piece's
    const geo = new THREE.BufferGeometry();
    geo.setIndex(model.index);
    for (const [name, a] of Object.entries(model.attributes)) geo.setAttribute(name, a);
    geo.boundingSphere = model.boundingSphere;
    if (palette) {
      for (const name of PAL) {
        const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
        a.setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute(name, a);
        this.pal.push(a);
      }
      this.style = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
      this.style.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('iStyle', this.style);
    }
    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = cast;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }

  /** Its light version, drawn far from the camera (cityLods). */
  far: Piece | null = null;

  add(m: THREE.Matrix4, look?: Look, color?: THREE.Color) {
    if (this.n >= this.mesh.instanceMatrix.count) return;
    const i = this.n++;
    this.mesh.setMatrixAt(i, m);
    if (look && this.pal.length) {
      const P = this.pal;
      P[0].setXYZ(i, look.skin.r, look.skin.g, look.skin.b);
      P[1].setXYZ(i, look.shirt.r, look.shirt.g, look.shirt.b);
      P[2].setXYZ(i, look.pants.r, look.pants.g, look.pants.b);
      P[3].setXYZ(i, look.hair.r, look.hair.g, look.hair.b);
      P[4].setXYZ(i, look.sole.r, look.sole.g, look.sole.b);
      const a = look.accent ?? PLAIN;
      this.style!.setXYZW(i, a.r, a.g, a.b, look.code ?? (look.body === 'f' ? 8.3 : 0.3));
    }
    if (color) this.mesh.setColorAt(i, color);
  }

  begin() {
    this.n = 0;
  }

  end() {
    show(this.mesh, this.n);
    if (!this.n) return;
    for (const a of this.style ? [...this.pal, this.style] : this.pal) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * a.itemSize);
      a.needsUpdate = true;
    }
  }
}

/**
 * The game's board (PlayerModel's classic deck) for the NPCs: `deck` (in the
 * colour of the shop model), `fixed` (bumpers, grip pads, headlights, turbine
 * hubs: their own colours, per vertex) and `led` (LED band, screen, thruster
 * rings, drawn in the LED colour).
 */
export function boardGeometries(): { deck: THREE.BufferGeometry; fixed: THREE.BufferGeometry; led: THREE.BufferGeometry } {
  const tint = (g: THREE.BufferGeometry, hex: number) => {
    const c = new THREE.Color(hex);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  };
  const fixed: THREE.BufferGeometry[] = [];
  for (const z of [1.05, -1.05]) fixed.push(tint(new THREE.BoxGeometry(1.02, 0.1, 0.3).translate(0, 0, z), 0x1e202e));
  for (const z of [-0.62, 0.62]) fixed.push(tint(new THREE.BoxGeometry(0.72, 0.03, 0.6).translate(0, 0.085, z), 0x090a0f));
  for (const x of [-0.3, 0.3]) fixed.push(tint(new THREE.BoxGeometry(0.2, 0.04, 0.05).translate(x, 0.02, 1.16), 0xe5e7eb));
  for (const z of [0.7, -0.7]) {
    fixed.push(tint(new THREE.CylinderGeometry(0.08, 0.08, 0.04, 12).translate(0, -0.12, z), 0x334155));
    for (let k = 0; k < 2; k++) fixed.push(tint(new THREE.BoxGeometry(0.48, 0.015, 0.05).rotateY((k * Math.PI) / 2).translate(0, -0.12, z), 0x64748b));
  }
  const led: THREE.BufferGeometry[] = [
    new THREE.BoxGeometry(0.98, 0.05, 2.34).translate(0, -0.03, 0),
    new THREE.BoxGeometry(0.36, 0.04, 0.16).translate(0, 0.08, 1.0),
  ];
  for (const z of [0.7, -0.7]) led.push(new THREE.TorusGeometry(0.32, 0.06, 8, 20).rotateX(Math.PI / 2).translate(0, -0.12, z));
  const merge = (list: THREE.BufferGeometry[]) => {
    const parts = list.map((g) => (g.index ? g.toNonIndexed() : g));
    const n = parts.reduce((a, g) => a + g.attributes.position.count, 0);
    const out = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', ...(parts[0].attributes.color ? ['color'] : [])]) {
      const arr = new Float32Array(n * 3);
      let o = 0;
      for (const g of parts) {
        arr.set(g.attributes[name].array as Float32Array, o);
        o += g.attributes[name].array.length;
      }
      out.setAttribute(name, new THREE.BufferAttribute(arr, 3));
    }
    out.computeBoundingSphere();
    return out;
  };
  return { deck: new THREE.BoxGeometry(0.95, 0.14, 2.3), fixed: merge(fixed), led: merge(led) };
}
/** Height of the deck top above the board's origin. */
export const BOARD_TOP = 0.07;
/** The bike of the .blend: wheel radius (axles at this height), crank turns per metre (gearing). */
export const BIKE_WHEEL_RADIUS = 0.36;
export const CRANK_PER_M = 1.4;

/** How far in (+) or out (-) the arms sit from the model's shoulders (m). */
const ARM_IN = { f: 0.04, m: 0.004 };
const _in = new THREE.Vector3();
const _size = new THREE.Vector3();
const _arm = new THREE.Matrix4();
const _shift = new THREE.Matrix4();

/** The sculpted bodies (PeopleShapes) take the place of the .blend's pieces, with their light versions. */
function sculptPeople(models: CityModels) {
  if (models.has('ped/torso/f')) return;
  for (const far of [false, true]) {
    const set = (key: string, g: THREE.BufferGeometry) => models.set(far ? key + FAR : key, g);
    for (const k of ['f', 'm'] as const) set(`ped/torso/${k}`, torsoShape(k, far));
    for (const h of HAIR_STYLES) set(`ped/head/${h}`, headShape(h, far));
    for (const side of ['n', 'p'] as const) {
      const mirror = side === 'n';
      for (const sl of ['long', 'short'] as const) {
        set(`ped/uarm_${sl}/${side}`, upperArmShape(sl === 'long', mirror, far));
        set(`ped/farm_${sl}/${side}`, forearmShape(sl === 'long', mirror, far));
      }
      set(`ped/thigh/${side}`, thighShape(mirror, far));
      set(`ped/shin/${side}`, shinShape(mirror, far));
      set(`ped/foot/${side}`, footShape(mirror, far));
    }
    set('ped/helmet', helmetShape(far));
    set('ped/headband', headbandShape(far));
  }
}

/** A long skirt, from the hips down (the legs move under it). */
const skirtShape = () => gownShape([[0.07, 0.148, 0.11], [0, 0.168, 0.128], [-0.09, 0.18, 0.145], [-0.3, 0.175, 0.16], [-0.52, 0.17, 0.18], [-0.68, 0.182, 0.205]]);
/** A boubou: wide from the shoulders to the shins. */
const robeShape = () => gownShape([[0.6, 0.06, 0.055], [0.55, 0.19, 0.115], [0.42, 0.245, 0.15], [0.15, 0.225, 0.155], [-0.15, 0.245, 0.185], [-0.55, 0.265, 0.225]]);
/** A headwrap, tied high; a kufi, the small round cap. */
const wrapShape = () => new THREE.SphereGeometry(0.128, 14, 9).scale(1, 0.72, 1.05).rotateX(-0.25).translate(0, 0.21, -0.022);
const kufiShape = () => new THREE.CylinderGeometry(0.098, 0.112, 0.075, 14).translate(0, 0.228, -0.008);
/** Rings (height, half width, half depth) from the top down, as one cloth. */
function gownShape(rows: [number, number, number][]): THREE.BufferGeometry {
  const n = 16;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  rows.forEach(([y, rx, rz], r) => {
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * Math.PI * 2, fold = r > 2 ? 1 + 0.035 * Math.sin(a * 7) : 1;
      pos.push(Math.sin(a) * rx * fold, y, Math.cos(a) * rz * fold);
      uv.push((k / n) * 4, y * 3.4);
      if (r + 1 < rows.length && k < n) {
        const i = r * (n + 1) + k;
        idx.push(i, i + n + 1, i + 1, i + 1, i + n + 1, i + n + 2);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}
/** The print of a wax cloth: rings, dots and leaves, light and dark on the cloth's own colour. */
function waxTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'), s = 128, x = c.getContext('2d')!;
  c.width = c.height = s;
  x.fillStyle = '#d8d8d8';
  x.fillRect(0, 0, s, s);
  for (const [a, b] of [[32, 32], [96, 96]]) {
    for (const [r, col] of [[27, '#3a3a3a'], [22, '#ffffff'], [15, '#6a6a6a'], [8, '#ffffff'], [4, '#222222']] as const) {
      x.fillStyle = col;
      x.beginPath();
      x.arc(a, b, r, 0, 7);
      x.fill();
    }
  }
  for (const [a, b] of [[96, 32], [32, 96]]) for (let k = 0; k < 6; k++) {
    x.save();
    x.translate(a, b);
    x.rotate((k * Math.PI) / 3);
    x.fillStyle = k % 2 ? '#ffffff' : '#474747';
    x.beginPath();
    x.ellipse(0, -14, 5, 11, 0, 0, 7);
    x.fill();
    x.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
/** A basin with what it holds (fruit, in the basin's own colour a little). */
function basinShape(): THREE.BufferGeometry {
  const at = 0.232, bowl = new THREE.LatheGeometry([[0.1, 0], [0.15, 0.04], [0.21, 0.13], [0.23, 0.135], [0.2, 0.12], [0, 0.1]].map(([a, b]) => new THREE.Vector2(a, b)), 12).translate(0, at, 0);
  const parts = [bowl.toNonIndexed()], heap: [number, number, number][] = [[0.09, 0.14, 0], [-0.07, 0.14, 0.08], [-0.05, 0.14, -0.09], [0.04, 0.2, 0.02], [0.02, 0.14, 0.12]];
  for (const [a, b, c] of heap) parts.push(new THREE.IcosahedronGeometry(0.07, 0).translate(a, at + b, c));
  const pos: number[] = [], nor: number[] = [], col: number[] = [];
  parts.forEach((g, k) => {
    pos.push(...(g.attributes.position.array as Float32Array));
    nor.push(...(g.attributes.normal.array as Float32Array));
    for (let i = 0; i < g.attributes.position.count; i++) col.push(...(k ? [0.95, 0.55, 0.2] : [1, 1, 1]));
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex([...Array(pos.length / 3).keys()]);
  g.computeBoundingSphere();
  return g;
}

/** A suitcase on its wheels, pulled by its handle, at the right hand. */
function bagShape(): THREE.BufferGeometry {
  const parts: [THREE.BufferGeometry, number][] = [
    [new THREE.BoxGeometry(0.4, 0.58, 0.25).translate(0, 0.38, 0), 1], [new THREE.BoxGeometry(0.41, 0.03, 0.26).translate(0, 0.5, 0), 0.45], [new THREE.BoxGeometry(0.41, 0.03, 0.26).translate(0, 0.25, 0), 0.45],
    ...[-0.14, 0.14].map((x): [THREE.BufferGeometry, number] => [new THREE.BoxGeometry(0.02, 0.42, 0.02).translate(x, 0.86, -0.1), 0.25]), [new THREE.BoxGeometry(0.32, 0.03, 0.04).translate(0, 1.07, -0.1), 0.2],
    ...[-0.15, 0.15].map((x): [THREE.BufferGeometry, number] => [new THREE.BoxGeometry(0.05, 0.09, 0.09).translate(x, 0.045, -0.08), 0.1]),
  ];
  const pos: number[] = [], nor: number[] = [], col: number[] = [];
  for (const [g, k] of parts) {
    const q = g.toNonIndexed().rotateX(0.35).translate(-0.34, 0.03, -0.54);
    pos.push(...(q.attributes.position.array as Float32Array));
    nor.push(...(q.attributes.normal.array as Float32Array));
    for (let i = 0; i < q.attributes.position.count * 3; i++) col.push(k);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex([...Array(pos.length / 3).keys()]);
  g.computeBoundingSphere();
  return g;
}

type Worn = 'skirt' | 'robe' | 'wrap' | 'kufi' | 'load' | 'bag';
const WORN_SHAPES: Record<Worn, () => THREE.BufferGeometry> = { skirt: skirtShape, robe: robeShape, wrap: wrapShape, kufi: kufiShape, load: basinShape, bag: (): THREE.BufferGeometry => bagShape() };

export class PeopleRenderer {
  readonly group = new THREE.Group();
  private torso: Record<'f' | 'm', Piece>;
  private heads = {} as Record<HairStyle, Piece>;
  private uarm: Record<'long' | 'short', Piece[]>;
  private farm: Record<'long' | 'short', Piece[]>;
  private thigh: Piece[];
  private shin: Piece[];
  private foot: Piece[];
  private pack: Piece;
  private headband: Piece;
  private helmet: Piece;
  /** (made the first time someone wears one: only in Yaoundé) */
  private skirt: Piece | null = null;
  private robe: Piece | null = null;
  private wrap: Piece | null = null;
  private kufi: Piece | null = null;
  private load: Piece | null = null;
  private bag: Piece | null = null;
  private makeWorn: (what: Worn) => Piece;
  private bikeFrame: Piece;
  private bikePaint: Piece | null = null;
  private bikeWheel: Piece;
  private crank: Piece;
  private deck: Piece;
  private deckFixed: Piece;
  private deckLed: Piece;
  private deckLogo: Piece;
  private all: Piece[] = [];
  private seg = new THREE.Matrix4();
  private r = new THREE.Matrix4();
  private sized = new THREE.Matrix4();

  /** `capacity`: people at most; `boards`: hoverboards at most (ridden, parked, charging). */
  constructor(models: CityModels, capacity: number, shadows: boolean, boards = capacity) {
    this.group.name = 'people';
    const people = { head: paletteMaterial(0.6, 'head'), torso: paletteMaterial(0.8, 'torso'), limb: paletteMaterial(0.72, 'limb') };
    const fixed = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
    const piece = (key: string, n: number, palette = true, mat?: THREE.Material, cast = true) => {
      const geo = models.get(key);
      if (!geo) throw new Error(`city models: no ${key}`);
      const p = new Piece(geo, mat ?? (palette ? people[key.startsWith('ped/head/') ? 'head' : key.startsWith('ped/torso') ? 'torso' : 'limb'] : fixed), n, cast && shadows, palette);
      this.group.add(p.mesh);
      this.all.push(p);
      const light = models.get(key + FAR);
      if (light) {
        p.far = new Piece(light, p.mesh.material as THREE.Material, n, false, palette);
        this.group.add(p.far.mesh);
        this.all.push(p.far);
      }
      return p;
    };
    sculptPeople(models);
    this.torso = { f: piece('ped/torso/f', capacity), m: piece('ped/torso/m', capacity) };
    for (const s of HAIR_STYLES) this.heads[s] = piece(`ped/head/${s}`, capacity);
    this.uarm = { long: ['n', 'p'].map((x) => piece(`ped/uarm_long/${x}`, capacity)), short: ['n', 'p'].map((x) => piece(`ped/uarm_short/${x}`, capacity)) };
    this.farm = { long: ['n', 'p'].map((x) => piece(`ped/farm_long/${x}`, capacity)), short: ['n', 'p'].map((x) => piece(`ped/farm_short/${x}`, capacity)) };
    this.thigh = ['n', 'p'].map((x) => piece(`ped/thigh/${x}`, capacity));
    this.shin = ['n', 'p'].map((x) => piece(`ped/shin/${x}`, capacity));
    this.foot = ['n', 'p'].map((x) => piece(`ped/foot/${x}`, capacity));
    // bag, headband and helmet in each person's own colour (per instance; the bag's dark
    // vertex colour is left out so the colour shows as it is)
    this.pack = piece('ped/pack', capacity, false, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 }));
    this.headband = piece('ped/headband', capacity, false);
    this.helmet = piece('ped/helmet', capacity, false, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.3, clearcoat: 0.8 }));
    for (const p of [this.pack, this.headband, this.helmet]) for (const q of [p, p.far]) q?.mesh.setColorAt(0, new THREE.Color());
    this.makeWorn = (what) => {
      const mat = what === 'skirt' || what === 'wrap' ? new THREE.MeshStandardMaterial({ map: waxTexture(), roughness: 0.85, side: THREE.DoubleSide })
        : what === 'robe' || what === 'kufi' ? new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.DoubleSide })
          : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
      const p = new Piece(WORN_SHAPES[what](), mat, capacity, shadows, false);
      p.mesh.setColorAt(0, new THREE.Color());
      this.group.add(p.mesh);
      this.all.push(p);
      return (this[what] = p);
    };
    const bikeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.5 });
    // the bike: its painted tubes in the rider's colour, the rest (tyres, chrome, saddle) as it is
    const frame = models.get('bike/frame');
    const split = frame ? splitByColor(frame, BIKE_PAINT) : null;
    if (split) {
      models.set('bike/frame/rest', split.rest);
      models.set('bike/frame/paint', split.match);
      const far = models.get(`bike/frame${FAR}`), splitFar = far && splitByColor(far, BIKE_PAINT);
      if (splitFar) {
        models.set(`bike/frame/rest${FAR}`, splitFar.rest);
        models.set(`bike/frame/paint${FAR}`, splitFar.match);
      }
      this.bikeFrame = piece('bike/frame/rest', capacity, false, bikeMat);
      this.bikePaint = piece('bike/frame/paint', capacity, false, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.45 }));
      for (const q of [this.bikePaint, this.bikePaint.far]) q?.mesh.setColorAt(0, new THREE.Color());
    } else this.bikeFrame = piece('bike/frame', capacity, false, bikeMat);
    this.bikeWheel = piece('bike/wheel', capacity * 2, false, bikeMat);
    this.crank = piece('bike/crank', capacity, false, bikeMat, false);
    const b = boardGeometries();
    this.deck = new Piece(b.deck, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25, metalness: 0.8 }), boards, shadows, false);
    this.deck.mesh.setColorAt(0, new THREE.Color());
    this.deckFixed = new Piece(b.fixed, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.7 }), boards, false, false);
    this.deckLed = new Piece(b.led, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), boards, false, false);
    this.deckLed.mesh.setColorAt(0, new THREE.Color());
    // the TENZA logo on top, between the foot pads
    this.deckLogo = new Piece(boardLogoGeometry(0.84, BOARD_TOP + 0.0025), boardLogoMaterial(), boards, false, false);
    this.deckLogo.mesh.renderOrder = 2;
    for (const p of [this.deck, this.deckFixed, this.deckLed, this.deckLogo]) {
      this.group.add(p.mesh);
      this.all.push(p);
    }
  }

  begin() {
    blink.value = (performance.now() / 1000) % 1000;
    for (const p of this.all) p.begin();
  }

  /** One person: `root` places their frame in the world (feet level, facing +z); `far`: their light version. */
  person(root: THREE.Matrix4, look: Look, b: BodyPose, far = false) {
    const w = this.seg;
    if (look.size) root = this.sized.copy(root).scale(_size.setScalar(look.size));
    const put = (p: Piece, m: THREE.Matrix4, palette = true, color?: THREE.Color) => ((far && p.far) || p).add(w.multiplyMatrices(root, m), palette ? look : undefined, color);
    put(this.torso[look.body], b.torso);
    // (the arms follow the shoulders: narrower or wider than the model's)
    _in.setFromMatrixColumn(b.torso, 0).multiplyScalar(ARM_IN[look.body]);
    put(this.heads[look.style], b.head);
    if (look.skirt) put(this.skirt ?? this.makeWorn('skirt'), b.torso, false, look.skirt);
    if (look.robe) put(this.robe ?? this.makeWorn('robe'), b.torso, false, look.robe);
    if (look.wrap) put(this.wrap ?? this.makeWorn('wrap'), b.head, false, look.wrap);
    if (look.kufi) put(this.kufi ?? this.makeWorn('kufi'), b.head, false, look.kufi);
    if (look.load) put(this.load ?? this.makeWorn('load'), b.head, false, look.load);
    if (look.bag) (this.bag ?? this.makeWorn('bag')).add(root, undefined, look.bag);
    if (look.pack) put(this.pack, b.torso, false, look.pack);
    if (look.headband) put(this.headband, b.head, false, look.headband);
    if (look.helmet) put(this.helmet, b.head, false, look.helmet);
    for (let i = 0; i < 2; i++) {
      const s = i ? -1 : 1;
      put(this.uarm[look.sleeves][i], _arm.copy(b.uarm[i]).premultiply(_shift.makeTranslation(_in.x * s, _in.y * s, _in.z * s)));
      put(this.farm[look.sleeves][i], _arm.copy(b.farm[i]).premultiply(_shift));
      put(this.thigh[i], b.thigh[i]);
      put(this.shin[i], b.shin[i]);
      put(this.foot[i], b.foot[i]);
    }
  }

  /** The bike (frame at `root`, painted `paint`), wheels turned by `spin`, crank by `crank` (both growing riding forwards). */
  bike(root: THREE.Matrix4, spin: number, crank: number, paint?: THREE.Color | null, far = false) {
    const of = (p: Piece) => (far && p.far) || p;
    of(this.bikeFrame).add(root);
    if (this.bikePaint) of(this.bikePaint).add(root, undefined, paint ?? BIKE_DEFAULT);
    for (let k = 0; k < 2; k++) {
      this.r.makeRotationX(spin).setPosition(0, BIKE_WHEEL_RADIUS, k ? -0.55 : 0.55);
      of(this.bikeWheel).add(this.seg.multiplyMatrices(root, this.r));
    }
    this.r.makeRotationX(crank).setPosition(0, BIKE_WHEEL_RADIUS, -0.05);
    of(this.crank).add(this.seg.multiplyMatrices(root, this.r));
  }

  /** A hoverboard of the game (deck top BOARD_TOP above `root`). */
  board(root: THREE.Matrix4, deck: THREE.Color, led: THREE.Color) {
    this.deck.add(root, undefined, deck);
    this.deckFixed.add(root);
    this.deckLed.add(root, undefined, led);
    this.deckLogo.add(root);
  }

  end() {
    for (const p of this.all) p.end();
  }
}

/** The bike's painted tubes in the .blend (sRGB), and their colour when none is given. */
const BIKE_PAINT = 0x364356;
const BIKE_DEFAULT = new THREE.Color(BIKE_PAINT);

/**
 * Splits a geometry by vertex colour: the triangles all of whose corners have
 * the colour `hex` (sRGB, the vertex colours are linear) — recoloured white
 * so an instance colour paints them — and the others.
 */
export function splitByColor(g: THREE.BufferGeometry, hex: number): { match: THREE.BufferGeometry; rest: THREE.BufferGeometry } | null {
  const col = g.attributes.color;
  const index = g.index;
  if (!col || !index) return null;
  const want = new THREE.Color(hex);
  const is = (i: number) => Math.abs(col.getX(i) - want.r) < 0.01 && Math.abs(col.getY(i) - want.g) < 0.01 && Math.abs(col.getZ(i) - want.b) < 0.01;
  const a: number[] = [], b: number[] = [];
  for (let t = 0; t < index.count; t += 3) {
    const i0 = index.getX(t), i1 = index.getX(t + 1), i2 = index.getX(t + 2);
    (is(i0) && is(i1) && is(i2) ? a : b).push(i0, i1, i2);
  }
  if (!a.length || !b.length) return null;
  const part = (idx: number[], white: boolean) => {
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', g.attributes.position);
    out.setAttribute('normal', g.attributes.normal);
    if (white) {
      const c = new Float32Array(col.count * 3).fill(1);
      out.setAttribute('color', new THREE.BufferAttribute(c, 3));
    } else out.setAttribute('color', col);
    out.setIndex(idx);
    out.computeBoundingSphere();
    return out;
  };
  return { match: part(a, true), rest: part(b, false) };
}

const _re = new THREE.Euler();
/** World frame of a person (or their ride): position, heading, tilt forwards (fall), roll. */
export function rootMatrix(out: THREE.Matrix4, x: number, y: number, z: number, heading: number, tilt = 0, roll = 0): THREE.Matrix4 {
  _q.setFromEuler(_re.set(tilt, heading, roll, 'YXZ'));
  return out.compose(_a.set(x, y, z), _q, ONE);
}
