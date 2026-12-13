// The inside of a home of the Quartier des Cèdres, from its plan
// (data/homePlan): the walls seen from inside (their openings left out, the
// doors' reveals), the ceilings, the floors, the partitions (`homeShell`,
// drawn with the house near the rider) and the furniture (`homeFurniture`,
// for the home the rider is at). Pure triangles in the house frame (y from
// the lot), like world/ModernBungalow.
import type { Box3, HomePlan, Piece, PieceKind } from '../../data/homePlan';
import type { ResHome } from '../../data/residentialLots';
import type { Tris } from './ModernBungalow';

type RGB = [number, number, number];
const rgb = (hex: number): RGB => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
const hash = (a: number, b: number) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

// (the colours of the pictures: cream walls, light oak, walnut, white and red, black metal)
const WALL = rgb(0xefe8dc), CEIL = rgb(0xf6f3ec), GARAGE_WALL = rgb(0xe4ddcf), GARAGE_FLOOR = rgb(0xa7a8a4), GARAGE_CEIL = rgb(0xd9d7d1);
const FLOOR_WOOD = rgb(0xc9a172), REVEAL = rgb(0xe7e2d8);
const DUVETS = [0x2c4a7a, 0xe0e7ef, 0xe9e2d3, 0x5b8e7d, 0xb5838d, 0x9c6644];
const SOFAS = [0xe9e2d3, 0xe4dccb, 0xefe9de, 0xd9cfbd];
const RUGS = [0xebe4d6, 0xe2d9c6, 0xd4c7b0];
const WALNUT = 0x6e4a30, RED = 0xb3262e, BLACK = 0x1d1f22;
const PIECE: Partial<Record<PieceKind, number>> = {
  wall: 0xefe8dc, bed: WALNUT, pillow: 0xf1ece1, pillowR: 0xc0412f, pillowB: 0x9a5a35, nightstand: WALNUT, wardrobe: 0xe9e4da, table: 0x7a5236, legs: BLACK,
  glass: 0x3b4650, tv: 0x111418, tvstand: BLACK, counter: 0xf4f4f1, worktop: 0xf7f7f4, splash: 0xffffff, fridge: 0xb9bec4, island: RED, stool: BLACK,
  seat: 0x2c4a7a, lamp: 0xfff1c9, desk: WALNUT, shelf: WALNUT, bench: WALNUT, rack: BLACK, step: 0x9a9b98, mat: 0x6b5b4b, cushion: 0xe9e2d3, panel: WALNUT,
  painting: 0xc0392b, throw: 0x2c4a7a, pot: 0x8c8a86, plant: 0x3f7a3a, floorlamp: BLACK, cabinet: WALNUT, hood: RED, oven: 0x2a2c2f, cord: BLACK, pendant: BLACK,
  beam: RED, ledbar: 0xf4f8ff, drawer: BLACK, pegboard: 0x222326, tool: 0x9ca3af, toolR: 0xd9412b, toolY: 0xf2b632, upper: WALNUT, stripe: RED, joist: BLACK,
};
/** What glows in the evening (and the light bars all the time). */
const LIT_KINDS = new Set<PieceKind>(['lamp', 'ledbar']);

function quad(t: Tris, a: number[], b: number[], c: number[], d: number[], col: RGB) {
  for (const p of [a, b, c, a, c, d]) {
    t.pos.push(p[0], p[1], p[2]);
    t.col.push(col[0], col[1], col[2]);
  }
}

/** A box (faces turned outwards). */
function box(t: Tris, b: Box3, c: RGB, top: RGB = c) {
  const { x0, x1, y0, y1, z0, z1 } = b;
  quad(t, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], c);
  quad(t, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], c);
  quad(t, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], c);
  quad(t, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], c);
  quad(t, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], top);
}

/** A hole in a wall: [u0, u1] along it, [v0, v1] up. */
type Hole = [number, number, number, number];

/**
 * A wall seen from inside, its holes left out: in the plane `axis` = c, `u`
 * along it (x for a wall across z, z for one across x), v up; facing `dir` (±1, along the axis).
 */
