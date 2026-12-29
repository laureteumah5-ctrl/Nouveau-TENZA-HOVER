// The A1 highway and everything round it outside the city (data/highway.ts):
// the access road and the cloverleaf, 15 km of carriageways over light hills,
// the rest areas, the way down to Les Érables, the countryside (forests,
// fields), the fence round the city.
//
// Collisions are all there from the start (rails, barriers, fences: light
// data). What is seen is built in pieces as the rider comes near and freed
// when left behind: the highway in stretches of 250 m, the interchange, each
// rest area and the end as pieces of their own. Each piece has its own origin
// (coordinates stay small 12 km from the city).
import * as THREE from 'three';
import { CITY_FENCE, CITY_HALF, ROAD_HALF } from '../../data/world';
import {
  ACCESS_HALF, ACCESS_ROAD, DECK_HALF, EXIT_ROAD, HW_FENCE, HW_RAIL, HW_KM0, HW_LENGTH, HW_MEDIAN_HALF, IC, IC_ZONE,
  MEDIAN_END_S, OVERPASSES, REST, REST_AREAS, REST_ROADS, ROUNDABOUT, ROUNDABOUT_ROAD, SLIP_ROADS, TUNNEL_NORTH_S, TUNNEL_PORTAL_S, HW_START, NORTH_ROAD,
  hwFenceAt, hwFrame, hwHeight, hwKm, hwLineAt, hwPavedHalf, hwPoint, hwPoint3, hwProject, landUse, noise2, restBays, restParkedCars, restHeading, restLaneW, restPoint,
  roadsAt, smoothstep, terrainHeight, UT, UTURNS, utSW, type P3, type UTurn, type RestArea, type RoadDef,
  restKm, utFence,
} from '../../data/highway';
import { CHUNK, CHUNKS, CHUNK_FIRST, FENCE_HEIGHT, GATE_OPENING, MEDIAN_HEIGHT, RAIL_HEIGHT, RAIL_RUNS, ROUNDABOUT_ISLAND, type RailRun } from '../../data/outerRails';
import { RADARS } from '../../data/radars';
import { ERABLES, insideErables } from '../../data/erables';
import { insideResidential } from '../../data/residential';
import { CollisionWorld } from '../engine/CollisionSystem';
import { composeMatrix, makeInstanced } from './geometry';
import { ROAD_SIGNS, type SignKind } from './roadSigns';
import { speedSignSpots } from './SpeedSignBuilder';
import { createGrassTexture, createRoadSignTexture, createSidewalkTexture } from './textures';

export interface HighwayBuildResult {
  group: THREE.Group;
  lightHeads: THREE.Vector3[];
  surfaceMaterial: THREE.MeshStandardMaterial;
  /** The land round the roads (it whitens under the snow). */
  landMaterials: THREE.MeshStandardMaterial[];
  railGlowMaterial: THREE.MeshStandardMaterial;
  lampMaterial: THREE.MeshBasicMaterial;
  /** Builds the pieces coming into view and frees those left behind (every frame). */
  update(x: number, z: number, viewDistance: number): void;
  /** Pieces built right now. */
  built(): number;
}

export type V3 = [number, number, number];
export type RGB = [number, number, number];
export const rgb = (hex: number): RGB => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
const C = {
  asphalt: rgb(0x23262c), median: rgb(0x474c55), line: rgb(0xe9edf2), barrier: rgb(0x9aa3ad), concrete: rgb(0x6b7280), dark: rgb(0x1e293b),
  verge: rgb(0x3a7a30), fence: rgb(0x3f4b45), pole: rgb(0x334155), parking: rgb(0x33373f), walk: rgb(0xb8bcc4), hover: rgb(0x22d3ee),
  wall: rgb(0xe8dfcf), roof: rgb(0x8a4b3a), wood: rgb(0x8b6b4a), bin: rgb(0x2f6b4a), glass: rgb(0x9bd3e6), mound: rgb(0x3a7a30),
};
/** Solar panels' glass. */
const SOLAR: RGB = rgb(0x1d4ed8);
/** Colours of the land: forest floor, meadow, wheat, rape, ploughed earth. */
const LAND: Record<string, RGB> = { forest: rgb(0x2f6a2c), meadow: rgb(0x4f9a3a), wheat: rgb(0xb89f45), rape: rgb(0xc2b230), ploughed: rgb(0x6b4f30) };
const BROADLEAF = [0x4f9a3d, 0x5aaa46, 0x3f8a3a, 0x6bb850, 0x4a9440];
const CONIFER = [0x2f6b3a, 0x29603a, 0x3a7a42];

/** Triangles with a colour per vertex, in the coordinates of a piece (its origin taken off). */
export class Buf {
  pos: number[] = [];
  col: number[] = [];
  /** Texture coordinates, two per vertex (0 unless the surface is textured). */
  uv: number[] = [];
  constructor(private ox: number, private oz: number) {}
  /** Quad a→b→c→d, turned to face `hint` (up by default); `uvs`: the texture coordinates of a, b, c, d. */
  quad(a: V3, b: V3, c: V3, d: V3, color: RGB, hint: V3 = [0, 1, 0], uvs?: [number, number][]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const n = (uy * vz - uz * vy) * hint[0] + (uz * vx - ux * vz) * hint[1] + (ux * vy - uy * vx) * hint[2];
    const P = [a, b, c, d];
    const order = n >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 3, 2, 0, 2, 1];
    for (const k of order) {
      const p = P[k];
      this.pos.push(p[0] - this.ox, p[1], p[2] - this.oz);
      this.col.push(color[0], color[1], color[2]);
      const t = uvs ? uvs[k] : [0, 0];
      this.uv.push(t[0], t[1]);
    }
  }
  /** Surface between two lines of points (same count), `lift` above them. */
  strip(L: P3[], R: P3[], color: RGB, lift = 0, hint: V3 = [0, 1, 0]) {
    for (let i = 0; i + 1 < L.length; i++) {
      this.quad([L[i].x, L[i].y + lift, L[i].z], [L[i + 1].x, L[i + 1].y + lift, L[i + 1].z], [R[i + 1].x, R[i + 1].y + lift, R[i + 1].z], [R[i].x, R[i].y + lift, R[i].z], color, hint);
    }
  }
  /**
   * Textured surface between two lines: u runs across it (0 on L, 1 on R: one
   * texture is as wide as the surface), v along it (1 per `len` m: the texture repeats).
   */
  stripUV(L: P3[], R: P3[], color: RGB, lift: number, len: number) {
    let s = 0;
    for (let i = 0; i + 1 < L.length; i++) {
      const v0 = s / len;
      s += Math.hypot(L[i + 1].x - L[i].x, L[i + 1].z - L[i].z);
      const v1 = s / len;
      this.quad([L[i].x, L[i].y + lift, L[i].z], [L[i + 1].x, L[i + 1].y + lift, L[i + 1].z], [R[i + 1].x, R[i + 1].y + lift, R[i + 1].z], [R[i].x, R[i].y + lift, R[i].z], color, [0, 1, 0], [[0, v0], [0, v1], [1, v1], [1, v0]]);
    }
  }
  /** Wall along a line: from h0 to h1 above its points (floor: from that height instead of h0), `halfT` thick. */
  wall(pts: P3[], halfT: number, h0: number, h1: number, color: RGB, floor?: number) {
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1e-6;
      const nx = (-(b.z - a.z) / l) * halfT, nz = ((b.x - a.x) / l) * halfT;
      const a0 = floor ?? a.y + h0, b0 = floor ?? b.y + h0, a1 = a.y + h1, b1 = b.y + h1;
      this.quad([a.x + nx, a0, a.z + nz], [b.x + nx, b0, b.z + nz], [b.x + nx, b1, b.z + nz], [a.x + nx, a1, a.z + nz], color, [nx, 0, nz]);
      this.quad([a.x - nx, a0, a.z - nz], [b.x - nx, b0, b.z - nz], [b.x - nx, b1, b.z - nz], [a.x - nx, a1, a.z - nz], color, [-nx, 0, -nz]);
      this.quad([a.x + nx, a1, a.z + nz], [b.x + nx, b1, b.z + nz], [b.x - nx, b1, b.z - nz], [a.x - nx, a1, a.z - nz], color);
    }
  }
  /** Box of size (w, h, d) standing on (cx, y0, cz), turned by ry. */
  box(cx: number, y0: number, cz: number, w: number, h: number, d: number, ry: number, color: RGB, top: RGB = color) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const P = (lx: number, y: number, lz: number): V3 => [cx + lx * c + lz * s, y, cz - lx * s + lz * c];
    const x = w / 2, z = d / 2, y1 = y0 + h;
    const faces: [V3, V3, V3, V3, V3][] = [
      [P(-x, y0, z), P(x, y0, z), P(x, y1, z), P(-x, y1, z), [s, 0, c]],
      [P(x, y0, -z), P(-x, y0, -z), P(-x, y1, -z), P(x, y1, -z), [-s, 0, -c]],
      [P(x, y0, z), P(x, y0, -z), P(x, y1, -z), P(x, y1, z), [c, 0, -s]],
      [P(-x, y0, -z), P(-x, y0, z), P(-x, y1, z), P(-x, y1, -z), [-c, 0, s]],
    ];
    for (const f of faces) this.quad(f[0], f[1], f[2], f[3], color, f[4]);
    this.quad(P(-x, y1, z), P(x, y1, z), P(x, y1, -z), P(-x, y1, -z), top);
    this.quad(P(-x, y0, z), P(x, y0, z), P(x, y0, -z), P(-x, y0, -z), color, [0, -1, 0]);
  }
  mesh(material: THREE.Material, shadows = false): THREE.Mesh | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, material);
    m.receiveShadow = shadows;
    return m;
  }
}

