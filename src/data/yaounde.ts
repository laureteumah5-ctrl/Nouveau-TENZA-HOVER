// Yaoundé, life size, from open data (scripts/yaounde/build.py): its streets,
// buildings, relief. One more place of the same world, far to the east of the
// rest, so the physics, the police, the online games and the save work there
// as anywhere. Nothing is downloaded until the player goes there.
//
// Frame: metres from the Poste Centrale (x east, z south), moved to YDE.
// Heights: metres above the lowest point of the town (`base`: its altitude).

export interface P { x: number; z: number }

/** The Poste Centrale in the world. */
export const YDE = { x: 30000, z: 0 };
/** The part of the town that is there, from the Poste Centrale (as in the builder). */
export const YDE_BOX = { x0: -8600, x1: 6600, z0: -8700, z1: 7800 };
/** Where a player arrives: Boulevard du 20 Mai, by the Poste Centrale (set on a lane when the streets are read). */
export const YDE_START = { x: YDE.x - 60, z: YDE.z - 40, heading: Math.PI * 0.75 };

/** The town's airport (Base aérienne 101, « Yaoundé Airport »): its real runway 03/21, 1,987 m, and its aprons (metres from the Poste Centrale). */
export const YDE_RUNWAY = { ax: -80, az: 3630, bx: 739, bz: 1804, half: 22.5 };
export const YDE_APRON: [number, number][] = [[110, 3202], [121, 3118], [105, 3128], [83, 3133], [40, 3114], [152, 2851], [166, 2843], [181, 2844], [214, 2862], [221, 2873], [226, 2890], [254, 2830], [234, 2838], [190, 2824], [185, 2818], [236, 2715], [148, 2677], [114, 2751], [-17, 3040], [-60, 3143], [-9, 3166], [9, 3137], [29, 3137], [77, 3161]];

/** Classes of streets: 0 motorway, 1 trunk, 2 primary, 3 secondary, 4 tertiary, 5 residential, 6 service, 7 path. */
export type YClass = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface YWater { n: string | null; a: 0 | 1; p: [number, number][] }
export interface YWorldFile {
  v: number; base: number; box: number[]; tile: number; pack: number; packs: string[]; names: string[];
  water: YWater[]; pitches: [number, number][][]; buildings: number; named: [string, number, number, number][];
}

/** The streets, in flat arrays (37,000 of them). */
export interface YStreets {
  nodes: number;
  count: number;
  /** Junctions: x, z (world). */
  jx: Float32Array;
  jz: Float32Array;
  a: Uint32Array;
  b: Uint32Array;
  /** Class. */
  k: Uint8Array;
  /** 1 paved, 2 one-way (a → b), 4 open to cars and part of the network. */
  fl: Uint8Array;
  half: Float32Array;
  name: Uint16Array;
  /** Speed limit signed there (0: none known). */
  sp: Uint8Array;
  len: Float32Array;
  /** Points of street e: px/pz[from[e] … from[e + 1] - 1] (world). */
  from: Uint32Array;
  px: Float32Array;
  pz: Float32Array;
  /** Streets at junction j: arm[armFrom[j] … armFrom[j + 1] - 1]. */
  armFrom: Uint32Array;
  arm: Uint32Array;
}
export const Y_PAVED = 1, Y_ONEWAY = 2, Y_NET = 4;

interface Loaded { file: YWorldFile; st: YStreets; nx: number; nz: number; step: number; x0: number; z0: number; h: Uint16Array; green: Uint8Array; grid: Map<number, number[]> }
let W: Loaded | null = null;

export const ydeReady = () => W !== null;
export const ydeFile = (): YWorldFile | null => W?.file ?? null;
export const ydeStreets = (): YStreets | null => W?.st ?? null;

/** Inside the town's box (`margin`: that much further out). */
export function insideYaounde(x: number, z: number, margin = 0): boolean {
  const lx = x - YDE.x, lz = z - YDE.z;
  return lx > YDE_BOX.x0 - margin && lx < YDE_BOX.x1 + margin && lz > YDE_BOX.z0 - margin && lz < YDE_BOX.z1 + margin;
}
/** Distance to the edge of the town's box, from inside. */
export function yaoundeEdgeDistance(x: number, z: number): number {
  const lx = x - YDE.x, lz = z - YDE.z;
  return Math.min(lx - YDE_BOX.x0, YDE_BOX.x1 - lx, lz - YDE_BOX.z0, YDE_BOX.z1 - lz);
}

