import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { readdir, unlink } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const input = process.argv[2];
if (!input) throw new Error('Usage: node scripts/dakar/build.mjs <overpass-response.json>');

const output = resolve('public/worlds/dakar');
const bounds = { west: -17.58, east: -17.2, south: 14.64, north: 14.81 };
const origin = { lon: -17.4, lat: 14.72 };
const worldOrigin = { x: -70000, z: 0 };
const tileSize = 500;
const scaleX = 111320 * Math.cos(origin.lat * Math.PI / 180);
const scaleZ = 111320;
const local = (lon, lat) => ({
  x: (lon - origin.lon) * scaleX,
  z: (lat - origin.lat) * scaleZ,
});
const localBounds = {
  x0: (bounds.west - origin.lon) * scaleX,
  x1: (bounds.east - origin.lon) * scaleX,
  z0: (bounds.south - origin.lat) * scaleZ,
  z1: (bounds.north - origin.lat) * scaleZ,
};
const tileOrigin = {
  x: Math.floor((bounds.west - origin.lon) * scaleX / tileSize) * tileSize,
  z: Math.floor((bounds.south - origin.lat) * scaleZ / tileSize) * tileSize,
};
const classifyRoad = {
  motorway: 0, motorway_link: 0, trunk: 1, trunk_link: 1, primary: 2,
  primary_link: 2, secondary: 3, secondary_link: 3, tertiary: 4,
  tertiary_link: 4, residential: 5, living_street: 5, unclassified: 5,
  service: 6, track: 6, path: 7, footway: 7, pedestrian: 7,
  cycleway: 7, steps: 7, bridleway: 7,
};
const roadWidth = [18, 14, 11, 9, 7, 5.5, 4, 2.2];
const read = JSON.parse(await readFile(resolve(input), 'utf8'));
if (!read.elements || !read.osm3s?.copyright?.includes('ODbL')) {
  throw new Error('Expected an OSM Overpass response with ODbL attribution.');
}

const tiles = new Map();
const names = new Set();
const coastline = [];
const networkNodes = new Map();
const networkEdges = [];
const networkEdgeKeys = new Set();
const tileFor = (x, z) => ({
  tx: Math.floor((x - tileOrigin.x) / tileSize),
  tz: Math.floor((z - tileOrigin.z) / tileSize),
});
const getTile = (tx, tz) => {
  const key = `${tx}_${tz}`;
  let tile = tiles.get(key);
  if (!tile) tiles.set(key, tile = { roads: [], buildings: [], water: [] });
  return tile;
};
const inside = (p) => p.x >= localBounds.x0 && p.x <= localBounds.x1 && p.z >= localBounds.z0 && p.z <= localBounds.z1;
function clip(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  let lo = 0, hi = 1;
  for (const [p, q] of [[-dx, a.x - localBounds.x0], [dx, localBounds.x1 - a.x], [-dz, a.z - localBounds.z0], [dz, localBounds.z1 - a.z]]) {
    if (p === 0) {
      if (q < 0) return null;
    } else {
      const t = q / p;
      if (p < 0) lo = Math.max(lo, t);
      else hi = Math.min(hi, t);
      if (lo > hi) return null;
    }
  }
  return [
    { x: a.x + dx * lo, z: a.z + dz * lo },
    { x: a.x + dx * hi, z: a.z + dz * hi },
  ];
}
function splitAcrossTiles(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, cuts = [0, 1];
  if (dx) for (let k = Math.floor((Math.min(a.x, b.x) - tileOrigin.x) / tileSize) + 1; k <= Math.floor((Math.max(a.x, b.x) - tileOrigin.x) / tileSize); k++) {
    const t = (tileOrigin.x + k * tileSize - a.x) / dx;
    if (t > 0 && t < 1) cuts.push(t);
  }
  if (dz) for (let k = Math.floor((Math.min(a.z, b.z) - tileOrigin.z) / tileSize) + 1; k <= Math.floor((Math.max(a.z, b.z) - tileOrigin.z) / tileSize); k++) {
    const t = (tileOrigin.z + k * tileSize - a.z) / dz;
    if (t > 0 && t < 1) cuts.push(t);
  }
  cuts.sort((a, b) => a - b);
  return cuts.slice(1).map((end, i) => {
    const start = cuts[i], mid = (start + end) * 0.5;
    return {
      tx: Math.floor((a.x + dx * mid - tileOrigin.x) / tileSize),
      tz: Math.floor((a.z + dz * mid - tileOrigin.z) / tileSize),
      points: [
        { x: a.x + dx * start, z: a.z + dz * start },
        { x: a.x + dx * end, z: a.z + dz * end },
      ],
    };
  });
}

