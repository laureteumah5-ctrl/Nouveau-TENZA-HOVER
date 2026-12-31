export const DKR = { x: -70000, z: 0 };
export const DKR_BOX = { x0: -19500, x1: 22000, z0: -9000, z1: 10500 };
export const DKR_START = { x: -74700, z: -3000, heading: Math.PI / 2 };
export const DAKAR_CREDITS = '© OpenStreetMap contributors, Overture Maps Foundation · ODbL 1.0';

export interface DakarManifest {
  version: 1;
  attribution: string;
  license: 'ODbL-1.0';
  source: string;
  tileSize: number;
  tileOrigin: { x: number; z: number };
  maskOrigin: { x: number; z: number };
  origin: { x: number; z: number };
  networkFile: string;
  box: { x0: number; x1: number; z0: number; z1: number };
  localBox: { x0: number; x1: number; z0: number; z1: number };
  landMask: string;
  maskStep: number;
  maskSize: [number, number];
  tiles: string[];
  roadNames: string[];
  counts: { roads: number; buildings: number; water: number };
}

export interface DakarTileData {
  roads: [number, number, string | null, number, [number, number][]][];
  buildings: [number, number, [number, number][]][];
  water: [number, number][][];
}

export interface DakarRoadSegment {
  kind: number;
  flags: number;
  width: number;
  points: { x: number; z: number }[];
}

export interface DakarNetworkData {
  nodes: [number, number][];
  edges: [number, number, number][];
}

let mask: { data: Uint8Array; origin: { x: number; z: number }; x0: number; z0: number; step: number; nx: number; nz: number } | null = null;
const NETWORK_CELL = 500;
let network: { points: { x: number; z: number }[]; links: { to: number; cost: number }[][]; cells: Map<string, number[]> } | null = null;
const networkCell = (x: number, z: number) => `${Math.floor(x / NETWORK_CELL)},${Math.floor(z / NETWORK_CELL)}`;

export function setDakarLandMask(manifest: DakarManifest): void {
  const binary = Uint8Array.from(atob(manifest.landMask), (char) => char.charCodeAt(0));
  mask = {
    data: binary,
    origin: manifest.origin,
    x0: manifest.maskOrigin.x,
    z0: manifest.maskOrigin.z,
    step: manifest.maskStep,
    nx: manifest.maskSize[0],
    nz: manifest.maskSize[1],
  };
}

export function clearDakarLandMask(): void {
  mask = null;
}

export function setDakarNetwork(data: DakarNetworkData): void {
  const points = data.nodes.map(([x, z]) => ({ x: DKR.x + x / 10, z: DKR.z + z / 10 }));
  const links = points.map((): { to: number; cost: number }[] => []);
  const cells = new Map<string, number[]>();
  points.forEach((p, i) => {
    const key = networkCell(p.x, p.z), bucket = cells.get(key) ?? [];
    bucket.push(i);
    cells.set(key, bucket);
  });
  for (const [from, to, direction] of data.edges) {
    if (!points[from] || !points[to] || from === to) continue;
    const a = points[from], b = points[to], cost = Math.hypot(a.x - b.x, a.z - b.z);
    if (direction !== -1) links[from].push({ to, cost });
    if (direction !== 1) links[to].push({ to: from, cost });
  }
  network = { points, links, cells };
}

function nearestNetworkNode(x: number, z: number, reach: number): number {
  if (!network) return -1;
  const cx = Math.floor(x / NETWORK_CELL), cz = Math.floor(z / NETWORK_CELL), steps = Math.ceil(reach / NETWORK_CELL) + 1;
  let best = -1, bestD = reach;
  for (let dx = -steps; dx <= steps; dx++) for (let dz = -steps; dz <= steps; dz++) {
    for (const i of network.cells.get(`${cx + dx},${cz + dz}`) ?? []) {
      const p = network.points[i], d = Math.hypot(p.x - x, p.z - z);
      if (d < bestD) {
        best = i;
        bestD = d;
      }
    }
  }
  return best;
}

