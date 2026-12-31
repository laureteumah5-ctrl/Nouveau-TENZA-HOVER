// 2D map rendering shared by the minimap and the big map. Everything is drawn
// as vectors from the same data as the 3D world (src/data/world.ts,
// stations.ts, curbChargers.ts, navigation.ts, signals.ts), so the map matches
// the city and stays sharp at every zoom level. Orientation: north (-z) up,
// east (+x) right. The city roads are illustrated like a road map: pavements
// and kerbs, main roads (central avenues, ring boulevard) highlighted, centre
// lines, and once zoomed in the hover lanes, lane markings, zebra crossings,
// live traffic lights and STOP signs; street names on the big map.
import { AIRPORTS } from '../../data/airports';
import { METRO_COLOR, METRO_STATIONS } from '../../data/metro';
import { SELF_WASH_MIDDLES } from '../../data/cityWash';
import { PLOW_DEPOT } from '../../data/plowDepot';
import { CITY_HOSPITAL } from '../../data/hospital';
import { POLICE_STATIONS } from '../../data/police';
import { RADARS } from '../../data/radars';
import { GAS_CANOPY, GAS_STATIONS, LOOP_GAS_STATIONS, gasLayout, gasToWorld, type GasStationDef } from '../../data/gasStations';
import {
  BLOCK_COORDS, BLOCK_INNER, BLOCK_SIZE, CITY_HALF, HOVER_LANE_CENTER, HW_HALF_WIDTH, ROAD_COORDS, ROAD_HALF, ROAD_WIDTH, TENZA_BOX,
  getDistrict, streetName,
} from '../../data/world';
import { CHARGING_STATIONS } from '../../data/stations';
import { CURB_CHARGERS, LOT_CHARGERS } from '../../data/curbChargers';
import { DISTRICT_CHARGERS } from '../../data/districtChargers';
import { BOARD_BAY, CAR_BAYS, CAR_BAY, TENZA_LOTS, WALKWAY_HALF, lotToWorld } from '../../data/parking';
import { STORE_BACK, STORE_FRONT, STORE_X, TENZA_STORES, TRACK, roundedLoop, toWorld, trackBlock } from '../../data/store';
import { tenzaLogoCanvas } from '../../utils/tenzaLogo';
import { YDE, YDE_BOX } from '../../data/yaounde';
import { DKR, DKR_BOX } from '../../data/dakar';
import { DKR_STORES, YDE_STORES } from '../../data/yaoundeStores';
import { ydePlaces } from '../../data/yaoundePlaces';
import { worldAt, type WorldId } from '../../data/worlds';
import { PLACE_STYLE } from '../../data/places';
import { drawDakar, drawYaounde } from './yaoundeMap';
import { getSignal, stopApproaches } from '../../game/world/signals';
import { HIGHWAY_LENGTH, getHighwayPointAtS } from '../../utils/navigation';
import {
  ACCESS_HALF, ACCESS_ROAD, EXIT_ROAD, HW_KM0, HW_LANE_DIVIDER, IC, OVERPASSES, REST, REST_AREAS, REST_ROADS, ROUNDABOUT, SLIP_ROADS, TUNNEL_PORTAL_S, TUNNEL_NORTH_S, HW_START, NORTH_ROAD, UT, UTURNS,
  hwPoint, restPoint,
  restKm,
} from '../../data/highway';
import { RES, RES_BOUNDS, RES_NAME, RES_ROUNDABOUT, RES_STREETS, RES_WALK, resWorld } from '../../data/residential';
import { BULB_R, ERABLES, ER_BOUNDS, ER_EDGES, ER_ROUNDABOUT, STREETS, erWorld } from '../../data/erables';
import { MT_BOX, MT_ELEV, MT_HALF, MT_LENGTH, MT_PLATEAU, MT_PTS, MT_SNOWLINE, MT_TOP, WASH_STATIONS, mountainTerrain, mtFrame } from '../../data/mountain';

type Box = { x0: number; x1: number; z0: number; z1: number };
/** Each world's box (TENZA City: the city, the highway, the districts, the mountain). */
const WORLD_BOX: Record<WorldId, Box> = {
  tenza: TENZA_BOX,
  yaounde: { x0: YDE.x + YDE_BOX.x0, x1: YDE.x + YDE_BOX.x1, z0: YDE.z + YDE_BOX.z0, z1: YDE.z + YDE_BOX.z1 },
  dakar: { x0: DKR.x + DKR_BOX.x0, x1: DKR.x + DKR_BOX.x1, z0: DKR.z + DKR_BOX.z0, z1: DKR.z + DKR_BOX.z1 },
};
/** The middle of a world, for the view of all of it. */
export const mapCenter = (w: WorldId = 'tenza') => ({ x: (WORLD_BOX[w].x0 + WORLD_BOX[w].x1) / 2, z: (WORLD_BOX[w].z0 + WORLD_BOX[w].z1) / 2 });
/** Smallest scale of the big map (pixels per metre): the whole world on a phone. */
export const MAP_MIN_PPM = 0.02;

const COLORS = {
  ground: '#050b16',
  grass: '#0b1d14',
  // City roads: streets, main roads (Avenue Centrale, Boulevard Tenza, the
  // Boulevard Périphérique round the city), pavements and kerbs
  street: '#465570',
  major: '#6b5a33',
  pavement: '#1b2536',
  kerb: 'rgba(148,163,184,0.55)',
  centreLine: 'rgba(250,204,21,0.8)',
  majorCentre: 'rgba(253,224,71,0.95)',
  laneLine: 'rgba(226,232,240,0.6)',
  hoverLane: 'rgba(56,189,248,0.3)',
  crossing: 'rgba(241,245,249,0.8)',
  avenue: 'rgba(56,189,248,0.35)',
  highway: '#16606f',
  highwayEdge: '#0b3b46',
  median: 'rgba(250,204,21,0.7)',
  label: '#e2e8f0',
  labelHalo: 'rgba(2,6,23,0.92)',
  streetLabel: '#e2e8f0',
  majorLabel: '#fde68a',
};

const SIGNAL_COLORS = { green: '#22c55e', yellow: '#facc15', red: '#ef4444', flash: '#f59e0b' } as const;

const DISTRICT_FILL: Record<string, [string, string]> = {
  // [block ground, building footprint]
  downtown: ['#1f2b40', '#2d3d58'],
  midtown: ['#1d2838', '#2a384f'],
  residential: ['#1e2b2b', '#2c3a3a'],
  park: ['#15603a', '#15603a'],
  plaza: ['#1c2f5c', '#1c2f5c'],
  store: ['#1b2a44', '#d9dde3'],
  track: ['#1f2937', '#334155'],
  parking: ['#1f2937', '#2b3038'],
  wash: ['#1e3a5f', '#1e3a5f'],
  depot: ['#3b2a1f', '#9a3412'],
  gas: ['#1f2937', '#374151'],
  police: ['#1e2c4f', '#dbe4f3'],
};
/** Wash stations on the map: the mountain's, and one drop per self-service site (its middle bay). */
/** A gas station's shop and its canopy (amber edge). */
function drawGasStation(ctx: CanvasRenderingContext2D, st: GasStationDef) {
  const { shop } = gasLayout(st);
  for (const r of [shop, GAS_CANOPY]) {
    const a = gasToWorld(st, r.x0, r.z0), b = gasToWorld(st, r.x1, r.z1);
    const x = Math.min(a.x, b.x), z = Math.min(a.z, b.z), w = Math.abs(b.x - a.x), h = Math.abs(b.z - a.z);
    ctx.fillStyle = r === shop ? '#0e7490' : '#e2e8f0';
    ctx.fillRect(x, z, w, h);
    if (r === shop) continue;
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1;
    ctx.strokeRect(x, z, w, h);
  }
}
const MAP_WASHES = [...WASH_STATIONS, ...SELF_WASH_MIDDLES];

