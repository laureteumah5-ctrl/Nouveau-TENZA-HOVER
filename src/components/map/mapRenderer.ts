// 2D map rendering shared by the minimap and the big map. Everything is drawn
// as vectors from the same data as the 3D world (src/data/world.ts,
// stations.ts, navigation.ts), so the map matches the city and stays sharp at
// every zoom level. Orientation: north (-z) up, east (+x) right.
import {
  BLOCK_COORDS, BLOCK_INNER, CITY_HALF, HOVER_LANE_CENTER, HW_HALF_WIDTH, ROAD_COORDS, ROAD_HALF, ROAD_WIDTH, WORLD_LIMIT,
  getDistrict,
} from '../../data/world';
import { CHARGING_STATIONS } from '../../data/stations';
import { HIGHWAY_LOOP_LENGTH, HIGHWAY_RAMPS, getHighwayPointAtS } from '../../utils/navigation';

export const MAP_EXTENT = WORLD_LIMIT + 20; // metres from centre to edge of the map

const COLORS = {
  ground: '#050b16',
  grass: '#0b1d14',
  asphalt: '#3a4557',
  centreLine: 'rgba(250,204,21,0.55)',
  hoverLane: 'rgba(56,189,248,0.22)',
  avenue: 'rgba(56,189,248,0.35)',
  highway: '#16606f',
  highwayEdge: '#0b3b46',
  median: 'rgba(250,204,21,0.7)',
  label: '#e2e8f0',
  labelHalo: 'rgba(2,6,23,0.85)',
};

const DISTRICT_FILL: Record<string, [string, string]> = {
  // [block ground, building footprint]
  downtown: ['#1f2b40', '#2d3d58'],
  midtown: ['#1d2838', '#2a384f'],
  residential: ['#1e2b2b', '#2c3a3a'],
  park: ['#15603a', '#15603a'],
  plaza: ['#1c2f5c', '#1c2f5c'],
};

/** Highway centre line as a closed polyline (cached, world units). */
let hwPoints: { x: number; z: number }[] | null = null;
function highwayPoints() {
  if (!hwPoints) {
    hwPoints = [];
    for (let s = 0; s < HIGHWAY_LOOP_LENGTH; s += 12) hwPoints.push(getHighwayPointAtS(s, 0));
  }
  return hwPoints;
}

const hwLaneCache = new Map<number, { x: number; z: number }[]>();
function highwayLane(offset: number) {
  let pts = hwLaneCache.get(offset);
  if (!pts) {
    pts = [];
    for (let s = 0; s < HIGHWAY_LOOP_LENGTH; s += 12) pts.push(getHighwayPointAtS(s, offset));
    hwLaneCache.set(offset, pts);
  }
  return pts;
}

function tracePath(ctx: CanvasRenderingContext2D, pts: { x: number; z: number }[], close: boolean) {
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.z) : ctx.lineTo(p.x, p.z)));
  if (close) ctx.closePath();
}

