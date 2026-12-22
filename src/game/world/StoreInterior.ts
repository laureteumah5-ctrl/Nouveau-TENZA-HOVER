// The inside of a TENZA Store in detail, built for the store the rider is
// near (within INTERIOR_BUILD_DIST) and freed when every store is far: the
// stores are all the same, so one inside is built in the store's own frame
// and moved from one to the other. Four long tables with every board of the
// catalogue floating over a lit socket (the real models, merged by material,
// with their price tag), the premium boards on showcases at the back under a
// spotlight, the wall of accessories and chargers, the customisation studio
// (the rider's own board on a turntable, changes seen live), the fitting
// room and its mirror, the advisor's desk, the workshop's counter and bench,
// the charging corner, a giant screen and the TENZA logo almost everywhere.
// Staff and a few customers walking slowly between the tables.
import { ESKATE_ID } from '../../data/eskate';
import { NY_ID } from '../../data/newYear';
import { NOEL_ID } from '../../data/noel';
import * as THREE from 'three';
import {
  ACCESSORY_WALL, ADVISOR, ARMCHAIRS, ARMCHAIR_X, CEILING_Y, CHARGER_WALL, CHARGE_SPOTS, COUNTER, DISPLAY_SLOTS, FITTING, IN_BACK, IN_FRONT, IN_X,
  PLINTH_H, PLINTH_R, STUDIO, TABLES, TABLE_H, storeYaw, type DisplaySlot, type TenzaStoreDef,
} from '../../data/store';
import { RARITY_INFO, getHoverboard, type HoverboardRarity } from '../../data/hoverboards';
import { ACCESSORY_MODELS } from '../../data/accessories';
import { CHARGER_MODELS } from '../../data/chargers';
import { SIDEWALK_HEIGHT } from '../../data/world';
import type { HoverboardCustomization } from '../../types';
import { BoardMesh, boardLook } from '../engine/BoardMesh';
import { HOVERBOARD_X_ID } from '../engine/HoverboardXModel';
import { BodyPose, PeopleRenderer, poseWalk, WALK_PHASE_PER_M, type Look } from '../engine/PeopleModels';
import { styleCode } from '../engine/NpcBrain';
import { loadCityModels } from '../engine/CityModels';
import { getGlowTexture } from './textures';
import { drawTenzaLogo, tenzaLogoCanvas } from '../../utils/tenzaLogo';

const LOGO_W_H = 1.51;
const logoH = (w: number) => w / LOGO_W_H;

/** What a price tag says (worked out by the game: the player's own prices). */
export interface StoreLabel {
  id: number;
  name: string;
  price: string;
  owned: boolean;
}

interface Display {
  slot: DisplaySlot;
  /** Positioned at the slot; its child is the board (baked or live). */
  group: THREE.Group;
  bm: BoardMesh;
  live: boolean;
  glow: THREE.Mesh | null;
  label: THREE.Sprite;
  labelTex: THREE.CanvasTexture;
  phase: number;
  /** Bought: the board goes down into its table (0 → 1), stays away, then comes back. */
  gone: number;
  goneT: number;
}

interface Walker {
  look: Look;
  /** Distance along the loop (m) and speed (m/s). */
  s: number;
  speed: number;
  phase: number;
}

// Customers' loop between the tables (local)
const LOOP: [number, number][] = [[-4.8, 2.9], [-4.8, -6.9], [0, -6.9], [0, 2.9], [4.8, 2.9], [4.8, -6.9], [9.3, -6.9], [9.3, 2.9], [-9.8, 3.1], [-9.8, -6.9], [-4.8, -6.9]];

/** Merges geometries (position, normal, uv and a colour per part) into one. */
function mergeColored(parts: { g: THREE.BufferGeometry; c: THREE.Color }[]): THREE.BufferGeometry {
  const list = parts.map((p) => ({ g: p.g.index ? p.g.toNonIndexed() : p.g, c: p.c }));
  let n = 0;
  for (const p of list) n += p.g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), col = new Float32Array(n * 3);
  let o = 0;
  for (const p of list) {
    const k = p.g.attributes.position.count;
    pos.set(p.g.attributes.position.array as Float32Array, o * 3);
    nor.set(p.g.attributes.normal.array as Float32Array, o * 3);
    if (p.g.attributes.uv) uv.set(p.g.attributes.uv.array as Float32Array, o * 2);
    for (let i = 0; i < k; i++) {
      col[(o + i) * 3] = p.c.r;
      col[(o + i) * 3 + 1] = p.c.g;
      col[(o + i) * 3 + 2] = p.c.b;
    }
    o += k;
  }
  for (const p of parts) p.g.dispose();
  for (const p of list) p.g.dispose();
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}

/** Coloured parts gathered for one material (vertex colours). */
class ColorParts {
  parts: { g: THREE.BufferGeometry; c: THREE.Color }[] = [];
  add(g: THREE.BufferGeometry, color: THREE.ColorRepresentation) {
    this.parts.push({ g, c: new THREE.Color(color) });
  }
  box(color: THREE.ColorRepresentation, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (ry) g.rotateY(ry);
    this.add(g.translate(x, y, z), color);
  }
  cyl(color: THREE.ColorRepresentation, r0: number, r1: number, h: number, x: number, y: number, z: number, seg = 18) {
    this.add(new THREE.CylinderGeometry(r0, r1, h, seg).translate(x, y, z), color);
  }
  torus(color: THREE.ColorRepresentation, r: number, t: number, x: number, y: number, z: number, flat = true) {
    const g = new THREE.TorusGeometry(r, t, 6, 28);
    if (flat) g.rotateX(Math.PI / 2);
    this.add(g.translate(x, y, z), color);
  }
  mesh(mat: THREE.Material): THREE.Mesh | null {
    if (!this.parts.length) return null;
    const m = new THREE.Mesh(mergeColored(this.parts), mat);
    this.parts = [];
    return m;
  }
}

