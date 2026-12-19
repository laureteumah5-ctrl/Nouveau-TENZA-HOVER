// The TENZA phone in the rider's hand (3D), with the look of the designer's
// render: a dark phone with turquoise aluminium edges, a pill-shaped notch at
// the top of the screen and buttons on the sides; on the back, dark and matte,
// a vertical pill with the two camera lenses, a cyan "≡" light in the middle
// and the TENZA name near the bottom.
// - The model: the designer's tenza_phone.glb (phone.py in Blender) once it is
//   converted (scripts/phone-asset.mjs → src/assets/models/phoneModel.ts), read
//   with no network request and no WebAssembly; until then (and if it cannot
//   be read) the game builds the same phone itself, with the same parts,
//   anchors and material names.
// - Two levels of detail: LOD0 (≤ 2 500 triangles) for the player's own phone
//   (medium quality and up) and other players' phones up close; LOD1
//   (≤ 150 triangles) otherwise.
// - Materials replaced by name and shared: the metal frame takes the colour
//   of the theme chosen in Settings › Display (TENZA turquoise, black, white,
//   titanium, or the board's LED colour), the lights (Emissif_Lisere,
//   Emissif_Notif) the board's LED colour; the screen shows a small home
//   screen drawn by the game (256 × 550).
// - Anchors: where the palm holds it (ANC_Prise), the middle of the screen
//   (ANC_Ecran: the eyes look there in first person), where the thumb rests
//   (ANC_Pouce) and the edge that goes into the pocket (ANC_Poche).
// - Details: the notification LED blinks three times (0.15 s on, 0.15 s off),
//   the screen lights the face at night (one small light, own phone only),
//   the case is shown when the player has one, the strap stays hidden.
import * as THREE from 'three';
import type { PhoneSettings, QualityMode, WallpaperChoice } from '../../types';

/** Real size (m): width, height, thickness. */
export const PHONE_SIZE = { w: 0.072, h: 0.155, d: 0.0085 } as const;
/** In the game the rider is tall (2 m) with big gloves: the phone bigger too, so it reads in the hand. */
export const PHONE_SCALE = 1.6;
/** The screen's picture (px). */
export const SCREEN_TEX = { w: 256, h: 550 } as const;
/** Triangle budgets: the full model and the distant one. */
export const LOD0_MAX_TRIS = 2500;
export const LOD1_MAX_TRIS = 150;
/** Other players: their phone in full detail within this distance (m), on high and ultra quality. */
export const LOD0_NEAR = 4;
/** Notification LED: blinks this many times, on then off for these times (s). */
export const BLINKS = 3;
export const BLINK_ON = 0.15;
export const BLINK_OFF = 0.15;

export type PhoneFrame = PhoneSettings['frame'];
/** Colour of the metal frame for each theme ('board': the board's LED colour). */
export const FRAME_COLORS: Record<Exclude<PhoneFrame, 'board'>, number> = {
  tenza: 0x19a99d,
  black: 0x1a1c20,
  white: 0xe9e9ec,
  titanium: 0x8c9198,
};

export type PhoneAnchorId = 'grip' | 'screen' | 'thumb' | 'pocket';
export const PHONE_ANCHOR_IDS: readonly PhoneAnchorId[] = ['grip', 'screen', 'thumb', 'pocket'];
/** The anchors in tenza_phone.glb: their node names, or extras kind "anchor" with one of these ids. */
const ANCHOR_NAMES: Record<PhoneAnchorId, RegExp> = { grip: /^ANC_Prise/i, screen: /^ANC_Ecran/i, thumb: /^ANC_Pouce/i, pocket: /^ANC_Poche/i };
const ANCHOR_IDS: Record<PhoneAnchorId, string[]> = { grip: ['grip', 'prise'], screen: ['screen', 'ecran'], thumb: ['thumb', 'pouce'], pocket: ['pocket', 'poche'] };

/** The phone's parts (the full model and the distant one share one frame: the phone's centre, the screen towards +z, the top towards +y, metres). */
export interface PhoneParts {
  lod0: THREE.Group;
  lod1: THREE.Group;
  /** The screens (their material: the screen drawn by the game). */
  screen0: THREE.Mesh;
  screen1: THREE.Mesh;
  /** The notification LED (blinks), if the model has one. */
  notifLed: THREE.Mesh | null;
  /** The metal frame (its colour: the theme), and the lights in the board's LED colour (edge light, notification LED). */
  frameMaterial: THREE.MeshStandardMaterial;
  accentMaterials: THREE.MeshBasicMaterial[];
  /** The case (shown when the player has one), the strap (hidden). */
  case: THREE.Object3D | null;
  strap: THREE.Object3D | null;
  anchors: Record<PhoneAnchorId, THREE.Object3D>;
  /** The designer's model, or the one the game builds. */
  source: 'glb' | 'procedural';
}

// --- Materials (by name, shared) -----------------------------------------------------------------

const M = {
  frame: 'Cadre_Metal',
  edge: 'Emissif_Lisere',
  notif: 'Emissif_Notif',
  screen: 'Ecran',
  glass: 'Verre_Noir',
  back: 'Dos_Mat',
  module: 'Module_Camera',
  lens: 'Lentille',
  mark: 'Marquage',
  case: 'Coque',
} as const;
/** The LED when it is off. */
const LED_OFF = new THREE.Color(0x0b0f14);
const DEFAULT_LED = new THREE.Color(0x22d3ee);

