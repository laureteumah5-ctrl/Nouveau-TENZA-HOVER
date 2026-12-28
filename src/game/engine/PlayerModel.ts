// Rider + hoverboard 3D model (ported from the original Game3D mesh:
// techwear character, 360° LED strip, turbines, ion cores, ground halo,
// accessories, quantum shield, ultimate wings) with procedural animation:
// lean into turns, crouch at speed, walking cycle, fall / get-up sequence.
// The rider is the designer's model (PilotModel.ts) as soon as it is read,
// riding in the stance of the designer's renders; the procedural one
// meanwhile.
import * as THREE from 'three';
import { fallFrame, riseInto, type FallMode } from './FallMotion';
import { createBeamTexture } from '../world/textures';
import { VOLT_X_UNDERSIDE } from './VoltXModel';
import { RIDE_X_FOOT_X, RIDE_X_HEIGHT, RIDE_X_ID } from './RideXModel';
import { HOVER_X_PARKED_HEIGHT } from './HoverboardXModel';
import { ESKATE_HEIGHT, XRemote, type RemoteShow } from './ESkateModel';
import { NY_HEIGHT } from '../../data/newYear';
import { BoardMesh, type DecalPattern } from './BoardMesh';
import { PALM_FRONT, PHONE_TWIST, PilotRig, RiderBalance, loadPilot } from './PilotModel';
import { PHONE_SCALE, PHONE_SIZE, PhoneProp, fpPhoneDistance, fpScreenPoint, phoneParts, type PhoneFrame, type PhoneParts, type PhoneScreenInfo } from './PhoneModel';
import { BoardSensors, type SensorLook } from './BoardSensors';
import { DEFAULT_RULE, deckMeshes, deckSpot, type DeckSpot } from './DeckSpot';
import { DEFAULT_LOOK, type CharacterLook } from '../../data/character';
import { phonePoseEase } from '../../systems/Phone';
import { BACKPACK_FILES, GLOVE_FILES, VISOR_FILES } from '../../data/accessories';
import { Visor, loadVisor } from './VisorModel';
import { Worn, loadWorn } from './WornModel';
import type { QualityMode } from '../../types';

// (the board alone is built by BoardMesh, shared with the other players and the TENZA app)
export type { DecalPattern } from './BoardMesh';
export { getBoardBodyStyle } from './BoardMesh';

export interface PlayerVisualState {
  /** The rider's looks (shop › Character); the pilot's own colours when unset. */
  look?: CharacterLook | null;
  time: number;
  dt: number;
  mounted: boolean;
  ragdoll: boolean;
  ragdollT: number; // seconds since fall
  recovering: number; // 0..1 get-up progress
  /** Arrested: time into the arrest's animation (s), and since the officer stopped them (s). */
  arrested?: { t: number; since: number } | null;
  powered: boolean;
  boardId: number;
  ledColor: THREE.Color;
  animatedLed: boolean;
  lowBattery: boolean;
  overdrive: boolean;
  speed: number; // m/s signed
  speedRatio: number;
  steer: number; // -1..1
  pitch: number; // board pitch (rad)
  roll: number; // board roll (rad)
  boardY: number; // board height above the root
  groundOffset: number; // height of the root above the ground
  headlightOn: boolean;
  headlightLevel: number;
  headlightColor: string;
  accessories: number[];
  walking: boolean;
  walkSpeed: number;
  decal: DecalPattern;
  isUltimate: boolean;
  bodyColor: number;
  bodyMetal: number;
  bodyRough: number;
  airborne: boolean;
  fallDir: number; // -1 left, 1 right
  /** Which way the body goes down (a side when unset), how hard (0 … 1). */
  fallMode?: FallMode;
  fallHard?: number;
  headlightRange: number; // board headlight range stat (m)
  darkness: number; // 0 day … 1 night (beam visibility)
  /** Hop onto / off the board: the rider's previous pose in the current rider frame. */
  hop: { t: number; x: number; z: number; yaw: number } | null;
  /** Battery charge 0…1 (boards that show it: the RIDE-X's gauge); unset for the other players. */
  battery?: number;
  /** Thruster glow bought for the board (tints its ion cores). */
  glow?: string;
  /** The phone in the hand: the pose 0 … 1 (systems/Phone phonePoseStep, eased here); on autopilot (glances at the road). */
  phone?: number;
  autopilot?: boolean;
  /** The player's own phone: the frame's theme, what its screen shows, the case (accessory). */
  phoneFrame?: PhoneFrame;
  phoneScreen?: PhoneScreenInfo;
  phoneCase?: boolean;
  /** The player's own phone put on the board (charging): what its screen shows; unset: not on the board. */
  dockedPhone?: PhoneScreenInfo | null;
  /** The player's own board: the cameras and sensors of TENZA PILOT (there with it, lit while the AI drives). */
  sensors?: SensorLook;
  /** How far the camera is (m): the other players' phones in full detail up close. */
  camDist?: number;
  /**
   * TENZA E-SKATE ridden: its lights through the power sequence, the stance
   * (regular: left foot in front), and the X-REMOTE in the right hand (what
   * its screen shows). Unset: lit as powered, the default stance, no remote.
   */
  /** How much one shivers with cold (0 … 1), and the seconds since a blow on the ice. */
  shiver?: number;
  strike?: number;
  /** How near the rider is to losing the balance, -1 … 1 (sign: the side); unset = steady. */
  wobble?: number;
  skate?: { leds: number; button: number; ledsOn: boolean; brake: number; bump: number; regular: boolean; remote: RemoteShow | null };
  /** TENZA NOËL 2026: its Christmas motifs. */
  noelMotifs?: 'full' | 'light' | 'none';
  /** The e-skate rolling to the rider by itself (m/s). */
  parkedRoll?: number;
}