function wall(t: Tris, axis: 'x' | 'z', c: number, dir: 1 | -1, u0: number, u1: number, v0: number, v1: number, holes: Hole[], col: RGB) {
  const P = (u: number, v: number) => (axis === 'z' ? [u, v, c] : [c, v, u]);
  // (strips between the holes' edges; each strip left out where a hole covers it)
  const us = [...new Set([u0, u1, ...holes.flatMap((h) => [h[0], h[1]]).filter((u) => u > u0 && u < u1)])].sort((a, b) => a - b);
  for (let i = 0; i + 1 < us.length; i++) {
    const a = us[i], b = us[i + 1], m = (a + b) / 2;
    const cut = holes.filter((h) => m > h[0] && m < h[1]).map((h) => [Math.max(v0, h[2]), Math.min(v1, h[3])] as [number, number]).filter((r) => r[1] > r[0]).sort((p, q) => p[0] - q[0]);
    let v = v0;
    for (const [c0, c1] of [...cut, [v1, v1] as [number, number]]) {
      if (c0 > v + 1e-4) {
        // (faces turned to `dir`: the winding flips with the axis)
        const flip = (axis === 'z' ? dir < 0 : dir > 0);
        if (flip) quad(t, P(b, v), P(a, v), P(a, c0), P(b, c0), col);
        else quad(t, P(a, v), P(b, v), P(b, c0), P(a, c0), col);
      }
      v = Math.max(v, c1);
    }
  }
}

/** The reveal of an opening through a wall (its two sides and its head, from z0 to z1 or x0 to x1). */
function reveal(t: Tris, b: Box3, axis: 'x' | 'z', col: RGB) {
  if (axis === 'z') {
    // an opening along z (in a front wall): its sides at x0 (facing +x) and x1 (facing -x), its head
    quad(t, [b.x0, b.y0, b.z0], [b.x0, b.y0, b.z1], [b.x0, b.y1, b.z1], [b.x0, b.y1, b.z0], col);
    quad(t, [b.x1, b.y0, b.z1], [b.x1, b.y0, b.z0], [b.x1, b.y1, b.z0], [b.x1, b.y1, b.z1], col);
    quad(t, [b.x0, b.y1, b.z1], [b.x1, b.y1, b.z1], [b.x1, b.y1, b.z0], [b.x0, b.y1, b.z0], col);
  } else {
    quad(t, [b.x1, b.y0, b.z0], [b.x0, b.y0, b.z0], [b.x0, b.y1, b.z0], [b.x1, b.y1, b.z0], col);
    quad(t, [b.x0, b.y0, b.z1], [b.x1, b.y0, b.z1], [b.x1, b.y1, b.z1], [b.x0, b.y1, b.z1], col);
    quad(t, [b.x0, b.y1, b.z0], [b.x1, b.y1, b.z0], [b.x1, b.y1, b.z1], [b.x0, b.y1, b.z1], col);
  }
}

/** The windows of a bungalow (as world/ModernBungalow draws them), as holes of its walls inside. */
function bungalowWindows(h: ResHome) {
  const W = h.w + h.garageW, hw = W / 2;
  const dx1 = -hw + h.garageW + 0.2 + 2.7, wx0 = dx1 + 0.7, wx1 = Math.min(hw - 3.2, wx0 + 4.4);
  return {
    front: [[wx0, wx1, 0.35, 3.0]] as Hole[],
    back: [-hw * 0.5, 0, hw * 0.5].map((x) => [x - 0.7, x + 0.7, 1.0, 2.3] as Hole),
    side: [[-0.7, 0.7, 1.0, 2.3]] as Hole[],
  };
}

