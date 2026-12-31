// A town life size from open data (scripts/yaounde/build.py): its streets,
// buildings, relief, ground and, by the sea, its ocean. Yaoundé (data/yaounde.ts)
// and Dakar (data/dakar.ts) are two of them: the same files, the same reading.
//
// Frame: metres from the town's centre (x east, z south), moved to `origin`.
// Heights: metres above `base` (the lowest point of the town, or the sea).

export interface P { x: number; z: number }

/** Classes of streets: 0 motorway, 1 trunk, 2 primary, 3 secondary, 4 tertiary, 5 residential, 6 service, 7 path. */
export type YClass = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface YWater { n: string | null; a: 0 | 1; p: [number, number][] }
export interface YWorldFile {
  v: number; base: number; box: number[]; tile: number; pack: number; packs: string[]; names: string[];
  water: YWater[]; pitches: [number, number][][]; buildings: number; named: [string, number, number, number][];
  /** The town has an ocean (its cells in relief.bin). */
  sea?: boolean;
}

/** The streets, in flat arrays. */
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
export interface YAt { e: number; d: number; x: number; z: number; dx: number; dz: number }

export interface OpenCityConfig {
  /** The folder under public/worlds/. */
  dir: string;
  /** The town's centre in the world. */
  origin: P;
  /** The part of the town that is there, from its centre (as in the builder). */
  box: { x0: number; x1: number; z0: number; z1: number };
  /** Changes to the relief once read (an airport levelled). Grid: nx × nz points, `step` apart, from (x0, z0) local; `sea`: 1 where the ocean is. */
  level?: (h: Uint16Array, nx: number, nz: number, step: number, x0: number, z0: number, sea: Uint8Array | null) => void;
}

interface Loaded { file: YWorldFile; st: YStreets; nx: number; nz: number; step: number; x0: number; z0: number; h: Uint16Array; green: Uint8Array; sea: Uint8Array | null; grid: Map<number, number[]> }

const CELL = 100;
/** Speed limits by class (km/h): 60 on the expressways, 50 in town, 30 in the quarters. */
const LIMITS = [80, 60, 50, 50, 50, 30, 30, 20];

export class OpenCity {
  readonly origin: P;
  readonly box: OpenCityConfig['box'];
  readonly dir: string;
  private W: Loaded | null = null;
  constructor(private cfg: OpenCityConfig) {
    this.origin = cfg.origin;
    this.box = cfg.box;
    this.dir = cfg.dir;
  }

  ready = () => this.W !== null;
  file = (): YWorldFile | null => this.W?.file ?? null;
  streets = (): YStreets | null => this.W?.st ?? null;

  /** Inside the town's box (`margin`: that much further out). */
  inside = (x: number, z: number, margin = 0): boolean => {
    const lx = x - this.origin.x, lz = z - this.origin.z, b = this.box;
    return lx > b.x0 - margin && lx < b.x1 + margin && lz > b.z0 - margin && lz < b.z1 + margin;
  };
  /** Distance to the edge of the town's box, from inside. */
  edgeDistance = (x: number, z: number): number => {
    const lx = x - this.origin.x, lz = z - this.origin.z, b = this.box;
    return Math.min(lx - b.x0, b.x1 - lx, lz - b.z0, b.z1 - lz);
  };

  private cellKey(x: number, z: number) {
    return Math.floor((x - this.origin.x) / CELL + 500) * 1000 + Math.floor((z - this.origin.z) / CELL + 500);
  }

  /** Reads the town's files (`get`: a file of its folder). */
  async load(get: (name: string) => Promise<ArrayBuffer>): Promise<void> {
    if (this.W) return;
    const [j, s, r] = await Promise.all([get('world.json'), get('streets.bin'), get('relief.bin')]);
    const file = JSON.parse(new TextDecoder().decode(j)) as YWorldFile;
    const st = this.readStreets(s);
    const v = new DataView(r);
    const nx = v.getUint16(0, true), nz = v.getUint16(2, true), step = v.getUint16(4, true), x0 = v.getInt16(6, true), z0 = v.getInt16(8, true);
    const n = nx * nz;
    const h = new Uint16Array(r.slice(10, 10 + n * 2)), green = new Uint8Array(r.slice(10 + n * 2, 10 + n * 3));
    const sea = file.sea && r.byteLength >= 10 + n * 4 ? new Uint8Array(r.slice(10 + n * 3, 10 + n * 4)) : null;
    // where each street passes
    const grid = new Map<number, number[]>();
    for (let e = 0; e < st.count; e++) {
      let last = -1;
      for (let i = st.from[e]; i + 1 < st.from[e + 1]; i++) {
        const k = Math.max(1, Math.ceil(Math.hypot(st.px[i + 1] - st.px[i], st.pz[i + 1] - st.pz[i]) / 40));
        for (let q = 0; q <= k; q++) {
          const c = this.cellKey(st.px[i] + ((st.px[i + 1] - st.px[i]) * q) / k, st.pz[i] + ((st.pz[i + 1] - st.pz[i]) * q) / k);
          if (c === last) continue;
          last = c;
          const l = grid.get(c);
          if (!l) grid.set(c, [e]);
          else if (l[l.length - 1] !== e && !l.includes(e)) l.push(e);
        }
      }
    }
    this.cfg.level?.(h, nx, nz, step, x0, z0, sea);
    this.W = { file, st, nx, nz, step, x0, z0, h, green, sea, grid };
  }