const CELL = 100;
const cellKey = (x: number, z: number) => Math.floor((x - YDE.x) / CELL + 500) * 1000 + Math.floor((z - YDE.z) / CELL + 500);

/** Reads the town's files (`get`: a file of public/worlds/yaounde/). */
export async function loadYaounde(get: (name: string) => Promise<ArrayBuffer>): Promise<void> {
  if (W) return;
  const [j, s, r] = await Promise.all([get('world.json'), get('streets.bin'), get('relief.bin')]);
  const file = JSON.parse(new TextDecoder().decode(j)) as YWorldFile;
  const st = readStreets(s);
  const v = new DataView(r);
  const nx = v.getUint16(0, true), nz = v.getUint16(2, true), step = v.getUint16(4, true), x0 = v.getInt16(6, true), z0 = v.getInt16(8, true);
  const h = new Uint16Array(r.slice(10, 10 + nx * nz * 2)), green = new Uint8Array(r.slice(10 + nx * nz * 2, 10 + nx * nz * 3));
  // where each street passes
  const grid = new Map<number, number[]>();
  for (let e = 0; e < st.count; e++) {
    let last = -1;
    for (let i = st.from[e]; i + 1 < st.from[e + 1]; i++) {
      const n = Math.max(1, Math.ceil(Math.hypot(st.px[i + 1] - st.px[i], st.pz[i + 1] - st.pz[i]) / 40));
      for (let q = 0; q <= n; q++) {
        const c = cellKey(st.px[i] + ((st.px[i + 1] - st.px[i]) * q) / n, st.pz[i] + ((st.pz[i + 1] - st.pz[i]) * q) / n);
        if (c === last) continue;
        last = c;
        const l = grid.get(c);
        if (!l) grid.set(c, [e]);
        else if (l[l.length - 1] !== e && !l.includes(e)) l.push(e);
      }
    }
  }
  levelAirport(h, nx, nz, step, x0, z0);
  W = { file, st, nx, nz, step, x0, z0, h, green, grid };
}
/** The runway and the apron, on one even slope (the relief of the maps, 30 m a point, leaves bumps there), eased into the land round them. */
function levelAirport(h: Uint16Array, nx: number, nz: number, step: number, x0: number, z0: number) {
  const { ax, az, bx, bz } = YDE_RUNWAY, L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L, EASE = 110;
  const at = (s: number) => {
    const i = Math.round((az + uz * s - z0) / step) * nx + Math.round((ax + ux * s - x0) / step);
    return h[i];
  };
  const y0 = at(L * 0.12), slope = (at(L * 0.88) - y0) / (L * 0.76);
  for (let iz = 0; iz < nz; iz++) {
    const z = z0 + iz * step - az;
    if (z < bz - az - 300 || z > 300) continue;
    for (let ix = 0; ix < nx; ix++) {
      const x = x0 + ix * step - ax, s = x * ux + z * uz, d = x * uz - z * ux; // (d: towards the terminal)
      const out = (a: number, b: number, v: number) => Math.max(a - v, v - b, 0);
      const far = Math.min(Math.hypot(out(-60, L + 60, s), out(-50, 50, d)), Math.hypot(out(430, 1040, s), out(0, 212, d)));
      if (far >= EASE) continue;
      const k = 1 - far / EASE, w = k * k * (3 - 2 * k), i = iz * nx + ix;
      h[i] = Math.max(0, Math.round(h[i] + (y0 + (s - L * 0.12) * slope - h[i]) * w));
    }
  }
}