for (const way of read.elements) {
  if (way.type !== 'way' || !way.geometry?.length) continue;
  const tags = way.tags ?? {};
  if (tags.natural === 'coastline' && way.geometry.length >= 2) {
    coastline.push(way.geometry.map((p) => local(p.lon, p.lat)));
  }
  const points = way.geometry.map((p) => local(p.lon, p.lat));
  if (tags.highway && points.length >= 2) {
    const k = classifyRoad[tags.highway] ?? 7;
    const name = tags.name ? String(tags.name).slice(0, 80) : '';
    if (name) names.add(name);
    const flags = (tags.surface && /^(dirt|ground|earth|sand|gravel|unpaved|mud)$/i.test(tags.surface) ? 0 : 1)
      | (/^(yes|1|true)$/i.test(tags.oneway ?? '') ? 2 : 0)
      | (/^-1$/i.test(tags.oneway ?? '') ? 8 : 0)
      | (/^(footway|pedestrian|cycleway|steps|path|bridleway)$/i.test(tags.highway) ? 0 : 4);
    if ((flags & 4) && k <= 5 && way.nodes?.length === points.length) {
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i], from = way.nodes[i - 1], to = way.nodes[i];
        if (!inside(a) || !inside(b) || from === to) continue;
        networkNodes.set(from, a);
        networkNodes.set(to, b);
        const mode = flags & 8 ? -1 : flags & 2 ? 1 : 0;
        const key = mode === -1 ? `${to}:${from}` : `${from}:${to}`;
        if (networkEdgeKeys.has(key)) continue;
        networkEdgeKeys.add(key);
        networkEdges.push([from, to, mode]);
      }
    }
    const localName = name || null;
    const paths = new Map();
    for (let i = 1; i < points.length; i++) {
      const clipped = clip(points[i - 1], points[i]);
      if (!clipped || Math.hypot(clipped[1].x - clipped[0].x, clipped[1].z - clipped[0].z) < 0.1) continue;
      for (const segment of splitAcrossTiles(clipped[0], clipped[1])) {
        const key = `${segment.tx}_${segment.tz}`, path = paths.get(key) ?? [];
        const a = segment.points[0], b = segment.points[1];
        const last = path[path.length - 1], end = last?.[last.length - 1];
        if (end && Math.hypot(end.x - a.x, end.z - a.z) < 0.2) last.push(b);
        else path.push([a, b]);
        paths.set(key, path);
      }
    }
    for (const [key, tilePaths] of paths) {
      const [tx, tz] = key.split('_').map(Number);
      for (const path of tilePaths) getTile(tx, tz).roads.push([
        k, flags, localName, Math.round(roadWidth[k] * 10),
        path.map((p) => [Math.round(p.x * 10), Math.round(p.z * 10)]),
      ]);
    }
  }

  if (tags.building && tags.building !== 'no' && way.geometry.length >= 4) {
    const source = way.geometry;
    if (source[0].lon !== source[source.length - 1].lon || source[0].lat !== source[source.length - 1].lat) continue;
    const polygon = source.map((p) => local(p.lon, p.lat));
    if (polygon.some((p) => !inside(p))) continue;
    const center = polygon.slice(0, -1).reduce((s, p) => ({ x: s.x + p.x, z: s.z + p.z }), { x: 0, z: 0 });
    center.x /= polygon.length - 1;
    center.z /= polygon.length - 1;
    const { tx, tz } = tileFor(center.x, center.z);
    const parsedHeight = Number.parseFloat(tags.height ?? '');
    const parsedLevels = Number.parseFloat(tags['building:levels'] ?? '');
    const height = Number.isFinite(parsedHeight) ? parsedHeight : Number.isFinite(parsedLevels) ? parsedLevels * 3 : 4 + (way.id % 4);
    const h = Math.max(2.5, Math.min(90, height));
    const footprint = polygon.slice(0, -1).map((p) => [Math.round(p.x * 10), Math.round(p.z * 10)]);
    if (footprint.length >= 3 && footprint.length <= 80) {
      getTile(tx, tz).buildings.push([Math.round(h * 10), tags.building === 'house' ? 0 : 1, footprint]);
    }
  }

  if ((tags.natural === 'water' || tags.water || tags.landuse === 'reservoir') && way.geometry.length >= 4) {
    const polygon = way.geometry.map((p) => local(p.lon, p.lat));
    if (polygon.some((p) => !inside(p))) continue;
    const center = polygon.reduce((s, p) => ({ x: s.x + p.x, z: s.z + p.z }), { x: 0, z: 0 });
    center.x /= polygon.length;
    center.z /= polygon.length;
    const { tx, tz } = tileFor(center.x, center.z);
    getTile(tx, tz).water.push(polygon.map((p) => [Math.round(p.x * 10), Math.round(p.z * 10)]));
  }
}