/** The stores' logo, drawn once for the map icons. */
let storeIcon: HTMLCanvasElement | null = null;
function logoIcon(): HTMLCanvasElement | null {
  if (!storeIcon && typeof document !== 'undefined') storeIcon = tenzaLogoCanvas(128, { blur: 8 });
  return storeIcon;
}

/** Main roads of the city: the two central avenues and the ring road. */
const isMajorRoad = (c: number) => c === 0 || Math.abs(c) >= CITY_HALF;
const STOPS = stopApproaches();

/** Highway centre line from the north end of the A1 Nord to its end (cached, world units). */
let hwPoints: { x: number; z: number }[] | null = null;
function highwayPoints() {
  if (!hwPoints) {
    hwPoints = [];
    for (let s = HW_START; s < HIGHWAY_LENGTH; s += 15) hwPoints.push(getHighwayPointAtS(s, 0));
    hwPoints.push(getHighwayPointAtS(HIGHWAY_LENGTH, 0));
  }
  return hwPoints;
}

const hwLaneCache = new Map<number, { x: number; z: number }[]>();
function highwayLane(offset: number) {
  let pts = hwLaneCache.get(offset);
  if (!pts) {
    pts = [];
    for (let s = HW_START + 54; s < HIGHWAY_LENGTH - 200; s += 15) pts.push(getHighwayPointAtS(s, offset));
    hwLaneCache.set(offset, pts);
  }
  return pts;
}

function tracePath(ctx: CanvasRenderingContext2D, pts: { x: number; z: number }[], close: boolean) {
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.z) : ctx.lineTo(p.x, p.z)));
  if (close) ctx.closePath();
}

/** Line along road `c` (alongX: the road runs east-west) at lateral offset `off`, from a0 to a1. */
function roadLine(ctx: CanvasRenderingContext2D, alongX: boolean, c: number, off: number, a0: number, a1: number) {
  if (alongX) {
    ctx.moveTo(a0, c + off);
    ctx.lineTo(a1, c + off);
  } else {
    ctx.moveTo(c + off, a0);
    ctx.lineTo(c + off, a1);
  }
}

/**
 * Outside the city: the A1 (two carriageways, the central reservation), the
 * access road and the cloverleaf, the rest areas, the country roads crossing
 * over, the way down to Les Érables and its streets. Lines never get thinner
 * than a couple of pixels, so the highway still shows with the whole world in view.
 */
let reliefCache: { canvas: HTMLCanvasElement; x0: number; z0: number; w: number; h: number } | null = null;
/** The mountain's relief as a picture (once): green low down, rock, snow above the snow line, shaded from the north-west. */
function mountainRelief() {
  if (reliefCache) return reliefCache;
  const STEP = 60, M = 900;
  const x0 = MT_BOX.x0 - M, z0 = MT_BOX.z0 - M, x1 = MT_BOX.x1 + M, z1 = MT_BOX.z1 + M;
  const nx = Math.ceil((x1 - x0) / STEP), nz = Math.ceil((z1 - z0) / STEP);
  const H = new Float32Array((nx + 1) * (nz + 1));
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) H[j * (nx + 1) + i] = mountainTerrain(x0 + i * STEP, z0 + j * STEP);
  const c = document.createElement('canvas');
  c.width = nx;
  c.height = nz;
  const g = c.getContext('2d')!;
  const img = g.createImageData(nx, nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const h = H[j * (nx + 1) + i];
    const shade = Math.max(-1, Math.min(1, ((H[j * (nx + 1) + i + 1] - h) + (H[(j + 1) * (nx + 1) + i] - h)) / -40));
    let col: [number, number, number];
    if (h > MT_SNOWLINE) col = [228, 234, 242];
    else if (h > 600) col = [92, 104, 80];
    else if (h > 150) col = [40, 84, 46];
    else col = [24, 52, 32];
    const k = 1 + shade * 0.25;
    const a = h < 8 ? 0 : Math.min(255, 60 + h / 4);
    const o = (j * nx + i) * 4;
    img.data[o] = Math.min(255, col[0] * k);
    img.data[o + 1] = Math.min(255, col[1] * k);
    img.data[o + 2] = Math.min(255, col[2] * k);
    img.data[o + 3] = a;
  }
  g.putImageData(img, 0, 0);
  reliefCache = { canvas: c, x0, z0, w: nx * STEP, h: nz * STEP };
  return reliefCache;
}
void MT_TOP;

