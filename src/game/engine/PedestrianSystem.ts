// Ambient NPCs (pedestrians, joggers, cyclists, hoverboarders) + the five
// story NPCs you can talk to.
// Ambient NPCs are generated around the player and recycled when far away;
// walkers follow the sidewalk ring of each block and cross at crosswalks
// when the lights allow it. Riders ride hoverboard models from the shop
// (deck colour, LED colour, hover height, speed from the model): they use the
// two-way hover lanes (with the traffic next to the kerb, or the other way on
// the other half), and some of those on a board of 35 km/h or more ride on
// the road with the cars. Riders obey the rules of the road: red lights,
// full stop at STOP signs, following distance, pedestrians crossing, and at
// the junctions they go straight on or turn (a left turn gives way to the
// traffic coming the other way, see RiderNav). Hoverboarders ride either on
// the Pro autopilot (steady, exact lane) or by themselves: those wobble a bit
// and now and then fall off, lie down a moment and ride on.
// Rendering: the designer's characters (tenza_city.blend, see PeopleModels),
// articulated and posed every frame (walking, jogging, pedalling the bike of
// the .blend, riding a board of the game), each with their own looks (skin,
// clothes, hair, backpack, headband, bike helmet), all instanced (~30 draw
// calls); simple shapes stand in until the models are read. The story NPCs
// are the .blend's too, on a board of the game, their marker above them.
// Online (shared world): the game hosting the world runs the NPCs around every
// player of the world (they step aside for all of them) and exports them; the
// other games show those NPCs (smoothed) instead of their own.
import * as THREE from 'three';
import { BLOCK_SIZE, CITY_HALF, HW_INNER, HW_LANE_OFFSETS, LANE_OUTER_CENTER, ROAD_HALF, SIDEWALK_HEIGHT, blockCenterOf, getDistrict } from '../../data/world';
import { HIGHWAY_LOOP_LENGTH, getHighwayPointAtS, getHighwayS } from '../../utils/navigation';
import { RAMP_GAP_S, rampDownRoute, rampFromJunction, rampJunction, rampNear, rampUpRoute } from './RoutePlanner';
import { advanceRun, runDistTo, runLeft, runPose, startRun, type PathRun } from './PathRun';
import { HOVERBOARD_MODELS } from '../../data/hoverboards';
import { NPCS_LIST, NPCData } from '../../data/npcs';
import { getSignal, hasSignal, hasStopSign, signalTimeLeft } from '../world/signals';
import { getBoardBodyStyle } from './PlayerModel';
import { boardLogoGeometry, boardLogoMaterial } from './BoardLogo';
import { mergeParts } from '../world/geometry';
import { createLabelTexture } from '../world/textures';
import type { HoverboardPhysics } from './HoverboardPhysics';
import { lanePos, leftTurnClear, nextJunction, turnOptions, turnPath, turnPoint, type TurnKind, type TurnPath } from './RiderNav';
import { MAX_SHARED_PEDS, PED_FIELDS } from '../../multiplayer/protocol';
import { loadCityModels, type CityModels } from './CityModels';
import {
  BIKE_WHEEL_RADIUS, BOARD_TOP, BodyPose, CRANK_PER_M, JOG_PHASE_PER_M, PeopleRenderer, WALK_PHASE_PER_M, boardGeometries, poseCycle, poseFall,
  poseRide, poseWalk, rootMatrix, type HairStyle, type Look,
} from './PeopleModels';
import { RecordBuffer, encodeHeading, fitRecords } from '../../multiplayer/worldSync';

type Kind = 'walker' | 'jogger' | 'cyclist' | 'hoverboarder';
const KINDS: Kind[] = ['walker', 'jogger', 'cyclist', 'hoverboarder'];
const PALETTE = [0xef4444, 0x3b82f6, 0x22c55e, 0xf59e0b, 0xa855f7, 0xe5e7eb, 0x0ea5e9, 0xf472b6, 0x78716c, 0x14b8a6];
// Shared record: id, kind, x (dm), y (cm), z (dm), heading (mrad), speed (dm/s), colour,
// board, flags (1 riding by themselves, 2 crossing, 4 on the road), stumble / its length (ds)
const P_LAYOUT = { fields: PED_FIELDS, lerp: [2, 3, 4, 6], heading: 5, x: 2, z: 4, speed: 6 };
const RING = 15.4; // sidewalk path, distance from block centre
const MAX = 80;
// Lanes of the riders (distance right of the direction of travel)
const HOVER_WITH = 11.2; // hover lane, half next to the kerb (with the traffic)
const HOVER_AGAINST = -9.95; // hover lane on the left of the road, the other half (two-way lane)
const FALL_TIME = 3.6; // s on the ground after a fall (getting up included)
/** A horn is understood by the people this close (m), and they react this long (s). */
export const PEOPLE_HEAR_RANGE = 10;
const HEARD_TIME = 2.5;
/** Boards this fast (km/h) or more may ride the highway, and how many such riders around a player near it. */
export const HIGHWAY_BOARD_KMH = 75;
const HW_RIDERS = 4;
/** Share of the fast riders going up a ramp at a ramp junction / leaving the inner carriageway at an exit. */
const RIDER_RAMP_UP = 0.45;
const RIDER_EXIT = 0.35;
/** Riders on or heading to one ramp at a time; their speed up it (m/s). */
const RAMP_RIDERS = 2;
const RIDER_RAMP_SPEED = 19.4;
/** Room kept for them (and the riders on the ring) when the city is full of people. */
const FAST_RESERVE = 6;
const topKmh = (p: { boardId: number }) => HOVERBOARD_MODELS.find((b) => b.id === p.boardId)?.maxSpeedKmh ?? 0;
const TURN_SPEED = { right: 3.6, left: 5.5 }; // m/s through the junction
/**
 * Shop boards ridden by NPCs, the cheap ones far more often (drawn as the game's
 * classic deck: not the Hoverboard-X line, which has its own model).
 */
const BOARD_WEIGHTS = HOVERBOARD_MODELS.map((b) => (b.category === 'x' ? 0 : b.isUltimate ? 0.25 : 10 / (1 + b.id * 0.9)));
const BOARD_WEIGHT_SUM = BOARD_WEIGHTS.reduce((a, b) => a + b, 0);
function pickBoard(): number {
  let r = Math.random() * BOARD_WEIGHT_SUM;
  for (let i = 0; i < BOARD_WEIGHTS.length; i++) {
    r -= BOARD_WEIGHTS[i];
    if (r <= 0) return HOVERBOARD_MODELS[i].id;
  }
  return 0;
}
export interface MovingThing { x: number; z: number; heading: number; speed: number }
/** The player as seen by the NPCs (heading / speed when riding). */
interface Player { x: number; z: number; heading?: number; speed?: number }

interface Ped {
  /** Stable id (shared world), colour of the clothes (PALETTE). */
  id: number;
  colorIdx: number;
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
  // riders: shop board, lane (right of travel), cruising / current speed, STOP sign
  boardId: number;
  laneOff: number;
  onRoad: boolean;
  cruise: number;
  v: number;
  stopDone: string;
  stopWait: number;
  /** Hoverboarders: Pro autopilot (steady) or riding by themselves (wobble, can fall). */
  pilot: 'auto' | 'manual';
  /** Way out of the next junction (planKey), its curve, the curve being ridden (tu: 0 … 1). */
  plan: TurnKind;
  planKey: string;
  planPath: TurnPath | null;
  turn: TurnPath | null;
  tu: number;
  /** Length of the current stumble / fall (the pose is drawn from it). */
  stumbleMax: number;
  seed: number;
  /** Junction where a left turn already had to wait (tests). */
  yieldKey: string;
  deck: THREE.Color;
  led: THREE.Color;
  hover: number;
  /** Shown from the host's game: a stumble caused here (bumped into), seconds left. */
  localStumble?: number;
  /** How they look (from their id: the same in every game of a shared world). */
  look?: Look;
  /** Hoverboarders on a board of 75 km/h or more: on the ring (s, signed lane offset, direction), on a ramp, or going for one. */
  hw?: { hs: number; hLane: number; hDir: 1 | -1; exitSeen?: number; exitPlan?: number };
  ramp?: { k: number; up: boolean; run: PathRun; merge: number; curveEnd: number };
  rampPlan?: number;
  /** Heard a horn: seconds left, where it came from; riders: how far they moved over to let it pass. */
  heard?: number;
  heardX?: number;
  heardZ?: number;
  yieldOff?: number;
}

const PERIM = RING * 8;
/** p.phase grows by 3.2 per metre travelled. */
const PHASE_PER_M = 3.2;

