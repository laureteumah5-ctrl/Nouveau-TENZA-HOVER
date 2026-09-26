// Ambient NPCs (pedestrians, joggers, cyclists, hoverboarders) + the five
// story NPCs you can talk to.
// Ambient NPCs are generated around the player and recycled when far away;
// walkers follow the sidewalk ring of each block and cross at crosswalks
// when the lights allow it; riders use the hover lanes. Rendering is fully
// instanced (body, two legs, bikes, boards) → 5 draw calls.
import * as THREE from 'three';
import { BLOCK_SIZE, CITY_HALF, HOVER_LANE_CENTER, SIDEWALK_HEIGHT, blockCenterOf, getDistrict } from '../../data/world';
import { NPCS_LIST, NPCData } from '../../data/npcs';
import { getSignal, signalTimeLeft } from '../world/signals';
import { mergeParts } from '../world/geometry';
import { createLabelTexture } from '../world/textures';
import type { HoverboardPhysics } from './HoverboardPhysics';

type Kind = 'walker' | 'jogger' | 'cyclist' | 'hoverboarder';
const RING = 15.4; // sidewalk path, distance from block centre
const MAX = 80;

interface Ped {
  kind: Kind;
  // walkers: block ring
  bx: number;
  bz: number;
  u: number; // position along the ring perimeter
  dirU: 1 | -1;
  crossing: { fx: number; fz: number; tx: number; tz: number; t: number; len: number; nbx: number; nbz: number; nu: number } | null;
  // riders: road lanes
  axis: 'x' | 'z';
  dir: 1 | -1;
  road: number;
  s: number;
  speed: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  phase: number;
  stumble: number;
  color: THREE.Color;
  avoid: number;
}

const PERIM = RING * 8;

function ringPos(bx: number, bz: number, u: number): { x: number; z: number; heading: number } {
  const L = RING * 2;
  let t = ((u % PERIM) + PERIM) % PERIM;
  // Sides: +z edge (x: -R→R), +x edge (z: R→-R), -z edge (x: R→-R), -x edge (z: -R→R)
  if (t < L) return { x: bx - RING + t, z: bz + RING, heading: Math.PI / 2 };
  t -= L;
  if (t < L) return { x: bx + RING, z: bz + RING - t, heading: Math.PI };
  t -= L;
  if (t < L) return { x: bx + RING - t, z: bz - RING, heading: -Math.PI / 2 };
  t -= L;
  return { x: bx - RING, z: bz - RING + t, heading: 0 };
}

/** Ring parameter of each corner (+z/-x corner = 0, then clockwise as defined above). */
const CORNERS = [0, RING * 2, RING * 4, RING * 6];

export interface NpcInteraction {
  npc: NPCData;
  dist: number;
}

