// The hoverboard on its own (no rider): the procedural TENZA deck in each
// board's body style with its decal, 360° LED strip, turbines, ion cores,
// boost plumes, ground halo, nose screen and headlight lenses, rear fins
// (high-end boards) and ultimate wings; the VOLT-X and RIDE-X models once
// loaded. The rider (PlayerModel), the other players and the TENZA app's 3D
// viewer all build the board here, so the game and the app always show the
// same one.
import * as THREE from 'three';
import type { HoverboardCustomization } from '../../types';
import { SUPPORTER_BOARD_ID, getHoverboard } from '../../data/hoverboards';
import { boardLogoMaterial, boardLogoMesh } from './BoardLogo';
import { getGlowTexture } from '../world/textures';
import { VOLT_X_ID, VoltXBoard, loadVoltX } from './VoltXModel';
import { RIDE_X_ID, RideXBoard, loadRideX } from './RideXModel';
import { HOVERBOARD_X_ID, HoverboardXBoard, loadHoverboardX } from './HoverboardXModel';
import { joinStill } from '../world/geometry';
import { ESKATE_ID } from '../../data/eskate';
import { ESkateBoard } from './ESkateModel';
import { NY_ID } from '../../data/newYear';
import { NewYearBoard, loadNewYear, newYearLook } from './NewYearModel';
import { PremiumBoard, isPremiumBoard, loadPremiumBoard } from './PremiumBoardModel';
import { GrimeState, dressWithGrime, measureDeckTop } from './GrimeFilm';
import { NoelBoard, loadNoel } from './NoelModel';
import { NOEL_ID, DEFAULT_NOEL_MOTIFS, type NoelMotifs } from '../../data/noel';
import { GearSet } from './BoardGear';

export type DecalPattern = 'standard' | 'cyber_stripes' | 'world_cup_gold' | 'matrix_grid' | 'tron_light' | 'dragon_celestial' | 'titan_diamond' | 'plasma_4d' | 'supporter_neon';

/** The Supporter Pack's neon skin: the designer's pictures (public/textures) and settings. */
export const SUPPORTER_SKIN = {
  motif: 'textures/supporter-skin-neon-motif.webp',
  logo: 'textures/supporter-skin-neon-logo.webp',
  body: 0x0a0b0e, metal: 0.15, rough: 0.22,
  led: 0x00e5ff,
} as const;

/** A picture from public/ as a texture (an empty one outside a browser: the tests build boards in Node). */
function publicTexture(file: string, flipY: boolean): THREE.Texture {
  if (typeof document === 'undefined') return new THREE.Texture();
  const t = new THREE.TextureLoader().load(new URL(file, document.baseURI).href);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = flipY;
  t.anisotropy = 4;
  return t;
}

let supporterLogo: THREE.MeshStandardMaterial | null = null;
/** The Supporter skin's glowing logo: a copy of the logo material, never the one all the boards share. */
function supporterLogoMaterial(): THREE.MeshStandardMaterial {
  if (supporterLogo) return supporterLogo;
  const m = boardLogoMaterial().clone();
  const tex = publicTexture(SUPPORTER_SKIN.logo, true);
  m.map = tex;
  m.emissiveMap = tex;
  m.emissiveIntensity = 1.2;
  m.visible = typeof document !== 'undefined';
  supporterLogo = m;
  return m;
}

const BODY_STYLES: Record<number, [number, number, number]> = {
  0: [0x2a2c36, 0.3, 0.7], 1: [0x0f172a, 0.8, 0.2], 2: [0x1e1b4b, 0.9, 0.15], 3: [0x083344, 0.95, 0.1],
  4: [0xca8a04, 1.0, 0.08], 5: [0x310c1f, 0.9, 0.15], 6: [0x064e3b, 0.95, 0.1], 7: [0x854d0e, 1.0, 0.05],
  8: [0x2e1065, 0.95, 0.05], 9: [0x111827, 0.7, 0.3], 10: [0x7c2d12, 0.9, 0.1], 11: [0xe2e8f0, 1.0, 0.05],
  12: [0x0f172a, 1.0, 0.02], 13: [0x3b0764, 1.0, 0.02], 14: [0x16181d, 0.6, 0.42], 15: [0x141518, 0.3, 0.45],
  [SUPPORTER_BOARD_ID]: [0x0a0f18, 0.9, 0.12],
};

/** Body colour, metalness and roughness of a board's deck. */
export function getBoardBodyStyle(id: number): [number, number, number] {
  return BODY_STYLES[id] || BODY_STYLES[0];
}

/** Thruster glow bought in the shop: the tint of the ion cores and the plumes (as the particle trail's). */
export const GLOW_TINT: Record<string, [number, number, number]> = {
  hyper_plasma: [0.98, 0.1, 0.85], overdrive_vortex: [0.65, 0.1, 1], antimatter_gold: [1, 0.82, 0.15], cosmic_tachyon: [0.05, 0.98, 0.8],
};

