// The other players (multiplayer): each one drawn with the same rider and
// board model as the player (their board, LEDs, decal, lights, pose), a name
// tag above the head (★ for friends), moving smoothly from the samples the
// multiplayer service interpolates. They are ghosts: no collisions, so lag
// can never knock anyone over. Their lights are left out (the scene keeps
// the same number of lights, no shader recompiles); the 12 nearest are drawn.
// With their phone out, they hold it (a generic screen; the full model only
// up close on high and ultra quality).
import * as THREE from 'three';
import { PlayerModel, getBoardBodyStyle, type DecalPattern } from './PlayerModel';
import { createLabelTexture } from '../world/textures';
import { getHoverboard } from '../../data/hoverboards';
import { getGroundHeight } from '../../data/world';
import type { RemoteRide } from '../../multiplayer/service';
import { decodeLook } from '../../data/character';
import { phonePoseStep } from '../../systems/Phone';
import type { QualityMode } from '../../types';

const MAX_DRAWN = 12;
const DRAW_RANGE = 450; // m

interface Avatar {
  model: PlayerModel;
  tag: THREE.Sprite;
  tagKey: string;
  led: THREE.Color;
  ragdollT: number;
  /** Their phone in the hand (pose 0 … 1). */
  phone: number;
}

export class RemotePlayers {
  private avatars = new Map<string, Avatar>();
  private quality: QualityMode = 'standard';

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
    const near = rides
      .map((r) => ({ r, d: Math.hypot(r.pose.x - viewer.x, r.pose.z - viewer.z) }))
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
    const a: Avatar = { model, tag, tagKey: '', led: new THREE.Color(), ragdollT: 0, phone: 0 };
    this.avatars.set(key, a);
    return a;
  }

  private pose(a: Avatar, r: RemoteRide, time: number, dt: number, darkness: number, cam?: THREE.Vector3) {
    const p = r.p;
    const { x, y, z, h, sp } = r.pose;
    const board = getHoverboard(p.b);
    const tagKey = `${r.friend ? '★ ' : ''}${r.name}|${r.color}|${board.name}`;
    if (tagKey !== a.tagKey) {
      a.tagKey = tagKey;
      const mat = a.tag.material as THREE.SpriteMaterial;
      mat.map?.dispose();
      mat.map = createLabelTexture(`${r.friend ? '★ ' : ''}${r.name}`, board.name, r.color, 512, 160);
      mat.needsUpdate = true;
    }
    a.ragdollT = p.rg ? a.ragdollT + dt : 0;
    a.phone = phonePoseStep(a.phone, p.ph === 1 ? 1 : 0, dt, p.rg === 1);
    const style = getBoardBodyStyle(p.b);
    a.led.set(p.led);
    a.model.root.position.set(x, y, z);
    a.model.root.rotation.y = h;
    const mounted = p.m === 1 && p.rg === 0;
    a.model.board.visible = p.m === 1 || p.rg === 1;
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
      phone: a.phone, camDist: cam ? cam.distanceTo(a.model.root.position) : Infinity,
    });
  }

  private destroy(a: Avatar) {
    this.scene.remove(a.model.root);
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

  dispose() {
    for (const a of this.avatars.values()) this.destroy(a);
    this.avatars.clear();
  }
}
