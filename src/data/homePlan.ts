// The homes of the Quartier des Cèdres: the « Maison moderne » of the player's
// Blender model (build_maison.py), in the same metres. Pure data (no three.js):
// every piece of it as a shape and its material, what stops the rider (walls,
// windows, furniture, the railings), where the floors are (the garage, the
// ground floor, the stairs, the upper floor and its mezzanine), how high the
// ceilings are, and where the player's boards stand in the garage.
//
// Model frame (Blender): X along the front (left to right seen from the
// street), Y in depth (the front at 0, the street towards -Y), Z up, the lot
// at 0. House frame (data/residentialLots): x = X - CX, z = CY - Y (towards
// the street), y = Z: the garage on the -x side.
import type { ResHome } from './residentialLots';

export interface Rect { x0: number; x1: number; z0: number; z1: number }
export interface Box3 extends Rect { y0: number; y1: number }

/** The materials of the model (their colours: world/ModernHouse). */
export type Mat =
  | 'render' | 'paint' | 'ceiling' | 'frame' | 'black' | 'matte' | 'woodA' | 'woodB' | 'woodC' | 'doorWood' | 'oak' | 'walnut' | 'panel'
  | 'furn' | 'parquet' | 'tiles' | 'deck' | 'concrete' | 'garageFloor' | 'membrane' | 'white' | 'lacquer' | 'darkGrey' | 'grey' | 'steel'
  | 'brass' | 'glass' | 'blueGlass' | 'mezzGlass' | 'sheer' | 'led' | 'bulb' | 'lamp' | 'fabric' | 'cushionR' | 'cushionB' | 'cushionC'
  | 'throw' | 'velvet' | 'rug' | 'rugRed' | 'leaf' | 'olive' | 'tropical' | 'grass' | 'pampas' | 'bark' | 'terracotta' | 'potGrey'
  | 'potBlack' | 'tyre' | 'bikeRed' | 'bikeGrey' | 'yellow' | 'bottle' | 'toolRed' | 'canvas' | 'artBlue' | 'screen' | 'mulch'
  | 'book0' | 'book1' | 'book2' | 'book3' | 'book4' | 'book5'
  | 'mirror' | 'inox' | 'ceramic' | 'burner' | 'cardboard' | 'towel' | 'rugBlue' | 'rugGrey' | 'monitor';

/**
 * Where a piece is drawn: `outer` the outside (near), `shell` the inside seen
 * through the windows (near), `furn` the furniture of the home the rider is
 * at, `far` the plain house seen from afar, `both` near and far.
 */
export type Layer = 'outer' | 'shell' | 'furn' | 'far' | 'both';

/** The shapes (house frame, y above the lot). */
export type Shape =
  /** A box; `top` / `bottom`: another material for its top / bottom face. */
  | { s: 'box'; b: Box3; top?: Mat; bottom?: Mat }
  /** A box turned about y (by `a`, as three.js's rotation.y): its centre, its sizes along its own x and z. */
  | { s: 'rbox'; x: number; z: number; w: number; d: number; y0: number; y1: number; a: number }
  /** A cylinder or a cone along an axis: its two ends, their radii. */
  | { s: 'cyl'; a: [number, number, number]; b: [number, number, number]; r0: number; r1: number; n: number }
  /** A squashed sphere (radii along x, y, z). */
  | { s: 'blob'; x: number; y: number; z: number; rx: number; ry: number; rz: number }
  /** A beam from a to b, `w` wide (across, level) and `h` high. */
  | { s: 'seg'; a: [number, number, number]; b: [number, number, number]; w: number; h: number };
export interface Part { shape: Shape; m: Mat; layer: Layer }

/** What stops the rider (house frame; heights above the lot): `base` set, one passes under it. */
export interface Collider extends Box3 { tag: 'building' | 'prop'; base?: number }
/** A floor: its height, or a ramp (the stairs: y0 at x = x0 … y1 at x = x1). */
export interface Floor extends Rect { y: number; ramp?: { y0: number; y1: number } }
/** A ceiling over the floor at `level` (its height). */
export interface Ceiling extends Rect { level: number; y: number }
/** A spot of the garage's rack: a board stands there, nose up (x, z its foot; `face` its deck's facing, rad). */
export interface RackSlot { x: number; z: number; face: number }
/** A painting on a wall (house frame): its canvas's centre, size, the way it faces (nx, nz), which artwork. */
export interface Painting { art: number; x: number; y: number; z: number; w: number; h: number; nx: number; nz: number }
/** The living room's TV: its screen's centre and size (house frame), facing −x. */
export interface TvSpot { x: number; y: number; z: number; w: number; h: number }

export interface HomePlan {
  /** The garage and the house's ground floor, the upper floor (their floors and ceilings). */
  garage: Box3;
  living: Box3;
  upper: Box3;
  /** The front door's opening (on the front, the hinge on its x0 side), the garage door's. */
  door: Box3;
  garageDoor: Box3;
  /** Where the front door's leaf and the garage door stand (z of their outer face). */
  doorZ: number;
  garageZ: number;
  /** The middle of the path of stepping stones to the front door (x). */
  pathX: number;
  parts: Part[];
  colliders: Collider[];
  floors: Floor[];
  ceilings: Ceiling[];
  rack: RackSlot[];
  /** The charging point on the garage's wall (the front of its box). */
  charger: { x: number; z: number };
  paintings: Painting[];
  tv: TvSpot;
}

// --- The model's measurements (m) -------------------------------------------------------------
export const XL = 0.52, XR = 15.44, YF = 0, YB = 11, WT = 0.3;
const XLi = XL + WT, XRi = XR - WT, YFi = YF + WT, YBi = YB - WT;
export const Z_RDC = 0.4, Z_GAR = 0.05, Z_S0 = 3.2, Z_ET = 3.65, Z_R0 = 6.22, Z_R1 = 6.6;
const X_GAR = 5.04, X_P0 = 7.67, X_GL0 = 8.33, X_GL1 = 12.13, X_WP0 = 12.8, X_WP1 = 14.83;
const Y_MEZ = 5.5, Y_BAL = 1.5, FR_Y = -0.6, X_ROOF1 = 16.1, Y_ROOF1 = 11.3;
/** Where the garage's charging point is along its wall. */
const CHARGER_Y = 6.45;
const GD0 = 1.3, GD1 = 4.37, GD_H = 2.45;
// (along the mezzanine's edge, under it: out of the living room; its foot clear of the side window)
const ST_N = 18, ST_R = (Z_ET - Z_RDC) / ST_N, ST_G = 0.26, ST_XT = 9.8, ST_Y0 = 5.5, ST_Y1 = 6.5;
/** The bottom of the stairs (x of the model). */
const ST_X0 = ST_XT + (ST_N - 1) * ST_G;
/** The model's centre: the house frame's origin. */
export const CX = (XL + XR) / 2, CY = (YF + YB) / 2;
/** The house: across (garage included), in depth, its top (the stairwell on the roof). */
export const HOUSE_W = XR - XL, HOUSE_D = YB - YF, HOUSE_TOP = 7.67;
export const GARAGE_W = X_GAR - XL;
/** How far the red frame and the porch stand out in front of the house (m). */
export const FRONT_OUT = 1.22;

// --- From the model's frame to the house's ---------------------------------------------------------
const hx = (X: number) => X - CX, hz = (Y: number) => CY - Y;
/** A box of the model (X0..X1, Y0..Y1, Z0..Z1) in the house frame. */
export const mbox = (X0: number, X1: number, Y0: number, Y1: number, Z0: number, Z1: number): Box3 => ({
  x0: hx(Math.min(X0, X1)), x1: hx(Math.max(X0, X1)), z0: hz(Math.max(Y0, Y1)), z1: hz(Math.min(Y0, Y1)), y0: Math.min(Z0, Z1), y1: Math.max(Z0, Z1),
});
const P3 = (X: number, Y: number, Z: number): [number, number, number] => [hx(X), Z, hz(Y)];
/** Where the address goes: the middle of the wooden panel right of the bay window, its front (house frame). */
export const ADDRESS_PANEL = { x: hx((X_WP0 + X_WP1) / 2), z: hz(-0.1) };

