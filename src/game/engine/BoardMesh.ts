// The hoverboard on its own (no rider): the procedural TENZA deck in each
// board's body style with its decal, 360° LED strip, turbines, ion cores,
// boost plumes, ground halo, nose screen and headlight lenses, rear fins
// (high-end boards) and ultimate wings; the VOLT-X and RIDE-X models once
// loaded. The rider (PlayerModel), the other players and the TENZA app's 3D
// viewer all build the board here, so the game and the app always show the
// same one.
import * as THREE from 'three';
import type { HoverboardCustomization } from '../../types';
import { getHoverboard } from '../../data/hoverboards';
import { boardLogoMaterial, boardLogoMesh } from './BoardLogo';
import { getGlowTexture } from '../world/textures';
import { VOLT_X_ID, VoltXBoard, loadVoltX } from './VoltXModel';
import { RIDE_X_ID, RideXBoard, loadRideX } from './RideXModel';
import { HOVERBOARD_X_ID, HoverboardXBoard, loadHoverboardX } from './HoverboardXModel';
import { ESKATE_ID } from '../../data/eskate';
import { ESkateBoard } from './ESkateModel';
import { NY_ID } from '../../data/newYear';
import { NewYearBoard, loadNewYear } from './NewYearModel';

export type DecalPattern = 'standard' | 'cyber_stripes' | 'world_cup_gold' | 'matrix_grid' | 'tron_light' | 'dragon_celestial' | 'titan_diamond' | 'plasma_4d';

const BODY_STYLES: Record<number, [number, number, number]> = {
  0: [0x2a2c36, 0.3, 0.7], 1: [0x0f172a, 0.8, 0.2], 2: [0x1e1b4b, 0.9, 0.15], 3: [0x083344, 0.95, 0.1],
  4: [0xca8a04, 1.0, 0.08], 5: [0x310c1f, 0.9, 0.15], 6: [0x064e3b, 0.95, 0.1], 7: [0x854d0e, 1.0, 0.05],
  8: [0x2e1065, 0.95, 0.05], 9: [0x111827, 0.7, 0.3], 10: [0x7c2d12, 0.9, 0.1], 11: [0xe2e8f0, 1.0, 0.05],
  12: [0x0f172a, 1.0, 0.02], 13: [0x3b0764, 1.0, 0.02], 14: [0x16181d, 0.6, 0.42], 15: [0x141518, 0.3, 0.45],
};

/** Body colour, metalness and roughness of a board's deck. */
export function getBoardBodyStyle(id: number): [number, number, number] {
  return BODY_STYLES[id] || BODY_STYLES[0];
}

/** Thruster glow bought in the shop: the tint of the ion cores and the plumes (as the particle trail's). */
export const GLOW_TINT: Record<string, [number, number, number]> = {
  hyper_plasma: [0.98, 0.1, 0.85], overdrive_vortex: [0.65, 0.1, 1], antimatter_gold: [1, 0.82, 0.15], cosmic_tachyon: [0.05, 0.98, 0.8],
};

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
  private decalCache = new Map<DecalPattern, THREE.CanvasTexture>();
  private currentDecal: DecalPattern | null = null;
  private turbines: THREE.Group[] = [];
  private thrusters: THREE.Mesh[] = [];
  private ionCores: THREE.Mesh[] = [];
  private boostPlumes: THREE.Mesh[] = [];
  private wingRings: THREE.Mesh[] = [];
  private halo: THREE.Mesh;
  private fins = new THREE.Group();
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
  }

  private build() {
    const b = this.classic;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.14, 2.3), this.deckMat);
    deck.castShadow = this.shadows;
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

    // Rear fins (high-end boards)
    this.fins.name = 'fins';
    const finMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.9, roughness: 0.2 });
    for (const x of [-0.42, 0.42]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.26, 0.5), finMat);
      fin.position.set(x, 0.16, -0.95);
      fin.rotation.x = -0.35;
      this.fins.add(fin);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.45), this.ledMat);
      strip.position.set(x, 0.28, -0.98);
      strip.rotation.x = -0.35;
      this.fins.add(strip);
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
  get showingNewYear(): boolean {
    return Boolean(this.newYear?.group.visible);
  }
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
    this.deckMat.color.setHex(s.bodyColor);
    this.deckMat.metalness = s.bodyMetal;
    this.deckMat.roughness = s.bodyRough;
    this.setDecal(s.decal);
    if (s.decal === 'plasma_4d' && this.decalMat.map) this.decalMat.map.offset.y = (time * 0.2) % 1;

    const led = s.ledColor;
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
          dt, speed: riding ? s.speed : 0, yawRate: riding ? s.yawRate : 0, leds: k.leds, button: k.button, ledsOn: k.ledsOn,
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
    this.classic.visible = !showVoltX && !showRideX && !showHoverX && !showSkate && !showNY;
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

    // Boost plumes
    const boost = s.powered && s.overdrive;
    for (const p of this.boostPlumes) {
      p.visible = !showSkate && !showNY && (boost || (s.powered && s.mounted && s.speedRatio > 0.05));
      const intensity = boost ? 1 : s.speedRatio * 0.35;
      p.scale.set(0.9 + Math.sin(time * 50) * 0.08, 0.6 + intensity * (1.2 + Math.sin(time * 40) * 0.25), 0.9);
    }
    this.boostMat.opacity = boost ? 0.75 + Math.sin(time * 30) * 0.2 : 0.25 * s.speedRatio;
    this.boostMat.color.copy(glow ? this.ionMat.color : led).lerp(this.white, boost ? 0.35 : 0.1);
    for (const r of this.thrusters) {
      const sc = boost ? 1.5 : 1;
      r.scale.set(sc, sc, sc);
    }

    // The headlight lenses on the nose (the beam itself belongs to the rider's model)
    this.headlightMat.color.set(s.headlightOn && s.powered ? s.headlightColor : '#333333');

    this.fins.visible = s.boardId >= 6 && !showVoltX && !showRideX && !showHoverX && !showSkate && !showNY;
    const ultimate = s.isUltimate && s.powered && !showSkate && !showNY;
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
    const skip = new Set<THREE.Object3D>([this.voltX?.group, this.rideX?.group, this.hoverX?.group, this.newYear?.group].filter((g): g is THREE.Group => Boolean(g)));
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
export function boardLook(boardId: number, custom: HoverboardCustomization | null | undefined): Pick<BoardMeshState, 'bodyColor' | 'bodyMetal' | 'bodyRough' | 'decal' | 'animatedLed' | 'isUltimate' | 'headlightColor' | 'glow'> & { led: string } {
  const board = getHoverboard(boardId);
  const style = getBoardBodyStyle(boardId);
  return {
    bodyColor: style[0], bodyMetal: style[1], bodyRough: style[2],
    decal: (board.isUltimate ? 'plasma_4d' : custom?.decalPattern || 'standard') as DecalPattern,
    animatedLed: Boolean(board.animatedLed), isUltimate: Boolean(board.isUltimate),
    headlightColor: custom?.headlightColor || '#ffffff',
    glow: board.isUltimate ? 'cosmic_tachyon' : custom?.thrusterGlow || 'standard',
    led: custom?.customLedColor || board.ledColor || '#00e0ff',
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
