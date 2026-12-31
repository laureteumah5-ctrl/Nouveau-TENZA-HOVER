import * as THREE from 'three';
import { DKR, dakarLandAt, insideDakar, setDakarLandMask, setDakarNetwork, type DakarManifest, type DakarNetworkData, type DakarRoadSegment, type DakarTileData } from '../../data/dakar';
import type { ColliderGroup, CollisionWorld } from '../engine/CollisionSystem';
import { houseDetails, houseMaterials, houseShells, layered } from './DakarHouses';

const DIR = 'worlds/dakar/';
const TILE = 500;
const MASK_STEP = 50;

interface Tile {
  key: string;
  tx: number;
  tz: number;
  group: THREE.Group;
  collision: ColliderGroup | null;
  data: DakarTileData | null;
  ready: boolean;
  /** Balconies, tanks, dishes: built when the tile is close, thrown away when it is not. */
  details: THREE.InstancedMesh[] | null;
}

/** How close (m) a tile must be for its details. */
const DETAIL_REACH = 260;

function pushTriangle(out: number[], a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) {
  out.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
}

function geometry(positions: number[]): THREE.BufferGeometry | null {
  if (!positions.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

function surfaceTile(manifest: DakarManifest, tx: number, tz: number) {
  const land: number[] = [], sea: number[] = [];
  const x0 = manifest.tileOrigin.x + tx * TILE, z0 = manifest.tileOrigin.z + tz * TILE;
  const nx = Math.ceil(TILE / MASK_STEP), nz = Math.ceil(TILE / MASK_STEP);
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    const x = x0 + ix * MASK_STEP, z = z0 + iz * MASK_STEP;
    const centerLand = dakarLandAt(DKR.x + x + MASK_STEP * 0.5, DKR.z + z + MASK_STEP * 0.5);
    const out = centerLand ? land : sea, y = centerLand ? 0 : -20;
    const a = new THREE.Vector3(x, y, z), b = new THREE.Vector3(x + MASK_STEP, y, z);
    const c = new THREE.Vector3(x + MASK_STEP, y, z + MASK_STEP), d = new THREE.Vector3(x, y, z + MASK_STEP);
    pushTriangle(out, a, d, b);
    pushTriangle(out, b, d, c);
  }
  return { land: geometry(land), sea: geometry(sea) };
}

function roadGeometry(data: DakarTileData, paved: boolean): THREE.BufferGeometry | null {
  const out: number[] = [];
  for (const [, flags, , width, points] of data.roads) {
    if (Boolean(flags & 1) !== paved) continue;
    const half = width / 20;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i], dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
      if (length < 1) continue;
      const ox = -dz / length * half, oz = dx / length * half;
      const v0 = new THREE.Vector3(a[0] / 10 + ox, 0.08, a[1] / 10 + oz);
      const v1 = new THREE.Vector3(a[0] / 10 - ox, 0.08, a[1] / 10 - oz);
      const v2 = new THREE.Vector3(b[0] / 10 + ox, 0.08, b[1] / 10 + oz);
      const v3 = new THREE.Vector3(b[0] / 10 - ox, 0.08, b[1] / 10 - oz);
      pushTriangle(out, v0, v2, v1);
      pushTriangle(out, v2, v3, v1);
    }
  }
  return geometry(out);
}

/** A .json.gz file: some servers send it with Content-Encoding (already unpacked by the browser), others as it is. */
async function gzipJson<T>(response: Response): Promise<T> {
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return JSON.parse(new TextDecoder().decode(bytes)) as T;
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot decompress the Dakar map.');
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return JSON.parse(await new Response(stream).text()) as T;
}

export class Dakar {
  readonly group = new THREE.Group();
  state: 'off' | 'loading' | 'ready' | 'error' = 'off';
  private manifest: DakarManifest | null = null;
  private known = new Set<string>();
  private tiles = new Map<string, Tile>();
  private pending = new Set<string>();
  private loading: Promise<void> | null = null;
  private mats = {
    land: layered(new THREE.MeshStandardMaterial({ color: 0xc3ad87, roughness: 1 }), false),
    sea: new THREE.MeshStandardMaterial({ color: 0x145f83, roughness: 0.45, metalness: 0.05 }),
    paved: new THREE.MeshStandardMaterial({ color: 0x383a3a, roughness: 0.96 }),
    dirt: new THREE.MeshStandardMaterial({ color: 0x957a5d, roughness: 1 }),
    houses: houseMaterials(),
  };
  private maxTiles = 2;
  private shadows: boolean;

  constructor(scene: THREE.Scene, private collisions: CollisionWorld, opts: { shadows: boolean }) {
    this.group.name = 'dakar';
    this.group.visible = false;
    this.group.position.set(DKR.x, 0, DKR.z);
    this.shadows = opts.shadows;
    scene.add(this.group);
  }

