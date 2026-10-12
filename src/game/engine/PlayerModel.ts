// Rider + hoverboard 3D model (ported from the original Game3D mesh:
// techwear character, 360° LED strip, turbines, ion cores, ground halo,
// accessories, quantum shield, ultimate wings) with procedural animation:
// lean into turns, crouch at speed, walking cycle, fall / get-up sequence.
// The rider is the designer's model (PilotModel.ts) as soon as it is read,
// riding in the stance of the designer's renders; the procedural one
// meanwhile.
import * as THREE from 'three';
import { boardLogoMesh } from './BoardLogo';
import { createBeamTexture, getGlowTexture } from '../world/textures';
import { VOLT_X_ID, VOLT_X_UNDERSIDE, VoltXBoard, loadVoltX } from './VoltXModel';
import { RIDE_X_FOOT_X, RIDE_X_HEIGHT, RIDE_X_ID, RideXBoard, loadRideX } from './RideXModel';
import { PilotRig, RiderBalance, loadPilot } from './PilotModel';
import { DEFAULT_LOOK, type CharacterLook } from '../../data/character';

export type DecalPattern = 'standard' | 'cyber_stripes' | 'world_cup_gold' | 'matrix_grid' | 'tron_light' | 'dragon_celestial' | 'titan_diamond' | 'plasma_4d';

export interface PlayerVisualState {
  /** The rider's looks (shop › Character); the pilot's own colours when unset. */
  look?: CharacterLook | null;
  time: number;
  dt: number;
  mounted: boolean;
  ragdoll: boolean;
  ragdollT: number; // seconds since fall
  recovering: number; // 0..1 get-up progress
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
  headlightRange: number; // board headlight range stat (m)
  darkness: number; // 0 day … 1 night (beam visibility)
  /** Hop onto / off the board: the rider's previous pose in the current rider frame. */
  hop: { t: number; x: number; z: number; yaw: number } | null;
  /** Battery charge 0…1 (boards that show it: the RIDE-X's gauge); unset for the other players. */
  battery?: number;
}

const BODY_STYLES: Record<number, [number, number, number]> = {
  0: [0x2a2c36, 0.3, 0.7], 1: [0x0f172a, 0.8, 0.2], 2: [0x1e1b4b, 0.9, 0.15], 3: [0x083344, 0.95, 0.1],
  4: [0xca8a04, 1.0, 0.08], 5: [0x310c1f, 0.9, 0.15], 6: [0x064e3b, 0.95, 0.1], 7: [0x854d0e, 1.0, 0.05],
  8: [0x2e1065, 0.95, 0.05], 9: [0x111827, 0.7, 0.3], 10: [0x7c2d12, 0.9, 0.1], 11: [0xe2e8f0, 1.0, 0.05],
  12: [0x0f172a, 1.0, 0.02], 13: [0x3b0764, 1.0, 0.02], 14: [0x16181d, 0.6, 0.42], 15: [0x141518, 0.3, 0.45],
};

export function getBoardBodyStyle(id: number): [number, number, number] {
  return BODY_STYLES[id] || BODY_STYLES[0];
}