function drawOuterRoads(ctx: CanvasRenderingContext2D, cx: number, cz: number, r: number, ppm: number) {
  const px = 1 / ppm;
  const w = (m: number, minPx: number) => Math.max(m, minPx * px);
  const near = (x: number, z: number, half: number) => Math.abs(x - cx) < r + half && Math.abs(z - cz) < r + half;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'butt';
  const stroke = (pts: { x: number; z: number }[], width: number, color: string) => {
    tracePath(ctx, pts, false);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  };
  // Country roads over the highway (not driven)
  for (const o of OVERPASSES) stroke([hwPoint(o.s, -170), hwPoint(o.s, 170)], w(9, 1), 'rgba(100,116,139,0.55)');
  // Rest areas: their lawn, the lane through them, the car park and the kiosk
  for (let i = 0; i < REST_AREAS.length; i++) {
    const a = REST_AREAS[i], c = restPoint(a, 0, 50);
    if (!near(c.x, c.z, 340)) continue;
    const lawn: { x: number; z: number }[] = [];
    for (let t = -REST.reach; t <= REST.reach; t += 30) lawn.push(restPoint(a, t, 16));
    for (let t = REST.reach; t >= -REST.reach; t -= 30) lawn.push(restPoint(a, t, 16 + (REST.fence - 16) * Math.max(0, Math.min(1, (REST.reach + 40 - Math.abs(t)) / 110))));
    tracePath(ctx, lawn, true);
    ctx.fillStyle = 'rgba(34,84,48,0.9)';
    ctx.fill();
    stroke(REST_ROADS[i].pts, w(6.4, 1.2), COLORS.highway);
    const span = REST.bayFrom + REST.bayCount * REST.bayWidth;
    stroke([restPoint(a, -span, 50), restPoint(a, span, 50)], w(6, 1.5), COLORS.street);
    stroke([restPoint(a, -REST.kiosk.halfT, REST.kiosk.w), restPoint(a, REST.kiosk.halfT, REST.kiosk.w)], w(8, 2), '#b45309');
  }
  // The highway: edges, carriageways, central reservation
  const hw = highwayPoints();
  stroke(hw, w(HW_HALF_WIDTH * 2 + 2, 4), COLORS.highwayEdge);
  stroke(hw, w(HW_HALF_WIDTH * 2, 3), COLORS.highway);
  stroke(hw, Math.max(0.6, 1.2 * px), COLORS.median);
  if (ppm > 1.2) {
    ctx.setLineDash([4, 6]);
    for (const off of [HW_LANE_DIVIDER, -HW_LANE_DIVIDER]) stroke(highwayLane(off), Math.max(0.3, 0.8 * px), 'rgba(226,232,240,0.35)');
    ctx.setLineDash([]);
  }
  // The tunnel north of the interchange (dark over the road), and the road on from the A1 Nord to the Quartier des Cèdres
  {
    const pts: { x: number; z: number }[] = [];
    for (let s = TUNNEL_NORTH_S; s <= TUNNEL_PORTAL_S; s += 10) pts.push(hwPoint(s, 0));
    stroke(pts, w(HW_HALF_WIDTH * 2 + 6, 4.5), 'rgba(15,23,42,0.82)');
    stroke(NORTH_ROAD.pts, w(NORTH_ROAD.half * 2, 2.5), COLORS.highway);
  }
  // The U-turns at km 10 (one each way): their slip road and loop, then their bridge over the highway (on top) and the way down
  for (const u of UTURNS) {
    const c = hwPoint(u.s, 0);
    if (near(c.x, c.z, 700)) {
      for (const r of [u.out, u.back]) {
        stroke(r.pts, w(r.half * 2 + 2, 2.6), COLORS.highwayEdge);
        stroke(r.pts, w(r.half * 2, 1.6), COLORS.highway);
      }
    }
  }
  // The interchange: slip roads, the access road over the highway, the roundabout
  if (near(IC.x, IC.z, 450)) {
    for (const sr of SLIP_ROADS) stroke(sr.pts, w(sr.half * 2, 1.2), COLORS.highway);
    ctx.beginPath();
    ctx.arc(ROUNDABOUT.x, ROUNDABOUT.z, ROUNDABOUT.r, 0, Math.PI * 2);
    ctx.strokeStyle = COLORS.highway;
    ctx.lineWidth = w(ROUNDABOUT.half * 2, 1.2);
    ctx.stroke();
  }
  stroke(ACCESS_ROAD.pts, w(ACCESS_HALF * 2, 2.5), COLORS.major);
  stroke(EXIT_ROAD.pts, w(EXIT_ROAD.half * 2, 2.5), COLORS.highway);

  // The Mont Givré: its relief (shaded, white above the snow line), the road up it, the plateau
  if (near((MT_BOX.x0 + MT_BOX.x1) / 2, (MT_BOX.z0 + MT_BOX.z1) / 2, 4500)) {
    const relief = mountainRelief();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(relief.canvas, relief.x0, relief.z0, relief.w, relief.h);
    ctx.lineCap = 'round';
    for (const pass of [0, 1]) {
      // (the line in pieces: tarmac below the snow line, packed snow above)
      const step = ppm > 0.4 ? 2 : ppm > 0.08 ? 6 : 20;
      let run: { x: number; z: number }[] = [];
      let snowy = false;
      const flush = () => {
        if (run.length > 1) stroke(run, w(pass ? MT_HALF * 2 : MT_HALF * 2 + 4, pass ? 1.8 : 2.8), pass ? (snowy ? '#e2e8f0' : COLORS.major) : 'rgba(15,23,42,0.85)');
        run = run.slice(-1);
      };
      for (let i = 0; i < MT_PTS.length; i += step) {
        const p = MT_PTS[i];
        if (!near(p.x, p.z, 60)) {
          flush();
          run = [];
          continue;
        }
        const sn = MT_ELEV[i] > MT_SNOWLINE;
        if (sn !== snowy && run.length) {
          run.push(p);
          flush();
        }
        snowy = sn;
        run.push(p);
      }
      run.push(MT_PTS[MT_PTS.length - 1]);
      flush();
    }
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.arc(MT_PLATEAU.x, MT_PLATEAU.z, MT_PLATEAU.r, 0, Math.PI * 2);
    ctx.fillStyle = '#e2e8f0';
    ctx.fill();
    ctx.strokeStyle = 'rgba(15,23,42,0.6)';
    ctx.lineWidth = w(1, 1);
    ctx.stroke();
  }

  // The Quartier des Cèdres: its hedge, its streets, its roundabout
  if (near(RES.x, (RES_BOUNDS.z0 + RES_BOUNDS.z1) / 2 + RES.z, 3200)) {
    const o = resWorld(RES_BOUNDS.x0, RES_BOUNDS.z0), bw = RES_BOUNDS.x1 - RES_BOUNDS.x0, bh = RES_BOUNDS.z1 - RES_BOUNDS.z0;
    ctx.fillStyle = '#12301f';
    ctx.fillRect(o.x, o.z, bw, bh);
    ctx.strokeStyle = 'rgba(74,222,128,0.5)';
    ctx.lineWidth = w(1.5, 1);
    ctx.strokeRect(o.x, o.z, bw, bh);
    ctx.lineCap = 'square';
    for (const pass of [0, 1]) {
      for (const st of RES_STREETS) {
        const a = resWorld(st.a.x, st.a.z), b = resWorld(st.b.x, st.b.z);
        stroke([a, b], w(pass ? st.half * 2 : (st.half + RES_WALK) * 2, pass ? 1.6 : 2.4), pass ? (st.main ? COLORS.major : COLORS.street) : COLORS.pavement);
      }
    }
    ctx.lineCap = 'butt';
    const c = resWorld(RES_ROUNDABOUT.x, RES_ROUNDABOUT.z);
    ctx.beginPath();
    ctx.arc(c.x, c.z, RES_ROUNDABOUT.r + RES_ROUNDABOUT.half, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.major;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(c.x, c.z, RES_ROUNDABOUT.island, 0, Math.PI * 2);
    ctx.fillStyle = '#1f5132';
    ctx.fill();
  }

  /** The yards of the districts' gas stations. */
  const gasYards = (er: boolean) => {
    if (ppm < 0.12) return;
    for (const st of LOOP_GAS_STATIONS) {
      if ((st.id === 'GAS-ER') !== er || !near(st.x, st.z, 30)) continue;
      ctx.fillStyle = '#374151';
      ctx.fillRect(st.x - 17, st.z - 17, 34, 34);
      drawGasStation(ctx, st);
    }
  };
  gasYards(false);

  // Les Érables: its hedge, its streets, the roundabout, the turning circles
  if (!near(ERABLES.x, ERABLES.z, 460)) return;
  const o = erWorld(ER_BOUNDS.x0, ER_BOUNDS.z0);
  ctx.fillStyle = '#12301f';
  ctx.fillRect(o.x, o.z, ER_BOUNDS.x1 - ER_BOUNDS.x0, ER_BOUNDS.z1 - ER_BOUNDS.z0);
  ctx.strokeStyle = 'rgba(74,222,128,0.5)';
  ctx.lineWidth = w(1.5, 1);
  ctx.strokeRect(o.x, o.z, ER_BOUNDS.x1 - ER_BOUNDS.x0, ER_BOUNDS.z1 - ER_BOUNDS.z0);
  ctx.lineCap = 'round';
  for (const pass of [0, 1]) {
    for (const e of ER_EDGES) {
      const pts = e.pts.map((p) => erWorld(p.x, p.z));
      // (pavements first, the roadways on top)
      stroke(pts, w(pass ? e.half * 2 : e.half * 2 + 4, pass ? 1.6 : 2.4), pass ? (e.street === 'erables' ? COLORS.major : COLORS.street) : COLORS.pavement);
    }
    for (const st of STREETS) {
      if (!st.bulb) continue;
      const c = erWorld(st.b.x, st.b.z);
      ctx.beginPath();
      ctx.arc(c.x, c.z, BULB_R + (pass ? 0 : 2), 0, Math.PI * 2);
      ctx.fillStyle = pass ? COLORS.street : COLORS.pavement;
      ctx.fill();
    }
  }
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.arc(ERABLES.x, ERABLES.z, ER_ROUNDABOUT.r + ER_ROUNDABOUT.half, 0, Math.PI * 2);
  ctx.fillStyle = COLORS.street;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(ERABLES.x, ERABLES.z, ER_ROUNDABOUT.island, 0, Math.PI * 2);
  ctx.fillStyle = '#1f5132';
  ctx.fill();
  for (const hook of outerMapHooks) hook(ctx, ppm);
  gasYards(true);
}
/** More to draw in Les Érables (its houses and places: see data/erablesLots), added by the modules that have it. */
export const outerMapHooks: ((ctx: CanvasRenderingContext2D, ppm: number) => void)[] = [];

/** Static world (roads, blocks, highway), drawn in world units; `r` = visible radius. */
function drawWorld(ctx: CanvasRenderingContext2D, cx: number, cz: number, r: number, ppm: number, time: number | null) {
  const px = 1 / ppm;
  const visible = (x: number, z: number, half: number) => Math.abs(x - cx) < r + half && Math.abs(z - cz) < r + half;

  ctx.fillStyle = COLORS.grass;
  ctx.fillRect(TENZA_BOX.x0 - 150, TENZA_BOX.z0 - 150, TENZA_BOX.x1 - TENZA_BOX.x0 + 300, TENZA_BOX.z1 - TENZA_BOX.z0 + 300);
  drawOuterRoads(ctx, cx, cz, r, ppm);

  // City streets (asphalt), the main roads on top, then the blocks (the gaps are the streets)
  const ext = CITY_HALF + ROAD_HALF;
  ctx.fillStyle = COLORS.street;
  ctx.fillRect(-ext, -ext, ext * 2, ext * 2);
  ctx.fillStyle = COLORS.major;
  ctx.fillRect(-ROAD_HALF, -ext, ROAD_WIDTH, ext * 2);
  ctx.fillRect(-ext, -ROAD_HALF, ext * 2, ROAD_WIDTH);
  for (const sg of [-1, 1]) {
    ctx.fillRect(-ext, sg * CITY_HALF - ROAD_HALF, ext * 2, ROAD_WIDTH);
    ctx.fillRect(sg * CITY_HALF - ROAD_HALF, -ext, ROAD_WIDTH, ext * 2);
  }
  const detail = ppm > 0.55;
  for (const bx of BLOCK_COORDS) {
    for (const bz of BLOCK_COORDS) {
      if (!visible(bx, bz, 40)) continue;
      const d = getDistrict(bx, bz);
      const [ground, lot] = DISTRICT_FILL[d] || DISTRICT_FILL.downtown;
      // Pavement ring, then the block itself
      ctx.fillStyle = d === 'park' ? ground : COLORS.pavement;
      ctx.fillRect(bx - BLOCK_INNER / 2, bz - BLOCK_INNER / 2, BLOCK_INNER, BLOCK_INNER);
      if (d === 'park') {
        if (detail) {
          ctx.strokeStyle = 'rgba(187,247,208,0.25)';
          ctx.lineWidth = 1.2;
          ctx.strokeRect(bx - 12, bz - 12, 24, 24);
          ctx.beginPath();
          ctx.arc(bx, bz, 3.4, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else if (d === 'depot') {
        // the snowplow depot: its yard, the garage hall at the back
        ctx.fillStyle = ground;
        ctx.fillRect(bx - 17, bz - 17, 34, 34);
        ctx.fillStyle = lot;
        ctx.fillRect(bx - 15, bz - 17, 30, 12);
      } else if (d === 'police') {
        // a police station: its forecourt, the building at the back
        ctx.fillStyle = ground;
        ctx.fillRect(bx - 17, bz - 17, 34, 34);
        ctx.fillStyle = lot;
        ctx.fillRect(bx - 13, bz - 16, 26, 12);
      } else if (d === 'hospital') {
        // Hôpital TENZA: the white building at the back, a red cross on its roof
        ctx.fillStyle = lot;
        ctx.fillRect(bx - 17, bz - 17, 34, 34);
        ctx.fillStyle = '#f1f5f9';
        ctx.fillRect(bx - 16, bz - 17, 32, 18);
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(bx - 1.6, bz - 13, 3.2, 10);
        ctx.fillRect(bx - 5, bz - 9.6, 10, 3.2);
      } else if (d === 'airport') {
        ctx.fillStyle = ground;
        ctx.fillRect(bx - 17, bz - 17, 34, 34);
      } else if (d === 'gas') {
        // a gas station: its yard, the canopy (amber edge), the shop
        ctx.fillStyle = lot;
        ctx.fillRect(bx - 15, bz - 15, 30, 30);
        const st = GAS_STATIONS.find((q) => q.x === bx && q.z === bz);
        if (st) drawGasStation(ctx, st);
      } else if (d === 'store' || d === 'track') {
        // a TENZA Store (its pavilion, light paving) or its test track (the loop)
        ctx.fillStyle = lot;
        ctx.fillRect(bx - 14, bz - 14, 28, 28);
        if (d === 'store') {
          const st = TENZA_STORES.find((x) => x.x === bx && x.z === bz);
          if (st) {
            const a = toWorld(st, -STORE_X, STORE_BACK), b = toWorld(st, STORE_X, STORE_FRONT);
            ctx.fillStyle = '#0e7490';
            ctx.fillRect(Math.min(a.x, b.x), Math.min(a.z, b.z), Math.abs(b.x - a.x), Math.abs(b.z - a.z));
          }
        } else if (detail) {
          const st = TENZA_STORES.find((x) => { const t = trackBlock(x); return t.x === bx && t.z === bz; });
          if (st) {
            ctx.strokeStyle = 'rgba(34,211,238,0.85)';
            ctx.lineWidth = TRACK.width;
            ctx.beginPath();
            roundedLoop(TRACK.half, TRACK.corner, 6).forEach((p, i) => {
              const w = toWorld(st, p.x, p.z - 60);
              if (i) ctx.lineTo(w.x, w.z);
              else ctx.moveTo(w.x, w.z);
            });
            ctx.stroke();
          }
        }
      } else if (d === 'parking') {
        // a TENZA car park: asphalt, its car bays and the hoverboard bays (cyan), a P
        ctx.fillStyle = lot;
        ctx.fillRect(bx - 14, bz - 14, 28, 28);
        const pk = TENZA_LOTS.find((q) => q.x === bx && q.z === bz);
        if (pk && detail) {
          ctx.fillStyle = 'rgba(148,163,184,0.55)';
          for (const b of CAR_BAYS) {
            const c = lotToWorld(pk, b.x, b.z);
            const along = pk.dir % 2 === 1;
            const w = (along ? CAR_BAY.l : CAR_BAY.w) - 0.5, h = (along ? CAR_BAY.w : CAR_BAY.l) - 0.5;
            ctx.fillRect(c.x - w / 2, c.z - h / 2, w, h);
          }
          ctx.fillStyle = 'rgba(34,211,238,0.6)';
          for (const s of [-1, 1]) {
            const a = lotToWorld(pk, s * WALKWAY_HALF, BOARD_BAY.z - BOARD_BAY.l / 2), b = lotToWorld(pk, s * 13.8, BOARD_BAY.z + BOARD_BAY.l / 2);
            ctx.fillRect(Math.min(a.x, b.x), Math.min(a.z, b.z), Math.abs(b.x - a.x), Math.abs(b.z - a.z));
          }
        }
      } else {
        ctx.fillStyle = d === 'plaza' ? ground : lot;
        const half = d === 'plaza' ? 15.5 : 14;
        ctx.fillRect(bx - half, bz - half, half * 2, half * 2);
      }
      if (detail) {
        // Kerb line: crisp road edges
        ctx.strokeStyle = COLORS.kerb;
        ctx.lineWidth = Math.max(0.35, 0.9 * px);
        ctx.strokeRect(bx - BLOCK_INNER / 2, bz - BLOCK_INNER / 2, BLOCK_INNER, BLOCK_INNER);
      }
    }
  }

  // Road markings, by zoom level
  const visRoads = ROAD_COORDS.filter((rc) => Math.abs(rc - cx) < r + 20 || Math.abs(rc - cz) < r + 20);
  const a0 = -CITY_HALF - ROAD_HALF, a1 = CITY_HALF + ROAD_HALF;
  if (ppm > 0.55) {
    // Centre lines (double yellow on the main roads once zoomed in)
    for (const rc of visRoads) {
      const major = isMajorRoad(rc);
      ctx.strokeStyle = major ? COLORS.majorCentre : COLORS.centreLine;
      if (ppm > 1.6) {
        ctx.lineWidth = 0.3;
        ctx.beginPath();
        for (const along of [true, false]) {
          roadLine(ctx, along, rc, -0.4, a0, a1);
          roadLine(ctx, along, rc, 0.4, a0, a1);
        }
        ctx.stroke();
      } else {
        ctx.lineWidth = Math.max(0.5, (major ? 1.6 : 1) * px);
        ctx.beginPath();
        roadLine(ctx, true, rc, 0, a0, a1);
        roadLine(ctx, false, rc, 0, a0, a1);
        ctx.stroke();
      }
    }
  } else {
    // Whole city in view: the two central avenues lead to the highway exits
    ctx.strokeStyle = COLORS.avenue;
    ctx.lineWidth = Math.max(1, 2.5 * px);
    ctx.beginPath();
    ctx.moveTo(0, -CITY_HALF); ctx.lineTo(0, CITY_HALF);
    ctx.moveTo(-CITY_HALF, 0); ctx.lineTo(CITY_HALF, 0);
    ctx.stroke();
  }
  if (ppm > 1.6) {
    // Hover lanes, lane dividers and edge lines, drawn between the junctions
    for (const rc of visRoads) {
      for (const alongX of [true, false]) {
        if (Math.abs(rc - (alongX ? cz : cx)) > r + 20) continue;
        for (let j = ROAD_COORDS[0]; j < CITY_HALF; j += BLOCK_SIZE) {
          const s0 = j + ROAD_HALF, s1 = j + BLOCK_SIZE - ROAD_HALF;
          const mid = (s0 + s1) / 2;
          if (Math.abs(mid - (alongX ? cx : cz)) > r + 40) continue;
          ctx.strokeStyle = COLORS.hoverLane;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          roadLine(ctx, alongX, rc, -HOVER_LANE_CENTER, s0, s1);
          roadLine(ctx, alongX, rc, HOVER_LANE_CENTER, s0, s1);
          ctx.stroke();
          if (ppm > 2.4) {
            // Two-way hover lanes: dashed middle line
            ctx.strokeStyle = 'rgba(186,230,253,0.6)';
            ctx.lineWidth = 0.18;
            ctx.setLineDash([1.5, 1.5]);
            ctx.beginPath();
            roadLine(ctx, alongX, rc, -10.65, s0, s1);
            roadLine(ctx, alongX, rc, 10.65, s0, s1);
            ctx.stroke();
            ctx.setLineDash([]);
          }
          ctx.strokeStyle = COLORS.laneLine;
          ctx.lineWidth = 0.25;
          ctx.beginPath();
          roadLine(ctx, alongX, rc, -9.3, s0, s1);
          roadLine(ctx, alongX, rc, 9.3, s0, s1);
          ctx.stroke();
          ctx.setLineDash([3, 6]);
          ctx.beginPath();
          roadLine(ctx, alongX, rc, -4.8, s0 + 1.5, s1);
          roadLine(ctx, alongX, rc, 4.8, s0 + 1.5, s1);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }
    // Zebra crossings and stop lines at every junction approach
    ctx.strokeStyle = COLORS.crossing;
    for (const ix of visRoads) {
      if (Math.abs(ix - cx) > r + 20) continue;
      for (const iz of visRoads) {
        if (Math.abs(iz - cz) > r + 20) continue;
        ctx.lineWidth = 3;
        ctx.setLineDash([0.6, 0.6]);
        ctx.beginPath();
        for (const sg of [-1, 1]) {
          if (Math.abs(iz + sg * 14) < CITY_HALF) roadLine(ctx, true, iz + sg * 14, 0, ix - ROAD_HALF + 0.6, ix + ROAD_HALF - 0.6);
          if (Math.abs(ix + sg * 14) < CITY_HALF) roadLine(ctx, false, ix + sg * 14, 0, iz - ROAD_HALF + 0.6, iz + ROAD_HALF - 0.6);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    // Traffic lights (live colour, one light per approach at its stop line) and STOP signs
    if (time !== null) {
      const dot = Math.max(1.3, 2.6 * px);
      for (const ix of visRoads) {
        if (Math.abs(ix) >= CITY_HALF || Math.abs(ix - cx) > r + 20) continue;
        for (const iz of visRoads) {
          if (Math.abs(iz) >= CITY_HALF || Math.abs(iz - cz) > r + 20) continue;
          for (const [hx, hz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
            // Approach moving (hx, hz): stop line behind the junction, lane on its right
            const sx = ix - hx * 16.4 - hz * 5, sz = iz - hz * 16.4 + hx * 5;
            ctx.fillStyle = SIGNAL_COLORS[getSignal(ix, iz, hx === 0 ? 'ns' : 'ew', time)];
            ctx.beginPath();
            ctx.arc(sx, sz, dot, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
    for (const ap of STOPS) {
      if (!visible(ap.ix, ap.iz, 30)) continue;
      const fx = Math.sin(ap.heading), fz = Math.cos(ap.heading);
      drawStopSign(ctx, ap.ix - fx * 17.4 - fz * 5, ap.iz - fz * 17.4 + fx * 5, Math.max(2.2, 6 * px), ppm > 2.6);
    }
  } else if (ppm > 0.9) {
    // Mid zoom: STOP signs only
    for (const ap of STOPS) {
      if (ap.ramp || !visible(ap.ix, ap.iz, 30)) continue;
      const fx = Math.sin(ap.heading), fz = Math.cos(ap.heading);
      drawStopSign(ctx, ap.ix - fx * 17.4, ap.iz - fz * 17.4, 3 * px, false);
    }
  }
}

/** Red octagon (STOP sign), `rad` in world units. */
function drawStopSign(ctx: CanvasRenderingContext2D, x: number, z: number, rad: number, text: boolean) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = Math.PI / 8 + (i * Math.PI) / 4;
    const vx = x + Math.cos(a) * rad, vz = z + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(vx, vz);
    else ctx.lineTo(vx, vz);
  }
  ctx.closePath();
  ctx.fillStyle = '#dc2626';
  ctx.fill();
  ctx.strokeStyle = '#fef2f2';
  ctx.lineWidth = rad * 0.22;
  ctx.stroke();
  if (text) {
    ctx.save();
    ctx.translate(x, z);
    ctx.scale(rad / 10, rad / 10);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 6px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('STOP', 0, 0.4);
    ctx.restore();
  }
}

/**
 * Street names along the roads (big map): east-west names read left to right,
 * north-south names bottom to top, one label every 4 blocks, staggered.
 */
function drawStreetNames(ctx: CanvasRenderingContext2D, cx: number, cz: number, r: number, px: number, ppm: number) {
  // (big enough to read at a glance: 15 px, 17 px zoomed in)
  const size = ppm > 2.2 ? 17 : 15;
  for (const rc of ROAD_COORDS) {
    const k = Math.round(rc / BLOCK_SIZE);
    for (const alongX of [true, false]) {
      if (Math.abs(rc - (alongX ? cz : cx)) > r) continue;
      const name = streetName(alongX, rc);
      const major = isMajorRoad(rc);
      // Middle of a block span, every 4 spans (every 2 when zoomed in)
      const every = ppm > 2.2 ? 2 : 4;
      for (let j = -10; j < 10; j++) {
        if (((j + k + (alongX ? 0 : 2)) % every + every) % every !== 0) continue;
        const a = j * BLOCK_SIZE + BLOCK_SIZE / 2;
        if (Math.abs(a - (alongX ? cx : cz)) > r) continue;
        if (Math.abs(rc) >= CITY_HALF && Math.abs(a) < 80) continue; // the exit's name is there
        const x = alongX ? a : rc, z = alongX ? rc : a;
        ctx.save();
        ctx.translate(x, z);
        if (!alongX) ctx.rotate(-Math.PI / 2);
        ctx.scale(px, px);
        ctx.font = `${major ? 800 : 700} ${major ? size + 1 : size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 4.5;
        ctx.strokeStyle = COLORS.labelHalo;
        ctx.strokeText(name, 0, 0);
        ctx.fillStyle = major ? COLORS.majorLabel : COLORS.streetLabel;
        ctx.fillText(name, 0, 0);
        ctx.restore();
      }
    }
  }
}

function drawLabel(ctx: CanvasRenderingContext2D, text: string, x: number, z: number, px: number, rotate: number, size = 11, color = COLORS.label) {
  ctx.save();
  ctx.translate(x, z);
  ctx.rotate(-rotate);
  ctx.scale(px, px);
  ctx.font = `${size >= 13 ? 700 : 600} ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = size >= 13 ? 4.5 : 3;
  ctx.strokeStyle = COLORS.labelHalo;
  ctx.strokeText(text, 0, 0);
  ctx.fillStyle = color;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

export interface MapMarkers {
  player: { x: number; z: number; heading: number };
  board?: { x: number; z: number } | null;
  waypoint?: { x: number; z: number } | null;
  route?: { x: number; z: number }[];
  orbs?: { x: number; z: number }[];
  vehicles?: { x: number; z: number; police?: boolean }[];
  /** The police cars after me or another player (flashing blue and red stars; the ones on their beat: blue stars, with the vehicles). */
  police?: { x: number; z: number }[];
  npcs?: { x: number; z: number; color: string; name?: string }[];
  /** Other players of my game (multiplayer): arrow in their colour, name, ★ for friends. */
  players?: { x: number; z: number; heading: number; color: string; name: string; friend: boolean; stars?: number }[];
  stations?: boolean;
  /** The category chosen in NaviCity: its places on top, larger, their names once there is room. */
  pins?: { x: number; z: number; color: string; icon: string; name: string }[];
  pinKind?: string | null;
  /** TENZA Stores (default: shown), their logo. */
  stores?: boolean;
  /** Kerbside charging posts (default: shown). */
  curbChargers?: boolean;
  /** Place names (exits, rest areas, stations and streets when zoomed): big map only. */
  labels?: boolean;
  /** Game time (s): traffic lights drawn with their live colour when zoomed in. */
  time?: number;
}

/**
 * Draws the map centred on (cx, cz) with `ppmView` pixels per metre, optionally
 * rotated (radians) so the player's heading points up.
 */
/** A police car: a five-pointed star with a white edge, upright whatever way the map is turned (`r`: its points, map units). */
function star(ctx: CanvasRenderingContext2D, x: number, z: number, r: number, rotate: number, fill: string) {
  ctx.save();
  ctx.translate(x, z);
  ctx.rotate(-rotate);
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5, k = i % 2 ? r * 0.45 : r;
    ctx.lineTo(Math.sin(a) * k, -Math.cos(a) * k);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = r * 0.24;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.fill();
  ctx.restore();
}

export function drawMap(ctx: CanvasRenderingContext2D, w: number, h: number, cx: number, cz: number, ppmView: number, m: MapMarkers, rotate = 0) {
  ctx.save();
  ctx.fillStyle = COLORS.ground;
  ctx.fillRect(0, 0, w, h);
  ctx.translate(w / 2, h / 2);
  ctx.rotate(rotate);
  ctx.scale(ppmView, ppmView);
  ctx.translate(-cx, -cz);
  const px = 1 / ppmView; // one screen pixel in metres
  const r = Math.hypot(w, h) / 2 / ppmView;
  // (the open-data cities have their own streets; live players, cars and routes stay shared)
  const world = worldAt(cx, cz), yde = world === 'yaounde', dkr = world === 'dakar';
  if (yde) {
    drawYaounde(ctx, cx, cz, r, ppmView, Boolean(m.labels), (text, x, z, size, color, turn) => drawLabel(ctx, text, x, z, px, turn === undefined ? rotate : -turn, size, color));
  } else if (dkr) {
    drawDakar(ctx, cx, cz, r, ppmView, Boolean(m.labels), (text, x, z, size, color, turn) => drawLabel(ctx, text, x, z, px, turn === undefined ? rotate : -turn, size, color));
  } else drawWorld(ctx, cx, cz, r, ppmView, m.time ?? null);
  drawAirport(ctx, world, px);
  if (m.labels) {
    const a = AIRPORTS[world];
    if (ppmView > 0.12) drawLabel(ctx, `✈ ${a.name}`, a.terminal.x, a.terminal.z + 14 * px + 4, px, rotate, 11, '#7dd3fc');
  }
  if (m.labels && ppmView > 0.6 && world === 'tenza') drawStreetNames(ctx, cx, cz, r, px, ppmView);

  if (m.labels && world === 'tenza') {
    if (ppmView > 0.25) {
      drawLabel(ctx, 'Porte Est', CITY_HALF - 2, -18 * px, px, rotate, 11, '#7dd3fc');
      drawLabel(ctx, 'Échangeur A1', IC.x, IC.z - 60 - 10 * px, px, rotate, 11, '#7dd3fc');
    }
    if (ppmView > 0.05) {
      for (const u of UTURNS) {
        const p = hwPoint(u.s + u.dir * UT.R, u.dir * (UT.rampW + UT.R * 2 + 40));
        const to = u.to === 'city' ? 'Retour ville' : u.to === 'erables' ? 'Retour Les Érables' : 'Retour Cèdres';
        drawLabel(ctx, `↻ ${to} · ${u.s < 0 ? 'A1 Nord ' : ''}km ${Math.abs(u.km)}`, p.x, p.z, px, rotate, 10, '#7dd3fc');
      }
    }
    for (const a of REST_AREAS) {
      if (a.side < 0 || ppmView < 0.035) continue;
      const p = restPoint(a, 0, 120);
      drawLabel(ctx, `${a.name} · ${restKm(a)}`, p.x, p.z, px, rotate, 10, '#fbbf24');
    }
    for (const st of CHARGING_STATIONS) {
      if (st.type !== 'highway' && ppmView > 1.1 && m.pinKind !== 'charge') drawLabel(ctx, st.name.replace(/^Station /, ''), st.x, st.z + 12 * px + 6, px, rotate, 10, '#6ee7b7');
    }
    drawLabel(ctx, RES_NAME, RES.x, RES.z + RES_BOUNDS.z0 / 2, px, rotate, 12, '#86efac');
    if (ppmView > 0.35) {
      for (const st of RES_STREETS) {
        // (along its first stretch, near the boulevard: where one turns into it)
        const alongX = st.a.z === st.b.z;
        const p = resWorld(alongX ? (st.a.x < 0 ? -700 : 700) : st.a.x, alongX ? st.a.z : st.main ? -350 : -1250);
        if (alongX) {
          drawLabel(ctx, st.name, p.x, p.z - 8 * px, px, rotate, 12, 'rgba(241,245,249,0.95)');
          drawLabel(ctx, st.name, p.x - 2 * (p.x - RES.x), p.z - 8 * px, px, rotate, 12, 'rgba(241,245,249,0.95)');
        } else drawLabel(ctx, st.name, p.x + 10 * px, p.z, px, rotate, 12, 'rgba(241,245,249,0.95)');
      }
    }
    drawLabel(ctx, 'Les Érables', ERABLES.x, ERABLES.z - (ppmView > 0.5 ? 215 : 30 * px), px, rotate, 12, '#86efac');
    // The mountain road, the summit, the wash stations
    drawLabel(ctx, '▲ Mont Givré · 1 950 m', MT_PLATEAU.x, MT_PLATEAU.z - MT_PLATEAU.r - 14 * px, px, rotate, 12, '#f8fafc');
    if (ppmView < 0.6) {
      const v = mtFrame(1800);
      drawLabel(ctx, 'Route du Mont Givré · 55 km', v.x, v.z - 40 - 14 * px, px, rotate, 11, '#bae6fd');
    } else {
      for (const km of [5, 10, 15, 20, 25, 30, 35, 40, 45, 50]) {
        const f = mtFrame(km * 1000);
        if (Math.abs(f.x - cx) < r && Math.abs(f.z - cz) < r) drawLabel(ctx, `km ${km} · ${Math.round(f.y)} m`, f.x, f.z - 12 * px, px, rotate, 9, 'rgba(186,230,253,0.9)');
      }
    }
    // (the names of the services: once zoomed in a little; those of the category chosen are drawn with its pins)
    const names = (kind: string) => ppmView > 0.7 && m.pinKind !== kind;
    if (names('wash')) for (const wst of MAP_WASHES) drawLabel(ctx, wst.name, wst.x, wst.z + 14 * px + 4, px, rotate, 9, '#7dd3fc');
    if (names('visit')) drawLabel(ctx, `🚚 ${PLOW_DEPOT.name}`, PLOW_DEPOT.x, PLOW_DEPOT.z + 14 * px + 4, px, rotate, 9, '#fdba74');
    if (names('health')) drawLabel(ctx, `🏥 ${CITY_HOSPITAL.name}`, CITY_HOSPITAL.x, CITY_HOSPITAL.z + 14 * px + 4, px, rotate, 9, '#fca5a5');
    if (names('police')) for (const st of POLICE_STATIONS) drawLabel(ctx, `👮 ${st.name}`, st.x, st.z + 14 * px + 4, px, rotate, 9, '#93c5fd');
    if (names('gas')) for (const st of GAS_STATIONS) drawLabel(ctx, `⛽ ${st.name}`, st.x, st.z + 14 * px + 4, px, rotate, 9, '#fcd34d');
    void MT_LENGTH;
    if (ppmView > 0.6) {
      for (const st of STREETS) drawLabel(ctx, st.name, ERABLES.x + (st.a.x + st.b.x) / 2, ERABLES.z + (st.a.z + st.b.z) / 2 - 8 * px, px, rotate, 14, 'rgba(241,245,249,0.95)');
    }
    if (ppmView < 0.9) {
      drawLabel(ctx, 'Le Loop · Chicago', 0, 0 - 30, px, rotate, 12, 'rgba(226,232,240,0.75)');
      for (const km of [3, 8, 13]) {
        const p = hwPoint(HW_KM0 + km * 1000, -60 - 14 * px);
        drawLabel(ctx, 'A1', p.x, p.z, px, rotate, 11, 'rgba(186,230,253,0.95)');
      }
    }
  }

  /** A round badge of a place, always upright. */
  const badge = (p: { x: number; z: number }, color: string, icon: string, size = 0) => {
    if (Math.abs(p.x - cx) > r + 30 || Math.abs(p.z - cz) > r + 30) return;
    const sz = size || Math.max(7, Math.min(12, 9 * Math.sqrt(ppmView)));
    ctx.save();
    ctx.translate(p.x, p.z);
    ctx.rotate(-rotate);
    ctx.scale(px, px);
    ctx.fillStyle = color;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, sz, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = `${Math.round(sz * 1.2)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(icon, 0, 1);
    ctx.restore();
  };

  // The metro: an M at each station (its name on the big map)
  if (yde && ppmView > 0.12 && m.stations !== false) {
    for (const p of ydePlaces()) if (p.kind === 'police' || p.kind === 'gas' || (p.kind === 'health' && ppmView > 0.5)) badge(p.at ?? p, PLACE_STYLE[p.kind].color, PLACE_STYLE[p.kind].icon);
  }
  if (world === 'tenza' && ppmView > 0.25 && m.pinKind !== 'metro') {
    for (const st of METRO_STATIONS) {
      badge(st, `#${METRO_COLOR[st.zone].toString(16).padStart(6, '0')}`, 'M', 6);
      if (m.labels && ppmView > 0.7) drawLabel(ctx, st.name, st.x, st.z + 14 * px + 4, px, rotate, 9, '#93c5fd');
    }
  }

  if (m.route && m.route.length > 1) {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(m.player.x, m.player.z);
    for (const p of m.route) ctx.lineTo(p.x, p.z);
    if (m.labels) {
      // (the big map: a thick line with a white edge)
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 8 * px;
      ctx.stroke();
      ctx.strokeStyle = '#ec4899';
      ctx.lineWidth = 5 * px;
    } else {
      ctx.strokeStyle = '#f472b6';
      ctx.lineWidth = 3 * px;
      ctx.setLineDash([6 * px, 4 * px]);
    }
    ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.setLineDash([]);
  }
  if (m.vehicles) {
    ctx.fillStyle = 'rgba(226,232,240,0.75)';
    for (const v of m.vehicles) if (!v.police) ctx.fillRect(v.x - 2 * px, v.z - 2 * px, 4 * px, 4 * px);
    for (const v of m.vehicles) if (v.police) star(ctx, v.x, v.z, 5.6 * px, rotate, '#2563eb');
  }
  if (m.police?.length) {
    // (flashing blue and red)
    const lit = Math.floor(performance.now() / 260) % 2 ? '#3b82f6' : '#ef4444';
    for (const v of m.police) star(ctx, v.x, v.z, 7.5 * px, rotate, lit);
  }
  // Speed radars: a small yellow triangle
  if (world === 'tenza' && m.stations !== false && ppmView > 0.12) {
    const s = Math.max(2.6, Math.min(5, 4 * Math.sqrt(ppmView))) * px;
    ctx.strokeStyle = '#020617';
    ctx.lineWidth = px;
    ctx.fillStyle = '#facc15';
    for (const q of RADARS) {
      if (Math.abs(q.x - cx) > r + 10 || Math.abs(q.z - cz) > r + 10) continue;
      ctx.save();
      ctx.translate(q.x, q.z);
      ctx.rotate(-rotate);
      ctx.beginPath();
      ctx.moveTo(0, -s * 1.2);
      ctx.lineTo(s * 1.1, s * 0.8);
      ctx.lineTo(-s * 1.1, s * 0.8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }
  // The airport
  if (m.stations !== false && ppmView > 0.008) badge(AIRPORTS[world].terminal, '#0369a1', '✈️');
  // Police stations, gas stations: a round badge
  if (world === 'tenza' && m.stations !== false && ppmView > 0.02) {
    for (const st of POLICE_STATIONS) badge(st, '#1d4ed8', '👮');
    for (const st of GAS_STATIONS) badge(st, '#d97706', '⛽');
    badge(CITY_HOSPITAL, '#e11d48', '🏥');
  }
  if (m.orbs) {
    ctx.fillStyle = '#22d3ee';
    for (const o of m.orbs) {
      ctx.beginPath();
      ctx.arc(o.x, o.z, 3.2 * px, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (m.curbChargers !== false && ppmView > 0.35) {
    // Kerbside posts: small dots from afar, ⚡ badges once zoomed in
    const big = ppmView > 1.3;
    const s = (big ? 4 : 2.2) * px;
    for (const st of [...CURB_CHARGERS, ...LOT_CHARGERS, ...DISTRICT_CHARGERS]) {
      if (Math.abs(st.x - cx) > r + 10 || Math.abs(st.z - cz) > r + 10) continue;
      ctx.fillStyle = st.maxKw >= 150 ? '#34d399' : '#22d3ee';
      ctx.strokeStyle = '#020617';
      ctx.lineWidth = 1.2 * px;
      ctx.beginPath();
      ctx.arc(st.x, st.z, s, 0, Math.PI * 2);
      ctx.fill();
      if (big) {
        ctx.stroke();
        ctx.save();
        ctx.translate(st.x, st.z);
        ctx.rotate(-rotate);
        ctx.scale(px, px);
        ctx.fillStyle = '#020617';
        ctx.font = 'bold 7px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('⚡', 0, 0.5);
        ctx.restore();
      }
    }
  }
  // Wash stations: a blue drop
  if (m.stations !== false && ppmView > 0.02) for (const wst of MAP_WASHES) badge(wst, '#0ea5e9', '🚿');
  if (m.stations !== false) {
    for (const st of CHARGING_STATIONS) {
      ctx.fillStyle = st.type === 'highway' ? '#f59e0b' : '#10b981';
      ctx.strokeStyle = '#020617';
      ctx.lineWidth = 1.5 * px;
      const s = 5.5 * px;
      ctx.beginPath();
      ctx.rect(st.x - s, st.z - s, s * 2, s * 2);
      ctx.fill();
      ctx.stroke();
      ctx.save();
      ctx.translate(st.x, st.z);
      ctx.rotate(-rotate);
      ctx.scale(px, px);
      ctx.fillStyle = '#020617';
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('⚡', 0, 0.5);
      ctx.restore();
    }
  }
  if (m.stores !== false) {
    const icon = logoIcon();
    const w = (ppmView < 0.12 ? 12 : Math.max(22, Math.min(46, 30 * Math.sqrt(ppmView)))) * px, h = icon ? (w * icon.height) / icon.width : w;
    for (const st of [...TENZA_STORES, ...YDE_STORES, ...DKR_STORES]) {
      if (Math.abs(st.x - cx) > r + 30 || Math.abs(st.z - cz) > r + 30) continue;
      ctx.save();
      ctx.translate(st.x, st.z);
      ctx.rotate(-rotate);
      ctx.fillStyle = 'rgba(2,6,23,0.75)';
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(-w * 0.55, -h * 0.5, w * 1.1, h, 4 * px);
      else ctx.rect(-w * 0.55, -h * 0.5, w * 1.1, h);
      ctx.fill();
      if (icon) ctx.drawImage(icon, -w / 2, -h / 2, w, h);
      ctx.restore();
      if (m.labels && ppmView > 0.6 && m.pinKind !== 'store') drawLabel(ctx, st.name, st.x, st.z + h * 0.7 + 6 * px, px, rotate, 10, '#67e8f9');
    }
    // their car parks: a P
    if (ppmView > 0.3) {
      const sz = Math.max(7, Math.min(12, 9 * Math.sqrt(ppmView)));
      for (const lot of TENZA_LOTS) {
        if (Math.abs(lot.x - cx) > r + 30 || Math.abs(lot.z - cz) > r + 30) continue;
        ctx.save();
        ctx.translate(lot.x, lot.z);
        ctx.rotate(-rotate);
        ctx.scale(px, px);
        ctx.fillStyle = '#0b5cad';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') ctx.roundRect(-sz, -sz, sz * 2, sz * 2, 3);
        else ctx.rect(-sz, -sz, sz * 2, sz * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = `bold ${Math.round(sz * 1.5)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('P', 0, 1);
        ctx.restore();
      }
    }
  }
  if (m.pins?.length) {
    for (const p of m.pins) badge(p, p.color, p.icon, ppmView < 0.12 ? 9 : 13);
    // (the names: when few of them are in sight)
    const seen = m.pins.filter((p) => Math.abs(p.x - cx) < w * px * 0.5 && Math.abs(p.z - cz) < h * px * 0.5);
    if (ppmView > 0.25 && seen.length <= 14) for (const p of seen) drawLabel(ctx, p.name, p.x, p.z + 22 * px, px, rotate, 12, '#ffffff');
  }
  if (m.npcs) {
    for (const n of m.npcs) {
      ctx.fillStyle = n.color;
      ctx.strokeStyle = '#020617';
      ctx.lineWidth = 1.2 * px;
      ctx.beginPath();
      ctx.arc(n.x, n.z, 4 * px, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (m.labels && n.name && ppmView > 1.1) drawLabel(ctx, n.name, n.x, n.z - 11 * px, px, rotate, 10, n.color);
    }
  }
  if (m.players) {
    for (const pl of m.players) {
      if (pl.stars) {
        // wanted: a ring flashing blue and red
        ctx.strokeStyle = Math.floor(performance.now() / 260) % 2 ? '#ef4444' : '#3b82f6';
        ctx.lineWidth = 2 * px;
        ctx.beginPath();
        ctx.arc(pl.x, pl.z, 10 * px, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.save();
      ctx.translate(pl.x, pl.z);
      ctx.rotate(-pl.heading + Math.PI);
      ctx.fillStyle = pl.color;
      ctx.strokeStyle = pl.friend ? '#fde68a' : '#020617';
      ctx.lineWidth = (pl.friend ? 2 : 1.4) * px;
      ctx.beginPath();
      ctx.moveTo(0, -6 * px);
      ctx.lineTo(4.5 * px, 5 * px);
      ctx.lineTo(0, 2.5 * px);
      ctx.lineTo(-4.5 * px, 5 * px);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      drawLabel(ctx, `${pl.friend ? '★ ' : ''}${pl.name}${pl.stars ? ` 🚨${'★'.repeat(pl.stars)}` : ''}`, pl.x, pl.z - (pl.stars ? 14 : 11) * px, px, rotate, 10, pl.color);
    }
  }
  if (m.board) {
    ctx.strokeStyle = '#a78bfa';
    ctx.lineWidth = 2 * px;
    ctx.strokeRect(m.board.x - 4 * px, m.board.z - 4 * px, 8 * px, 8 * px);
  }
  if (m.waypoint) {
    ctx.fillStyle = '#f59e0b';
    ctx.strokeStyle = '#fff7ed';
    if (m.labels) {
      // (the big map: a map pin, its point on the place)
      ctx.save();
      ctx.translate(m.waypoint.x, m.waypoint.z);
      ctx.rotate(-rotate);
      ctx.scale(px, px);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -22, 11, Math.PI * 0.8, Math.PI * 0.2);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff7ed';
      ctx.beginPath();
      ctx.arc(0, -22, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      ctx.lineWidth = 1.5 * px;
      ctx.beginPath();
      ctx.arc(m.waypoint.x, m.waypoint.z, 6 * px, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  // Player arrow. Heading 0 faces +z, i.e. south (down on a north-up map).
  ctx.save();
  ctx.translate(m.player.x, m.player.z);
  ctx.rotate(-m.player.heading);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#0891b2';
  ctx.lineWidth = 2 * px;
  ctx.beginPath();
  ctx.moveTo(0, 9 * px);
  ctx.lineTo(6 * px, -6 * px);
  ctx.lineTo(0, -2.5 * px);
  ctx.lineTo(-6 * px, -6 * px);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  ctx.restore();

  if (dkr) {
    ctx.save();
    ctx.font = '10px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = 'rgba(248,250,252,0.8)';
    ctx.fillText('© OpenStreetMap contributors · ODbL', w - 8, h - 8);
    ctx.restore();
  }

  if (m.labels && rotate === 0) {
    // Compass letters on the frame
    ctx.save();
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(226,232,240,0.8)';
    ctx.fillText('N', w / 2, 14);
    ctx.fillText('S', w / 2, h - 14);
    ctx.fillText('E', w - 14, h / 2);
    ctx.fillText('O', 14, h / 2);
    ctx.restore();
  }
}

/** Pixels per metre that fit a whole world in a w×h view centred on its middle (mapCenter). */
export function fitWorldPpm(w: number, h: number, world: WorldId = 'tenza'): number {
  const b = WORLD_BOX[world];
  return Math.max(MAP_MIN_PPM, Math.min((w - 24) / (b.x1 - b.x0 + 300), (h - 24) / (b.z1 - b.z0 + 300)));
}
/** Pixels per metre that fit the city alone (centred on its middle). */
export function fitCityPpm(w: number, h: number): number {
  return Math.max(0.2, (Math.min(w, h) - 24) / ((CITY_HALF + 60) * 2));
}

/** Screen (canvas) coordinates → world coordinates (inverse of drawMap). */
export function screenToWorld(sx: number, sy: number, w: number, h: number, cx: number, cz: number, ppmView: number, rotate = 0): { x: number; z: number } {
  const dx = (sx - w / 2) / ppmView;
  const dy = (sy - h / 2) / ppmView;
  const c = Math.cos(-rotate), s = Math.sin(-rotate);
  return { x: cx + dx * c - dy * s, z: cz + dx * s + dy * c };
}

/** An airport: its apron, its taxiways, its runway and the terminal. */
function drawAirport(ctx: CanvasRenderingContext2D, w: WorldId, px: number) {
  const a = AIRPORTS[w], r = a.runway, T = a.terminal;
  ctx.save();
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  ctx.fillStyle = '#4b5563';
  ctx.beginPath();
  a.apron.forEach((p, i) => (i ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z)));
  ctx.fill();
  ctx.strokeStyle = '#4b5563';
  for (const t of a.taxi) {
    ctx.lineWidth = Math.max(t.half * 2, 1.5 * px);
    ctx.beginPath();
    t.p.forEach((p, i) => (i ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z)));
    ctx.stroke();
  }
  const line = (width: number, color: string, dash: number[] = []) => {
    ctx.setLineDash(dash);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(r.ax, r.az);
    ctx.lineTo(r.bx, r.bz);
    ctx.stroke();
  };
  line(Math.max(r.half * 2, 4 * px), '#374151');
  line(Math.max(1.6, px), '#e5e7eb', [32, 28]);
  ctx.setLineDash([]);
  ctx.translate(T.x, T.z);
  ctx.rotate(-T.heading);
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(-T.w / 2, -T.d / 2, T.w, T.d);
  ctx.restore();
}