  load(): Promise<void> {
    if (this.state === 'ready') return Promise.resolve();
    if (this.loading) return this.loading;
    this.state = 'loading';
    this.loading = (async () => {
      try {
        const response = await fetch(`${DIR}world.json`);
        if (!response.ok || (response.headers.get('content-type') ?? '').includes('text/html')) {
          throw new Error(`world.json: ${response.status || 'invalid response'}`);
        }
        const manifest = await response.json() as DakarManifest;
        if (manifest.version !== 1 || manifest.license !== 'ODbL-1.0' || manifest.tileSize !== TILE
          || manifest.origin.x !== DKR.x || manifest.origin.z !== DKR.z || !manifest.landMask || !manifest.networkFile) {
          throw new Error('Dakar map manifest is invalid or incompatible.');
        }
        const responseNetwork = await fetch(`${DIR}${manifest.networkFile}`);
        if (!responseNetwork.ok || (responseNetwork.headers.get('content-type') ?? '').includes('text/html')) {
          throw new Error(`${manifest.networkFile}: ${responseNetwork.status || 'invalid response'}`);
        }
        const network = await gzipJson<DakarNetworkData>(responseNetwork);
        if (!Array.isArray(network.nodes) || !Array.isArray(network.edges) || !network.nodes.length) {
          throw new Error('Dakar road network data is invalid.');
        }
        setDakarNetwork(network);
        this.manifest = manifest;
        this.known = new Set(manifest.tiles);
        setDakarLandMask(manifest);
        this.state = 'ready';
      } catch (error) {
        console.error('[Dakar]', error);
        this.state = 'error';
        this.loading = null;
        throw error;
      }
    })();
    return this.loading;
  }

  setQuality(_mode: string, shadows: boolean) {
    this.shadows = shadows;
    for (const tile of this.tiles.values()) for (const child of tile.group.children) {
      if (child instanceof THREE.Mesh) {
        child.castShadow = shadows;
        child.receiveShadow = shadows;
      }
    }
  }

  ready(x: number, z: number): boolean {
    if (this.state !== 'ready' || !insideDakar(x, z)) return false;
    const key = this.tileKey(x, z);
    return !this.known.has(key) || this.tiles.get(key)?.ready === true;
  }

  private tileKey(x: number, z: number): string {
    const m = this.manifest!;
    const tx = Math.floor((x - m.origin.x - m.tileOrigin.x) / TILE);
    const tz = Math.floor((z - m.origin.z - m.tileOrigin.z) / TILE);
    return `${tx}_${tz}`;
  }

  private makeTile(tx: number, tz: number): Tile {
    const key = `${tx}_${tz}`, group = new THREE.Group();
    group.name = `dakar:${key}`;
    const tile: Tile = { key, tx, tz, group, collision: null, data: null, ready: !this.known.has(key), details: null };
    const surfaces = surfaceTile(this.manifest!, tx, tz);
    if (surfaces.land) {
      const mesh = new THREE.Mesh(surfaces.land, this.mats.land);
      mesh.receiveShadow = this.shadows;
      group.add(mesh);
    }
    if (surfaces.sea) group.add(new THREE.Mesh(surfaces.sea, this.mats.sea));
    this.group.add(group);
    this.tiles.set(key, tile);
    return tile;
  }

  private async readTile(key: string): Promise<DakarTileData> {
    const response = await fetch(`${DIR}tile-${key}.json.gz`);
    if (!response.ok || (response.headers.get('content-type') ?? '').includes('text/html')) {
      throw new Error(`tile-${key}.json.gz: ${response.status || 'invalid response'}`);
    }
    return gzipJson<DakarTileData>(response);
  }

  private addTileData(tile: Tile, data: DakarTileData) {
    tile.data = data;
    const roads = roadGeometry(data, true), dirt = roadGeometry(data, false);
    for (const [g, material] of [[roads, this.mats.paved], [dirt, this.mats.dirt]] as const) {
      if (!g) continue;
      const mesh = new THREE.Mesh(g, material);
      mesh.receiveShadow = this.shadows;
      tile.group.add(mesh);
    }
    for (const mesh of houseShells(data, this.mats.houses)) {
      mesh.castShadow = mesh.receiveShadow = this.shadows;
      tile.group.add(mesh);
    }
    tile.collision = this.collisions.addGroup(() => {
      for (const [height, , raw] of data.buildings) {
        if (raw.length < 3) continue;
        const points = new Float64Array(raw.length * 2);
        raw.forEach(([x, z], i) => {
          points[i * 2] = DKR.x + x / 10;
          points[i * 2 + 1] = DKR.z + z / 10;
        });
        this.collisions.addPolygon(points, height / 10, 'building');
      }
    });
    tile.ready = true;
  }

  private drop(tile: Tile) {
    this.tiles.delete(tile.key);
    this.group.remove(tile.group);
    tile.collision && this.collisions.removeGroup(tile.collision);
    tile.group.traverse((object) => {
      // (the details share their shapes between tiles)
      if (object instanceof THREE.InstancedMesh) object.dispose();
      else if (object instanceof THREE.Mesh) object.geometry.dispose();
    });
  }

