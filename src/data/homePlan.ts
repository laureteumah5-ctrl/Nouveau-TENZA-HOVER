// The inside of the homes of the Quartier des Cèdres (pure data, house frame
// of data/residentialLots: x across the front, the garage on its -x side,
// z towards the street, y up from the lot): the garage (its door on the
// front, a door into the house), the ground floor (the front door, the
// living room and the kitchen at the front, two bedrooms at the back), where
// the floors are, the walls and the furniture the rider bumps into, the parts
// of the outside shell cut away (the doors' openings, the rooms' volumes).
// The modern house is laid out on the player's model (its metres, stretched
// to the home's size); the bungalow on its own walls.
import type { ResHome } from './residentialLots';

export interface Rect { x0: number; x1: number; z0: number; z1: number }
export interface Box3 extends Rect { y0: number; y1: number }
export type PieceKind =
  | 'wall' | 'bed' | 'pillow' | 'duvet' | 'nightstand' | 'wardrobe' | 'sofa' | 'cushion' | 'table' | 'tv' | 'tvstand' | 'counter' | 'worktop' | 'fridge'
  | 'island' | 'stool' | 'rug' | 'lamp' | 'desk' | 'shelf' | 'bench' | 'rack' | 'step' | 'mat'
  | 'panel' | 'painting' | 'pillowR' | 'pillowB' | 'throw' | 'legs' | 'glass' | 'pot' | 'plant' | 'floorlamp' | 'cabinet' | 'splash' | 'hood' | 'oven'
  | 'seat' | 'cord' | 'pendant' | 'beam' | 'ledbar' | 'drawer' | 'pegboard' | 'tool' | 'toolR' | 'toolY' | 'upper' | 'stripe' | 'joist';
/** A piece of furniture (a box): `solid` ones are colliders. */
export interface Piece extends Box3 { kind: PieceKind; solid: boolean }
/** A spot of the garage's rack: a board stands there, nose up (x, z its foot; `face` its deck's facing, rad). */
export interface RackSlot { x: number; z: number; face: number }

export interface HomePlan {
  /** The garage and the ground floor (their floor and ceiling heights). */
  garage: Box3;
  living: Box3;
  /** The front door's opening (on the front, z its outer face), the hinge on its x0 side. */
  door: Box3;
  /** The garage door's opening (on the front). */
  garageDoor: Box3;
  /** The opening between the garage and the house (in the wall at x = living.x0). */
  inner: Box3;
  /** Where the front door's leaf and the garage door stand (z). */
  doorZ: number;
  garageZ: number;
  /** The wall of the bedrooms (z) and the one between them (x). */
  bedZ: number;
  bedX: number;
  /** Cut out of the outside shell (the rooms, the openings). */
  carve: Box3[];
  /** The walls (colliders; the openings left out). */
  walls: Box3[];
  /** Inside walls drawn (the partitions) and the furniture. */
  pieces: Piece[];
  /** Where the floor is (y), from the front step to the rooms (later ones win). */
  floors: (Rect & { y: number })[];
  rack: RackSlot[];
}

/** The player's modern house as modelled: its size (m). */
export const MODEL_W = 14.788;
export const MODEL_D = 6.438;
/** How thick the walls are (colliders). */
const T = 0.3;

const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): Box3 => ({ x0: Math.min(x0, x1), x1: Math.max(x0, x1), y0, y1, z0: Math.min(z0, z1), z1: Math.max(z0, z1) });