function readStreets(buf: ArrayBuffer): YStreets {
  const v = new DataView(buf);
  const nodes = v.getUint32(0, true), count = v.getUint32(4, true);
  const jx = new Float32Array(nodes), jz = new Float32Array(nodes);
  for (let i = 0; i < nodes; i++) {
    jx[i] = YDE.x + v.getInt32(8 + i * 8, true) / 10;
    jz[i] = YDE.z + v.getInt32(12 + i * 8, true) / 10;
  }
  const a = new Uint32Array(count), b = new Uint32Array(count), k = new Uint8Array(count), fl = new Uint8Array(count), half = new Float32Array(count);
  const name = new Uint16Array(count), sp = new Uint8Array(count), len = new Float32Array(count), from = new Uint32Array(count + 1);
  const start = 8 + nodes * 8;
  let at = start, total = 0;
  for (let e = 0; e < count; e++) {
    const n = v.getUint8(at + 13);
    total += n;
    at += 14 + (n - 1) * 4;
  }
  const px = new Float32Array(total), pz = new Float32Array(total);
  const deg = new Uint32Array(nodes + 1);
  at = start;
  let p = 0;
  for (let e = 0; e < count; e++) {
    a[e] = v.getUint32(at, true);
    b[e] = v.getUint32(at + 4, true);
    const f = v.getUint8(at + 8), n = v.getUint8(at + 13);
    k[e] = f & 7;
    fl[e] = f >> 3;
    half[e] = v.getUint8(at + 9) / 10;
    name[e] = v.getUint16(at + 10, true);
    sp[e] = v.getUint8(at + 12);
    at += 14;
    from[e] = p;
    // (in decimetres: the sum stays exact)
    let ix = Math.round((jx[a[e]] - YDE.x) * 10), iz = Math.round((jz[a[e]] - YDE.z) * 10), l = 0;
    px[p] = jx[a[e]];
    pz[p++] = jz[a[e]];
    for (let i = 1; i < n; i++, at += 4) {
      const dx = v.getInt16(at, true), dz = v.getInt16(at + 2, true);
      ix += dx;
      iz += dz;
      l += Math.hypot(dx, dz) / 10;
      px[p] = YDE.x + ix / 10;
      pz[p++] = YDE.z + iz / 10;
    }
    len[e] = l;
    deg[a[e]]++;
    deg[b[e]]++;
  }
  from[count] = p;
  const armFrom = new Uint32Array(nodes + 1);
  for (let i = 0; i < nodes; i++) armFrom[i + 1] = armFrom[i] + deg[i];
  const arm = new Uint32Array(armFrom[nodes]), fill = armFrom.slice(0, nodes);
  for (let e = 0; e < count; e++) {
    arm[fill[a[e]]++] = e;
    arm[fill[b[e]]++] = e;
  }
  return { nodes, count, jx, jz, a, b, k, fl, half, name, sp, len, from, px, pz, armFrom, arm };
}

/** Height of the ground (0 until the town is read): flat triangles between the points of the relief, as drawn. */
export function yaoundeGroundHeight(x: number, z: number): number {
  if (!W) return 0;
  const gx = Math.max(0, Math.min(W.nx - 1.001, (x - YDE.x - W.x0) / W.step)), gz = Math.max(0, Math.min(W.nz - 1.001, (z - YDE.z - W.z0) / W.step));
  const ix = Math.floor(gx), iz = Math.floor(gz), u = gx - ix, w = gz - iz;
  const i = iz * W.nx + ix, h = W.h;
  const h00 = h[i], h11 = h[i + W.nx + 1];
  // (the cell cut from its north-west corner to its south-east one)
  return (u > w ? h00 + (h[i + 1] - h00) * u + (h11 - h[i + 1]) * w : h00 + (h[i + W.nx] - h00) * w + (h11 - h[i + W.nx]) * u) / 100;
}
/** How green the ground is (0 bare … 1 forest), seen from the satellite. */
export function yaoundeGreen(x: number, z: number): number {
  if (!W) return 0;
  const ix = Math.max(0, Math.min(W.nx - 1, Math.round((x - YDE.x - W.x0) / W.step))), iz = Math.max(0, Math.min(W.nz - 1, Math.round((z - YDE.z - W.z0) / W.step)));
  return W.green[iz * W.nx + ix] / 255;
}

/** The streets passing within `r` of a point (more or less: by squares of 100 m). */
export function ydeStreetsNear(x: number, z: number, r: number): number[] {
  if (!W) return [];
  const out: number[] = [], seen = new Set<number>();
  const n = Math.ceil(r / CELL);
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    for (const e of W.grid.get(cellKey(x + i * CELL, z + j * CELL)) ?? []) {
      if (seen.has(e)) continue;
      seen.add(e);
      out.push(e);
    }
  }
  return out;
}