export function dakarRoute(from: { x: number; z: number }, to: { x: number; z: number }): { x: number; z: number }[] | null {
  if (!network) return null;
  const start = nearestNetworkNode(from.x, from.z, 600), goal = nearestNetworkNode(to.x, to.z, 600);
  if (start < 0 || goal < 0) return null;
  const count = network.points.length, distance = new Float64Array(count), previous = new Int32Array(count);
  distance.fill(Infinity);
  previous.fill(-1);
  distance[start] = 0;
  const heap: [number, number][] = [[0, start]];
  const push = (cost: number, node: number) => {
    let i = heap.length;
    heap.push([cost, node]);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (heap[parent][0] <= cost) break;
      heap[i] = heap[parent];
      i = parent;
    }
    heap[i] = [cost, node];
  };
  const pop = (): [number, number] | undefined => {
    if (!heap.length) return undefined;
    const first = heap[0], last = heap.pop()!;
    if (heap.length) {
      let i = 0;
      while (true) {
        const left = i * 2 + 1, right = left + 1;
        if (left >= heap.length) break;
        const child = right < heap.length && heap[right][0] < heap[left][0] ? right : left;
        if (heap[child][0] >= last[0]) break;
        heap[i] = heap[child];
        i = child;
      }
      heap[i] = last;
    }
    return first;
  };
  while (heap.length) {
    const [cost, node] = pop()!;
    if (cost !== distance[node]) continue;
    if (node === goal) break;
    for (const edge of network.links[node]) {
      const next = cost + edge.cost;
      if (next >= distance[edge.to]) continue;
      distance[edge.to] = next;
      previous[edge.to] = node;
      push(next, edge.to);
    }
  }
  if (!Number.isFinite(distance[goal])) return null;
  const path: { x: number; z: number }[] = [];
  for (let node = goal; node >= 0; node = previous[node]) {
    path.push(network.points[node]);
    if (node === start) break;
  }
  if (path[path.length - 1] !== network.points[start]) return null;
  path.reverse();
  return [from, ...path, to];
}

export function dakarRoadPoint(from: { x: number; z: number }, random: () => number = Math.random, minDistance = 250, maxDistance = 1000): { x: number; z: number } | null {
  if (!network?.points.length) return null;
  const cx = Math.floor(from.x / NETWORK_CELL), cz = Math.floor(from.z / NETWORK_CELL), steps = Math.ceil(maxDistance / NETWORK_CELL) + 1;
  const nearby: { x: number; z: number }[] = [];
  for (let dx = -steps; dx <= steps; dx++) for (let dz = -steps; dz <= steps; dz++) {
    for (const i of network.cells.get(`${cx + dx},${cz + dz}`) ?? []) {
      const point = network.points[i], distance = Math.hypot(point.x - from.x, point.z - from.z);
      if (distance >= minDistance && distance <= maxDistance) nearby.push(point);
    }
  }
  return nearby.length ? nearby[Math.floor(random() * nearby.length)] : null;
}

export function insideDakar(x: number, z: number, margin = 0): boolean {
  return x > DKR.x + DKR_BOX.x0 - margin && x < DKR.x + DKR_BOX.x1 + margin
    && z > DKR.z + DKR_BOX.z0 - margin && z < DKR.z + DKR_BOX.z1 + margin;
}

export function dakarLandAt(x: number, z: number): boolean {
  if (!insideDakar(x, z)) return false;
  if (!mask) return true;
  const ix = Math.floor((x - mask.origin.x - mask.x0) / mask.step);
  const iz = Math.floor((z - mask.origin.z - mask.z0) / mask.step);
  if (ix < 0 || iz < 0 || ix >= mask.nx || iz >= mask.nz) return false;
  const i = iz * mask.nx + ix;
  return (mask.data[i >> 3] & (1 << (i & 7))) !== 0;
}

export function dakarEdgeDistance(x: number, z: number): number {
  if (!dakarLandAt(x, z)) return 0;
  const step = mask?.step ?? 50;
  let edge = Infinity;
  for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    if (!dakarLandAt(x + dx * step, z + dz * step)) edge = Math.min(edge, step / 2);
  }
  if (edge < Infinity) return edge;
  const lx = x - DKR.x, lz = z - DKR.z;
  return Math.min(1000, lx - DKR_BOX.x0, DKR_BOX.x1 - lx, lz - DKR_BOX.z0, DKR_BOX.z1 - lz);
}

export const dakarGroundHeight = (x: number, z: number): number => dakarLandAt(x, z) ? 0 : -20;
