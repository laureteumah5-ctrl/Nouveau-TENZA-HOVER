// The other players (multiplayer): each one drawn with the same rider and
// board model as the player (their board, LEDs, decal, lights, pose), a name
// tag above the head (★ for friends), moving smoothly from the samples the
// multiplayer service interpolates. They are ghosts: no collisions, so lag
// can never knock anyone over. Their lights are left out (the scene keeps
// the same number of lights, no shader recompiles); the 12 nearest are drawn
// (near them or near their board). With their phone out, they hold it (a
// generic screen; the full model only up close on high and ultra quality).
// Off their board, it stays where they left it (a rack, a car park's bay,
// anywhere), hovering if switched on, and flies back to them when they call
// it, as they see it themselves. The police officer on foot after them runs
// up and arrests them here too (their pose and his go together).
import * as THREE from 'three';
import { PlayerModel, getBoardBodyStyle, type DecalPattern } from './PlayerModel';
import { SUPPORTER_TAG_H, createLabelTexture } from '../world/textures';
import { OfficerModel } from './OfficerModel';
import { cuffCues } from './PoliceOfficer';
import { getHoverboard } from '../../data/hoverboards';
import { getGroundHeight } from '../../data/world';
import type { RemoteRide } from '../../multiplayer/service';
import { decodeLook } from '../../data/character';
import { phonePoseStep } from '../../systems/Phone';
import type { QualityMode } from '../../types';

const MAX_DRAWN = 12;
const DRAW_RANGE = 450; // m
const _t = new THREE.Vector3();

interface Avatar {
  model: PlayerModel;
  tag: THREE.Sprite;
  tagKey: string;
  led: THREE.Color;
  ragdollT: number;
  /** Their phone in the hand (pose 0 … 1). */
  phone: number;
  /** Their board left somewhere (out of the rider's group, in the world), smoothed to the pose they send. */
  boardOut: boolean;
  boardPos: THREE.Vector3;
  boardYaw: number;
  boardScale: number;
  /** The police officer after them, since when he has had them (s), how far the arrest was (s, -1 none). */
  officer: OfficerModel | null;
  heldT: number;
  cuffT: number;
}

export class RemotePlayers {
  private avatars = new Map<string, Avatar>();
  private quality: QualityMode = 'standard';
  /** A sound of an officer at (x, z). */
  onOfficer: ((cue: 'door' | 'cuffs' | 'click', x: number, z: number) => void) | null = null;

  constructor(private scene: THREE.Scene) {}

  get count() {
    return this.avatars.size;
  }

  /** The game's quality (the detail of their phones). */
  setQuality(mode: QualityMode) {
    this.quality = mode;
    for (const a of this.avatars.values()) a.model.setPhoneQuality(mode);
  }

  /** `cam`: the camera (their phones in full detail up close). */
  update(rides: RemoteRide[], time: number, dt: number, darkness: number, viewer: { x: number; z: number }, cam?: THREE.Vector3) {
    // (near the rider or near their board left somewhere)
    const dist = (r: RemoteRide) => {
      const d = Math.hypot(r.pose.x - viewer.x, r.pose.z - viewer.z);
      const b = r.p.bd;
      return b && r.p.m === 0 ? Math.min(d, Math.hypot(b[0] - viewer.x, b[2] - viewer.z)) : d;
    };
    const near = rides
      .map((r) => ({ r, d: dist(r) }))
      .filter((o) => o.d < DRAW_RANGE)
      .sort((a, b) => a.d - b.d)
      .slice(0, MAX_DRAWN);
    const alive = new Set<string>();
    for (const { r } of near) {
      alive.add(r.key);
      const a = this.avatars.get(r.key) ?? this.create(r.key);
      this.pose(a, r, time, dt, darkness, cam);
    }
    for (const [k, a] of this.avatars) {
      if (alive.has(k)) continue;
      this.destroy(a);
      this.avatars.delete(k);
    }
  }