/** Static world (roads, blocks, highway), drawn in world units; `r` = visible radius. */
function drawWorld(ctx: CanvasRenderingContext2D, cx: number, cz: number, r: number, ppm: number) {
  const px = 1 / ppm;
  const visible = (x: number, z: number, half: number) => Math.abs(x - cx) < r + half && Math.abs(z - cz) < r + half;

  ctx.fillStyle = COLORS.grass;
  ctx.fillRect(-WORLD_LIMIT, -WORLD_LIMIT, WORLD_LIMIT * 2, WORLD_LIMIT * 2);

  // Highway ring: carriageways, edges, median
  const hw = highwayPoints();
  ctx.lineJoin = 'round';
  tracePath(ctx, hw, true);
  ctx.strokeStyle = COLORS.highwayEdge;
  ctx.lineWidth = HW_HALF_WIDTH * 2 + 2;
  ctx.stroke();
  ctx.strokeStyle = COLORS.highway;
  ctx.lineWidth = HW_HALF_WIDTH * 2;
  ctx.stroke();
  ctx.strokeStyle = COLORS.median;
  ctx.lineWidth = Math.max(0.6, 1.2 * px);
  ctx.stroke();
  if (ppm > 1.2) {
    // Lane separators on both carriageways
    ctx.strokeStyle = 'rgba(226,232,240,0.35)';
    ctx.lineWidth = Math.max(0.3, 0.8 * px);
    ctx.setLineDash([4, 6]);
    for (const off of [6.6, -6.6]) {
      tracePath(ctx, highwayLane(off), true);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  // Ramps between the city edge and the highway
  ctx.fillStyle = COLORS.highway;
  const rampFrom = CITY_HALF + ROAD_HALF;
  const rampLen = 640 - HW_HALF_WIDTH - rampFrom + 1;
  for (const [x, z, w, h] of [
    [-ROAD_HALF, rampFrom, ROAD_WIDTH, rampLen], [-ROAD_HALF, -rampFrom - rampLen, ROAD_WIDTH, rampLen],
    [rampFrom, -ROAD_HALF, rampLen, ROAD_WIDTH], [-rampFrom - rampLen, -ROAD_HALF, rampLen, ROAD_WIDTH],
  ]) ctx.fillRect(x, z, w, h);

  // Rest-area aprons beside the outer carriageway
  for (const st of CHARGING_STATIONS) {
    if (st.type !== 'highway') continue;
    const alongX = Math.abs(st.z) > 600;
    ctx.fillStyle = COLORS.highway;
    if (alongX) ctx.fillRect(st.x - 28, Math.sign(st.z) > 0 ? 654 : -683, 56, 29);
    else ctx.fillRect(Math.sign(st.x) > 0 ? 654 : -683, st.z - 28, 29, 56);
  }

  // City asphalt, then blocks on top (the gaps are the streets)
  ctx.fillStyle = COLORS.asphalt;
  const ext = CITY_HALF + ROAD_HALF;
  ctx.fillRect(-ext, -ext, ext * 2, ext * 2);
  for (const bx of BLOCK_COORDS) {
    for (const bz of BLOCK_COORDS) {
      if (!visible(bx, bz, 40)) continue;
      const d = getDistrict(bx, bz);
      const [ground, lot] = DISTRICT_FILL[d] || DISTRICT_FILL.downtown;
      ctx.fillStyle = ground;
      ctx.fillRect(bx - BLOCK_INNER / 2, bz - BLOCK_INNER / 2, BLOCK_INNER, BLOCK_INNER);
      if (d !== 'park' && d !== 'plaza') {
        ctx.fillStyle = lot;
        ctx.fillRect(bx - 14, bz - 14, 28, 28);
      }
    }
  }

  // Road markings when zoomed in: yellow centre line + blue hoverboard lanes
  if (ppm > 1.6) {
    for (const rc of ROAD_COORDS) {
      const vis = Math.abs(rc - cx) < r + 20 || Math.abs(rc - cz) < r + 20;
      if (!vis) continue;
      ctx.strokeStyle = COLORS.centreLine;
      ctx.lineWidth = 0.35;
      ctx.beginPath();
      ctx.moveTo(rc, -CITY_HALF); ctx.lineTo(rc, CITY_HALF);
      ctx.moveTo(-CITY_HALF, rc); ctx.lineTo(CITY_HALF, rc);
      ctx.stroke();
      ctx.strokeStyle = COLORS.hoverLane;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      for (const o of [-HOVER_LANE_CENTER, HOVER_LANE_CENTER]) {
        ctx.moveTo(rc + o, -CITY_HALF); ctx.lineTo(rc + o, CITY_HALF);
        ctx.moveTo(-CITY_HALF, rc + o); ctx.lineTo(CITY_HALF, rc + o);
      }
      ctx.stroke();
    }
  } else {
    // Main avenues (x = 0 / z = 0) lead to the highway exits
    ctx.strokeStyle = COLORS.avenue;
    ctx.lineWidth = Math.max(1, 2.5 * px);
    ctx.beginPath();
    ctx.moveTo(0, -CITY_HALF); ctx.lineTo(0, CITY_HALF);
    ctx.moveTo(-CITY_HALF, 0); ctx.lineTo(CITY_HALF, 0);
    ctx.stroke();
  }
}

function drawLabel(ctx: CanvasRenderingContext2D, text: string, x: number, z: number, px: number, rotate: number, size = 11, color = COLORS.label) {
  ctx.save();
  ctx.translate(x, z);
  ctx.rotate(-rotate);
  ctx.scale(px, px);
  ctx.font = `600 ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3;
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
  vehicles?: { x: number; z: number }[];
  npcs?: { x: number; z: number; color: string; name?: string }[];
  stations?: boolean;
  /** Place names (exits, rest areas, stations when zoomed): big map only. */
  labels?: boolean;
}

/**
 * Draws the map centred on (cx, cz) with `ppmView` pixels per metre, optionally
 * rotated (radians) so the player's heading points up.
 */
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
  drawWorld(ctx, cx, cz, r, ppmView);

  if (m.labels) {
    for (const ramp of HIGHWAY_RAMPS) {
      const lx = ramp.hw.x === 0 ? 0 : Math.sign(ramp.hw.x) * 598;
      const lz = ramp.hw.z === 0 ? 0 : Math.sign(ramp.hw.z) * 598;
      drawLabel(ctx, ramp.name.replace(/ \(.*\)$/, ''), lx, lz, px, rotate, 11, '#7dd3fc');
    }
    for (const st of CHARGING_STATIONS) {
      if (st.type === 'highway') {
        // North/south rest areas: label outside the ring; east/west: above the icon.
        const ns = Math.abs(st.z) > 600;
        const lz = ns ? st.z + Math.sign(st.z) * 16 * px : st.z - 16 * px;
        drawLabel(ctx, st.name.replace('Aire T3 Hypercharger', 'Aire'), st.x, lz, px, rotate, 10, '#fbbf24');
      } else if (ppmView > 1.1) {
        drawLabel(ctx, st.name.replace(/^Station /, ''), st.x, st.z + 12 * px + 6, px, rotate, 10, '#6ee7b7');
      }
    }
    if (ppmView < 0.9) {
      drawLabel(ctx, 'Centre-ville', 0, 0 - 30, px, rotate, 12, 'rgba(226,232,240,0.75)');
      drawLabel(ctx, 'Autoroute périphérique', -330, 640, px, rotate, 10, 'rgba(186,230,253,0.9)');
    }
  }

  if (m.route && m.route.length > 1) {
    ctx.strokeStyle = '#f472b6';
    ctx.lineWidth = 3 * px;
    ctx.lineJoin = 'round';
    ctx.setLineDash([6 * px, 4 * px]);
    ctx.beginPath();
    ctx.moveTo(m.player.x, m.player.z);
    for (const p of m.route) ctx.lineTo(p.x, p.z);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (m.vehicles) {
    ctx.fillStyle = 'rgba(226,232,240,0.75)';
    for (const v of m.vehicles) ctx.fillRect(v.x - 2 * px, v.z - 2 * px, 4 * px, 4 * px);
  }
  if (m.orbs) {
    ctx.fillStyle = '#22d3ee';
    for (const o of m.orbs) {
      ctx.beginPath();
      ctx.arc(o.x, o.z, 3.2 * px, 0, Math.PI * 2);
      ctx.fill();
    }
  }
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
  if (m.board) {
    ctx.strokeStyle = '#a78bfa';
    ctx.lineWidth = 2 * px;
    ctx.strokeRect(m.board.x - 4 * px, m.board.z - 4 * px, 8 * px, 8 * px);
  }
  if (m.waypoint) {
    ctx.fillStyle = '#f59e0b';
    ctx.strokeStyle = '#fff7ed';
    ctx.lineWidth = 1.5 * px;
    ctx.beginPath();
    ctx.arc(m.waypoint.x, m.waypoint.z, 6 * px, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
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

/** Pixels per metre that fit the whole world (city + highway) in a w×h view. */
export function fitWorldPpm(w: number, h: number): number {
  return Math.max(0.2, (Math.min(w, h) - 24) / (MAP_EXTENT * 2));
}

/** Screen (canvas) coordinates → world coordinates (inverse of drawMap). */
export function screenToWorld(sx: number, sy: number, w: number, h: number, cx: number, cz: number, ppmView: number, rotate = 0): { x: number; z: number } {
  const dx = (sx - w / 2) / ppmView;
  const dy = (sy - h / 2) / ppmView;
  const c = Math.cos(-rotate), s = Math.sin(-rotate);
  return { x: cx + dx * c - dy * s, z: cz + dx * s + dy * c };
}