/** The walls, floors and ceilings seen from inside, the partitions: the same for every home of that plan. */
export function homeShell(h: ResHome, p: HomePlan): Tris {
  const t: Tris = { pos: [], col: [] };
  const G = p.garage, L = p.living, D = p.door, GD = p.garageDoor, I = p.inner;
  // --- the garage: floor, ceiling, walls (its door at the front, the one into the house) ---
  quad(t, [G.x0, G.y0 + 0.008, G.z1], [G.x1, G.y0 + 0.008, G.z1], [G.x1, G.y0 + 0.008, G.z0], [G.x0, G.y0 + 0.008, G.z0], GARAGE_FLOOR);
  quad(t, [G.x0, G.y1, G.z0], [G.x1, G.y1, G.z0], [G.x1, G.y1, G.z1], [G.x0, G.y1, G.z1], GARAGE_CEIL);
  wall(t, 'x', G.x0, 1, G.z0, G.z1, G.y0, G.y1, [], GARAGE_WALL);
  wall(t, 'x', G.x1, -1, G.z0, G.z1, G.y0, G.y1, [[I.z0, I.z1, I.y0, I.y1]], GARAGE_WALL);
  wall(t, 'z', G.z0, 1, G.x0, G.x1, G.y0, G.y1, [], GARAGE_WALL);
  wall(t, 'z', G.z1, -1, G.x0, G.x1, G.y0, G.y1, [[GD.x0, GD.x1, GD.y0 - 0.2, GD.y1]], GARAGE_WALL);
  reveal(t, { ...GD, y0: G.y0, z0: G.z1, z1: p.garageZ }, 'z', GARAGE_WALL);
  // --- the house: its ceiling, a wooden floor; the bungalow's walls (the modern house has its own inside) ---
  quad(t, [L.x0, L.y1, L.z0], [L.x1, L.y1, L.z0], [L.x1, L.y1, L.z1], [L.x0, L.y1, L.z1], CEIL);
  quad(t, [L.x0, L.y0 + 0.006, L.z1], [L.x1, L.y0 + 0.006, L.z1], [L.x1, L.y0 + 0.006, L.z0], [L.x0, L.y0 + 0.006, L.z0], FLOOR_WOOD);
  const doorHole: Hole = [D.x0, D.x1, D.y0 - 0.2, D.y1];
  if (h.kind === 'bungalow') {
    const win = bungalowWindows(h);
    wall(t, 'z', L.z1, -1, L.x0, L.x1, L.y0, L.y1, [doorHole, ...win.front], WALL);
    wall(t, 'z', L.z0, 1, L.x0, L.x1, L.y0, L.y1, win.back, WALL);
    wall(t, 'x', L.x1, -1, L.z0, L.z1, L.y0, L.y1, win.side, WALL);
    wall(t, 'x', L.x0, 1, L.z0, L.z1, L.y0, L.y1, [[I.z0, I.z1, I.y0, I.y1]], WALL);
  }
  // the doors' reveals: the front door's (through the front wall), the one into the garage
  reveal(t, { ...D, z0: L.z1, z1: p.doorZ }, 'z', REVEAL);
  quad(t, [D.x0, D.y0, p.doorZ], [D.x1, D.y0, p.doorZ], [D.x1, D.y0, L.z1], [D.x0, D.y0, L.z1], FLOOR_WOOD);
  reveal(t, { ...I, x0: G.x1, x1: L.x0 }, 'x', REVEAL);
  quad(t, [G.x1, L.y0 + 0.006, I.z1], [L.x0, L.y0 + 0.006, I.z1], [L.x0, L.y0 + 0.006, I.z0], [G.x1, L.y0 + 0.006, I.z0], FLOOR_WOOD);
  quad(t, [G.x1, G.y0, I.z0], [G.x1, G.y0, I.z1], [G.x1, L.y0, I.z1], [G.x1, L.y0, I.z0], REVEAL);
  // the partitions (both faces), the step into the garage
  for (const q of p.pieces) if (q.kind === 'wall' || q.kind === 'step') box(t, q, q.kind === 'wall' ? WALL : rgb(PIECE.step!));
  return t;
}

