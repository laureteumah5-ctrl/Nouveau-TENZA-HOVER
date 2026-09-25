// 2D map rendering shared by the minimap and the big map. Everything is drawn
// from the same data as the 3D world (src/data/world.ts, stations.ts), so the
// map always matches the city.
import {
  BLOCK_COORDS, BLOCK_INNER, CITY_HALF, ROAD_COORDS, ROAD_WIDTH, WORLD_LIMIT, getDistrict,
} from '../../data/world';
import { CHARGING_STATIONS } from '../../data/stations';
import { HIGHWAY_LOOP_LENGTH, getHighwayPointAtS } from '../../utils/navigation';

export const MAP_EXTENT = WORLD_LIMIT + 20; // metres from centre to edge of the base map

const DISTRICT_COLORS: Record<string, string> = {
  downtown: '#1e293b',
  midtown: '#1b2536',
  residential: '#1f2a2a',
  park: '#14532d',
  plaza: '#172554',
};

let cached: { canvas: HTMLCanvasElement; ppm: number } | null = null;

/** Static base layer (roads, blocks, highway), rendered once. */
export function getBaseMap(ppm = 1): HTMLCanvasElement {
  if (cached && cached.ppm === ppm) return cached.canvas;
  const size = Math.round(MAP_EXTENT * 2 * ppm);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const X = (x: number) => (x + MAP_EXTENT) * ppm;
  ctx.fillStyle = '#050b16';
  ctx.fillRect(0, 0, size, size);
  // Grass ring
  ctx.fillStyle = '#0a1a12';
  ctx.fillRect(X(-WORLD_LIMIT), X(-WORLD_LIMIT), WORLD_LIMIT * 2 * ppm, WORLD_LIMIT * 2 * ppm);
  // City asphalt
  ctx.fillStyle = '#334155';
  ctx.fillRect(X(-CITY_HALF - ROAD_WIDTH / 2), X(-CITY_HALF - ROAD_WIDTH / 2), (CITY_HALF * 2 + ROAD_WIDTH) * ppm, (CITY_HALF * 2 + ROAD_WIDTH) * ppm);
  // Blocks
  for (const bx of BLOCK_COORDS) {
    for (const bz of BLOCK_COORDS) {
      const d = getDistrict(bx, bz);
      ctx.fillStyle = DISTRICT_COLORS[d] || '#1e293b';
      ctx.fillRect(X(bx - BLOCK_INNER / 2), X(bz - BLOCK_INNER / 2), BLOCK_INNER * ppm, BLOCK_INNER * ppm);
      if (d !== 'park' && d !== 'plaza') {
        ctx.fillStyle = d === 'downtown' ? '#27354d' : d === 'midtown' ? '#243044' : '#2a3434';
        ctx.fillRect(X(bx - 14), X(bz - 14), 28 * ppm, 28 * ppm);
      }
    }
  }
  // Main avenues highlighted
  ctx.strokeStyle = 'rgba(56,189,248,0.35)';
  ctx.lineWidth = Math.max(1, 2 * ppm);
  for (const r of ROAD_COORDS) {
    if (r !== 0) continue;
    ctx.beginPath(); ctx.moveTo(X(r), X(-CITY_HALF)); ctx.lineTo(X(r), X(CITY_HALF)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(X(-CITY_HALF), X(r)); ctx.lineTo(X(CITY_HALF), X(r)); ctx.stroke();
  }
  // Highway ring
  ctx.strokeStyle = '#0e7490';
  ctx.lineWidth = 28 * ppm;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let s = 0; s <= HIGHWAY_LOOP_LENGTH; s += 20) {
    const p = getHighwayPointAtS(s, 0);
    if (s === 0) ctx.moveTo(X(p.x), X(p.z));
    else ctx.lineTo(X(p.x), X(p.z));
  }
  ctx.closePath();
  ctx.stroke();
  ctx.strokeStyle = 'rgba(250,204,21,0.6)';
  ctx.lineWidth = Math.max(1, 0.8 * ppm);
  ctx.stroke();
  // Ramps
  ctx.fillStyle = '#0e7490';
  const rampLen = 626 - 612;
  for (const [x, z, w, h] of [[-12, 612, 24, rampLen], [-12, -626, 24, rampLen], [612, -12, rampLen, 24], [-626, -12, rampLen, 24]]) {
    ctx.fillRect(X(x), X(z), w * ppm, h * ppm);
  }
  cached = { canvas: c, ppm };
  return c;
}

export interface MapMarkers {
  player: { x: number; z: number; heading: number };
  board?: { x: number; z: number } | null;
  waypoint?: { x: number; z: number } | null;
  route?: { x: number; z: number }[];
  orbs?: { x: number; z: number }[];
  vehicles?: { x: number; z: number }[];
  npcs?: { x: number; z: number; color: string }[];
  stations?: boolean;
}

/**
 * Draws the map centred on (cx, cz) with `ppmView` pixels per metre, optionally
 * rotated so the player's heading points up.
 */
export function drawMap(ctx: CanvasRenderingContext2D, w: number, h: number, cx: number, cz: number, ppmView: number, m: MapMarkers, rotate = 0) {
  const base = getBaseMap(1);
  ctx.save();
  ctx.fillStyle = '#050b16';
  ctx.fillRect(0, 0, w, h);
  ctx.translate(w / 2, h / 2);
  ctx.rotate(rotate);
  ctx.scale(ppmView, ppmView);
  ctx.translate(-cx, -cz);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(base, -MAP_EXTENT, -MAP_EXTENT, MAP_EXTENT * 2, MAP_EXTENT * 2);
  const px = 1 / ppmView; // one screen pixel in metres

  if (m.route && m.route.length > 1) {
    ctx.strokeStyle = '#f472b6';
    ctx.lineWidth = 3 * px;
    ctx.setLineDash([6 * px, 4 * px]);
    ctx.beginPath();
    ctx.moveTo(m.player.x, m.player.z);
    for (const p of m.route) ctx.lineTo(p.x, p.z);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (m.vehicles) {
    ctx.fillStyle = 'rgba(226,232,240,0.7)';
    for (const v of m.vehicles) ctx.fillRect(v.x - 2 * px, v.z - 2 * px, 4 * px, 4 * px);
  }
  if (m.orbs) {
    for (const o of m.orbs) {
      ctx.fillStyle = '#22d3ee';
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
      ctx.fillStyle = '#020617';
      ctx.font = `bold ${9 * px}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.save();
      ctx.translate(st.x, st.z);
      ctx.rotate(-rotate);
      ctx.fillText('⚡', 0, 0.5 * px);
      ctx.restore();
    }
  }
  if (m.npcs) {
    for (const n of m.npcs) {
      ctx.fillStyle = n.color;
      ctx.beginPath();
      ctx.arc(n.x, n.z, 4 * px, 0, Math.PI * 2);
      ctx.fill();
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
  // Player arrow (heading: 0 = +z, which is "down" on the map)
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
}

/** Screen (canvas) coordinates → world coordinates (inverse of drawMap). */
export function screenToWorld(sx: number, sy: number, w: number, h: number, cx: number, cz: number, ppmView: number, rotate = 0): { x: number; z: number } {
  const dx = (sx - w / 2) / ppmView;
  const dy = (sy - h / 2) / ppmView;
  const c = Math.cos(-rotate), s = Math.sin(-rotate);
  return { x: cx + dx * c - dy * s, z: cz + dx * s + dy * c };
}