/** Glancing up from the phone at speed / on autopilot: every so many seconds, for this part of it. */
const GLANCE_PERIOD = 3.4;
const GLANCE_UP = 0.3;
/** Speed (m/s) from which the rider glances at the road. */
const GLANCE_SPEED = 4;
const _fv = new THREE.Vector3();
const _fs = new THREE.Vector3();
const _fx = new THREE.Vector3();
const _fy = new THREE.Vector3();
const _fz = new THREE.Vector3();
const _fw = new THREE.Vector3();
const _fm = new THREE.Matrix4();
const _fq2 = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
/** Lying on the deck: the screen up, its top towards the nose (+z); across a narrow deck, its top away from the side-on rider (+x). */
const FLAT = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, Math.PI, 0, 'YXZ'));
const FLAT_ACROSS = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2).multiply(FLAT);
const _dq = new THREE.Quaternion();
const CORNERS = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

export class PlayerModel {
  root = new THREE.Group();
  /** The board alone (BoardMesh): the deck, or the VOLT-X / RIDE-X model once loaded. */
  private bm: BoardMesh;
  /** The fans under the board (rad/s; 0 on the boards without fans). */
  get fanSpeed(): number {
    return this.bm.fanSpeed;
  }
  /** Dirt and snow on the board's surfaces (0 … 1). */
  setBoardGrime(dirt: number, snow: number, ice = 0) {
    this.bm.setGrime(dirt, snow, ice);
  }
  board: THREE.Group;
  /** Heading last frame (the RIDE-X's wheels turn with the turn rate). */
  private lastYaw: number | null = null;
  private shadows: boolean;
  character = new THREE.Group();
  headlight: THREE.SpotLight;
  ledLight: THREE.PointLight;