let shared: Record<string, THREE.Material> | null = null;
/** The phone's materials, one of each for every phone (a phone of its own clones the ones it recolours). */
function phoneMaterials(): Record<string, THREE.Material> {
  if (shared) return shared;
  const std = (name: string, color: number, metalness: number, roughness: number) => new THREE.MeshStandardMaterial({ name, color, metalness, roughness });
  const basic = (name: string, color: number | THREE.Color) => new THREE.MeshBasicMaterial({ name, color, toneMapped: false });
  shared = {
    [M.frame]: std(M.frame, FRAME_COLORS.tenza, 0.85, 0.3),
    [M.edge]: basic(M.edge, DEFAULT_LED),
    [M.notif]: basic(M.notif, LED_OFF),
    [M.screen]: new THREE.MeshBasicMaterial({ name: M.screen, color: 0xffffff }),
    [M.glass]: std(M.glass, 0x050608, 0.2, 0.12),
    [M.back]: std(M.back, 0x16191e, 0.15, 0.72),
    [M.module]: std(M.module, 0x0b0d11, 0.35, 0.22),
    [M.lens]: std(M.lens, 0x04060b, 0.6, 0.06),
    [M.mark]: new THREE.MeshBasicMaterial({ name: M.mark, color: 0xc9d3dd, transparent: true, depthWrite: false, map: markTexture() }),
    [M.case]: std(M.case, 0x1f242b, 0.05, 0.85),
  };
  return shared;
}

const hasCanvas = () => typeof document !== 'undefined';

/** "TENZA" written on the back (white on transparent). */
function markTexture(): THREE.Texture | null {
  if (!hasCanvas()) return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 56;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#fff';
  g.font = '900 40px system-ui, -apple-system, "Segoe UI", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const letters = 'TENZA'.split('');
  const step = 46;
  letters.forEach((l, i) => g.fillText(l, 128 + (i - 2) * step, 30));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// --- The phone the game builds --------------------------------------------------------------------

/** Rounded rectangle centred on 0. */
function roundedRect(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  r = Math.min(r, w / 2, h / 2);
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x + w, y + h - r);
  s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  s.lineTo(x + r, y + h);
  s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x, y + r);
  s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

/** Only the screens keep texture coordinates (nothing else is textured but the TENZA name). */
function noUv(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.deleteAttribute('uv');
  return g;
}

/** Texture coordinates 0…1 across the shape's bounds (the screen's picture fills it). */
function boxUv(g: THREE.BufferGeometry, w: number, h: number): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = THREE.MathUtils.clamp((pos.getX(i) + w / 2) / w, 0, 1);
    uv[i * 2 + 1] = THREE.MathUtils.clamp((pos.getY(i) + h / 2) / h, 0, 1);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** A light bar of the "≡", its ends pointed. */
function bar(w: number, h: number, tip: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(-w / 2 + tip, h / 2);
  s.lineTo(w / 2 - tip, h / 2);
  s.lineTo(w / 2, 0);
  s.lineTo(w / 2 - tip, -h / 2);
  s.lineTo(-w / 2 + tip, -h / 2);
  s.closePath();
  return s;
}

// Layout (m), from the designer's render
const { w: W, h: H, d: D } = PHONE_SIZE;
const R = 0.0095;
/** The screen, inside a thin black border. */
const SCREEN_W = W - 0.0056;
const SCREEN_H = H - 0.0056;
const FRONT = D / 2;
const BACK = -D / 2;
/** Camera pill on the back: top left seen from behind (+x), its two lenses. */
const MODULE = { x: W / 2 - 0.0153, y: H / 2 - 0.0275, w: 0.0175, h: 0.042 };
const LENS_DY = 0.0098;
/** Notch at the top of the screen, and the notification LED beside it. */
const NOTCH = { y: SCREEN_H / 2 - 0.0042, w: 0.017, h: 0.0048 };

/** The anchors of the phone the game builds. */
const ANCHORS: Record<PhoneAnchorId, THREE.Vector3> = {
  // against the back, low: the palm
  grip: new THREE.Vector3(0, -0.03, BACK),
  screen: new THREE.Vector3(0, 0, FRONT + 0.0003),
  // over the screen, low and to the right: the right thumb
  thumb: new THREE.Vector3(0.012, -0.035, FRONT + 0.004),
  // the bottom edge: it goes into the pocket first
  pocket: new THREE.Vector3(0, -H / 2, 0),
};

function mesh(geo: THREE.BufferGeometry, mat: string, name: string): THREE.Mesh {
  const m = new THREE.Mesh(geo, phoneMaterials()[mat]);
  m.name = name;
  return m;
}

let procedural: PhoneParts | null = null;

