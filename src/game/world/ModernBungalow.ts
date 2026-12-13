// The bungalow of the Quartier des Cèdres: the ground floor of the player's
// modern house on its own (one storey, flat roof with a coloured fascia, a
// grey garage door on the left, a wooden door in a wooden panel, a tall
// window, a vertical wooden panel). Pure triangles (no three.js), in the house
// frame of data/residentialLots (x across the front, y up, z towards the
// street), like world/HouseModel.
import type { ResHome } from '../../data/residentialLots';

type RGB = [number, number, number];
export interface Tris { pos: number[]; col: number[] }
const rgb = (hex: number): RGB => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
const hash = (a: number, b: number) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const PLINTH = rgb(0x8b8f96), WOOD = rgb(0x8a5a36), DARK_WOOD = rgb(0x5a3a22), FRAME = rgb(0x1f2329), GARAGE = rgb(0x7d838c), STEP = rgb(0xc4c7cc), ROOF = rgb(0x4b5058);
const GLASS = rgb(0x3d5a70), LIT = rgb(0xffd98a);
const FASCIAS = [0xc0393b, 0xc0393b, 0x2b2e34, 0x6b4a2e, 0x3d5a70];
/** Height of its walls. */
export const BUNGALOW_WALL = 3.3;

/** Box (faces turned outwards). */
function box(t: Tris, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, c: RGB, top: RGB = c) {
  const q = (a: number[], b: number[], cc: number[], d: number[], col: RGB) => {
    for (const p of [a, b, cc, a, cc, d]) {
      t.pos.push(p[0], p[1], p[2]);
      t.col.push(col[0], col[1], col[2]);
    }
  };
  q([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], c);
  q([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], c);
  q([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], c);
  q([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], c);
  q([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], top);
  q([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], c);
}

/** Where its front door is (house frame x). */
export const bungalowDoorX = (h: { w: number; garageW: number }) => -(h.w + h.garageW) / 2 + h.garageW + 1.1;

/** The triangles of a bungalow: `body` always the same, `glass` its windows, `lit` those lit in the evening (if `livedIn`). `detail` false: from afar. */
export function bungalowShape(h: ResHome, detail: boolean, livedIn: boolean): { body: Tris; glass: Tris; lit: Tris } {
  const body: Tris = { pos: [], col: [] }, glass: Tris = { pos: [], col: [] }, lit: Tris = { pos: [], col: [] };
  const W = h.w + h.garageW, hw = W / 2, hd = h.d / 2, H = BUNGALOW_WALL;
  const wall = rgb(h.wall), fascia = rgb(FASCIAS[Math.floor(hash(h.id, 5) * FASCIAS.length)]);
  const win = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, k: number) => {
    const on = livedIn && hash(h.id * 1.7 + x0, k) < 0.65;
    box(on ? lit : glass, x0, x1, y0, y1, z0, z1, on ? LIT : GLASS);
  };

  box(body, -hw - 0.05, hw + 0.05, 0, 0.25, -hd - 0.05, hd + 0.05, PLINTH);
  box(body, -hw, hw, 0, H, -hd, hd, wall);
  // flat roof: a slab with its coloured fascia all round, a little box of wood on it
  box(body, -hw - 0.35, hw + 0.35, H, H + 0.5, -hd - 0.35, hd + 0.35, fascia, ROOF);
  const gx = h.garageX;
  // the garage door (on the left of the front, as on the big house)
  box(body, gx - h.garageDoorW / 2, gx + h.garageDoorW / 2, 0.05, 2.35, hd, hd + 0.06, GARAGE);
  // the front door in its wooden panel, the tall window, the vertical wooden panel
  const dx0 = -hw + h.garageW + 0.2, dx1 = dx0 + 2.7;
  box(body, dx0, dx1, 0.25, H, hd, hd + 0.04, WOOD);
  const wx0 = dx1 + 0.7, wx1 = Math.min(hw - 3.2, wx0 + 4.4);
  const px0 = wx1 + 0.6, px1 = Math.min(hw - 0.5, px0 + 2.2);
  if (px1 - px0 > 0.8) box(body, px0, px1, 0.25, H, hd, hd + 0.04, WOOD);
  win(wx0, wx1, 0.35, H - 0.3, hd, hd + 0.05, 1);
  if (!detail) return { body, glass, lit };

  box(body, dx0 + 0.3, dx0 + 1.5, 0.25, 2.5, hd + 0.04, hd + 0.1, DARK_WOOD);
  win(dx0 + 1.65, dx0 + 2.3, 0.25, 2.5, hd + 0.04, hd + 0.08, 2);
  box(body, dx0 + 0.2, dx0 + 2.4, 0, 0.2, hd, hd + 1.1, STEP);
  // the window's black frame: around it, two uprights, a transom
  box(body, wx0 - 0.08, wx1 + 0.08, 0.27, 0.35, hd, hd + 0.08, FRAME);
  box(body, wx0 - 0.08, wx1 + 0.08, H - 0.3, H - 0.22, hd, hd + 0.08, FRAME);
  for (const x of [wx0 - 0.08, wx0 + (wx1 - wx0) / 3, wx0 + ((wx1 - wx0) * 2) / 3, wx1]) box(body, x, x + 0.08, 0.27, H - 0.22, hd, hd + 0.08, FRAME);
  box(body, wx0, wx1, (H + 0.35) / 2 - 0.04, (H + 0.35) / 2 + 0.04, hd, hd + 0.08, FRAME);
  // the garage door's panels, two small lamps beside it
  for (const y of [0.6, 1.15, 1.7]) box(body, gx - h.garageDoorW / 2 + 0.05, gx + h.garageDoorW / 2 - 0.05, y, y + 0.03, hd + 0.06, hd + 0.075, FRAME);
  for (const sx of [-1, 1]) box(lit, gx + sx * (h.garageDoorW / 2 + 0.35) - 0.07, gx + sx * (h.garageDoorW / 2 + 0.35) + 0.07, 2.2, 2.42, hd, hd + 0.1, LIT);
  // windows at the back and on the sides
  for (const x of [-hw * 0.5, 0, hw * 0.5]) win(x - 0.7, x + 0.7, 1.0, 2.3, -hd - 0.05, -hd, 3 + x);
  for (const sx of [-1, 1]) if (sx > 0) win(hw, hw + 0.05, 1.0, 2.3, -0.7, 0.7, 9);
  // on the roof, a box of wood (as on the big house)
  box(body, dx0, dx0 + 2.6, H + 0.5, H + 1.1, -1.2, 1.2, WOOD);
  return { body, glass, lit };
}