function shell(h: ResHome) {
  const W = h.w + h.garageW;
  if (h.kind === 'bungalow') {
    const hw = W / 2, hd = h.d / 2, xg = -hw + h.garageW;
    const doorX = xg + 1.1;
    return {
      outer: { x0: -hw, x1: hw, z0: -hd, z1: hd } as Rect,
      frontL: hd,
      backL: -hd,
      doorZ: hd + 0.02,
      garageZ: hd + 0.03,
      garage: box(-hw + 0.25, xg - 0.12, 0.05, 3.05, -hd + 0.25, hd - 0.25),
      living: box(xg + 0.12, hw - 0.25, 0.25, 3.05, -hd + 0.25, hd - 0.25),
      door: box(doorX - 0.6, doorX + 0.6, 0.25, 2.5, hd - 0.4, hd + 0.12),
      garageDoor: box(h.garageX - h.garageDoorW / 2, h.garageX + h.garageDoorW / 2, 0.05, 2.35, hd - 0.4, hd + 0.1),
      wallTop: 3.6,
      // (the front step)
      step: { x0: doorX - 1.1, x1: doorX + 1.1, z0: hd, z1: hd + 1.1, y: 0.2 } as Rect & { y: number },
    };
  }
  // the model, its metres stretched to this home
  const sx = W / MODEL_W, sz = h.d / MODEL_D, sy = h.kind === 'villa' ? 1.08 : 1;
  const X = (x: number) => x * sx, Z = (z: number) => z * sz, Y = (y: number) => y * sy;
  return {
    outer: { x0: X(-6.88), x1: X(6.79), z0: Z(-2.83), z1: Z(2.83) } as Rect,
    frontL: Z(2.5),
    backL: Z(-2.5),
    doorZ: Z(2.88),
    garageZ: Z(2.76),
    garage: box(X(-6.62), X(-2.97), Y(0.02), Y(2.95), Z(-2.57), Z(2.57)),
    living: box(X(-2.69), X(6.42), Y(0.49), Y(2.86), Z(-2.08), Z(2.15)),
    door: box(X(-2.40), X(-1.45), Y(0.41), Y(2.55), Z(1.9), Z(3.0)),
    garageDoor: box(X(-6.27), X(-3.34), Y(0), Y(2.36), Z(2.3), Z(2.9)),
    wallTop: Y(3.18),
    // (the terrace of the base, in front of the house, beside the garage)
    step: { x0: X(-2.98), x1: X(7.15), z0: Z(1.9), z1: Z(3.22), y: Y(0.4) } as Rect & { y: number },
  };
}