  private readStreets(buf: ArrayBuffer): YStreets {
    const O = this.origin;
    const v = new DataView(buf);
    const nodes = v.getUint32(0, true), count = v.getUint32(4, true);
    const jx = new Float32Array(nodes), jz = new Float32Array(nodes);
    for (let i = 0; i < nodes; i++) {
      jx[i] = O.x + v.getInt32(8 + i * 8, true) / 10;
      jz[i] = O.z + v.getInt32(12 + i * 8, true) / 10;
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
      let ix = Math.round((jx[a[e]] - O.x) * 10), iz = Math.round((jz[a[e]] - O.z) * 10), l = 0;
      px[p] = jx[a[e]];
      pz[p++] = jz[a[e]];
      for (let i = 1; i < n; i++, at += 4) {
        const dx = v.getInt16(at, true), dz = v.getInt16(at + 2, true);
        ix += dx;
        iz += dz;
        l += Math.hypot(dx, dz) / 10;
        px[p] = O.x + ix / 10;
        pz[p++] = O.z + iz / 10;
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
  groundHeight = (x: number, z: number): number => {
    const W = this.W;
    if (!W) return 0;
    const gx = Math.max(0, Math.min(W.nx - 1.001, (x - this.origin.x - W.x0) / W.step)), gz = Math.max(0, Math.min(W.nz - 1.001, (z - this.origin.z - W.z0) / W.step));
    const ix = Math.floor(gx), iz = Math.floor(gz), u = gx - ix, w = gz - iz;
    const i = iz * W.nx + ix, h = W.h;
    const h00 = h[i], h11 = h[i + W.nx + 1];
    // (the cell cut from its north-west corner to its south-east one)
    return (u > w ? h00 + (h[i + 1] - h00) * u + (h11 - h[i + 1]) * w : h00 + (h[i + W.nx] - h00) * w + (h11 - h[i + W.nx]) * u) / 100;
  };
  /** How green the ground is (0 bare … 1 forest), seen from the satellite. */
  green = (x: number, z: number): number => {
    const W = this.W;
    if (!W) return 0;
    return W.green[this.cell(W, x, z)] / 255;
  };
  /** The ocean there (false where the town has none, or until it is read). */
  seaAt = (x: number, z: number): boolean => {
    const W = this.W;
    return W?.sea ? W.sea[this.cell(W, x, z)] === 1 : false;
  };
  /** The relief's grid, as read (null until then). */
  relief = () => (this.W ? { nx: this.W.nx, nz: this.W.nz, step: this.W.step, x0: this.W.x0, z0: this.W.z0, sea: this.W.sea } : null);
  private cell(W: Loaded, x: number, z: number) {
    const ix = Math.max(0, Math.min(W.nx - 1, Math.round((x - this.origin.x - W.x0) / W.step))), iz = Math.max(0, Math.min(W.nz - 1, Math.round((z - this.origin.z - W.z0) / W.step)));
    return iz * W.nx + ix;
  }

  /** The streets passing within `r` of a point (more or less: by squares of 100 m). */
  streetsNear = (x: number, z: number, r: number): number[] => {
    const W = this.W;
    if (!W) return [];
    const out: number[] = [], seen = new Set<number>();
    const n = Math.ceil(r / CELL);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      for (const e of W.grid.get(this.cellKey(x + i * CELL, z + j * CELL)) ?? []) {
        if (seen.has(e)) continue;
        seen.add(e);
        out.push(e);
      }
    }
    return out;
  };
  /** The street nearest to a point (`max`: no further than that; `net`: open to cars only). */
  nearestStreet = (x: number, z: number, max = 60, net = false): YAt | null => {
    const W = this.W;
    if (!W) return null;
    const st = W.st;
    let best: YAt | null = null, bd = max;
    for (const e of this.streetsNear(x, z, max)) {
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
  };
  /** The street a point is on (null: beside the streets). */
  streetAt = (x: number, z: number, margin = 0.5): YAt | null => {
    const n = this.nearestStreet(x, z, 8);
    return n && n.d <= this.W!.st.half[n.e] + margin ? n : null;
  };
  streetName = (e: number): string => (this.W && this.W.st.name[e] ? this.W.file.names[this.W.st.name[e] - 1] : '');
  /** The speed limit there (km/h). */
  limit = (x: number, z: number): number => {
    const n = this.nearestStreet(x, z, 12);
    if (!n) return 50;
    return Math.round((this.W!.st.sp[n.e] || LIMITS[this.W!.st.k[n.e]]) / 10) * 10;
  };
  /** How fast the cars really go by class (m/s), a little less on the earth roads. */
  flow = (e: number): number => {
    const st = this.W!.st, v = [19, 14.5, 12, 11.5, 10.5, 7.5, 5.5, 4][st.k[e]];
    return st.fl[e] & Y_PAVED ? v : v * 0.72;
  };
  /** The shortest way by the streets open to cars, one-ways kept (null: none, or not read yet). */
  route = (from: P, to: P): P[] | null => {
    const st = this.streets();
    if (!st) return null;
    const a = this.nearestStreet(from.x, from.z, 600, true), b = this.nearestStreet(to.x, to.z, 600, true);
    if (!a || !b) return null;
    if (a.e === b.e) return [from, { x: a.x, z: a.z }, { x: b.x, z: b.z }, to];
    const n = st.nodes, dist = new Float64Array(n).fill(Infinity), via = new Int32Array(n).fill(-1);
    const heap: number[] = [];
    const push = (j: number, d: number) => {
      if (d >= dist[j]) return;
      dist[j] = d;
      heap.push(j);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (dist[heap[p]] <= dist[heap[i]]) break;
        [heap[p], heap[i]] = [heap[i], heap[p]];
        i = p;
      }
    };
    const pop = (): number => {
      const top = heap[0], last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ;) {
          const l = i * 2 + 1, r = l + 1;
          let m = i;
          if (l < heap.length && dist[heap[l]] < dist[heap[m]]) m = l;
          if (r < heap.length && dist[heap[r]] < dist[heap[m]]) m = r;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]];
          i = m;
        }
      }
      return top;
    };
    const oneway = (e: number) => (st.fl[e] & Y_ONEWAY) !== 0;
    // (from the street one is on: to either end, unless it is a one-way)
    push(st.b[a.e], Math.hypot(st.jx[st.b[a.e]] - a.x, st.jz[st.b[a.e]] - a.z));
    if (!oneway(a.e)) push(st.a[a.e], Math.hypot(st.jx[st.a[a.e]] - a.x, st.jz[st.a[a.e]] - a.z));
    const goal = new Set([st.a[b.e], st.b[b.e]]);
    let end = -1;
    const done = new Uint8Array(n);
    while (heap.length) {
      const j = pop();
      if (done[j]) continue;
      done[j] = 1;
      if (goal.has(j) && (!oneway(b.e) || j === st.a[b.e])) { end = j; break; }
      for (let i = st.armFrom[j]; i < st.armFrom[j + 1]; i++) {
        const e = st.arm[i];
        if (!(st.fl[e] & Y_NET)) continue;
        const k = st.a[e] === j ? st.b[e] : st.a[e];
        if (oneway(e) && st.a[e] !== j) continue;
        if (dist[j] + st.len[e] < dist[k]) {
          push(k, dist[j] + st.len[e]);
          via[k] = e;
        }
      }
    }
    if (end < 0) return null;
    // the points of each street, from the end back to the start
    const back: P[] = [{ x: b.x, z: b.z }];
    for (let j = end; via[j] >= 0;) {
      const e = via[j], fwd = st.b[e] === j, pts: P[] = [];
      for (let i = st.from[e]; i < st.from[e + 1]; i++) pts.push({ x: st.px[i], z: st.pz[i] });
      if (fwd) pts.reverse();
      back.push(...pts);
      j = fwd ? st.a[e] : st.b[e];
    }
    back.push({ x: a.x, z: a.z });
    return [from, ...back.reverse(), to];
  };
  /** A junction of the streets open to cars, between `min` and `max` metres from a point (null: none there). */
  roadPoint = (from: P, random: () => number = Math.random, min = 250, max = 1000): P | null => {
    const st = this.streets();
    if (!st) return null;
    const out: P[] = [];
    for (const e of this.streetsNear(from.x, from.z, max)) {
      if (!(st.fl[e] & Y_NET)) continue;
      const d = Math.hypot(st.jx[st.a[e]] - from.x, st.jz[st.a[e]] - from.z);
      if (d >= min && d <= max) out.push({ x: st.jx[st.a[e]], z: st.jz[st.a[e]] });
    }
    return out.length ? out[Math.floor(random() * out.length)] : null;
  };
  /** On the right of the street nearest to (x, z), facing along it: where someone is put down. */
  pose = (x: number, z: number): { x: number; z: number; heading: number } => {
    const st = this.streets(), n = this.ready() ? this.nearestStreet(x, z, 400, true) : null;
    if (!st || !n) return { x, z, heading: 0 };
    const off = Math.max(0.6, st.half[n.e] - 1);
    return { x: n.x - n.dz * off, z: n.z + n.dx * off, heading: Math.atan2(n.dx, n.dz) };
  };
}