export class PedestrianSystem {
  private peds: Ped[] = [];
  private target = 30;
  private body: THREE.InstancedMesh;
  private legL: THREE.InstancedMesh;
  private legR: THREE.InstancedMesh;
  private bikes: THREE.InstancedMesh;
  private boards: THREE.InstancedMesh;
  private story = new THREE.Group();
  private storyParts: { npc: NPCData; group: THREE.Group; badge: THREE.Mesh; prompt: THREE.Sprite }[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private zero = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(scene: THREE.Scene, shadows: boolean) {
    const bodyGeo = mergeParts([
      new THREE.BoxGeometry(0.44, 0.62, 0.26).translate(0, 1.22, 0),
      new THREE.SphereGeometry(0.16, 10, 8).translate(0, 1.72, 0),
      new THREE.BoxGeometry(0.1, 0.55, 0.12).translate(-0.29, 1.2, 0),
      new THREE.BoxGeometry(0.1, 0.55, 0.12).translate(0.29, 1.2, 0),
    ]);
    const legGeo = new THREE.BoxGeometry(0.16, 0.86, 0.18).translate(0, -0.43, 0);
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
    const legMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.8 });
    this.body = new THREE.InstancedMesh(bodyGeo, bodyMat, MAX);
    this.body.setColorAt(0, new THREE.Color());
    this.legL = new THREE.InstancedMesh(legGeo, legMat, MAX);
    this.legR = new THREE.InstancedMesh(legGeo, legMat, MAX);
    const bikeGeo = mergeParts([
      new THREE.TorusGeometry(0.34, 0.04, 6, 16).rotateY(Math.PI / 2).translate(0, 0.34, 0.55),
      new THREE.TorusGeometry(0.34, 0.04, 6, 16).rotateY(Math.PI / 2).translate(0, 0.34, -0.55),
      new THREE.BoxGeometry(0.05, 0.05, 1.1).translate(0, 0.62, 0),
      new THREE.BoxGeometry(0.05, 0.45, 0.05).translate(0, 0.62, 0.45),
      new THREE.BoxGeometry(0.5, 0.04, 0.04).translate(0, 0.86, 0.45),
    ]);
    this.bikes = new THREE.InstancedMesh(bikeGeo, new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.3 }), MAX);
    const boardGeo = new THREE.BoxGeometry(0.7, 0.1, 1.7).translate(0, 0.25, 0);
    this.boards = new THREE.InstancedMesh(boardGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), MAX);
    this.boards.setColorAt(0, new THREE.Color());
    for (const im of [this.body, this.legL, this.legR, this.bikes, this.boards]) {
      im.frustumCulled = false;
      im.castShadow = shadows && im !== this.boards;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(im);
    }
    this.buildStoryNpcs(scene);
  }

  private buildStoryNpcs(scene: THREE.Scene) {
    scene.add(this.story);
    const beamGeo = new THREE.CylinderGeometry(0.6, 1.1, 26, 12, 1, true).translate(0, 13, 0);
    for (const npc of NPCS_LIST) {
      const g = new THREE.Group();
      g.position.set(npc.position.x, SIDEWALK_HEIGHT, npc.position.z);
      const col = new THREE.Color(npc.avatarColor);
      const suit = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.3 });
      const glow = new THREE.MeshBasicMaterial({ color: col, toneMapped: false });
      const deck = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 2.1), new THREE.MeshStandardMaterial({ color: 0x12131a, metalness: 0.8, roughness: 0.3 }));
      deck.position.y = 0.25;
      g.add(deck);
      const rim = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.04, 2.14), glow);
      rim.position.y = 0.2;
      g.add(rim);
      for (const x of [-0.18, 0.18]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.09, 0.85), suit);
        leg.position.set(x, 0.75, 0);
        g.add(leg);
      }
      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.72, 0.3), suit);
      torso.position.y = 1.5;
      g.add(torso);
      const emblem = new THREE.Mesh(new THREE.CircleGeometry(0.12, 6), glow);
      emblem.position.set(0, 1.6, 0.16);
      g.add(emblem);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.32), suit);
      head.position.y = 2.05;
      g.add(head);
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.18), glow);
      visor.position.set(0, 2.07, 0.1);
      g.add(visor);
      const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      g.add(beam);
      const badge = new THREE.Mesh(new THREE.OctahedronGeometry(0.42), new THREE.MeshBasicMaterial({ color: col, wireframe: true, toneMapped: false }));
      badge.position.y = 2.9;
      g.add(badge);
      const nameTex = createLabelTexture(`PNJ • ${npc.badge.toUpperCase()}`, npc.name, npc.avatarColor, 384, 128);
      const name = new THREE.Sprite(new THREE.SpriteMaterial({ map: nameTex, depthTest: false, transparent: true }));
      name.scale.set(3.6, 1.2, 1);
      name.position.y = 3.7;
      name.renderOrder = 15;
      g.add(name);
      const promptTex = createLabelTexture('[E]', 'PARLER', npc.avatarColor, 256, 110);
      const prompt = new THREE.Sprite(new THREE.SpriteMaterial({ map: promptTex, depthTest: false, transparent: true }));
      prompt.scale.set(2.4, 1.03, 1);
      prompt.position.y = 4.8;
      prompt.visible = false;
      prompt.renderOrder = 16;
      g.add(prompt);
      this.story.add(g);
      this.storyParts.push({ npc, group: g, badge, prompt });
    }
  }

  setTarget(n: number) {
    this.target = Math.max(0, Math.min(MAX, Math.round(n)));
  }

  get count() {
    return this.peds.length;
  }

  private spawn(px: number, pz: number): boolean {
    const r = Math.random();
    const kind: Kind = r < 0.6 ? 'walker' : r < 0.78 ? 'jogger' : r < 0.9 ? 'cyclist' : 'hoverboarder';
    const palette = [0xef4444, 0x3b82f6, 0x22c55e, 0xf59e0b, 0xa855f7, 0xe5e7eb, 0x0ea5e9, 0xf472b6, 0x78716c, 0x14b8a6];
    const color = new THREE.Color(palette[Math.floor(Math.random() * palette.length)]);
    for (let attempt = 0; attempt < 6; attempt++) {
      const ox = (Math.random() - 0.5) * 300, oz = (Math.random() - 0.5) * 300;
      const x0 = px + ox, z0 = pz + oz;
      if (Math.abs(x0) > CITY_HALF - 20 || Math.abs(z0) > CITY_HALF - 20) continue;
      if (Math.hypot(ox, oz) < 45) continue;
      if (kind === 'walker' || kind === 'jogger') {
        const bx = blockCenterOf(x0), bz = blockCenterOf(z0);
        if (Math.abs(bx) > CITY_HALF || Math.abs(bz) > CITY_HALF) continue;
        const d = getDistrict(bx, bz);
        if (d === 'park' && Math.random() < 0.5) continue;
        const u = Math.random() * PERIM;
        const p = ringPos(bx, bz, u);
        this.peds.push({
          kind, bx, bz, u, dirU: Math.random() < 0.5 ? 1 : -1, crossing: null,
          axis: 'x', dir: 1, road: 0, s: 0,
          speed: kind === 'jogger' ? 2.8 + Math.random() : 1.1 + Math.random() * 0.5,
          x: p.x, y: SIDEWALK_HEIGHT, z: p.z, heading: p.heading, phase: Math.random() * 10, stumble: 0, color, avoid: 0,
        });
      } else {
        const axis: 'x' | 'z' = Math.random() < 0.5 ? 'x' : 'z';
        const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
        const road = Math.round((axis === 'x' ? z0 : x0) / BLOCK_SIZE) * BLOCK_SIZE;
        const s = axis === 'x' ? x0 : z0;
        const p = axis === 'x' ? { x: s, z: road + dir * HOVER_LANE_CENTER } : { x: road - dir * HOVER_LANE_CENTER, z: s };
        this.peds.push({
          kind, bx: 0, bz: 0, u: 0, dirU: 1, crossing: null, axis, dir, road, s,
          speed: kind === 'cyclist' ? 5 + Math.random() * 2 : 7 + Math.random() * 4,
          x: p.x, y: 0, z: p.z, heading: axis === 'x' ? (dir > 0 ? Math.PI / 2 : -Math.PI / 2) : dir > 0 ? 0 : Math.PI,
          phase: Math.random() * 10, stumble: 0, color, avoid: 0,
        });
      }
      return true;
    }
    return false;
  }

  update(dt: number, time: number, player: { x: number; z: number }) {
    const px = player.x, pz = player.z;
    this.peds = this.peds.filter((p) => Math.hypot(p.x - px, p.z - pz) < 200);
    let budget = 4;
    while (budget-- > 0 && this.peds.length < this.target && Math.max(Math.abs(px), Math.abs(pz)) < 640) {
      if (!this.spawn(px, pz)) break;
    }
    for (const p of this.peds) this.step(p, dt, time, player);
    this.render(time);
    this.updateStory(dt, time, player);
  }

  private step(p: Ped, dt: number, time: number, player: { x: number; z: number }) {
    if (p.stumble > 0) {
      p.stumble -= dt;
      return;
    }
    // Step aside / wait if the player is right in front.
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    const dx = player.x - p.x, dz = player.z - p.z;
    const ahead = dx * fx + dz * fz;
    const lateral = -dx * fz + dz * fx;
    let speed = p.speed;
    if (ahead > 0 && ahead < 3.5 && Math.abs(lateral) < 1.2) {
      speed *= 0.2;
      p.avoid = Math.max(-0.9, Math.min(0.9, p.avoid - Math.sign(lateral || 1) * dt * 2));
    } else {
      p.avoid *= Math.exp(-dt * 1.5);
    }
    p.phase += dt * speed * 3.2;

    if (p.kind === 'walker' || p.kind === 'jogger') {
      if (p.crossing) {
        const c = p.crossing;
        c.t += (speed * dt) / c.len;
        const t = Math.min(1, c.t);
        p.x = c.fx + (c.tx - c.fx) * t;
        p.z = c.fz + (c.tz - c.fz) * t;
        p.y = t > 0.08 && t < 0.92 ? 0 : SIDEWALK_HEIGHT;
        p.heading = Math.atan2(c.tx - c.fx, c.tz - c.fz);
        if (t >= 1) {
          p.bx = c.nbx;
          p.bz = c.nbz;
          p.u = c.nu;
          p.crossing = null;
        }
        return;
      }
      const prevU = p.u;
      p.u = (((p.u + p.dirU * speed * dt) % PERIM) + PERIM) % PERIM;
      // Passed a corner? Maybe cross the street.
      for (let ci = 0; ci < 4; ci++) {
        const cu = CORNERS[ci];
        const crossed = p.dirU > 0 ? prevU < cu && p.u >= cu : prevU > cu && p.u <= cu;
        if (crossed && Math.random() < 0.3) this.tryCross(p, ci, time);
      }
      if (!p.crossing) {
        const rp = ringPos(p.bx, p.bz, p.u);
        const nx = -Math.cos(rp.heading), nz = Math.sin(rp.heading); // right side of the path
        p.x = rp.x + nx * p.avoid;
        p.z = rp.z + nz * p.avoid;
        p.y = SIDEWALK_HEIGHT;
        p.heading = p.dirU > 0 ? rp.heading : rp.heading + Math.PI;
      }
    } else {
      p.s += p.dir * speed * dt;
      const lim = CITY_HALF - 14;
      if (Math.abs(p.s) > lim) {
        p.dir = (p.dir * -1) as 1 | -1;
        p.s = Math.sign(p.s) * lim;
      }
      if (p.axis === 'x') {
        p.x = p.s;
        p.z = p.road + p.dir * HOVER_LANE_CENTER;
        p.heading = p.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
      } else {
        p.x = p.road - p.dir * HOVER_LANE_CENTER;
        p.z = p.s;
        p.heading = p.dir > 0 ? 0 : Math.PI;
      }
      p.y = 0;
    }
  }

  /** Crossing from a ring corner to the facing corner of the neighbouring block. */
  private tryCross(p: Ped, corner: number, time: number) {
    const cornersXY = [[-1, 1], [1, 1], [1, -1], [-1, -1]]; // corner at u = 0, 2R, 4R, 6R
    const [sx, sz] = cornersXY[corner];
    const along = Math.random() < 0.5; // cross the road along x or along z
    const nbx = along ? p.bx + sx * BLOCK_SIZE : p.bx;
    const nbz = along ? p.bz : p.bz + sz * BLOCK_SIZE;
    if (Math.abs(nbx) > CITY_HALF || Math.abs(nbz) > CITY_HALF) return;
    // The road being crossed carries traffic perpendicular to the walk.
    const ix = along ? p.bx + sx * (BLOCK_SIZE / 2) : p.bx + sx * (BLOCK_SIZE / 2);
    const iz = along ? p.bz + sz * (BLOCK_SIZE / 2) : p.bz + sz * (BLOCK_SIZE / 2);
    const trafficAxis = along ? 'ns' : 'ew';
    if (getSignal(ix, iz, trafficAxis, time) !== 'red') return;
    const fx = p.bx + sx * RING, fz = p.bz + sz * RING;
    const tx = along ? nbx - sx * RING : fx;
    const tz = along ? fz : nbz - sz * RING;
    // Only start while the cross traffic has enough red time left to clear the
    // roadway (the first and last 8 % of the walk are on the pavement)
    if (signalTimeLeft(ix, iz, trafficAxis, time) < (0.84 * Math.hypot(tx - fx, tz - fz)) / Math.max(0.8, p.speed) + 0.5) return;
    const newCorner = along ? cornersXY.findIndex(([cx, cz]) => cx === -sx && cz === sz) : cornersXY.findIndex(([cx, cz]) => cx === sx && cz === -sz);
    p.crossing = { fx, fz, tx, tz, t: 0, len: Math.hypot(tx - fx, tz - fz), nbx, nbz, nu: CORNERS[Math.max(0, newCorner)] };
  }

  private render(time: number) {
    const n = this.peds.length;
    for (let i = 0; i < MAX; i++) {
      if (i >= n) {
        this.body.setMatrixAt(i, this.zero);
        this.legL.setMatrixAt(i, this.zero);
        this.legR.setMatrixAt(i, this.zero);
        this.bikes.setMatrixAt(i, this.zero);
        this.boards.setMatrixAt(i, this.zero);
        continue;
      }
      const p = this.peds[i];
      const riding = p.kind === 'cyclist' || p.kind === 'hoverboarder';
      const lift = p.kind === 'cyclist' ? 0.35 : p.kind === 'hoverboarder' ? 0.3 + Math.sin(time * 4 + i) * 0.03 : 0;
      const bob = riding ? 0 : Math.abs(Math.cos(p.phase)) * (p.kind === 'jogger' ? 0.09 : 0.04);
      const tilt = p.stumble > 0 ? Math.min(1.3, (1.5 - p.stumble) * 3) : p.kind === 'jogger' ? 0.12 : 0;
      this.e.set(tilt, p.heading, 0, 'YXZ');
      this.q.setFromEuler(this.e);
      this.v.set(p.x, p.y + lift + bob, p.z);
      this.m.compose(this.v, this.q, this.one);
      this.body.setMatrixAt(i, this.m);
      this.body.setColorAt(i, p.color);
      // Legs (hip pivot at 0.92)
      const swing = riding ? (p.kind === 'cyclist' ? Math.sin(p.phase * 1.5) * 0.6 : 0.15) : Math.sin(p.phase) * (p.kind === 'jogger' ? 0.8 : 0.5);
      for (const [mesh, side, sgn] of [[this.legL, -0.11, 1], [this.legR, 0.11, -1]] as [THREE.InstancedMesh, number, number][]) {
        this.e.set(tilt + swing * sgn, p.heading, 0, 'YXZ');
        this.q.setFromEuler(this.e);
        const cx = Math.cos(p.heading) * side, cz = -Math.sin(p.heading) * side;
        this.v.set(p.x + cx, p.y + lift + bob + 0.92, p.z + cz);
        this.m.compose(this.v, this.q, this.one);
        mesh.setMatrixAt(i, this.m);
      }
      if (p.kind === 'cyclist') {
        this.e.set(0, p.heading, 0);
        this.q.setFromEuler(this.e);
        this.v.set(p.x, p.y, p.z);
        this.m.compose(this.v, this.q, this.one);
        this.bikes.setMatrixAt(i, this.m);
      } else this.bikes.setMatrixAt(i, this.zero);
      if (p.kind === 'hoverboarder') {
        this.e.set(0, p.heading, 0);
        this.q.setFromEuler(this.e);
        this.v.set(p.x, p.y + lift - 0.25, p.z);
        this.m.compose(this.v, this.q, this.one);
        this.boards.setMatrixAt(i, this.m);
        this.boards.setColorAt(i, p.color);
      } else this.boards.setMatrixAt(i, this.zero);
    }
    for (const im of [this.body, this.legL, this.legR, this.bikes, this.boards]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  }

  private updateStory(dt: number, time: number, player: { x: number; z: number }) {
    for (const s of this.storyParts) {
      s.badge.rotation.y += dt * 1.8;
      s.badge.position.y = 2.9 + Math.sin(time * 3 + s.npc.position.x) * 0.1;
      const d = Math.hypot(player.x - s.npc.position.x, player.z - s.npc.position.z);
      if (d < 20) s.group.rotation.y = Math.atan2(player.x - s.npc.position.x, player.z - s.npc.position.z);
      s.prompt.visible = d < 6;
      if (s.prompt.visible) s.prompt.position.y = 4.8 + Math.sin(time * 5) * 0.1;
    }
  }

  nearestStoryNpc(x: number, z: number, radius = 6): NpcInteraction | null {
    let best: NpcInteraction | null = null;
    for (const s of this.storyParts) {
      const d = Math.hypot(x - s.npc.position.x, z - s.npc.position.z);
      if (d < radius && (!best || d < best.dist)) best = { npc: s.npc, dist: d };
    }
    return best;
  }

  /** Player vs NPCs: NPCs stumble, the rider gets a small hit. Returns impact speed. */
  collidePlayer(phys: HoverboardPhysics, mounted: boolean): number {
    let worst = 0;
    for (const p of this.peds) {
      if (p.stumble > 0) continue;
      const dx = phys.x - p.x, dz = phys.z - p.z;
      const d = Math.hypot(dx, dz);
      const r = (mounted ? 0.55 : 0.35) + (p.kind === 'walker' || p.kind === 'jogger' ? 0.3 : 0.6);
      if (d >= r || d < 1e-4) continue;
      const nx = dx / d, nz = dz / d;
      phys.x += nx * (r - d);
      phys.z += nz * (r - d);
      const vn = -(phys.vx * nx + phys.vz * nz);
      if (vn > 0) {
        phys.vx += vn * 0.6 * nx;
        phys.vz += vn * 0.6 * nz;
        worst = Math.max(worst, vn);
      }
      if (vn > 1.5 || !mounted) p.stumble = vn > 1.5 ? 1.5 : 0.6;
    }
    return worst;
  }

  getPositions(): { x: number; z: number; kind: Kind }[] {
    return this.peds.map((p) => ({ x: p.x, z: p.z, kind: p.kind }));
  }
}