/** The plan of a home (the same every time for the same home). */
export function homePlan(h: ResHome): HomePlan {
  const s = shell(h);
  const { garage: G, living: L, door: D, garageDoor: GD } = s;
  const pieces: Piece[] = [];
  const walls: Box3[] = [];
  const add = (kind: PieceKind, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, solid = false) => {
    const b = box(x0, x1, y0, y1, z0, z1);
    pieces.push({ ...b, kind, solid });
  };
  const top = s.wallTop + 0.4;
  const LW = L.x1 - L.x0, LD = L.z1 - L.z0;
  const fy = L.y0, gy = G.y0;

  // --- the outside walls (colliders, round both rooms; the openings left out) ---
  const O = s.outer;
  const wallX = (x0: number, x1: number, z0: number, z1: number) => walls.push(box(x0, x1, 0, top, z0, z1));
  wallX(O.x0, G.x1, O.z0 - T / 2, G.z0); // back
  wallX(G.x1, O.x1, s.backL - T / 2, L.z0);
  wallX(O.x0 - T / 2, G.x0, O.z0, O.z1); // the garage's far side
  wallX(L.x1, O.x1 + T / 2, O.z0, O.z1); // the other side
  // the front: the garage's (round its door), the house's (round the front door)
  const frontG = Math.max(G.z1, GD.z0);
  wallX(O.x0, GD.x0, frontG, O.z1);
  wallX(GD.x1, L.x0, frontG, O.z1);
  const frontL = L.z1;
  wallX(L.x0, D.x0, frontL, Math.max(s.frontL, s.doorZ));
  wallX(D.x1, L.x1, frontL, s.frontL);
  // between the garage and the house, its door near the front
  const inner = box(G.x1, L.x0, gy, fy + 2.15, L.z1 - 2.4, L.z1 - 1.3);
  wallX(G.x1, L.x0, O.z0, inner.z0);
  wallX(G.x1, L.x0, inner.z1, O.z1);
  // (a step down into the garage from that door)
  if (fy - gy > 0.15) add('step', G.x1 - 0.7, G.x1, gy, gy + (fy - gy) / 2, inner.z0, inner.z1, false);

  // --- the bedrooms at the back: a wall across with two doors, one between them ---
  const bedZ = L.z0 + Math.max(2.9, Math.min(4.2, LD * 0.46));
  const bedX = L.x0 + LW * 0.52;
  const part = (x0: number, x1: number, z0: number, z1: number) => {
    add('wall', x0, x1, fy, L.y1, z0, z1, true);
  };
  const dA = [bedX - 1.4, bedX - 0.4], dB = [bedX + 0.4, bedX + 1.4];
  part(L.x0, dA[0], bedZ - 0.06, bedZ + 0.06);
  part(dA[1], dB[0], bedZ - 0.06, bedZ + 0.06);
  part(dB[1], L.x1, bedZ - 0.06, bedZ + 0.06);
  part(bedX - 0.06, bedX + 0.06, L.z0, bedZ);

  // --- bedroom A (the big one): a double bed against a wooden wall, nightstands, a wardrobe ---
  {
    const cx = (L.x0 + bedX) / 2 + 0.4, bw = 1.6, bl = 2.05;
    add('panel', cx - 1.5, cx + 1.5, fy, L.y1, L.z0, L.z0 + 0.04);
    add('bed', cx - bw / 2, cx + bw / 2, fy, fy + 0.45, L.z0 + 0.04, L.z0 + bl, true);
    add('duvet', cx - bw / 2 - 0.02, cx + bw / 2 + 0.02, fy + 0.45, fy + 0.55, L.z0 + 0.6, L.z0 + bl + 0.02);
    add('throw', cx - bw / 2 - 0.03, cx + bw / 2 + 0.03, fy + 0.55, fy + 0.57, L.z0 + bl - 0.55, L.z0 + bl - 0.15);
    for (const k of [-1, 1]) {
      add('pillow', cx + k * 0.4 - 0.32, cx + k * 0.4 + 0.32, fy + 0.45, fy + 0.6, L.z0 + 0.12, L.z0 + 0.5);
      add('nightstand', cx + k * (bw / 2 + 0.3) - 0.24, cx + k * (bw / 2 + 0.3) + 0.24, fy, fy + 0.55, L.z0 + 0.04, L.z0 + 0.46, true);
      add('lamp', cx + k * (bw / 2 + 0.3) - 0.08, cx + k * (bw / 2 + 0.3) + 0.08, fy + 0.55, fy + 0.85, L.z0 + 0.17, L.z0 + 0.33);
    }
    add('wardrobe', L.x0, L.x0 + 0.6, fy, fy + 2.2, L.z0 + 0.2, Math.min(bedZ - 0.3, L.z0 + 2.0), true);
    add('rug', cx - 1.1, cx + 1.1, fy, fy + 0.012, L.z0 + bl - 0.4, Math.min(bedZ - 0.15, L.z0 + bl + 0.9));
    add('pot', bedX - 0.55, bedX - 0.2, fy, fy + 0.4, L.z0 + 0.1, L.z0 + 0.45, true);
    add('plant', bedX - 0.62, bedX - 0.13, fy + 0.4, fy + 1.2, L.z0 + 0.03, L.z0 + 0.52);
  }
  // --- bedroom B: two single beds (one in a small room), a desk ---
  {
    const rw = L.x1 - bedX, two = rw > 3.2;
    const xs = two ? [bedX + rw * 0.3, bedX + rw * 0.72] : [bedX + rw * 0.5];
    for (const x of xs) {
      add('bed', x - 0.47, x + 0.47, fy, fy + 0.42, L.z0, L.z0 + 1.95, true);
      add('duvet', x - 0.49, x + 0.49, fy + 0.42, fy + 0.52, L.z0 + 0.55, L.z0 + 1.97);
      add('pillow', x - 0.3, x + 0.3, fy + 0.42, fy + 0.56, L.z0 + 0.1, L.z0 + 0.45);
    }
    if (bedZ - L.z0 > 2.9) add('desk', L.x1 - 1.3, L.x1, fy, fy + 0.75, bedZ - 0.75, bedZ - 0.1, true);
  }
  // --- the living room (front, the garage's side), as on the picture: a walnut wall with the TV,
  // a cream sofa facing it (red, brown and cream cushions, a blue throw), a wood and glass table,
  // a cream rug, plants by the windows, a black arc lamp, a painting, a red beam, black light bars ---
  const front0 = bedZ + 0.06;
  const livX1 = L.x0 + LW * 0.55;
  const zone = L.z1 - front0;
  {
    const px0 = Math.max(L.x0 + 1.7, D.x1 + 0.6), px1 = Math.min(dA[0] - 0.25, px0 + 3.2), pm = (px0 + px1) / 2;
    add('panel', px0, px1, fy, L.y1, front0, front0 + 0.05);
    add('tvstand', pm - 1.0, pm + 1.0, fy, fy + 0.42, front0 + 0.05, front0 + 0.47, true);
    add('tv', pm - 0.7, pm + 0.7, fy + 0.85, fy + 1.65, front0 + 0.05, front0 + 0.11);
    add('painting', L.x0 + 0.35, L.x0 + 1.35, fy + 1.1, fy + 1.9, front0 + 0.06, front0 + 0.09);
    // (the sofa: its seat facing the TV, its back to the front windows; a chaise on the kitchen's side)
    const sz0 = front0 + Math.min(1.95, zone - 1.4), sz1 = sz0 + 0.95;
    const s0 = px0 - 0.1, s1 = Math.min(livX1 - 0.3, px1 + 0.2);
    add('sofa', s0, s1, fy, fy + 0.42, sz0, sz1, true);
    add('sofa', s0, s1, fy + 0.42, fy + 0.82, sz1 - 0.25, sz1, true);
    add('sofa', s0 - 0.25, s0, fy, fy + 0.62, sz0, sz1, true);
    add('sofa', s1 - 0.9, s1, fy, fy + 0.42, sz0 - 0.75, sz0, true);
    add('cushion', s0 + 0.05, s1 - 0.05, fy + 0.42, fy + 0.52, sz0 + 0.05, sz1 - 0.25);
    const cols: PieceKind[] = ['pillowR', 'pillowB', 'pillow', 'pillowR', 'pillowB'];
    const n = Math.max(2, Math.min(5, Math.floor((s1 - s0) / 0.55)));
    for (let i = 0; i < n; i++) {
      const x = s0 + 0.35 + ((s1 - s0 - 0.7) * i) / Math.max(1, n - 1);
      add(cols[i % cols.length], x - 0.22, x + 0.22, fy + 0.52, fy + 0.95, sz1 - 0.37, sz1 - 0.23);
    }
    add('throw', s0 + 0.3, s0 + 0.9, fy + 0.52, fy + 0.545, sz0 - 0.02, sz1 - 0.25);
    // (the table between the sofa and the TV: a walnut top, a glass half, black legs)
    const tz0 = front0 + 0.75, tz1 = Math.max(tz0 + 0.45, sz0 - 0.4), tx0 = pm - 0.65, tx1 = pm + 0.65;
    add('table', tx0, tx1, fy + 0.34, fy + 0.4, tz0, tz1, true);
    add('legs', tx0 + 0.05, tx1 - 0.05, fy, fy + 0.34, tz0 + 0.05, tz1 - 0.05);
    add('glass', (tx0 + tx1) / 2, tx1, fy + 0.4, fy + 0.41, tz0, tz1);
    add('rug', s0 - 0.2, s1 + 0.2, fy, fy + 0.012, front0 + 0.55, sz1 + 0.1);
    // (plants in their pots, the arc lamp: by the front windows)
    for (const x of [livX1 - 0.45, L.x0 + 1.95]) {
      if (Math.abs(x - (D.x0 + D.x1) / 2) < 1.2) continue;
      add('pot', x - 0.22, x + 0.22, fy, fy + 0.45, L.z1 - 0.55, L.z1 - 0.11, true);
      add('plant', x - 0.35, x + 0.35, fy + 0.45, fy + 1.45, L.z1 - 0.68, L.z1 - 0.02);
    }
    add('floorlamp', s1 + 0.15, s1 + 0.22, fy, fy + 1.75, sz1 - 0.1, sz1 - 0.03, true);
    add('floorlamp', s1 - 0.3, s1 + 0.22, fy + 1.7, fy + 1.77, sz1 - 0.1, sz1 - 0.03);
    add('lamp', s1 - 0.42, s1 - 0.18, fy + 1.55, fy + 1.72, sz1 - 0.18, sz1 + 0.05);
    add('mat', D.x0, D.x1, fy, fy + 0.015, L.z1 - 0.9, L.z1 - 0.1);
  }
  // --- the kitchen (front, the far side): walnut tall cabinets, white counters and a red hood
  // along the wall, a red island with a white top, blue stools, black pendant lamps ---
  {
    const kz0 = front0 + 0.2, kz1 = L.z1 - 0.3;
    add('cabinet', L.x1 - 0.65, L.x1, fy, L.y1 - 0.1, kz0, kz0 + 1.3, true);
    add('fridge', L.x1 - 0.67, L.x1 - 0.65, fy + 0.1, fy + 1.9, kz0 + 0.05, kz0 + 0.65);
    add('counter', L.x1 - 0.62, L.x1, fy, fy + 0.88, kz0 + 1.3, kz1, true);
    add('worktop', L.x1 - 0.65, L.x1, fy + 0.88, fy + 0.92, kz0 + 1.3, kz1);
    add('splash', L.x1 - 0.02, L.x1, fy + 0.92, fy + 1.5, kz0 + 1.3, kz1);
    const hz = (kz0 + 1.3 + kz1) / 2;
    if (kz1 - kz0 - 1.3 > 1.2) {
      add('hood', L.x1 - 0.55, L.x1, fy + 1.65, fy + 1.95, hz - 0.45, hz + 0.45);
      add('hood', L.x1 - 0.25, L.x1, fy + 1.95, L.y1, hz - 0.18, hz + 0.18);
      add('oven', L.x1 - 0.63, L.x1 - 0.61, fy + 0.15, fy + 0.75, hz - 0.3, hz + 0.3);
    }
    const ix0 = Math.max(livX1 + 0.6, L.x1 - 3.6), ix1 = L.x1 - 1.6;
    if (ix1 - ix0 > 1.0) {
      const iz = Math.min((kz0 + kz1) / 2, kz1 - 1.1);
      add('island', ix0, ix1, fy, fy + 0.9, iz - 0.4, iz + 0.4, true);
      add('worktop', ix0 - 0.05, ix1 + 0.05, fy + 0.9, fy + 0.95, iz - 0.48, iz + 0.48);
      for (let x = ix0 + 0.35; x < ix1 - 0.2; x += 0.7) {
        add('stool', x - 0.03, x + 0.03, fy, fy + 0.62, iz + 0.62, iz + 0.68);
        add('seat', x - 0.2, x + 0.2, fy + 0.62, fy + 0.72, iz + 0.45, iz + 0.85);
        add('seat', x - 0.2, x + 0.2, fy + 0.72, fy + 1.0, iz + 0.8, iz + 0.86);
      }
      for (let x = ix0 + 0.3; x < ix1; x += Math.max(0.6, (ix1 - ix0) / 3)) {
        add('cord', x - 0.006, x + 0.006, fy + 1.75, L.y1, iz - 0.006, iz + 0.006);
        add('pendant', x - 0.15, x + 0.15, fy + 1.55, fy + 1.75, iz - 0.15, iz + 0.15);
      }
    }
  }
  // the ceiling: a red beam over the line of the bedrooms, black light bars across the front rooms
  add('beam', L.x0, L.x1, L.y1 - 0.28, L.y1, front0 - 0.06, front0 + 0.14);
  for (const z of [front0 + zone * 0.35, front0 + zone * 0.72]) add('ledbar', L.x0 + 0.6, livX1 - 0.4, L.y1 - 0.05, L.y1, z - 0.05, z + 0.05);

  let garageCab = G.z0;
  // --- the garage, as on the picture: a walnut bench with drawers at the back, a black pegboard of
  // tools above it, walnut cupboards over that; tall walnut cupboards with a red stripe on the
  // house's side; red beams along the ceiling, black joists with light bars; the boards on the walls ---
  {
    const bx0 = G.x0 + 0.15, bx1 = G.x1 - 0.15;
    add('bench', bx0, bx1, gy, gy + 0.9, G.z0, G.z0 + 0.6, true);
    add('worktop', bx0, bx1, gy + 0.9, gy + 0.95, G.z0, G.z0 + 0.62);
    for (let x = bx0 + 0.1; x + 0.5 < bx1; x += 0.6) for (const y of [0.2, 0.45, 0.7]) add('drawer', x, x + 0.5, gy + y - 0.01, gy + y + 0.01, G.z0 + 0.6, G.z0 + 0.61);
    add('pegboard', bx0 + 0.1, bx1 - 0.1, gy + 1.1, gy + 1.85, G.z0, G.z0 + 0.03);
    const tk: PieceKind[] = ['toolR', 'toolY', 'tool', 'tool', 'toolR', 'tool', 'toolY'];
    let i = 0;
    for (let x = bx0 + 0.3; x < bx1 - 0.3; x += 0.28, i++) {
      const tall = i % 3 === 0;
      add(tk[i % tk.length], x - 0.05, x + 0.05, gy + (tall ? 1.25 : 1.45), gy + 1.72, G.z0 + 0.03, G.z0 + 0.07);
    }
    add('upper', bx0, bx1, gy + 2.0, Math.min(G.y1 - 0.15, gy + 2.6), G.z0, G.z0 + 0.4, true);
    add('stripe', bx0, bx1, gy + 2.0, gy + 2.03, G.z0 + 0.4, G.z0 + 0.41);
    // (tall cupboards on the house's side, near the back)
    const cz0 = G.z0 + 0.7, cz1 = Math.min(inner.z0 - 1.4, cz0 + 1.3);
    if (cz1 - cz0 > 0.6) {
      add('cabinet', G.x1 - 0.6, G.x1, gy, Math.min(G.y1 - 0.2, gy + 2.4), cz0, cz1, true);
      for (const z of [cz0 + (cz1 - cz0) / 2]) add('stripe', G.x1 - 0.61, G.x1 - 0.6, gy + 0.1, gy + 2.3, z - 0.02, z + 0.02);
    }
    for (const x of [G.x0, G.x1 - 0.15]) add('beam', x, x + 0.15, G.y1 - 0.25, G.y1, G.z0, G.z1);
    for (let z = G.z0 + 1.0; z < G.z1 - 0.5; z += 1.3) {
      add('joist', G.x0 + 0.15, G.x1 - 0.15, G.y1 - 0.12, G.y1, z - 0.04, z + 0.04);
      add('ledbar', G.x0 + 0.5, G.x1 - 0.5, G.y1 - 0.15, G.y1 - 0.12, z - 0.03, z + 0.03);
    }
    for (const x of [G.x0 + 1.0, G.x1 - 1.0]) add('ledbar', x - 0.03, x + 0.03, G.y1 - 0.15, G.y1 - 0.12, G.z0 + 0.8, G.z1 - 0.6);
    if (cz1 - cz0 > 0.6) garageCab = cz1;
  }
  const rack: RackSlot[] = [];
  // (the boards hang on the walls: the far one from the bench to near the door, the house's one past the cupboards)
  for (let z = G.z0 + 0.95; z < GD.z0 - 0.9; z += 0.7) rack.push({ x: G.x0 + 0.2, z, face: Math.PI / 2 });
  for (let z = garageCab + 0.45; z < inner.z0 - 0.6; z += 0.7) rack.push({ x: G.x1 - 0.2, z, face: -Math.PI / 2 });
  if (rack.length) add('rack', G.x0, G.x0 + 0.12, gy + 1.7, gy + 1.78, G.z0 + 0.6, GD.z0 - 0.6);

  // --- floors: the lot, the step or terrace, the garage, the rooms ---
  const floors: (Rect & { y: number })[] = [
    s.step,
    { x0: D.x0, x1: D.x1, z0: L.z1 - 0.2, z1: D.z1, y: Math.max(s.step.y, fy - 0.08) },
    { x0: G.x0 - 0.05, x1: G.x1 + 0.05, z0: G.z0, z1: O.z1 + 0.05, y: gy },
    { x0: L.x0 - 0.05, x1: L.x1, z0: L.z0, z1: L.z1, y: fy },
    // (the way into the garage: through the wall, the step down)
    { x0: G.x1, x1: L.x0, z0: inner.z0, z1: inner.z1, y: fy },
    ...(fy - gy > 0.15 ? [{ x0: G.x1 - 0.7, x1: G.x1, z0: inner.z0, z1: inner.z1, y: gy + (fy - gy) / 2 }] : []),
  ];

  const carve: Box3[] = [
    box(L.x0, L.x1, fy + 0.012, L.y1, L.z0, L.z1),
    box(G.x0, G.x1 + 0.02, gy - 0.1, G.y1, G.z0, G.z1),
    box(D.x0, D.x1, D.y0, D.y1, D.z0, D.z1 + 0.5),
    box(GD.x0, GD.x1, GD.y0 - 0.1, GD.y1, GD.z0, GD.z1 + 0.5),
    box(inner.x0 - 0.3, inner.x1 + 0.3, inner.y0, inner.y1, inner.z0, inner.z1),
  ];
  return { garage: G, living: L, door: D, garageDoor: GD, inner, doorZ: s.doorZ, garageZ: s.garageZ, bedZ, bedX, carve, walls, pieces, floors, rack };
}

const plans = new Map<number, HomePlan>();
/** The plan of a home, worked out once. */
export function planOf(h: ResHome): HomePlan {
  let p = plans.get(h.id);
  if (!p) {
    p = homePlan(h);
    plans.set(h.id, p);
  }
  return p;
}

/** A point of the house frame inside a rectangle. */
export const inRect = (r: Rect, x: number, z: number, m = 0) => x >= r.x0 - m && x <= r.x1 + m && z >= r.z0 - m && z <= r.z1 + m;

/** The floor's height at a point of the house frame (null: not on the house). */
export function planFloor(p: HomePlan, x: number, z: number): number | null {
  let y: number | null = null;
  for (const f of p.floors) if (inRect(f, x, z)) y = f.y;
  return y;
}