/** The phone the game builds (same parts, anchors and material names as tenza_phone.glb). */
export function proceduralPhone(): PhoneParts {
  if (procedural) return procedural;
  const mats = phoneMaterials();
  // --- LOD0 -----------------------------------------------------------------------------
  const lod0 = new THREE.Group();
  lod0.name = 'PHONE_LOD0';
  // Body: the turquoise aluminium band, its edges softened
  const bevel = 0.0009, bt = 0.0011;
  const body = new THREE.ExtrudeGeometry(roundedRect(W - 2 * bevel, H - 2 * bevel, R - bevel), {
    depth: D - 2 * bt, bevelEnabled: true, bevelThickness: bt, bevelSize: bevel, bevelSegments: 2, curveSegments: 3,
  }).translate(0, 0, -(D - 2 * bt) / 2);
  lod0.add(mesh(noUv(body), M.frame, 'PHONE_Corps'));
  // Front: black glass, the screen inside it, the notch and the notification LED
  lod0.add(mesh(noUv(new THREE.ShapeGeometry(roundedRect(W - 0.0012, H - 0.0012, R - 0.0006), 3).translate(0, 0, FRONT + 0.00012)), M.glass, 'PHONE_Verre'));
  const screen0 = mesh(boxUv(new THREE.ShapeGeometry(roundedRect(SCREEN_W, SCREEN_H, R - 0.0028), 3), SCREEN_W, SCREEN_H).translate(0, 0, FRONT + 0.0003), M.screen, 'PHONE_Ecran');
  lod0.add(screen0);
  const notchR = NOTCH.h / 2;
  lod0.add(mesh(noUv(new THREE.ShapeGeometry(roundedRect(NOTCH.w, NOTCH.h, notchR), 2).translate(0, NOTCH.y, FRONT + 0.0006)), M.glass, 'PHONE_Encoche'));
  const notifLed = mesh(noUv(new THREE.CircleGeometry(0.0011, 8).translate(-NOTCH.w / 2 - 0.0035, NOTCH.y, FRONT + 0.0006)), M.notif, 'PHONE_LED_Notif');
  lod0.add(notifLed);
  // Back: matte, the camera pill and its two lenses, the "≡" light, the name
  lod0.add(mesh(noUv(new THREE.ShapeGeometry(roundedRect(W - 0.0022, H - 0.0022, R - 0.0011), 3).rotateY(Math.PI).translate(0, 0, BACK - 0.00012)), M.back, 'PHONE_Dos'));
  const pill = new THREE.ExtrudeGeometry(roundedRect(MODULE.w, MODULE.h, MODULE.w / 2), {
    depth: 0.0008, bevelEnabled: true, bevelThickness: 0.0004, bevelSize: 0.0004, bevelSegments: 1, curveSegments: 3,
  }).rotateY(Math.PI).translate(MODULE.x, MODULE.y, BACK - 0.0004);
  lod0.add(mesh(noUv(pill), M.module, 'PHONE_Module_Camera'));
  const lensZ = BACK - 0.0016;
  for (const dy of [LENS_DY, -LENS_DY]) {
    const ring = new THREE.CylinderGeometry(0.0062, 0.0064, 0.0012, 16, 1, false).rotateX(Math.PI / 2).translate(MODULE.x, MODULE.y + dy, lensZ - 0.0002);
    lod0.add(mesh(noUv(ring), M.frame, 'PHONE_Bague_Objectif'));
    const glass = new THREE.CircleGeometry(0.0046, 16).rotateY(Math.PI).translate(MODULE.x, MODULE.y + dy, lensZ - 0.00085);
    lod0.add(mesh(noUv(glass), M.lens, 'PHONE_Objectif'));
  }
  const lines = new THREE.Group();
  lines.name = 'PHONE_Lisere';
  [0.03, 0.022, 0.014].forEach((bw, i) => {
    const g = new THREE.ShapeGeometry(bar(bw, 0.0017, 0.0028)).rotateY(Math.PI).translate(0, 0.0045 - i * 0.0045, BACK - 0.0003);
    lines.add(mesh(noUv(g), M.edge, `PHONE_Lisere_${i + 1}`));
  });
  lod0.add(lines);
  const name = new THREE.PlaneGeometry(0.03, 0.0066).rotateY(Math.PI).translate(0, -H / 2 + 0.02, BACK - 0.0003);
  lod0.add(mesh(name, M.mark, 'PHONE_Marquage'));
  // Buttons: power on the right, volume on the left (seen from the front)
  const button = (x: number, y: number, len: number, n: string) =>
    lod0.add(mesh(noUv(new THREE.BoxGeometry(0.0012, len, 0.0026).translate(x, y, 0)), M.frame, n));
  button(W / 2 + 0.0004, 0.022, 0.017, 'PHONE_Bouton_Marche');
  button(-W / 2 - 0.0004, 0.036, 0.011, 'PHONE_Bouton_Volume_Plus');
  button(-W / 2 - 0.0004, 0.019, 0.011, 'PHONE_Bouton_Volume_Moins');
  // Case: a bumper round the edges (shown when the player has one)
  const ring = roundedRect(W + 0.003, H + 0.003, R + 0.0015);
  ring.holes.push(roundedRect(W - 0.0002, H - 0.0002, R));
  const caseGeo = new THREE.ExtrudeGeometry(ring, { depth: D + 0.0012, bevelEnabled: false, curveSegments: 3 }).translate(0, 0, -(D + 0.0012) / 2);
  const caseMesh = mesh(noUv(caseGeo), M.case, 'PHONE_Coque');
  caseMesh.userData.kind = 'case';
  caseMesh.visible = false;
  lod0.add(caseMesh);

  // --- LOD1: the same shapes, flat ---------------------------------------------------------
  const lod1 = new THREE.Group();
  lod1.name = 'PHONE_LOD1';
  lod1.add(mesh(noUv(new THREE.BoxGeometry(W, H, D)), M.frame, 'PHONE_LOD1_Corps'));
  const screen1 = mesh(new THREE.PlaneGeometry(SCREEN_W, SCREEN_H).translate(0, 0, FRONT + 0.0003), M.screen, 'PHONE_LOD1_Ecran');
  lod1.add(screen1);
  lod1.add(mesh(noUv(new THREE.PlaneGeometry(W - 0.002, H - 0.002).rotateY(Math.PI).translate(0, 0, BACK - 0.0002)), M.back, 'PHONE_LOD1_Dos'));
  lod1.add(mesh(noUv(new THREE.BoxGeometry(MODULE.w, MODULE.h, 0.0012).translate(MODULE.x, MODULE.y, BACK - 0.0006)), M.module, 'PHONE_LOD1_Module_Camera'));
  [0.03, 0.022, 0.014].forEach((bw, i) =>
    lod1.add(mesh(noUv(new THREE.PlaneGeometry(bw, 0.0017).rotateY(Math.PI).translate(0, 0.0045 - i * 0.0045, BACK - 0.0003)), M.edge, `PHONE_LOD1_Lisere_${i + 1}`)));

  const anchors = {} as Record<PhoneAnchorId, THREE.Object3D>;
  const names: Record<PhoneAnchorId, string> = { grip: 'ANC_Prise', screen: 'ANC_Ecran', thumb: 'ANC_Pouce', pocket: 'ANC_Poche' };
  for (const id of PHONE_ANCHOR_IDS) {
    const a = new THREE.Object3D();
    a.name = names[id];
    a.userData = { kind: 'anchor', id };
    a.position.copy(ANCHORS[id]);
    anchors[id] = a;
  }
  procedural = {
    lod0, lod1, screen0, screen1, notifLed,
    frameMaterial: mats[M.frame] as THREE.MeshStandardMaterial,
    accentMaterials: [mats[M.edge] as THREE.MeshBasicMaterial, mats[M.notif] as THREE.MeshBasicMaterial],
    case: caseMesh, strap: null, anchors, source: 'procedural',
  };
  return procedural;
}