function decalTexture(pattern: DecalPattern): THREE.Texture {
  // (the Supporter skin: the designer's picture; its top is the nose, and the decal has v = 0 at the nose)
  if (pattern === 'supporter_neon') return publicTexture(SUPPORTER_SKIN.motif, false);
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0b0c10';
  ctx.fillRect(0, 0, 128, 256);
  switch (pattern) {
    case 'standard':
      ctx.strokeStyle = 'rgba(255,255,255,0.07)';
      for (let i = -256; i < 256; i += 6) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 256, 256); ctx.stroke(); }
      break;
    case 'cyber_stripes':
      ctx.fillStyle = '#06b6d4'; ctx.fillRect(40, 0, 12, 256); ctx.fillStyle = '#ec4899'; ctx.fillRect(76, 0, 12, 256);
      break;
    case 'world_cup_gold':
      ctx.fillStyle = '#b45309'; ctx.fillRect(0, 0, 128, 256);
      ctx.fillStyle = '#fde047'; ctx.beginPath(); ctx.arc(64, 128, 34, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#b45309'; ctx.font = 'bold 26px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('26', 64, 137);
      break;
    case 'matrix_grid':
      ctx.strokeStyle = '#22c55e'; ctx.lineWidth = 1.5;
      for (let x = 0; x < 128; x += 16) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 256); ctx.stroke(); }
      for (let y = 0; y < 256; y += 16) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(128, y); ctx.stroke(); }
      break;
    case 'tron_light':
      ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 4;
      ctx.strokeRect(10, 10, 108, 236); ctx.beginPath(); ctx.moveTo(64, 10); ctx.lineTo(64, 246); ctx.stroke();
      break;
    case 'dragon_celestial':
      ctx.fillStyle = '#7f1d1d'; ctx.fillRect(0, 0, 128, 256);
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2;
      for (let y = 0; y < 256; y += 14) for (let x = (y / 14) % 2 ? 7 : 0; x < 128; x += 14) { ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI); ctx.stroke(); }
      break;
    case 'titan_diamond':
      ctx.fillStyle = '#e2e8f0'; ctx.fillRect(0, 0, 128, 256);
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 2;
      for (let i = -256; i < 384; i += 20) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 128, 256); ctx.stroke(); ctx.beginPath(); ctx.moveTo(i + 128, 0); ctx.lineTo(i, 256); ctx.stroke(); }
      break;
    case 'plasma_4d': {
      const g = ctx.createLinearGradient(0, 0, 128, 256);
      g.addColorStop(0, '#f0abfc'); g.addColorStop(0.5, '#22d3ee'); g.addColorStop(1, '#a855f7');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 256);
      break;
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** What the board shows this frame. */
export interface BoardMeshState {
  time: number;
  dt: number;
  boardId: number;
  bodyColor: number;
  bodyMetal: number;
  bodyRough: number;
  decal: DecalPattern;
  /** LED colour (changed in place: blinking when the battery is low, rainbow on animated boards). */
  ledColor: THREE.Color;
  animatedLed: boolean;
  lowBattery: boolean;
  powered: boolean;
  mounted: boolean;
  ragdoll: boolean;
  /** m/s signed, and the share of the top speed. */
  speed: number;
  speedRatio: number;
  overdrive: boolean;
  headlightOn: boolean;
  headlightColor: string;
  isUltimate: boolean;
  /** Height of the board's root above the ground (the halo stays on the ground). */
  groundOffset: number;
  /** Battery 0…1 (the RIDE-X's gauge). */
  battery?: number;
  /** Turn rate (rad/s, + to the left): the RIDE-X's wheels. */
  yawRate: number;
  /** Thruster glow (shop › Customisation): tints the ion cores and the plumes. */
  glow?: string;
  /**
   * TENZA E-SKATE: its LEDs through the power-on sequence (0 … 1), its power
   * button's light, the LED strips switched on, the braking, a jolt for its
   * springs. Unset: lit as the board is powered (a shop display, the others).
   */
  skate?: { leds: number; button: number; ledsOn: boolean; brake: number; bump: number };
  /** Parked and rolling by itself (the e-skate called back): its speed (m/s). */
  parkedRoll?: number;
  /** TENZA NOËL 2026: its Christmas motifs (Complets by default). */
  noelMotifs?: NoelMotifs;
  /** The objects screwed on it (data/boardGear: their code). */
  gear?: string;
  /** How dark it is outside (0 day … 1 night): the glow of its little lights. */
  dark?: number;
}

