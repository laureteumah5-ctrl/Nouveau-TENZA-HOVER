import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { AIRPORTS, inDakarAirfield, planeFare } from '../src/data/airports';
import { DKR, DKR_START, DAKAR_CREDITS, dakarLandAt, dakarRoadPoint, dakarRoute, insideDakar, setDakarLandMask, setDakarNetwork, type DakarManifest, type DakarNetworkData, type DakarTileData } from '../src/data/dakar';
import { dakarTemp, skyOver, WORLDS, worldAt } from '../src/data/worlds';
import { planRoute } from '../src/game/engine/RoutePlanner';
import * as THREE from 'three';
import { outfitDkr } from '../src/game/engine/NpcBrain';
import { DAKAR_ROAD_LAYERS, dakarRoadPositions } from '../src/game/world/DakarRoads';
import { dakarVehicle } from '../src/game/engine/DakarTraffic';
import { yaoundeCar } from '../src/game/engine/YaoundeCars';
import { YDE_CAR_DIMS } from '../src/game/engine/YaoundeFleet';

const manifest = JSON.parse(readFileSync('public/worlds/dakar/world.json', 'utf8')) as DakarManifest;
assert.equal(manifest.version, 1);
assert.equal(manifest.license, 'ODbL-1.0');
assert.ok(manifest.tiles.length > 1000);
assert.ok(manifest.counts.roads > 60000);
assert.ok(manifest.counts.buildings > 50000);
assert.ok(Math.abs(manifest.tileOrigin.x % manifest.tileSize) === 0);
assert.ok(Math.abs(manifest.tileOrigin.z % manifest.tileSize) === 0);
assert.deepEqual(manifest.maskOrigin, manifest.tileOrigin);
setDakarLandMask(manifest);

assert.ok(WORLDS.includes('dakar'));
assert.equal(worldAt(DKR_START.x, DKR_START.z), 'dakar');
assert.ok(insideDakar(DKR_START.x, DKR_START.z));
assert.ok(dakarLandAt(DKR_START.x, DKR_START.z), 'the Dakar arrival point must be on land');
assert.equal(AIRPORTS.dakar.world, 'dakar');
assert.ok(DAKAR_CREDITS.includes('OpenStreetMap') && DAKAR_CREDITS.includes('ODbL'));

const network = JSON.parse(gunzipSync(readFileSync('public/worlds/dakar/network.json.gz')).toString('utf8')) as DakarNetworkData;
assert.ok(network.nodes.length > 10000 && network.edges.length > 10000);
setDakarNetwork(network);
const [a, b, direction] = network.edges[0];
const from = direction === -1 ? b : a, to = direction === -1 ? a : b;
const worldPoint = (index: number) => ({ x: DKR.x + network.nodes[index][0] / 10, z: DKR.z + network.nodes[index][1] / 10 });
const fromPoint = worldPoint(from), toPoint = worldPoint(to);
const route = dakarRoute(fromPoint, toPoint);
assert.ok(route && route.length >= 2);
assert.deepEqual(route[0], fromPoint);
assert.deepEqual(route[route.length - 1], toPoint);
const planned = planRoute({ ...fromPoint, heading: 0 }, toPoint);
assert.ok(planned && planned.length > 0, 'the autopilot can route between connected Dakar roads');
const roamTarget = dakarRoadPoint(DKR_START, () => 0.5, 250, 1000);
assert.ok(roamTarget && Math.hypot(roamTarget.x - DKR_START.x, roamTarget.z - DKR_START.z) >= 250);
assert.ok(dakarRoute(DKR_START, roamTarget!), 'the autopilot can choose a nearby Dakar road route');

const firstRoadTile = manifest.tiles.find((key) => {
  const tile = JSON.parse(gunzipSync(readFileSync(`public/worlds/dakar/tile-${key}.json.gz`)).toString('utf8')) as DakarTileData;
  return tile.roads.length > 0;
});
assert.ok(firstRoadTile, 'generated OSM road tiles are present');
const tileKey = firstRoadTile!;
const data = JSON.parse(gunzipSync(readFileSync(`public/worlds/dakar/tile-${tileKey}.json.gz`)).toString('utf8')) as DakarTileData;
const [tx, tz] = tileKey.split('_').map(Number);
const minX = manifest.tileOrigin.x + tx * manifest.tileSize;
const minZ = manifest.tileOrigin.z + tz * manifest.tileSize;
const sample = data.roads[0][4][0];
assert.ok(sample[0] / 10 >= minX - 1 && sample[0] / 10 <= minX + manifest.tileSize + 1);
assert.ok(sample[1] / 10 >= minZ - 1 && sample[1] / 10 <= minZ + manifest.tileSize + 1);
assert.ok(data.buildings.length > 0 || manifest.counts.buildings > 0);