// --- The designer's model (tenza_phone.glb) -------------------------------------------------------

/** A rotation given in Blender (XYZ Euler, degrees, z up), in the game's axes. */
function blenderRotation(x: number, y: number, z: number): THREE.Quaternion {
  const r = THREE.MathUtils.degToRad;
  return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r(z))
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -r(y)))
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), r(x)));
}

const kindOf = (o: THREE.Object3D) => String(o.userData?.kind ?? '').toLowerCase();
/** `o` or one of its parents (up to `root`) is of this kind or has a matching name. */
function within(o: THREE.Object3D, root: THREE.Object3D, kind: string, name: RegExp): boolean {
  for (let p: THREE.Object3D | null = o; p && p !== root; p = p.parent) if (kindOf(p) === kind || name.test(p.name)) return true;
  return false;
}

/**
 * The game's phone from the designer's scene: every mesh moved into the
 * phone's frame and sorted into LOD0 / LOD1, materials replaced by name
 * (shared), anchors read (node names or extras kind / id; rot_x / rot_y /
 * rot_z in degrees, Blender axes), the texture coordinates kept on the
 * screens only. Missing pieces come from the phone the game builds.
 */
export function partsFromScene(scene: THREE.Object3D): PhoneParts {
  scene.updateMatrixWorld(true);
  const rootInv = scene.matrixWorld.clone().invert();
  const mats = phoneMaterials();
  const kept = new Map<string, THREE.Material>();
  const material = (m: THREE.Material, screen: boolean): THREE.Material => {
    if (screen) return mats[M.screen];
    const own = mats[m.name];
    if (own) return own;
    const k = kept.get(m.name);
    if (k) return k;
    kept.set(m.name, m);
    return m;
  };
  const lod0 = new THREE.Group(), lod1 = new THREE.Group();
  lod0.name = 'PHONE_LOD0';
  lod1.name = 'PHONE_LOD1';
  const anchors: Partial<Record<PhoneAnchorId, THREE.Object3D>> = {};
  let screen0: THREE.Mesh | null = null, screen1: THREE.Mesh | null = null, notifLed: THREE.Mesh | null = null;
  let caseObj: THREE.Mesh | null = null, strapObj: THREE.Mesh | null = null;
  const m4 = new THREE.Matrix4();
  scene.traverse((o) => {
    const kind = kindOf(o);
    const id = String(o.userData?.id ?? '').toLowerCase();
    for (const a of PHONE_ANCHOR_IDS) {
      if (anchors[a] || !(ANCHOR_NAMES[a].test(o.name) || (kind === 'anchor' && ANCHOR_IDS[a].includes(id)))) continue;
      const n = new THREE.Object3D();
      n.name = o.name;
      n.userData = { ...o.userData };
      m4.multiplyMatrices(rootInv, o.matrixWorld).decompose(n.position, n.quaternion, n.scale);
      const rot = ['rot_x', 'rot_y', 'rot_z'].map((k) => Number(o.userData?.[k]));
      if (rot.some((v) => Number.isFinite(v))) n.quaternion.copy(blenderRotation(rot[0] || 0, rot[1] || 0, rot[2] || 0));
      anchors[a] = n;
    }
    const src = o as THREE.Mesh;
    if (!src.isMesh || Array.isArray(src.material)) return;
    const far = within(src, scene, 'lod1', /LOD1/i);
    const isScreen = kind === 'screen' || within(src, scene, 'screen', /^PHONE_(LOD1_)?Ecran/i);
    const m = new THREE.Mesh(src.geometry, material(src.material, isScreen));
    m.name = src.name;
    m.userData = { ...src.userData };
    m4.multiplyMatrices(rootInv, src.matrixWorld).decompose(m.position, m.quaternion, m.scale);
    if (!isScreen && src.geometry.getAttribute('uv') && m.material !== mats[M.mark]) src.geometry.deleteAttribute('uv');
    (far ? lod1 : lod0).add(m);
    if (isScreen) {
      if (far) screen1 ??= m;
      else screen0 ??= m;
    }
    if (!far && !notifLed && (src.material.name === M.notif || kind === 'notif')) notifLed = m;
    if (within(src, scene, 'case', /Coque|Case/i)) {
      m.userData.kind = 'case';
      if (!far) caseObj ??= m;
    } else if (within(src, scene, 'strap', /Dragonne|Strap|Lanyard/i)) {
      m.userData.kind = 'strap';
      if (!far) strapObj ??= m;
    }
  });
  const fallback = proceduralPhone();
  if (!lod0.children.length || !screen0) throw new Error('phone: no LOD0 or no PHONE_Ecran');
  let s1 = screen1 as THREE.Mesh | null;
  if (!lod1.children.length || !s1) {
    // no distant model: the game's own (same size and colours)
    lod1.clear();
    for (const c of fallback.lod1.children) lod1.add(c.clone());
    s1 = lod1.getObjectByName('PHONE_LOD1_Ecran') as THREE.Mesh;
  }
  for (const a of PHONE_ANCHOR_IDS) anchors[a] ??= fallback.anchors[a].clone();
  return {
    lod0, lod1, screen0, screen1: s1, notifLed,
    frameMaterial: mats[M.frame] as THREE.MeshStandardMaterial,
    accentMaterials: [mats[M.edge] as THREE.MeshBasicMaterial, mats[M.notif] as THREE.MeshBasicMaterial],
    case: caseObj, strap: strapObj, anchors: anchors as Record<PhoneAnchorId, THREE.Object3D>, source: 'glb',
  };
}