  private create(key: string): Avatar {
    const model = new PlayerModel(false);
    model.setPhoneQuality(this.quality);
    // No lights for the others (see header)
    model.headlight.parent?.remove(model.headlight);
    model.headlight.target.parent?.remove(model.headlight.target);
    model.ledLight.parent?.remove(model.ledLight);
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false }));
    tag.scale.set(2.6, 0.8, 1);
    tag.position.set(0, 2.6, 0);
    tag.renderOrder = 5;
    model.root.add(tag);
    this.scene.add(model.root);
    const a: Avatar = { model, tag, tagKey: '', led: new THREE.Color(), ragdollT: 0, phone: 0, boardOut: false, boardPos: new THREE.Vector3(), boardYaw: 0, boardScale: 1, officer: null, heldT: 0, cuffT: -1 };
    this.avatars.set(key, a);
    return a;
  }

  private pose(a: Avatar, r: RemoteRide, time: number, dt: number, darkness: number, cam?: THREE.Vector3) {
    const p = r.p;
    const { x, y, z, h, sp } = r.pose;
    const board = getHoverboard(p.b);
    const badge = p.sb === 1;
    // (wanted by the police: their stars, for all to see)
    const under = p.wl ? `🚨 ${'★'.repeat(p.wl)}${'☆'.repeat(5 - p.wl)}` : board.name;
    const tagKey = `${r.friend ? '★ ' : ''}${r.name}|${r.color}|${under}|${badge}`;
    if (tagKey !== a.tagKey) {
      a.tagKey = tagKey;
      const mat = a.tag.material as THREE.SpriteMaterial;
      mat.map?.dispose();
      mat.map = createLabelTexture(`${r.friend ? '★ ' : ''}${r.name}`, under, r.color, 512, 160, badge);
      // (the badge makes the tag taller, upwards)
      const tall = badge ? (160 + SUPPORTER_TAG_H) / 160 : 1;
      a.tag.scale.set(2.6, 0.8 * tall, 1);
      a.tag.position.y = 2.6 + 0.4 * (tall - 1);
      mat.needsUpdate = true;
    }
    a.ragdollT = p.rg ? a.ragdollT + dt : 0;
    this.officerOf(a, r, dt);
    const held = r.officer?.holding === true && p.m === 0 && p.rg === 0;
    a.heldT = held ? a.heldT + dt : 0;
    a.phone = phonePoseStep(a.phone, p.ph === 1 ? 1 : 0, dt, p.rg === 1 || held);
    const style = getBoardBodyStyle(p.b);
    a.led.set(p.led);
    a.model.root.position.set(x, y, z);
    a.model.root.rotation.y = h;
    const mounted = p.m === 1 && p.rg === 0;
    // Off their board: it is where they left it (when their game says where), else not drawn
    const left = p.m === 0 && p.rg === 0 && p.bd ? p.bd : null;
    a.model.board.visible = p.m === 1 || p.rg === 1 || left !== null;
    a.model.update({
      look: decodeLook(p.lk),
      time, dt, mounted, ragdoll: p.rg === 1, ragdollT: a.ragdollT, recovering: 0,
      powered: p.pw === 1, boardId: p.b, ledColor: a.led, animatedLed: Boolean(board.animatedLed),
      lowBattery: false, overdrive: p.od === 1, speed: sp, speedRatio: Math.min(1.5, Math.abs(sp) / Math.max(1, board.maxSpeedKmh / 3.6)),
      steer: p.st, pitch: p.pi, roll: p.ro, boardY: 0, groundOffset: Math.max(0, y - getGroundHeight(x, z)),
      headlightOn: p.hl === 1, headlightLevel: 1, headlightColor: '#ffffff', accessories: [],
      walking: p.m === 0 && Math.abs(sp) > 0.3, walkSpeed: Math.abs(sp),
      decal: (p.dc || 'standard') as DecalPattern, isUltimate: p.ult === 1,
      bodyColor: style[0], bodyMetal: style[1], bodyRough: style[2], airborne: false, fallDir: 1,
      headlightRange: board.headlightRangeM ?? 10, darkness, hop: null,
      gear: p.gr,
      arrested: held ? { t: r.officer!.cuffT ?? 0, since: a.heldT } : null,
      phone: a.phone, camDist: cam ? cam.distanceTo(a.model.root.position) : Infinity,
    });
    this.placeBoard(a, left, dt);
  }

  /** The police officer after them. */
  private officerOf(a: Avatar, r: RemoteRide, dt: number) {
    // (his model fetched at their first star, ready before he gets out)
    if (r.p.wl || r.officer) {
      if (!a.officer) {
        a.officer = new OfficerModel(false);
        this.scene.add(a.officer.group);
      }
      a.officer.preload(this.quality === 'high' || this.quality === 'ultra');
    }
    if (!a.officer) return;
    const o = r.officer ?? null, was = a.officer.at, t = o?.cuffT ?? -1;
    if ((o === null) !== (was === null)) this.onOfficer?.('door', (o ?? was)!.x, (o ?? was)!.z);
    if (o && a.cuffT >= 0) for (const cue of cuffCues(a.cuffT, t)) this.onOfficer?.(cue, o.x, o.z);
    a.cuffT = t;
    a.officer.update(dt, o);
  }

  /** Their board out in the world (parked, flying back) or back under them. */
  private placeBoard(a: Avatar, bd: number[] | null, dt: number) {
    const b = a.model.board;
    if (!bd) {
      if (a.boardOut) {
        this.scene.remove(b);
        a.model.root.add(b);
        b.scale.setScalar(1);
        a.boardOut = false;
      }
      return;
    }
    const [x, y, z, yaw, k] = bd;
    if (!a.boardOut || a.boardPos.distanceTo(_t.set(x, y, z)) > 30) {
      // just left (or called from far away): straight there
      if (!a.boardOut) {
        a.model.root.remove(b);
        this.scene.add(b);
        a.boardOut = true;
      }
      a.boardPos.set(x, y, z);
      a.boardYaw = yaw;
      a.boardScale = k;
    } else {
      // between their samples (a dozen a second while it moves): smoothly
      const f = 1 - Math.exp(-dt * 12);
      a.boardPos.lerp(_t.set(x, y, z), f);
      a.boardYaw += Math.atan2(Math.sin(yaw - a.boardYaw), Math.cos(yaw - a.boardYaw)) * f;
      a.boardScale += (k - a.boardScale) * f;
    }
    b.position.copy(a.boardPos);
    b.rotation.set(0, a.boardYaw, 0);
    b.scale.setScalar(Math.max(0.001, a.boardScale));
  }

  private destroy(a: Avatar) {
    // (their board back with them, thrown away together)
    this.placeBoard(a, null, 0);
    this.scene.remove(a.model.root);
    a.officer?.dispose();
    // (the phone's model is shared by every phone: not thrown away with the rider)
    a.model.disposePhone();
    const mat = a.tag.material as THREE.SpriteMaterial;
    mat.map?.dispose();
    mat.dispose();
    a.model.root.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const x of mats) x.dispose();
    });
  }

  /** The others' boards as drawn here: out in the world (where), or under their rider (tests). */
  debugBoards(): { key: string; out: boolean; visible: boolean; x: number; y: number; z: number; yaw: number }[] {
    return [...this.avatars.entries()].map(([key, a]) => {
      const p = a.model.board.getWorldPosition(_t);
      return { key, out: a.boardOut, visible: a.model.board.visible, x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2), yaw: +a.boardYaw.toFixed(3) };
    });
  }

  /** The officers after the others as drawn here (tests). */
  debugOfficers(): { key: string; x: number; z: number; heading: number; visible: boolean; heldT: number; cuffT: number }[] {
    return [...this.avatars.entries()].flatMap(([key, a]) => {
      const o = a.officer?.at;
      return o ? [{ key, x: +o.x.toFixed(2), z: +o.z.toFixed(2), heading: +a.officer!.group.rotation.y.toFixed(3), visible: a.officer!.group.visible, heldT: +a.heldT.toFixed(2), cuffT: +a.cuffT.toFixed(2) }] : [];
    });
  }

  dispose() {
    for (const a of this.avatars.values()) this.destroy(a);
    this.avatars.clear();
  }
}