const _inv = new THREE.Matrix4();
const _mm = new THREE.Matrix4();

/**
 * A board of the catalogue as a few merged meshes (its static look): the
 * painted / metal parts and the lit parts in vertex colours, the textured ones
 * (pattern, logo) with their own material.
 */
function bakeBoard(bm: BoardMesh, lit: THREE.Material, glow: THREE.Material): { group: THREE.Group; glowMesh: THREE.Mesh | null } {
  const group = new THREE.Group();
  bm.group.updateMatrixWorld(true);
  _inv.copy(bm.group.matrixWorld).invert();
  const litParts = new ColorParts(), glowParts = new ColorParts();
  const textured = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const visible = (o: THREE.Object3D) => {
    for (let p: THREE.Object3D | null = o; p && p !== bm.group; p = p.parent) if (!p.visible) return false;
    return true;
  };
  bm.group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || mesh.name === 'halo' || !visible(mesh)) return;
    const mat = mesh.material as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial;
    if (Array.isArray(mat)) return;
    const g = mesh.geometry.clone().applyMatrix4(_mm.multiplyMatrices(_inv, mesh.matrixWorld));
    if (mat.map) {
      let l = textured.get(mat);
      if (!l) textured.set(mat, (l = []));
      l.push(g);
    } else if ((mat as THREE.MeshBasicMaterial).isMeshBasicMaterial) glowParts.add(g, mat.color);
    else litParts.add(g, mat.color);
  });
  const litMesh = litParts.mesh(lit);
  if (litMesh) group.add(litMesh);
  const glowMesh = glowParts.mesh(glow);
  if (glowMesh) group.add(glowMesh);
  for (const [mat, list] of textured) {
    const parts = list.map((g) => ({ g, c: new THREE.Color(1, 1, 1) }));
    const m = new THREE.Mesh(mergeColored(parts), mat);
    m.renderOrder = 2;
    group.add(m);
  }
  return { group, glowMesh };
}

function labelCanvas(l: StoreLabel, rarity: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 150;
  const g = c.getContext('2d')!;
  const col = RARITY_INFO[(rarity || 'commun') as HoverboardRarity]?.color || '#94a3b8';
  g.fillStyle = 'rgba(6,10,20,0.9)';
  g.beginPath();
  if (typeof g.roundRect === 'function') g.roundRect(4, 4, 312, 142, 18);
  else g.rect(4, 4, 312, 142);
  g.fill();
  g.strokeStyle = col;
  g.lineWidth = 5;
  g.stroke();
  g.fillStyle = col;
  g.fillRect(4, 22, 10, 106);
  drawTenzaLogo(g, 236, 14, 70, 70 / 1.69, { blur: 4, thin: true });
  g.fillStyle = '#ffffff';
  g.font = 'bold 26px sans-serif';
  g.textBaseline = 'alphabetic';
  g.fillText(l.name.replace(/^Tenza |^TENZA /, ''), 28, 48, 205);
  g.fillStyle = l.owned ? '#6ee7b7' : '#fde68a';
  g.font = 'bold 40px sans-serif';
  g.fillText(l.owned ? '✓' : l.price, 28, 104, 270);
  g.fillStyle = col;
  g.font = 'bold 17px sans-serif';
  g.fillText((rarity || '').replace('_', ' ').toUpperCase(), 28, 132, 270);
  return c;
}

/** The giant screen: gradients, boards gliding by, the logo, a headline. */
function drawScreen(g: CanvasRenderingContext2D, logo: HTMLCanvasElement, t: number, w: number, h: number) {
  const hue = (t * 12) % 360;
  const bg = g.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, `hsl(${hue}, 70%, 12%)`);
  bg.addColorStop(1, `hsl(${(hue + 60) % 360}, 80%, 22%)`);
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  // light beams
  g.globalAlpha = 0.25;
  for (let i = 0; i < 5; i++) {
    const x = ((t * 60 + i * 140) % (w + 200)) - 100;
    const gr = g.createLinearGradient(x - 40, 0, x + 40, 0);
    gr.addColorStop(0, 'rgba(34,211,238,0)');
    gr.addColorStop(0.5, 'rgba(34,211,238,0.9)');
    gr.addColorStop(1, 'rgba(34,211,238,0)');
    g.fillStyle = gr;
    g.fillRect(x - 40, 0, 80, h);
  }
  g.globalAlpha = 1;
  // boards gliding (silhouettes with their LED line)
  for (let i = 0; i < 3; i++) {
    const x = ((t * (40 + i * 18) + i * 210) % (w + 260)) - 130;
    const y = h * (0.62 + i * 0.1) + Math.sin(t * 2 + i) * 6;
    g.fillStyle = '#0b1220';
    g.beginPath();
    if (typeof g.roundRect === 'function') g.roundRect(x - 80, y - 9, 160, 18, 9);
    else g.rect(x - 80, y - 9, 160, 18);
    g.fill();
    g.fillStyle = `hsl(${(hue + i * 90) % 360}, 90%, 60%)`;
    g.fillRect(x - 76, y + 7, 152, 3);
  }
  const lw = w * 0.42;
  g.drawImage(logo, w * 0.08, h * 0.1, lw, lw / (logo.width / logo.height));
  g.fillStyle = '#ffffff';
  g.font = `bold ${Math.round(h * 0.11)}px sans-serif`;
  const lines = ['TENZA STORE', 'VOLT-X · RIDE-X', 'ESSAI GRATUIT · TEST RIDE'];
  g.fillText(lines[Math.floor(t / 4) % lines.length], w * 0.55, h * 0.3, w * 0.42);
  g.font = `${Math.round(h * 0.07)}px sans-serif`;
  g.fillStyle = 'rgba(255,255,255,0.75)';
  g.fillText('Hoverboards · Atelier · Recharge', w * 0.55, h * 0.42, w * 0.42);
}