let loading: Promise<PhoneParts | null> | null = null;

/** The designer's phone (tenza_phone.glb), read on first use; null while it is not converted or if it cannot be read. */
export function loadPhoneModel(): Promise<PhoneParts | null> {
  loading ??= (async () => {
    try {
      const { default: data } = await import('../../assets/models/phoneModel');
      if (!data) return null;
      const [{ GLTFLoader }, { gunzipSync }] = await Promise.all([
        import('three/examples/jsm/loaders/GLTFLoader.js'),
        import('three/examples/jsm/libs/fflate.module.js'),
      ]);
      const raw = atob(data);
      const gz = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) gz[i] = raw.charCodeAt(i);
      const glb = gunzipSync(gz);
      const gltf = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer, '');
      return partsFromScene(gltf.scene);
    } catch (e) {
      console.warn('[TENZA] phone model not loaded: the game builds its own', e);
      return null;
    }
  })();
  return loading;
}

/** The phone to show: the designer's model, else the one the game builds. */
export function phoneParts(): Promise<PhoneParts> {
  return loadPhoneModel().then((p) => p ?? proceduralPhone());
}

/** Triangles drawn by an object (every mesh, shown or not). */
export function triangleCount(o: THREE.Object3D): number {
  let n = 0;
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh || !m.geometry) return;
    const g = m.geometry;
    n += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
  });
  return Math.round(n);
}

// --- The screen -----------------------------------------------------------------------------------

/** What the phone's screen shows: the time, the wallpaper's colours, the board's colour. */
export interface PhoneScreenInfo {
  clock: string;
  wall: readonly [string, string, string];
  led: string;
  battery: number;
  /** Put on the board: its own battery (%) and whether it charges (a badge under the clock). */
  dock?: { pct: number; charging: boolean };
}

/** The wallpapers' colours (top, middle, bottom), for the small screen in the hand. */
const WALL_COLORS: Record<string, [string, string, string]> = {
  neon_city: ['#030712', '#1e1b4b', '#0e7490'],
  aurora: ['#0b1530', '#134e4a', '#020617'],
  grid: ['#020617', '#172554', '#020617'],
  circuits: ['#03140f', '#0b3b33', '#03140f'],
  sunset: ['#1e1b4b', '#6d28d9', '#f97316'],
  ocean: ['#0c4a6e', '#082f49', '#020617'],
  carbon: ['#0b0b0f', '#16161d', '#0b0b0f'],
  synthwave: ['#0f0a2e', '#581c87', '#0f0a2e'],
  pulse: ['#0f172a', '#0e7490', '#020617'],
  nebula: ['#1e1b4b', '#4c1d95', '#020617'],
};