  private beamMat = new THREE.MeshBasicMaterial({ map: createBeamTexture(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  private beam: THREE.Mesh;
  private shieldMat = new THREE.MeshStandardMaterial({ color: 0x00f0ff, transparent: true, opacity: 0.22, roughness: 0.1, metalness: 0.8, emissive: 0x00a8ff, emissiveIntensity: 0.6, side: THREE.DoubleSide, depthWrite: false });
  private shield: THREE.Mesh;

  // Character parts
  private torso = new THREE.Group();
  private head = new THREE.Group();
  private leftArm = new THREE.Group();
  private rightArm = new THREE.Group();
  private leftLeg = new THREE.Group();
  private rightLeg = new THREE.Group();
  private accessoryMeshes: Record<string, THREE.Object3D> = {};
  private pose = { lean: 0, crouch: 0, walk: 0, turn: 0, back: false };
  /**
   * Body dynamics on the deck: the lean into the acceleration / braking
   * (rad), time in the air, the knees soaking up a landing (a damped spring).
   */
  private dyn = { lastSpeed: 0, drive: 0, airT: 0, absorb: 0, absorbVel: 0, wobble: 0 };
  /** RIDE-X: the rider rocks with the speeding up and the braking. */
  readonly balancer = new RiderBalance();
  /** The designer's rider model, in place of the parts above once it is read. */
  private pilot: PilotRig | null = null;
  /** The e-skate's X-REMOTE (made when first needed), in the rider's right hand. */
  private xremote: XRemote | null = null;
  /** The phone (in the right hand when out); the player's own has its own colours, screen and light. */
  private phone: PhoneProp | null = null;
  private ownPhone: boolean;
  private phoneLight: boolean;
  private phoneQuality: QualityMode = 'standard';
  /** The player's own phone put on the deck (charging), its spot on the board shown (found again when the board changes). */
  private dockPhone: PhoneProp | null = null;
  private dockSpot: DeckSpot | null = null;
  private dockKey = '';
  private dockCheckAt = -1;
  /** The pilot's cameras and sensors, on the player's own board only (made when it first has them). */
  private sensors: BoardSensors | null = null;
  /** First person: the phone and the forearm holding it, in front of the eyes. */
  private fp = false;
  /** The visor worn (accessories 8, 9, 10), once its model is read. */
  private visorId: number | null = null;
  private visor: Visor | null = null;
  /** The gloves worn (accessories 11, 12, 13), once their model is read: on the rider model only. */
  private glovesId: number | null = null;
  private gloves: Worn | null = null;
  /** The backpack worn (accessories 14, 15, 16), once its model is read: on the rider model only. */
  private backpackId: number | null = null;
  private backpack: Worn | null = null;
  private fpGroup = new THREE.Group();
  private fpArm: THREE.Group | null = null;
  /** Looking up from the phone to the road now (0 … 1): the first-person eyes follow it. */
  phoneGlance = 0;

  constructor(shadows: boolean, opts: { own?: boolean } = {}) {
    // Yaw first, then pitch / roll in the board's own frame (recall flight banking);
    // identical to the default order when only one of them is used.
    this.shadows = shadows;
    this.ownPhone = Boolean(opts.own);
    this.phoneLight = Boolean(opts.own);
    this.bm = new BoardMesh(shadows);
    this.board = this.bm.group;
    this.board.rotation.order = 'YXZ';
    this.ledLight = this.bm.ledLight;
    this.buildCharacter(shadows);
    this.root.add(this.board);
    this.root.add(this.character);
    this.fpGroup.visible = false;
    this.root.add(this.fpGroup);
    void loadPilot().then((t) => {
      if (t) this.attachPilot(new PilotRig(t, shadows));
    });
    void phoneParts().then((p) => this.attachPhone(p));

    // Mounted high enough on the nose for the beam to reach the road far ahead
    // (a lamp at deck height only grazes the asphalt).
    this.headlight = new THREE.SpotLight(0xffffff, 0, 60, Math.PI / 4.5, 0.6, 1);
    this.headlight.position.set(0, 1.0, 1.0);
    const target = new THREE.Object3D();
    target.position.set(0, -0.5, 18);
    this.board.add(target);
    this.headlight.target = target;
    this.board.add(this.headlight);

    // Beam of light drawn on the road in front of the nose (scaled per frame).
    // Child of the root (heading only) so it stays flat on the ground when the
    // deck pitches or rolls.
    this.beam = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0, 0.5), this.beamMat);
    this.beam.renderOrder = 2;
    this.beam.visible = false;
    this.root.add(this.beam);

    this.shield = new THREE.Mesh(new THREE.SphereGeometry(1.6, 24, 16), this.shieldMat);
    this.shield.position.y = 0.9;
    this.shield.visible = false;
    this.root.add(this.shield);
  }

  private buildCharacter(shadows: boolean) {
    const c = this.character;
    const skin = new THREE.MeshStandardMaterial({ color: 0x8a5a3b, roughness: 0.6 });
    const hair = new THREE.MeshStandardMaterial({ color: 0x1f1f23, roughness: 0.9 });
    const jacket = new THREE.MeshStandardMaterial({ color: 0x111625, roughness: 0.45 });
    const shirt = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 });
    const pants = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.7 });
    const sole = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2 });
    const neon = new THREE.MeshBasicMaterial({ color: 0x00e0ff, toneMapped: false });
    const glove = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.5 });

    // Legs are pivot groups at the hip so they can swing (walk) and bend (crouch).
    const legGeo = new THREE.CylinderGeometry(0.11, 0.1, 0.82, 10).translate(0, -0.41, 0);
    const makeLeg = (grp: THREE.Group, x: number, z: number) => {
      grp.position.set(x, 0.92, z);
      const leg = new THREE.Mesh(legGeo, pants);
      leg.castShadow = shadows;
      grp.add(leg);
      const shoe = new THREE.Group();
      shoe.position.set(0, -0.86, 0.05);
      const s1 = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.42), sole);
      shoe.add(s1);
      const s2 = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.38), pants);
      s2.position.y = 0.1;
      shoe.add(s2);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.02, 0.43), neon);
      strip.position.y = 0.05;
      shoe.add(strip);
      grp.add(shoe);
      c.add(grp);
    };
    makeLeg(this.leftLeg, -0.16, -0.3);
    makeLeg(this.rightLeg, 0.16, 0.3);

    this.torso.position.set(0, 1.25, 0);
    const shirtMesh = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.7, 0.28), shirt);
    shirtMesh.position.y = 0.02;
    this.torso.add(shirtMesh);
    const jacketMesh = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.76, 0.38), jacket);
    jacketMesh.castShadow = shadows;
    this.torso.add(jacketMesh);
    const chestLogo = new THREE.Mesh(new THREE.CircleGeometry(0.1, 3), neon);
    chestLogo.position.set(0, 0.12, 0.2);
    this.torso.add(chestLogo);
    const backLogo = new THREE.Mesh(new THREE.CircleGeometry(0.14, 3), neon);
    backLogo.position.set(0, 0.12, -0.2);
    backLogo.rotation.y = Math.PI;
    this.torso.add(backLogo);
    const hood = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.08, 8, 16), jacket);
    hood.position.set(0, 0.38, -0.05);
    hood.rotation.x = Math.PI / 3;
    this.torso.add(hood);
    c.add(this.torso);

    const armGeo = new THREE.CylinderGeometry(0.08, 0.07, 0.62, 10).translate(0, -0.3, 0);
    for (const [grp, x] of [[this.leftArm, -0.36], [this.rightArm, 0.36]] as [THREE.Group, number][]) {
      grp.position.set(x, 1.58, 0);
      const arm = new THREE.Mesh(armGeo, jacket);
      grp.add(arm);
      const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.48, 0.1), neon);
      sleeve.position.set(x < 0 ? -0.08 : 0.08, -0.3, 0);
      grp.add(sleeve);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), glove);
      hand.position.set(0, -0.64, 0);
      grp.add(hand);
      c.add(grp);
    }

    this.head.position.set(0, 1.8, 0);
    this.head.add(new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), skin));
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
    for (const x of [-0.07, 0.07]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), eyeMat);
      eye.position.set(x, 0.02, 0.17);
      this.head.add(eye);
    }
    const spike = new THREE.ConeGeometry(0.07, 0.22, 5);
    for (const [hx, hy, hz] of [[0, 0.18, 0], [0.08, 0.17, 0.05], [-0.08, 0.17, 0.05], [0, 0.16, 0.12], [0.12, 0.14, -0.05], [-0.12, 0.14, -0.05], [0, 0.15, -0.12]]) {
      const s = new THREE.Mesh(spike, hair);
      s.position.set(hx, hy, hz);
      s.rotation.x = -Math.PI / 8;
      this.head.add(s);
    }
    c.add(this.head);

    // Accessories (ids from data/accessories.ts)
    const helmet = new THREE.Group();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.65), new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.3, metalness: 0.4 }));
    dome.position.y = 0.04;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.12), neon);
    visor.position.set(0, 0.02, 0.15);
    helmet.add(dome, visor);
    this.head.add(helmet);
    const apexHelmet = new THREE.Group();
    const apexDome = new THREE.Mesh(new THREE.SphereGeometry(0.25, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.7), new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.15, metalness: 0.9 }));
    apexDome.position.y = 0.04;
    const apexVisor = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.13), new THREE.MeshBasicMaterial({ color: 0xa855f7, toneMapped: false }));
    apexVisor.position.set(0, 0.02, 0.16);
    apexHelmet.add(apexDome, apexVisor);
    this.head.add(apexHelmet);
    const goggles = new THREE.Group();
    const gf = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 0.08), new THREE.MeshStandardMaterial({ color: 0x1e293b }));
    gf.position.set(0, 0.03, 0.18);
    const gl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.02), new THREE.MeshBasicMaterial({ color: 0xf59e0b, toneMapped: false }));
    gl.position.set(0, 0.03, 0.22);
    goggles.add(gf, gl);
    this.head.add(goggles);
    const shieldGen = new THREE.Group();
    const sg = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.02, 6, 20), neon);
    sg.rotation.x = Math.PI / 2;
    sg.position.y = 0.28;
    shieldGen.add(sg);
    this.head.add(shieldGen);
    const backpack = new THREE.Group();
    const bp = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.52, 0.22), new THREE.MeshStandardMaterial({ color: 0x1e1b4b, roughness: 0.4 }));
    bp.position.set(0, 0.1, -0.3);
    const bpl = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.35, 0.02), new THREE.MeshBasicMaterial({ color: 0xf59e0b, toneMapped: false }));
    bpl.position.set(0, 0.1, -0.42);
    backpack.add(bp, bpl);
    this.torso.add(backpack);
    const ailerons = new THREE.Group();
    const aMat = new THREE.MeshBasicMaterial({ color: 0x10b981, toneMapped: false });
    for (const x of [-0.65, 0.65]) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.04, 0.22), aMat);
      w.position.set(x, 0.05, 0);
      w.rotation.z = x < 0 ? Math.PI / 12 : -Math.PI / 12;
      ailerons.add(w);
    }
    this.board.add(ailerons);
    const wingsuit = new THREE.Group();
    const wsMat = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.5, side: THREE.DoubleSide });
    for (const x of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 0.6), wsMat);
      m.position.set(x * 0.38, -0.05, -0.05);
      m.rotation.y = x * 0.3;
      wingsuit.add(m);
    }
    this.torso.add(wingsuit);
    this.accessoryMeshes = { '0': helmet, '1': goggles, '2': backpack, '3': ailerons, '4': wingsuit, '5': apexHelmet, '6': shieldGen };
    for (const m of Object.values(this.accessoryMeshes)) m.visible = false;
  }

  /** The rider model replaces the procedural one; the accessories move onto it. */
  private attachPilot(p: PilotRig) {
    for (const id of ['0', '1', '5', '6']) p.headGear.add(this.accessoryMeshes[id]);
    for (const id of ['2', '4']) p.torsoGear.add(this.accessoryMeshes[id]);
    this.character.remove(this.torso, this.head, this.leftArm, this.rightArm, this.leftLeg, this.rightLeg);
    this.character.add(p.group);
    this.pilot = p;
    if (this.visor) p.modelHead.add(this.visor.object);
    this.mountPhone();
  }

  /** The phone, once its model is ready (the designer's, or the one the game builds). */
  private attachPhone(parts: PhoneParts) {
    if (this.phone) return;
    this.phone = new PhoneProp(parts, { own: this.ownPhone, light: this.phoneLight && this.phoneQuality !== 'light' && this.phoneQuality !== 'mobile' });
    this.phone.setQuality(this.phoneQuality);
    this.mountPhone();
    if (this.ownPhone) {
      // the same phone, lying on the deck when it is put there to charge
      this.dockPhone = new PhoneProp(parts, { own: true, light: false });
      this.dockPhone.setQuality(this.phoneQuality);
      this.dockPhone.object.name = 'TENZA_Phone_Docked';
      this.board.add(this.dockPhone.object);
    }
  }

  /** Puts the phone in the rider's hand (first person: in front of the eyes, with the forearm holding it). */
  private mountPhone() {
    const { pilot, phone } = this;
    if (!pilot || !phone) return;
    pilot.phoneGrip.copy(phone.anchor.grip);
    pilot.phonePocket.copy(phone.anchor.pocket);
    if (!this.fpArm) {
      this.fpArm = pilot.forearmCopy();
      this.fpGroup.add(this.fpArm);
    }
    (this.fp ? this.fpGroup : pilot.phoneSlot).add(phone.object);
  }

  /** The detail of the phone (quality setting). */
  setPhoneQuality(mode: QualityMode) {
    this.phoneQuality = mode;
    this.phone?.setQuality(mode);
    this.dockPhone?.setQuality(mode);
  }

  /** The phone's state (tests). */
  phoneDebug(): { ready: boolean; level: number; lit: boolean; shown: boolean; fp: boolean } {
    const p = this.phone;
    return { ready: Boolean(p && this.pilot), level: p ? p.level : -1, lit: p ? p.lit : false, shown: Boolean(p && p.object.children.some((c) => c.visible && c.type === 'Group')), fp: this.fp };
  }

  /** The phone lying on the deck: shown while it is put there, on the spot found on the board shown. */
  private updateDockedPhone(s: PlayerVisualState, time: number) {
    const p = this.dockPhone;
    if (!p) return;
    const info = s.dockedPhone;
    if (info && time >= this.dockCheckAt) {
      // (the board's model can arrive later than the code-built deck: looked at again when what is drawn changes)
      this.dockCheckAt = time + 0.5;
      const key = `${s.boardId}|${deckMeshes(this.board, [p.object]).length}`;
      if (key !== this.dockKey) {
        this.dockKey = key;
        // (riding side-on: in front of the front foot; the RIDE-X, ridden facing the front: between the feet)
        this.dockSpot = deckSpot(this.board, [p.object], s.boardId === RIDE_X_ID ? { ...DEFAULT_RULE, frontFoot: null } : DEFAULT_RULE);
      }
    }
    const spot = info ? this.dockSpot : null;
    if (!info || !spot) {
      p.update(time, 0, 0);
      return;
    }
    p.object.position.copy(spot.pos).addScaledVector(spot.normal, (PHONE_SIZE.d * PHONE_SCALE) / 2 + 0.004);
    p.object.quaternion.copy(_dq.setFromUnitVectors(UP, spot.normal)).multiply(spot.across ? FLAT_ACROSS : FLAT);
    p.setTheme(s.phoneFrame ?? 'tenza', s.ledColor);
    p.setScreen(info);
    p.setCase(Boolean(s.phoneCase));
    p.update(time, 1, s.darkness);
  }

  /** The phone on the deck (tests): shown, and where (board space). */
  dockedPhoneDebug(): { ready: boolean; shown: boolean; pos: number[] | null } {
    const p = this.dockPhone;
    const shown = Boolean(p && p.object.children.some((c) => c.visible && c.type === 'Group'));
    return { ready: Boolean(p), shown, pos: p && shown ? p.object.position.toArray().map((v) => Math.round(v * 1000) / 1000) : null };
  }

  /** The pilot's cameras and sensors on the board (tests). */
  sensorsDebug() {
    return this.sensors?.debug() ?? null;
  }

  /** A notification came in: the phone's LED blinks. */
  phoneNotify(time: number) {
    this.phone?.notify(time);
  }

  /** The phone leaves this rider (the other players' models are thrown away; the phone's model is shared). */
  disposePhone() {
    this.phone?.dispose();
    this.phone = null;
    this.dockPhone?.dispose();
    this.dockPhone = null;
    this.fpArm?.removeFromParent();
    this.fpArm = null;
  }

  /**
   * First person: the phone held in front of the eyes (`eye` in the world,
   * `yaw` where they look), its screen towards them, the forearm coming from
   * below on the right; `dist`: how far (fpPhoneDistance).
   */
  placeFirstPerson(eye: THREE.Vector3, yaw: number, dist: number) {
    const phone = this.phone;
    if (!phone || !this.fp || !this.fpGroup.visible) return;
    // into the root's frame (it only moves and turns about y)
    const h = this.root.rotation.y;
    _fv.subVectors(eye, this.root.position).applyAxisAngle(UP, -h);
    const ly = yaw - h;
    fpScreenPoint(_fv, ly, dist, _fs);
    _fz.subVectors(_fv, _fs).normalize();
    _fy.copy(UP).addScaledVector(_fz, -_fz.y).normalize();
    _fx.crossVectors(_fy, _fz);
    const o = phone.object;
    o.quaternion.setFromRotationMatrix(_fm.makeBasis(_fx, _fy, _fz));
    o.position.copy(_fs).sub(_fw.copy(phone.anchor.screen).applyQuaternion(o.quaternion));
    const arm = this.fpArm;
    const pilot = this.pilot;
    if (!arm || !pilot) return;
    // the phone's bottom edge in the palm (the glove shows under it); the elbow low on the right, out of sight
    _fs.copy(phone.anchor.pocket).applyQuaternion(o.quaternion).add(o.position).addScaledVector(_fz, -PALM_FRONT * 0.5).addScaledVector(_fy, -0.03);
    const fx = Math.sin(ly), fz = Math.cos(ly);
    _fw.set(_fv.x + fx * 0.05 - fz * 0.22, _fv.y - 0.75, _fv.z + fz * 0.05 + fx * 0.22);
    _fw.subVectors(_fs, _fw).normalize();
    arm.quaternion.setFromUnitVectors(pilot.foreRest, _fw).multiply(_fq2.setFromAxisAngle(pilot.foreRest, PHONE_TWIST));
    arm.position.copy(_fs).sub(_fw.copy(pilot.palm).applyQuaternion(arm.quaternion));
  }

  /** First person: how far the phone is held for its screen to fill most of a view `vfovDeg` high (m). */
  fpPhoneDistance(vfovDeg: number): number {
    return fpPhoneDistance(this.phone ? this.phone.screenSize.y : 0.239, vfovDeg);
  }

  /**
   * First person, phone out: where its screen is on the page (px, the view
   * `w` × `h`); false when it is not in front of the eyes.
   */
  fpScreenRect(camera: THREE.Camera, w: number, h: number, out: { x: number; y: number; w: number; h: number }): boolean {
    const phone = this.phone;
    if (!phone || !this.fp || !this.fpGroup.visible || !phone.screenCorners(CORNERS)) return false;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const c of CORNERS) {
      c.project(camera);
      if (c.z > 1) return false;
      const px = (c.x + 1) / 2 * w, py = (1 - c.y) / 2 * h;
      x0 = Math.min(x0, px); x1 = Math.max(x1, px);
      y0 = Math.min(y0, py); y1 = Math.max(y1, py);
    }
    out.x = x0;
    out.y = y0;
    out.w = x1 - x0;
    out.h = y1 - y0;
    return out.w > 20 && out.h > 40;
  }

  /** Short jump from the previous pose onto (or off) the deck, ending square with the board. */
  private applyHop(hop: PlayerVisualState['hop']) {
    const ch = this.character;
    if (!hop) {
      ch.rotation.y = 0;
      return;
    }
    const t = THREE.MathUtils.clamp(hop.t, 0, 1);
    const k = 1 - t * t * (3 - 2 * t); // smoothstep: 1 at the start, 0 when aligned
    ch.position.x += hop.x * k;
    ch.position.z += hop.z * k;
    ch.position.y += Math.sin(Math.PI * t) * 0.4;
    ch.rotation.y = hop.yaw * k;
  }

  /** First person: the rider's body (and the shield around it) is not drawn, the board is (and the phone in the hand, in front of the eyes). */
  setFirstPerson(on: boolean) {
    this.character.visible = !on;
    if (on) this.shield.visible = false;
    if (on === this.fp) return;
    this.fp = on;
    if (this.phone && this.pilot) (on ? this.fpGroup : this.pilot.phoneSlot).add(this.phone.object);
  }

  /** Puts on (or takes off) a visor: its model is read the first time. */
  private setVisor(id: number | null) {
    if (id === this.visorId) return;
    this.visorId = id;
    this.visor?.object.removeFromParent();
    this.visor = null;
    if (id === null) return;
    void loadVisor(id).then((a) => {
      if (!a || this.visorId !== id || this.visor) return;
      this.visor = new Visor(a);
      this.pilot?.modelHead.add(this.visor.object);
    });
  }

  /** Puts on (or takes off) a pair of gloves: their model is read the first time. */
  private setGloves(id: number | null) {
    if (id === this.glovesId) return;
    this.glovesId = id;
    this.gloves?.remove();
    this.gloves = null;
    if (id === null) return;
    void loadWorn(id).then((a) => {
      if (!a || this.glovesId !== id || this.gloves) return;
      this.gloves = new Worn(a);
    });
  }

  /** Puts on (or takes off) a backpack: its model is read the first time. */
  private setBackpack(id: number | null) {
    if (id === this.backpackId) return;
    this.backpackId = id;
    this.backpack?.remove();
    this.backpack = null;
    if (id === null) return;
    void loadWorn(id).then((a) => {
      if (!a || this.backpackId !== id || this.backpack) return;
      this.backpack = new Worn(a);
    });
  }

  /** Colour of the VOLT-X energy trail (from its core), once its model is shown. */
  get coreGlow(): THREE.Color | undefined {
    return this.bm.coreGlow;
  }

  /** TENZA NEW YEAR 2027: the golden fireworks of its model. */
  celebrate() {
    this.bm.celebrate();
  }

  update(s: PlayerVisualState) {
    const { time, dt } = s;
    const k = Math.min(1, dt * 10);

    // --- Board appearance (BoardMesh) ---------------------------------------------
    // Turn rate (rad/s, positive to the left), from the heading the root carries
    let dYaw = this.lastYaw === null ? 0 : this.root.rotation.y - this.lastYaw;
    dYaw = Math.atan2(Math.sin(dYaw), Math.cos(dYaw));
    this.lastYaw = this.root.rotation.y;
    this.bm.update({
      time, dt, boardId: s.boardId, bodyColor: s.bodyColor, bodyMetal: s.bodyMetal, bodyRough: s.bodyRough, decal: s.decal,
      ledColor: s.ledColor, animatedLed: s.animatedLed, lowBattery: s.lowBattery, powered: s.powered, mounted: s.mounted, ragdoll: s.ragdoll,
      speed: s.speed, speedRatio: s.speedRatio, overdrive: s.overdrive, headlightOn: s.headlightOn, headlightColor: s.headlightColor,
      isUltimate: s.isUltimate, groundOffset: s.groundOffset, battery: s.battery, yawRate: dt > 0 ? dYaw / dt : 0, glow: s.glow,
      skate: s.skate,
      noelMotifs: s.noelMotifs,
      parkedRoll: s.parkedRoll,
    });
    const showSkate = this.bm.showingESkate;
    const showNY = this.bm.showingNewYear;
    // The X-REMOTE in the right hand (riding the e-skate)
    const remote = showSkate && s.skate?.remote ? s.skate.remote : null;
    if (remote && !this.xremote && this.pilot) {
      this.xremote = new XRemote();
      this.pilot.remoteSlot.add(this.xremote.group);
    }
    if (this.xremote && remote) this.xremote.update(remote);
    const showVoltX = this.bm.showingVoltX;
    const showRideX = this.bm.showingRideX;
    const showHoverX = this.bm.showingHoverX;

    if (s.sensors && s.sensors !== 'none' && !this.sensors) this.sensors = new BoardSensors(this.board, () => [this.accessoryMeshes['3'], ...(this.dockPhone ? [this.dockPhone.object] : [])]);
    this.sensors?.update(s.sensors ?? 'none', s.boardId, this.phoneQuality, time);

    // Headlight
    const hlOn = s.headlightOn && s.powered;
    this.headlight.visible = true;
    // Wide beam: reach from the board's headlight stat, boosted by the customization level.
    const reach = (40 + s.headlightRange) * [1, 1.25, 1.5, 1.8, 2.2][Math.max(0, Math.min(4, s.headlightLevel - 1))];
    this.headlight.intensity = hlOn ? 16 * Math.pow(reach / 50, 0.7) : 0;
    this.headlight.distance = hlOn ? reach : 1;
    this.headlight.color.set(s.headlightColor);
    this.beam.visible = hlOn && s.mounted;
    if (this.beam.visible) {
      const len = Math.min(70, reach * 0.75);
      this.beam.scale.set(len * 0.42, 1, len);
      this.beam.position.set(0, -s.groundOffset + 0.05, 1.1);
      this.beamMat.color.set(s.headlightColor);
      this.beamMat.opacity = 0.12 + 0.6 * s.darkness;
    }

    // Accessories
    for (const [id, m] of Object.entries(this.accessoryMeshes)) m.visible = s.accessories.includes(Number(id));
    const visor = s.accessories.find((id) => VISOR_FILES[id] !== undefined) ?? null;
    this.setVisor(visor);
    this.visor?.update(dt, { kmh: s.mounted ? Math.abs(s.speed) * 3.6 : 0, battery: s.battery ?? 1, ratio: s.mounted ? s.speedRatio : 0 });
    this.setGloves(s.accessories.find((id) => GLOVE_FILES[id] !== undefined) ?? null);
    if (this.gloves) {
      this.gloves.attach(this.pilot, this.fpArm);
      this.gloves.update(dt);
    }
    this.setBackpack(s.accessories.find((id) => BACKPACK_FILES[id] !== undefined) ?? null);
    if (this.backpack) {
      this.backpack.attach(this.pilot, this.fpArm);
      this.backpack.update(dt);
    }
    // (under a helmet the visor replaces the helmet's own band)
    for (const id of ['0', '5']) {
      const band = this.accessoryMeshes[id]?.children[1];
      if (band) band.visible = visor === null;
    }
    if (this.pilot) {
      this.pilot.helmet = s.accessories.includes(0) || s.accessories.includes(5);
      this.pilot.setLook(s.look ?? DEFAULT_LOOK);
    }
    this.shield.visible = s.accessories.includes(6) && s.mounted && s.powered;
    if (this.shield.visible) {
      this.shield.rotation.y += dt * 1.5;
      this.shieldMat.emissiveIntensity = 0.5 + Math.sin(time * 8) * 0.3;
    }

    // --- Board transform -------------------------------------------------------
    if (s.mounted || s.ragdoll) {
      // The root carries the heading: the deck stays square with the rider.
      this.board.position.set(0, s.boardY, 0);
      this.board.rotation.y = 0;
      this.board.rotation.x = THREE.MathUtils.lerp(this.board.rotation.x, s.pitch, k);
      this.board.rotation.z = THREE.MathUtils.lerp(this.board.rotation.z, s.roll, k);
    } else {
      // Parked next to the rider (the VOLT-X resting on its hover modules, the RIDE-X on its wheels)
      this.board.position.set(1.1, showVoltX ? Math.max(0.06, VOLT_X_UNDERSIDE + 0.01) : showRideX ? RIDE_X_HEIGHT : showHoverX ? HOVER_X_PARKED_HEIGHT : showSkate ? ESKATE_HEIGHT : showNY ? NY_HEIGHT : 0.06, -0.2);
      this.board.rotation.set(0, 0, 0);
    }

    // --- Phone in the hand -------------------------------------------------------
    // (glancing up at the road at speed or on autopilot)
    const phoneShow = this.pilot && this.phone ? phonePoseEase(s.phone ?? 0) : 0;
    const glancing = phoneShow > 0 && (Math.abs(s.speed) > GLANCE_SPEED || Boolean(s.autopilot));
    const gp = (time % GLANCE_PERIOD) / GLANCE_PERIOD;
    this.phoneGlance = glancing && gp < GLANCE_UP ? Math.sin((Math.PI * gp) / GLANCE_UP) : 0;
    if (this.phone) {
      if (this.ownPhone) {
        this.phone.setTheme(s.phoneFrame ?? 'tenza', s.ledColor);
        if (s.phoneScreen) this.phone.setScreen(s.phoneScreen);
      }
      this.phone.setCase(Boolean(s.phoneCase));
      this.phone.update(time, phoneShow, s.darkness, s.camDist);
    }
    this.fpGroup.visible = this.fp && phoneShow > 0;
    this.updateDockedPhone(s, time);

    // --- Character pose --------------------------------------------------------
    const ch = this.character;
    const pilot = this.pilot;
    if (s.ragdoll) {
      // The whole body goes down (FallMotion): tipping over from the feet, the
      // knees giving way, sliding with the momentum, then getting back up.
      const mode = s.fallMode ?? 'side';
      const hard = s.fallHard ?? 0.4;
      const f = fallFrame(s.ragdollT, Infinity, hard);
      if (s.recovering > 0) riseInto(f, s.recovering);
      const turn = f.tip * (Math.PI / 2);
      ch.rotation.set(mode === 'front' ? turn : mode === 'back' ? -turn : 0, 0, mode === 'side' ? s.fallDir * turn : 0);
      // off the board onto the ground, the body resting on it (not in it): wider lying on a side
      const off = 1 - THREE.MathUtils.smoothstep(s.ragdollT, 0, 0.35);
      const lift = (mode === 'side' ? 0.2 : 0.14) * Math.sin(turn);
      const slide = f.slide * (1 - f.rise) * (mode === 'front' ? 0.5 + 1.5 * hard : mode === 'back' ? -0.5 * hard : 0.8 * hard);
      ch.position.set(mode === 'side' ? -s.fallDir * 0.35 * f.slide * (1 - f.rise) : 0, (s.boardY + 0.07) * off + lift, slide);
      if (pilot) {
        pilot.fall(f, mode, -s.fallDir, Math.min(1, s.ragdollT / 0.2));
        return;
      }
      const lying = f.tip;
      this.leftArm.rotation.set(-1.2 * lying, 0, 0.8 * lying);
      this.rightArm.rotation.set(-1.0 * lying, 0, -0.8 * lying);
      this.leftLeg.rotation.set(0.5 * lying, 0, 0);
      this.rightLeg.rotation.set(-0.3 * lying, 0, 0);
      this.torso.position.y = 1.25;
      this.head.position.y = 1.8;
      return;
    }

    if (s.arrested && pilot && !s.mounted) {
      // Hands up, then behind the back (the officer: OfficerModel)
      ch.position.set(0, 0, 0);
      ch.rotation.set(0, 0, 0);
      this.pose.turn = 0;
      this.pose.back = false;
      this.applyHop(s.hop);
      pilot.arrested(s.arrested.t, THREE.MathUtils.smoothstep(s.arrested.since, 0, 0.45));
      return;
    }

    ch.rotation.x = 0;
    const chill = (s.shiver ?? 0) > 0.02 ? { k: s.shiver!, at: time } : undefined;
    const blow = !s.mounted && s.strike !== undefined && s.strike < 0.5 ? s.strike / 0.5 : undefined;
    if (s.mounted) {
      // Stance on the deck: crouch with speed, lean into turns.
      // (on the e-skate the knees are always a little bent: it rolls on the road's grain)
      const d = this.dyn;
      const acc = dt > 0 ? (s.speed - d.lastSpeed) / dt : 0;
      d.lastSpeed = s.speed;
      // The rider leans into the push (forwards when speeding up, back when slowing down) — the board itself stays level
      const driveTo = THREE.MathUtils.clamp(acc * 0.025, -0.2, 0.16) * (s.airborne ? 0 : 1);
      d.drive += (driveTo - d.drive) * (1 - Math.exp(-dt * 5));
      // A jump: the legs push off (extended), then tuck up in the air; on
      // landing the knees bend to soak it up and spring back
      if (s.airborne) d.airT += dt;
      else {
        if (d.airT > 0.25) d.absorbVel += Math.min(9, 2.5 + d.airT * 6);
        d.airT = 0;
      }
      d.absorbVel += (-60 * d.absorb - 11 * d.absorbVel) * dt;
      d.absorb = Math.max(-0.1, Math.min(0.9, d.absorb + d.absorbVel * dt));
      const base = Math.min(1, s.speedRatio * 1.2);
      const crouchTo = s.airborne ? (d.airT < 0.12 ? base * 0.3 : base * 0.6 + Math.min(0.8, (d.airT - 0.12) * 2.2)) : base;
      const rate = s.airborne ? 14 : 5;
      this.pose.crouch += ((showSkate || showNY ? Math.max(0.55, crouchTo) : crouchTo) - this.pose.crouch) * (1 - Math.exp(-dt * rate));
      this.pose.lean = THREE.MathUtils.lerp(this.pose.lean, s.roll, k);
      // Near losing the balance: the arms wave to catch it
      d.wobble += ((s.wobble ?? 0) - d.wobble) * (1 - Math.exp(-dt * 8));
      const flail = Math.max(0, Math.abs(d.wobble) - 0.35) / 0.65;
      const crouchAll = this.pose.crouch + Math.max(0, d.absorb);
      const crouch = crouchAll * 0.18;
      const tilt = crouchAll * 0.22 + s.pitch * 0.5 + d.drive;
      const sway = Math.sin(time * 15) * 0.03 * s.speedRatio + Math.sin(time * 9.5) * 0.45 * flail;
      // (the deck dips a little under the landing too)
      this.board.position.y = s.boardY - Math.max(0, d.absorb) * 0.04;
      ch.position.set(0, s.boardY + 0.07 - Math.max(0, d.absorb) * 0.04, 0);
      this.applyHop(s.hop);
      // Going backwards: the rider hops and turns round to face the way the board goes (then it rides as it does forwards)
      // (not on the e-skate: it rides backwards with the direction button, the rider staying in the stance)
      if (s.speed < -0.8 && !showSkate) this.pose.back = true;
      else if (s.speed > -0.3 || showSkate) this.pose.back = false;
      this.pose.turn = THREE.MathUtils.clamp(this.pose.turn + ((this.pose.back ? 1 : -1) * dt) / 0.38, 0, 1);
      if (this.pose.turn > 0) {
        const e = this.pose.turn * this.pose.turn * (3 - 2 * this.pose.turn);
        ch.rotation.y += Math.PI * e;
        if (this.pose.turn < 1) ch.position.y += Math.sin(Math.PI * this.pose.turn) * 0.32;
      }
      ch.rotation.z = this.pose.lean * 0.9 + d.wobble * 0.08;
      if (pilot) {
        // The riding stance of the renders, feet planted on the deck (on the
        // RIDE-X: facing the front, one foot on each pad)
        pilot.pose({
          dt, mounted: true, crouch: crouchAll, pitch: s.pitch, sway, airborne: s.airborne, drive: d.drive, flail, phase: this.pose.walk, walking: false, bob: 0,
          facing: showRideX ? RIDE_X_FOOT_X : undefined, balance: showRideX ? this.balancer.update(dt, s.speed) : undefined,
          phone: phoneShow, glance: this.phoneGlance, regular: showSkate && Boolean(s.skate?.regular), remote: Boolean(remote), chill, blow,
          deck: showSkate ? this.bm.skateDeck : undefined,
        });
        return;
      }
      this.torso.position.y = 1.25 - crouch;
      this.torso.rotation.x = tilt;
      this.head.position.y = this.torso.position.y + 0.55;
      this.leftLeg.position.y = 0.92 - crouch * 0.6;
      this.rightLeg.position.y = 0.92 - crouch * 0.6;
      this.leftLeg.rotation.set(-crouch * 1.6, 0, 0.06);
      this.rightLeg.rotation.set(crouch * 1.2, 0, -0.06);
      this.leftArm.position.y = this.torso.position.y + 0.33;
      this.rightArm.position.y = this.torso.position.y + 0.33;
      this.leftArm.rotation.set(s.speedRatio * 0.4 + sway, 0, 0.35 - this.pose.lean * 0.6 + (s.airborne ? 0.6 : 0));
      this.rightArm.rotation.set(s.speedRatio * 0.4 - sway, 0, -0.35 - this.pose.lean * 0.6 - (s.airborne ? 0.6 : 0));
    } else {
      // Walking cycle
      this.dyn.airT = this.dyn.absorb = this.dyn.absorbVel = this.dyn.drive = this.dyn.wobble = 0;
      this.dyn.lastSpeed = 0;
      this.pose.walk += dt * s.walkSpeed * 3.2;
      const swing = s.walking ? Math.sin(this.pose.walk) * 0.55 : 0;
      const bob = s.walking ? Math.abs(Math.cos(this.pose.walk)) * 0.05 : 0;
      ch.position.set(0, bob, 0);
      this.applyHop(s.hop);
      this.pose.turn = 0;
      this.pose.back = false;
      ch.rotation.z = 0;
      // (back on the RIDE-X later: the balance starts again from upright)
      this.balancer.reset();
      if (pilot) {
        // (stepping off the RIDE-X: out of its facing stance)
        pilot.pose({
          dt, mounted: false, crouch: 0, pitch: 0, sway: 0, airborne: false, phase: this.pose.walk, walking: s.walking, bob, facing: showRideX ? RIDE_X_FOOT_X : undefined,
          phone: phoneShow, glance: this.phoneGlance, regular: showSkate && Boolean(s.skate?.regular), remote: Boolean(remote), chill, blow,
        });
        return;
      }
      this.torso.position.y = 1.25;
      this.torso.rotation.x = s.walking ? 0.08 : 0;
      this.head.position.y = 1.8;
      this.leftLeg.position.y = 0.92;
      this.rightLeg.position.y = 0.92;
      this.leftLeg.rotation.set(swing, 0, 0.02);
      this.rightLeg.rotation.set(-swing, 0, -0.02);
      this.leftArm.position.y = 1.58;
      this.rightArm.position.y = 1.58;
      this.leftArm.rotation.set(-swing * 0.8, 0, 0.12);
      this.rightArm.rotation.set(swing * 0.8, 0, -0.12);
    }
  }
}