export class BoardMesh {
  /** The whole board: its owner places and turns it. */
  readonly group = new THREE.Group();
  readonly ledLight: THREE.PointLight;
  private classic = new THREE.Group();
  private voltX: VoltXBoard | null = null;
  private voltXAsked = false;
  private rideX: RideXBoard | null = null;
  private rideXAsked = false;
  private hoverX: HoverboardXBoard | null = null;
  private hoverXAsked = false;
  private eskate: ESkateBoard | null = null;
  private newYear: NewYearBoard | null = null;
  private newYearAsked = false;
  /** TENZA NOËL 2026: the designer's model, once loaded. */
  private noel: NoelBoard | null = null;
  private noelAsked = false;
  /** The three top boards' designer models (11, 12, 13), once loaded. */
  private premium = new Map<number, PremiumBoard>();
  private premiumAsked = new Set<number>();
  /** The objects screwed on the board, once there are some. */
  private gear: GearSet | null = null;
  /** Dirt, snow and the motif on the board's surfaces (GrimeFilm): the rider's board's set by the game. */
  private grimeSt = new GrimeState(this.group);
  /** The Hoverboard-X models dressed with it, and how many meshes each had then (models filled in later are dressed again). */
  private dressed = new Map<THREE.Object3D, number>();
  private dressCheck = 0;
  private celebratePending = false;
  private deckMat = new THREE.MeshStandardMaterial({ color: 0x12131a, roughness: 0.25, metalness: 0.85 });
  private decalMat = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.2 });
  private ledMat = new THREE.MeshBasicMaterial({ color: 0x00e0ff, toneMapped: false });
  private ionMat = new THREE.MeshBasicMaterial({ color: 0x00e0ff, transparent: true, opacity: 0.85, toneMapped: false });
  private haloMat = new THREE.MeshBasicMaterial({ map: getGlowTexture(), color: 0x00e0ff, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending });
  private boostMat = new THREE.MeshBasicMaterial({ color: 0xffaa00, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
  private headlightMat = new THREE.MeshBasicMaterial({ color: 0x444444, toneMapped: false });
  private screenMat = new THREE.MeshBasicMaterial({ color: 0x00e0ff, toneMapped: false });
  private wingMat = new THREE.MeshBasicMaterial({ color: 0x00ffff, transparent: true, opacity: 0.9, toneMapped: false });
  private wingInnerMat = new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.95, toneMapped: false });
  private decalCache = new Map<DecalPattern, THREE.Texture>();
  /** The logo between the foot pads (the Supporter skin puts its own on this board only). */
  private logo: THREE.Mesh | null = null;
  private currentDecal: DecalPattern | null = null;
  private turbines: THREE.Group[] = [];
  private thrusters: THREE.Mesh[] = [];
  private ionCores: THREE.Mesh[] = [];
  private boostPlumes: THREE.Mesh[] = [];
  private wingRings: THREE.Mesh[] = [];
  private halo: THREE.Mesh;
  private fins = new THREE.Group();
  /** High-end details: chrome side rails (from id 9), splitter and diffuser (from id 11). */
  private rails = new THREE.Group();
  private aero = new THREE.Group();
  private wings = new THREE.Group();
  private tint = new THREE.Color();
  private white = new THREE.Color(0xffffff);

  constructor(private shadows: boolean) {
    this.group.add(this.classic);
    this.build();
    this.halo = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 3.2).rotateX(-Math.PI / 2), this.haloMat);
    this.halo.name = 'halo';
    this.group.add(this.halo);
    this.ledLight = new THREE.PointLight(0x00e0ff, 2.5, 8, 2);
    this.ledLight.position.y = -0.25;
    this.group.add(this.ledLight);
    // the dirt and the snow on the code-built deck's surfaces (not the shared logo, not the glows)
    const logo = boardLogoMaterial();
    for (const part of [this.classic, this.fins, this.rails, this.aero]) dressWithGrime(part, this.grimeSt, false, (m) => m === logo);
  }

  /** Dirt and snow on this board's surfaces (0 … 1): the rider's board. */
  setGrime(dirt: number, snow: number, ice = 0) {
    this.grimeSt.ice = Math.max(0, Math.min(1, ice));
    this.grimeSt.dirt = Math.max(0, Math.min(1, dirt));
    this.grimeSt.snow = Math.max(0, Math.min(1, snow));
  }

  /**
   * A Hoverboard-X model shown: dirt and snow on its surfaces and the motif
   * projected on its deck's top (dressed once, again if its meshes changed:
   * a designer file that arrived after the code-built one).
   */
  private dressX(model: THREE.Object3D, time: number) {
    const seen = this.dressed.get(model);
    if (seen !== undefined && time - this.dressCheck < 1) return;
    let n = 0;
    model.traverse((o) => { if ((o as THREE.Mesh).isMesh) n++; });
    if (seen === n) return;
    this.dressCheck = time;
    this.dressed.set(model, n);
    dressWithGrime(model, this.grimeSt, true);
    const v = model.visible;
    model.visible = true;
    // (HOVERBOARD-X: its wings are level with its deck)
    measureDeckTop(model, this.group, this.grimeSt, model === this.hoverX?.group ? /^Cube013_[12]_0$/ : undefined);
    model.visible = v;
  }

  private build() {
    const b = this.classic;
    // --- The deck: a sculpted board, not a box --------------------------------------------------
    // Its outline is a long rounded shape (round nose and tail), its edges are
    // bevelled, and the nose and the tail rise in kicks; the rim, the LED band,
    // the grip and the decal all follow that same shape.
    const deckGeo = kicked(extruded(roundedRect(0.95, 2.3, 0.4), 0.1, 0.022), -0.05);
    const deck = new THREE.Mesh(deckGeo, this.deckMat);
    deck.castShadow = this.shadows;
    b.add(deck);
    const decal = new THREE.Mesh(kicked(flatShape(roundedRect(0.84, 2.1, 0.34)), 0.0715), this.decalMat);
    b.add(decal);
    // the rim round the deck (bumper) and the LED band under its edge
    const bumperMat = new THREE.MeshStandardMaterial({ color: 0x1e202e, roughness: 0.35, metalness: 0.75 });
    const rim = new THREE.Mesh(kicked(extruded(ringShape(1.01, 2.36, 0.43, 0.93, 2.28, 0.39), 0.07, 0.008), -0.045), bumperMat);
    b.add(rim);
    const led = new THREE.Mesh(kicked(extruded(ringShape(0.985, 2.335, 0.415, 0.9, 2.25, 0.375), 0.022, 0), -0.068), this.ledMat);
    b.add(led);
    // grip pads with ribs (a touch raised), the toes and heels zones
    const padMat = new THREE.MeshStandardMaterial({ color: 0x090a0f, roughness: 0.95 });
    const ribMat = new THREE.MeshStandardMaterial({ color: 0x15171f, roughness: 0.8 });
    for (const z of [-0.6, 0.6]) {
      const pad = new THREE.Mesh(kicked(extruded(roundedRect(0.72, 0.62, 0.08), 0.012, 0.004).translate(0, 0, z), 0.072), padMat);
      b.add(pad);
      for (let k = -4; k <= 4; k++) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.008, 0.018), ribMat);
        rib.position.set(0, 0.0875 + kick(z + k * 0.06), z + k * 0.06);
        b.add(rib);
      }
    }
    // The TENZA logo between the foot pads (the screen is on the nose)
    this.logo = boardLogoMesh(0.84, 0.0725);
    b.add(this.logo);
    // the screen, set into the nose (tilted with the kick)
    const screen = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.03, 0.15), this.screenMat);
    screen.position.set(0, 0.075 + kick(0.98), 0.98);
    screen.rotation.x = -Math.atan(kickSlope(0.98));
    b.add(screen);
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.026, 0.19), bumperMat);
    bezel.position.copy(screen.position).y -= 0.006;
    bezel.rotation.x = screen.rotation.x;
    b.add(bezel);
    // headlights: two lenses in the round of the nose, looking ahead
    for (const x of [-0.24, 0.24]) {
      const zEdge = noseEdge(x) + 0.008;
      const hl = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.13, 4, 10).rotateZ(Math.PI / 2), this.headlightMat);
      hl.position.set(x, 0.005 + kick(zEdge), zEdge);
      hl.rotation.y = -Math.atan2(x * 0.6, 1);
      b.add(hl);
    }
    // --- Underneath: two thrusters, each in its nacelle -------------------------------------------
    const ringGeo = new THREE.TorusGeometry(0.32, 0.05, 12, 40);
    const hubMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.9, roughness: 0.2 });
    const bladeMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.9, roughness: 0.12 });
    const nacelleMat = new THREE.MeshStandardMaterial({ color: 0x14161d, metalness: 0.8, roughness: 0.3, side: THREE.DoubleSide });
    const nacelleGeo = new THREE.CylinderGeometry(0.39, 0.36, 0.11, 40, 1, true);
    const lipGeo = new THREE.TorusGeometry(0.385, 0.018, 8, 40).rotateX(Math.PI / 2);
    for (const z of [0.7, -0.7]) {
      const nacelle = new THREE.Mesh(nacelleGeo, nacelleMat);
      nacelle.position.set(0, -0.11, z);
      b.add(nacelle);
      const lip = new THREE.Mesh(lipGeo, bumperMat);
      lip.position.set(0, -0.165, z);
      b.add(lip);
      // struts from the deck to the nacelle
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.07, 0.12), nacelleMat);
        strut.position.set(Math.cos(a) * 0.37, -0.07, z + Math.sin(a) * 0.37);
        strut.rotation.y = -a;
        b.add(strut);
      }
      const ring = new THREE.Mesh(ringGeo, this.ledMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0, -0.12, z);
      b.add(ring);
      this.thrusters.push(ring);
      // the turbine: a hub with a cone, eight pitched blades
      const turbine = new THREE.Group();
      turbine.add(new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.05, 20), hubMat));
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.08, 20).rotateX(Math.PI), hubMat);
      cone.position.y = -0.065;
      turbine.add(cone);
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.008, 0.06), bladeMat);
        blade.position.set(0.15 * Math.cos(a), 0, 0.15 * Math.sin(a));
        blade.rotation.set(0, -a, 0.38);
        turbine.add(blade);
      }
      joinStill(turbine, [hubMat, bladeMat]);
      turbine.position.set(0, -0.12, z);
      b.add(turbine);
      this.turbines.push(turbine);
      const ion = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 14), this.ionMat);
      ion.position.set(0, -0.12, z);
      b.add(ion);
      this.ionCores.push(ion);
      const plume = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.04, 0.9, 20, 1, true).translate(0, -0.45, 0), this.boostMat);
      plume.position.set(0, -0.14, z);
      plume.visible = false;
      b.add(plume);
      this.boostPlumes.push(plume);
    }
    // the battery pack between them (a ribbed belly pan)
    const belly = new THREE.Mesh(extruded(roundedRect(0.5, 0.5, 0.08), 0.05, 0.012).translate(0, -0.085, 0), nacelleMat);
    b.add(belly);
    for (let k = -3; k <= 3; k++) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.018, 0.012), hubMat);
      fin.position.set(0, -0.112, k * 0.06);
      b.add(fin);
    }

    // (what never moves on its own: one mesh per material)
    joinStill(b, [bumperMat, padMat, ribMat, nacelleMat, hubMat, this.headlightMat]);

    // --- High-end boards (from the Cyber Phantom on): chrome side rails with LED inserts ---------
    this.rails.name = 'rails';
    const chrome = new THREE.MeshStandardMaterial({ color: 0xd7dde6, metalness: 1, roughness: 0.12 });
    for (const x of [-0.5, 0.5]) {
      const rail = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 1.3, 6, 12).rotateX(Math.PI / 2), chrome);
      rail.position.set(x, 0.0, 0);
      this.rails.add(rail);
      const insert = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.012, 1.1), this.ledMat);
      insert.position.set(x + Math.sign(x) * 0.022, 0.0, 0);
      this.rails.add(insert);
    }
    joinStill(this.rails, [chrome, this.ledMat]);
    this.rails.visible = false;
    this.group.add(this.rails);

    // --- The top of the range (Titan, Ultimate, Apex): a front splitter and a rear diffuser --------
    this.aero.name = 'aero';
    const carbon = new THREE.MeshStandardMaterial({ color: 0x0c0d11, metalness: 0.6, roughness: 0.35 });
    const splitter = new THREE.Mesh(kicked(extruded(lensShape(0.86, 0.22), 0.015, 0.004).translate(0, 0, 1.13), -0.075), carbon);
    this.aero.add(splitter);
    const diffuser = new THREE.Mesh(kicked(extruded(lensShape(0.86, 0.24), 0.02, 0.004).rotateY(Math.PI).translate(0, 0, -1.13), -0.08), carbon);
    this.aero.add(diffuser);
    for (const x of [-0.27, -0.09, 0.09, 0.27]) {
      const strake = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.05, 0.2), carbon);
      strake.position.set(x, -0.08 + kick(-1.12) - 0.025, -1.12);
      strake.rotation.x = Math.atan(kickSlope(-1.12));
      this.aero.add(strake);
    }
    joinStill(this.aero, [carbon]);
    this.aero.visible = false;
    this.group.add(this.aero);

    // Rear fins (high-end boards): swept wing-shaped fins, an LED strip along their top edge
    this.fins.name = 'fins';
    const finMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.9, roughness: 0.2 });
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(0.52, 0);
    finShape.quadraticCurveTo(0.2, 0.08, 0.08, 0.27);
    finShape.lineTo(-0.02, 0.27);
    finShape.quadraticCurveTo(0.02, 0.12, 0, 0);
    const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2, curveSegments: 10 })
      .translate(0, 0, -0.015).rotateY(-Math.PI / 2);
    for (const x of [-0.42, 0.42]) {
      const fin = new THREE.Mesh(finGeo, finMat);
      fin.position.set(x, 0.05 + kick(-0.8), -0.8);
      fin.rotation.x = 0.12;
      fin.rotation.z = -Math.sign(x) * 0.12;
      this.fins.add(fin);
      // (the LED strip on the fin's top edge, with it)
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.012, 0.11), this.ledMat);
      strip.position.set(0, 0.275, 0.03);
      fin.add(strip);
    }
    this.group.add(this.fins);

    // Ultimate "divine wings"
    this.wings.name = 'wings';
    const wGeo = new THREE.TorusGeometry(0.5, 0.04, 8, 24);
    const wInGeo = new THREE.TorusGeometry(0.35, 0.03, 8, 24);
    for (const x of [-0.72, 0.72]) {
      const r1 = new THREE.Mesh(wGeo, this.wingMat);
      r1.scale.set(1.8, 0.5, 1);
      r1.position.set(x, 0, 0);
      r1.rotation.y = Math.PI / 2;
      this.wings.add(r1);
      const r2 = new THREE.Mesh(wInGeo, this.wingInnerMat);
      r2.scale.set(1.8, 0.5, 1);
      r2.position.set(x * 1.02, 0, 0);
      r2.rotation.y = Math.PI / 2;
      this.wings.add(r2);
      this.wingRings.push(r1, r2);
    }
    this.wings.visible = false;
    this.group.add(this.wings);
  }

  private setDecal(pattern: DecalPattern) {
    if (this.currentDecal === pattern) return;
    this.currentDecal = pattern;
    let tex = this.decalCache.get(pattern);
    if (!tex) {
      tex = decalTexture(pattern);
      this.decalCache.set(pattern, tex);
    }
    this.decalMat.map = tex;
    // Supporter skin: the neon motif glows softly (the picture is also the emission)
    const neon = pattern === 'supporter_neon';
    this.decalMat.emissiveMap = neon ? tex : null;
    this.decalMat.emissive.setHex(neon ? 0xffffff : 0x000000);
    this.decalMat.emissiveIntensity = neon ? 0.9 : 1;
    this.decalMat.roughness = neon ? 0.38 : 0.6;
    this.decalMat.metalness = neon ? 0 : 0.2;
    if (this.logo) this.logo.material = neon ? supporterLogoMaterial() : boardLogoMaterial();
    this.decalMat.needsUpdate = true;
  }

  /** The VOLT-X / RIDE-X model is the one shown (loaded). */
  get showingVoltX(): boolean {
    return Boolean(this.voltX?.group.visible);
  }
  get showingRideX(): boolean {
    return Boolean(this.rideX?.group.visible);
  }
  get showingHoverX(): boolean {
    return Boolean(this.hoverX?.group.visible);
  }
  get showingESkate(): boolean {
    return Boolean(this.eskate?.group.visible);
  }

  /** The code-built deck is the one shown (also while a board's own model is being read). */
  get showingClassic(): boolean {
    return this.classic.visible;
  }

  /** The e-skate's deck (its roll and lift), while it is shown. */
  get skateDeck(): { roll: number; lift: number } | undefined {
    const e = this.eskate;
    return e && e.group.visible ? { roll: e.deckRoll, lift: e.deckLift } : undefined;
  }
  /** Is a top board's own model on show (its file read)? */
  get showingPremium(): boolean {
    for (const b of this.premium.values()) if (b.group.visible) return true;
    return false;
  }
  get showingNewYear(): boolean {
    return Boolean(this.newYear?.group.visible);
  }
  /**
   * The fans under the board (rad/s): they never stop — a slow idle when the
   * board is off, a steady spin when on, faster with the speed and the boost.
   * 0 on the boards without fans (wheels; the Hoverboard-X line but the VOLT-X).
   */
  get fanSpeed(): number {
    return this.hasFans ? this.fanRate : 0;
  }
  private fanRate = 0;
  private hasFans = true;
  /** TENZA NEW YEAR 2027: its golden fireworks (once the model is there). */
  celebrate() {
    if (this.newYear) this.newYear.celebrate();
    else this.celebratePending = true;
  }
  /** Colour of the VOLT-X energy trail (from its core), once its model is shown. */
  get coreGlow(): THREE.Color | undefined {
    return this.voltX?.group.visible ? this.voltX.trail : undefined;
  }

  update(s: BoardMeshState) {
    const { time, dt } = s;
    // Supporter skin: glossy black shell and cyan LEDs; its picture on the designers' boards too, once loaded
    const neon = s.decal === 'supporter_neon';
    this.deckMat.color.setHex(neon ? SUPPORTER_SKIN.body : s.bodyColor);
    this.deckMat.metalness = neon ? SUPPORTER_SKIN.metal : s.bodyMetal;
    this.deckMat.roughness = neon ? SUPPORTER_SKIN.rough : s.bodyRough;
    this.setDecal(s.decal);
    const motif = neon && !this.decalMat.map?.image ? null : this.decalMat.map;
    if (s.decal === 'plasma_4d' && this.decalMat.map) this.decalMat.map.offset.y = (time * 0.2) % 1;

    const led = s.ledColor;
    if (neon && !s.animatedLed) led.setHex(SUPPORTER_SKIN.led);
    const glow = s.glow ? GLOW_TINT[s.glow] : undefined;
    if (s.powered) {
      if (s.lowBattery && s.mounted) led.setHex(Math.sin(time * 15) > 0 ? 0xff1100 : 0xff7700);
      else if (s.animatedLed) led.setHSL((time * 0.1) % 1, 1, 0.55);
      this.ledMat.color.copy(led);
      // (the thruster glow bought for the board tints the ion cores)
      if (glow) this.ionMat.color.copy(led).lerp(this.tint.setRGB(glow[0], glow[1], glow[2]), 0.7);
      else this.ionMat.color.copy(led);
      this.ionMat.opacity = 0.65 + Math.sin(time * 15) * 0.25;
      this.haloMat.color.copy(led);
      this.haloMat.opacity = s.mounted ? 0.28 + Math.sin(time * 8) * 0.08 + s.speedRatio * 0.1 : 0.1;
      this.screenMat.color.setHex(s.lowBattery ? 0xff3300 : 0x00e0ff);
      this.ledLight.color.copy(led);
      this.ledLight.intensity = s.overdrive ? 7 : 2.2 + s.speedRatio * 1.5;
    } else {
      this.ledMat.color.setHex(0x111111);
      this.ionMat.opacity = 0;
      this.haloMat.opacity = 0;
      this.screenMat.color.setHex(0x111111);
      this.ledLight.intensity = 0;
    }
    // The fans: turning in a loop, eased towards their speed; off, they slow down to a stop
    const fanTo = (s.powered ? 14 + Math.min(60, Math.abs(s.speed) * 1.4) + (s.overdrive ? 18 : 0) : 0);
    this.fanRate += (fanTo - this.fanRate) * Math.min(1, dt * (fanTo > this.fanRate ? 1.6 : 0.6));
    for (const t of this.turbines) t.visible = true;
    for (const c of this.ionCores) c.visible = s.powered;
    this.halo.visible = s.powered;
    this.halo.position.y = -s.groundOffset + 0.03;

    // TENZA VOLT-X: its own model (once loaded; the classic deck meanwhile)
    // and its energy core lit by the speed
    const isVoltX = s.boardId === VOLT_X_ID;
    if (isVoltX && !this.voltXAsked) {
      this.voltXAsked = true;
      void loadVoltX().then((m) => {
        if (!m) return;
        this.voltX = new VoltXBoard(m, this.shadows);
        this.voltX.group.visible = false;
        this.group.add(this.voltX.group);
      });
    }
    const showVoltX = isVoltX && this.voltX !== null;
    // TENZA RIDE-X: its own model on its two wheels (once loaded)
    const isRideX = s.boardId === RIDE_X_ID;
    if (isRideX && !this.rideXAsked) {
      this.rideXAsked = true;
      void loadRideX().then((t) => {
        if (!t) return;
        this.rideX = new RideXBoard(t, this.shadows);
        this.rideX.group.visible = false;
        this.group.add(this.rideX.group);
      });
    }
    const showRideX = isRideX && this.rideX !== null;
    // HOVERBOARD-X: the designer's model (once loaded; the classic deck meanwhile)
    const isHoverX = s.boardId === HOVERBOARD_X_ID;
    if (isHoverX && !this.hoverXAsked) {
      this.hoverXAsked = true;
      void loadHoverboardX().then((scene) => {
        if (!scene) return;
        this.hoverX = new HoverboardXBoard(scene, this.shadows);
        this.hoverX.group.visible = false;
        this.group.add(this.hoverX.group);
      });
    }
    const showHoverX = isHoverX && this.hoverX !== null;
    // TENZA E-SKATE: built in code (the designer's file replaces it when it is there)
    const showSkate = s.boardId === ESKATE_ID;
    if (showSkate && !this.eskate) {
      this.eskate = new ESkateBoard(this.shadows);
      this.group.add(this.eskate.group);
    }
    if (this.eskate) {
      this.eskate.group.visible = showSkate;
      if (showSkate) {
        const riding = s.mounted || s.ragdoll;
        const k = s.skate ?? { leds: s.powered ? 1 : 0, button: s.powered ? 1 : 0, ledsOn: true, brake: 0, bump: 0 };
        this.eskate.update({
          dt, speed: riding ? s.speed : s.parkedRoll ?? 0, yawRate: riding ? s.yawRate : 0, leds: k.leds, button: k.button, ledsOn: k.ledsOn,
          led, brake: k.brake, battery: s.battery ?? 1, bump: k.bump,
        });
      }
    }
    // TENZA NEW YEAR 2027: the designer's model (once loaded; the classic deck meanwhile)
    const isNY = s.boardId === NY_ID;
    if (isNY && !this.newYearAsked) {
      this.newYearAsked = true;
      void loadNewYear().then((m) => {
        if (!m) return;
        this.newYear = new NewYearBoard(m, this.shadows);
        this.newYear.group.visible = false;
        this.group.add(this.newYear.group);
        if (this.celebratePending) this.newYear.celebrate();
        this.celebratePending = false;
      });
    }
    const showNY = isNY && this.newYear !== null;
    if (this.newYear) {
      this.newYear.group.visible = showNY;
      if (showNY) this.newYear.update({ dt, speed: s.mounted || s.ragdoll ? s.speed : 0, powered: s.powered, boost: s.overdrive });
    }
    // Titan Godmode Genesis, Ultimate Godmode Infinity, Apex Hyperion 100K, TENZA ÉCLAT: the designer's models (once loaded)
    const isPremium = isPremiumBoard(s.boardId);
    if (isPremium && !this.premiumAsked.has(s.boardId)) {
      const id = s.boardId;
      this.premiumAsked.add(id);
      void loadPremiumBoard(id).then((m) => {
        if (!m) return;
        const b = new PremiumBoard(id, m, this.shadows);
        dressWithGrime(b.group, this.grimeSt, false);
        b.group.visible = false;
        this.premium.set(id, b);
        this.group.add(b.group);
      });
    }
    const premium = isPremium ? this.premium.get(s.boardId) ?? null : null;
    const showPremium = premium !== null;
    for (const [id, b] of this.premium) {
      b.group.visible = showPremium && id === s.boardId;
      if (b.group.visible) {
        const riding = s.mounted || s.ragdoll;
        b.update({ dt, speed: riding ? s.speed : 0, speedRatio: riding ? s.speedRatio : 0, powered: s.powered, boost: s.overdrive, fanRate: this.fanRate });
        // the shop's motifs on its deck ('standard': the designer's own)
        b.setMotif(s.decal === 'standard' ? null : motif, neon ? 1 : undefined);
        if (s.decal === 'plasma_4d') b.scrollMotif((time * 0.2) % 1);
      }
    }
    // TENZA NOËL 2026: the designer's model (once loaded; the classic deck meanwhile)
    const isNoel = s.boardId === NOEL_ID;
    if (isNoel && !this.noelAsked) {
      this.noelAsked = true;
      void loadNoel().then((m) => {
        if (!m) return;
        this.noel = new NoelBoard(m, this.shadows);
        this.noel.group.visible = false;
        this.group.add(this.noel.group);
        dressWithGrime(this.noel.group, this.grimeSt, false);
      });
    }
    const showNoel = isNoel && this.noel !== null;
    if (this.noel) {
      this.noel.group.visible = showNoel;
      if (showNoel) this.noel.update({ dt, time, fanRate: this.fanRate, powered: s.powered, boost: s.overdrive, motifs: s.noelMotifs ?? DEFAULT_NOEL_MOTIFS });
    }
    this.classic.visible = !showVoltX && !showRideX && !showHoverX && !showSkate && !showNY && !showPremium && !showNoel;
    if (this.hoverX) {
      this.hoverX.group.visible = showHoverX;
      if (showHoverX) {
        this.hoverX.update({ dt, time, speed: s.mounted || s.ragdoll ? s.speed : 0, powered: s.powered, led });
        if (s.powered) {
          this.ledLight.color.copy(this.hoverX.glow);
          this.ledLight.intensity = 1.6;
        }
      }
    }
    if (this.voltX) {
      this.voltX.group.visible = showVoltX;
      if (showVoltX) {
        this.voltX.update(dt, time, s.speed, s.powered, s.mounted, led, this.fanRate);
        if (s.powered) {
          // The glow under the board swells with the core's energy
          const e = this.voltX.level;
          this.ledLight.color.copy(this.voltX.glow);
          this.ledLight.intensity = s.overdrive ? 7 : 1.2 + e * 4.5;
          this.haloMat.color.copy(this.voltX.glow);
          if (s.mounted) this.haloMat.opacity = 0.12 + e * 0.5 + Math.sin(time * (4 + e * 10)) * 0.04;
        }
      }
    }
    if (this.rideX) {
      this.rideX.group.visible = showRideX;
      if (showRideX) {
        // On its wheels: they turn while it is ridden (parked, the rider walks away from it)
        const riding = s.mounted || s.ragdoll;
        this.rideX.update({
          dt, speed: riding ? s.speed : 0, yawRate: riding ? s.yawRate : 0, powered: s.powered, led,
          headlights: s.headlightOn, battery: s.battery ?? null,
        });
        // No levitation glow: the light of its wheel rings and accents, close to the ground
        this.halo.visible = false;
        this.ledLight.position.y = 0.04;
        if (s.powered) {
          this.ledLight.color.copy(this.rideX.glow);
          this.ledLight.intensity = 1.4;
        }
      }
    }
    if (showNY && this.newYear) {
      // On its four wheels: no levitation, the gold light of its LEDs close to the ground
      this.halo.visible = false;
      for (const t of this.turbines) t.visible = false;
      for (const c of this.ionCores) c.visible = false;
      this.ledLight.position.y = 0.02;
      this.ledLight.color.copy(this.newYear.glow);
      this.ledLight.intensity = s.powered ? 1.4 : 0;
    } else if (showSkate && this.eskate) {
      // On its wheels, close to the ground: the light of its LED rings
      this.halo.visible = false;
      for (const t of this.turbines) t.visible = false;
      for (const c of this.ionCores) c.visible = false;
      this.ledLight.position.y = 0.02;
      this.ledLight.color.copy(this.eskate.glow);
      this.ledLight.intensity = this.eskate.glow.getHSL({ h: 0, s: 0, l: 0 }).l > 0.01 ? 1.1 : 0;
    } else if (!showRideX) this.ledLight.position.y = -0.25;
    if (showNoel && this.noel) {
      // (its own fans and neon: the code-built turbines stay hidden; the garland's colours under it)
      for (const t of this.turbines) t.visible = false;
      for (const c of this.ionCores) c.visible = false;
      if (s.powered) {
        this.ledLight.color.copy(this.noel.glow);
        this.ledLight.intensity = s.overdrive ? 3.5 : 1.5;
        this.haloMat.color.copy(this.noel.glow);
      }
    }
    if (showPremium && premium) {
      // (its own rotors, plumes and rings: the code-built ones stay hidden)
      for (const t of this.turbines) t.visible = false;
      for (const c of this.ionCores) c.visible = false;
      if (s.powered) {
        this.ledLight.color.copy(premium.glow);
        this.ledLight.intensity = s.overdrive ? 4 : 1.6;
        this.haloMat.color.copy(premium.glow);
      }
    }

    // The Hoverboard-X line: the motif projected on the deck's top, the dirt and the snow on its surfaces
    const xModel = showVoltX ? this.voltX?.group : showRideX ? this.rideX?.group : showHoverX ? this.hoverX?.group : showSkate ? this.eskate?.group : showNY ? this.newYear?.group : undefined;
    if (xModel) this.dressX(xModel, time);
    this.grimeSt.motif = xModel && s.decal !== 'standard' ? motif : null;
    this.grimeSt.motifGlow = neon ? 0.9 : 0;
    this.grimeSt.scroll = s.decal === 'plasma_4d' ? (time * 0.2) % 1 : 0;

    // the code-built deck's two turbines, counter-rotating
    this.turbines[0].rotation.y += this.fanRate * dt;
    this.turbines[1].rotation.y -= this.fanRate * dt;
    this.hasFans = !showRideX && !showHoverX && !showSkate && !showNY;

    // Boost plumes
    const boost = s.powered && s.overdrive;
    for (const p of this.boostPlumes) {
      p.visible = !showSkate && !showNY && !showPremium && !showNoel && (boost || (s.powered && s.mounted && s.speedRatio > 0.05));
      const intensity = boost ? 1 : s.speedRatio * 0.35;
      p.scale.set(0.9 + Math.sin(time * 50) * 0.08, 0.6 + intensity * (1.2 + Math.sin(time * 40) * 0.25), 0.9);
    }
    this.boostMat.opacity = boost ? 0.75 + Math.sin(time * 30) * 0.2 : 0.25 * s.speedRatio;
    this.boostMat.color.copy(glow ? this.ionMat.color : led).lerp(this.white, boost ? 0.35 : 0.1);
    for (const r of this.thrusters) {
      const sc = boost ? 1.5 : 1;
      r.scale.set(sc, sc, sc);
    }

    // The objects screwed on it (on the e-skate, they follow its deck)
    if (s.gear || this.gear) {
      if (!this.gear) {
        this.gear = new GearSet(this.shadows, newYearLook.lite);
        this.group.add(this.gear.group);
      }
      this.gear.update(s.gear ?? '', s.powered, s.dark ?? 0, time);
      const e = showSkate ? this.eskate : null;
      this.gear.group.position.y = e?.deckLift ?? 0;
      this.gear.group.rotation.z = e?.deckRoll ?? 0;
    }

    // The headlight lenses on the nose (the beam itself belongs to the rider's model)
    this.headlightMat.color.set(s.headlightOn && s.powered ? s.headlightColor : '#333333');

    this.fins.visible = s.boardId >= 6 && !showVoltX && !showRideX && !showHoverX && !showSkate && !showNY && !showPremium && !showNoel;
    this.rails.visible = this.fins.visible && s.boardId >= 9;
    this.aero.visible = this.fins.visible && s.boardId >= 11;
    // (the TENZA ÉCLAT has its own wings, in its file)
    const ultimate = s.isUltimate && s.boardId !== SUPPORTER_BOARD_ID && s.powered && !showSkate && !showNY && !showPremium && !showNoel;
    this.wings.visible = ultimate;
    if (ultimate) {
      this.wingRings.forEach((r, i) => {
        r.rotation.x = time * (i % 2 === 0 ? 3 : -4) * (i < 2 ? 1 : -1);
      });
      const pulse = 0.7 + Math.sin(time * 10) * 0.3;
      this.wingMat.opacity = pulse * 0.9;
      this.wingInnerMat.opacity = pulse * 0.95;
    }
  }

  /** Frees the GPU memory (the app's viewer, when it closes). */
  dispose() {
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    // (the VOLT-X / RIDE-X models share their meshes with the game's: left as they are)
    const skip = new Set<THREE.Object3D>([this.voltX?.group, this.rideX?.group, this.hoverX?.group, this.newYear?.group, this.noel?.group, ...[...this.premium.values()].map((b) => b.group)].filter((g): g is THREE.Group => Boolean(g)));
    // (the objects screwed on it free what is theirs)
    if (this.gear) skip.add(this.gear.group);
    this.gear?.dispose();
    const visit = (o: THREE.Object3D) => {
      if (skip.has(o)) return;
      const m = o as THREE.Mesh;
      if (m.geometry) geos.add(m.geometry);
      const mm = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mm)) mm.forEach((x) => mats.add(x));
      else if (mm) mats.add(mm);
      o.children.forEach(visit);
    };
    visit(this.group);
    geos.forEach((g) => g.dispose());
    // (the shared board logo material and glow texture stay: the game uses them too;
    // the halo's material is disposed, not its shared glow texture)
    const logo = boardLogoMaterial();
    mats.forEach((m) => { if (m !== logo) m.dispose(); });
    this.decalCache.forEach((t) => t.dispose());
    this.decalCache.clear();
  }
}