const colorOf = (h: ResHome, q: Piece, i: number): RGB => {
  if (q.kind === 'duvet') return rgb(DUVETS[Math.floor(hash(h.id, i) * DUVETS.length)]);
  if (q.kind === 'sofa') return rgb(SOFAS[Math.floor(hash(h.id, 40) * SOFAS.length)]);
  if (q.kind === 'rug') return rgb(RUGS[Math.floor(hash(h.id, 41 + i) * RUGS.length)]);
  return rgb(PIECE[q.kind] ?? 0xcccccc);
};

/** The furniture of a home (`lit` gets the lamps' shades: they glow in the evening). */
export function homeFurniture(h: ResHome, p: HomePlan): { body: Tris; lit: Tris } {
  const body: Tris = { pos: [], col: [] }, lit: Tris = { pos: [], col: [] };
  p.pieces.forEach((q, i) => {
    if (q.kind === 'wall' || q.kind === 'step') return;
    if (q.kind === 'rug' || q.kind === 'mat') {
      const c = colorOf(h, q, i);
      quad(body, [q.x0, q.y1, q.z1], [q.x1, q.y1, q.z1], [q.x1, q.y1, q.z0], [q.x0, q.y1, q.z0], c);
      return;
    }
    if (q.kind === 'painting') {
      // (blocks of red, blue and cream, as on the picture)
      const w = (q.x1 - q.x0) / 3;
      [0xc0392b, 0x2c4a7a, 0xefe8dc].forEach((c, k) => box(body, { ...q, x0: q.x0 + k * w, x1: q.x0 + (k + 1) * w }, rgb(c)));
      return;
    }
    if (q.kind === 'pendant') {
      // (a black shade, glowing under)
      box(body, q, rgb(BLACK));
      quad(lit, [q.x0 + 0.03, q.y0 - 0.002, q.z0 + 0.03], [q.x1 - 0.03, q.y0 - 0.002, q.z0 + 0.03], [q.x1 - 0.03, q.y0 - 0.002, q.z1 - 0.03], [q.x0 + 0.03, q.y0 - 0.002, q.z1 - 0.03], rgb(0xfff1c9));
      return;
    }
    if (q.kind === 'ledbar') {
      // (seen from under: its glowing face down)
      const c = rgb(PIECE.ledbar!);
      quad(lit, [q.x0, q.y0, q.z0], [q.x1, q.y0, q.z0], [q.x1, q.y0, q.z1], [q.x0, q.y0, q.z1], c);
      box(body, { ...q, y0: q.y0 + 0.005 }, rgb(BLACK));
      return;
    }
    if (q.kind === 'plant') {
      // (leaves: a few crossed boxes, two greens)
      const cx = (q.x0 + q.x1) / 2, cz = (q.z0 + q.z1) / 2, r = (q.x1 - q.x0) / 2;
      for (let k = 0; k < 3; k++) {
        const y0 = q.y0 + (q.y1 - q.y0) * k * 0.28, y1 = Math.min(q.y1, y0 + (q.y1 - q.y0) * 0.45), rr = r * (1 - k * 0.25);
        box(body, { x0: cx - rr, x1: cx + rr, y0, y1, z0: cz - rr * 0.35, z1: cz + rr * 0.35 }, rgb(k % 2 ? 0x4f8f45 : 0x356b33));
        box(body, { x0: cx - rr * 0.35, x1: cx + rr * 0.35, y0, y1, z0: cz - rr, z1: cz + rr }, rgb(k % 2 ? 0x356b33 : 0x4f8f45));
      }
      return;
    }
    box(LIT_KINDS.has(q.kind) ? lit : body, q, colorOf(h, q, i));
  });
  // ceiling lights: a flat round-ish panel in each room
  const L = p.living;
  const panel = (x: number, z: number, y: number, r: number) => box(lit, { x0: x - r, x1: x + r, y0: y - 0.04, y1: y, z0: z - r, z1: z + r }, rgb(0xfff4d6));
  panel((L.x0 + p.bedX) / 2, (L.z0 + p.bedZ) / 2, L.y1, 0.25);
  panel((p.bedX + L.x1) / 2, (L.z0 + p.bedZ) / 2, L.y1, 0.25);
  return { body, lit };
}