function decalTexture(pattern: DecalPattern): THREE.CanvasTexture {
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

export class PlayerModel {
  root = new THREE.Group();
  board = new THREE.Group();
  /** The procedural deck (every board but the VOLT-X and the RIDE-X once their model is loaded). */
  private classic = new THREE.Group();
  private voltX: VoltXBoard | null = null;
  private voltXAsked = false;
  private rideX: RideXBoard | null = null;
  private rideXAsked = false;
  /** Heading last frame (the RIDE-X's wheels turn with the turn rate). */
  private lastYaw: number | null = null;
  private shadows: boolean;
  character = new THREE.Group();
  headlight: THREE.SpotLight;
  ledLight: THREE.PointLight;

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
  private beamMat = new THREE.MeshBasicMaterial({ map: createBeamTexture(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  private beam: THREE.Mesh;
  private shieldMat = new THREE.MeshStandardMaterial({ color: 0x00f0ff, transparent: true, opacity: 0.22, roughness: 0.1, metalness: 0.8, emissive: 0x00a8ff, emissiveIntensity: 0.6, side: THREE.DoubleSide, depthWrite: false });
  private decalCache = new Map<DecalPattern, THREE.CanvasTexture>();
  private currentDecal: DecalPattern | null = null;

  private turbines: THREE.Group[] = [];
  private thrusters: THREE.Mesh[] = [];
  private ionCores: THREE.Mesh[] = [];
  private boostPlumes: THREE.Mesh[] = [];
  private halo: THREE.Mesh;
  private fins: THREE.Group;
  private wings: THREE.Group;
  private wingRings: THREE.Mesh[] = [];
  private shield: THREE.Mesh;

  // Character parts
  private torso = new THREE.Group();
  private head = new THREE.Group();
  private leftArm = new THREE.Group();
  private rightArm = new THREE.Group();
  private leftLeg = new THREE.Group();
  private rightLeg = new THREE.Group();
  private accessoryMeshes: Record<string, THREE.Object3D> = {};
  private pose = { lean: 0, crouch: 0, walk: 0 };
  /** RIDE-X: the rider rocks with the speeding up and the braking. */
  readonly balancer = new RiderBalance();
  /** The designer's rider model, in place of the parts above once it is read. */
  private pilot: PilotRig | null = null;

  constructor(shadows: boolean) {
    // Yaw first, then pitch / roll in the board's own frame (recall flight banking);
    // identical to the default order when only one of them is used.
    this.board.rotation.order = 'YXZ';
    this.shadows = shadows;
    this.board.add(this.classic);
    this.buildBoard(shadows);
    this.buildCharacter(shadows);
    this.root.add(this.board);
    this.root.add(this.character);
    void loadPilot().then((t) => {
      if (t) this.attachPilot(new PilotRig(t, shadows));
    });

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

    this.ledLight = new THREE.PointLight(0x00e0ff, 2.5, 8, 2);
    this.ledLight.position.y = -0.25;
    this.board.add(this.ledLight);

    this.halo = this.board.getObjectByName('halo') as THREE.Mesh;
    this.fins = this.board.getObjectByName('fins') as THREE.Group;
    this.wings = this.board.getObjectByName('wings') as THREE.Group;

    this.shield = new THREE.Mesh(new THREE.SphereGeometry(1.6, 24, 16), this.shieldMat);
    this.shield.position.y = 0.9;
    this.shield.visible = false;
    this.root.add(this.shield);
  }

  private buildBoard(shadows: boolean) {
    const b = this.classic;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.14, 2.3), this.deckMat);
    deck.castShadow = shadows;
    b.add(deck);
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 2.1).rotateX(-Math.PI / 2), this.decalMat);
    decal.position.y = 0.071;
    b.add(decal);
    const bumperMat = new THREE.MeshStandardMaterial({ color: 0x1e202e, roughness: 0.4, metalness: 0.7 });
    for (const z of [1.05, -1.05]) {
      const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.1, 0.3), bumperMat);
      bumper.position.z = z;
      b.add(bumper);
    }
    const padMat = new THREE.MeshStandardMaterial({ color: 0x090a0f, roughness: 0.95 });
    for (const z of [-0.62, 0.62]) {
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.03, 0.6), padMat);
      pad.position.set(0, 0.085, z);
      b.add(pad);
    }
    // The TENZA logo between the foot pads (the screen is on the nose)
    b.add(boardLogoMesh(0.84, 0.0725));
    const screen = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.04, 0.16), this.screenMat);
    screen.position.set(0, 0.08, 1.0);
    b.add(screen);
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.05, 2.34), this.ledMat);
    led.position.y = -0.03;
    b.add(led);
    for (const x of [-0.3, 0.3]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.04, 0.05), this.headlightMat);
      hl.position.set(x, 0.02, 1.16);
      b.add(hl);
    }
    const ringGeo = new THREE.TorusGeometry(0.32, 0.06, 10, 24);
    const hubMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.9, roughness: 0.2 });
    const bladeMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.9, roughness: 0.1 });
    for (const z of [0.7, -0.7]) {
      const ring = new THREE.Mesh(ringGeo, this.ledMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0, -0.12, z);
      b.add(ring);
      this.thrusters.push(ring);
      const turbine = new THREE.Group();
      turbine.add(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.04, 12), hubMat));
      for (let k = 0; k < 4; k++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.015, 0.05), bladeMat);
        blade.rotation.y = (k * Math.PI) / 2;
        blade.position.set(0.12 * Math.cos((k * Math.PI) / 2), 0, 0.12 * Math.sin((k * Math.PI) / 2));
        turbine.add(blade);
      }
      turbine.position.set(0, -0.12, z);
      b.add(turbine);
      this.turbines.push(turbine);
      const ion = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), this.ionMat);
      ion.position.set(0, -0.12, z);
      b.add(ion);
      this.ionCores.push(ion);
      const plume = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.04, 0.9, 14, 1, true).translate(0, -0.45, 0), this.boostMat);
      plume.position.set(0, -0.14, z);
      plume.visible = false;
      b.add(plume);
      this.boostPlumes.push(plume);
    }
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 3.2).rotateX(-Math.PI / 2), this.haloMat);
    halo.name = 'halo';
    this.board.add(halo);

    // Rear fins (high-end boards)
    const fins = new THREE.Group();
    fins.name = 'fins';
    const finMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.9, roughness: 0.2 });
    for (const x of [-0.42, 0.42]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.26, 0.5), finMat);
      fin.position.set(x, 0.16, -0.95);
      fin.rotation.x = -0.35;
      fins.add(fin);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.45), this.ledMat);
      strip.position.set(x, 0.28, -0.98);
      strip.rotation.x = -0.35;
      fins.add(strip);
    }
    this.board.add(fins);

    // Ultimate "divine wings"
    const wings = new THREE.Group();
    wings.name = 'wings';
    const wGeo = new THREE.TorusGeometry(0.5, 0.04, 8, 24);
    const wInGeo = new THREE.TorusGeometry(0.35, 0.03, 8, 24);
    for (const x of [-0.72, 0.72]) {
      const r1 = new THREE.Mesh(wGeo, this.wingMat);
      r1.scale.set(1.8, 0.5, 1);
      r1.position.set(x, 0, 0);
      r1.rotation.y = Math.PI / 2;
      wings.add(r1);
      const r2 = new THREE.Mesh(wInGeo, this.wingInnerMat);
      r2.scale.set(1.8, 0.5, 1);
      r2.position.set(x * 1.02, 0, 0);
      r2.rotation.y = Math.PI / 2;
      wings.add(r2);
      this.wingRings.push(r1, r2);
    }
    wings.visible = false;
    this.board.add(wings);
  }

  private buildCharacter(shadows: boolean) {
    const c = this.character;
    const skin = new THREE.MeshStandardMaterial({ color: 0xdfa082, roughness: 0.6 });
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
    for (const id of ['0', '1', '5', '6']) p.head.add(this.accessoryMeshes[id]);
    for (const id of ['2', '4']) p.torso.add(this.accessoryMeshes[id]);
    this.character.remove(this.torso, this.head, this.leftArm, this.rightArm, this.leftLeg, this.rightLeg);
    this.character.add(p.group);
    this.pilot = p;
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

  private setDecal(pattern: DecalPattern) {
    if (this.currentDecal === pattern) return;
    this.currentDecal = pattern;
    let tex = this.decalCache.get(pattern);
    if (!tex) {
      tex = decalTexture(pattern);
      this.decalCache.set(pattern, tex);
    }
    this.decalMat.map = tex;
    this.decalMat.needsUpdate = true;
  }

  /** First person: the rider's body (and the shield around it) is not drawn, the board is. */
  setFirstPerson(on: boolean) {
    this.character.visible = !on;
    if (on) this.shield.visible = false;
  }

  /** Colour of the VOLT-X energy trail (from its core), once its model is shown. */
  get coreGlow(): THREE.Color | undefined {
    return this.voltX?.group.visible ? this.voltX.trail : undefined;
  }

  update(s: PlayerVisualState) {
    const { time, dt } = s;
    const k = Math.min(1, dt * 10);

    // --- Board appearance ------------------------------------------------------
    this.deckMat.color.setHex(s.bodyColor);
    this.deckMat.metalness = s.bodyMetal;
    this.deckMat.roughness = s.bodyRough;
    this.setDecal(s.decal);
    if (s.decal === 'plasma_4d' && this.decalMat.map) this.decalMat.map.offset.y = (time * 0.2) % 1;

    const led = s.ledColor;
    if (s.powered) {
      if (s.lowBattery && s.mounted) led.setHex(Math.sin(time * 15) > 0 ? 0xff1100 : 0xff7700);
      else if (s.animatedLed) led.setHSL((time * 0.1) % 1, 1, 0.55);
      this.ledMat.color.copy(led);
      this.ionMat.color.copy(led);
      this.ionMat.opacity = 0.65 + Math.sin(time * 15) * 0.25;
      this.haloMat.color.copy(led);
      this.haloMat.opacity = s.mounted ? 0.28 + Math.sin(time * 8) * 0.08 + s.speedRatio * 0.1 : 0.1;
      this.screenMat.color.setHex(s.lowBattery ? 0xff3300 : 0x00e0ff);
      this.ledLight.color.copy(led);
      this.ledLight.intensity = s.overdrive ? 7 : 2.2 + s.speedRatio * 1.5;
      const spin = dt * (12 + Math.abs(s.speed) * 1.5);
      this.turbines[0].rotation.y += spin;
      this.turbines[1].rotation.y -= spin;
    } else {
      this.ledMat.color.setHex(0x111111);
      this.ionMat.opacity = 0;
      this.haloMat.opacity = 0;
      this.screenMat.color.setHex(0x111111);
      this.ledLight.intensity = 0;
    }
    for (const t of this.turbines) t.visible = s.powered;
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
        this.board.add(this.voltX.group);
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
        this.board.add(this.rideX.group);
      });
    }
    const showRideX = isRideX && this.rideX !== null;
    this.classic.visible = !showVoltX && !showRideX;
    if (this.voltX) {
      this.voltX.group.visible = showVoltX;
      if (showVoltX) {
        this.voltX.update(dt, time, s.speed, s.powered, s.mounted, led);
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

    // Turn rate (rad/s, positive to the left), from the heading the root carries
    let dYaw = this.lastYaw === null ? 0 : this.root.rotation.y - this.lastYaw;
    dYaw = Math.atan2(Math.sin(dYaw), Math.cos(dYaw));
    this.lastYaw = this.root.rotation.y;
    if (this.rideX) {
      this.rideX.group.visible = showRideX;
      if (showRideX) {
        // On its wheels: they turn while it is ridden (parked, the rider walks away from it)
        const riding = s.mounted || s.ragdoll;
        this.rideX.update({
          dt, speed: riding ? s.speed : 0, yawRate: riding && dt > 0 ? dYaw / dt : 0, powered: s.powered, led,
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
    if (!showRideX) this.ledLight.position.y = -0.25;

    // Boost plumes
    const boost = s.powered && s.overdrive;
    for (const p of this.boostPlumes) {
      p.visible = boost || (s.powered && s.mounted && s.speedRatio > 0.05);
      const intensity = boost ? 1 : s.speedRatio * 0.35;
      p.scale.set(0.9 + Math.sin(time * 50) * 0.08, 0.6 + intensity * (1.2 + Math.sin(time * 40) * 0.25), 0.9);
    }
    this.boostMat.opacity = boost ? 0.75 + Math.sin(time * 30) * 0.2 : 0.25 * s.speedRatio;
    this.boostMat.color.copy(boost ? led : led).lerp(new THREE.Color(0xffffff), boost ? 0.35 : 0.1);
    for (const r of this.thrusters) {
      const sc = boost ? 1.5 : 1;
      r.scale.set(sc, sc, sc);
    }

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
    this.headlightMat.color.set(hlOn ? s.headlightColor : '#333333');

    this.fins.visible = s.boardId >= 6 && !showVoltX && !showRideX;
    const ultimate = s.isUltimate && s.powered;
    this.wings.visible = ultimate;
    if (ultimate) {
      this.wingRings.forEach((r, i) => {
        r.rotation.x = time * (i % 2 === 0 ? 3 : -4) * (i < 2 ? 1 : -1);
      });
      const pulse = 0.7 + Math.sin(time * 10) * 0.3;
      this.wingMat.opacity = pulse * 0.9;
      this.wingInnerMat.opacity = pulse * 0.95;
    }

    // Accessories
    for (const [id, m] of Object.entries(this.accessoryMeshes)) m.visible = s.accessories.includes(Number(id));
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
      this.board.position.set(1.1, showVoltX ? Math.max(0.06, VOLT_X_UNDERSIDE + 0.01) : showRideX ? RIDE_X_HEIGHT : 0.06, -0.2);
      this.board.rotation.set(0, 0, 0);
    }

    // --- Character pose --------------------------------------------------------
    const ch = this.character;
    const pilot = this.pilot;
    if (s.ragdoll) {
      // Tumble: fall to the side, slide forward with the momentum, then get up.
      const fallT = Math.min(1, s.ragdollT / 0.45);
      const ease = 1 - Math.pow(1 - fallT, 3);
      const getUp = s.recovering;
      const lying = ease * (1 - getUp);
      ch.rotation.z = s.fallDir * (Math.PI / 2) * lying;
      ch.rotation.x = -0.4 * lying;
      const bounce = fallT < 1 ? 0 : Math.abs(Math.sin(s.ragdollT * 7)) * Math.exp(-s.ragdollT * 3) * 0.2;
      ch.position.set(s.fallDir * 0.6 * lying, bounce, Math.min(2.5, s.ragdollT * 2) * (1 - getUp));
      ch.rotation.y = 0;
      if (pilot) {
        pilot.fall(lying, ease);
        return;
      }
      this.leftArm.rotation.set(-1.2 * lying, 0, 0.8 * lying);
      this.rightArm.rotation.set(-1.0 * lying, 0, -0.8 * lying);
      this.leftLeg.rotation.set(0.5 * lying, 0, 0);
      this.rightLeg.rotation.set(-0.3 * lying, 0, 0);
      this.torso.position.y = 1.25;
      this.head.position.y = 1.8;
      return;
    }

    ch.rotation.x = 0;
    if (s.mounted) {
      // Stance on the deck: crouch with speed, lean into turns.
      this.pose.crouch = THREE.MathUtils.lerp(this.pose.crouch, Math.min(1, s.speedRatio * 1.2) + (s.airborne ? 0.3 : 0), k * 0.5);
      this.pose.lean = THREE.MathUtils.lerp(this.pose.lean, s.roll, k);
      const crouch = this.pose.crouch * 0.18;
      const tilt = this.pose.crouch * 0.22 + s.pitch * 0.5;
      const sway = Math.sin(time * 15) * 0.03 * s.speedRatio;
      ch.position.set(0, s.boardY + 0.07, 0);
      this.applyHop(s.hop);
      ch.rotation.z = this.pose.lean * 0.9;
      if (pilot) {
        // The riding stance of the renders, feet planted on the deck (on the
        // RIDE-X: facing the front, one foot on each pad)
        pilot.pose({
          dt, mounted: true, crouch: this.pose.crouch, pitch: s.pitch, sway, airborne: s.airborne, phase: this.pose.walk, walking: false, bob: 0,
          facing: showRideX ? RIDE_X_FOOT_X : undefined, balance: showRideX ? this.balancer.update(dt, s.speed) : undefined,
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
      this.pose.walk += dt * s.walkSpeed * 3.2;
      const swing = s.walking ? Math.sin(this.pose.walk) * 0.55 : 0;
      const bob = s.walking ? Math.abs(Math.cos(this.pose.walk)) * 0.05 : 0;
      ch.position.set(0, bob, 0);
      this.applyHop(s.hop);
      ch.rotation.z = 0;
      // (back on the RIDE-X later: the balance starts again from upright)
      this.balancer.reset();
      if (pilot) {
        // (stepping off the RIDE-X: out of its facing stance)
        pilot.pose({ dt, mounted: false, crouch: 0, pitch: 0, sway: 0, airborne: false, phase: this.pose.walk, walking: s.walking, bob, facing: showRideX ? RIDE_X_FOOT_X : undefined });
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