export interface InteriorQuality {
  /** Point lights inside (not in light / mobile quality). */
  lights: boolean;
  /** How many customers walk between the tables. */
  customers: number;
  shadows: boolean;
}

export class StoreInterior {
  readonly group = new THREE.Group();
  store: TenzaStoreDef | null = null;
  private built = false;
  private disposables: { dispose(): void }[] = [];
  private displays: Display[] = [];
  private byBoard = new Map<number, Display>();
  private litMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.65, roughness: 0.32 });
  private glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  private glowBright = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, color: new THREE.Color(1.8, 1.8, 1.8) });
  private halo: THREE.Sprite;
  private studio: BoardMesh | null = null;
  private studioHolder = new THREE.Group();
  private studioKey = '';
  private studioLed = new THREE.Color();
  private screenTex: THREE.CanvasTexture | null = null;
  private screenCtx: CanvasRenderingContext2D | null = null;
  private screenLogo: HTMLCanvasElement | null = null;
  private screenAt = 0;
  private lights: THREE.PointLight[] = [];
  private people: PeopleRenderer | null = null;
  private peopleAsked = false;
  private pose = new BodyPose();
  private walkers: Walker[] = [];
  private staff: { x: number; z: number; h: number; look: Look }[] = [];
  private loopLen = 0;
  private selected: number | null = null;
  private labelKey = '';
  private liveTick = 0;
  private time = 0;

  constructor(parent: THREE.Object3D, private logoTex: THREE.Texture, private q: InteriorQuality) {
    this.group.name = 'store-interior';
    this.group.visible = false;
    parent.add(this.group);
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: getGlowTexture(), color: 0x7dd3fc, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.halo.visible = false;
    this.halo.scale.set(2.4, 2.4, 1);
  }

  get isBuilt() {
    return this.built;
  }

  /** Puts the inside in a store (built the first time), or hides it (null). */
  setStore(st: TenzaStoreDef | null) {
    this.store = st;
    if (!st) {
      this.group.visible = false;
      return;
    }
    if (!this.built) this.build();
    this.group.position.set(st.x, SIDEWALK_HEIGHT, st.z);
    this.group.rotation.y = storeYaw(st);
    this.group.updateMatrixWorld(true);
    this.group.visible = true;
  }

  /** World position of a board on display (for the presentation camera). */
  boardWorld(boardId: number, out: THREE.Vector3): THREE.Vector3 | null {
    const d = this.byBoard.get(boardId);
    if (!d || !this.store) return null;
    return d.group.getWorldPosition(out);
  }

  /** World position of the studio's turntable board. */
  studioWorld(out: THREE.Vector3): THREE.Vector3 | null {
    if (!this.store || !this.built) return null;
    return this.studioHolder.getWorldPosition(out);
  }

  /** The board on the sheet lifts and lights up. */
  select(boardId: number | null) {
    if (this.selected === boardId) return;
    const prev = this.selected !== null ? this.byBoard.get(this.selected) : undefined;
    if (prev?.glow) prev.glow.material = this.glowMat;
    this.selected = boardId;
    const d = boardId !== null ? this.byBoard.get(boardId) : undefined;
    if (d?.glow) d.glow.material = this.glowBright;
  }

  /** A board was just bought here: it goes down into its table, then another comes back up. */
  bought(boardId: number) {
    const d = this.byBoard.get(boardId);
    if (d) {
      d.gone = 0.001;
      d.goneT = 0;
    }
  }

  /** The price tags (redrawn only when they change). */
  setLabels(labels: StoreLabel[]) {
    const key = labels.map((l) => `${l.id}:${l.price}:${l.owned ? 1 : 0}`).join('|');
    if (key === this.labelKey || !this.built) return;
    this.labelKey = key;
    for (const l of labels) {
      const d = this.byBoard.get(l.id);
      if (!d) continue;
      d.labelTex.image = labelCanvas(l, getHoverboard(l.id).rarity || 'commun');
      d.labelTex.needsUpdate = true;
    }
  }

  /** The studio's turntable shows this board with this customisation (null: the default look). */
  setStudio(boardId: number, custom: HoverboardCustomization | null | undefined) {
    if (!this.built) return;
    const key = `${boardId}|${JSON.stringify(custom ?? null)}`;
    if (key === this.studioKey && this.studio) return;
    this.studioKey = key;
    if (!this.studio) {
      this.studio = new BoardMesh(false);
      this.studio.ledLight.visible = false;
      this.studioHolder.add(this.studio.group);
    }
    this.studioLook = boardLook(boardId, custom);
    this.studioId = boardId;
  }
  private studioLook: ReturnType<typeof boardLook> | null = null;
  private studioId = 0;

  private build() {
    this.built = true;
    const g = this.group;
    const lit = new ColorParts(), glow = new ColorParts();
    const logoMat = new THREE.MeshBasicMaterial({ map: this.logoTex, transparent: true, depthWrite: false, toneMapped: false });
    this.disposables.push(logoMat);
    const logos: THREE.BufferGeometry[] = [];
    const logoQuad = (w: number, x: number, y: number, z: number, ry = 0) => {
      const q = new THREE.PlaneGeometry(w, logoH(w));
      if (ry) q.rotateY(ry);
      logos.push(q.translate(x, y, z));
    };
    const WOOD = 0xd9b98c, WHITE = 0xf4f5f7, DARK = 0x1e293b, CYAN = 0x22d3ee, FABRIC = 0x1f3b4d;

    // --- Tables: light wood top, white pedestals, a lit edge, the logo at both ends ------------
    for (const t of TABLES) {
      lit.box(WOOD, t.w, 0.06, t.d, t.x, TABLE_H - 0.03, t.z);
      for (const f of [-1, 1]) lit.box(WHITE, t.w * 0.7, TABLE_H - 0.06, 1.3, t.x, (TABLE_H - 0.06) / 2, t.z + f * t.d * 0.3);
      glow.box(CYAN, t.w + 0.02, 0.02, t.d + 0.02, t.x, TABLE_H - 0.07, t.z);
      for (const f of [-1, 1]) {
        lit.box(0x0b1220, 0.62, 0.42, 0.03, t.x, TABLE_H + 0.21, t.z + f * (t.d / 2 - 0.08));
        logoQuad(0.58, t.x, TABLE_H + 0.21, t.z + f * (t.d / 2 - 0.06), f > 0 ? 0 : Math.PI);
      }
    }

    // --- Displays: sockets / showcases, the real boards, their price tags ---------------------
    const ringOf = (id: number) => RARITY_INFO[(getHoverboard(id).rarity || 'commun') as HoverboardRarity]?.color || '#94a3b8';
    const spotMat = new THREE.MeshBasicMaterial({ color: 0xfff7d6, transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
    this.disposables.push(spotMat);
    const cones: THREE.BufferGeometry[] = [];
    for (const slot of DISPLAY_SLOTS) {
      const col = ringOf(slot.boardId);
      if (slot.kind === 'table') {
        lit.cyl(WHITE, 0.34, 0.36, 0.05, slot.x, TABLE_H + 0.025, slot.z);
        glow.torus(col, 0.35, 0.018, slot.x, TABLE_H + 0.05, slot.z);
      } else {
        lit.cyl(WHITE, PLINTH_R, PLINTH_R * 1.05, PLINTH_H, slot.x, PLINTH_H / 2, slot.z, 28);
        glow.torus(col, PLINTH_R, 0.03, slot.x, PLINTH_H + 0.01, slot.z);
        glow.torus(col, PLINTH_R * 1.05, 0.02, slot.x, 0.04, slot.z);
        lit.cyl(DARK, 0.18, 0.25, 0.3, slot.x, CEILING_Y - 0.15, slot.z, 12);
        cones.push(new THREE.CylinderGeometry(0.2, PLINTH_R * 1.1, CEILING_Y - PLINTH_H - 0.3, 20, 1, true).translate(slot.x, PLINTH_H + (CEILING_Y - PLINTH_H - 0.3) / 2, slot.z));
      }
      const bm = new BoardMesh(false);
      bm.ledLight.visible = false;
      const look = boardLook(slot.boardId, null);
      bm.update({
        time: 0, dt: 0, boardId: slot.boardId, ...look, ledColor: new THREE.Color(look.led), lowBattery: false, powered: true, mounted: false, ragdoll: false,
        speed: 0, speedRatio: 0, overdrive: false, headlightOn: false, groundOffset: 0.3, yawRate: 0,
      });
      const holder = new THREE.Group();
      holder.position.set(slot.x, slot.y, slot.z);
      holder.rotation.y = slot.yaw;
      holder.scale.setScalar(slot.scale);
      // (the VOLT-X, the RIDE-X and the HOVERBOARD-X: their own models, read when first shown)
      const live = slot.boardId === 14 || slot.boardId === 15 || slot.boardId === HOVERBOARD_X_ID || slot.boardId === ESKATE_ID || slot.boardId === NY_ID || slot.boardId === NOEL_ID;
      let glowMesh: THREE.Mesh | null = null;
      if (live) {
        // (the VOLT-X and the RIDE-X: their own models, read when first shown)
        bm.group.getObjectByName('halo')!.visible = false;
        holder.add(bm.group);
      } else {
        const baked = bakeBoard(bm, this.litMat, this.glowMat);
        glowMesh = baked.glowMesh;
        holder.add(baked.group);
        this.disposables.push({ dispose: () => baked.group.traverse((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.dispose()) });
      }
      g.add(holder);
      const labelTex = new THREE.CanvasTexture(document.createElement('canvas'));
      labelTex.colorSpace = THREE.SRGBColorSpace;
      const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex, transparent: true, toneMapped: false }));
      label.scale.set(0.78, 0.37, 1);
      label.position.set(slot.x, slot.y + (slot.kind === 'table' ? 0.72 : 1.1), slot.z);
      g.add(label);
      this.disposables.push(labelTex, label.material);
      const d: Display = { slot, group: holder, bm, live, glow: glowMesh, label, labelTex, phase: slot.x * 1.7 + slot.z, gone: 0, goneT: 0 };
      this.displays.push(d);
      this.byBoard.set(slot.boardId, d);
    }
    if (cones.length) {
      const m = new THREE.Mesh(mergeColored(cones.map((c) => ({ g: c, c: new THREE.Color(1, 1, 1) }))), spotMat);
      m.renderOrder = 5;
      g.add(m);
    }
    g.add(this.halo);

    // --- Wall of accessories and chargers (left wall) ------------------------------------------
    const wx = -IN_X + 0.08;
    lit.box(WOOD, 0.08, 2.6, CHARGER_WALL.z1 - ACCESSORY_WALL.z0, wx, 1.3, (CHARGER_WALL.z1 + ACCESSORY_WALL.z0) / 2);
    for (const y of [0.85, 1.45, 2.05]) lit.box(WHITE, 0.55, 0.04, CHARGER_WALL.z1 - ACCESSORY_WALL.z0 - 0.2, wx + 0.3, y, (CHARGER_WALL.z1 + ACCESSORY_WALL.z0) / 2);
    glow.box(CYAN, 0.02, 0.03, CHARGER_WALL.z1 - ACCESSORY_WALL.z0, wx + 0.58, 2.62, (CHARGER_WALL.z1 + ACCESSORY_WALL.z0) / 2);
    logoQuad(1.6, wx + 0.06, 2.95, (ACCESSORY_WALL.z0 + ACCESSORY_WALL.z1) / 2, Math.PI / 2);
    logoQuad(1.3, wx + 0.06, 2.95, (CHARGER_WALL.z0 + CHARGER_WALL.z1) / 2, Math.PI / 2);
    const accColors = [0x22d3ee, 0xf472b6, 0xfacc15, 0xa78bfa, 0x34d399, 0xfb923c, 0x60a5fa];
    ACCESSORY_MODELS.forEach((a, i) => {
      // six per shelf
      const z = ACCESSORY_WALL.z0 + 0.5 + (i % 6) * ((ACCESSORY_WALL.z1 - ACCESSORY_WALL.z0 - 1) / 5);
      const y = [1.47, 2.07, 0.87][Math.floor(i / 6)] ?? 0.87;
      const x = wx + 0.32, c = accColors[i % accColors.length];
      if (a.category === 'visor') {
        // a wrap-around visor on its stand: the lens in the rarity's colour, the frame dark
        const lens = a.rarity === 'legendaire' ? 0xc084fc : a.rarity === 'rare' ? 0x22d3ee : 0x0e7490;
        lit.box(DARK, 0.06, 0.12, 0.05, x, y + 0.06, z);
        lit.add(new THREE.CylinderGeometry(0.1, 0.1, 0.05, 16, 1, true, -Math.PI * 0.42, Math.PI * 0.84).rotateY(Math.PI / 2).translate(x - 0.04, y + 0.16, z), DARK);
        glow.box(lens, 0.012, 0.04, 0.2, x + 0.065, y + 0.16, z);
      } else if (a.category === 'gloves') {
        // a pair of gloves standing on a base: the plate on the back of the hand in the rarity's colour
        const plate = a.rarity === 'legendaire' ? 0xe8b84a : a.rarity === 'rare' ? 0x00e5ff : 0x8a9099;
        lit.box(DARK, 0.12, 0.03, 0.32, x, y + 0.015, z);
        for (const dz of [-0.075, 0.075]) {
          lit.box(0x111318, 0.035, 0.19, 0.1, x, y + 0.125, z + dz);
          glow.box(plate, 0.01, 0.05, 0.05, x + 0.022, y + 0.15, z + dz);
          glow.box(0x00e5ff, 0.04, 0.006, 0.104, x, y + 0.075, z + dz);
        }
      } else if (a.category === 'helmet') {
        lit.add(new THREE.SphereGeometry(0.17, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2).translate(x, y, z), c);
        glow.box(CYAN, 0.02, 0.06, 0.24, x + 0.15, y + 0.06, z);
      } else if (a.category === 'goggles') {
        for (const dz of [-0.07, 0.07]) {
          const t = new THREE.TorusGeometry(0.055, 0.015, 6, 16).rotateY(Math.PI / 2).translate(x, y + 0.07, z + dz);
          lit.add(t, DARK);
        }
        glow.box(c, 0.01, 0.07, 0.26, x + 0.01, y + 0.07, z);
      } else if (a.category === 'phone') {
        // a phone standing in its case, the cyan "≡" on its back
        lit.box(0x1f242b, 0.04, 0.3, 0.16, x, y + 0.15, z, 0.25);
        glow.box(CYAN, 0.01, 0.02, 0.06, x + 0.025, y + 0.17, z);
      } else if (a.category === 'backpack' && a.rarity) {
        // the TENZA backpack: dark ripstop, its shield in the rarity's look, the zip's neon, the straps
        const shield = a.rarity === 'legendaire' ? 0xe8b84a : a.rarity === 'rare' ? 0x15171b : 0xc9ced6;
        const neon = a.rarity === 'legendaire' ? 0xc084fc : 0x00e5ff;
        lit.box(0x15171c, 0.13, 0.43, 0.29, x, y + 0.215, z, 0.3);
        lit.box(shield, 0.012, 0.26, 0.21, x + 0.07, y + 0.27, z);
        if (a.rarity !== 'commun') glow.box(neon, 0.006, 0.28, 0.23, x + 0.068, y + 0.27, z);
        glow.box(0x00e676, 0.004, 0.04, 0.04, x + 0.078, y + 0.27, z);
        glow.box(neon, 0.006, 0.008, 0.2, x + 0.07, y + 0.08, z);
        for (const dz of [-0.09, 0.09]) lit.box(0x23262d, 0.03, 0.36, 0.054, x - 0.08, y + 0.22, z + dz);
      } else if (a.category === 'backpack') {
        lit.box(c, 0.18, 0.36, 0.3, x, y + 0.18, z);
        glow.box(CYAN, 0.01, 0.03, 0.3, x + 0.095, y + 0.25, z);
      } else {
        for (const dz of [-0.09, 0.09]) lit.box(c, 0.3, 0.2, 0.03, x, y + 0.12, z + dz, 0.3);
        lit.box(DARK, 0.12, 0.05, 0.22, x, y + 0.03, z);
      }
    });
    CHARGER_MODELS.forEach((c, i) => {
      const z = CHARGER_WALL.z0 + 0.3 + (i % 4) * ((CHARGER_WALL.z1 - CHARGER_WALL.z0 - 0.6) / 3);
      const y = i < 4 ? 0.87 : 1.47;
      const x = wx + 0.3;
      lit.box(i >= 4 ? 0x0f172a : WHITE, 0.2, 0.26, 0.2, x, y + 0.13, z);
      glow.box(i >= 5 ? 0xf472b6 : CYAN, 0.01, 0.16, 0.03, x + 0.105, y + 0.14, z);
      void c;
    });

    // --- Charging corner (right wall): four terminals, armchairs, a low table -----------------
    for (const c of CHARGE_SPOTS) {
      lit.box(WHITE, 0.32, 1.8, 0.5, c.x, 0.9, c.z);
      glow.box(CYAN, 0.02, 0.5, 0.32, c.x - 0.17, 1.25, c.z);
      glow.box(0x34d399, 0.02, 0.9, 0.04, c.x - 0.17, 0.5, c.z + 0.2);
      lit.add(new THREE.TorusGeometry(0.16, 0.025, 6, 14, Math.PI * 1.4).rotateY(Math.PI / 2).translate(c.x - 0.18, 0.75, c.z - 0.12), DARK);
      logoQuad(0.42, c.x - 0.17, 1.62, c.z, -Math.PI / 2);
    }
    for (const z of ARMCHAIRS) {
      lit.box(FABRIC, 0.9, 0.42, 0.9, ARMCHAIR_X, 0.21, z);
      lit.box(FABRIC, 0.15, 0.6, 0.9, ARMCHAIR_X + 0.42, 0.62, z);
      for (const f of [-1, 1]) lit.box(FABRIC, 0.9, 0.25, 0.12, ARMCHAIR_X, 0.55, z + f * 0.42);
    }
    lit.cyl(WHITE, 0.35, 0.3, 0.45, ARMCHAIR_X, 0.225, (ARMCHAIRS[0] + ARMCHAIRS[1]) / 2);
    logoQuad(2.2, IN_X - 0.03, 3.1, -2.2, -Math.PI / 2);

    // --- Studio (front right): turntable with the rider's board, backdrop, ring light --------
    lit.cyl(0x0b1220, STUDIO.r, STUDIO.r, 0.22, STUDIO.x, 0.11, STUDIO.z, 40);
    glow.torus(CYAN, STUDIO.r, 0.035, STUDIO.x, 0.22, STUDIO.z);
    lit.box(WHITE, 0.08, 3.4, 4.4, IN_X - 0.06, 1.7, STUDIO.z);
    lit.box(WHITE, 4.6, 3.4, 0.08, STUDIO.x + 0.4, 1.7, IN_FRONT - 0.15);
    logoQuad(2.4, IN_X - 0.11, 2.4, STUDIO.z, -Math.PI / 2);
    lit.cyl(DARK, 0.03, 0.03, 1.8, STUDIO.x - 2.1, 0.9, STUDIO.z - 1.6, 8);
    glow.add(new THREE.TorusGeometry(0.42, 0.04, 6, 24).rotateY(Math.PI / 4).translate(STUDIO.x - 2.1, 2.0, STUDIO.z - 1.6), 0xffffff);
    this.studioHolder.position.set(STUDIO.x, 0.22 + 0.62, STUDIO.z);
    g.add(this.studioHolder);

    // --- Fitting room and mirror (front left) -------------------------------------------------
    const fx0 = -IN_X, fx1 = FITTING.x + 0.3;
    for (const f of [-1, 1]) lit.box(WHITE, fx1 - fx0, 2.4, 0.08, (fx0 + fx1) / 2, 1.2, FITTING.z + f * 1.1);
    lit.box(WHITE, fx1 - fx0, 0.08, 2.28, (fx0 + fx1) / 2, 2.4, FITTING.z);
    lit.box(0x0e7490, 0.05, 2.1, 1.5, fx1, 1.15, FITTING.z + 0.3);
    logoQuad(1.0, fx1 + 0.01, 2.62, FITTING.z, Math.PI / 2);
    const mirrorMat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.04 });
    this.disposables.push(mirrorMat);
    const mirror = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.9), mirrorMat);
    mirror.position.set(FITTING.x - 0.4, 1.2, FITTING.z - 1.15);
    mirror.rotation.y = Math.PI;
    g.add(mirror);
    lit.box(DARK, 1.0, 2.0, 0.04, FITTING.x - 0.4, 1.2, FITTING.z - 1.13);

    // --- Advisor's desk ---------------------------------------------------------------------------
    lit.box(WHITE, 0.5, 1.05, 0.9, ADVISOR.x + 0.7, 0.525, ADVISOR.z);
    lit.box(WOOD, 0.56, 0.04, 0.96, ADVISOR.x + 0.7, 1.07, ADVISOR.z);
    glow.box(CYAN, 0.24, 0.015, 0.34, ADVISOR.x + 0.66, 1.1, ADVISOR.z);
    logoQuad(0.7, ADVISOR.x + 0.96, 0.62, ADVISOR.z, Math.PI / 2);

    // --- Workshop: counter, bench with an opened board, tools, the giant screen ---------------
    lit.box(WHITE, COUNTER.w, COUNTER.h, COUNTER.d, COUNTER.x, COUNTER.h / 2, COUNTER.z);
    lit.box(WOOD, COUNTER.w + 0.1, 0.05, COUNTER.d + 0.1, COUNTER.x, COUNTER.h + 0.025, COUNTER.z);
    glow.box(CYAN, COUNTER.w, 0.03, 0.02, COUNTER.x, COUNTER.h - 0.06, COUNTER.z + COUNTER.d / 2 + 0.01);
    lit.box(0x0b1220, 2.6, 0.72, 0.03, COUNTER.x, 0.52, COUNTER.z + COUNTER.d / 2 + 0.02);
    logoQuad(1.15, COUNTER.x, 0.52, COUNTER.z + COUNTER.d / 2 + 0.04);
    for (const s of [-1, 1]) lit.box(WHITE, 0.3, COUNTER.h, COUNTER.z - IN_BACK, s * COUNTER.w / 2, COUNTER.h / 2, (COUNTER.z + IN_BACK) / 2);
    lit.box(0x334155, 6, 0.9, 0.8, 0, 0.45, IN_BACK + 0.45);
    lit.box(0x64748b, 6, 1.4, 0.04, 0, 1.7, IN_BACK + 0.03);
    for (let i = 0; i < 9; i++) lit.box(i % 3 ? 0x94a3b8 : 0xf59e0b, 0.08, 0.3 + (i % 3) * 0.1, 0.03, -2.6 + i * 0.65, 1.75, IN_BACK + 0.06);
    // the opened board on the bench, a few of its parts beside it
    const open = new BoardMesh(false);
    const look = boardLook(5, null);
    open.update({ time: 0, dt: 0, boardId: 5, ...look, ledColor: new THREE.Color(look.led), lowBattery: false, powered: false, mounted: false, ragdoll: false, speed: 0, speedRatio: 0, overdrive: false, headlightOn: false, groundOffset: 0.3, yawRate: 0 });
    const openBaked = bakeBoard(open, this.litMat, this.glowMat);
    openBaked.group.position.set(-0.6, 0.9 + 0.28, IN_BACK + 0.5);
    openBaked.group.rotation.set(0, Math.PI / 2, 0.25);
    openBaked.group.scale.setScalar(0.62);
    g.add(openBaked.group);
    this.disposables.push(open, { dispose: () => openBaked.group.traverse((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.dispose()) });
    glow.box(0x34d399, 0.3, 0.08, 0.2, 1.5, 0.94, IN_BACK + 0.45);
    lit.box(0x0f172a, 0.4, 0.12, 0.3, 2.1, 0.96, IN_BACK + 0.4);
    glow.torus(CYAN, 0.12, 0.03, 1.0, 0.93, IN_BACK + 0.5);
    // giant screen over the counter
    lit.box(0x0b1220, 11.4, 3.8, 0.15, 0, 5.0, IN_BACK + 0.08);
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 176;
      this.screenCtx = c.getContext('2d');
      this.screenLogo = tenzaLogoCanvas(256, { blur: 6 });
      this.screenTex = new THREE.CanvasTexture(c);
      this.screenTex.colorSpace = THREE.SRGBColorSpace;
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(11, 3.4), new THREE.MeshBasicMaterial({ map: this.screenTex, toneMapped: false }));
      screen.position.set(0, 5.0, IN_BACK + 0.17);
      g.add(screen);
      this.disposables.push(this.screenTex, screen.geometry, screen.material as THREE.Material);
    }

    // --- Merge -------------------------------------------------------------------------------
    const litMesh = lit.mesh(this.litMat);
    if (litMesh) {
      litMesh.receiveShadow = this.q.shadows;
      g.add(litMesh);
      this.disposables.push(litMesh.geometry);
    }
    const glowMesh = glow.mesh(this.glowMat);
    if (glowMesh) {
      g.add(glowMesh);
      this.disposables.push(glowMesh.geometry);
    }
    if (logos.length) {
      const lm = new THREE.Mesh(mergeColored(logos.map((l) => ({ g: l, c: new THREE.Color(1, 1, 1) }))), logoMat);
      lm.renderOrder = 4;
      g.add(lm);
      this.disposables.push(lm.geometry);
    }

    // --- Soft light inside (no shadows), not in the light qualities ---------------------------
    if (this.q.lights) {
      for (const x of [-5.5, 5.5]) {
        const l = new THREE.PointLight(0xfff4e6, 0, 20, 1.6);
        l.position.set(x, 5.8, -3.5);
        g.add(l);
        this.lights.push(l);
      }
    }

    // --- People: the advisor, two technicians, customers --------------------------------------
    const lk = (skin: number, shirt: number, pants: number, hair: number, style: Look['style'], clothes = 3, seed = (hair % 97) / 97): Look => ({
      skin: new THREE.Color(skin), shirt: new THREE.Color(shirt), pants: new THREE.Color(pants), hair: new THREE.Color(hair), sole: new THREE.Color(0xf1f5f9),
      body: style === 'bun' || style === 'long' ? 'f' : 'm', style, sleeves: 'short', pack: null, headband: null, helmet: null, bike: null,
      accent: new THREE.Color(0x67e8f9), code: styleCode({ clothes, woman: style === 'bun' || style === 'long', beard: style === 'cap', eyes: Math.floor(seed * 4), shoes: 1, seed }),
    });
    this.staff = [
      { x: ADVISOR.x, z: ADVISOR.z, h: Math.PI / 2, look: lk(0x8d5524, 0x0e7490, 0x1e293b, 0x111111, 'bun') },
      { x: -1.8, z: COUNTER.z - 1.0, h: 0, look: lk(0xe0ac69, 0x0f172a, 0x334155, 0x3b2314, 'cap') },
      { x: 1.9, z: COUNTER.z - 1.0, h: 0, look: lk(0xc68642, 0x0f172a, 0x334155, 0x0b0b0b, 'short') },
    ];
    const shirts = [0xf97316, 0x22c55e, 0xe11d48, 0x6366f1, 0xfacc15, 0x14b8a6];
    const skins = [0xf1c27d, 0x8d5524, 0xe0ac69, 0xc68642, 0xffdbac, 0x5c3a21];
    const styles: Look['style'][] = ['short', 'long', 'afro', 'bun', 'cap', 'short'];
    let len = 0;
    for (let i = 1; i < LOOP.length; i++) len += Math.hypot(LOOP[i][0] - LOOP[i - 1][0], LOOP[i][1] - LOOP[i - 1][1]);
    this.loopLen = len;
    for (let i = 0; i < this.q.customers; i++) {
      this.walkers.push({ look: lk(skins[i % 6], shirts[i % 6], 0x1f2937 + i * 0x050505, 0x2b1b0e, styles[i % 6], [0, 2, 3, 5, 4, 3][i % 6], (i * 0.29 + 0.1) % 0.95), s: (len / Math.max(1, this.q.customers)) * i, speed: 0.55 + (i % 3) * 0.1, phase: i });
    }
  }

  private ensurePeople() {
    if (this.peopleAsked) return;
    this.peopleAsked = true;
    void loadCityModels().then((models) => {
      if (!models || !this.built) return;
      try {
        this.people = new PeopleRenderer(models, this.staff.length + this.walkers.length, this.q.shadows);
        this.group.add(this.people.group);
      } catch (e) {
        console.warn('[TENZA] store people not drawn', e);
      }
    });
  }

  /** Point on the customers' loop at distance s (and the heading there). */
  private loopAt(s: number, out: { x: number; z: number; h: number }) {
    let d = ((s % this.loopLen) + this.loopLen) % this.loopLen;
    for (let i = 1; i < LOOP.length; i++) {
      const [x0, z0] = LOOP[i - 1], [x1, z1] = LOOP[i];
      const l = Math.hypot(x1 - x0, z1 - z0);
      if (d <= l) {
        const k = d / l;
        out.x = x0 + (x1 - x0) * k;
        out.z = z0 + (z1 - z0) * k;
        out.h = Math.atan2(x1 - x0, z1 - z0);
        return;
      }
      d -= l;
    }
    out.x = LOOP[0][0];
    out.z = LOOP[0][1];
    out.h = 0;
  }

  private at = { x: 0, z: 0, h: 0 };
  private root = new THREE.Matrix4();
  private rq = new THREE.Quaternion();
  private rp = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);
  private one = new THREE.Vector3(1, 1, 1);

  update(dt: number, night: number) {
    if (!this.built || !this.store || !this.group.visible) return;
    this.time += dt;
    const t = this.time;
    // boards floating, showcases turning, the selected one lifted, a bought one going down
    for (const d of this.displays) {
      const sel = this.selected === d.slot.boardId;
      let y = d.slot.y + Math.sin(t * 1.4 + d.phase) * 0.03 + (sel ? 0.22 : 0);
      let s = d.slot.scale;
      if (d.gone > 0) {
        d.goneT += dt;
        const k = d.goneT < 0.9 ? d.goneT / 0.9 : d.goneT < 7 ? 1 : Math.max(0, 1 - (d.goneT - 7) / 0.9);
        if (d.goneT > 7.9) d.gone = 0;
        y -= k * 0.6;
        s *= 1 - k * 0.7;
      }
      d.group.position.y = y;
      d.group.scale.setScalar(Math.max(0.001, s));
      if (d.slot.kind === 'showcase') d.group.rotation.y = d.slot.yaw + t * 0.3;
      d.label.visible = d.gone === 0;
    }
    const sd = this.selected !== null ? this.byBoard.get(this.selected) : undefined;
    this.halo.visible = Boolean(sd);
    if (sd) {
      this.halo.position.set(sd.slot.x, sd.slot.y - 0.15, sd.slot.z);
      (this.halo.material as THREE.SpriteMaterial).opacity = 0.65 + Math.sin(t * 5) * 0.2;
    }
    // the VOLT-X / RIDE-X models (read once shown), ten times a second
    this.liveTick += dt;
    if (this.liveTick > 0.1) {
      this.liveTick = 0;
      for (const d of this.displays) {
        if (!d.live) continue;
        const look = boardLook(d.slot.boardId, null);
        d.bm.update({
          time: t, dt: 0.1, boardId: d.slot.boardId, ...look, ledColor: this.studioLed.set(look.led), lowBattery: false, powered: true, mounted: false, ragdoll: false,
          speed: 1, speedRatio: 0, overdrive: false, headlightOn: false, groundOffset: 0.3, yawRate: 0, battery: 1,
        });
        d.bm.group.getObjectByName('halo')!.visible = false;
      }
    }
    // the studio's board turning on its turntable
    if (this.studio && this.studioLook) {
      this.studioHolder.rotation.y = t * 0.45;
      this.studio.update({
        time: t, dt, boardId: this.studioId, ...this.studioLook, ledColor: this.studioLed.set(this.studioLook.led), lowBattery: false, powered: true, mounted: false,
        ragdoll: false, speed: 1, speedRatio: 0, overdrive: false, headlightOn: true, groundOffset: 0.62, yawRate: 0, battery: 1,
      });
      this.studio.group.getObjectByName('halo')!.visible = false;
    }
    // the giant screen (8 images a second)
    if (this.screenCtx && this.screenTex && this.screenLogo && t - this.screenAt > 0.125) {
      this.screenAt = t;
      drawScreen(this.screenCtx, this.screenLogo, t, 512, 176);
      this.screenTex.needsUpdate = true;
    }
    for (const l of this.lights) l.intensity = 2 + night * 10;
    // people
    this.ensurePeople();
    const p = this.people;
    if (p) {
      p.begin();
      for (const s of this.staff) {
        poseWalk(this.pose, 0, false, false, Math.sin(t * 0.4 + s.x) * 0.3);
        this.rq.setFromAxisAngle(this.up, s.h);
        p.person(this.root.compose(this.rp.set(s.x, 0, s.z), this.rq, this.one), s.look, this.pose);
      }
      for (const w of this.walkers) {
        w.s += w.speed * dt;
        this.loopAt(w.s, this.at);
        poseWalk(this.pose, w.s * WALK_PHASE_PER_M + w.phase, false, true);
        this.rq.setFromAxisAngle(this.up, this.at.h);
        p.person(this.root.compose(this.rp.set(this.at.x, 0, this.at.z), this.rq, this.one), w.look, this.pose);
      }
      p.end();
    }
  }

  /** Frees everything (far from every store). */
  dispose() {
    for (const d of this.displays) d.bm.dispose();
    this.studio?.dispose();
    for (const o of this.disposables) o.dispose();
    if (this.people) {
      this.group.remove(this.people.group);
      this.people.group.traverse((o) => (o as THREE.Mesh).isMesh && (o as THREE.InstancedMesh).dispose?.());
    }
    for (const l of this.lights) l.dispose();
    this.group.clear();
    this.group.removeFromParent();
    this.litMat.dispose();
    this.glowMat.dispose();
    this.glowBright.dispose();
    (this.halo.material as THREE.Material).dispose();
    this.displays = [];
    this.byBoard.clear();
    this.built = false;
  }
}