export interface YAt { e: number; d: number; x: number; z: number; dx: number; dz: number }
/** The street nearest to a point (`max`: no further than that; `net`: open to cars only). */
export function ydeNearestStreet(x: number, z: number, max = 60, net = false): YAt | null {
  if (!W) return null;
  const st = W.st;
  let best: YAt | null = null, bd = max;
  for (const e of ydeStreetsNear(x, z, max)) {
    if (net && !(st.fl[e] & Y_NET)) continue;
    for (let i = st.from[e]; i + 1 < st.from[e + 1]; i++) {
      const ax = st.px[i], az = st.pz[i], sx = st.px[i + 1] - ax, sz = st.pz[i + 1] - az;
      const l2 = sx * sx + sz * sz || 1e-6, t = Math.max(0, Math.min(1, ((x - ax) * sx + (z - az) * sz) / l2));
      const qx = ax + sx * t, qz = az + sz * t, d = Math.hypot(x - qx, z - qz);
      if (d >= bd) continue;
      bd = d;
      const l = Math.sqrt(l2);
      best = { e, d, x: qx, z: qz, dx: sx / l, dz: sz / l };
    }
  }
  return best;
}
/** The street a point is on (null: beside the streets). */
export function ydeStreetAt(x: number, z: number, margin = 0.5): YAt | null {
  const n = ydeNearestStreet(x, z, 8);
  return n && n.d <= W!.st.half[n.e] + margin ? n : null;
}
export const ydeStreetName = (e: number): string => (W && W.st.name[e] ? W.file.names[W.st.name[e] - 1] : '');

/** Speed limits by class (km/h): 60 on the expressways, 50 in town, 30 in the quarters. */
const LIMITS = [80, 60, 50, 50, 50, 30, 30, 20];
export function yaoundeLimit(x: number, z: number): number {
  const n = ydeNearestStreet(x, z, 12);
  if (!n) return 50;
  return Math.round((W!.st.sp[n.e] || LIMITS[W!.st.k[n.e]]) / 10) * 10;
}
/** How fast the cars really go by class (m/s), a little less on the earth roads. */
export const ydeFlow = (e: number): number => {
  const st = W!.st, v = [19, 14.5, 12, 11.5, 10.5, 7.5, 5.5, 4][st.k[e]];
  return st.fl[e] & Y_PAVED ? v : v * 0.72;
};
/** Cars per kilometre of street at the busiest hours, by class: the boulevards are full, the lanes of the quarters nearly empty. */
export const YDE_CARS = [30, 46, 44, 36, 26, 7, 4, 0];
/** How busy the streets are, by the hour (the morning and evening rush, the quiet of the night). */
export function ydeRush(hour: number): number {
  const at = [0.12, 0.08, 0.06, 0.06, 0.12, 0.35, 0.75, 1, 0.95, 0.8, 0.75, 0.78, 0.85, 0.82, 0.78, 0.85, 0.95, 1, 1, 0.85, 0.65, 0.45, 0.3, 0.2];
  const h = ((hour % 24) + 24) % 24, i = Math.floor(h), t = h - i;
  return at[i] * (1 - t) + at[(i + 1) % 24] * t;
}

export interface YPlace { id: string; name: string; x: number; z: number }
/** The places of the town everyone knows (from the map's own points). Local metres. */
const PLACES: [string, string, number, number][] = [
  ['poste', 'Poste Centrale', 11.5205, 3.8607],
  ['cathedrale', 'Cathédrale Notre-Dame-des-Victoires', 11.5212, 3.8622],
  ['hilton', 'Hilton Yaoundé', 11.5161, 3.865],
  ['gare', 'Gare Voyageurs', 11.5258, 3.8707],
  ['reunification', 'Monument de la Réunification', 11.5134, 3.8526],
  ['mokolo', 'Marché Mokolo', 11.5, 3.8742],
  ['melen', 'Marché Melen', 11.493, 3.8595],
  ['congres', 'Palais des Congrès', 11.5005, 3.8916],
  ['sports', 'Palais polyvalent des Sports', 11.512, 3.874],
  ['febe', 'Hôtel Mont Fébé', 11.4933, 3.9135],
  ['mvolye', 'Basilique de Mvolyé', 11.5067, 3.838],
  ['uy1', 'Université de Yaoundé I', 11.5007, 3.8581],
  ['omnisport', 'Stade Ahmadou-Ahidjo', 11.5405, 3.885],
  ['mvogbetsi', 'Stade de Mvog-Betsi', 11.4854, 3.8635],
];
const KX = 111320 * Math.cos((3.8607 * Math.PI) / 180), KY = 110574;
export const YDE_PLACES: YPlace[] = PLACES.map(([id, name, lon, lat]) => ({ id: `YDE-${id}`, name, x: Math.round(YDE.x + (lon - 11.5205) * KX), z: Math.round(YDE.z - (lat - 3.8607) * KY) }));

/** Whose data this is (shown in the menu, as their licences ask). */
export const YDE_CREDITS = '© OpenStreetMap contributors · Overture Maps (ODbL) · Google Open Buildings (CC BY 4.0) · Microsoft ML Buildings (ODbL) · Copernicus DEM & Sentinel-2 © EU/ESA/DLR/Airbus · Poly Haven (CC0)';