function build(): HomePlan {
  const parts: Part[] = [];
  const colliders: Collider[] = [];
  let layer: Layer = 'outer';
  /** Moves what follows in depth (Y of the model; the workbench, clear of the door to the cellar). */
  let shiftY = 0;
  const Q = (X: number, Y: number, Z: number) => P3(X, Y + shiftY, Z);
  const box = (m: Mat, X0: number, X1: number, Y0: number, Y1: number, Z0: number, Z1: number, extra?: { top?: Mat; bottom?: Mat }) => {
    if (X1 - X0 < 1e-4 || Y1 - Y0 < 1e-4 || Z1 - Z0 < 1e-4) return;
    parts.push({ shape: { s: 'box', b: mbox(X0, X1, Y0 + shiftY, Y1 + shiftY, Z0, Z1), ...extra }, m, layer });
  };
  const solid = (tag: Collider['tag'], X0: number, X1: number, Y0: number, Y1: number, Z0: number, Z1: number, base?: number) => {
    if (X1 - X0 < 1e-4 || Y1 - Y0 < 1e-4 || Z1 - Z0 < 1e-4) return;
    // (what starts high upstairs or on a wall: one passes under it, if there is room)
    colliders.push({ ...mbox(X0, X1, Y0 + shiftY, Y1 + shiftY, Z0, Z1), tag, base: base ?? (Z0 > 0.6 ? Z0 : undefined) });
  };
  /** A box that stops the rider too (furniture: a prop; passed under when it starts high). */
  const piece = (m: Mat, X0: number, X1: number, Y0: number, Y1: number, Z0: number, Z1: number, tag: Collider['tag'] = 'prop') => {
    box(m, X0, X1, Y0, Y1, Z0, Z1);
    solid(tag, X0, X1, Y0, Y1, Z0, Z1, Z0 > 0.6 ? Z0 : undefined);
  };
  const cyl = (m: Mat, a: [number, number, number], b: [number, number, number], r0: number, r1 = r0, n = 10) =>
    parts.push({ shape: { s: 'cyl', a: Q(...a), b: Q(...b), r0, r1, n }, m, layer });
  const blob = (m: Mat, X: number, Y: number, Z: number, rx: number, ry = rx, rz = rx) =>
    parts.push({ shape: { s: 'blob', x: hx(X), y: Z, z: hz(Y + shiftY), rx, ry: rz, rz: ry }, m, layer });
  const seg = (m: Mat, a: [number, number, number], b: [number, number, number], w: number, h = w) =>
    parts.push({ shape: { s: 'seg', a: Q(...a), b: Q(...b), w, h }, m, layer });
  /** A box of the model turned in its XY plane: centre, length along the angle phi (from X towards Y), width. */
  const rbox = (m: Mat, X: number, Y: number, len: number, wid: number, phi: number, Z0: number, Z1: number) =>
    parts.push({ shape: { s: 'rbox', x: hx(X), z: hz(Y + shiftY), w: len, d: wid, y0: Z0, y1: Z1, a: phi }, m, layer });

  /**
   * A wall along X ('x': a = X, c = Y) or along Y ('y': a = Y, c = X) with its openings: a door
   * (`pass`) leaves the way free, a window still stops the rider.
   */
  const wall = (axis: 'x' | 'y', a0: number, a1: number, c0: number, c1: number, z0: number, z1: number, m: Mat, holes: [number, number, number, number, boolean?][] = [], stop = true) => {
    const put = (A0: number, A1: number, Z0: number, Z1: number, collide: boolean) => {
      if (A1 - A0 < 1e-4 || Z1 - Z0 < 1e-4) return;
      const [X0, X1, Y0, Y1] = axis === 'x' ? [A0, A1, c0, c1] : [c0, c1, A0, A1];
      box(m, X0, X1, Y0, Y1, Z0, Z1);
      if (stop && collide) solid('building', X0, X1, Y0, Y1, Z0, Z1, Z0 > 1.2 ? Z0 : undefined);
    };
    let cur = a0;
    for (const [h0r, h1r, hz0, hz1, pass] of [...holes].sort((p, q) => p[0] - q[0])) {
      const h0 = Math.max(h0r, a0), h1 = Math.min(h1r, a1);
      if (h1 <= h0) continue;
      put(cur, h0, z0, z1, true);
      put(h0, h1, z0, Math.max(z0, Math.min(hz0, z1)), true);
      put(h0, h1, Math.min(z1, Math.max(hz1, z0)), z1, true);
      // (a window: not drawn here, but one cannot go through)
      if (!pass && stop) {
        const [X0, X1, Y0, Y1] = axis === 'x' ? [h0, h1, c0, c1] : [c0, c1, h0, h1];
        solid('building', X0, X1, Y0, Y1, Math.max(z0, hz0), Math.min(z1, hz1), Math.max(z0, hz0) > 1.2 ? Math.max(z0, hz0) : undefined);
      }
      cur = h1;
    }
    put(cur, a1, z0, z1, true);
  };
  /** A black frame and its glass (axis 'x': the glass parallel to X, at Y = c0 … c0 + depth). */
  const windowAt = (axis: 'x' | 'y', a0: number, a1: number, z0: number, z1: number, c0: number, o: { depth?: number; prof?: number; mullions?: number[]; transoms?: number[]; glass?: Mat } = {}) => {
    const depth = o.depth ?? 0.1, prof = o.prof ?? 0.06, c1 = c0 + depth;
    const B = (m: Mat, A0: number, A1: number, Z0: number, Z1: number, C0: number, C1: number) => (axis === 'x' ? box(m, A0, A1, C0, C1, Z0, Z1) : box(m, C0, C1, A0, A1, Z0, Z1));
    B('black', a0, a0 + prof, z0, z1, c0, c1);
    B('black', a1 - prof, a1, z0, z1, c0, c1);
    B('black', a0 + prof, a1 - prof, z0, z0 + prof, c0, c1);
    B('black', a0 + prof, a1 - prof, z1 - prof, z1, c0, c1);
    for (const m of o.mullions ?? []) B('black', m - prof / 2, m + prof / 2, z0 + prof, z1 - prof, c0 + 0.01, c1 - 0.01);
    for (const t of o.transoms ?? []) B('black', a0 + prof, a1 - prof, t - prof * 0.6, t + prof * 0.6, c0 + 0.01, c1 - 0.01);
    const cm = (c0 + c1) / 2;
    B(o.glass ?? 'glass', a0 + prof * 0.5, a1 - prof * 0.5, z0 + prof * 0.5, z1 - prof * 0.5, cm - 0.006, cm + 0.006);
  };

  // =============================== THE OUTSIDE ===============================
  // --- the porch: landing and two steps, the garage's sill, the beds of mulch (seen from afar too) ---
  layer = 'both';
  box('concrete', 5.15, 7.85, -0.6, 0.05, 0, Z_RDC);
  box('concrete', 5.15, 7.85, -0.9, -0.6, 0, 0.27);
  box('concrete', 5.05, 7.95, -1.22, -0.9, 0, 0.135);
  box('concrete', GD0, GD1, 0, 0.32, 0, Z_GAR);
  box('mulch', 7.7, 16.3, -1.9, -0.12, 0, 0.03);
  box('mulch', -2.4, 0.9, -2.2, -0.12, 0, 0.03);
  box('mulch', 4.8, 5.1, -1.25, -0.12, 0, 0.03);
  solid('prop', 5.05, 7.95, -1.22, 0.05, 0, Z_RDC - 0.5);

  layer = 'outer';
  // --- ground floor: the outer walls (render) with their windows ---
  wall('y', YF, YB, XL, XLi, -0.1, Z_S0, 'render', [[8.6, 9.8, 1.5, 2.4]]);
  wall('x', XL, XR, YBi, YB, -0.1, Z_S0, 'render', [[2.0, 3.2, 1.5, 2.4], [5.6, 6.2, 1.7, 2.3], [6.6, 8.0, 0.9, 2.6], [13.5, 14.9, Z_RDC, 2.85]]);
  wall('y', YF, YB, XRi, XR, -0.1, Z_S0, 'render', [[0.9, 5.2, 0.54, 9.0], [6.4, 9.6, 0.9, 2.85]]);
  windowAt('y', 8.6, 9.8, 1.5, 2.4, XL + 0.04);
  windowAt('x', 2.0, 3.2, 1.5, 2.4, YB - 0.14);
  windowAt('x', 5.6, 6.2, 1.7, 2.3, YB - 0.14);
  windowAt('x', 6.6, 8.0, 0.9, 2.6, YB - 0.14, { mullions: [7.3] });
  windowAt('x', 13.5, 14.9, Z_RDC, 2.85, YB - 0.14, { mullions: [14.2] });
  windowAt('y', 0.9, 5.2, 0.54, 6.12, XR - 0.14, { mullions: [0.9 + 4.3 / 3, 0.9 + 8.6 / 3], transoms: [3.38] });
  windowAt('y', 6.4, 9.6, 0.9, 2.85, XR - 0.14, { mullions: [8.0] });
  // --- upper floor: the outer walls ---
  wall('y', Y_BAL, YB, XL, XLi, Z_S0, Z_R0, 'render', [[2.6, 4.4, 4.3, 5.9]]);
  wall('x', XL, XR, YBi, YB, Z_S0, Z_R0, 'render', [[1.6, 2.6, 4.9, 5.8], [6.0, 7.6, 4.2, 5.9], [9.2, 14.2, 4.0, 5.95]]);
  wall('y', YF, YB, XRi, XR, Z_S0, Z_R0, 'render', [[0.9, 5.2, -1.0, 6.12], [6.6, 9.8, 4.0, 5.9]]);
  windowAt('y', 2.6, 4.4, 4.3, 5.9, XL + 0.04, { mullions: [3.5] });
  windowAt('x', 1.6, 2.6, 4.9, 5.8, YB - 0.14);
  windowAt('x', 6.0, 7.6, 4.2, 5.9, YB - 0.14);
  windowAt('x', 9.2, 14.2, 4.0, 5.95, YB - 0.14, { mullions: [10.85, 12.55] });
  windowAt('y', 6.6, 9.8, 4.0, 5.9, XR - 0.14, { mullions: [8.2] });

  // --- the front: the garage door, the wooden block with the front door, the big bay window ---
  wall('x', XL, XR, YF, YFi, -0.1, Z_S0, 'render', [[GD0, GD1, -1.0, GD_H, true], [5.3, 7.41, Z_RDC, 2.95, true], [X_GL0, X_GL1, 0.54, 9.0]]);
  wall('x', X_GAR, XR, YF, YFi, Z_S0, Z_R0, 'render', [[X_GL0, X_GL1, -1.0, 6.12]]);
  wall('x', XL, X_GAR, Y_BAL, Y_BAL + WT, Z_ET, Z_R0, 'render', [[1.96, 4.19, Z_ET, 6.1]]);
  // (the side light of the front door: glass, one does not go through)
  solid('building', 6.66, 7.41, -0.06, 0.3, Z_RDC, 2.95);
  // the big red frame: the floor's band, its post on the left (the roof is its top)
  box('frame', 0, 8.33, FR_Y, 0, Z_S0, Z_ET);
  box('frame', 0, 0.4, 0, Y_BAL, Z_S0, Z_ET);
  box('frame', 0, 0.4, FR_Y, Y_BAL, Z_ET, Z_R0);
  // the balcony: its slab, its tiles, its blue glass railing
  box('ceiling', 0.4, X_GAR, 0, Y_BAL, Z_S0, Z_ET - 0.01);
  box('tiles', 0.4, X_GAR, -0.5, Y_BAL, Z_ET - 0.01, Z_ET + 0.005);
  box('blueGlass', 0.42, X_GAR - 0.02, -0.53, -0.51, Z_ET + 0.02, 4.55);
  box('black', 0.4, X_GAR, -0.545, -0.495, 4.62, 4.67);
  for (const x of [0.45, 1.6, 2.75, 3.9, 5.0]) box('black', x - 0.012, x + 0.012, -0.535, -0.505, 4.5, 4.62);
  box('black', 0.4, X_GAR, -0.545, -0.495, Z_ET + 0.005, Z_ET + 0.03);
  // the wooden block: black posts, the door's frame, its boards
  for (const [x0, x1] of [[X_GAR, 5.15], [7.56, X_P0]]) {
    box('black', x0, x1, -0.12, 0, 0, Z_S0);
    box('black', x0, x1, -0.38, 0, Z_S0, Z_R0);
  }
  box('black', 5.3, 5.36, -0.06, 0.22, Z_RDC, 2.95);
  box('black', 7.35, 7.41, -0.06, 0.22, Z_RDC, 2.95);
  box('black', 5.3, 7.41, -0.06, 0.22, 2.89, 2.95);
  box('black', 6.66, 6.72, 0.02, 0.22, Z_RDC, 2.89);
  box('glass', 6.72, 7.35, 0.12, 0.135, Z_RDC, 2.89);
  box('woodA', 5.15, 7.56, -0.3, 0, Z_ET, Z_R0);
  const woods: Mat[] = ['woodA', 'woodB', 'woodC'];
  let k = 0;
  const wood = () => woods[(k++ * 7 + 3) % 3];
  for (let z = 0; z < Z_S0 - 0.01; z += 0.157) {
    const z1 = Math.min(z + 0.145, Z_S0), m = wood();
    if (z1 > Z_RDC && z < 2.95) {
      box(m, 5.15, 5.3, -0.08, 0, z, z1);
      box(m, 7.41, 7.56, -0.08, 0, z, z1);
    } else box(m, 5.15, 7.56, -0.08, 0, z, z1);
  }
  for (let z = Z_ET + 0.005; z < Z_R0 - 0.01; z += 0.157) box(wood(), 5.15, 7.56, -0.36, -0.3, z, Math.min(z + 0.145, Z_R0));
  // the vertical boards on the right, on a dark ground
  for (let x = X_WP0; x < X_WP1 - 0.01; x += 0.145) box(wood(), x, Math.min(x + 0.135, X_WP1), -0.1, -0.02, 0.45, 6.2);
  box('matte', X_WP0, X_WP1, -0.02, 0, 0.45, 6.2);
  // the concrete plinth under the bay and the panel
  box('concrete', X_P0, XR, -0.12, 0, -0.05, 0.45);
  // the bay window, 3 × 2 panes over both floors; the one behind the balcony
  const wdt = (X_GL1 - X_GL0) / 3;
  windowAt('x', X_GL0, X_GL1, 0.54, 6.12, 0.05, { depth: 0.13, prof: 0.07, mullions: [X_GL0 + wdt, X_GL0 + 2 * wdt], transoms: [3.38] });
  windowAt('x', 1.96, 4.19, Z_ET, 6.1, Y_BAL + 0.05, { mullions: [3.075] });
  // the wooden sun louvres of the balcony
  for (let i = 0; i < 6; i++) box('oak', 0.52, 1.82, Y_BAL - 0.2, Y_BAL - 0.06, 4.66 + i * 0.285, 4.71 + i * 0.285);
  box('oak', 0.88, 0.94, Y_BAL - 0.06, Y_BAL, 4.55, 6.2);
  box('oak', 1.74, 1.8, Y_BAL - 0.06, Y_BAL, 4.55, 6.2);
  // the garage's two wall lamps
  for (const x of [0.98, 4.72]) {
    box('black', x - 0.05, x + 0.05, -0.11, 0, 2.2, 2.38);
    box('lamp', x - 0.04, x + 0.04, -0.1, -0.01, 2.17, 2.2);
  }
  // the sheer curtains behind the bay
  box('sheer', 8.45, 8.95, 0.34, 0.38, 0.42, 6.05);
  box('sheer', 11.55, 12.05, 0.34, 0.38, 0.42, 6.05);

  // --- the roof, the deck on it, the wooden stairwell, the railing ---
  box('frame', 0, X_ROOF1, FR_Y, Y_ROOF1, Z_R0, Z_R1, { top: 'membrane', bottom: 'ceiling' });
  box('deck', 0.2, 5.1, -0.43, 5.0, Z_R1, Z_R1 + 0.04);
  box('woodB', 5.15, 7.56, -0.3, 2.0, Z_R1, 7.11);
  for (let z = Z_R1 + 0.01; z < 7.1; z += 0.157) box(wood(), 5.15, 7.56, -0.36, -0.3, z, Math.min(z + 0.145, 7.11));
  box('black', 5.1, 7.61, -0.4, 2.05, 7.11, 7.14);
  {
    const x0 = 0.18, x1 = 5.11, y0 = -0.45, y1 = 5.0, zt = HOUSE_TOP;
    for (const z of [6.83, 7.04, 7.25, 7.46]) {
      box('black', x0, x1, y0 - 0.007, y0 + 0.007, z - 0.02, z + 0.02);
      box('black', x0, x1, y1 - 0.007, y1 + 0.007, z - 0.02, z + 0.02);
      box('black', x0 - 0.007, x0 + 0.007, y0, y1, z - 0.02, z + 0.02);
    }
    box('black', x0, x1, y0 - 0.025, y0 + 0.025, zt - 0.05, zt);
    box('black', x0, x1, y1 - 0.025, y1 + 0.025, zt - 0.05, zt);
    box('black', x0 - 0.025, x0 + 0.025, y0, y1, zt - 0.05, zt);
    for (const x of [x0, x0 + (x1 - x0) / 3, x0 + (2 * (x1 - x0)) / 3, x1]) for (const y of [y0, y1]) box('black', x - 0.03, x + 0.03, y - 0.03, y + 0.03, Z_R1, zt);
    for (const y of [y0 + (y1 - y0) / 3, y0 + (2 * (y1 - y0)) / 3]) box('black', x0 - 0.03, x0 + 0.03, y - 0.03, y + 0.03, Z_R1, zt);
  }

  // --- the front garden: two olive trees, shrubs, the pots by the door ---
  const olive = (X: number, Y: number, Z: number, h: number, leaf: Mat = 'olive') => {
    cyl('bark', [X, Y, Z], [X + 0.1, Y, Z + h * 0.45], 0.09, 0.06, 6);
    cyl('bark', [X + 0.1, Y, Z + h * 0.45], [X - 0.3, Y + 0.1, Z + h * 0.7], 0.05, 0.035, 6);
    cyl('bark', [X + 0.1, Y, Z + h * 0.45], [X + 0.45, Y - 0.1, Z + h * 0.68], 0.05, 0.035, 6);
    for (const [dx, dy, dz, r] of [[0, 0, 0.78, 0.36], [-0.42, 0.1, 0.72, 0.3], [0.45, -0.1, 0.7, 0.3], [0.1, 0.25, 0.9, 0.26], [-0.1, -0.2, 0.86, 0.26]]) {
      blob(leaf, X + dx * h * 0.45, Y + dy * h * 0.45, Z + dz * h, r * h * 0.45, r * h * 0.45, r * h * 0.3);
    }
  };
  olive(-1.0, -2.4, 0, 3.6);
  olive(16.7, -1.5, 0, 3.9);
  for (const [x, y, r] of [[8.95, -0.95, 0.42], [11.15, -1.2, 0.55], [13.75, -1.05, 0.6], [-0.15, -0.75, 0.5], [15.9, -0.55, 0.45], [4.95, -0.55, 0.28]]) {
    for (let i = 0; i < 3; i++) blob('leaf', x + (i - 1) * r * 0.5, y + ((i * 37) % 5 - 2) * 0.05, r * 0.6, r * (0.85 - 0.1 * (i % 2)), r * (0.85 - 0.1 * (i % 2)), r * 0.62);
  }
  for (const [x, y] of [[9.95, -0.85], [12.45, -0.95], [8.1, -1.65], [14.65, -1.35], [10.6, -1.6], [0.55, -1.6], [-1.7, -0.9]]) blob('grass', x, y, 0.3, 0.2, 0.2, 0.32);
  blob('tropical', 15.25, -0.6, 1.0, 0.55, 0.45, 0.4);
  const pot = (m: Mat, X: number, Y: number, Z: number, r: number, h: number) => {
    cyl(m, [X, Y, Z], [X, Y, Z + h], r * 0.78, r, 12);
    return Z + h;
  };
  let pz = pot('potGrey', 5.4, -0.35, Z_RDC, 0.22, 0.6);
  blob('olive', 5.4, -0.35, pz + 0.2, 0.3, 0.3, 0.22);
  pz = pot('potGrey', 7.55, -0.3, Z_RDC, 0.2, 0.5);
  blob('grass', 7.55, -0.3, pz + 0.3, 0.18, 0.18, 0.35);
  pz = pot('terracotta', 4.95, -1.4, 0, 0.24, 0.42);
  blob('leaf', 4.95, -1.4, pz + 0.25, 0.3);
  pz = pot('terracotta', 8.0, -1.05, 0, 0.22, 0.38);
  blob('olive', 8.0, -1.05, pz + 0.18, 0.26, 0.26, 0.2);
  pz = pot('potBlack', 7.85, -0.42, Z_RDC, 0.16, 0.34);
  blob('olive', 7.85, -0.42, pz + 0.22, 0.24);
  // (the pots on the landing: not in the way of the door)
  solid('prop', 5.18, 5.62, -0.57, -0.13, Z_RDC, 1.0);
  solid('prop', 7.35, 7.75, -0.5, -0.1, Z_RDC, 0.9);

  // =============================== FROM AFAR ===============================
  layer = 'far';
  box('render', XL, XR, YF, YB, -0.1, Z_S0);
  box('render', X_GAR, XR, YF + 0.01, YB, Z_S0, Z_R0);
  box('render', XL, X_GAR, Y_BAL, YB, Z_S0, Z_R0);
  box('frame', 0, 8.33, FR_Y, 0, Z_S0, Z_ET);
  box('frame', 0, 0.4, FR_Y, Y_BAL, Z_ET, Z_R0);
  box('frame', 0, X_ROOF1, FR_Y, Y_ROOF1, Z_R0, Z_R1, { top: 'membrane', bottom: 'ceiling' });
  box('tiles', 0.4, X_GAR, -0.5, Y_BAL, Z_S0, Z_ET + 0.005);
  box('blueGlass', 0.42, X_GAR - 0.02, -0.53, -0.51, Z_ET + 0.02, 4.55);
  box('woodA', X_GAR, X_P0, -0.38, -0.01, Z_S0, Z_R0);
  box('woodB', X_GAR, X_P0, -0.1, -0.01, 0, Z_S0);
  box('doorWood', 5.36, 6.66, -0.12, -0.09, Z_RDC, 2.89);
  box('woodC', X_WP0, X_WP1, -0.1, -0.01, 0.45, 6.2);
  box('concrete', X_P0, XR, -0.12, -0.01, -0.05, 0.45);
  box('glass', X_GL0, X_GL1, -0.03, -0.01, 0.54, 6.12);
  box('glass', 1.96, 4.19, Y_BAL - 0.02, Y_BAL - 0.005, Z_ET, 6.1);
  box('darkGrey', GD0, GD1, -0.03, -0.01, Z_GAR, GD_H);
  box('woodB', 5.15, 7.56, -0.36, 2.0, Z_R1, 7.11);
  box('deck', 0.2, 5.1, -0.43, 5.0, Z_R1, Z_R1 + 0.04);
  box('black', 0.18, 5.11, -0.47, -0.43, HOUSE_TOP - 0.05, HOUSE_TOP);
  box('black', 0.16, 0.2, -0.45, 5.0, HOUSE_TOP - 0.05, HOUSE_TOP);
  for (const [x, y, r] of [[-1.0, -2.4, 0.9], [16.7, -1.5, 0.95]]) blob('olive', x, y, 2.8, r * 1.3, r * 1.3, r);
  for (const [x, y, r] of [[11.15, -1.2, 0.6], [13.75, -1.05, 0.62], [-0.15, -0.75, 0.55]]) blob('leaf', x, y, r * 0.6, r * 1.2, r, r * 0.65);

  // =============================== INSIDE ===============================
  layer = 'shell';
  // --- the ground floor's slabs: oak parquet, the garage's waxed concrete, the cellar's tiles ---
  box('parquet', X_GAR, XRi, YFi, YBi, 0.1, Z_RDC);
  box('garageFloor', XLi, 4.89, YFi, 7.0, -0.1, Z_GAR);
  box('tiles', XLi, 4.89, 7.0, YBi, 0.1, Z_RDC);
  // the partitions: garage | house, garage | cellar, the WC; the walnut wall between the hall and the living room
  wall('y', YFi, YBi, 4.89, X_GAR, -0.1, Z_S0, 'paint', [[8.6, 9.5, Z_RDC, 2.5, true]]);
  wall('x', XLi, 4.89, 7.0, 7.15, -0.1, Z_S0, 'paint', [[3.75, 4.65, Z_GAR, 2.45, true]]);
  wall('x', X_GAR, 6.6, 8.4, 8.52, Z_RDC, Z_S0, 'paint', [[5.3, 6.1, Z_RDC, 2.4, true]]);
  wall('y', 8.52, YBi, 6.48, 6.6, Z_RDC, Z_S0, 'paint');
  wall('y', 2.2, Y_MEZ, 8.33, 8.48, Z_RDC, Z_S0, 'panel');
  // the ceiling under the roof (lit from inside, as the rest of the rooms)
  box('ceiling', XLi, XRi, YFi, YBi, Z_R0 - 0.02, Z_R0);
  // --- the upper floor's slabs: white ceilings under, parquet on top ---
  for (const [x0, x1, y0, y1] of [[XLi, X_GAR, Y_BAL, YBi], [X_GAR, 8.33, YFi, YBi], [8.33, ST_XT, Y_MEZ, YBi], [ST_XT, XRi, ST_Y1, YBi]]) {
    box('ceiling', x0, x1, y0, y1, Z_S0, Z_ET - 0.02);
    box('parquet', x0, x1, y0, y1, Z_ET - 0.02, Z_ET);
  }
  // the upper partitions: bedroom | bathroom, the landing's wall (two doors), the office's, the office's window on the living room
  wall('x', XLi, X_GAR, 6.5, 6.62, Z_ET, Z_R0, 'paint', [[4.05, 4.85, Z_ET, 5.75, true]]);
  wall('y', 1.8, YBi, X_GAR, 5.16, Z_S0, Z_R0, 'paint', [[5.4, 6.25, Z_ET, 5.75, true], [8.0, 8.85, Z_ET, 5.75, true]]);
  wall('x', 5.16, 8.33, 4.5, 4.62, Z_ET, Z_R0, 'paint', [[6.4, 7.25, Z_ET, 5.75, true]]);
  wall('y', YFi, Y_MEZ, 8.33, 8.48, Z_S0, Z_R0, 'paint', [[1.0, 4.0, 4.4, 5.9]]);
  windowAt('y', 1.0, 4.0, 4.4, 5.9, 8.36, { depth: 0.08, mullions: [2.5] });
  // (the office reaches the front: the wall by the balcony door; the bedroom's wall at the front)
  wall('y', Y_BAL, 1.8, X_GAR, 5.16, Z_ET, Z_R0, 'paint');
  // --- the mezzanine: its red beams, its blue-tinted glass railing (its edge, round the stairwell) ---
  box('frame', 8.48, ST_XT, 5.42, 5.56, 2.95, Z_ET + 0.03);
  box('frame', ST_XT, XRi, ST_Y1, ST_Y1 + 0.14, 2.95, Z_ET + 0.03);
  for (const x of [10.55, 13.05]) box('frame', x - 0.1, x + 0.1, YFi, YBi, 5.95, Z_R0);
  for (const [a0, a1, axis, c] of [[8.48, ST_XT, 'x', 5.49], [ST_XT, XRi, 'x', ST_Y1 + 0.07]] as const) {
    const [X0, X1, Y0, Y1] = axis === 'x' ? [a0, a1, c - 0.025, c + 0.025] : [c - 0.025, c + 0.025, a0, a1];
    if (axis === 'x') box('mezzGlass', a0 + 0.01, a1 - 0.01, c - 0.01, c + 0.01, Z_ET + 0.03, 4.7);
    else box('mezzGlass', c - 0.01, c + 0.01, a0 + 0.01, a1 - 0.01, Z_ET + 0.03, 4.7);
    box('black', X0, X1, Y0, Y1, 4.7, 4.74);
    solid('building', X0, X1, Y0 - 0.05, Y1 + 0.05, Z_ET - 0.3, 4.74, Z_ET - 0.3);
  }
  // --- the stairs: oak treads, black stringers, a red handrail ---
  const zt = (i: number) => Z_RDC + (i + 1) * ST_R, xa = (i: number) => ST_XT + (ST_N - 2 - i) * ST_G;
  for (let i = 0; i < ST_N - 1; i++) box('oak', xa(i) - 0.025, xa(i) + ST_G, ST_Y0 + 0.01, ST_Y1 - 0.01, zt(i) - 0.05, zt(i));
  for (const y of [ST_Y0 + 0.007, ST_Y1 - 0.007]) seg('black', [ST_X0, y, Z_RDC + 0.05], [ST_XT, y, Z_ET - 0.2], 0.014, 0.36);
  const yb = ST_Y0 + 0.03;
  for (let i = 0; i < ST_N - 1; i++) box('black', xa(i) + ST_G / 2 - 0.008, xa(i) + ST_G / 2 + 0.008, yb - 0.008, yb + 0.008, zt(i), zt(i) + 0.92);
  const r0: [number, number, number] = [xa(0) + ST_G / 2, yb, zt(0) + 0.95], r1: [number, number, number] = [xa(ST_N - 2) + ST_G / 2, yb, zt(ST_N - 2) + 0.95];
  seg('frame', r0, r1, 0.05, 0.05);
  for (const dz of [0.35, 0.65]) seg('black', [r0[0], yb, r0[2] - 0.95 + dz], [r1[0], yb, r1[2] - 0.95 + dz], 0.016, 0.016);
  // (its sides: one does not fall off; under its low end, one does not walk; its foot open towards the kitchen)
  for (let x = ST_XT; x < ST_X0 - 0.8; x += 0.4) {
    const h = Z_RDC + ((ST_X0 - (x + 0.2)) / (ST_X0 - ST_XT)) * (Z_ET - Z_RDC);
    for (const y of [ST_Y0, ST_Y1]) if (y === ST_Y0 || x < ST_X0 - 1.3) solid('building', x, x + 0.4, y - 0.04, y + 0.04, h - 0.2, h + 1.0, h - 0.2);
  }
  // --- the ceiling lights: black bars, their LED ---
  for (const x of [9.55, 11.8, 14.1]) {
    box('black', x - 0.03, x + 0.03, 0.7, 5.2, Z_R0 - 0.05, Z_R0);
    box('led', x - 0.02, x + 0.02, 0.72, 5.18, Z_R0 - 0.055, Z_R0 - 0.05);
  }
  for (const y of [7.0, 9.2]) {
    box('black', 8.8, 14.8, y - 0.03, y + 0.03, Z_S0 - 0.05, Z_S0);
    box('led', 8.82, 14.78, y - 0.02, y + 0.02, Z_S0 - 0.055, Z_S0 - 0.05);
  }
  for (const y of [1.2, 3.0]) {
    box('black', 5.4, 7.9, y - 0.03, y + 0.03, Z_S0 - 0.05, Z_S0);
    box('led', 5.42, 7.88, y - 0.02, y + 0.02, Z_S0 - 0.055, Z_S0 - 0.05);
  }
  // --- the walnut panelling of the living room's front, the abstract painting on it ---
  box('panel', 12.2, XRi, YFi, YFi + 0.03, Z_RDC, Z_R0);
  {
    const ay = YFi + 0.03;
    box('canvas', 12.9, 14.1, ay, ay + 0.03, 1.35, 2.75);
    for (const [x0, x1, z0, z1] of [[12.88, 14.12, 1.33, 1.35], [12.88, 14.12, 2.75, 2.77], [12.88, 12.9, 1.35, 2.75], [14.1, 14.12, 1.35, 2.75]]) box('black', x0, x1, ay, ay + 0.035, z0, z1);
    cyl('frame', [13.3, ay + 0.03, 2.25], [13.3, ay + 0.036, 2.25], 0.3, 0.3, 20);
    box('artBlue', 13.55, 13.95, ay + 0.03, ay + 0.036, 1.45, 2.3);
    box('frame', 13.05, 13.45, ay + 0.03, ay + 0.036, 1.45, 1.8);
  }
  // --- the kitchen on the back wall: wooden columns, white cabinets, the red hood ---
  const yk0 = YBi - 0.62, yk1 = YBi;
  for (const [x0, x1] of [[9.0, 10.25], [12.65, 13.3]]) {
    piece('furn', x0, x1, yk0, yk1, Z_RDC + 0.08, 2.75);
    for (let i = 1; i < Math.round((x1 - x0) / 0.62); i++) {
      const xx = x0 + ((x1 - x0) * i) / Math.round((x1 - x0) / 0.62);
      box('black', xx - 0.004, xx + 0.004, yk0 - 0.006, yk0, Z_RDC + 0.08, 2.75);
    }
  }
  box('screen', 9.03, 9.6, yk0 - 0.01, yk0, 1.0, 1.58);
  box('steel', 9.03, 9.6, yk0 - 0.016, yk0 - 0.01, 1.52, 1.55);
  box('screen', 9.03, 9.6, yk0 - 0.01, yk0, 1.65, 2.0);
  box('matte', 9.0, 13.3, yk0 + 0.06, yk1, Z_RDC, Z_RDC + 0.08);
  piece('lacquer', 10.25, 12.65, yk0, yk1, Z_RDC + 0.08, 1.28);
  for (let i = 1; i < 4; i++) box('black', 10.25 + 0.6 * i - 0.004, 10.25 + 0.6 * i + 0.004, yk0 - 0.006, yk0, Z_RDC + 0.08, 1.28);
  box('white', 10.22, 12.68, yk0 - 0.03, yk1, 1.28, 1.32);
  box('lacquer', 10.25, 12.65, yk1 - 0.02, yk1, 1.32, 1.95);
  // the range: a glass-ceramic top with four rings and its touch keys, the oven under it (steel front, window, handle, knobs)
  box('inox', 10.8, 11.7, yk0 + 0.06, yk1 - 0.06, 1.32, 1.324);
  box('ceramic', 10.82, 11.68, yk0 + 0.08, yk1 - 0.08, 1.324, 1.328);
  for (const [x, y, r] of [[11.02, yk0 + 0.2, 0.1], [11.02, yk1 - 0.2, 0.08], [11.47, yk0 + 0.2, 0.08], [11.47, yk1 - 0.2, 0.11]] as const) {
    cyl('burner', [x, y, 1.328], [x, y, 1.33], r, r, 24);
    cyl('ceramic', [x, y, 1.33], [x, y, 1.331], r - 0.018, r - 0.018, 24);
  }
  for (let i = 0; i < 5; i++) cyl('steel', [11.05 + i * 0.1, yk0 + 0.1, 1.328], [11.05 + i * 0.1, yk0 + 0.1, 1.3295], 0.012, 0.012, 8);
  box('inox', 10.83, 11.67, yk0 - 0.018, yk0, Z_RDC + 0.12, 1.24);
  box('screen', 10.9, 11.6, yk0 - 0.024, yk0 - 0.018, Z_RDC + 0.2, Z_RDC + 0.55);
  box('black', 10.83, 11.67, yk0 - 0.02, yk0 - 0.017, 1.08, 1.1);
  for (const x of [10.95, 11.55]) box('steel', x - 0.012, x + 0.012, yk0 - 0.07, yk0 - 0.018, Z_RDC + 0.61, Z_RDC + 0.63);
  seg('steel', [10.93, yk0 - 0.07, Z_RDC + 0.62], [11.57, yk0 - 0.07, Z_RDC + 0.62], 0.022, 0.022);
  for (const x of [10.98, 11.12, 11.38, 11.52]) cyl('black', [x, yk0 - 0.018, 1.165], [x, yk0 - 0.05, 1.165], 0.022, 0.02, 10);
  box('screen', 11.2, 11.3, yk0 - 0.022, yk0 - 0.018, 1.14, 1.19);
  box('darkGrey', 11.95, 12.5, yk0 + 0.1, yk1 - 0.12, 1.3, 1.322);
  box('lacquer', 10.25, 10.8, yk1 - 0.36, yk1, 1.95, 2.75);
  box('lacquer', 11.7, 12.65, yk1 - 0.36, yk1, 1.95, 2.75);
  box('frame', 10.8, 11.7, yk1 - 0.52, yk1, 1.95, 2.22);
  box('frame', 11.05, 11.45, yk1 - 0.32, yk1, 2.22, Z_S0);
  cyl('steel', [12.22, yk1 - 0.1, 1.32], [12.22, yk1 - 0.1, 1.62], 0.014, 0.014, 6);
  seg('steel', [12.22, yk1 - 0.1, 1.64], [12.22, yk1 - 0.3, 1.58], 0.024, 0.024);
  // --- the red island, its white top, three blue stools, the black pendants ---
  piece('frame', 10.0, 12.8, 7.85, 8.5, Z_RDC, 1.28);
  box('white', 9.95, 12.85, 7.6, 8.55, 1.28, 1.33);
  box('matte', 10.02, 12.78, 7.86, 8.49, Z_RDC, Z_RDC + 0.06);
  solid('prop', 9.95, 12.85, 7.6, 8.55, Z_RDC, 1.33);
  for (const x of [10.55, 11.4, 12.25]) {
    const y = 7.3;
    cyl('velvet', [x, y, Z_RDC + 0.66], [x, y, Z_RDC + 0.75], 0.19, 0.19, 14);
    box('velvet', x - 0.18, x + 0.18, y - 0.2, y - 0.14, Z_RDC + 0.76, Z_RDC + 0.96);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) seg('black', [x + sx * 0.12, y + sy * 0.12, Z_RDC + 0.66], [x + sx * 0.18, y + sy * 0.18, Z_RDC], 0.022, 0.022);
    solid('prop', x - 0.2, x + 0.2, y - 0.2, y + 0.2, Z_RDC, Z_RDC + 0.75);
    cyl('black', [x, 8.18, Z_S0], [x, 8.18, 2.48], 0.004, 0.004, 4);
    cyl('black', [x, 8.18, 2.28], [x, 8.18, 2.48], 0.17, 0.04, 14);
    cyl('frame', [x, 8.18, 2.27], [x, 8.18, 2.29], 0.172, 0.172, 14);
    cyl('bulb', [x, 8.18, 2.29], [x, 8.18, 2.3], 0.14, 0.14, 12);
  }
  // --- the curved sofa, facing the side bay; its cushions and its blue throw ---
  {
    const cx = 14.6, cy = 2.75, a0 = (145 * Math.PI) / 180, a1 = (215 * Math.PI) / 180, n = 12;
    const ring = (r: number, wid: number, z0: number, z1: number, m: Mat, b0 = a0, b1 = a1, k = n) => {
      for (let i = 0; i < k; i++) {
        const a = b0 + ((i + 0.5) * (b1 - b0)) / k;
        rbox(m, cx + r * Math.cos(a), cy + r * Math.sin(a), wid, r * ((b1 - b0) / k) * 1.06, a, z0, z1);
      }
    };
    ring(2.98, 1.06, Z_RDC + 0.03, Z_RDC + 0.25, 'fabric');
    ring(2.85, 0.74, Z_RDC + 0.25, Z_RDC + 0.47, 'fabric');
    ring(3.34, 0.32, Z_RDC + 0.25, Z_RDC + 0.86, 'fabric');
    for (const [e0, e1] of [[a0 - 0.08, a0], [a1, a1 + 0.08]]) ring(2.98, 1.06, Z_RDC + 0.03, Z_RDC + 0.62, 'fabric', e0, e1, 1);
    ring(2.82, 0.66, Z_RDC + 0.47, Z_RDC + 0.5, 'throw', a1 - 0.3, a1 - 0.05, 3);
    for (const [ang, m] of [[152, 'cushionR'], [166, 'cushionB'], [180, 'cushionC'], [194, 'cushionR'], [206, 'cushionC']] as const) {
      const a = (ang * Math.PI) / 180;
      blob(m, cx + 3.1 * Math.cos(a), cy + 3.1 * Math.sin(a), Z_RDC + 0.72, 0.1, 0.24, 0.22);
    }
    // (a collider for each third of the arc)
    for (let i = 0; i < 4; i++) {
      const a = a0 + ((i + 0.5) * (a1 - a0)) / 4, px = cx + 3.05 * Math.cos(a), py = cy + 3.05 * Math.sin(a);
      solid('prop', px - 0.5, px + 0.5, py - 0.5, py + 0.5, Z_RDC, Z_RDC + 0.86);
    }
  }
  // --- the rug and its red lines, the walnut and glass low table, the arc lamp ---
  box('rug', 11.1, 14.7, 0.95, 4.3, Z_RDC, Z_RDC + 0.012);
  for (const [a, b] of [[[11.4, 1.2], [12.9, 3.9]], [[13.2, 1.15], [14.5, 3.4]], [[12.2, 4.1], [14.6, 3.7]]]) seg('rugRed', [a[0], a[1], Z_RDC + 0.013], [b[0], b[1], Z_RDC + 0.013], 0.035, 0.002);
  {
    const tx = 13.05, ty = 2.75;
    piece('walnut', tx - 0.45, tx + 0.45, ty - 0.62, ty + 0.62, Z_RDC + 0.36, Z_RDC + 0.4);
    solid('prop', tx - 0.45, tx + 0.45, ty - 0.62, ty + 0.62, Z_RDC, Z_RDC + 0.4);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) box('black', tx + sx * 0.42 - 0.015, tx + sx * 0.42 + 0.015, ty + sy * 0.59 - 0.015, ty + sy * 0.59 + 0.015, Z_RDC, Z_RDC + 0.36);
    box('glass', tx - 0.4, tx + 0.4, ty - 0.57, ty + 0.57, Z_RDC + 0.17, Z_RDC + 0.18);
  }
  {
    const bx = 11.15, by = 0.8;
    cyl('black', [bx, by, Z_RDC], [bx, by, Z_RDC + 0.03], 0.17, 0.17, 14);
    let prev: [number, number, number] = [bx, by, Z_RDC + 0.03];
    for (let i = 1; i <= 8; i++) {
      const u = Math.sin((i / 8) * (Math.PI / 2)) ** 2;
      const p: [number, number, number] = [bx + 0.55 * u, by + 0.55 * u, Z_RDC + 0.03 + 1.7 * Math.sin((i / 8) * (Math.PI / 2) * 0.9 + 0.1) + 0.05];
      seg('black', prev, p, 0.024, 0.024);
      prev = p;
    }
    cyl('black', [prev[0] + 0.05, prev[1] + 0.05, prev[2] - 0.22], [prev[0] + 0.05, prev[1] + 0.05, prev[2] - 0.02], 0.2, 0.05, 14);
    cyl('bulb', [prev[0] + 0.05, prev[1] + 0.05, prev[2] - 0.225], [prev[0] + 0.05, prev[1] + 0.05, prev[2] - 0.215], 0.17, 0.17, 12);
    solid('prop', bx - 0.17, bx + 0.17, by - 0.17, by + 0.17, Z_RDC, 2.2);
  }
  // --- the dining room under the slab, the hall's console and mirror, the pendant over the table ---
  piece('walnut', 5.6, 7.7, 5.75, 6.85, Z_RDC + 0.72, Z_RDC + 0.76);
  solid('prop', 5.6, 7.7, 5.75, 6.85, Z_RDC, Z_RDC + 0.76);
  for (const [sx, sy] of [[5.7, 5.85], [7.6, 5.85], [5.7, 6.75], [7.6, 6.75]]) box('black', sx - 0.025, sx + 0.025, sy - 0.025, sy + 0.025, Z_RDC, Z_RDC + 0.72);
  for (const x of [6.1, 7.2]) {
    for (const [y, d] of [[5.45, 1], [7.15, -1]]) {
      box('velvet', x - 0.22, x + 0.22, y - 0.21, y + 0.21, Z_RDC + 0.44, Z_RDC + 0.49);
      box('velvet', x - 0.22, x + 0.22, Math.min(y - d * 0.21, y - d * 0.17), Math.max(y - d * 0.21, y - d * 0.17), Z_RDC + 0.49, Z_RDC + 0.88);
      for (const sx of [-0.19, 0.19]) for (const sy of [-0.18, 0.18]) box('black', x + sx - 0.012, x + sx + 0.012, y + sy - 0.012, y + sy + 0.012, Z_RDC, Z_RDC + 0.44);
      solid('prop', x - 0.22, x + 0.22, y - 0.21, y + 0.21, Z_RDC, Z_RDC + 0.88);
    }
  }
  piece('furn', X_GAR, X_GAR + 0.4, 0.6, 1.95, Z_RDC + 0.1, Z_RDC + 0.85);
  box('mirror', X_GAR, X_GAR + 0.02, 0.75, 1.8, 1.45, 2.45);
  cyl('black', [6.65, 6.3, Z_S0], [6.65, 6.3, 2.3], 0.004, 0.004, 4);
  cyl('black', [6.65, 6.3, 2.18], [6.65, 6.3, 2.3], 0.3, 0.02, 16);
  cyl('bulb', [6.65, 6.3, 2.17], [6.65, 6.3, 2.18], 0.22, 0.22, 12);
  // --- the plants inside ---
  pz = pot('potGrey', 9.0, 0.9, Z_RDC, 0.24, 0.45);
  for (let i = 0; i < 5; i++) blob('tropical', 9.0 + 0.3 * Math.cos(i * 1.26), 0.9 + 0.3 * Math.sin(i * 1.26), pz + 0.35 + (i % 2) * 0.12, 0.26, 0.12, 0.26);
  solid('prop', 8.76, 9.24, 0.66, 1.14, Z_RDC, 1.4);
  pz = pot('terracotta', 14.75, 0.7, Z_RDC, 0.26, 0.5);
  olive(14.75, 0.7, pz, 1.6, 'leaf');
  solid('prop', 14.49, 15.01, 0.44, 0.96, Z_RDC, 2.4);
  pz = pot('lacquer', 11.15, 4.05, Z_RDC, 0.14, 0.55);
  for (let i = 0; i < 7; i++) {
    const a = i * 0.9, top: [number, number, number] = [11.15 + Math.cos(a) * 0.25, 4.05 + Math.sin(a) * 0.25, pz + 0.75 + (i % 3) * 0.1];
    cyl('pampas', [11.15, 4.05, pz], top, 0.006, 0.006, 4);
    blob('pampas', top[0] + Math.cos(a) * 0.04, top[1] + Math.sin(a) * 0.04, top[2] + 0.1, 0.05, 0.05, 0.14);
  }
  // --- the cellar's shelves, the WC ---
  piece('furn', XLi, XLi + 0.45, 7.4, 10.4, Z_RDC, 2.2);
  for (const [z, y0] of [[0.9, 7.6], [1.35, 8.4], [1.8, 9.2]]) box('darkGrey', XLi + 0.45, XLi + 0.47, y0, y0 + 0.6, z, z + 0.3);
  piece('white', 5.75, 6.15, 10.1, 10.7, Z_RDC, Z_RDC + 0.42);
  box('white', 5.8, 6.1, 10.55, 10.7, Z_RDC + 0.42, Z_RDC + 0.8);
  // --- the upper floor: the plant on the mezzanine ---
  pz = pot('potGrey', 14.65, 9.0, Z_ET, 0.22, 0.4);
  for (let i = 0; i < 4; i++) blob('tropical', 14.65 + 0.25 * Math.cos(i * 1.57), 9.0 + 0.25 * Math.sin(i * 1.57), pz + 0.3, 0.24, 0.11, 0.24);
  solid('prop', 14.43, 14.87, 8.78, 9.22, Z_ET, Z_ET + 1.0);

  // --- the garage: black steel beams, red beams along the walls, the LED grid ---
  for (const y of [1.25, 2.6, 4.0, 5.4]) {
    box('black', XLi, 4.89, y - 0.06, y + 0.06, 2.94, 2.96);
    box('black', XLi, 4.89, y - 0.008, y + 0.008, 2.96, Z_S0);
  }
  for (const [x0, x1] of [[XLi, XLi + 0.16], [4.73, 4.89]]) box('frame', x0, x1, YFi, 7.0, 2.9, Z_S0);
  for (const x of [1.45, 2.35, 3.35, 4.25]) {
    box('black', x - 0.03, x + 0.03, 0.9, 6.5, 2.86, 2.92);
    box('led', x - 0.02, x + 0.02, 0.92, 6.48, 2.855, 2.86);
  }
  for (const y of [0.9, 3.7, 6.5]) {
    for (const [xa0, xb0] of [[1.45, 2.7], [3.0, 4.25]]) {
      box('black', xa0, xb0, y - 0.03, y + 0.03, 2.86, 2.92);
      box('led', xa0 + 0.03, xb0 - 0.03, y - 0.02, y + 0.02, 2.855, 2.86);
    }
  }
  // the garage door's rails and motor
  for (const x of [GD0 - 0.07, GD1 + 0.01]) {
    box('steel', x, x + 0.06, 0.3, 0.36, Z_GAR, GD_H);
    box('steel', x, x + 0.06, 0.63, 3.4, GD_H + 0.28, GD_H + 0.33);
    seg('steel', [x + 0.03, 0.33, GD_H], [x + 0.03, 0.63, GD_H + 0.3], 0.06, 0.03);
  }
  box('steel', 2.81, 2.86, 0.4, 3.25, 2.86, 2.9);
  box('grey', 2.68, 3.0, 3.2, 3.66, 2.76, 2.93);

  // =============================== THE FURNITURE (the home the rider is at) ===============================
  layer = 'furn';
  // --- the garage, the workbench side (wall X = 4.89) ---
  {
    const xw = 4.89;
    shiftY = -0.7;
    box('furn', xw - 0.36, xw, 4.3, 6.85, 2.2, 2.8);
    for (let i = 0; i < 3; i++) box('walnut', xw - 0.38, xw - 0.36, 4.305 + i * 0.85, 5.145 + i * 0.85, 2.205, 2.795);
    box('black', xw - 0.385, xw - 0.36, 4.3, 6.85, 2.2, 2.225);
    box('frame', xw - 0.39, xw - 0.384, 4.3, 6.85, 2.235, 2.245);
    box('furn', xw - 0.32, xw, 4.3, 6.85, 1.98, 2.02);
    piece('oak', xw - 0.68, xw, 4.3, 6.85, 0.95, 1.0);
    solid('prop', xw - 0.68, xw, 4.3, 6.85, Z_GAR, 1.0);
    for (const [y0, y1] of [[4.34, 5.5], [5.66, 6.82]]) {
      box('black', xw - 0.62, xw - 0.02, y0, y1, Z_GAR + 0.06, 0.93);
      for (let j = 0; j < 4; j++) {
        const z0 = 0.15 + j * 0.195;
        box('walnut', xw - 0.64, xw - 0.62, y0 + 0.02, y1 - 0.02, z0, z0 + 0.18);
        box('black', xw - 0.66, xw - 0.64, (y0 + y1) / 2 - 0.12, (y0 + y1) / 2 + 0.12, z0 + 0.14, z0 + 0.155);
      }
      box('frame', xw - 0.645, xw - 0.64, y0, y1, 0.925, 0.935);
    }
    box('matte', xw - 0.02, xw, 4.4, 6.75, 1.1, 1.9);
    const xo = xw - 0.03;
    for (let i = 0; i < 8; i++) box('steel', xo - 0.008, xo, 4.55 + i * 0.045 - 0.008, 4.55 + i * 0.045 + 0.008, 1.72 - (0.14 + i * 0.022), 1.72);
    (['toolRed', 'yellow', 'toolRed', 'bottle', 'yellow', 'black'] as Mat[]).forEach((m, i) => box(m, xo - 0.035, xo, 5.38 + i * 0.06, 5.42 + i * 0.06, 1.4, 1.66));
    for (const [i, y] of [5.85, 6.0, 6.15].entries()) cyl(i ? 'grey' : 'yellow', [xo - 0.05, y, 1.3], [xo, y, 1.3], 0.06, 0.06, 12);
    for (const y of [6.35, 6.55]) {
      box('yellow', xo - 0.1, xo, y - 0.05, y + 0.05, 1.45, 1.62);
      box('black', xo - 0.05, xo, y - 0.025, y + 0.025, 1.3, 1.45);
    }
    for (const y of [4.62, 4.8]) box('toolRed', xo - 0.02, xo, y - 0.03, y + 0.03, 1.15, 1.32);
    for (const [y, m, h] of [[4.45, 'bottle', 0.24], [4.58, 'white', 0.26], [4.7, 'bottle', 0.22], [4.82, 'white', 0.25]] as const) cyl(m, [xw - 0.16, y, 2.02], [xw - 0.16, y, 2.02 + h], 0.04, 0.03, 8);
    for (const y of [5.2, 5.6, 6.0]) box('darkGrey', xw - 0.3, xw - 0.03, y - 0.17, y + 0.17, 2.02, 2.17);
    box('toolRed', xw - 0.55, xw - 0.15, 4.55, 4.95, 1.0, 1.2);
    box('darkGrey', xw - 0.56, xw - 0.14, 4.54, 4.96, 1.2, 1.24);
    box('black', xw - 0.37, xw - 0.33, 4.65, 4.85, 1.24, 1.3);
    box('grey', xw - 0.45, xw - 0.15, 6.05, 6.45, 1.0, 1.18);
    box('black', xw - 0.455, xw - 0.145, 6.04, 6.46, 1.18, 1.21);
    shiftY = 0;
    // two bikes hung on the wall, the garden tools
    const bike = (X: number, Y: number, Z: number, upright: boolean, frame: Mat) => {
      const at = (u: number, w: number, s = 0): [number, number, number] => (upright ? [X - s, Y - w, Z + u] : [X - s, Y + u, Z + w]);
      for (const c of [-0.5, 0.5]) {
        const N = 14;
        for (let i = 0; i < N; i++) {
          const a = (i / N) * Math.PI * 2, b = ((i + 1) / N) * Math.PI * 2;
          seg('tyre', at(c + 0.34 * Math.cos(a), 0.34 * Math.sin(a)), at(c + 0.34 * Math.cos(b), 0.34 * Math.sin(b)), 0.035, 0.035);
        }
        seg('steel', at(c - 0.3, 0), at(c + 0.3, 0), 0.006, 0.006);
        seg('steel', at(c, -0.3), at(c, 0.3), 0.006, 0.006);
      }
      for (const [a, b, r] of [[[-0.06, -0.06], [-0.2, 0.52], 0.034], [[-0.18, 0.47], [0.38, 0.46], 0.032], [[-0.06, -0.06], [0.42, 0.3], 0.04], [[0.42, 0.3], [0.38, 0.46], 0.044],
        [[-0.06, -0.06], [-0.5, 0], 0.02], [[-0.19, 0.46], [-0.5, 0], 0.018], [[0.42, 0.3], [0.5, 0], 0.022]] as const) seg(frame, at(a[0], a[1]), at(b[0], b[1]), r, r);
      seg('black', at(-0.2, 0.52), at(-0.23, 0.62), 0.024, 0.024);
      seg('matte', at(-0.38, 0.64), at(-0.12, 0.64), 0.11, 0.04);
      seg('black', at(0.38, 0.46), at(0.47, 0.5), 0.026, 0.026);
      seg('black', at(0.47, 0.5, -0.21), at(0.47, 0.5, 0.21), 0.024, 0.024);
    };
    bike(4.6, 3.18, 2.06, false, 'bikeRed');
    bike(4.38, 2.3, 1.18, true, 'bikeGrey');
    for (const y of [2.75, 3.55]) box('black', 4.6, xw, y - 0.02, y + 0.02, 2.31, 2.35);
    box('black', 4.38, xw, 2.28, 2.32, 2.02, 2.05);
    solid('prop', 4.25, xw, 1.9, 3.75, 0.6, 2.5, 0.6);
    for (const [y, kind] of [[1.05, 0], [1.3, 1], [1.55, 2]]) {
      cyl('oak', [xw - 0.06, y, 0.32], [xw - 0.06, y, 1.72], 0.016, 0.016, 6);
      if (kind === 0) box('darkGrey', xw - 0.09, xw - 0.03, y - 0.2, y + 0.2, 0.2, 0.33);
      else if (kind === 1) {
        box('black', xw - 0.1, xw - 0.02, y - 0.17, y + 0.17, 0.28, 0.33);
        box('yellow', xw - 0.09, xw - 0.03, y - 0.16, y + 0.16, 0.14, 0.28);
      } else box('steel', xw - 0.08, xw - 0.04, y - 0.11, y + 0.11, 0.08, 0.32);
    }
  }
  // --- the garage, the charging point: on the workbench's wall, past it, facing the boards ---
  {
    const x = 4.89, y = CHARGER_Y;
    box('steel', x - 0.03, x, y - 0.2, y + 0.2, 0.92, 1.58);
    box('white', x - 0.17, x - 0.03, y - 0.17, y + 0.17, 0.95, 1.55);
    box('black', x - 0.18, x - 0.17, y - 0.14, y + 0.14, 1.12, 1.52);
    box('monitor', x - 0.184, x - 0.18, y - 0.09, y + 0.09, 1.34, 1.46);
    box('led', x - 0.186, x - 0.18, y - 0.13, y + 0.13, 1.255, 1.275);
    for (const sg of [-1, 1]) box('frame', x - 0.174, x - 0.03, y + sg * 0.176 - 0.006, y + sg * 0.176 + 0.006, 0.95, 1.55);
    // (the plug in its holder, the cable hung in a loop beside, its conduit up to the ceiling)
    cyl('black', [x - 0.17, y, 1.03], [x - 0.25, y, 1.05], 0.05, 0.045, 12);
    cyl('steel', [x - 0.25, y, 1.05], [x - 0.29, y, 1.06], 0.03, 0.03, 10);
    const N = 16, at = (i: number): [number, number, number] => {
      const a = (i / N) * Math.PI * 2;
      return [x - 0.09, y + 0.31 + 0.12 * Math.sin(a), 0.98 + 0.24 * Math.cos(a)];
    };
    for (let i = 0; i < N; i++) seg('black', at(i), at(i + 1), 0.026, 0.026);
    box('steel', x - 0.1, x, y + 0.29, y + 0.33, 1.19, 1.21);
    seg('black', [x - 0.09, y + 0.21, 1.05], [x - 0.22, y + 0.02, 1.0], 0.024, 0.024);
    box('grey', x - 0.03, x, y - 0.015, y + 0.015, 1.58, 2.86);
  }
  // --- the garage, the other side (wall X = 0.82): a tall cabinet, drawers and open shelves with helmets ---
  {
    const xa0 = XLi, [y0, y1] = [5.45, 6.85], ym = (y0 + y1) / 2;
    piece('furn', xa0, xa0 + 0.58, y0, y1, Z_GAR + 0.06, 2.65);
    box('walnut', xa0 + 0.58, xa0 + 0.6, y0 + 0.01, ym - 0.006, Z_GAR + 0.07, 2.64);
    box('walnut', xa0 + 0.58, xa0 + 0.6, ym + 0.006, y1 - 0.01, Z_GAR + 0.07, 2.64);
    box('frame', xa0 + 0.6, xa0 + 0.605, ym - 0.008, ym + 0.008, Z_GAR + 0.1, 2.6);
    box('black', xa0, xa0 + 0.6, y0, y1, Z_GAR, Z_GAR + 0.06);
    for (const dy of [-0.05, 0.035]) box('black', xa0 + 0.6, xa0 + 0.62, ym + dy, ym + dy + 0.015, 1.0, 1.5);
    const [d0, d1] = [3.95, 5.35];
    piece('black', xa0, xa0 + 0.55, d0, d1, Z_GAR + 0.06, 0.95);
    for (let j = 0; j < 4; j++) {
      const z0 = 0.13 + j * 0.2;
      box('walnut', xa0 + 0.55, xa0 + 0.57, d0 + 0.02, d1 - 0.02, z0, z0 + 0.185);
      box('black', xa0 + 0.57, xa0 + 0.585, (d0 + d1) / 2 - 0.15, (d0 + d1) / 2 + 0.15, z0 + 0.15, z0 + 0.165);
    }
    box('frame', xa0 + 0.565, xa0 + 0.57, d0, d1, 0.945, 0.955);
    box('furn', xa0, xa0 + 0.55, d0, d1, 0.95, 0.98);
    for (const yy of [d0, d1 - 0.03]) box('furn', xa0, xa0 + 0.45, yy, yy + 0.03, 0.98, 2.65);
    for (const zz of [1.4, 1.85, 2.3, 2.62]) box('furn', xa0, xa0 + 0.45, d0, d1, zz, zz + 0.03);
    solid('prop', xa0, xa0 + 0.45, d0, d1, 0.95, 2.65, 0.95);
    for (const zz of [1.43, 2.33]) {
      for (let i = 0; i < 3; i++) {
        const yy = d0 + 0.08 + i * 0.42;
        box('darkGrey', xa0 + 0.04, xa0 + 0.4, yy, yy + 0.36, zz, zz + 0.24);
        box('grey', xa0 + 0.035, xa0 + 0.405, yy - 0.005, yy + 0.365, zz + 0.24, zz + 0.27);
      }
    }
    (['black', 'lacquer', 'black'] as Mat[]).forEach((m, i) => blob(m, xa0 + 0.24, d0 + 0.28 + i * 0.42, 1.95, 0.15, 0.13, 0.13));
    box('toolRed', xa0 + 0.08, xa0 + 0.45, d0 + 0.25, d0 + 0.65, 0.98, 1.18);
    box('black', xa0 + 0.07, xa0 + 0.46, d0 + 0.24, d0 + 0.66, 1.18, 1.21);
  }
  // --- the board rack: a black rail on the left wall and on the back wall ---
  box('black', XLi, XLi + 0.06, 0.6, 3.85, 1.62, 1.68);
  box('black', 1.45, 3.6, 6.94, 7.0, 1.62, 1.68);
  // --- the upper floor: the bedroom ---
  {
    const z0 = Z_ET;
    piece('furn', 2.0, 3.8, 4.35, 6.45, z0, z0 + 0.3);
    piece('walnut', 1.9, 3.9, 6.38, 6.5, z0, z0 + 1.05);
    piece('walnut', 1.45, 1.95, 6.0, 6.45, z0, z0 + 0.5);
    piece('walnut', 3.84, 4.2, 6.02, 6.45, z0, z0 + 0.5);
    piece('furn', 4.52, X_GAR, 2.0, 4.7, z0, z0 + 2.3);
    box('white', 2.05, 3.75, 4.4, 6.38, z0 + 0.3, z0 + 0.52);
    box('throw', 2.02, 3.78, 4.3, 5.7, z0 + 0.5, z0 + 0.56);
    for (const x of [2.45, 3.35]) blob('cushionC', x, 6.15, z0 + 0.62, 0.3, 0.135, 0.105);
    for (const x of [1.7, 4.1]) {
      cyl('black', [x, 6.22, z0 + 0.5], [x, 6.22, z0 + 0.8], 0.012, 0.012, 6);
      cyl('cushionC', [x, 6.22, z0 + 0.78], [x, 6.22, z0 + 0.96], 0.13, 0.09, 12);
    }
    // the office
    piece('oak', 7.55, 8.25, 1.3, 3.3, z0 + 0.72, z0 + 0.76);
    solid('prop', 7.55, 8.25, 1.3, 3.3, z0, z0 + 0.76);
    box('black', 7.58, 7.62, 1.32, 3.28, z0, z0 + 0.72);
    box('black', 8.18, 8.22, 1.32, 3.28, z0, z0 + 0.72);
    piece('furn', 5.2, 5.55, 0.4, 4.4, z0, z0 + 2.1);
    box('darkGrey', 6.97, 7.47, 2.02, 2.52, z0 + 0.44, z0 + 0.52);
    box('darkGrey', 6.9, 6.97, 2.06, 2.48, z0 + 0.58, z0 + 1.12);
    seg('black', [6.95, 2.27, z0 + 0.5], [6.93, 2.27, z0 + 0.62], 0.04, 0.04);
    cyl('black', [7.22, 2.27, z0 + 0.08], [7.22, 2.27, z0 + 0.44], 0.025, 0.025, 6);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      seg('black', [7.22, 2.27, z0 + 0.08], [7.22 + Math.cos(a) * 0.3, 2.27 + Math.sin(a) * 0.3, z0 + 0.05], 0.03, 0.025);
      cyl('black', [7.22 + Math.cos(a) * 0.3, 2.27 + Math.sin(a) * 0.3, z0], [7.22 + Math.cos(a) * 0.3, 2.27 + Math.sin(a) * 0.3, z0 + 0.05], 0.025, 0.025, 6);
    }
    solid('prop', 6.9, 7.5, 1.97, 2.57, z0, z0 + 1.1);
    // the mezzanine: a bookcase, a desk, an armchair
    piece('walnut', 9.0, 11.2, YBi - 0.35, YBi, z0, z0 + 2.1);
    const books: Mat[] = ['book0', 'book1', 'book2', 'book3', 'book4', 'book5'];
    let bi = 0;
    for (const zz of [z0 + 0.05, z0 + 0.45, z0 + 0.85, z0 + 1.25, z0 + 1.65]) {
      for (let x = 9.05; x < 11.05;) {
        const w = 0.12 + ((bi * 37) % 7) * 0.025, h = 0.22 + ((bi * 13) % 5) * 0.025;
        if ((bi * 11) % 9 === 0) x += 0.08;
        else box(books[bi % books.length], x, Math.min(x + w, 11.15), YBi - 0.33, YBi - 0.12, zz, zz + h);
        x += w + 0.004;
        bi++;
      }
    }
    piece('oak', 12.2, 13.8, 9.7, 10.35, z0 + 0.72, z0 + 0.76);
    solid('prop', 12.2, 13.8, 9.7, 10.35, z0, z0 + 0.76);
    for (const x of [12.23, 13.73]) box('black', x, x + 0.04, 9.72, 10.33, z0, z0 + 0.72);
    box('matte', 12.75, 13.25, 9.1, 9.55, z0 + 0.45, z0 + 0.52);
    cyl('black', [13.0, 9.32, z0], [13.0, 9.32, z0 + 0.45], 0.025, 0.025, 6);
    cyl('cushionB', [14.2, 7.75, z0], [14.2, 7.75, z0 + 0.45], 0.42, 0.44, 16);
    blob('cushionB', 14.35, 8.0, z0 + 0.7, 0.33, 0.15, 0.27);
    solid('prop', 13.78, 14.62, 7.33, 8.17, z0, z0 + 0.9);
    // the bathroom: the bath, the walnut vanity and its basin
    piece('lacquer', 0.9, 2.6, 9.9, 10.65, z0, z0 + 0.55);
    piece('walnut', 3.2, 4.6, 10.2, 10.65, z0 + 0.55, z0 + 0.85);
    solid('prop', 3.2, 4.6, 10.2, 10.65, z0, z0 + 0.85);
    box('white', 3.6, 4.2, 10.25, 10.6, z0 + 0.85, z0 + 0.95);
    box('mirror', 3.3, 4.5, 10.67, 10.7, z0 + 1.2, z0 + 2.1);
  }

  // --- what the rooms lacked (the home the rider is at only) ---
  const paintings: Painting[] = [];
  /** A painting on a wall: centre (X, Y) on the wall's face, height Z, size, the way it faces; its black frame behind. */
  const hang = (art: number, X: number, Y: number, Z: number, w: number, h: number, face: 'x+' | 'x-' | 'y+' | 'y-') => {
    const t = 0.035, f = 0.04;
    const nx = face === 'x+' ? 1 : face === 'x-' ? -1 : 0, ny = face === 'y+' ? 1 : face === 'y-' ? -1 : 0;
    if (nx) box('black', Math.min(X, X + nx * t), Math.max(X, X + nx * t), Y - w / 2 - f, Y + w / 2 + f, Z - h / 2 - f, Z + h / 2 + f);
    else box('black', X - w / 2 - f, X + w / 2 + f, Math.min(Y, Y + ny * t), Math.max(Y, Y + ny * t), Z - h / 2 - f, Z + h / 2 + f);
    // (house frame: the model's +X is +x, its +Y is −z)
    paintings.push({ art, x: hx(X + nx * (t + 0.004)), y: Z, z: hz(Y + ny * (t + 0.004)), w, h, nx, nz: -ny });
  };
  {
    const z0 = Z_ET;
    // the living room: the TV on a walnut console before the side bay, facing the sofa
    piece('walnut', 14.62, 15.08, 1.85, 3.65, Z_RDC, Z_RDC + 0.45);
    for (const y of [2.45, 3.05]) box('black', 14.6, 14.62, y - 0.004, y + 0.004, Z_RDC + 0.04, Z_RDC + 0.43);
    box('black', 14.76, 14.92, 2.6, 2.9, Z_RDC + 0.45, Z_RDC + 0.47);
    box('black', 14.82, 14.86, 2.7, 2.8, Z_RDC + 0.47, Z_RDC + 0.64);
    // (a large TV, ~86": screen 1.9 × 1.07 m)
    box('black', 14.82, 14.88, 1.78, 3.72, Z_RDC + 0.6, Z_RDC + 1.73);
    box('screen', 14.814, 14.82, 1.8, 3.7, Z_RDC + 0.63, Z_RDC + 1.7);
    box('black', 14.64, 14.74, 2.35, 3.15, Z_RDC + 0.45, Z_RDC + 0.53);
    solid('prop', 14.6, 15.1, 1.78, 3.72, Z_RDC, Z_RDC + 1.73);
    // the hall: a bench and a coat stand
    piece('oak', 5.08, 5.48, 2.3, 3.3, Z_RDC + 0.42, Z_RDC + 0.47);
    for (const y of [2.36, 3.24]) box('black', 5.1, 5.46, y - 0.02, y + 0.02, Z_RDC, Z_RDC + 0.42);
    solid('prop', 5.08, 5.48, 2.3, 3.3, Z_RDC, Z_RDC + 0.47);
    cyl('black', [5.35, 3.75, Z_RDC], [5.35, 3.75, Z_RDC + 1.75], 0.02, 0.02, 6);
    cyl('black', [5.35, 3.75, Z_RDC], [5.35, 3.75, Z_RDC + 0.02], 0.2, 0.2, 12);
    for (let i = 0; i < 4; i++) seg('black', [5.35, 3.75, Z_RDC + 1.65], [5.35 + Math.cos(i * 1.57) * 0.16, 3.75 + Math.sin(i * 1.57) * 0.16, Z_RDC + 1.72], 0.015, 0.015);
    blob('throw', 5.43, 3.75, Z_RDC + 1.35, 0.1, 0.16, 0.32);
    solid('prop', 5.15, 5.55, 3.55, 3.95, Z_RDC, Z_RDC + 1.75);
    // the WC: a wall-hung basin, its mirror, a towel
    piece('walnut', 6.16, 6.48, 9.0, 9.5, Z_RDC + 0.55, Z_RDC + 0.82);
    box('white', 6.18, 6.44, 9.05, 9.45, Z_RDC + 0.82, Z_RDC + 0.9);
    seg('steel', [6.44, 9.25, Z_RDC + 0.9], [6.36, 9.25, Z_RDC + 1.0], 0.02, 0.02);
    box('mirror', 6.46, 6.48, 9.02, 9.48, 1.4, 2.0);
    box('towel', 6.42, 6.48, 9.65, 9.95, Z_RDC + 0.55, Z_RDC + 0.95);
    solid('prop', 6.16, 6.48, 9.0, 9.5, Z_RDC, Z_RDC + 0.9);
    // the cellar: washer and dryer, the water heater, boxes, a laundry basket
    for (const [x0, x1] of [[1.3, 1.92], [1.98, 2.6]]) {
      piece('white', x0, x1, 10.05, 10.68, Z_RDC, Z_RDC + 0.85);
      box('darkGrey', x0 + 0.02, x1 - 0.02, 10.03, 10.05, Z_RDC + 0.72, Z_RDC + 0.82);
      const cx = (x0 + x1) / 2;
      cyl('steel', [cx, 10.05, Z_RDC + 0.42], [cx, 10.03, Z_RDC + 0.42], 0.21, 0.21, 20);
      cyl('glass', [cx, 10.03, Z_RDC + 0.42], [cx, 10.025, Z_RDC + 0.42], 0.16, 0.16, 20);
    }
    cyl('white', [4.35, 10.3, Z_RDC], [4.35, 10.3, Z_RDC + 1.5], 0.28, 0.28, 16);
    cyl('steel', [4.35, 10.3, Z_RDC + 1.5], [4.35, 10.3, Z_RDC + 1.53], 0.24, 0.24, 16);
    solid('prop', 4.07, 4.63, 10.02, 10.58, Z_RDC, Z_RDC + 1.53);
    for (const [x0, y0, zz, w, d, h] of [[1.35, 7.35, Z_RDC, 0.55, 0.45, 0.4], [1.4, 7.4, Z_RDC + 0.4, 0.45, 0.38, 0.32], [2.0, 7.35, Z_RDC, 0.5, 0.42, 0.36]]) box('cardboard', x0, x0 + w, y0, y0 + d, zz, zz + h);
    solid('prop', 1.35, 2.5, 7.35, 7.8, Z_RDC, Z_RDC + 0.72);
    cyl('oak', [3.05, 10.35, Z_RDC], [3.05, 10.35, Z_RDC + 0.5], 0.2, 0.24, 14);
    blob('towel', 3.05, 10.35, Z_RDC + 0.5, 0.18, 0.18, 0.08);
    solid('prop', 2.8, 3.3, 10.1, 10.6, Z_RDC, Z_RDC + 0.55);
    // the bathroom: a walk-in shower, the toilet, a towel rail, a mat, a plant
    box('white', 0.85, 1.95, 6.65, 7.75, z0, z0 + 0.04);
    box('glass', 1.94, 1.96, 6.65, 7.35, z0 + 0.04, z0 + 2.0);
    box('steel', 1.93, 1.97, 6.65, 7.35, z0 + 2.0, z0 + 2.02);
    solid('building', 1.92, 1.98, 6.65, 7.35, z0, z0 + 2.0);
    seg('steel', [0.84, 7.2, z0 + 2.15], [1.25, 7.2, z0 + 2.15], 0.02, 0.02);
    cyl('steel', [1.3, 7.2, z0 + 2.12], [1.3, 7.2, z0 + 2.15], 0.13, 0.13, 16);
    box('steel', 0.84, 0.88, 7.1, 7.3, z0 + 1.05, z0 + 1.15);
    piece('white', 2.72, 3.08, 10.05, 10.6, z0, z0 + 0.42);
    box('white', 2.74, 3.06, 10.5, 10.68, z0 + 0.42, z0 + 0.82);
    for (let i = 0; i < 5; i++) box('steel', 5.0, 5.04, 9.2, 9.8, z0 + 0.5 + i * 0.14, z0 + 0.52 + i * 0.14);
    box('towel', 4.96, 5.0, 9.28, 9.72, z0 + 0.55, z0 + 1.05);
    box('rugBlue', 1.2, 2.3, 9.25, 9.8, z0, z0 + 0.01);
    pz = pot('potGrey', 4.82, 10.42, z0, 0.14, 0.35);
    for (let i = 0; i < 4; i++) blob('tropical', 4.82 + 0.09 * Math.cos(i * 1.57), 10.42 + 0.09 * Math.sin(i * 1.57), pz + 0.25, 0.12, 0.08, 0.2);
    solid('prop', 4.66, 4.98, 10.26, 10.58, z0, z0 + 0.8);
    // the office: a screen, keyboard and lamp on the desk, books on the shelves, a rug, a plant
    box('black', 7.95, 8.2, 2.05, 2.35, z0 + 0.76, z0 + 0.78);
    box('black', 8.1, 8.14, 2.16, 2.24, z0 + 0.78, z0 + 0.98);
    box('black', 8.06, 8.12, 1.78, 2.62, z0 + 0.95, z0 + 1.45);
    box('monitor', 8.055, 8.06, 1.81, 2.59, z0 + 0.98, z0 + 1.42);
    box('darkGrey', 7.62, 7.8, 1.95, 2.55, z0 + 0.76, z0 + 0.78);
    box('darkGrey', 7.68, 7.78, 2.7, 2.78, z0 + 0.76, z0 + 0.79);
    cyl('black', [7.85, 3.05, z0 + 0.76], [7.85, 3.05, z0 + 0.78], 0.08, 0.08, 10);
    seg('black', [7.85, 3.05, z0 + 0.78], [7.78, 3.0, z0 + 1.15], 0.015, 0.015);
    seg('black', [7.78, 3.0, z0 + 1.15], [7.62, 2.95, z0 + 1.08], 0.015, 0.015);
    cyl('black', [7.62, 2.95, z0 + 1.1], [7.62, 2.95, z0 + 1.02], 0.03, 0.07, 10);
    cyl('bulb', [7.62, 2.95, z0 + 1.02], [7.62, 2.95, z0 + 1.015], 0.06, 0.06, 10);
    {
      const books: Mat[] = ['book0', 'book1', 'book2', 'book3', 'book4', 'book5'];
      let bi = 3;
      for (const zz of [z0 + 0.08, z0 + 0.5, z0 + 0.92, z0 + 1.34, z0 + 1.76]) {
        box('furn', 5.55, 5.8, 0.42, 4.38, zz - 0.03, zz);
        for (let y = 0.45; y < 4.3;) {
          const w = 0.06 + ((bi * 37) % 5) * 0.012, h = 0.22 + ((bi * 13) % 5) * 0.025;
          if ((bi * 11) % 7 === 0) y += 0.18;
          else box(books[bi % books.length], 5.56, 5.76, y, Math.min(y + w, 4.35), zz, zz + h);
          y += w + 0.004;
          bi++;
        }
      }
      solid('prop', 5.2, 5.8, 0.4, 4.4, z0, z0 + 2.1);
    }
    box('rugBlue', 6.0, 7.75, 0.8, 3.7, z0, z0 + 0.012);
    pz = pot('terracotta', 5.95, 4.12, z0, 0.2, 0.38);
    blob('leaf', 5.95, 4.12, pz + 0.3, 0.26, 0.26, 0.3);
    solid('prop', 5.75, 6.15, 3.92, 4.32, z0, z0 + 1.0);
    // the landing: a runner, a console with a vase, a plant
    box('rugGrey', 6.05, 6.95, 5.0, 10.1, z0, z0 + 0.012);
    piece('walnut', 5.6, 7.2, 10.3, 10.68, z0 + 0.72, z0 + 0.78);
    for (const x of [5.65, 7.15]) box('black', x - 0.02, x + 0.02, 10.34, 10.64, z0, z0 + 0.72);
    solid('prop', 5.6, 7.2, 10.3, 10.68, z0, z0 + 0.78);
    pz = pot('lacquer', 6.0, 10.5, z0 + 0.78, 0.08, 0.3);
    for (let i = 0; i < 5; i++) {
      const a = i * 1.25, top: [number, number, number] = [6.0 + Math.cos(a) * 0.12, 10.5 + Math.sin(a) * 0.08, pz + 0.45 + (i % 2) * 0.08];
      cyl('pampas', [6.0, 10.5, pz], top, 0.005, 0.005, 4);
      blob('pampas', top[0], top[1], top[2] + 0.07, 0.04, 0.04, 0.1);
    }
    pz = pot('potGrey', 7.95, 10.35, z0, 0.22, 0.42);
    olive(7.95, 10.35, pz, 1.3, 'tropical');
    solid('prop', 7.73, 8.17, 10.13, 10.57, z0, z0 + 1.4);
    // the bedroom: a rug under the bed, a chest of drawers, a plant
    box('rugGrey', 1.6, 4.2, 3.7, 6.3, z0, z0 + 0.012);
    piece('walnut', 0.86, 1.86, 1.56, 2.02, z0, z0 + 0.85);
    for (const zz of [z0 + 0.3, z0 + 0.58]) box('black', 0.86, 1.86, 2.02, 2.025, zz - 0.004, zz + 0.004);
    for (const zz of [z0 + 0.16, z0 + 0.44, z0 + 0.72]) box('steel', 1.26, 1.46, 2.02, 2.04, zz - 0.01, zz + 0.01);
    pz = pot('lacquer', 1.6, 1.78, z0 + 0.85, 0.07, 0.22);
    blob('leaf', 1.6, 1.78, pz + 0.12, 0.12, 0.12, 0.14);
    pz = pot('potBlack', 4.25, 1.9, z0, 0.2, 0.4);
    for (let i = 0; i < 5; i++) blob('tropical', 4.25 + 0.2 * Math.cos(i * 1.26), 1.9 + 0.2 * Math.sin(i * 1.26), pz + 0.3 + (i % 2) * 0.12, 0.22, 0.1, 0.22);
    solid('prop', 4.03, 4.47, 1.68, 2.12, z0, z0 + 1.2);
    // the mezzanine: a rug by the armchair, a floor lamp
    box('rugGrey', 12.2, 14.8, 7.0, 9.3, z0, z0 + 0.012);
    cyl('black', [13.4, 7.6, z0], [13.4, 7.6, z0 + 0.03], 0.15, 0.15, 12);
    cyl('black', [13.4, 7.6, z0 + 0.03], [13.4, 7.6, z0 + 1.55], 0.015, 0.015, 6);
    cyl('cushionC', [13.4, 7.6, z0 + 1.5], [13.4, 7.6, z0 + 1.75], 0.18, 0.13, 14);
    solid('prop', 13.25, 13.55, 7.45, 7.75, z0, z0 + 1.75);
    // the paintings (works drawn by the game: free of rights)
    hang(0, 8.48, 3.85, 1.95, 1.9, 1.2, 'x+');
    hang(1, 8.33, 3.8, 1.75, 1.3, 0.9, 'x-');
    hang(2, X_GAR, 6.3, 1.8, 1.2, 0.85, 'x+');
    hang(3, 5.95, YBi, 1.75, 0.6, 0.6, 'y-');
    hang(4, 2.9, 6.5, z0 + 1.62, 1.4, 0.75, 'y-');
    hang(5, 7.8, 4.5, z0 + 1.55, 0.75, 0.6, 'y-');
    hang(6, 5.16, 7.1, z0 + 1.5, 0.9, 1.1, 'x+');
    hang(7, 13.0, YBi, z0 + 1.65, 1.6, 0.8, 'y-');
    hang(5, 6.4, YBi, z0 + 1.6, 0.9, 0.6, 'y-');
  }

  // --- the floors (above the lot; later ones win where they overlap, the level chosen by the height) ---
  const fl = (X0: number, X1: number, Y0: number, Y1: number, y: number): Floor => ({ ...mbox(X0, X1, Y0, Y1, 0, 0), y });
  const floors: Floor[] = [
    fl(5.05, 7.95, -1.22, -0.9, 0.135),
    fl(5.15, 7.85, -0.9, -0.6, 0.27),
    fl(5.15, 7.85, -0.6, 0.3, Z_RDC),
    fl(GD0, GD1, 0, 0.32, Z_GAR),
    fl(XLi, 4.89, YFi, 7.0, Z_GAR),
    fl(XLi, 4.89, 7.0, YBi, Z_RDC),
    fl(3.75, 4.65, 6.95, 7.2, Z_RDC),
    fl(4.85, X_GAR + 0.02, 8.6, 9.5, Z_RDC),
    fl(X_GAR, XRi, YFi, YBi, Z_RDC),
    // upstairs
    fl(XLi, X_GAR, Y_BAL, YBi, Z_ET),
    fl(X_GAR, 8.33, YFi, YBi, Z_ET),
    fl(8.33, ST_XT, Y_MEZ, YBi, Z_ET),
    fl(ST_XT, XRi, ST_Y1, YBi, Z_ET),
    // the stairs: a ramp from the bottom step (x of the model ST_X0) to the landing
    { ...mbox(ST_XT, ST_X0, ST_Y0, ST_Y1, 0, 0), y: Z_RDC, ramp: { y0: Z_ET, y1: Z_RDC } },
  ];
  // --- the ceilings: the garage's beams, under the upper floor, the living room's full height, upstairs ---
  const cl = (X0: number, X1: number, Y0: number, Y1: number, level: number, y: number): Ceiling => ({ ...mbox(X0, X1, Y0, Y1, 0, 0), level, y });
  const ceilings: Ceiling[] = [
    cl(XLi, 4.89, YFi, 7.0, 0, 2.86),
    cl(XLi, 4.89, 7.0, YBi, 0, Z_S0),
    cl(X_GAR, 8.33, YFi, YBi, 0, Z_S0),
    cl(8.33, ST_XT, Y_MEZ, YBi, 0, Z_S0),
    cl(ST_XT, XRi, ST_Y1, YBi, 0, Z_S0),
    cl(8.33, XRi, YFi, Y_MEZ, 0, Z_R0),
    cl(ST_XT, XRi, Y_MEZ, ST_Y1, 0, Z_R0),
    cl(XLi, XRi, YFi, YBi, 1, Z_R0),
  ];
  // --- the boards' rack: along the left wall, then along the back of the garage ---
  const rack: RackSlot[] = [];
  for (let Y = 0.85; Y < 3.8; Y += 0.7) rack.push({ x: hx(XLi + 0.2), z: hz(Y), face: Math.PI / 2 });
  for (let X = 1.75; X < 3.7; X += 0.7) rack.push({ x: hx(X), z: hz(7.0 - 0.2), face: 0 });

  return {
    garage: mbox(XLi, 4.89, YFi, 7.0, Z_GAR, 2.86),
    living: mbox(X_GAR, XRi, YFi, YBi, Z_RDC, Z_S0),
    upper: mbox(XLi, XRi, YFi, YBi, Z_ET, Z_R0),
    door: mbox(5.36, 6.66, 0.1, 0.16, Z_RDC, 2.89),
    garageDoor: mbox(GD0, GD1, 0.2, 0.245, Z_GAR, GD_H),
    doorZ: hz(0.1),
    garageZ: hz(0.2),
    pathX: hx(6.55),
    parts, colliders, floors, ceilings, rack, paintings,
    charger: { x: hx(4.89 - 0.18), z: hz(CHARGER_Y) },
    tv: { x: hx(14.812), y: Z_RDC + 1.165, z: hz(2.75), w: 1.9, h: 1.07 },
  };
}

