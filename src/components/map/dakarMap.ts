import { DKR, DKR_BOX, dakarLandAt, type DakarTileData } from '../../data/dakar';
import { getEngine } from '../../systems/engineBridge';

export type LabelFn = (text: string, x: number, z: number, size: number, color: string, turn?: number) => void;

export function drawDakar(ctx: CanvasRenderingContext2D, cx: number, cz: number, r: number, ppm: number, label: LabelFn) {
  const x0 = DKR.x + DKR_BOX.x0, z0 = DKR.z + DKR_BOX.z0;
  const x1 = DKR.x + DKR_BOX.x1, z1 = DKR.z + DKR_BOX.z1;
  ctx.fillStyle = '#10445c';
  ctx.fillRect(x0, z0, x1 - x0, z1 - z0);

  const cell = ppm < 0.025 ? 500 : ppm < 0.15 ? 200 : 50;
  const startX = Math.max(x0, Math.floor((cx - r - x0) / cell) * cell + x0);
  const endX = Math.min(x1, cx + r), startZ = Math.max(z0, Math.floor((cz - r - z0) / cell) * cell + z0);
  const endZ = Math.min(z1, cz + r);
  ctx.fillStyle = '#887957';
  for (let x = startX; x < endX; x += cell) for (let z = startZ; z < endZ; z += cell) {
    if (dakarLandAt(x + cell / 2, z + cell / 2)) ctx.fillRect(x, z, cell + 1, cell + 1);
  }

  const engine = getEngine(), tileSize = 500, px = 1 / ppm;
  const tx0 = Math.max(0, Math.floor((cx - r - x0) / tileSize)), tz0 = Math.max(0, Math.floor((cz - r - z0) / tileSize));
  const tx1 = Math.ceil((cx + r - x0) / tileSize), tz1 = Math.ceil((cz + r - z0) / tileSize);
  const names = new Set<string>();
  for (let tx = tx0; tx < tx1; tx++) for (let tz = tz0; tz < tz1; tz++) {
    const data = engine?.dakarTileData(tx, tz);
    if (!data) continue;
    drawBuildings(ctx, data, ppm);
    drawRoads(ctx, data, px, ppm, names, label);
  }
}

function drawBuildings(ctx: CanvasRenderingContext2D, data: DakarTileData, ppm: number) {
  if (ppm < 0.45) return;
  ctx.fillStyle = 'rgba(223,210,185,0.62)';
  for (const [, , points] of data.buildings) {
    if (points.length < 3) continue;
    ctx.beginPath();
    points.forEach(([x, z], i) => {
      const wx = DKR.x + x / 10, wz = DKR.z + z / 10;
      if (i) ctx.lineTo(wx, wz);
      else ctx.moveTo(wx, wz);
    });
    ctx.closePath();
    ctx.fill();
  }
}

function drawRoads(ctx: CanvasRenderingContext2D, data: DakarTileData, px: number, ppm: number, names: Set<string>, label: LabelFn) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let kind = 0; kind <= 7; kind++) {
    if (ppm < [0.008, 0.009, 0.012, 0.025, 0.05, 0.1, 0.22, 0.45][kind]) continue;
    ctx.lineWidth = Math.max([8, 7, 6, 4.5, 3.5, 2.5, 1.8, 1.2][kind], [2.2, 1.9, 1.6, 1.1, 0.85, 0.6, 0.45, 0.35][kind] * px);
    for (const [k, flags, name, , points] of data.roads) {
      if (k !== kind || points.length < 2) continue;
      ctx.strokeStyle = flags & 1 ? ['#f8c66b', '#e8b85f', '#d6a94f', '#d6d0bd', '#c8bda5', '#b2a58e', '#958978', '#a39781'][kind] : '#ad8b62';
      ctx.beginPath();
      points.forEach(([x, z], i) => {
        const wx = DKR.x + x / 10, wz = DKR.z + z / 10;
        if (i) ctx.lineTo(wx, wz);
        else ctx.moveTo(wx, wz);
      });
      ctx.stroke();
      if (name && ppm > 0.4 && !names.has(name) && Math.hypot(points[points.length - 1][0] - points[0][0], points[points.length - 1][1] - points[0][1]) > 1000) {
        const a = points[Math.floor(points.length / 2) - 1], b = points[Math.floor(points.length / 2)];
        const x = DKR.x + (a[0] + b[0]) / 20, z = DKR.z + (a[1] + b[1]) / 20;
        label(name, x, z, 10, '#f8fafc', Math.atan2(b[1] - a[1], b[0] - a[0]));
        names.add(name);
      }
    }
  }
}