  update(x: number, z: number, far: number) {
    const manifest = this.manifest;
    const near = insideDakar(x, z, 400);
    this.group.visible = near && this.state === 'ready';
    if (!manifest || !near || this.state !== 'ready') {
      if (!near && this.tiles.size) {
        for (const tile of this.tiles.values()) this.drop(tile);
        this.tiles.clear();
        this.pending.clear();
      }
      return;
    }
    const reach = Math.min(1100, Math.max(300, far));
    const cx = Math.floor((x - manifest.origin.x - manifest.tileOrigin.x) / TILE);
    const cz = Math.floor((z - manifest.origin.z - manifest.tileOrigin.z) / TILE);
    const radius = Math.ceil(reach / TILE) + 1;
    let requests = this.maxTiles;
    for (let tx = Math.max(0, cx - radius); tx < cx + radius; tx++) {
      for (let tz = Math.max(0, cz - radius); tz < cz + radius; tz++) {
        if (manifest.tileOrigin.x + tx * TILE > manifest.localBox.x1 || manifest.tileOrigin.z + tz * TILE > manifest.localBox.z1) continue;
        const key = `${tx}_${tz}`;
        const x0 = manifest.origin.x + manifest.tileOrigin.x + tx * TILE;
        const z0 = manifest.origin.z + manifest.tileOrigin.z + tz * TILE;
        const distance = Math.hypot(Math.max(x0 - x, 0, x - x0 - TILE), Math.max(z0 - z, 0, z - z0 - TILE));
        if (distance > reach) continue;
        let tile = this.tiles.get(key);
        if (!tile) tile = this.makeTile(tx, tz);
        if (!this.known.has(key) || tile.ready || this.pending.has(key) || requests <= 0) continue;
        this.pending.add(key);
        requests--;
        void this.readTile(key).then((data) => this.addTileData(tile!, data)).catch((error) => {
          console.error('[Dakar tile]', error);
          setTimeout(() => this.pending.delete(key), 5000);
        }).finally(() => this.pending.delete(key));
      }
    }
    for (const tile of this.tiles.values()) {
      const x0 = manifest.origin.x + manifest.tileOrigin.x + tile.tx * TILE;
      const z0 = manifest.origin.z + manifest.tileOrigin.z + tile.tz * TILE;
      const distance = Math.hypot(Math.max(x0 - x, 0, x - x0 - TILE), Math.max(z0 - z, 0, z - z0 - TILE));
      if (distance > reach + TILE) this.drop(tile);
      else this.detail(tile, distance);
    }
  }

  private detail(tile: Tile, distance: number) {
    if (!tile.details && tile.data && distance < DETAIL_REACH) {
      tile.details = houseDetails(tile.data, this.mats.houses);
      for (const mesh of tile.details) {
        mesh.castShadow = mesh.receiveShadow = this.shadows;
        tile.group.add(mesh);
      }
    } else if (tile.details && distance > DETAIL_REACH + 80) {
      for (const mesh of tile.details) {
        tile.group.remove(mesh);
        mesh.dispose();
      }
      tile.details = null;
    }
  }

  footprints(tx: number, tz: number): Float64Array[] | null {
    const data = this.tiles.get(`${tx}_${tz}`)?.data;
    if (!data) return null;
    return data.buildings.map(([, , points]) => {
      const out = new Float64Array(points.length * 2);
      points.forEach(([x, z], i) => {
        out[i * 2] = DKR.x + x / 10;
        out[i * 2 + 1] = DKR.z + z / 10;
      });
      return out;
    });
  }

  tileData(tx: number, tz: number): DakarTileData | null {
    return this.tiles.get(`${tx}_${tz}`)?.data ?? null;
  }

  roadsNear(x: number, z: number, reach: number): DakarRoadSegment[] {
    const out: DakarRoadSegment[] = [];
    const manifest = this.manifest;
    if (!manifest) return out;
    for (const tile of this.tiles.values()) {
      const x0 = manifest.origin.x + manifest.tileOrigin.x + tile.tx * TILE;
      const z0 = manifest.origin.z + manifest.tileOrigin.z + tile.tz * TILE;
      if (Math.hypot(Math.max(x0 - x, 0, x - x0 - TILE), Math.max(z0 - z, 0, z - z0 - TILE)) > reach) continue;
      for (const [kind, flags, , width, points] of tile.data?.roads ?? []) {
        const worldPoints = points.map(([px, pz]) => ({ x: DKR.x + px / 10, z: DKR.z + pz / 10 }));
        const mx = worldPoints.reduce((sum, p) => sum + p.x, 0) / worldPoints.length;
        const mz = worldPoints.reduce((sum, p) => sum + p.z, 0) / worldPoints.length;
        const radius = worldPoints.reduce((max, p) => Math.max(max, Math.hypot(p.x - mx, p.z - mz)), 0);
        if (Math.hypot(mx - x, mz - z) <= reach + radius) out.push({ kind, flags, width: width / 10, points: worldPoints });
      }
    }
    return out;
  }

  stats() {
    let buildings = 0, roads = 0;
    for (const tile of this.tiles.values()) {
      buildings += tile.data?.buildings.length ?? 0;
      roads += tile.data?.roads.length ?? 0;
    }
    return { state: this.state, tiles: this.tiles.size, buildings, roads, busy: this.pending.size > 0 };
  }
}