/** The faces of the signs built now: one texture per text (freed with their piece). */
const faces = new Map<string, THREE.MeshBasicMaterial>();
function signFace(kind: SignKind, title: string, subtitle: string, color: string): THREE.MeshBasicMaterial {
  const k = `${title}|${subtitle}|${color}|${kind.tw}|${kind.th}`;
  let m = faces.get(k);
  if (!m) {
    faces.set(k, (m = new THREE.MeshBasicMaterial({ map: createRoadSignTexture(title, subtitle, color, kind), toneMapped: false })));
    m.name = k;
  }
  return m;
}
/** (another sign with the same text still up: three.js sends the texture again) */
function freeFace(m: THREE.MeshBasicMaterial) {
  if (faces.get(m.name) === m) faces.delete(m.name);
  m.map?.dispose();
  m.dispose();
}
const km = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(m % 1000 === 0 ? 0 : 1).replace('.', ',')} km` : `${Math.round(m)} m`);

interface Piece { x: number; z: number; r: number; build: () => THREE.Group; group: THREE.Group | null }

/** Lamps of a rest area: along its pavement. */
/** Trees of a rest area (on its lawn; they stop the board). */
function restTrees(r: RestArea): P3[] {
  const out: P3[] = [];
  for (let i = 0; i < 26; i++) {
    const t = -150 + ((i * 97) % 300) + (noise2(i * 3.1, r.s) - 0.5) * 10;
    const w = Math.abs(t) < 12 ? 80 : 62 + noise2(i * 1.7 + 5, r.s * 0.01) * 24;
    if (w > hwFenceAt(r.s + r.side * t, r.side) - 4 || w < restLaneW(t) + 8) continue;
    out.push(restPoint(r, t, w));
  }
  return out;
}

export function buildHighway(
  scene: THREE.Scene, collisions: CollisionWorld,
  opts: { shadows: boolean; lightPoolMaterial?: THREE.Material; detail?: number },
): HighwayBuildResult {
  const group = new THREE.Group();
  group.name = 'highway';
  scene.add(group);
  const detail = opts.detail ?? 1;

  // --- Materials (shared by every piece) --------------------------------------------------------
  const surfaceMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.05 });
  // The carriageways: the highway's own road texture (lanes, edge lines, tyre wear), repeated along the road
  // The carriageways: the road texture of the A1 (public/textures, from the "Road texture"
  // model by DaveTse, CC-BY-4.0): colour, relief (normal map) and roughness; plain dark tarmac
  // until it has loaded. Each half of it (a carriageway, its lines) is laid on one carriageway.
  const tarmacMaterial = new THREE.MeshStandardMaterial({ color: 0x3a3c40, roughness: 0.82, metalness: 0 });
  loadRoadTextures(tarmacMaterial);
  const sceneryMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
  const grassTex = createGrassTexture();
  const landMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  const railGlowMaterial = new THREE.MeshStandardMaterial({ color: 0x0891b2, emissive: 0x06b6d4, emissiveIntensity: 1.2, roughness: 0.3 });
  const lampMaterial = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5b4632, roughness: 1 });
  const crownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true });
  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.34, 3, 5).translate(0, 1.5, 0);
  const leafGeo = new THREE.IcosahedronGeometry(2.6, 0).scale(1, 0.9, 1).translate(0, 5, 0);
  const firGeo = new THREE.ConeGeometry(2.1, 7.5, 7).translate(0, 5.6, 0);
  const poolGeo = new THREE.PlaneGeometry(22, 22).rotateX(-Math.PI / 2);
  /** (the highway's: one wide pool per carriageway under each pole, they overlap along the road) */
  const widePoolGeo = new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2);

  // --- The ground far and wide: one plane that follows the rider ------------------------------
  const FAR = 9000;
  grassTex.repeat.set(FAR / 7.5, FAR / 7.5);
  const far = new THREE.Mesh(
    new THREE.PlaneGeometry(FAR, FAR, 24, 24).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1, color: 0x7fa372, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4 }),
  );
  far.position.y = -0.04;
  far.receiveShadow = opts.shadows;
  group.add(far);

  // --- Round the city: the concrete verge and the fence (open at the east gate) ----------------
  {
    const vergeTex = createSidewalkTexture();
    vergeTex.repeat.set(200, 4);
    const vergeMat = new THREE.MeshStandardMaterial({ map: vergeTex, roughness: 0.9, color: 0xb8bcc4 });
    const e = CITY_HALF + ROAD_HALF + 7;
    for (const [x, z, w, d] of [[0, e, 1252, 14], [0, -e, 1252, 14], [e, 0, 14, 1224], [-e, 0, 14, 1224]] as const) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), vergeMat);
      m.position.set(x, -0.005, z);
      m.receiveShadow = opts.shadows;
      group.add(m);
    }
    const F = CITY_FENCE, g = GATE_OPENING.half;
    const P = (x: number, z: number): P3 => ({ x, y: 0, z });
    const sides = [
      [P(-F, -F), P(F, -F)], [P(-F, F), P(F, F)], [P(-F, -F), P(-F, F)],
      [P(F, -F), P(F, -g)], [P(F, g), P(F, F)],
      // (from the fence in to the edge of the access road, on both sides of the gate)
      [P(F, -g), P(GATE_OPENING.x, -g)], [P(F, g), P(GATE_OPENING.x, g)],
    ];
    const b = new Buf(0, 0), gl = new Buf(0, 0);
    for (const pts of sides) {
      b.wall(pts, 0.25, 0, 1.0, C.barrier);
      gl.wall(pts, 0.12, 1.0, 1.12, C.line);
      collisions.addPolyline(pts, 0.3, 50, 'rail');
    }
    const m = b.mesh(sceneryMaterial, opts.shadows), q = gl.mesh(railGlowMaterial);
    if (m) group.add(m);
    if (q) group.add(q);
  }

  // --- Collisions: every rail, barrier and fence, the roundabout's island, the rest areas ------
  for (const run of RAIL_RUNS) {
    const h = run.tall ? 60 : run.kind === 'median' ? MEDIAN_HEIGHT : run.kind === 'fence' ? FENCE_HEIGHT : RAIL_HEIGHT;
    const r = run.kind === 'median' ? 0.4 : 0.3;
    for (let i = 0; i + 1 < run.pts.length; i++) {
      const a = run.pts[i], b = run.pts[i + 1];
      collisions.addSegment(a.x, a.z, b.x, b.z, r, Math.max(a.y, b.y) + h, run.kind === 'rail' || run.kind === 'median' ? 'rail' : 'barrier', run.deck ? Math.min(a.y, b.y) - 0.7 : undefined);
    }
  }
  collisions.addCircle(ROUNDABOUT_ISLAND.x, ROUNDABOUT_ISLAND.z, ROUNDABOUT_ISLAND.r, 1.2, 'barrier');
  const kioskCorners = (r: RestArea): P3[] => {
    const k = REST.kiosk;
    return [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([a, b]) => restPoint(r, k.t + a * k.halfT, k.w + b * k.halfW));
  };
  for (const r of REST_AREAS) {
    const y = hwHeight(r.s);
    collisions.addPolyline(kioskCorners(r), 0.3, y + 4, 'building');
    for (const t of restTrees(r)) collisions.addCircle(t.x, t.z, 0.45, t.y + 6, 'tree');
    for (const c of restParkedCars()) {
      if (c.area !== r.id) continue;
      const fx = Math.sin(c.heading) * 1.3, fz = Math.cos(c.heading) * 1.3;
      collisions.addSegment(c.x - fx, c.z - fz, c.x + fx, c.z + fz, 0.95, c.y + 1.5, 'prop');
    }
  }

  // The U-turns' bridges: their piers (passed under by nobody: they stand between the roads) and abutments
  for (const u of UTURNS) {
    const f = hwFrame(u.s);
    for (const w of UT.piers) {
      const p = hwPoint(u.s, u.dir * w);
      collisions.addSegment(p.x - f.fx * (UT.half - 0.8), p.z - f.fz * (UT.half - 0.8), p.x + f.fx * (UT.half - 0.8), p.z + f.fz * (UT.half - 0.8), 0.65, hwHeight(u.s) + UT.lift - 0.8, 'building');
    }
    for (const w of [UT.deck0 + 0.4, UT.deck1 - 0.4]) {
      const p = hwPoint(u.s, u.dir * w);
      collisions.addSegment(p.x - f.fx * UT.half, p.z - f.fz * UT.half, p.x + f.fx * UT.half, p.z + f.fz * UT.half, 0.45, hwHeight(u.s) + UT.lift - 0.05, 'building');
    }
  }

  // --- Lights: no lamp posts along the highway (its own lights are the cars' and the city's)
  const lightHeads: THREE.Vector3[] = [];

  // --- Shared bits of the pieces ----------------------------------------------------------------
  const finish = (g: THREE.Group, o: { x: number; z: number }, parts: { road?: Buf; tarmac?: Buf; scenery?: Buf; land?: Buf; glow?: Buf; lamp?: Buf }) => {
    g.position.set(o.x, 0, o.z);
    const add = (b: Buf | undefined, mat: THREE.Material, cast = false) => {
      const m = b?.mesh(mat, opts.shadows);
      if (!m) return;
      m.castShadow = cast && opts.shadows;
      g.add(m);
    };
    add(parts.land, landMaterial);
    add(parts.road, surfaceMaterial);
    add(parts.tarmac, tarmacMaterial);
    add(parts.scenery, sceneryMaterial, true);
    add(parts.glow, railGlowMaterial);
    add(parts.lamp, lampMaterial);
    return g;
  };
  const rails = (zone: RailRun['zone'], scenery: Buf, glow: Buf, keep?: (run: RailRun) => boolean) => {
    for (const run of RAIL_RUNS) {
      if (run.zone !== zone || (keep && !keep(run))) continue;
      if (run.kind === 'rail') {
        scenery.wall(run.pts, 0.25, run.deck ? -0.7 : 0, RAIL_HEIGHT, C.barrier);
        glow.wall(run.pts, 0.12, RAIL_HEIGHT, RAIL_HEIGHT + 0.1, C.line);
      } else if (run.kind === 'median') {
        scenery.wall(run.pts, 0.35, 0, MEDIAN_HEIGHT, C.barrier);
        glow.wall(run.pts, 0.17, MEDIAN_HEIGHT, MEDIAN_HEIGHT + 0.12, C.line);
      } else if (run.kind === 'fence') {
        for (const p of run.pts) scenery.box(p.x, p.y, p.z, 0.14, FENCE_HEIGHT, 0.14, 0, C.fence);
        scenery.wall(run.pts, 0.03, FENCE_HEIGHT - 0.12, FENCE_HEIGHT - 0.04, C.fence);
        scenery.wall(run.pts, 0.03, FENCE_HEIGHT * 0.5, FENCE_HEIGHT * 0.5 + 0.06, C.fence);
      }
    }
  };
  const pools = (g: THREE.Group, o: { x: number; z: number }, heads: { x: number; y: number; z: number }[], geo = poolGeo) => {
    if (!opts.lightPoolMaterial || !heads.length) return;
    const m = makeInstanced(geo, opts.lightPoolMaterial, heads.map((p) => composeMatrix(p.x - o.x, p.y + 0.06, p.z - o.z)), undefined, { castShadow: false });
    if (m) {
      m.renderOrder = 2;
      g.add(m);
    }
  };
  /**
   * A sign (roadSigns.ts) facing the traffic that goes `heading`, standing at (x, z), the road at height y. Its back and
   * posts go with the scenery. `front`: how far before (x, z) its plate is; `foot`: how far below the road its posts go.
   */
  const sign = (
    g: THREE.Group, o: { x: number; z: number }, b: Buf, x: number, y: number, z: number, heading: number, kind: SignKind,
    title: string, subtitle: string, color: string, { posts = [], front = 0, foot = 0 }: { posts?: number[]; front?: number; foot?: number } = {},
  ) => {
    const ry = heading + Math.PI, nx = Math.sin(ry), nz = Math.cos(ry), at = (d: number, u = 0): [number, number] => [x + nx * d + nz * u, z + nz * d - nx * u];
    const { w, h, up } = kind;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), signFace(kind, title, subtitle, color));
    const [fx, fz] = at(front + 0.08);
    face.position.set(fx - o.x, y + up, fz - o.z);
    face.rotation.y = ry;
    face.name = 'road-sign';
    // (read by the tests)
    face.userData = { kind, title, subtitle, posts: posts.map((u) => at(front - 0.17, u)) };
    g.add(face);
    const [bx, bz] = at(front);
    b.box(bx, y + up - h / 2 - 0.1, bz, w + 0.2, h + 0.2, 0.12, ry, C.dark);
    for (const [px, pz] of face.userData.posts as [number, number][]) b.box(px, y - foot, pz, 0.24, foot + up + h * 0.3, 0.22, ry, C.dark);
  };
  /** A sign on two posts beside a road, its near edge `edge` m to the right of the line through (x, z). */
  const panel = (g: THREE.Group, o: { x: number; z: number }, b: Buf, x: number, y: number, z: number, heading: number, edge: number, title: string, subtitle: string, color: string, foot = 0) => {
    const off = edge + 0.1 + ROAD_SIGNS.panel.w / 2;
    sign(g, o, b, x - Math.cos(heading) * off, y, z + Math.sin(heading) * off, heading, ROAD_SIGNS.panel, title, subtitle, color, { posts: [-3.2, 3.2], foot });
  };
  /** Trees: where to stand (x, y, z), a size, conifer or not. */
  const forest = (g: THREE.Group, o: { x: number; z: number }, trees: { x: number; y: number; z: number; k: number; fir: boolean }[]) => {
    if (!trees.length) return;
    const mat = (t: { x: number; y: number; z: number; k: number }) => composeMatrix(t.x - o.x, t.y, t.z - o.z, t.k * 40, t.k, t.k * (0.85 + (t.k * 7.3) % 0.4), t.k);
    const tr = makeInstanced(trunkGeo, trunkMat, trees.map(mat), undefined, { castShadow: false });
    if (tr) g.add(tr);
    for (const fir of [false, true]) {
      const list = trees.filter((t) => t.fir === fir);
      const pal = fir ? CONIFER : BROADLEAF;
      const m = makeInstanced(fir ? firGeo : leafGeo, crownMat, list.map(mat), list.map((t, i) => new THREE.Color(pal[(i + Math.floor(t.k * 31)) % pal.length])), { castShadow: opts.shadows });
      if (m) g.add(m);
    }
  };
  /** May a tree stand at (x, z)? Not in town, on a road, inside the fences, nor in Les Érables. */
  const hits: ReturnType<typeof roadsAt> = [];
  const treeOk = (x: number, z: number, own = false): boolean => {
    if (Math.max(Math.abs(x), Math.abs(z)) < CITY_FENCE + 40) return false;
    if (insideErables(x, z, 50) || insideResidential(x, z, 30)) return false;
    if (roadsAt(x, z, hits, 9).length) return false;
    if (!own) {
      const p = hwProject(x, z, false);
      if (p && Math.abs(p.off) < hwFenceAt(p.s, p.off >= 0 ? 1 : -1) + 6) return false;
    }
    const u = x - IC.x, v = z - IC.z;
    return !(Math.abs(u) < HW_FENCE + 6 && Math.abs(v) < IC_ZONE.south) ;
  };

  // --- A stretch of highway ------------------------------------------------------------------------
  /** Height of the land at (s, off) as drawn: the road's level inside the fence, hills beyond, down to the plain far off. */
  const landY = (s: number, off: number): number => {
    const side = off >= 0 ? 1 : -1, d = Math.abs(off), fence = hwFenceAt(s, side);
    if (d <= fence + 4) return hwHeight(s) - 0.03;
    const p = hwPoint(s, off);
    const y = terrainHeight(s, off) * (1 - smoothstep(480, 900, d - fence)) * smoothstep(660, 900, Math.max(Math.abs(p.x), Math.abs(p.z)));
    return y < 0.03 ? -0.4 : y;
  };
  const line = (s0: number, s1: number, off: (s: number) => number, step = 5): P3[] => {
    const n = Math.max(1, Math.ceil((s1 - s0) / step));
    const out: P3[] = [];
    for (let i = 0; i <= n; i++) {
      const s = s0 + ((s1 - s0) * i) / n;
      out.push(hwPoint3(s, off(s)));
    }
    return out;
  };
  const stretch = (k: number): THREE.Group => {
    const s0 = Math.max(HW_START, k * CHUNK), s1 = Math.min(HW_LENGTH, k * CHUNK + CHUNK);
    const o = hwPoint((s0 + s1) / 2, 0);
    const g = new THREE.Group();
    const road = new Buf(o.x, o.z), scenery = new Buf(o.x, o.z), land = new Buf(o.x, o.z), glow = new Buf(o.x, o.z), lamp = new Buf(o.x, o.z);
    const tarmac = new Buf(o.x, o.z);
    const a0 = s0;
    // Carriageways (textured: the lines are painted in the texture), the central strip
    carriageways(tarmac, a0, s1);
    if (a0 < MEDIAN_END_S) {
      const e = Math.min(s1, MEDIAN_END_S);
      road.strip(line(a0, e, () => -HW_MEDIAN_HALF), line(a0, e, () => HW_MEDIAN_HALF), C.median, 0.035);
    }
    for (const sd of [1, -1]) {
      // Verge up to the fence
      land.strip(line(a0, s1, (s) => sd * hwPavedHalf(s), 10), line(a0, s1, (s) => sd * (hwFenceAt(s, sd as 1 | -1) + 4), 10), C.verge, -0.01);
    }
    rails(k, scenery, glow);
    // Kilometre posts, every 500 m on both sides
    for (let s = Math.ceil(a0 / 500) * 500; s < s1; s += 500) {
      const north = s < TUNNEL_NORTH_S - 200 && s > HW_START + 300;
      if (!north && (s < HW_KM0 + 400 || s > HW_LENGTH - 300)) continue;
      const f = hwFrame(s);
      for (const sd of [1, -1]) {
        const x = f.x + f.rx * sd * 15.6, z = f.z + f.rz * sd * 15.6;
        if (roadsAt(x, z, hits, 1).length) continue; // (a slip road there)
        scenery.box(x, f.y, z, 0.3, 1.1, 0.12, f.h, C.line, rgb(0xdc2626));
        // (in front of the pole of a speed sign standing there)
        sign(g, o, scenery, x, f.y, z, sd > 0 ? f.h : f.h + Math.PI, ROAD_SIGNS.kmPost, north ? 'A1 NORD' : 'A1', `km ${Math.abs(hwKm(s)).toFixed(1).replace('.', ',')}`, '#38bdf8', { front: 0.25 });
      }
    }
    // The land beyond the fence: hills, fields and forests
    if ((s1 > 900 && s0 < 15300) || (s0 < -700 && s1 > HW_START)) {
      const cols = [4, 20, 50, 95, 150, 220, 310, 430, 580, 760, 900];
      const rows = Math.round((s1 - s0) / 25);
      for (const sd of [1, -1] as const) {
        const grid: P3[][] = [];
        for (let i = 0; i <= rows; i++) {
          const s = s0 + ((s1 - s0) * i) / rows, fence = hwFenceAt(s, sd);
          grid.push(cols.map((c) => {
            const off = sd * (fence + c), p = hwPoint(s, off);
            return { x: p.x, y: landY(s, off), z: p.z };
          }));
        }
        for (let i = 0; i < rows; i++) for (let j = 0; j + 1 < cols.length; j++) {
          const a = grid[i][j], b = grid[i + 1][j], c = grid[i + 1][j + 1], d = grid[i][j + 1];
          if (Math.max(a.y, b.y, c.y, d.y) < 0) continue;
          const cx = (a.x + c.x) / 2, cz = (a.z + c.z) / 2;
          const base = LAND[landUse(cx, cz)], n = 0.9 + noise2(cx / 23, cz / 23) * 0.2;
          land.quad([a.x, a.y, a.z], [b.x, b.y, b.z], [c.x, c.y, c.z], [d.x, d.y, d.z], [base[0] * n, base[1] * n, base[2] * n]);
        }
      }
    }
    // Trees: forests where the land says so, a few in the meadows
    {
      const trees: { x: number; y: number; z: number; k: number; fir: boolean }[] = [];
      const reach = 180 + 240 * detail, cell = detail < 0.6 ? 22 : 16;
      for (const sd of [1, -1] as const) {
        for (let s = s0 + cell / 2; s < s1; s += cell) {
          for (let d = hwFenceAt(s, sd) + 9; d < reach; d += cell) {
            const j1 = noise2(s * 0.37 + d, d * 0.91 + sd * 9), j2 = noise2(d * 0.53 - s, s * 0.29 + sd * 3);
            const off = sd * (d + (j1 - 0.5) * cell * 0.8), ss = s + (j2 - 0.5) * cell * 0.8;
            const p = hwPoint(ss, off);
            const use = landUse(p.x, p.z);
            const want = use === 'forest' ? 0.85 : use === 'meadow' ? 0.05 : 0;
            if (j1 * 0.999 > want * detail + (use === 'forest' ? 0.1 : 0) || !treeOk(p.x, p.z, true)) continue;
            trees.push({ x: p.x, y: Math.max(-0.04, landY(ss, off)) - 0.1, z: p.z, k: 0.8 + j2 * 0.7, fir: noise2(p.x / 140, p.z / 140) > 0.55 });
          }
        }
      }
      forest(g, o, trees);
    }
    // Country roads crossing over
    for (const op of OVERPASSES) {
      if (op.s < s0 || op.s >= s1) continue;
      const y = hwHeight(op.s) + op.clearance;
      const across = (ds: number, lift: number, reach = 70): P3[] => [hwPoint(op.s + ds, -reach), hwPoint(op.s + ds, reach)].map((p) => ({ x: p.x, y: y + lift, z: p.z }));
      scenery.strip(across(-4.6, 0.8), across(4.6, 0.8), C.asphalt);
      scenery.strip(across(-4.6, 0), across(4.6, 0), C.concrete, 0, [0, -1, 0]);
      for (const ds of [-4.6, 4.6]) scenery.wall(across(ds, 0), 0.2, 0, 1.8, C.barrier);
      const f = hwFrame(op.s);
      for (const off of [0, -19, 19]) scenery.box(f.x + f.rx * off, f.y, f.z + f.rz * off, 1.3, op.clearance, 7.5, f.h, C.concrete);
      // (earth banks carrying the road down to the fields on both sides)
      for (const sd of [1, -1]) {
        const top = (ds: number): P3 => ({ ...hwPoint(op.s + ds, sd * 70), y: y + 0.8 }), foot = (ds: number): P3 => ({ ...hwPoint(op.s + ds, sd * 170), y: Math.max(0, landY(op.s, sd * 170)) });
        land.strip([top(-4.6), foot(-12)], [top(4.6), foot(12)], C.verge);
        land.quad([top(-4.6).x, y + 0.8, top(-4.6).z], [foot(-12).x, foot(-12).y, foot(-12).z], [hwPoint(op.s - 30, sd * 70).x, hwHeight(op.s), hwPoint(op.s - 30, sd * 70).z], [top(-4.6).x, y + 0.8, top(-4.6).z], C.verge, [0, 1, -0.2]);
        land.quad([top(4.6).x, y + 0.8, top(4.6).z], [foot(12).x, foot(12).y, foot(12).z], [hwPoint(op.s + 30, sd * 70).x, hwHeight(op.s), hwPoint(op.s + 30, sd * 70).z], [top(4.6).x, y + 0.8, top(4.6).z], C.verge, [0, 1, 0.2]);
      }
      // (its name on each face, over the carriageway that comes)
      for (const sd of [1, -1]) sign(g, o, scenery, f.x - f.fx * sd * 4.9 + f.rx * sd * 8.4, y, f.z - f.fz * sd * 4.9 + f.rz * sd * 8.4, sd > 0 ? f.h : f.h + Math.PI, ROAD_SIGNS.overpass, op.name, '', '#e2e8f0');
    }
    // Signs of this stretch
    for (const sg of SIGNS) {
      if (sg.s < s0 || sg.s >= s1) continue;
      const f = hwFrame(sg.s), heading = sg.side > 0 ? f.h : f.h + Math.PI;
      if (sg.gantry) {
        // over the carriageway: a beam from the central barrier to beyond the rail
        const mid = sg.side * 8.4, x = f.x + f.rx * mid, z = f.z + f.rz * mid;
        scenery.box(x, f.y + 8.2, z, 17.4, 0.6, 0.6, f.h, C.dark);
        for (const off of [sg.side * 0.2, sg.side * 16.6]) scenery.box(f.x + f.rx * off, f.y, f.z + f.rz * off, 0.45, 8.2, 0.45, f.h, C.dark);
        sign(g, o, scenery, x, f.y, z, heading, ROAD_SIGNS.gantry, sg.title, sg.subtitle, sg.color, { front: 0.4 });
      } else {
        // (between the guard rail and the fence)
        panel(g, o, scenery, f.x, f.y, f.z, heading, HW_RAIL + 0.1, sg.title, sg.subtitle, sg.color);
      }
    }
    if (s0 < TUNNEL_PORTAL_S && s1 > TUNNEL_NORTH_S) tunnel(g, o, scenery, lamp, land, Math.max(s0, TUNNEL_NORTH_S), Math.min(s1, TUNNEL_PORTAL_S));
    return finish(g, o, { road, tarmac, scenery, land, glow, lamp });
  };

  /** The tunnel north of the interchange, between its two portals (the A1 Nord goes on beyond it): the part of it from a to b. */
  const tunnel = (g: THREE.Group, o: { x: number; z: number }, scenery: Buf, lamp: Buf, land: Buf, a: number, b: number) => {
    const H = 7.6, W = 15.4, HILL = 11.5;
    for (const sd of [1, -1]) {
      scenery.wall(line(a, b, () => sd * W, 10), 0.4, 0, H, C.concrete);
      // the hill the tunnel goes through
      land.strip(line(a, b, () => sd * (W + 0.4), 20), line(a, b, () => sd * 70, 20), C.mound, HILL);
      land.strip(line(a, b, () => sd * 70, 20).map((p) => ({ ...p, y: HILL })), line(a, b, () => sd * 100, 20).map((p) => ({ ...p, y: -0.2 })), C.mound);
      for (let s = Math.ceil((a - TUNNEL_NORTH_S - 8) / 12) * 12 + TUNNEL_NORTH_S + 8; s < b - 4; s += 12) {
        const p = hwPoint(s, sd * 7.5), f = hwFrame(s);
        lamp.box(p.x, H - 0.25, p.z, 0.5, 0.12, 5, f.h, C.line);
      }
    }
    scenery.strip(line(a, b, () => -W - 0.4, 20), line(a, b, () => W + 0.4, 20), C.dark, H, [0, -1, 0]);
    land.strip(line(a, b, () => -W - 0.4, 20), line(a, b, () => W + 0.4, 20), C.mound, HILL);
    // the portals' faces, and their sloping fronts
    for (const ps of [TUNNEL_PORTAL_S, TUNNEL_NORTH_S]) {
      if (ps < a - 1 || ps > b + 1) continue;
      const f = hwFrame(ps), out = ps === TUNNEL_PORTAL_S ? f.h + Math.PI : f.h;
      scenery.box(f.x, H, f.z, 2 * W + 1.6, 3.9, 1.4, -f.h + Math.PI, C.concrete);
      for (const sd of [1, -1]) scenery.box(f.x + f.rx * sd * (W + 28), 0, f.z + f.rz * sd * (W + 28), 55, HILL, 1.4, -f.h + Math.PI, C.concrete);
      if (ps === TUNNEL_PORTAL_S) sign(g, o, scenery, f.x, 0, f.z, out, ROAD_SIGNS.tunnel, 'A1 NORD · TUNNEL', 'QUARTIER RÉSIDENTIEL · 20 km', '#22c55e', { front: 0.8 });
      else sign(g, o, scenery, f.x, 0, f.z, out, ROAD_SIGNS.tunnel, 'A1 · TUNNEL', 'CENTRE-VILLE · LES ÉRABLES', '#22c55e', { front: 0.8 });
    }
  };

  // --- Roads other than the carriageways ----------------------------------------------------------
  /** Both edges of a road, `half` from its centre line (lifted by `lift`). */
  const edgesOf = (pts: P3[], half: number, from = 0, to = pts.length - 1): [P3[], P3[]] => {
    const L: P3[] = [], R: P3[] = [];
    for (let i = from; i <= to; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], p = pts[i];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const nx = (-(b.z - a.z) / l) * half, nz = ((b.x - a.x) / l) * half;
      L.push({ x: p.x - nx, y: p.y, z: p.z - nz });
      R.push({ x: p.x + nx, y: p.y, z: p.z + nz });
    }
    return [L, R];
  };
  /** A lane's surface, its edge lines, and the walls that carry it where it is above the ground. */
  const lane = (road: Buf, scenery: Buf, r: RoadDef, lift: number, lines: [number, number, RGB][], dashed: number[] = []) => {
    const [L, R] = edgesOf(r.pts, r.half);
    road.strip(L, R, C.asphalt, lift);
    for (const [off, w, col] of lines) {
      const [a] = edgesOf(r.pts, -off - w / 2), [b] = edgesOf(r.pts, -off + w / 2);
      road.strip(a, b, col, lift + 0.02);
    }
    for (const off of dashed) {
      const [a] = edgesOf(r.pts, -off - 0.08), [b] = edgesOf(r.pts, -off + 0.08);
      for (let i = 0; i + 2 < a.length; i += 4) road.strip(a.slice(i, i + 3), b.slice(i, i + 3), C.line, lift + 0.02);
    }
    // walls under the raised parts (the bridge deck apart: it has an underside)
    let run: P3[][] = [[], []];
    const flush = () => {
      for (const side of run) if (side.length > 1) scenery.wall(side, 0.3, 0, 0.02, C.concrete, -0.1);
      run = [[], []];
    };
    for (let i = 0; i < r.pts.length; i++) {
      const deck = r.deck && i > r.deck[0] && i < r.deck[1];
      if (r.pts[i].y > 0.06 && !deck) {
        run[0].push(L[i]);
        run[1].push(R[i]);
      } else flush();
    }
    flush();
  };

  const interchange = (): THREE.Group => {
    const o = { x: IC.x, z: IC.z };
    const g = new THREE.Group();
    const road = new Buf(o.x, o.z), scenery = new Buf(o.x, o.z), glow = new Buf(o.x, o.z), lamp = new Buf(o.x, o.z);
    // The access road, marked like the avenue it carries on from: two lanes each way, hover lanes on the sides
    lane(road, scenery, ACCESS_ROAD, 0.02, [[0, 0.3, C.line], [9.3, 0.16, C.hover], [-9.3, 0.16, C.hover], [11.6, 0.2, C.line], [-11.6, 0.2, C.line]], [4.8, -4.8]);
    // its bridge: the underside, the faces, a pier on the central reservation, the abutments
    {
      const [a, b] = ACCESS_ROAD.deck!;
      const [L, R] = edgesOf(ACCESS_ROAD.pts, ACCESS_HALF, a, b);
      scenery.strip(L, R, C.concrete, -0.7, [0, -1, 0]);
      scenery.wall(L, 0.2, -0.7, 0.02, C.concrete);
      scenery.wall(R, 0.2, -0.7, 0.02, C.concrete);
      const y = ACCESS_ROAD.pts[a].y;
      scenery.box(IC.x, 0, IC.z, 1.2, y - 0.7, 2 * ACCESS_HALF - 3, 0, C.concrete);
      for (const sd of [1, -1]) scenery.box(IC.x + sd * (DECK_HALF + 0.4), -0.1, IC.z, 0.8, y - 0.6, 2 * ACCESS_HALF + 0.6, 0, C.concrete);
    }
    for (const sr of SLIP_ROADS) lane(road, scenery, sr, 0.03, [[sr.half - 0.3, 0.16, C.line], [-(sr.half - 0.3), 0.16, C.line]]);
    // The roundabout and its island
    lane(road, scenery, ROUNDABOUT_ROAD, 0.025, [[ROUNDABOUT.half - 0.3, 0.16, C.line], [-(ROUNDABOUT.half - 0.3), 0.16, C.line]]);
    {
      const n = 28, r = ROUNDABOUT_ISLAND.r;
      const ring: P3[] = [];
      for (let i = 0; i <= n; i++) ring.push({ x: ROUNDABOUT.x + Math.cos((i / n) * Math.PI * 2) * r, y: 0, z: ROUNDABOUT.z + Math.sin((i / n) * Math.PI * 2) * r });
      scenery.wall(ring, 0.2, 0, 0.35, C.walk);
      for (let i = 0; i < n; i++) scenery.quad([ring[i].x, 0.3, ring[i].z], [ring[i + 1].x, 0.3, ring[i + 1].z], [ROUNDABOUT.x, 0.9, ROUNDABOUT.z], [ROUNDABOUT.x, 0.9, ROUNDABOUT.z], C.verge);
      scenery.box(ROUNDABOUT.x, 0.6, ROUNDABOUT.z, 1.4, 6, 1.4, Math.PI / 4, C.dark);
      glow.box(ROUNDABOUT.x, 6.6, ROUNDABOUT.z, 1.6, 0.5, 1.6, Math.PI / 4, C.line);
    }
    rails('ic', scenery, glow);
    // Signs along the access road (east: to the highway; west: to the city)
    const east = Math.PI / 2, west = -Math.PI / 2, sy = (x: number) => ACCESS_ROAD.pts[Math.max(0, Math.min(ACCESS_ROAD.pts.length - 1, Math.round((x - ACCESS_ROAD.pts[0].x) / 4)))].y;
    const acc = (x: number, heading: number, title: string, sub: string, color = '#22c55e') => panel(g, o, scenery, x, sy(x), IC.z, heading, ACCESS_HALF + 0.6, title, sub, color, sy(x));
    acc(662, east, 'A1 · LES ÉRABLES', `↘ à droite · ${km(HW_LENGTH - HW_KM0)}`);
    acc(IC.x - 130, east, 'A1 NORD · TUNNEL', '↘ boucle après le pont', '#38bdf8');
    acc(IC.x + 190, east, 'ROND-POINT', 'demi-tour · retour vers la ville', '#38bdf8');
    acc(IC.x + 300, west, 'CENTRE-VILLE', '↑ tout droit · 1 km');
    acc(IC.x + 120, west, 'A1 · LES ÉRABLES', '↘ boucle après le pont');
    // (past the slip road that comes in)
    acc(IC.x - 185, west, 'CENTRE-VILLE', 'Boulevard Tenza · 50 km/h');
    // Trees on the grass between the slip roads
    const trees: { x: number; y: number; z: number; k: number; fir: boolean }[] = [];
    for (let i = 0; i < 170 * detail; i++) {
      const x = IC.x - IC_ZONE.west + 12 + noise2(i * 1.37, 3.3) * (IC_ZONE.west + IC_ZONE.east - 24), z = IC.z - IC_ZONE.north + 12 + noise2(7.7, i * 2.11) * (IC_ZONE.north + IC_ZONE.south - 24);
      if (Math.abs(x - IC.x) < HW_FENCE + 4 || Math.abs(z - IC.z) < ACCESS_HALF + 8 || roadsAt(x, z, hits, 7).length) continue;
      if (Math.hypot(x - ROUNDABOUT.x, z - ROUNDABOUT.z) < ROUNDABOUT.r + 12) continue;
      trees.push({ x, y: -0.1, z, k: 0.8 + noise2(i, 1.5) * 0.6, fir: i % 4 === 0 });
    }
    forest(g, o, trees);
    return finish(g, o, { road, scenery, glow, lamp });
  };

  const restArea = (r: RestArea, idx: number): THREE.Group => {
    const c = restPoint(r, 0, 50), o = { x: c.x, z: c.z };
    const g = new THREE.Group();
    const road = new Buf(o.x, o.z), scenery = new Buf(o.x, o.z), glow = new Buf(o.x, o.z), lamp = new Buf(o.x, o.z);
    const R = REST_ROADS[idx];
    lane(road, scenery, R, 0.03, [[R.half - 0.25, 0.14, C.line], [-(R.half - 0.25), 0.14, C.line]]);
    const row = (w: number, t0: number, t1: number, step = 4): P3[] => {
      const out: P3[] = [];
      const n = Math.max(1, Math.ceil((t1 - t0) / step));
      for (let i = 0; i <= n; i++) out.push(restPoint(r, t0 + ((t1 - t0) * i) / n, w));
      return out;
    };
    const span = REST.bayFrom + REST.bayCount * REST.bayWidth + 2;
    // The car park (bays across the lane), the pavement behind it
    road.strip(row(REST.roadW + REST.half - 0.1, -span, span), row(REST.walk0, -span, span), C.parking, 0.03);
    road.strip(row(REST.walk0, -span, span), row(REST.walk1, -span, span), C.walk, 0.05);
    for (const t of restBays()) for (const e of [-1, 1]) {
      const tt = t + e * REST.bayWidth / 2;
      road.strip(row(REST.bayW0, tt - 0.07, tt + 0.07, 1), row(REST.bayW0 + REST.bayDepth - 0.3, tt - 0.07, tt + 0.07, 1), C.line, 0.05);
    }
    // The cars parked there
    for (const c of restParkedCars()) {
      if (c.area !== r.id) continue;
      const paint = rgb(c.color), fx = Math.sin(c.heading), fz = Math.cos(c.heading);
      scenery.box(c.x, c.y + 0.24, c.z, 1.82, 0.7, 4.3, c.heading, paint);
      scenery.box(c.x - fx * 0.25, c.y + 0.94, c.z - fz * 0.25, 1.6, 0.56, 2.3, c.heading, C.dark, paint);
      for (const e of [1.45, -1.45]) for (const sd of [0.86, -0.86]) scenery.box(c.x + fx * e + fz * sd, c.y, c.z + fz * e - fx * sd, 0.24, 0.64, 0.64, c.heading, C.dark);
      scenery.box(c.x + fx * 2.16, c.y + 0.6, c.z + fz * 2.16, 1.5, 0.14, 0.04, c.heading, C.line);
      scenery.box(c.x - fx * 2.16, c.y + 0.62, c.z - fz * 2.16, 1.5, 0.14, 0.04, c.heading, rgb(0xb91c1c));
    }
    // hoverboard bays in front of the kiosk
    for (const t of [...REST.boardBays.map((b) => b - 0.8), REST.boardBays[REST.boardBays.length - 1] + 0.8]) {
      road.strip(row(REST.bayW0, t - 0.05, t + 0.05, 1), row(REST.bayW0 + REST.boardDepth, t - 0.05, t + 0.05, 1), C.hover, 0.05);
    }
    // The kiosk: walls, a glass front towards the car park, a roof that overhangs, its name
    const k = REST.kiosk, kc = restPoint(r, k.t, k.w), ry = -restHeading(r, 0) + Math.PI / 2;
    scenery.box(kc.x, kc.y, kc.z, 2 * k.halfW, 3.3, 2 * k.halfT, ry, C.wall);
    scenery.box(kc.x, kc.y + 3.3, kc.z, 2 * k.halfW + 2.4, 0.35, 2 * k.halfT + 2.4, ry, C.roof);
    const front = restPoint(r, k.t, k.w - k.halfW - 0.06);
    glow.box(front.x, front.y + 0.9, front.z, 0.08, 1.7, 2 * k.halfT - 2, ry, C.glass);
    const toRoad = Math.atan2(restPoint(r, 0, 0).x - kc.x, restPoint(r, 0, 0).z - kc.z);
    sign(g, o, scenery, front.x, kc.y, front.z, toRoad + Math.PI, ROAD_SIGNS.rest, r.name.toUpperCase(), 'café · recharge 500 kW · ' + restKm(r), '#f59e0b');
    // Benches, bins and picnic tables on the lawn; lamps along the pavement
    const h = restHeading(r, 0);
    for (const t of [-30, -14, 14, 30]) {
      const b = restPoint(r, t, REST.walk1 - 0.9);
      scenery.box(b.x, b.y + 0.35, b.z, 0.5, 0.1, 2, -h + Math.PI / 2 + Math.PI / 2, C.wood);
      scenery.box(b.x, b.y, b.z, 0.4, 0.35, 1.6, -h + Math.PI, C.dark);
      const bin = restPoint(r, t + 2.2, REST.walk1 - 0.8);
      scenery.box(bin.x, bin.y, bin.z, 0.5, 0.9, 0.5, 0, C.bin);
    }
    for (const t of [-36, -20, 20, 36]) {
      const p = restPoint(r, t, 68);
      scenery.box(p.x, p.y + 0.7, p.z, 1, 0.08, 2.2, -h + Math.PI, C.wood);
      for (const e of [-0.8, 0.8]) {
        const q = restPoint(r, t, 68 + e);
        scenery.box(q.x, q.y + 0.4, q.z, 0.35, 0.07, 2.2, -h + Math.PI, C.wood);
      }
      scenery.box(p.x, p.y, p.z, 0.5, 0.7, 0.2, -h + Math.PI, C.dark);
    }
    forest(g, o, restTrees(r).map((t, i) => ({ x: t.x, y: t.y - 0.1, z: t.z, k: 0.85 + (i % 5) * 0.09, fir: i % 5 === 0 })));
    return finish(g, o, { road, scenery, glow, lamp });
  };

  const exitPiece = (): THREE.Group => {
    const mid = EXIT_ROAD.pts[Math.floor(EXIT_ROAD.pts.length / 2)], o = { x: mid.x, z: mid.z };
    const g = new THREE.Group();
    const road = new Buf(o.x, o.z), scenery = new Buf(o.x, o.z), glow = new Buf(o.x, o.z), lamp = new Buf(o.x, o.z);
    lane(road, scenery, EXIT_ROAD, 0.02, [[EXIT_ROAD.half - 0.3, 0.16, C.line], [-(EXIT_ROAD.half - 0.3), 0.16, C.line]], [0]);
    rails('exit', scenery, glow);
    const e = EXIT_ROAD.pts, at = (i: number) => ({ p: e[i], h: Math.atan2(e[i + 1].x - e[i].x, e[i + 1].z - e[i].z) });
    const s1 = at(e.length - 34), s2 = at(20);
    panel(g, o, scenery, s1.p.x, 0, s1.p.z, s1.h, EXIT_ROAD.half + 0.6, 'LES ÉRABLES', 'quartier résidentiel · zone 30', '#22c55e');
    panel(g, o, scenery, s2.p.x, 0, s2.p.z, s2.h + Math.PI, EXIT_ROAD.half + 0.6, 'A1 · CENTRE-VILLE', `${km(HW_LENGTH - HW_KM0)} · aires km 15, 11, 5`, '#22c55e');
    const trees: { x: number; y: number; z: number; k: number; fir: boolean }[] = [];
    for (let i = 0; i < 260 * detail; i++) {
      const p = e[Math.floor(noise2(i * 0.77, 2.2) * (e.length - 1))];
      const a = noise2(i * 1.9, 8.1) * Math.PI * 2, d = 16 + noise2(4.4, i * 1.3) * 190;
      const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
      if (!treeOk(x, z) || Math.hypot(x - ERABLES.x, z - ERABLES.z) < 120) continue;
      trees.push({ x, y: -0.1, z, k: 0.8 + noise2(i, 9.5) * 0.7, fir: i % 3 === 0 });
    }
    forest(g, o, trees);
    return finish(g, o, { road, scenery, glow, lamp });
  };

  /** The road from the north end of the A1 Nord to the gate of the residential district. */
  const northPiece = (): THREE.Group => {
    const mid = NORTH_ROAD.pts[Math.floor(NORTH_ROAD.pts.length / 2)], o = { x: mid.x, z: mid.z };
    const g = new THREE.Group();
    const road = new Buf(o.x, o.z), scenery = new Buf(o.x, o.z), glow = new Buf(o.x, o.z), lamp = new Buf(o.x, o.z), land = new Buf(o.x, o.z);
    lane(road, scenery, NORTH_ROAD, 0.02, [[NORTH_ROAD.half - 0.3, 0.16, C.line], [-(NORTH_ROAD.half - 0.3), 0.16, C.line]], [0]);
    rails('north', scenery, glow);
    // (the verges between the rails and the fields)
    const [L, R] = edgesOf(NORTH_ROAD.pts, NORTH_ROAD.half), [L2, R2] = edgesOf(NORTH_ROAD.pts, NORTH_ROAD.half + 26);
    land.strip(L2, L, C.verge, -0.01);
    land.strip(R, R2, C.verge, -0.01);
    const e = NORTH_ROAD.pts, at = (i: number) => ({ p: e[i], h: Math.atan2(e[i + 1].x - e[i].x, e[i + 1].z - e[i].z) });
    const s1 = at(e.length - 30), s2 = at(16);
    panel(g, o, scenery, s1.p.x, 0, s1.p.z, s1.h, NORTH_ROAD.half + 0.6, 'QUARTIER DES CÈDRES', 'quartier résidentiel · 50 / 40', '#22c55e');
    panel(g, o, scenery, s2.p.x, 0, s2.p.z, s2.h + Math.PI, NORTH_ROAD.half + 0.6, 'A1 · CENTRE-VILLE', `${km(HW_KM0 - HW_START)} · Les Érables ${km(HW_LENGTH - HW_START)}`, '#22c55e');
    const trees: { x: number; y: number; z: number; k: number; fir: boolean }[] = [];
    for (let i = 0; i < 200 * detail; i++) {
      const p = e[Math.floor(noise2(i * 0.77, 5.2) * (e.length - 1))];
      const a = noise2(i * 1.9, 3.1) * Math.PI * 2, d = 30 + noise2(6.4, i * 1.3) * 170;
      const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
      if (!treeOk(x, z)) continue;
      trees.push({ x, y: -0.1, z, k: 0.8 + noise2(i, 4.5) * 0.7, fir: i % 2 === 0 });
    }
    forest(g, o, trees);
    return finish(g, o, { road, scenery, glow, lamp, land });
  };

  // --- The U-turn interchanges at km 10 (A1 and A1 Nord, one each way) ---------------------------------
  // (the middles of their loops: no tree there, the solar panels are)
  const LOOP_CENTRES = UTURNS.map((u) => {
    const [a, b] = utSW(u, UT.s + UT.R, UT.rampW + UT.R);
    return hwPoint(a, b);
  });
  const uTurn = (u: UTurn): THREE.Group => {
    // (laid out in the U-turn's own frame: s about UT.s, w as on carriageway A)
    const at2 = (s: number, w: number) => {
      const [a, b] = utSW(u, s, w);
      return hwPoint(a, b);
    };
    const S = (s: number) => utSW(u, s, 0)[0];
    const fwd = (fr: { fx: number; fz: number; rx: number; rz: number; h: number }) => ({ fx: u.dir * fr.fx, fz: u.dir * fr.fz, rx: u.dir * fr.rx, rz: u.dir * fr.rz, h: fr.h + (u.dir < 0 ? Math.PI : 0) });
    const UT_OUT = u.out, UT_BACK = u.back;
    const north = u.s < 0;
    const c = at2(UT.s - 100, 0), o = { x: c.x, z: c.z };
    const g = new THREE.Group();
    const road = new Buf(o.x, o.z), scenery = new Buf(o.x, o.z), glow = new Buf(o.x, o.z), lamp = new Buf(o.x, o.z);
    const proj = (p: { x: number; z: number }) => hwProject(p.x, p.z, true)!;
    const groundAt = (p: { x: number; z: number }) => hwHeight(proj(p).s);
    const EDGE = 10.95;
    for (const r of [UT_OUT, UT_BACK]) {
      const n = r.pts.length;
      const [L0, R] = edgesOf(r.pts, r.half);
      // (its inner edge stops at the carriageway's edge line, which stays seen; not up on the bridge, over the highway)
      const raised = L0.map((p) => p.y - groundAt(p) > 1);
      const L = L0.map((p, i) => {
        const h = proj(p);
        if (Math.abs(h.off) >= EDGE || raised[i]) return p;
        const q = hwPoint(h.s, Math.sign(h.off || 1) * EDGE);
        return { x: q.x, y: p.y, z: q.z };
      });
      road.strip(L, R, C.asphalt, 0.03);
      const offOf = r.pts.map((p) => Math.abs(proj(p).off));
      const innerOk = L0.map((p, i) => Math.abs(proj(p).off) > EDGE + 0.3 || raised[i]);
      const paint = (off: number, w: number, keep: (i: number) => boolean, dash = false) => {
        const [a] = edgesOf(r.pts, -off - w / 2), [b] = edgesOf(r.pts, -off + w / 2);
        for (let i = 0; i + 1 < n; i++) {
          if (!keep(i) || !keep(i + 1)) continue;
          if (dash && Math.floor(r.cum[i] / 6) % 2 === 1) continue;
          road.strip(a.slice(i, i + 2), b.slice(i, i + 2), C.line, 0.05);
        }
      };
      paint(r.half - 0.35, 0.18, () => true);
      paint(-(r.half - 0.35), 0.18, (i) => innerOk[i]);
      paint(0, 0.15, (i) => offOf[i] > EDGE + 2.5, true);
      // walls under the raised parts down to the land (the deck apart: it has an underside)
      const deckAt = (i: number) => Boolean(r.deck && i > r.deck[0] && i < r.deck[1]);
      for (const side of [L0, R]) {
        for (let i = 0; i + 1 < n; i++) {
          const a = side[i], b = side[i + 1];
          const ga = groundAt(a), gb = groundAt(b);
          if ((a.y - ga < 0.08 && b.y - gb < 0.08) || (deckAt(i) && deckAt(i + 1))) continue;
          for (const hint of [1, -1]) {
            const dx = b.x - a.x, dz = b.z - a.z;
            scenery.quad([a.x, ga - 0.3, a.z], [b.x, gb - 0.3, b.z], [b.x, b.y + 0.02, b.z], [a.x, a.y + 0.02, a.z], C.concrete, [-dz * hint, 0, dx * hint]);
          }
        }
      }
      // the deck: its underside and faces
      if (r.deck) {
        const [a, b] = r.deck;
        const [DL, DR] = edgesOf(r.pts, r.half + 0.4, a, b);
        scenery.strip(DL, DR, C.concrete, -0.8, [0, -1, 0]);
        scenery.wall(DL, 0.2, -0.8, 0.02, C.concrete);
        scenery.wall(DR, 0.2, -0.8, 0.02, C.concrete);
      }
      // lamps on the outer side, every 36 m or so where the road is up or turning (light of their own, not real lights)
      for (let i = 6; i < n - 6; i += 12) {
        const p = R[i], q = R[Math.min(n - 1, i + 1)];
        const d = Math.hypot(q.x - p.x, q.z - p.z) || 1;
        const nx = -(q.z - p.z) / d, nz = (q.x - p.x) / d;
        const x = p.x + nx * 0.9, z = p.z + nz * 0.9;
        if (offOf[i] < 20 || roadsAt(x, z, hits, 0.5).length) continue;
        scenery.box(x, p.y, z, 0.2, 8, 0.2, 0, C.pole);
        scenery.box(x - nx * 1.1, p.y + 7.9, z - nz * 1.1, 0.18, 0.18, 2.4, Math.atan2(nx, nz), C.pole);
        lamp.box(x - nx * 2.1, p.y + 7.72, z - nz * 2.1, 0.5, 0.14, 0.9, Math.atan2(nx, nz), C.line);
      }
    }
    // the bridge's piers and abutments
    {
      const f = hwFrame(u.s), y = hwHeight(u.s) + UT.lift;
      for (const w of UT.piers) {
        const p = at2(UT.s, w);
        scenery.box(p.x, hwHeight(u.s) - 0.2, p.z, 1.3, UT.lift - 0.6, 2 * UT.half - 1.2, f.h, C.concrete);
      }
      for (const w of [UT.deck0 + 0.4, UT.deck1 - 0.4]) {
        const p = at2(UT.s, w);
        scenery.box(p.x, hwHeight(u.s) - 0.3, p.z, 0.9, y - hwHeight(u.s) + 0.3, 2 * UT.half + 1, f.h, C.concrete);
      }
    }
    rails('ut', scenery, glow, (run) => run.ut === u.id);
    // arrows on the deceleration lane: to the right
    for (const s0 of [UT.s - 300, UT.s - 220]) {
      const at = (ds: number, dw: number) => {
        const [a, b] = utSW(u, s0 + ds, UT.laneW + dw);
        return hwPoint3(a, b, 0.08);
      };
      const A = (p: P3): V3 => [p.x, p.y, p.z];
      road.quad(A(at(-3, -0.18)), A(at(-3, 0.18)), A(at(1.5, 0.18)), A(at(1.5, -0.18)), C.line);
      road.quad(A(at(1.2, -0.9)), A(at(1.2, 0.9)), A(at(4.4, 1.4)), A(at(4.4, 1.4)), C.line);
    }
    // the signs on the slip road: the loop ahead, then the way back over the bridge (to the city, Les Érables, the Cèdres)
    {
      const road = north ? 'A1 NORD' : 'A1';
      // (its lamps stand every 12 points: the sign just before one, past the 60)
      let i = UT_OUT.pts.findIndex((p) => u.dir * (proj(p).s - u.s) >= -110);
      while (i % 12 !== 5) i++;
      const p = UT_OUT.pts[i], f = fwd(hwFrame(proj(p).s));
      panel(g, o, scenery, p.x, p.y, p.z, f.h, UT.half + 1.4, `${road} ↻ ${UT_TO[u.to]}`, 'boucle · 60 km/h · pont', '#38bdf8', p.y - groundAt(p) + 0.3);
      const b = UT_BACK.pts[UT_BACK.pts.length - 40], fb = fwd(hwFrame(proj(b).s));
      // (how far on: to the city's exit, to the end of the A1, to the end of the A1 Nord)
      const left = u.to === 'city' ? Math.abs(u.s - HW_KM0) : u.to === 'erables' ? HW_LENGTH - u.s : u.s - HW_START;
      const where = u.to === 'city' ? 'CENTRE-VILLE' : u.to === 'erables' ? 'LES ÉRABLES' : 'QUARTIER DES CÈDRES';
      panel(g, o, scenery, b.x, b.y, b.z, fb.h + Math.PI, UT.half + 0.6, `${road} · ${where}`, `${km(Math.round((left - 400) / 100) * 100)} · voie d’insertion`, '#22c55e', b.y - groundAt(b) + 0.3);
    }
    // solar panels in the loop, trees round it
    {
      const cs = UT.s + UT.R, cw = UT.rampW + UT.R, f = hwFrame(S(cs));
      for (let ds = -36; ds <= 36; ds += 8) for (let dw = -34; dw <= 34; dw += 7) {
        if (Math.hypot(ds, dw) > 38) continue;
        // (the panels face south whichever way the loop is turned)
        const p = at2(cs + ds, cw + dw), y = hwHeight(S(cs + ds));
        const fwd = { x: f.fx, z: f.fz }, rt = { x: f.rx, z: f.rz };
        const P = (a: number, b: number, h: number): V3 => [p.x + fwd.x * a + rt.x * b, y + h, p.z + fwd.z * a + rt.z * b];
        scenery.box(p.x + rt.x * 1.1, y, p.z + rt.z * 1.1, 0.12, 0.7, 0.12, f.h, C.pole);
        scenery.box(p.x - rt.x * 1.1, y, p.z - rt.z * 1.1, 0.12, 1.6, 0.12, f.h, C.pole);
        // (tilted towards the sun, south of the loop)
        scenery.quad(P(-2.6, 1.6, 0.6), P(2.6, 1.6, 0.6), P(2.6, -1.6, 1.7), P(-2.6, -1.6, 1.7), SOLAR);
        scenery.quad(P(-2.6, 1.6, 0.58), P(-2.6, -1.6, 1.68), P(2.6, -1.6, 1.68), P(2.6, 1.6, 0.58), C.pole, [0, -1, 0]);
      }
      const trees: { x: number; y: number; z: number; k: number; fir: boolean }[] = [];
      for (let i = 0; i < 140 * detail; i++) {
        const s = UT.s - 560 + noise2(i * 1.31 + u.s, 4.7) * 720, side: 1 | -1 = i % 2 ? 1 : -1;
        const fence = hwFenceAt(S(s), (side * u.dir) as 1 | -1);
        if (fence < 40) continue;
        const w = side * (28 + noise2(7.3, i * 1.77) * (fence - 34));
        const p = at2(s, w);
        if (roadsAt(p.x, p.z, hits, 8).length || LOOP_CENTRES.some((c) => Math.hypot(p.x - c.x, p.z - c.z) < 46)) continue;
        trees.push({ x: p.x, y: hwHeight(S(s)) - 0.1, z: p.z, k: 0.8 + noise2(i, 2.5) * 0.6, fir: i % 4 === 0 });
      }
      forest(g, o, trees);
    }
    return finish(g, o, { road, scenery, glow, lamp });
  };

  // --- The pieces, built as the rider comes near ------------------------------------------------
  const pieces: Piece[] = [];
  for (let k = CHUNK_FIRST; k < CHUNKS; k++) {
    const c = hwPoint(Math.max(HW_START, Math.min(HW_LENGTH, (k + 0.5) * CHUNK)), 0);
    pieces.push({ x: c.x, z: c.z, r: 190, build: () => stretch(k), group: null });
  }
  pieces.push({ x: IC.x + 30, z: IC.z, r: 420, build: interchange, group: null });
  for (const u of UTURNS) {
    const c = hwPoint(u.s - u.dir * 100, 0);
    pieces.push({ x: c.x, z: c.z, r: 420, build: () => uTurn(u), group: null });
  }
  REST_AREAS.forEach((r, i) => {
    const c = restPoint(r, 0, 50);
    pieces.push({ x: c.x, z: c.z, r: 320, build: () => restArea(r, i), group: null });
  });
  {
    const m = EXIT_ROAD.pts[Math.floor(EXIT_ROAD.pts.length / 2)];
    pieces.push({ x: m.x, z: m.z, r: 280, build: exitPiece, group: null });
  }
  {
    const m = NORTH_ROAD.pts[Math.floor(NORTH_ROAD.pts.length / 2)];
    pieces.push({ x: m.x, z: m.z, r: 280, build: northPiece, group: null });
  }
  let builtCount = 0;
  let farX = NaN, farZ = NaN;
  const update = (x: number, z: number, view: number) => {
    // the far ground: moved by whole tiles of its texture, so the grass does not slide
    const fx = Math.round(x / 600) * 600, fz = Math.round(z / 600) * 600;
    if (fx !== farX || fz !== farZ) {
      farX = fx;
      farZ = fz;
      far.position.set(fx, -0.04, fz);
    }
    let best: Piece | null = null, bd = Infinity;
    for (const p of pieces) {
      const d = Math.hypot(p.x - x, p.z - z) - p.r;
      if (p.group) {
        if (d > view + 420) {
          group.remove(p.group);
          p.group.traverse((ob) => {
            const m = ob as THREE.Mesh;
            if (m.geometry && m.geometry !== trunkGeo && m.geometry !== leafGeo && m.geometry !== firGeo && m.geometry !== poolGeo) m.geometry.dispose();
            if (m.name === 'road-sign') freeFace(m.material as THREE.MeshBasicMaterial);
          });
          p.group = null;
          builtCount--;
        }
      } else if (d < view + 150 && d < bd) {
        bd = d;
        best = p;
      }
    }
    // (one piece a frame, the nearest first: no hitch)
    if (best) {
      best.group = best.build();
      group.add(best.group);
      builtCount++;
    }
  };

  return { group, lightHeads, surfaceMaterial, landMaterials: [landMaterial, far.material as THREE.MeshStandardMaterial], railGlowMaterial, lampMaterial, update, built: () => builtCount };
}

// --- Signs along the highway -------------------------------------------------------------------------
interface HwSign { s: number; side: 1 | -1; gantry?: boolean; title: string; subtitle: string; color: string }
const GREEN = '#22c55e', BLUE = '#38bdf8', AMBER = '#f59e0b';
/** Where a U-turn of km 10 takes back to, as its signs say it. */
const UT_TO: Record<UTurn['to'], string> = { city: 'RETOUR VILLE', erables: 'RETOUR LES ÉRABLES', cedres: 'RETOUR CÈDRES' };
/** Every direction sign of the highway (also read by the tests). */
export const SIGNS: HwSign[] = (() => {
  const out: HwSign[] = [];
  const end = HW_LENGTH - HW_KM0;
  // To Les Érables: its name and the distance left, on gantries every 2.5 km; the end announced
  for (const s of [HW_KM0 + 420, 3000, 7800, 12800]) {
    const next = REST_AREAS.find((r) => r.side === 1 && r.s > s + 600);
    out.push({ s, side: 1, gantry: true, title: `LES ÉRABLES  ${km(Math.round((HW_LENGTH - s) / 100) * 100)}`, subtitle: next ? `${next.name} ${km(Math.round((next.s - s) / 100) * 100)}` : 'A1', color: GREEN });
  }
  out.push({ s: HW_LENGTH - 1500, side: 1, gantry: true, title: 'FIN D’AUTOROUTE 1500 m', subtitle: 'LES ÉRABLES · quartier résidentiel', color: GREEN });
  out.push({ s: HW_LENGTH - 500, side: 1, title: 'FIN D’AUTOROUTE 500 m', subtitle: 'voie de gauche supprimée · 70', color: AMBER });
  // To the city: its name and the distance, then the exit at the interchange
  for (const s of [HW_LENGTH - 700, 13000, 8000, 3600]) out.push({ s, side: -1, gantry: true, title: `CENTRE-VILLE  ${km(Math.round((s - HW_KM0) / 100) * 100)}`, subtitle: `A1 · Les Érables ← ${km(Math.round((HW_LENGTH - s) / 100) * 100)}`, color: GREEN });
  out.push({ s: HW_KM0 + 1500, side: -1, gantry: true, title: 'SORTIE 1500 m', subtitle: 'CENTRE-VILLE · Boulevard Tenza', color: GREEN });
  out.push({ s: HW_KM0 + 520, side: -1, gantry: true, title: '↗ SORTIE 500 m', subtitle: 'CENTRE-VILLE · serrez à droite', color: GREEN });
  out.push({ s: HW_KM0 + 150, side: -1, title: '↗ CENTRE-VILLE', subtitle: 'sortie après le pont · 50', color: GREEN });
  out.push({ s: HW_KM0 + 880, side: -1, title: '↗ ROND-POINT', subtitle: 'sortie · demi-tour', color: BLUE });
  out.push({ s: 180, side: 1, title: '↗ CENTRE-VILLE', subtitle: 'sortie · Boulevard Tenza', color: GREEN });
  out.push({ s: 330, side: -1, title: 'A1 NORD · TUNNEL', subtitle: 'quartier résidentiel · 20 km', color: GREEN });
  // The A1 Nord: the district ahead (northbound, carriageway B), the city and Les Érables back south
  for (const s of [-2500, -7500, -12500, -17500]) out.push({ s, side: -1, gantry: true, title: `QUARTIER RÉSIDENTIEL  ${km(Math.round((s - HW_START) / 100) * 100)}`, subtitle: 'A1 Nord', color: GREEN });
  out.push({ s: HW_START + 1500, side: -1, gantry: true, title: 'FIN D’AUTOROUTE 1500 m', subtitle: 'QUARTIER RÉSIDENTIEL', color: GREEN });
  // (the third past the U-turns of km 10, not on their slip roads)
  for (const s of [HW_START + 1200, -5000, -8400, -15000]) out.push({ s, side: 1, gantry: true, title: `CENTRE-VILLE  ${km(Math.round((HW_KM0 - s) / 100) * 100)}`, subtitle: `A1 · Les Érables ${km(Math.round((HW_LENGTH - s) / 100) * 100)}`, color: GREEN });
  // Rest areas: announced 2 km (or 1.5 km) then 500 m before, and at their slip road
  for (const r of REST_AREAS) {
    const sub = `recharge 500 kW · café · ${restKm(r)}`;
    // (the first one 2 km before, or nearer if an interchange is there: the A1 Nord's U-turn of km 10)
    const far = [2000, 1500, 1000].find((d) => [-150, 0, 150].every((k) => utFence(r.s - r.side * (d + k), r.side) === 0)) ?? 1000;
    out.push({ s: r.s - r.side * far, side: r.side, title: `${r.name.toUpperCase()}  ${far} m`, subtitle: sub, color: BLUE });
    out.push({ s: r.s - r.side * 500, side: r.side, title: `${r.name.toUpperCase()}  500 m`, subtitle: sub, color: BLUE });
    out.push({ s: r.s - r.side * (REST.reach + 70), side: r.side, title: `↗ ${r.name.toUpperCase()}`, subtitle: 'zone 30', color: AMBER });
  }
  // The U-turns at km 10 (A1, A1 Nord, one each way): announced 1 km then 500 m before their exit (nearer
  // where a rest area's lane, a bridge or another sign is in the way), and at it
  const clear = (s: number, side: 1 | -1) => !REST_AREAS.some((r) => r.side === side && Math.abs(s - r.s) < REST.reach + 60)
    && !OVERPASSES.some((o) => Math.abs(s - o.s) < 60) && !out.some((g) => g.side === side && Math.abs(g.s - s) < 90);
  for (const u of UTURNS) {
    const road = u.s < 0 ? 'A1 NORD' : 'A1', side = u.dir, to = UT_TO[u.to];
    // (where its deceleration lane leaves the carriageway)
    const exit = u.s - u.dir * 420;
    const pick = (ds: number[]) => ds.find((d) => clear(exit - side * d, side)) ?? ds[ds.length - 1];
    const far = pick([1000, 1200, 1500, 800]), near = pick([500, 400, 300, 200]);
    out.push({ s: exit - side * far, side, gantry: true, title: `${road} → SORTIE · ${to}`, subtitle: `${far} m · demi-tour par la boucle`, color: BLUE });
    out.push({ s: exit - side * near, side, gantry: true, title: `${road} → SORTIE · ${to}`, subtitle: `${near} m · serrez à droite`, color: BLUE });
    out.push({ s: exit - side * 50, side, title: `↗ ${to}`, subtitle: 'sortie · boucle 60', color: BLUE });
  }
  void end;
  // Speed signs, radars and other signs on the same side: each sign slid along to where none stands before it
  const beside = (list: readonly { x: number; z: number }[]) => list.flatMap((p) => {
    const h = hwProject(p.x, p.z, false);
    return h && Math.abs(h.off) > HW_RAIL && Math.abs(h.off) < HW_RAIL + 6 ? [{ s: h.s, side: Math.sign(h.off) }] : [];
  });
  const speeds = beside(speedSignSpots()), radars = beside(RADARS);
  const apart = (list: { s: number; side: number }[], g: HwSign, s: number, d: number) => !list.some((q) => q !== g && q.side === g.side && Math.abs(q.s - s) < d);
  for (const g of out) {
    const ok = (s: number) => apart(speeds, g, s, 60) && apart(radars, g, s, 20) && (s === g.s || (apart(out, g, s, 90) && !OVERPASSES.some((q) => Math.abs(q.s - s) < 60)));
    // (rather a little sooner than later)
    g.s += [0, -20, 20, -40, 40, -60, 60, -80, 80].map((d) => d * g.side).find((d) => ok(g.s + d)) ?? 0;
  }
  return out.filter((sg) => sg.s > HW_START + 30 && sg.s < HW_LENGTH - 30 && !(sg.s > TUNNEL_NORTH_S - 20 && sg.s < TUNNEL_PORTAL_S + 20));
})();

// ---------------------------------------------------------------------------------------------
// The A1's road texture
// ---------------------------------------------------------------------------------------------
/**
 * The texture (1024 px square) shows both carriageways: from the middle out,
 * the inner edge line 42 px from it, the dashes between the lanes at 260 px,
 * the outer edge line at 472 px. Laid so these fall on the A1's own lines
 * (2.1 m, 6.5 m, 10.9 m from the axis; drawn together where the carriageways
 * meet at the end).
 */
const TEX_INNER = 42, TEX_EDGE = 472, TEX_HALF = 512;
/** Metres along the road per texture repeat (the texture's scale across, kept square). */
const texLength = (s: number) => ((hwLineAt(s, 10.9, 5.7) - hwLineAt(s, 2.1, 0.15)) / (TEX_EDGE - TEX_INNER)) * 1024;
/** Distance from the axis (m) of a point `px` pixels out from the texture's middle, at s. */
function texOffset(s: number, px: number): number {
  const inner = hwLineAt(s, 2.1, 0.15), edge = hwLineAt(s, 10.9, 5.7);
  return inner + ((px - TEX_INNER) * (edge - inner)) / (TEX_EDGE - TEX_INNER);
}

/** Both carriageways from a0 to s1, each half of the texture on its side, the shoulders beyond in plain tarmac. */
function carriageways(b: Buf, a0: number, s1: number) {
  const n = Math.max(1, Math.ceil((s1 - a0) / 5));
  const L = texLength(HW_KM0 + 1000);
  for (const sd of [1, -1] as const) {
    // across: from the axis (or where the texture's middle is) to the edge line's pixel, then to the edge of the paving
    const cols: { px: number; off: (s: number) => number }[] = [
      { px: 0, off: (s) => Math.max(0, texOffset(s, 0)) },
      { px: TEX_INNER, off: (s) => texOffset(s, TEX_INNER) },
      { px: 260, off: (s) => texOffset(s, 260) },
      { px: TEX_EDGE, off: (s) => texOffset(s, TEX_EDGE) },
      { px: TEX_HALF - 2, off: (s) => Math.min(hwPavedHalf(s), texOffset(s, TEX_HALF - 2)) },
    ];
    const u = (px: number) => 0.5 + (sd * px) / 1024;
    for (let i = 0; i < n; i++) {
      const sa = a0 + ((s1 - a0) * i) / n, sb = a0 + ((s1 - a0) * (i + 1)) / n;
      const va = sa / L, vb = sb / L;
      for (let c = 0; c + 1 < cols.length; c++) {
        const A = cols[c], B = cols[c + 1];
        const p = (s: number, col: typeof A) => hwPoint3(s, sd * col.off(s), 0);
        const a = p(sa, A), bb = p(sb, A), cc = p(sb, B), d = p(sa, B);
        if (Math.abs(B.off(sa) - A.off(sa)) < 0.01 && Math.abs(B.off(sb) - A.off(sb)) < 0.01) continue;
        b.quad([a.x, a.y + 0.02, a.z], [bb.x, bb.y + 0.02, bb.z], [cc.x, cc.y + 0.02, cc.z], [d.x, d.y + 0.02, d.z], [1, 1, 1], [0, 1, 0],
          [[u(A.px), va], [u(A.px), vb], [u(B.px), vb], [u(B.px), va]]);
      }
      // the hard shoulder beyond the edge line: plain tarmac from the lane's (between its dashes and the edge line)
      const o0 = (q: number) => Math.min(hwPavedHalf(q), texOffset(q, TEX_HALF - 2)), o1 = (q: number) => hwPavedHalf(q);
      if (o1(sa) - o0(sa) > 0.05 || o1(sb) - o0(sb) > 0.05) {
        const k = (TEX_EDGE - TEX_INNER) / (hwLineAt(sa, 10.9, 5.7) - hwLineAt(sa, 2.1, 0.15));
        const pxw = (q: number) => Math.min(150, (o1(q) - o0(q)) * k);
        const a = hwPoint3(sa, sd * o0(sa)), bb = hwPoint3(sb, sd * o0(sb)), cc = hwPoint3(sb, sd * o1(sb)), d = hwPoint3(sa, sd * o1(sa));
        b.quad([a.x, a.y + 0.02, a.z], [bb.x, bb.y + 0.02, bb.z], [cc.x, cc.y + 0.02, cc.z], [d.x, d.y + 0.02, d.z], [1, 1, 1], [0, 1, 0],
          [[u(300), va], [u(300), vb], [u(300 + pxw(sb)), vb], [u(300 + pxw(sa)), va]]);
      }
    }
  }
}

/** Loads the A1's road maps (colour, normal, roughness) onto the carriageways' material. */
function loadRoadTextures(mat: THREE.MeshStandardMaterial) {
  if (typeof document === 'undefined') return;
  const loader = new THREE.TextureLoader();
  const url = (f: string) => new URL(`textures/${f}`, document.baseURI).href;
  const prep = (t: THREE.Texture, srgb: boolean) => {
    t.wrapS = THREE.ClampToEdgeWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return t;
  };
  loader.load(url('a1-road-color.jpg'), (t) => {
    mat.map = prep(t, true);
    mat.color.set(0xffffff);
    mat.needsUpdate = true;
  });
  loader.load(url('a1-road-normal.jpg'), (t) => {
    mat.normalMap = prep(t, false);
    mat.normalScale.set(0.8, 0.8);
    mat.needsUpdate = true;
  });
  loader.load(url('a1-road-orm.jpg'), (t) => {
    // (its green channel is the roughness)
    mat.roughnessMap = prep(t, false);
    mat.roughness = 1;
    mat.needsUpdate = true;
  });
}