for (let day = 1; day <= 20; day++) for (let hour = 0; hour <= 24; hour += 3) {
  for (const weather of ['clear', 'rain', 'fog'] as const) {
    const temperature = dakarTemp(day, hour, weather);
    assert.ok(temperature >= 20 && temperature <= 30, `${day} ${hour} ${weather}: ${temperature}`);
    assert.ok(['clear', 'rain', 'fog'].includes(skyOver('dakar', weather)));
  }
}

assert.equal(planeFare('tenza', 'yaounde'), 850);
assert.equal(planeFare('yaounde', 'tenza'), 850);
assert.equal(planeFare('tenza', 'dakar'), 500);
assert.equal(planeFare('dakar', 'tenza'), 500);
assert.equal(planeFare('dakar', 'yaounde'), planeFare('yaounde', 'dakar'));
console.log('dakar: OSM, world bounds, climate and fares ok');

// its traffic: yellow taxis everywhere, horse carts outside the Plateau only
{
  const share = (k: number, paved: boolean, d: number, type: string) => {
    let n = 0;
    for (let i = 0; i < 4000; i++) if (dakarVehicle(k, paved, d, (i + 0.5) / 4000, (i * 0.618) % 1).type === type) n++;
    return n / 4000;
  };
  assert.ok(share(1, true, 500, 'dktaxi') > 0.3 && share(5, true, 5000, 'dktaxi') > 0.2);
  assert.equal(share(1, true, 500, 'charrette'), 0, 'no carts on the Plateau');
  assert.ok(share(5, false, 5000, 'charrette') > 0.18, 'the sand streets');
  assert.ok(share(1, true, 5000, 'carrapide') > 0.08 && share(1, true, 5000, 'ndiaga') > 0.08);
  for (const type of ['dktaxi', 'carrapide', 'ndiaga', 'charrette'] as const) {
    const car = yaoundeCar(type), size = new THREE.Box3().setFromBufferAttribute(car.trim.attributes.position as THREE.BufferAttribute).getSize(new THREE.Vector3());
    assert.ok(size.z < YDE_CAR_DIMS[type].l + 0.7 && size.x < YDE_CAR_DIMS[type].w + 0.8, `${type} ${size.x} ${size.z}`);
    for (const g of Object.values(car)) assert.ok(g.attributes.position.count > 0 && g.index);
  }
  console.log('ok - the traffic of Dakar and its vehicles');
}

// its people and its streets
{
  let robe = 0, wrap = 0, kufi = 0;
  for (let id = 0; id < 1000; id++) {
    const o = outfitDkr(id, 'walker');
    assert.deepEqual(o, outfitDkr(id, 'walker'));
    if (o.robe !== undefined) robe++;
    if (o.wrap !== undefined) { wrap++; assert.equal(o.body, 'f'); }
    if (o.kufi !== undefined) { kufi++; assert.equal(o.body, 'm'); }
    assert.equal(o.load, undefined);
  }
  assert.ok(robe > 300 && robe < 600 && wrap > 150 && kufi > 60, `${robe} ${wrap} ${kufi}`);
  const L = dakarRoadPositions({ roads: [[1, 1, 0, 90, [[0, 0], [500, 0]]], [6, 0, 0, 40, [[0, 100], [500, 100]]]] as never });
  for (const layer of DAKAR_ROAD_LAYERS) assert.ok(L[layer].length > 0 && L[layer].length % 9 === 0, layer);
  // (every triangle faces the sky)
  for (const p of Object.values(L)) for (let i = 0; i < p.length; i += 9) assert.ok((p[i + 5] - p[i + 2]) * (p[i + 6] - p[i]) - (p[i + 3] - p[i]) * (p[i + 8] - p[i + 2]) >= -1e-6);
  console.log('ok - the people and the streets of Dakar');
}
// (the airport is left clear: the doors can be reached from where one gets out)
{
  const a = AIRPORTS.dakar;
  assert.ok(inDakarAirfield(a.exit.x, a.exit.z) && inDakarAirfield(a.door.x, a.door.z) && inDakarAirfield(a.stand.x, a.stand.z));
  assert.ok(!inDakarAirfield(DKR_START.x, DKR_START.z));
  console.log('ok - the airport of Dakar is left clear');
}