/** The plan (the same for every home: they are all built on the model). */
export const HOME_PLAN: HomePlan = build();
export const planOf = (_h?: ResHome): HomePlan => HOME_PLAN;

/** A point of the house frame inside a rectangle. */
export const inRect = (r: Rect, x: number, z: number, m = 0) => x >= r.x0 - m && x <= r.x1 + m && z >= r.z0 - m && z <= r.z1 + m;

/** How high one steps up at once (m): a step, a threshold; not the floor above. */
export const STEP_UP = 0.75;

/** The height of a floor at a point (a ramp: along x). */
const floorY = (f: Floor, x: number) => {
  if (!f.ramp) return f.y;
  const t = Math.min(1, Math.max(0, (x - f.x0) / (f.x1 - f.x0)));
  return f.ramp.y0 + (f.ramp.y1 - f.ramp.y0) * t;
};

/**
 * The floor's height at a point of the house frame (null: not on the house): the highest one
 * can stand on from the height `y` (above the lot; unknown: the lowest), the lowest otherwise.
 */
export function planFloor(p: HomePlan, x: number, z: number, y?: number): number | null {
  let low: number | null = null, best: number | null = null;
  for (const f of p.floors) {
    if (!inRect(f, x, z)) continue;
    const h = floorY(f, x);
    if (low === null || h < low) low = h;
    if (y !== undefined && h <= y + STEP_UP && (best === null || h > best)) best = h;
  }
  return best ?? low;
}

/** The ceiling's height over a point (above the lot) for someone standing at `y`, null outside. */
export function planCeiling(p: HomePlan, x: number, z: number, y: number): number | null {
  const level = y > Z_S0 - 0.3 ? 1 : 0;
  for (const c of p.ceilings) if (c.level === level && inRect(c, x, z)) return c.y;
  return null;
}
