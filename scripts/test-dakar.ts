import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { AIRPORTS, planeFare } from '../src/data/airports';
import { DKR, DKR_START, DAKAR_CREDITS, dakarLandAt, dakarRoadPoint, dakarRoute, insideDakar, setDakarLandMask, setDakarNetwork, type DakarManifest, type DakarNetworkData, type DakarTileData } from '../src/data/dakar';
import { dakarTemp, skyOver, WORLDS, worldAt } from '../src/data/worlds';
import { planRoute } from '../src/game/engine/RoutePlanner';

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