/** The look of a board from its id and its customization (the app's viewer; the game computes the same). */
export function boardLook(boardId: number, custom: HoverboardCustomization | null | undefined): Pick<BoardMeshState, 'bodyColor' | 'bodyMetal' | 'bodyRough' | 'decal' | 'animatedLed' | 'isUltimate' | 'headlightColor' | 'glow' | 'gear'> & { led: string } {
  const board = getHoverboard(boardId);
  const style = getBoardBodyStyle(boardId);
  return {
    bodyColor: style[0], bodyMetal: style[1], bodyRough: style[2],
    decal: (custom?.decalPattern || 'standard') as DecalPattern,
    animatedLed: Boolean(board.animatedLed), isUltimate: Boolean(board.isUltimate),
    headlightColor: custom?.headlightColor || '#ffffff',
    glow: board.isUltimate ? 'cosmic_tachyon' : custom?.thrusterGlow || 'standard',
    led: custom?.customLedColor || board.ledColor || '#00e0ff',
    gear: custom?.gear,
  };
}

/** A board on its own, dressed with its customization (the TENZA app's 3D viewer). */
export function createBoardMesh(boardId: number, custom: HoverboardCustomization | null | undefined, shadows = false): BoardMesh {
  const m = new BoardMesh(shadows);
  const look = boardLook(boardId, custom);
  m.update({
    time: 0, dt: 0, boardId, ...look, ledColor: new THREE.Color(look.led), lowBattery: false, powered: true, mounted: false, ragdoll: false,
    speed: 0, speedRatio: 0, overdrive: false, headlightOn: false, groundOffset: 0.3, yawRate: 0,
  });
  return m;
}