/** The colours of a wallpaper choice (an image of the player's own: the default ones). */
export function screenWall(choice: WallpaperChoice | undefined, led: string): [string, string, string] {
  if (choice?.kind === 'color' && choice.color) return [choice.color, choice.color, choice.color];
  if (choice?.kind === 'board') return [shade(led, 0.55), '#0f172a', '#020617'];
  return WALL_COLORS[choice?.kind === 'preset' ? choice.id ?? '' : ''] ?? WALL_COLORS.neon_city;
}

/** `hex` darkened (k < 1) as #rrggbb. */
function shade(hex: string, k: number): string {
  const c = new THREE.Color(hex);
  return `#${c.multiplyScalar(k).getHexString()}`;
}

/** The other players' phones: a generic home screen. */
export const GENERIC_SCREEN: PhoneScreenInfo = { clock: '', wall: WALL_COLORS.neon_city, led: '#22d3ee', battery: 0.8 };

const ICONS = ['#22d3ee', '#f472b6', '#facc15', '#a78bfa', '#34d399', '#fb923c', '#60a5fa', '#f87171', '#2dd4bf', '#e879f9', '#a3e635', '#38bdf8'];

function rrect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Draws the small home screen: wallpaper, status bar, clock, apps, dock. */
export function paintScreen(g: CanvasRenderingContext2D, w: number, h: number, info: PhoneScreenInfo) {
  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, info.wall[0]);
  bg.addColorStop(0.55, info.wall[1]);
  bg.addColorStop(1, info.wall[2]);
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  const glow = g.createRadialGradient(w / 2, h * 0.28, 8, w / 2, h * 0.28, w);
  const led = new THREE.Color(info.led);
  glow.addColorStop(0, `rgba(${Math.round(led.r * 255)},${Math.round(led.g * 255)},${Math.round(led.b * 255)},0.35)`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, w, h);
  const font = (px: number, weight = 700) => `${weight} ${px}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  // status bar (the notch sits in the middle)
  g.fillStyle = '#fff';
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.font = font(19);
  if (info.clock) g.fillText(info.clock, 20, 24);
  g.strokeStyle = 'rgba(255,255,255,0.85)';
  g.lineWidth = 2;
  rrect(g, w - 50, 17, 28, 14, 4);
  g.stroke();
  g.fillStyle = info.battery < 0.2 ? '#f43f5e' : '#fff';
  g.fillRect(w - 47, 20, Math.max(2, 22 * info.battery), 8);
  // the big clock (the other players' phones: the TENZA name)
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.font = font(info.clock ? 56 : 40, 800);
  g.fillText(info.clock || 'TENZA', w / 2, 96);
  // put on the board: the charging badge
  if (info.dock) {
    const txt = `${info.dock.charging ? '⚡ ' : ''}${Math.round(info.dock.pct)} %`;
    g.font = font(20, 800);
    const bw = g.measureText(txt).width + 28;
    g.fillStyle = info.dock.charging ? info.led : 'rgba(255,255,255,0.25)';
    rrect(g, (w - bw) / 2, 116, bw, 30, 15);
    g.fill();
    g.fillStyle = info.dock.charging ? '#020617' : '#fff';
    g.fillText(txt, w / 2, 132);
  }
  // apps: 4 × 4, each a coloured tile with a light glyph
  const size = 44, cols = 4, gap = (w - cols * size) / (cols + 1);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < cols; c++) {
      const x = gap + c * (size + gap), y = 156 + r * (size + 34);
      g.fillStyle = ICONS[(r * cols + c) % ICONS.length];
      rrect(g, x, y, size, size, 12);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.9)';
      g.beginPath();
      g.arc(x + size / 2, y + size / 2, 9, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.fillRect(x + 6, y + size + 9, size - 12, 5);
    }
  }
  // dock and home bar
  g.fillStyle = 'rgba(255,255,255,0.16)';
  rrect(g, 12, h - 92, w - 24, 68, 22);
  g.fill();
  for (let c = 0; c < cols; c++) {
    const x = gap + c * (size + gap), y = h - 80;
    g.fillStyle = ICONS[(c * 5 + 2) % ICONS.length];
    rrect(g, x, y, size, size, 12);
    g.fill();
  }
  g.fillStyle = 'rgba(255,255,255,0.7)';
  rrect(g, w / 2 - 48, h - 13, 96, 5, 3);
  g.fill();
}

/** A screen picture (browser only), redrawn when what it shows changes. */
class ScreenPicture {
  readonly texture: THREE.CanvasTexture;
  private g: CanvasRenderingContext2D | null;
  private key = '';

  constructor() {
    const c = document.createElement('canvas');
    c.width = SCREEN_TEX.w;
    c.height = SCREEN_TEX.h;
    this.g = c.getContext('2d');
    this.texture = new THREE.CanvasTexture(c);
    this.texture.colorSpace = THREE.SRGBColorSpace;
  }

  show(info: PhoneScreenInfo) {
    const key = `${info.clock}|${info.wall.join()}|${info.led}|${Math.round(info.battery * 20)}|${info.dock ? `${Math.round(info.dock.pct)}${info.dock.charging}` : ''}`;
    if (key === this.key || !this.g) return;
    this.key = key;
    paintScreen(this.g, SCREEN_TEX.w, SCREEN_TEX.h, info);
    this.texture.needsUpdate = true;
  }

  dispose() {
    this.texture.dispose();
  }
}

let genericScreen: THREE.MeshBasicMaterial | null = null;
/** The other players' screen (drawn once, shared). */
function genericScreenMaterial(): THREE.MeshBasicMaterial {
  if (!genericScreen) {
    genericScreen = new THREE.MeshBasicMaterial({ name: M.screen, color: 0xffffff });
    if (hasCanvas()) {
      const p = new ScreenPicture();
      p.show(GENERIC_SCREEN);
      genericScreen.map = p.texture;
    }
  }
  return genericScreen;
}

// --- First person ---------------------------------------------------------------------------------

/**
 * First person: the phone is held below the eyes (this many degrees down),
 * close enough for its screen to fill this share of the view's height (the
 * phone's interface is drawn right on it, readable).
 */
export const FP_PHONE = { downDeg: 28, fill: 0.8 } as const;

/** First person: how far from the eyes the phone is held (m), for a screen `screenH` tall (m) and a view `vfovDeg` high. */
export function fpPhoneDistance(screenH: number, vfovDeg: number): number {
  const half = THREE.MathUtils.degToRad(Math.max(20, Math.min(120, vfovDeg)) * FP_PHONE.fill) / 2;
  return Math.max(0.16, screenH / 2 / Math.tan(half));
}

/** First person: the middle of the screen of the phone held in front of the eyes (`yaw`: where they look; `dist`: fpPhoneDistance). */
export function fpScreenPoint(eye: THREE.Vector3, yaw: number, dist: number, out: THREE.Vector3): THREE.Vector3 {
  const a = THREE.MathUtils.degToRad(FP_PHONE.downDeg);
  const ahead = dist * Math.cos(a);
  return out.set(eye.x + Math.sin(yaw) * ahead, eye.y - dist * Math.sin(a), eye.z + Math.cos(yaw) * ahead);
}

// --- One phone in a hand --------------------------------------------------------------------------

/** Quality levels that show the full model of the player's own phone. */
const FULL_DETAIL: ReadonlySet<QualityMode> = new Set<QualityMode>(['standard', 'high', 'ultra']);
const NEAR_DETAIL: ReadonlySet<QualityMode> = new Set<QualityMode>(['high', 'ultra']);

/** The phone of one rider (the player's own: its own colours, screen and light; another player's: shared ones). */
export class PhoneProp {
  /** The phone, at the game's size (its frame: the phone's centre, the screen towards +z). */
  readonly object = new THREE.Group();
  /** The anchors, in the frame of whatever holds `object` (scaled). */
  readonly anchor: Record<PhoneAnchorId, THREE.Vector3>;
  private lods: [THREE.Group, THREE.Group];
  private lod: 0 | 1 = 1;
  private shown = false;
  private own: boolean;
  private quality: QualityMode = 'standard';
  private frameMat: THREE.MeshStandardMaterial;
  private edgeMat: THREE.MeshBasicMaterial;
  private notifMat: THREE.MeshBasicMaterial;
  private screenMat: THREE.MeshBasicMaterial;
  private picture: ScreenPicture | null = null;
  private cases: THREE.Object3D[] = [];
  private led = DEFAULT_LED.clone();
  private ledOn = false;
  private blinkAt = -1e9;
  private themeKey = '';
  private light: THREE.PointLight | null = null;
  /** The screens of the two models (the one drawn gives its corners). */
  private screens: [THREE.Mesh | null, THREE.Mesh | null] = [null, null];
  /** The screen's size at the game's scale (m). */
  readonly screenSize = new THREE.Vector2();

  constructor(parts: PhoneParts, opts: { own: boolean; light: boolean }) {
    this.own = opts.own;
    this.object.name = 'TENZA_Phone';
    this.object.scale.setScalar(PHONE_SCALE);
    const anchor = {} as Record<PhoneAnchorId, THREE.Vector3>;
    for (const id of PHONE_ANCHOR_IDS) anchor[id] = parts.anchors[id].position.clone().multiplyScalar(PHONE_SCALE);
    this.anchor = anchor;
    if (opts.own) {
      this.frameMat = parts.frameMaterial.clone();
      this.edgeMat = parts.accentMaterials[0].clone();
      this.notifMat = parts.accentMaterials[1].clone();
      this.screenMat = new THREE.MeshBasicMaterial({ name: M.screen, color: 0xffffff });
      if (hasCanvas()) {
        this.picture = new ScreenPicture();
        this.screenMat.map = this.picture.texture;
      }
    } else {
      this.frameMat = parts.frameMaterial;
      this.edgeMat = parts.accentMaterials[0];
      this.notifMat = parts.accentMaterials[1];
      this.screenMat = genericScreenMaterial();
    }
    const swap = (g: THREE.Group): THREE.Group => {
      const c = g.clone();
      c.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        if (m.material === parts.frameMaterial) m.material = this.frameMat;
        else if (m.material === parts.accentMaterials[0]) m.material = this.edgeMat;
        else if (m.material === parts.accentMaterials[1]) m.material = this.notifMat;
        else if ((m.material as THREE.Material).name === M.screen) m.material = this.screenMat;
        m.castShadow = false;
        if (m.userData.kind === 'case') this.cases.push(m);
        if (m.userData.kind === 'strap') m.visible = false;
      });
      c.visible = false;
      this.object.add(c);
      return c;
    };
    this.lods = [swap(parts.lod0), swap(parts.lod1)];
    for (const c of this.cases) c.visible = false;
    this.lods.forEach((g, i) => g.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).material === this.screenMat && !this.screens[i]) this.screens[i] = o as THREE.Mesh;
    }));
    const box = this.screenBox(0);
    if (box) {
      const size = box.getSize(new THREE.Vector3());
      this.screenSize.set(size.x * PHONE_SCALE, size.y * PHONE_SCALE);
    } else this.screenSize.set(SCREEN_W * PHONE_SCALE, SCREEN_H * PHONE_SCALE);
    if (opts.light) {
      // the screen lights the face (in front of the screen; its strength set each frame)
      this.light = new THREE.PointLight(0xa5f3fc, 0, 1.3, 2);
      this.light.position.copy(parts.anchors.screen.position).add(new THREE.Vector3(0, 0, 0.06));
      this.object.add(this.light);
    }
  }

  /** The quality the game runs at (the detail of the player's own phone). */
  setQuality(mode: QualityMode) {
    this.quality = mode;
  }

  /** Colours: the frame's theme and the board's LED colour (the lights). */
  setTheme(frame: PhoneFrame, led: THREE.Color) {
    const key = `${frame}|${led.getHexString()}`;
    if (key === this.themeKey || !this.own) return;
    this.themeKey = key;
    this.led.copy(led);
    this.frameMat.color.copy(frame === 'board' ? led : new THREE.Color(FRAME_COLORS[frame] ?? FRAME_COLORS.tenza));
    this.frameMat.metalness = frame === 'white' ? 0.35 : 0.85;
    this.frameMat.roughness = frame === 'white' ? 0.38 : 0.3;
    this.edgeMat.color.copy(led);
    if (this.ledOn) this.notifMat.color.copy(led);
  }

  /** What the screen shows (the player's own phone). */
  setScreen(info: PhoneScreenInfo) {
    this.picture?.show(info);
  }

  /** The case is on (the player has one). */
  setCase(on: boolean) {
    for (const c of this.cases) c.visible = on;
  }

  /** A notification came in: the LED blinks. */
  notify(time: number) {
    this.blinkAt = time;
  }

  /**
   * Each frame: `show` 0 … 1 (put away … in the hand), `night` 0 … 1, `camDist`:
   * how far the camera is (the other players' phones in full detail up close).
   */
  update(time: number, show: number, night: number, camDist = Infinity) {
    const vis = show > 0.001;
    const lod: 0 | 1 = this.own ? (FULL_DETAIL.has(this.quality) ? 0 : 1) : (NEAR_DETAIL.has(this.quality) && camDist < LOD0_NEAR ? 0 : 1);
    if (vis !== this.shown || lod !== this.lod) {
      this.shown = vis;
      this.lod = lod;
      this.lods[0].visible = vis && lod === 0;
      this.lods[1].visible = vis && lod === 1;
    }
    const k = time - this.blinkAt;
    const period = BLINK_ON + BLINK_OFF;
    const on = vis && k >= 0 && k < BLINKS * period && k % period < BLINK_ON;
    if (on !== this.ledOn) {
      this.ledOn = on;
      this.notifMat.color.copy(on ? this.led : LED_OFF);
    }
    if (this.light) this.light.intensity = vis ? show * (0.08 + 0.9 * night) : 0;
  }

  private screenBox(i: number): THREE.Box3 | null {
    const s = this.screens[i];
    if (!s) return null;
    s.geometry.computeBoundingBox();
    return s.geometry.boundingBox;
  }

  /**
   * The four corners of the screen drawn now, in the world (top left, top
   * right, bottom right, bottom left; `out` holds four vectors); false if
   * the phone has no screen.
   */
  screenCorners(out: THREE.Vector3[]): boolean {
    const s = this.screens[this.lod] ?? this.screens[0];
    const box = this.screenBox(this.lod) ?? this.screenBox(0);
    if (!s || !box) return false;
    s.updateWorldMatrix(true, false);
    const z = box.max.z;
    out[0].set(box.min.x, box.max.y, z);
    out[1].set(box.max.x, box.max.y, z);
    out[2].set(box.max.x, box.min.y, z);
    out[3].set(box.min.x, box.min.y, z);
    for (const v of out) v.applyMatrix4(s.matrixWorld);
    return true;
  }

  /** Which model is drawn (tests). */
  get level(): 0 | 1 {
    return this.lod;
  }

  /** The LED is lit now (tests). */
  get lit(): boolean {
    return this.ledOn;
  }

  dispose() {
    this.object.removeFromParent();
    this.picture?.dispose();
    if (this.own) for (const m of [this.frameMat, this.edgeMat, this.notifMat, this.screenMat]) m.dispose();
  }
}