// Looks of the passers-by (the palette of city_npcs.py), drawn from their id
const SKINS = [0xc68642, 0x8d5524, 0xf1c27d, 0xffdbac, 0xe0ac69];
const HAIR_COLORS = [0x1b120c, 0x120b08, 0x2b1b12, 0x6b4423, 0x111827, 0x8a5a2b, 0xc8a165];
const PANTS = [0x1f2937, 0x111827, 0x1e3a5f, 0x374151, 0x3f3f46];
const HAIR_OF: Record<Kind, HairStyle[]> = {
  walker: ['short', 'short', 'bun', 'long', 'afro', 'cap'],
  jogger: ['afro', 'short', 'bun'],
  cyclist: ['short'],
  hoverboarder: ['cap', 'cap', 'short', 'afro', 'long'],
};
function hash01(id: number, k: number): number {
  let h = Math.imul(id ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(k + 1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}
function lookOf(p: Ped): Look {
  const r = (k: number) => hash01(p.id, k);
  const pick = <T>(list: readonly T[], k: number) => list[Math.min(list.length - 1, Math.floor(r(k) * list.length))];
  const shirt = new THREE.Color(PALETTE[p.colorIdx] ?? PALETTE[0]);
  return {
    skin: new THREE.Color(pick(SKINS, 0)),
    shirt,
    pants: new THREE.Color(pick(PANTS, 1)),
    hair: new THREE.Color(pick(HAIR_COLORS, 2)),
    // joggers: soles in the colour of their shirt, as in the .blend
    sole: p.kind === 'jogger' ? shirt.clone() : new THREE.Color(0xf8fafc),
    style: pick(HAIR_OF[p.kind], 3),
    sleeves: p.kind === 'jogger' || (p.kind === 'walker' && r(4) < 0.3) ? 'short' : 'long',
    pack: p.kind !== 'jogger' && r(5) < (p.kind === 'walker' ? 0.3 : 0.12),
    headband: p.kind === 'jogger' && r(6) < 0.7,
    helmet: p.kind === 'cyclist',
  };
}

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
  private boardLogos: THREE.InstancedMesh;
  private boardLeds: THREE.InstancedMesh;
  private vehicleSource: (() => MovingThing[]) | null = null;
  private vehicleCache: MovingThing[] | null = null;
  // Shared world
  private nextId = 1;
  private others: MovingThing[] = [];
  private shared: 'local' | 'puppet' = 'local';
  private feed = new RecordBuffer(P_LAYOUT);
  private puppets = new Map<number, Ped>();
  /** Counters for the tests: turns taken, falls, left turns that waited for oncoming traffic. */
  private riderStats = { turns: 0, falls: 0, leftYields: 0 };
  /** People who heard a horn (tests). */
  hornHeard = 0;
  /** Fast riders (tests): onto a ramp from the city, merged onto the ring, off it down a ramp, back in the city; on the ring now. */
  private rampCount = { fromCity: 0, up: 0, down: 0, toCity: 0 };
  get rampStats() {
    return { ...this.rampCount, highway: this.peds.filter((p) => p.hw).length };
  }
  private story = new THREE.Group();
  private storyParts: { npc: NPCData; group: THREE.Group; figure: THREE.Object3D[]; badge: THREE.Mesh; prompt: THREE.Sprite }[] = [];
  /** The designer's passers-by, once read (the simple shapes meanwhile). */
  private people: PeopleRenderer | null = null;
  private pose = new BodyPose();
  private rootM = new THREE.Matrix4();
  private boardM = new THREE.Matrix4();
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
    // Board: deck in the model's body colour + LED band in its LED colour
    const boardGeo = new THREE.BoxGeometry(0.72, 0.1, 1.75).translate(0, 0.07, 0);
    this.boards = new THREE.InstancedMesh(boardGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.7 }), MAX);
    this.boards.setColorAt(0, new THREE.Color());
    const ledGeo = mergeParts([
      new THREE.BoxGeometry(0.76, 0.035, 1.79).translate(0, 0.015, 0),
      new THREE.BoxGeometry(0.5, 0.02, 0.06).translate(0, 0.13, 0.84),
    ]);
    this.boardLeds = new THREE.InstancedMesh(ledGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), MAX);
    this.boardLeds.setColorAt(0, new THREE.Color());
    // the TENZA logo on top of the deck
    this.boardLogos = new THREE.InstancedMesh(boardLogoGeometry(0.62, 0.1225), boardLogoMaterial(), MAX);
    this.boardLogos.renderOrder = 2;
    const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < MAX; i++) this.boardLogos.setMatrixAt(i, hidden);
    for (const im of [this.body, this.legL, this.legR, this.bikes, this.boards, this.boardLeds, this.boardLogos]) {
      im.frustumCulled = false;
      im.castShadow = shadows && im !== this.boards && im !== this.boardLeds && im !== this.boardLogos;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(im);
    }
    this.buildStoryNpcs(scene);
    void loadCityModels().then((models) => {
      if (!models) return;
      try {
        this.people = new PeopleRenderer(models, MAX, shadows);
      } catch (e) {
        console.warn('[TENZA] passers-by models not used', e);
        return;
      }
      scene.add(this.people.group);
      for (const im of [this.body, this.legL, this.legR, this.bikes, this.boards, this.boardLeds, this.boardLogos]) im.visible = false;
      this.upgradeStoryNpcs(models, shadows);
    });
  }

  private buildStoryNpcs(scene: THREE.Scene) {
    scene.add(this.story);
    const beamGeo = new THREE.CylinderGeometry(0.6, 1.1, 26, 12, 1, true).translate(0, 13, 0);
    for (const npc of NPCS_LIST) {
      const g = new THREE.Group();
      g.position.set(npc.position.x, SIDEWALK_HEIGHT, npc.position.z);
      const col = new THREE.Color(npc.avatarColor);
      // Simple figure on its deck until the designer's model is read
      const figure: THREE.Object3D[] = [];
      const part = (o: THREE.Mesh, x: number, y: number, z = 0) => {
        o.position.set(x, y, z);
        g.add(o);
        figure.push(o);
      };
      const suit = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.3 });
      const glow = new THREE.MeshBasicMaterial({ color: col, toneMapped: false });
      part(new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 2.1), new THREE.MeshStandardMaterial({ color: 0x12131a, metalness: 0.8, roughness: 0.3 })), 0, 0.25);
      part(new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.04, 2.14), glow), 0, 0.2);
      for (const x of [-0.18, 0.18]) part(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.09, 0.85), suit), x, 0.75);
      part(new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.72, 0.3), suit), 0, 1.5);
      part(new THREE.Mesh(new THREE.CircleGeometry(0.12, 6), glow), 0, 1.6, 0.16);
      part(new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.32), suit), 0, 2.05);
      part(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.18), glow), 0, 2.07, 0.1);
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
      this.storyParts.push({ npc, group: g, figure, badge, prompt });
    }
  }

  /**
   * The story NPCs as the designer made them (tenza_city.blend: helmet and
   * visor, suit, their tools) standing on a board of the game (dark deck, LEDs
   * in their colour), the .blend's wireframe icosahedron floating above them.
   */
  private upgradeStoryNpcs(models: CityModels, shadows: boolean) {
    const marker = models.get('story/marker');
    const board = boardGeometries();
    const mats = {
      lit: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1 }),
      shiny: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.4, clearcoat: 0.6, clearcoatRoughness: 0.1 }),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
      holo: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
    };
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x121a2a, roughness: 0.25, metalness: 0.8 });
    const fixedMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.7 });
    for (const s of this.storyParts) {
      if (!models.has(`story/${s.npc.id}/lit`)) continue;
      for (const o of s.figure) s.group.remove(o);
      s.figure = [];
      const add = (o: THREE.Mesh, cast: boolean) => {
        o.castShadow = cast && shadows;
        s.group.add(o);
        s.figure.push(o);
        return o;
      };
      for (const k of ['lit', 'shiny', 'glow', 'holo'] as const) {
        const geo = models.get(`story/${s.npc.id}/${k}`);
        if (geo) add(new THREE.Mesh(geo, mats[k]), k === 'lit' || k === 'shiny');
      }
      // their feet are 0.31 m up: the deck top is there
      const led = new THREE.MeshBasicMaterial({ color: new THREE.Color(s.npc.avatarColor), toneMapped: false });
      for (const [geo, mat] of [[board.deck, deckMat], [board.fixed, fixedMat], [board.led, led]] as [THREE.BufferGeometry, THREE.Material][]) {
        add(new THREE.Mesh(geo, mat), mat === deckMat).position.y = 0.31 - BOARD_TOP;
      }
      const logo = add(new THREE.Mesh(boardLogoGeometry(0.84, BOARD_TOP + 0.0025), boardLogoMaterial()), false);
      logo.position.y = 0.31 - BOARD_TOP;
      logo.renderOrder = 2;
      if (marker) {
        s.badge.geometry = marker;
        s.badge.material = new THREE.MeshBasicMaterial({ color: new THREE.Color(s.npc.avatarColor), toneMapped: false });
      }
    }
  }

  setTarget(n: number) {
    this.target = Math.max(0, Math.min(MAX, Math.round(n)));
  }

  get count() {
    return this.peds.length;
  }

  private spawn(px: number, pz: number, centers: { x: number; z: number }[] = [{ x: px, z: pz }]): boolean {
    const r = Math.random();
    const kind: Kind = r < 0.56 ? 'walker' : r < 0.72 ? 'jogger' : r < 0.84 ? 'cyclist' : 'hoverboarder';
    const colorIdx = Math.floor(Math.random() * PALETTE.length);
    const color = new THREE.Color(PALETTE[colorIdx]);
    for (let attempt = 0; attempt < 6; attempt++) {
      const ox = (Math.random() - 0.5) * 300, oz = (Math.random() - 0.5) * 300;
      const x0 = px + ox, z0 = pz + oz;
      if (Math.abs(x0) > CITY_HALF - 20 || Math.abs(z0) > CITY_HALF - 20) continue;
      if (centers.some((c) => Math.hypot(x0 - c.x, z0 - c.z) < 45)) continue;
      if (kind === 'walker' || kind === 'jogger') {
        const bx = blockCenterOf(x0), bz = blockCenterOf(z0);
        if (Math.abs(bx) > CITY_HALF || Math.abs(bz) > CITY_HALF) continue;
        const d = getDistrict(bx, bz);
        if (d === 'park' && Math.random() < 0.5) continue;
        const u = Math.random() * PERIM;
        const p = ringPos(bx, bz, u);
        this.peds.push({
          id: this.nextId++, colorIdx,
          kind, bx, bz, u, dirU: Math.random() < 0.5 ? 1 : -1, crossing: null,
          axis: 'x', dir: 1, road: 0, s: 0,
          speed: kind === 'jogger' ? 2.8 + Math.random() : 1.1 + Math.random() * 0.5,
          x: p.x, y: SIDEWALK_HEIGHT, z: p.z, heading: p.heading, phase: Math.random() * 10, stumble: 0, color, avoid: 0,
          ...this.noBoard(),
        });
      } else {
        const axis: 'x' | 'z' = Math.random() < 0.5 ? 'x' : 'z';
        const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
        const road = Math.round((axis === 'x' ? z0 : x0) / BLOCK_SIZE) * BLOCK_SIZE;
        const s = axis === 'x' ? x0 : z0;
        // Keep away from junction boxes
        const rel = ((s % BLOCK_SIZE) + BLOCK_SIZE) % BLOCK_SIZE;
        if (rel < 18 || rel > BLOCK_SIZE - 18) continue;
        let boardId = 0, laneOff = HOVER_WITH, onRoad = false, cruise: number;
        if (kind === 'hoverboarder') {
          boardId = pickBoard();
          const top = HOVERBOARD_MODELS.find((b) => b.id === boardId)!.maxSpeedKmh;
          // Boards of 35 km/h or more: some ride on the road with the cars
          onRoad = top >= 35 && Math.random() < 0.55;
          laneOff = onRoad ? LANE_OUTER_CENTER : Math.random() < 0.3 ? HOVER_AGAINST : HOVER_WITH;
          cruise = Math.min(top * (0.6 + Math.random() * 0.25), onRoad ? 48 : 36) / 3.6;
        } else {
          laneOff = Math.random() < 0.25 ? HOVER_AGAINST : HOVER_WITH;
          cruise = 5 + Math.random() * 2;
        }
        const model = HOVERBOARD_MODELS.find((b) => b.id === boardId)!;
        const style = getBoardBodyStyle(boardId);
        const p = axis === 'x' ? { x: s, z: road + dir * laneOff } : { x: road - dir * laneOff, z: s };
        this.peds.push({
          id: this.nextId++, colorIdx,
          kind, bx: 0, bz: 0, u: 0, dirU: 1, crossing: null, axis, dir, road, s,
          speed: cruise,
          x: p.x, y: 0, z: p.z, heading: axis === 'x' ? (dir > 0 ? Math.PI / 2 : -Math.PI / 2) : dir > 0 ? 0 : Math.PI,
          phase: Math.random() * 10, stumble: 0, color, avoid: 0,
          boardId, laneOff, onRoad, cruise, v: cruise * 0.8, stopDone: '', stopWait: 0,
          pilot: kind === 'hoverboarder' && Math.random() < 0.6 ? 'auto' : 'manual',
          plan: 'straight', planKey: '', planPath: null, turn: null, tu: 0, stumbleMax: 0, seed: Math.random() * 100, yieldKey: '',
          deck: new THREE.Color(style[0]), led: new THREE.Color(model.ledColor), hover: Math.max(0.06, Math.min(0.6, (model.floatingHeightCm ?? 10) / 100)),
        });
      }
      return true;
    }
    return false;
  }

  private noBoard() {
    return {
      boardId: 0, laneOff: 0, onRoad: false, cruise: 0, v: 0, stopDone: '', stopWait: 0,
      pilot: 'manual' as const, plan: 'straight' as TurnKind, planKey: '', planPath: null, turn: null, tu: 0, stumbleMax: 0, seed: 0, yieldKey: '',
      deck: new THREE.Color(), led: new THREE.Color(), hover: 0,
    };
  }

  /** Nearby vehicles (riders follow them and give way at STOP signs). */
  setVehicleSource(fn: () => MovingThing[]) {
    this.vehicleSource = fn;
  }

  private vehiclesNow() {
    return (this.vehicleCache ??= this.vehicleSource ? this.vehicleSource() : []);
  }

  update(dt: number, time: number, player: Player) {
    const px = player.x, pz = player.z;
    this.vehicleCache = null;
    if (this.shared === 'puppet') {
      this.updatePuppets(dt);
      this.render(time);
      this.updateStory(dt, time, player);
      return;
    }
    // Around me and, in a shared world that I host, around the other players
    const centers = [{ x: px, z: pz }, ...this.others];
    this.peds = this.peds.filter((p) => centers.some((c) => Math.hypot(p.x - c.x, p.z - c.z) < 200));
    let budget = 4;
    for (const c of centers) {
      if (budget <= 0 || this.peds.length >= Math.min(MAX - FAST_RESERVE, this.target * centers.length)) break;
      if (Math.max(Math.abs(c.x), Math.abs(c.z)) >= 640) continue;
      let near = 0;
      for (const p of this.peds) if (Math.abs(p.x - c.x) < 200 && Math.abs(p.z - c.z) < 200) near++;
      while (budget > 0 && near < this.target) {
        budget--;
        if (!this.spawn(c.x, c.z, centers)) break;
        near++;
      }
    }
    // On the ring: a few fast hoverboarders around the players near it
    for (const c of centers) {
      if (Math.max(Math.abs(c.x), Math.abs(c.z)) < HW_INNER - 200 || this.peds.length >= MAX) continue;
      const near = this.peds.filter((p) => p.hw && Math.hypot(p.x - c.x, p.z - c.z) < 200).length;
      if (near < HW_RIDERS && Math.random() < 0.05) this.spawnHighwayRider(c.x, c.z, centers);
    }
    // Near a ramp: a few of them on their way up it from the city, or on it
    for (const c of centers) {
      const k = rampNear(c.x, c.z, 200);
      if (k < 0 || this.peds.length >= MAX || Math.random() > 0.03) continue;
      if (this.peds.filter((p) => p.ramp?.k === k || p.rampPlan === k).length < RAMP_RIDERS) this.spawnRampRider(k, centers);
    }
    for (const p of this.peds) this.step(p, dt, time, player);
    this.render(time);
    this.updateStory(dt, time, player);
  }

  /** A hoverboarder on a board of 75 km/h or more at (x, z) (where it rides is up to the caller). */
  private fastRider(x: number, z: number, heading: number): Ped | null {
    const fast = HOVERBOARD_MODELS.filter((b) => b.maxSpeedKmh >= HIGHWAY_BOARD_KMH && b.category !== 'x');
    if (!fast.length) return null;
    const model = fast[Math.floor(Math.random() * fast.length)];
    const colorIdx = Math.floor(Math.random() * PALETTE.length);
    const style = getBoardBodyStyle(model.id);
    const cruise = Math.min(model.maxSpeedKmh * (0.75 + Math.random() * 0.15), 130) / 3.6;
    return {
      id: this.nextId++, colorIdx, kind: 'hoverboarder',
      bx: 0, bz: 0, u: 0, dirU: 1, crossing: null, axis: 'x', dir: 1, road: 0, s: 0,
      speed: cruise, x, y: 0, z, heading, phase: Math.random() * 10, stumble: 0, color: new THREE.Color(PALETTE[colorIdx]), avoid: 0,
      boardId: model.id, laneOff: LANE_OUTER_CENTER, onRoad: true, cruise, v: cruise, stopDone: '', stopWait: 0,
      pilot: 'auto', plan: 'straight', planKey: '', planPath: null, turn: null, tu: 0, stumbleMax: 0, seed: Math.random() * 100, yieldKey: '',
      deck: new THREE.Color(style[0]), led: new THREE.Color(model.ledColor), hover: Math.max(0.06, Math.min(0.6, (model.floatingHeightCm ?? 10) / 100)),
    };
  }

  /** A fast hoverboarder in the right lane of the ring near (px, pz). */
  private spawnHighwayRider(px: number, pz: number, centers: { x: number; z: number }[]) {
    const L = HIGHWAY_LOOP_LENGTH;
    const hDir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
    const hLane = HW_LANE_OFFSETS[1] * hDir;
    const hs = (((getHighwayS(px, pz) + (Math.random() < 0.5 ? 1 : -1) * (70 + Math.random() * 110)) % L) + L) % L;
    const at = getHighwayPointAtS(hs, hLane);
    if (centers.some((c) => Math.hypot(at.x - c.x, at.z - c.z) < 60) || this.peds.some((o) => Math.hypot(o.x - at.x, o.z - at.z) < 25)) return;
    const p = this.fastRider(at.x, at.z, 0);
    if (!p) return;
    p.hw = { hs, hLane, hDir };
    this.peds.push(p);
  }

  /**
   * Near ramp k: a fast hoverboarder on the road out to its city junction,
   * set to go up it, or somewhere on the ramp going up or down.
   */
  private spawnRampRider(k: number, centers: { x: number; z: number }[]) {
    const seen = (x: number, z: number) => centers.some((c) => Math.hypot(x - c.x, z - c.z) < 190);
    const free = (x: number, z: number) => !centers.some((c) => Math.hypot(x - c.x, z - c.z) < 45) && !this.peds.some((o) => Math.hypot(o.x - x, o.z - z) < 20);
    if (Math.random() < 0.5) {
      const J = rampJunction(k);
      const axis: 'x' | 'z' = Math.abs(J.nx) > 0.5 ? 'x' : 'z';
      const dir = (axis === 'x' ? J.nx : J.nz) as 1 | -1;
      const road = axis === 'x' ? J.z : J.x;
      const s = (axis === 'x' ? J.x : J.z) - dir * (70 + Math.random() * 130);
      const at = axis === 'x' ? { x: s, z: road + dir * LANE_OUTER_CENTER } : { x: road - dir * LANE_OUTER_CENTER, z: s };
      if (!seen(at.x, at.z) || !free(at.x, at.z)) return;
      const p = this.fastRider(at.x, at.z, axis === 'x' ? (dir > 0 ? Math.PI / 2 : -Math.PI / 2) : dir > 0 ? 0 : Math.PI);
      if (!p) return;
      Object.assign(p, { axis, dir, road, s, rampPlan: k });
      p.cruise = p.v = Math.min(topKmh(p) * 0.7, 48) / 3.6;
      this.peds.push(p);
      return;
    }
    const up = Math.random() < 0.5;
    const pts = up ? rampUpRoute(k).pts : rampDownRoute(k).pts;
    const spots: number[] = [];
    for (let i = 0; i < pts.length; i += 3) if (seen(pts[i].x, pts[i].z) && free(pts[i].x, pts[i].z)) spots.push(i);
    if (!spots.length) return;
    const run = startRun(pts);
    advanceRun(run, runDistTo(run, spots[Math.floor(Math.random() * spots.length)]));
    const q = runPose(run);
    const p = this.fastRider(q.x, q.z, q.heading);
    if (!p) return;
    p.v = up ? RIDER_RAMP_SPEED * 0.9 : RIDER_RAMP_SPEED * 0.8;
    p.ramp = { k, up, run, merge: up ? rampUpRoute(k).merge : 0, curveEnd: up ? pts.length : rampDownRoute(k).turnEnd };
    this.peds.push(p);
  }

  /** Speed a fast rider can keep: its cruise, behind the cars, riders and players ahead of it. */
  private fastTarget(p: Ped, cruise: number, player: Player): number {
    let target = cruise;
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    const lead = (x: number, z: number, v: number, lat: number) => {
      const dx = x - p.x, dz = z - p.z;
      const ahead = dx * fx + dz * fz;
      if (ahead <= 0 || ahead > 50 || Math.abs(-dx * fz + dz * fx) > lat) return;
      const safe = 5 + p.v * 0.9;
      if (ahead < safe) target = Math.min(target, Math.max(0, v * 0.9 - (safe - ahead) * 1.2));
    };
    for (const c of this.vehiclesNow()) lead(c.x, c.z, c.speed * Math.max(0, Math.cos(c.heading - p.heading)), 1.9);
    for (const o of this.peds) if (o !== p && (o.hw || o.ramp)) lead(o.x, o.z, o.v, 1.2);
    for (const o of [player, ...this.others]) lead(o.x, o.z, Math.max(0, o.speed ?? 0), 1.3);
    return target;
  }

  /** Nothing coming in the right lane of the inner carriageway to where ramp k merges into it. */
  private riderMergeClear(p: Ped, k: number, player: Player): boolean {
    const end = rampUpRoute(k).pts.at(-1)!;
    const coming = (x: number, z: number, heading: number) => {
      const fx = Math.sin(heading), fz = Math.cos(heading);
      const dx = end.x - x, dz = end.z - z;
      const ahead = dx * fx + dz * fz;
      return ahead > -6 && ahead < 110 && Math.abs(-dx * fz + dz * fx) < 4;
    };
    for (const c of this.vehiclesNow()) if (coming(c.x, c.z, c.heading)) return false;
    for (const o of this.peds) if (o !== p && o.hw && coming(o.x, o.z, o.heading)) return false;
    if (player.heading !== undefined && coming(player.x, player.z, player.heading)) return false;
    return Math.hypot(player.x - end.x, player.z - end.z) > 12;
  }

  /** Up ramp k from the city junction (from where the rider is). */
  private riderRampUp(p: Ped, k: number) {
    const r = rampUpRoute(k);
    p.ramp = { k, up: true, run: startRun([{ x: p.x, z: p.z }, ...r.pts]), merge: r.merge + 1, curveEnd: r.pts.length };
    p.rampPlan = undefined;
    p.turn = null;
    p.planPath = null;
    this.rampCount.fromCity++;
  }

  /** A fast rider on the ring or on a ramp. */
  private stepFast(p: Ped, dt: number, player: Player) {
    if (p.stumble > 0) p.stumble -= dt;
    const L = HIGHWAY_LOOP_LENGTH;
    if (p.ramp) {
      const R = p.ramp;
      let target = this.fastTarget(p, R.up ? RIDER_RAMP_SPEED : RIDER_RAMP_SPEED * 0.85, player);
      if (R.up) {
        const toMerge = runDistTo(R.run, R.merge);
        if (toMerge > 0 && toMerge < 70 && !this.riderMergeClear(p, R.k, player)) target = Math.min(target, Math.max(0, (toMerge - 3) * 0.45));
      } else {
        if (R.run.i < R.curveEnd) target = Math.min(target, 11);
        target = Math.min(target, 5 + runLeft(R.run) * 0.12);
      }
      p.v += (target - p.v) * Math.min(1, dt * 1.8);
      const done = advanceRun(R.run, Math.max(0, p.v) * dt);
      const q = runPose(R.run);
      p.x = q.x;
      p.z = q.z;
      p.heading = q.heading;
      p.y = 0;
      p.phase += dt * p.v * PHASE_PER_M;
      if (!done) return;
      p.ramp = undefined;
      if (R.up) {
        const r = rampUpRoute(R.k);
        p.hw = { hs: r.s, hLane: r.hLane, hDir: r.hDir, exitSeen: R.k };
        p.cruise = Math.min(topKmh(p) * (0.75 + Math.random() * 0.15), 130) / 3.6;
        this.rampCount.up++;
      } else {
        // back in the city, on the road towards the junction
        const d = rampDownRoute(R.k);
        p.axis = d.axis;
        p.dir = d.dir;
        p.road = d.road;
        p.laneOff = d.lane;
        p.onRoad = true;
        p.s = d.s;
        p.planKey = '';
        p.plan = 'straight';
        p.stopDone = '';
        p.cruise = Math.min(topKmh(p) * 0.7, 48) / 3.6;
        this.rampCount.toCity++;
      }
      return;
    }
    const h = p.hw!;
    let target = this.fastTarget(p, p.cruise, player);
    // Inner carriageway: some take the next exit (slowing down for it)
    if (h.hDir === -1) {
      for (let k = 0; k < 4; k++) {
        const d = ((h.hs - (RAMP_GAP_S[k] + 30)) % L + L) % L;
        if (d < 260 && h.exitSeen !== k) {
          h.exitSeen = k;
          h.exitPlan = Math.random() < RIDER_EXIT ? k : undefined;
        }
      }
      if (h.exitPlan !== undefined) {
        const k = h.exitPlan;
        const d = ((h.hs - (RAMP_GAP_S[k] + 30)) % L + L) % L;
        if (d > 300) h.exitPlan = undefined;
        else if (d < Math.max(1, p.v * 0.05)) {
          const r = rampDownRoute(k);
          p.ramp = { k, up: false, run: startRun(r.pts), merge: 0, curveEnd: r.turnEnd };
          p.hw = undefined;
          this.rampCount.down++;
          return;
        } else target = Math.min(target, 13 + d * 0.12);
      }
    }
    p.v += (target - p.v) * Math.min(1, dt * 1.5);
    h.hs = (((h.hs + h.hDir * p.v * dt) % L) + L) % L;
    const a = getHighwayPointAtS(h.hs, h.hLane), b = getHighwayPointAtS(h.hs + h.hDir * 1.5, h.hLane);
    p.x = a.x;
    p.z = a.z;
    p.heading = Math.atan2(b.x - a.x, b.z - a.z);
    p.y = 0;
    p.phase += dt * p.v * PHASE_PER_M;
  }

  /** The person right in front of an NPC (me, or another player of a shared world). */
  private blockerAhead(p: Ped, player: Player): { lateral: number } | null {
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    for (const o of [player, ...this.others]) {
      const dx = o.x - p.x, dz = o.z - p.z;
      const ahead = dx * fx + dz * fz;
      const lateral = -dx * fz + dz * fx;
      if (ahead > 0 && ahead < 3.5 && Math.abs(lateral) < 1.2) return { lateral };
    }
    return null;
  }

  private step(p: Ped, dt: number, time: number, player: Player) {
    if (p.hw || p.ramp) {
      this.stepFast(p, dt, player);
      return;
    }
    const rider = p.kind === 'cyclist' || p.kind === 'hoverboarder';
    if (p.stumble > 0) {
      p.stumble -= dt;
      // A rider who fell slides to a stop, then gets back up and rides on
      if (rider && p.v > 0) {
        p.v = Math.max(0, p.v - 8 * dt);
        this.moveRider(p, dt, time);
      }
      return;
    }
    // Step aside / wait if a player is right in front.
    const blocker = this.blockerAhead(p, player);
    let speed = p.speed;
    // A horn heard: where it came from, across (+ = on the right) and along the way
    const heard = (p.heard ?? 0) > 0 && p.heardX !== undefined;
    let hornLat = 0, hornAhead = 0;
    if (heard) {
      p.heard! -= dt;
      const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
      const dx = p.heardX! - p.x, dz = p.heardZ! - p.z;
      hornLat = -dx * fz + dz * fx;
      hornAhead = dx * fx + dz * fz;
    }
    if (blocker) {
      const lateral = blocker.lateral;
      speed *= 0.2;
      p.avoid = Math.max(-0.9, Math.min(0.9, p.avoid - Math.sign(lateral || 1) * dt * 2));
    } else if (heard && (p.kind === 'walker' || p.kind === 'jogger')) {
      // Startled: a quicker step, aside, away from the horn
      speed *= 1.25;
      p.avoid = Math.max(-0.9, Math.min(0.9, p.avoid - Math.sign(hornLat || 1) * dt * 2.5));
    } else {
      p.avoid *= Math.exp(-dt * 1.5);
    }
    if (p.kind === 'cyclist' || p.kind === 'hoverboarder') {
      // Riders the horn comes up behind keep to the right of their lane for a moment
      const want = heard && hornAhead < 0 ? 0.7 : 0;
      p.yieldOff = (p.yieldOff ?? 0) + Math.max(-dt * 1.2, Math.min(dt * 1.2, want - (p.yieldOff ?? 0)));
    }
    if (p.kind === 'walker' || p.kind === 'jogger') {
      p.phase += dt * speed * 3.2;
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
      if (!p.turn) this.planJunction(p);
      const yieldK = (p.heard ?? 0) > 0 && (p.yieldOff ?? 0) > 0.05 ? 0.8 : 1;
      p.v += (this.riderTarget(p, dt, time, player) * yieldK - p.v) * Math.min(1, dt * 2.2);
      p.phase += dt * p.v * 3.2;
      this.moveRider(p, dt, time);
      // Riding by themselves (no autopilot), hoverboarders sometimes lose their
      // balance, more often in the turns.
      if (p.kind === 'hoverboarder' && p.pilot === 'manual' && p.v > 1 && Math.random() < 0.004 * (0.5 + p.v / 8) * (p.turn ? 4 : 1) * dt) this.fall(p);
    }
  }

  private fall(p: Ped) {
    p.stumble = p.stumbleMax = FALL_TIME;
    this.riderStats.falls++;
  }

  /** Test hook: the nearest hoverboarder riding by itself falls. Returns where. */
  debugFall(x: number, z: number): { x: number; z: number; heading: number } | null {
    let best: Ped | null = null, bestD = Infinity;
    for (const p of this.peds) {
      if (p.kind !== 'hoverboarder' || p.pilot !== 'manual' || p.stumble > 0 || p.v < 0.5) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    if (!best) return null;
    this.fall(best);
    return { x: best.x, z: best.z, heading: best.heading };
  }

  /** Way out of the junction ahead, chosen once per junction (straight on more often). */
  private planJunction(p: Ped) {
    const j = nextJunction(p, p.s);
    const key = `${j.ix},${j.iz}`;
    if (p.planKey === key || (j.at - p.s) * p.dir > 45) return;
    p.planKey = key;
    const opts = turnOptions(p, j.ix, j.iz);
    const out = { x: p.axis === 'x' ? p.dir : 0, z: p.axis === 'z' ? p.dir : 0 };
    // On its way to a ramp: straight on up to it
    if (p.rampPlan !== undefined && (opts.includes('straight') || rampFromJunction(j.ix, j.iz, out.x, out.z) === p.rampPlan)) {
      p.plan = 'straight';
      p.planPath = null;
      return;
    }
    const w = (k: TurnKind) => (k === 'straight' ? 0.55 : k === 'right' ? 0.25 : 0.2);
    let r = Math.random() * opts.reduce((a, k) => a + w(k), 0);
    p.plan = 'straight';
    for (const k of opts) {
      r -= w(k);
      if (r <= 0) {
        p.plan = k;
        break;
      }
    }
    p.planPath = p.plan === 'straight' ? null : turnPath(p, j.ix, j.iz, p.plan);
    // A board of 75 km/h or more riding on the road: straight on up the ramp to the highway
    p.rampPlan = undefined;
    if (p.kind === 'hoverboarder' && p.onRoad && topKmh(p) >= HIGHWAY_BOARD_KMH) {
      const k = rampFromJunction(j.ix, j.iz, out.x, out.z);
      if (k >= 0 && Math.random() < RIDER_RAMP_UP) {
        p.rampPlan = k;
        p.plan = 'straight';
        p.planPath = null;
      }
    }
  }

  /** Moves a rider along its lane or through the curve of a turn. */
  private moveRider(p: Ped, dt: number, time: number) {
    if (p.turn) {
      const sp = Math.max(0.5, Math.hypot(turnPoint(p.turn, p.tu).tx, turnPoint(p.turn, p.tu).tz));
      p.tu += (p.v * dt) / sp;
      if (p.tu < 1) {
        const q = turnPoint(p.turn, p.tu);
        p.x = q.x;
        p.z = q.z;
        p.heading = Math.atan2(q.tx, q.tz);
        p.y = 0;
        return;
      }
      // Out of the curve: on the crossing street
      const n = p.turn.next;
      p.axis = n.axis;
      p.dir = n.dir;
      p.road = n.road;
      p.s = n.s + n.dir * (p.tu - 1) * sp;
      p.turn = null;
      p.planPath = null;
      p.plan = 'straight';
      this.riderStats.turns++;
    } else {
      p.s += p.dir * p.v * dt;
      if (p.planPath && (p.s - p.planPath.startS) * p.dir >= 0) {
        // Into the curve of the turn
        p.turn = p.planPath;
        p.tu = 0;
        const q = turnPoint(p.turn, 0);
        p.x = q.x;
        p.z = q.z;
        return;
      }
      const lim = CITY_HALF - 14;
      if (p.rampPlan !== undefined && p.s * p.dir > lim) {
        // At the city edge: up the ramp
        this.riderRampUp(p, p.rampPlan);
        return;
      }
      if (Math.abs(p.s) > lim) {
        // End of the city with no way on (other half of a two-way lane): turn back
        // on the same side of the road
        p.dir = (p.dir * -1) as 1 | -1;
        p.s = Math.sign(p.s) * lim;
        if (p.laneOff < 0) p.laneOff = HOVER_WITH;
        else if (p.laneOff > LANE_OUTER_CENTER + 1) p.laneOff = HOVER_AGAINST;
        p.planKey = '';
        p.planPath = null;
      }
    }
    // Riding by themselves, hoverboarders weave a little in their lane
    const wob = (p.kind === 'hoverboarder' && p.pilot === 'manual' ? Math.sin(time * 1.3 + p.seed) * 0.22 : 0) + (p.yieldOff ?? 0);
    const pos = lanePos(p, p.s, wob);
    p.x = pos.x;
    p.z = pos.z;
    p.heading = p.axis === 'x' ? (p.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : p.dir > 0 ? 0 : Math.PI;
    p.y = 0;
  }

  /**
   * Speed a rider wants now: its cruising speed, limited by red lights and
   * STOP signs, the vehicle / rider / player ahead in its lane and people
   * crossing in front.
   */
  private riderTarget(p: Ped, dt: number, time: number, player: Player): number {
    let target = p.cruise;
    const hold = (d: number) => Math.max(0, d * 0.5 - 0.2);
    const turnFactor = p.kind === 'hoverboarder' && p.pilot === 'manual' ? 1.15 : 1;
    if (p.turn) target = Math.min(target, TURN_SPEED[p.turn.kind] * turnFactor);
    else target = Math.min(target, this.junctionTarget(p, dt, time, player, hold, turnFactor));
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    const lead = (x: number, z: number, v: number, lat: number, range: number) => {
      const dx = x - p.x, dz = z - p.z;
      const ahead = dx * fx + dz * fz;
      if (ahead <= 0 || ahead > range || Math.abs(-dx * fz + dz * fx) > lat) return;
      const safe = 3 + p.v * 0.8;
      if (ahead < safe) target = Math.min(target, Math.max(0, v * 0.9 - (safe - ahead) * 1.2));
    };
    for (const o of this.peds) {
      if (o === p) continue;
      if (o.kind === 'walker' || o.kind === 'jogger') {
        if (o.crossing) lead(o.x, o.z, 0, 1.6, 9); // someone crossing in front
      } else lead(o.x, o.z, o.stumble > 0 ? 0 : o.v, 0.9, 14); // (riders the other way in the other half pass 1.25 m apart)
    }
    for (const c of this.vehiclesNow()) lead(c.x, c.z, c.speed * Math.max(0, Math.cos(c.heading - p.heading)), p.onRoad ? 1.8 : 1.2, 30);
    lead(player.x, player.z, 0, 0.95, 12);
    return target;
  }

  /**
   * Rules at the junction ahead: red / yellow lights, full stop at a STOP sign
   * then go when the junction is free, slowing down for a turn, and before a
   * left turn waiting for the traffic coming the other way; pedestrians
   * crossing the street a rider turns into go first.
   */
  private junctionTarget(p: Ped, dt: number, time: number, player: Player, hold: (d: number) => number, turnFactor: number): number {
    let target = Infinity;
    const nextI = p.dir > 0 ? Math.ceil((p.s + 0.5) / BLOCK_SIZE) * BLOCK_SIZE : Math.floor((p.s - 0.5) / BLOCK_SIZE) * BLOCK_SIZE;
    const dStop = (nextI - p.dir * (ROAD_HALF + 4.6) - p.s) * p.dir;
    const ix = p.axis === 'x' ? nextI : p.road, iz = p.axis === 'x' ? p.road : nextI;
    const key = `${ix},${iz}`;
    const axisName = p.axis === 'x' ? 'ew' : 'ns';
    if (p.planPath) {
      const dT = (p.planPath.startS - p.s) * p.dir;
      const vt = TURN_SPEED[p.planPath.kind] * turnFactor;
      target = Math.min(target, Math.sqrt(vt * vt + 2 * 2.2 * Math.max(0, dT)));
      if (dT < 14) {
        let wait = false;
        if (p.planPath.kind === 'left') {
          const movers: MovingThing[] = [...this.vehiclesNow()];
          for (const o of this.peds) if (o !== p && (o.kind === 'cyclist' || o.kind === 'hoverboarder')) movers.push({ x: o.x, z: o.z, heading: o.heading, speed: o.v });
          if (player.speed !== undefined && player.heading !== undefined) movers.push({ x: player.x, z: player.z, heading: player.heading, speed: player.speed });
          if (!leftTurnClear(p, ix, iz, movers)) {
            wait = true;
            if (p.v < 0.5 && p.yieldKey !== key) {
              p.yieldKey = key;
              this.riderStats.leftYields++;
            }
          }
        }
        const e = p.planPath.e;
        for (const o of this.peds) if (o.crossing && Math.hypot(o.x - e.x, o.z - e.z) < 7) wait = true;
        if (wait) target = Math.min(target, hold(dT));
      }
    }
    if (Math.abs(nextI) <= CITY_HALF && dStop > -0.5 && dStop < 25) {
      if (hasSignal(ix, iz)) {
        const sig = getSignal(ix, iz, axisName, time);
        if (sig === 'red' || (sig === 'yellow' && dStop > p.v * 1.2)) target = Math.min(target, hold(dStop));
      } else if (hasStopSign(ix, iz, axisName) && p.stopDone !== key) {
        target = Math.min(target, hold(dStop));
        if (dStop < 2.5 && p.v < 0.3) {
          p.stopWait += dt;
          if (p.stopWait > 1 && this.junctionFree(ix, iz, p, player)) {
            p.stopDone = key;
            p.stopWait = 0;
          }
        }
      }
    }
    return target;
  }

  /** STOP sign: junction empty and nobody coming along the priority road within ~5 s. */
  private junctionFree(ix: number, iz: number, p: Ped, player: Player): boolean {
    const box = ROAD_HALF + 1.5;
    if (Math.abs(player.x - ix) < box && Math.abs(player.z - iz) < box) return false;
    const ourAlongX = p.axis === 'x';
    for (const c of this.vehiclesNow()) {
      const dx = c.x - ix, dz = c.z - iz;
      if (Math.abs(dx) < box && Math.abs(dz) < box) return false;
      const cdx = Math.sin(c.heading), cdz = Math.cos(c.heading);
      if (ourAlongX ? Math.abs(cdz) < 0.7 : Math.abs(cdx) < 0.7) continue;
      if ((ourAlongX ? Math.abs(dx) : Math.abs(dz)) > ROAD_HALF + 2) continue;
      const toward = ourAlongX ? -dz * Math.sign(cdz) : -dx * Math.sign(cdx);
      if (toward < -box || (c.speed < 0.5 && toward - ROAD_HALF > 4)) continue;
      if (toward - ROAD_HALF < Math.max(12, c.speed * 5)) return false;
    }
    return true;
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
    if (this.people) {
      this.renderPeople(this.people, time);
      return;
    }
    const n = this.peds.length;
    for (let i = 0; i < MAX; i++) {
      if (i >= n) {
        this.body.setMatrixAt(i, this.zero);
        this.legL.setMatrixAt(i, this.zero);
        this.legR.setMatrixAt(i, this.zero);
        this.bikes.setMatrixAt(i, this.zero);
        this.boards.setMatrixAt(i, this.zero);
        this.boardLeds.setMatrixAt(i, this.zero);
        this.boardLogos.setMatrixAt(i, this.zero);
        continue;
      }
      const p = this.peds[i];
      const riding = p.kind === 'cyclist' || p.kind === 'hoverboarder';
      let lift = p.kind === 'cyclist' ? 0.35 : p.kind === 'hoverboarder' ? p.hover + 0.12 + Math.sin(time * 4 + i) * 0.03 : 0;
      const bob = riding ? 0 : Math.abs(Math.cos(p.phase)) * (p.kind === 'jogger' ? 0.09 : 0.04);
      let tilt = p.stumble > 0 ? Math.min(1.3, (p.stumbleMax - p.stumble) * 3) : p.kind === 'jogger' ? 0.12 : 0;
      let fallen = 0; // 0 … 1: lying on the ground after a fall
      if (p.stumble > 0 && p.stumbleMax > 2) {
        // Fall: down in 0.4 s, lies there, gets back up in the last 0.8 s
        fallen = Math.min(1, (p.stumbleMax - p.stumble) / 0.4, p.stumble / 0.8);
        tilt = 1.45 * fallen;
        lift *= 1 - fallen;
      }
      // Riding by themselves, hoverboarders keep their balance with the arms and hips
      const roll = p.kind === 'hoverboarder' && p.pilot === 'manual' && p.stumble <= 0 ? Math.sin(time * 2.6 + p.seed) * 0.07 : 0;
      this.e.set(tilt, p.heading, roll, 'YXZ');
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
        // Hip follows the body when it tips over (stumble, fall)
        const cx = Math.cos(p.heading) * side + Math.sin(p.heading) * Math.sin(tilt) * 0.92;
        const cz = -Math.sin(p.heading) * side + Math.cos(p.heading) * Math.sin(tilt) * 0.92;
        this.v.set(p.x + cx, p.y + lift + bob + 0.92 * Math.cos(tilt), p.z + cz);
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
        // After a fall the board stays level, hovering low where the rider fell
        this.e.set(0, p.heading, fallen * 0.25);
        this.q.setFromEuler(this.e);
        this.v.set(p.x, p.y + (fallen > 0 ? Math.max(0.05, p.hover * 0.4) : lift - 0.12), p.z);
        this.m.compose(this.v, this.q, this.one);
        this.boards.setMatrixAt(i, this.m);
        this.boards.setColorAt(i, p.deck);
        this.boardLeds.setMatrixAt(i, this.m);
        this.boardLeds.setColorAt(i, p.led);
        this.boardLogos.setMatrixAt(i, this.m);
      } else {
        this.boards.setMatrixAt(i, this.zero);
        this.boardLeds.setMatrixAt(i, this.zero);
        this.boardLogos.setMatrixAt(i, this.zero);
      }
    }
    for (const im of [this.body, this.legL, this.legR, this.bikes, this.boards, this.boardLeds, this.boardLogos]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  }

  /** The designer's passers-by: each one posed for what they do this frame. */
  private renderPeople(R: PeopleRenderer, time: number) {
    const b = this.pose, root = this.rootM, board = this.boardM;
    R.begin();
    const n = Math.min(this.peds.length, MAX);
    for (let i = 0; i < n; i++) {
      const p = this.peds[i];
      const look = (p.look ??= lookOf(p));
      const dist = p.phase / PHASE_PER_M;
      // Bumped into: a stagger (short) or a fall; their own falls (hoverboarders):
      // down in 0.35 s, lying there, back up in the last 0.8 s
      let fallen = 0, stagger = 0;
      if (p.stumble > 0 && p.stumbleMax > 0) {
        const t = p.stumbleMax - p.stumble;
        if (p.stumbleMax >= 1) fallen = Math.max(0, Math.min(1, t / 0.35, p.stumble / (p.stumbleMax > 2 ? 0.8 : 0.45)));
        else stagger = Math.sin((Math.PI * Math.min(t, p.stumbleMax)) / p.stumbleMax);
      }
      const tilt = fallen * 1.45 + stagger * 0.3;
      // Heard a horn: they look that way (a moment)
      let look2 = 0;
      if ((p.heard ?? 0) > 0 && p.heardX !== undefined) {
        let a = Math.atan2(p.heardX - p.x, p.heardZ! - p.z) - p.heading;
        a = Math.atan2(Math.sin(a), Math.cos(a));
        look2 = Math.max(-1.1, Math.min(1.1, a)) * Math.min(1, p.heard! / 0.5, (HEARD_TIME - p.heard!) / 0.25);
      }
      if (p.kind === 'walker' || p.kind === 'jogger') {
        const jog = p.kind === 'jogger';
        if (fallen > 0) poseFall(b, fallen);
        else poseWalk(b, dist * (jog ? JOG_PHASE_PER_M : WALK_PHASE_PER_M), jog, p.speed > 0.05, look2);
        R.person(rootMatrix(root, p.x, p.y, p.z, p.heading, tilt), look, b);
      } else if (p.kind === 'cyclist') {
        // The bike of the .blend: wheels rolling, pedals turning with the distance
        rootMatrix(board, p.x, p.y, p.z, p.heading);
        R.bike(board, dist / BIKE_WHEEL_RADIUS, dist * CRANK_PER_M);
        if (fallen > 0) {
          poseFall(b, fallen);
          R.person(rootMatrix(root, p.x, p.y, p.z, p.heading, tilt), look, b);
        } else {
          poseCycle(b, dist * CRANK_PER_M, look2);
          R.person(rootMatrix(root, p.x, p.y, p.z, p.heading, stagger * 0.2), look, b);
        }
      } else {
        // A board of the game at its model's height (bobbing a little); riding by
        // themselves, they keep their balance with the arms and hips. After a
        // fall the board stays level, hovering low where the rider fell.
        const manual = p.pilot === 'manual' && fallen === 0;
        const roll = manual ? Math.sin(time * 2.6 + p.seed) * 0.07 : 0;
        const boardY = fallen > 0 ? Math.max(0.05, p.hover * 0.4) + 0.12 : p.hover + 0.12 + Math.sin(time * 4 + i) * 0.03;
        R.board(rootMatrix(board, p.x, p.y + boardY, p.z, p.heading, 0, roll + fallen * 0.25), p.deck, p.led);
        if (fallen > 0) {
          poseFall(b, fallen);
          R.person(rootMatrix(root, p.x, p.y + (boardY + BOARD_TOP) * (1 - fallen), p.z, p.heading, tilt), look, b);
        } else {
          poseRide(b, manual ? Math.sin(time * 2.6 + p.seed) : Math.sin(time * 1.3 + p.seed) * 0.2, Math.min(1, p.v / 12), look2);
          R.person(rootMatrix(root, p.x, p.y + boardY + BOARD_TOP, p.z, p.heading, stagger * 0.3, roll), look, b);
        }
      }
    }
    R.end();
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

  /**
   * A horn at (x, z): the people close by understand it. They look towards
   * it; those on foot step aside, away from it; cyclists and hoverboarders it
   * comes up behind move over and ease off to let it pass. Returns how many heard.
   */
  hearHorn(x: number, z: number): number {
    let n = 0;
    for (const p of this.peds) {
      const dx = p.x - x, dz = p.z - z;
      if (dx * dx + dz * dz > PEOPLE_HEAR_RANGE * PEOPLE_HEAR_RANGE || p.stumble > 0) continue;
      p.heard = HEARD_TIME;
      p.heardX = x;
      p.heardZ = z;
      n++;
    }
    this.hornHeard += n;
    return n;
  }

  /** Player vs NPCs: NPCs stumble, the rider gets a small hit. Returns impact speed. */
  collidePlayer(phys: HoverboardPhysics, mounted: boolean): number {
    let worst = 0;
    for (const p of this.peds) {
      if (p.stumble > 0 || (p.localStumble ?? 0) > 0) continue;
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
      if (vn > 1.5 || !mounted) {
        const t = vn > 1.5 ? 1.5 : 0.6;
        // Shown from the host's game: the stumble is played here only
        if (this.shared === 'puppet') {
          p.localStumble = t;
          p.stumble = p.stumbleMax = t;
        } else p.stumble = p.stumbleMax = t;
      }
    }
    return worst;
  }

  // ---------------------------------------------------------------------------
  // Shared world (online)
  // ---------------------------------------------------------------------------
  /** Hosting a shared world: the other players (NPCs step aside, spawn around them). */
  setOthers(list: MovingThing[]) {
    this.others = list;
  }

  /** 'local': this game runs the NPCs; 'puppet': it shows the host's (taking over carries on with them). */
  setShared(mode: 'local' | 'puppet') {
    if (mode === this.shared) return;
    this.shared = mode;
    this.feed.clear();
    if (mode === 'puppet') {
      this.peds = [];
      this.puppets.clear();
      return;
    }
    this.peds = [...this.puppets.values()].filter((p) => this.adopt(p));
    this.puppets.clear();
    this.nextId = Math.max(this.nextId, ...this.peds.map((p) => p.id + 1));
  }

  /** Hosting: the NPCs nearest to the players, within `budget` bytes of JSON. */
  exportShared(budget: number, centers: { x: number; z: number }[]): number[] {
    const recs: { d: number; rec: number[] }[] = [];
    for (const p of this.peds) {
      let d = Infinity;
      for (const c of centers) d = Math.min(d, Math.hypot(p.x - c.x, p.z - c.z));
      const riding = p.kind === 'cyclist' || p.kind === 'hoverboarder';
      const flags = (p.pilot === 'manual' ? 1 : 0) | (p.crossing ? 2 : 0) | (p.onRoad ? 4 : 0);
      recs.push({
        d,
        rec: [
          p.id, KINDS.indexOf(p.kind), Math.round(p.x * 10), Math.round(p.y * 100), Math.round(p.z * 10), encodeHeading(p.heading),
          Math.round((riding ? p.v : p.speed) * 10), p.colorIdx, p.boardId, flags, Math.round(Math.max(0, p.stumble) * 10), Math.round(p.stumbleMax * 10),
        ],
      });
    }
    return fitRecords(recs, MAX_SHARED_PEDS, budget);
  }

  /** Following: a frame of the host's NPCs arrived (local time `at`, ms). */
  pushShared(flat: number[], at: number) {
    this.feed.push(at, flat);
  }

  private updatePuppets(dt: number) {
    const recs = this.feed.sample(performance.now());
    for (const [id, r] of recs) {
      const kind = KINDS[Math.round(r[1])] ?? 'walker';
      let p = this.puppets.get(id);
      if (p && p.kind !== kind) {
        this.puppets.delete(id);
        p = undefined;
      }
      if (!p) {
        const colorIdx = Math.max(0, Math.min(PALETTE.length - 1, Math.round(r[7])));
        const boardId = kind === 'hoverboarder' ? Math.round(r[8]) : 0;
        const model = HOVERBOARD_MODELS.find((b) => b.id === boardId) ?? HOVERBOARD_MODELS[0];
        const style = getBoardBodyStyle(model.id);
        p = {
          id, colorIdx, kind, bx: 0, bz: 0, u: 0, dirU: 1, crossing: null, axis: 'x', dir: 1, road: 0, s: 0,
          speed: 0, x: 0, y: 0, z: 0, heading: 0, phase: (id * 1.7) % 10, stumble: 0, color: new THREE.Color(PALETTE[colorIdx]), avoid: 0,
          ...this.noBoard(),
          boardId: model.id, seed: (id * 7.3) % 100,
          deck: new THREE.Color(style[0]), led: new THREE.Color(model.ledColor), hover: Math.max(0.06, Math.min(0.6, (model.floatingHeightCm ?? 10) / 100)),
        };
        this.puppets.set(id, p);
      }
      const flags = Math.round(r[9]);
      p.x = r[2] / 10;
      p.y = r[3] / 100;
      p.z = r[4] / 10;
      p.heading = r[5] / 1000;
      const v = r[6] / 10;
      if (p.kind === 'cyclist' || p.kind === 'hoverboarder') {
        p.v = v;
        p.cruise = Math.max(p.cruise, v);
      } else p.speed = v;
      p.phase += dt * v * 3.2;
      p.pilot = flags & 1 ? 'manual' : 'auto';
      p.onRoad = (flags & 4) !== 0;
      p.crossing = flags & 2 ? { fx: p.x, fz: p.z, tx: p.x, tz: p.z, t: 0, len: 1, nbx: 0, nbz: 0, nu: 0 } : null;
      // Their stumble / fall, or the one caused here (bumped into), whichever lasts
      if ((p.localStumble ?? 0) > 0) {
        p.localStumble = Math.max(0, (p.localStumble ?? 0) - dt);
        p.stumble = Math.max(0, p.stumble - dt);
      } else {
        p.stumble = r[10] / 10;
        p.stumbleMax = r[11] / 10;
      }
    }
    for (const id of [...this.puppets.keys()]) if (!recs.has(id)) this.puppets.delete(id);
    this.peds = [...this.puppets.values()];
  }

  /** An NPC shown from the host's game becomes one of mine (its path found from where it is). */
  private adopt(p: Ped): boolean {
    if (p.stumble > 0 || p.crossing) return false;
    p.localStumble = 0;
    p.avoid = 0;
    if (p.kind === 'walker' || p.kind === 'jogger') {
      // On the sidewalk ring of a block: which side, how far along
      const bx = blockCenterOf(p.x), bz = blockCenterOf(p.z);
      const L = RING * 2;
      const sides = [
        { d: Math.abs(p.z - (bz + RING)), u: p.x - (bx - RING), h: Math.PI / 2 },
        { d: Math.abs(p.x - (bx + RING)), u: L + (bz + RING - p.z), h: Math.PI },
        { d: Math.abs(p.z - (bz - RING)), u: 2 * L + (bx + RING - p.x), h: -Math.PI / 2 },
        { d: Math.abs(p.x - (bx - RING)), u: 3 * L + (p.z - (bz - RING)), h: 0 },
      ].sort((a, b) => a.d - b.d);
      const side = sides[0];
      if (side.d > 1.5) return false;
      p.bx = bx;
      p.bz = bz;
      p.u = ((side.u % PERIM) + PERIM) % PERIM;
      p.dirU = Math.cos(p.heading - side.h) >= 0 ? 1 : -1;
      p.y = SIDEWALK_HEIGHT;
      if (!p.speed) p.speed = p.kind === 'jogger' ? 3 : 1.3;
      return true;
    }
    const sx = Math.sin(p.heading), cz = Math.cos(p.heading);
    const alongX = Math.abs(Math.abs(sx) - 1) < 0.05, alongZ = Math.abs(Math.abs(cz) - 1) < 0.05;
    if (!alongX && !alongZ) return false; // in the middle of a turn
    const axis: 'x' | 'z' = alongX ? 'x' : 'z';
    const dir: 1 | -1 = alongX ? (sx > 0 ? 1 : -1) : cz > 0 ? 1 : -1;
    const road = Math.round((axis === 'x' ? p.z : p.x) / BLOCK_SIZE) * BLOCK_SIZE;
    if (Math.abs(road) > CITY_HALF) return false;
    p.axis = axis;
    p.dir = dir;
    p.road = road;
    p.s = axis === 'x' ? p.x : p.z;
    p.laneOff = axis === 'x' ? (p.z - road) * dir : (road - p.x) * dir;
    const top = HOVERBOARD_MODELS.find((b) => b.id === p.boardId)?.maxSpeedKmh ?? 25;
    p.cruise = p.kind === 'hoverboarder' ? Math.max(3, Math.min(top * 0.8, p.onRoad ? 48 : 36) / 3.6) : Math.max(5, p.v || 6);
    p.speed = p.cruise;
    p.turn = null;
    p.planPath = null;
    p.plan = 'straight';
    p.planKey = '';
    p.tu = 0;
    p.stopDone = '';
    p.stopWait = 0;
    p.yieldKey = '';
    p.y = 0;
    return true;
  }

  getPositions(): { x: number; z: number; kind: Kind; heading: number }[] {
    return this.peds.map((p) => ({ x: p.x, z: p.z, kind: p.kind, heading: p.heading }));
  }

  /** People on foot (the autopilot stops for them). */
  getWalkers(): { x: number; z: number }[] {
    return this.peds.filter((p) => p.kind === 'walker' || p.kind === 'jogger').map((p) => ({ x: p.x, z: p.z }));
  }

  /** Riders (bikes, hoverboards) as moving vehicles for the traffic and the autopilot. */
  getRiders(): MovingThing[] {
    return this.peds.filter((p) => p.kind === 'cyclist' || p.kind === 'hoverboarder').map((p) => ({ x: p.x, z: p.z, heading: p.heading, speed: p.v }));
  }

  /** Turns, falls and left turns that gave way since the start (tests). */
  getRiderStats() {
    return { ...this.riderStats };
  }

  /** Shop board ridden by each NPC hoverboarder, autopilot or not (tests). */
  getRiderBoards(): { boardId: number; onRoad: boolean; laneOff: number; cruiseKmh: number; x: number; z: number; heading: number; pilot: 'auto' | 'manual'; turning: boolean; fallen: boolean; v: number }[] {
    return this.peds.filter((p) => p.kind === 'hoverboarder').map((p) => ({
      boardId: p.boardId, onRoad: p.onRoad, laneOff: p.laneOff, cruiseKmh: p.cruise * 3.6, x: p.x, z: p.z, heading: p.heading,
      pilot: p.pilot, turning: Boolean(p.turn), fallen: p.stumbleMax > 2 && p.stumble > 0, v: p.v,
    }));
  }
}