// --- Shapes of the classic deck ------------------------------------------------------------------
/** Where the nose and the tail start to rise (|z|, m), and how high they get at the very end. */
const KICK_FROM = 0.78;
const KICK_RISE = 0.12;
/** Height the deck rises at z (0 in the middle, up in the kicks). */
export function kick(z: number): number {
  const t = Math.max(0, Math.abs(z) - KICK_FROM) / (1.15 - KICK_FROM);
  return KICK_RISE * t * t;
}
function kickSlope(z: number): number {
  const t = Math.max(0, Math.abs(z) - KICK_FROM) / (1.15 - KICK_FROM);
  return (Math.sign(z) * 2 * KICK_RISE * t) / (1.15 - KICK_FROM);
}
/** A rounded rectangle w × l (x across, y along: becomes z), corner radius r. */
function roundedRect(w: number, l: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = w / 2, y = l / 2;
  // (the long sides in short steps: the faces get vertices all along, so the kicks bend only the ends)
  const side = (x0: number, y0: number, x1: number, y1: number) => {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.08));
    for (let i = 1; i <= n; i++) s.lineTo(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n);
  };
  s.moveTo(-x + r, -y);
  side(-x + r, -y, x - r, -y);
  s.quadraticCurveTo(x, -y, x, -y + r);
  side(x, -y + r, x, y - r);
  s.quadraticCurveTo(x, y, x - r, y);
  side(x - r, y, -x + r, y);
  s.quadraticCurveTo(-x, y, -x, y - r);
  side(-x, y - r, -x, -y + r);
  s.quadraticCurveTo(-x, -y, -x + r, -y);
  return s;
}
/** A band: an outer rounded rectangle with an inner one cut out. */
function ringShape(w: number, l: number, r: number, wi: number, li: number, ri: number): THREE.Shape {
  const s = roundedRect(w, l, r);
  const hole = roundedRect(wi, li, ri);
  s.holes.push(new THREE.Path(hole.getPoints(9).reverse()));
  return s;
}
/** A flat lens shape (w wide, d deep), for the splitter and the diffuser. */
function lensShape(w: number, d: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.quadraticCurveTo(0, d * 1.6, w / 2, 0);
  s.quadraticCurveTo(0, d * 0.4, -w / 2, 0);
  return s;
}
/** The shape extruded `h` thick, lying flat (top at y = h / 2), bevelled by `bevel`. */
function extruded(shape: THREE.Shape, h: number, bevel: number): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.001, h - 2 * bevel), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 9,
  });
  // (shape x → x, shape y → -z, extrusion → y)
  g.rotateX(Math.PI / 2).translate(0, h / 2 - bevel, 0);
  g.scale(1, 1, -1);
  // (mirroring turned the faces inside out: put them back)
  const idx = g.index;
  if (idx) for (let i = 0; i < idx.count; i += 3) { const a = idx.getX(i); idx.setX(i, idx.getX(i + 2)); idx.setX(i + 2, a); }
  else {
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), uv = g.getAttribute('uv');
    for (let i = 0; i < p.count; i += 3) for (const at of [p, n, uv]) {
      if (!at) continue;
      for (let c = 0; c < at.itemSize; c++) { const v = at.getComponent(i, c); at.setComponent(i, c, at.getComponent(i + 2, c)); at.setComponent(i + 2, c, v); }
    }
  }
  g.computeVertexNormals();
  return g;
}
/** The shape as a flat surface facing up, its UVs as the decal's (0 … 1 across, 1 at the tail). */
function flatShape(shape: THREE.Shape): THREE.BufferGeometry {
  const g = new THREE.ShapeGeometry(shape, 9);
  g.rotateX(-Math.PI / 2);
  const p = g.getAttribute('position');
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = (p.getX(i) - bb.min.x) / (bb.max.x - bb.min.x);
    uv[i * 2 + 1] = (bb.max.z - p.getZ(i)) / (bb.max.z - bb.min.z);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
/** Lifted to height y, its nose and tail bent up into the kicks (densified first so the bend is smooth). */
function kicked(g: THREE.BufferGeometry, y: number): THREE.BufferGeometry {
  g.translate(0, y, 0);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + kick(p.getZ(i)));
  p.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}
/** z of the nose's edge at x (its rounded corners). */
function noseEdge(x: number): number {
  const r = 0.4, cx = 0.475 - r, cz = 1.15 - r;
  const dx = Math.max(0, Math.abs(x) - cx);
  return cz + Math.sqrt(Math.max(0, r * r - dx * dx));
}