await mkdir(output, { recursive: true });
const tileKeys = [...tiles.keys()].sort((a, b) => {
  const [ax, az] = a.split('_').map(Number), [bx, bz] = b.split('_').map(Number);
  return ax - bx || az - bz;
});
const currentFiles = new Set(tileKeys.map((key) => `tile-${key}.json.gz`));
for (const file of await readdir(output)) {
  if (/^tile-\d+_-?\d+\.json\.gz$/.test(file) && !currentFiles.has(file)) await unlink(resolve(output, file));
}
for (const key of tileKeys) {
  const path = resolve(output, `tile-${key}.json.gz`);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, gzipSync(Buffer.from(JSON.stringify(tiles.get(key))), { level: 9 }));
}
const x0 = tileOrigin.x;
const z0 = tileOrigin.z;
const x1 = Math.ceil((bounds.east - origin.lon) * scaleX / tileSize) * tileSize;
const z1 = Math.ceil((bounds.north - origin.lat) * scaleZ / tileSize) * tileSize;
const maskStep = 50;
const maskNx = Math.ceil((x1 - x0) / maskStep), maskNz = Math.ceil((z1 - z0) / maskStep);
const coast = new Uint8Array(maskNx * maskNz);
for (const line of coastline) {
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], length = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(length / 10));
    for (let j = 0; j <= steps; j++) {
      const t = j / steps;
      const gx = Math.floor((a.x + (b.x - a.x) * t - x0) / maskStep);
      const gz = Math.floor((a.z + (b.z - a.z) * t - z0) / maskStep);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const xx = gx + dx, zz = gz + dz;
        if (xx >= 0 && xx < maskNx && zz >= 0 && zz < maskNz) coast[zz * maskNx + xx] = 1;
      }
    }
  }
}
const sea = new Uint8Array(maskNx * maskNz);
const queue = new Int32Array(maskNx * maskNz);
let head = 0, tail = 0;
const flood = (x, z) => {
  const i = z * maskNx + x;
  if (coast[i] || sea[i]) return;
  sea[i] = 1;
  queue[tail++] = i;
};
for (let z = 0; z < maskNz; z++) flood(0, z);
while (head < tail) {
  const i = queue[head++], x = i % maskNx, z = (i - x) / maskNx;
  if (x > 0) flood(x - 1, z);
  if (x + 1 < maskNx) flood(x + 1, z);
  if (z > 0) flood(x, z - 1);
  if (z + 1 < maskNz) flood(x, z + 1);
}
const land = Buffer.alloc(Math.ceil(maskNx * maskNz / 8));
for (let i = 0; i < land.length * 8; i++) if (i < sea.length && !sea[i]) land[i >> 3] |= 1 << (i & 7);
await writeFile(resolve(output, 'world.json'), JSON.stringify({
  version: 1,
  attribution: '© OpenStreetMap contributors',
  license: 'ODbL-1.0',
  source: 'https://www.openstreetmap.org/copyright',
  tileSize,
  tileOrigin: { x: x0, z: z0 },
  maskOrigin: { x: x0, z: z0 },
  origin: worldOrigin,
  box: { x0: worldOrigin.x + x0, x1: worldOrigin.x + x1, z0: worldOrigin.z + z0, z1: worldOrigin.z + z1 },
  localBox: { x0, x1, z0, z1 },
  landMask: land.toString('base64'),
  maskStep,
  maskSize: [maskNx, maskNz],
  tiles: tileKeys,
  networkFile: 'network.json.gz',
  roadNames: [...names].sort(),
  counts: [...tiles.values()].reduce((sum, tile) => ({
    roads: sum.roads + tile.roads.length,
    buildings: sum.buildings + tile.buildings.length,
    water: sum.water + tile.water.length,
  }), { roads: 0, buildings: 0, water: 0 }),
}));
const networkIds = new Map([...networkNodes.keys()].map((id, i) => [id, i]));
const network = {
  nodes: [...networkNodes.values()].map((p) => [Math.round(p.x * 10), Math.round(p.z * 10)]),
  edges: networkEdges.map(([from, to, mode]) => [networkIds.get(from), networkIds.get(to), mode]),
};
await writeFile(resolve(output, 'network.json.gz'), gzipSync(Buffer.from(JSON.stringify(network)), { level: 9 }));
console.log(`Dakar OSM: ${tiles.size} tiles, ${[...tiles.values()].reduce((n, t) => n + t.roads.length, 0)} road segments, ${[...tiles.values()].reduce((n, t) => n + t.buildings.length, 0)} buildings.`);
