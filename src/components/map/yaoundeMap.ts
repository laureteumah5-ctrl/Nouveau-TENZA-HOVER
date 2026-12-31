// Yaoundé and Dakar on the maps (mapRenderer.ts): the satellite picture under
// them, the water, the buildings once zoomed in (those of the squares already
// read), the streets by class, their names, the places everyone knows. From the
// same files as the 3D towns.
import { YAOUNDE, YDE_PLACES } from '../../data/yaounde';
import { DAKAR, DKR_PLACES } from '../../data/dakar';
import { Y_PAVED, type OpenCity } from '../../data/openCity';
import { getEngine } from '../../systems/engineBridge';

export type LabelFn = (text: string, x: number, z: number, size: number, color: string, turn?: number) => void;
type Footprints = (tx: number, tz: number) => Float64Array[] | null | undefined;

/** The drawing of one town on the maps. */
function cityMap(city: OpenCity, places: { name: string; x: number; z: number }[], footprints: Footprints) {
let sat: HTMLImageElement | null = null;
function picture(): HTMLImageElement | null {
  if (!sat && typeof Image !== 'undefined') {
    sat = new Image();
    sat.src = `worlds/${city.dir}/ground.webp`;
  }
  return sat?.complete && sat.naturalWidth ? sat : null;
}
const YDE = city.origin, YDE_BOX = city.box;
const ydeStreets = city.streets, ydeFile = city.file, ydeStreetsNear = city.streetsNear, ydeStreetName = city.streetName;

/** By class (motorway … track): colour, least scale it is drawn at (px/m). */
const LOOK: [string, number][] = [
  ['#f59e0b', 0], ['#f7b84b', 0], ['#fcd34d', 0], ['#e2e8f0', 0.05], ['#cbd5e1', 0.09], ['#a8b3c4', 0.22], ['#8794a8', 0.4], ['#8f7a63', 0.6],
];
// The whole town's streets, one path per class (big views); near ones are drawn one by one
let paths: Path2D[] | null = null;
function streetPaths(): Path2D[] | null {
  const st = ydeStreets();
  if (!st || typeof Path2D === 'undefined') return null;
  if (!paths) {
    paths = LOOK.map(() => new Path2D());
    for (let e = 0; e < st.count; e++) {
      const p = paths[st.k[e]];
      for (let i = st.from[e]; i < st.from[e + 1]; i++) if (i === st.from[e]) p.moveTo(st.px[i], st.pz[i]); else p.lineTo(st.px[i], st.pz[i]);
    }
  }
  return paths;
}
let water: { areas: Path2D; lines: Path2D } | null = null;
function waterPaths() {
  const f = ydeFile();
  if (!f || typeof Path2D === 'undefined') return null;
  if (!water) {
    water = { areas: new Path2D(), lines: new Path2D() };
    for (const w of f.water) {
      const p = w.a ? water.areas : water.lines;
      w.p.forEach(([x, z], i) => (i ? p.lineTo(YDE.x + x, YDE.z + z) : p.moveTo(YDE.x + x, YDE.z + z)));
      if (w.a) p.closePath();
    }
  }
  return water;
}
const houses = new Map<number, Path2D>();

return function draw(ctx: CanvasRenderingContext2D, cx: number, cz: number, r: number, ppm: number, big: boolean, label: LabelFn) {
  const px = 1 / ppm, st = ydeStreets();
  const x0 = YDE.x + YDE_BOX.x0, z0 = YDE.z + YDE_BOX.z0, w = YDE_BOX.x1 - YDE_BOX.x0, h = YDE_BOX.z1 - YDE_BOX.z0;
  const pic = picture();
  ctx.fillStyle = city.file()?.sea ? '#0d3048' : '#12201a';
  ctx.fillRect(x0, z0, w, h);
  if (pic) {
    // (a pixel is 10 m of ground: darker from near, where the streets and the houses say more)
    ctx.globalAlpha = ppm > 0.6 ? 0.35 : big ? 0.62 : 0.5;
    ctx.drawImage(pic, x0, z0, w, h);
    ctx.globalAlpha = 1;
  }
  if (!st) return;
  const wat = waterPaths();
  if (wat) {
    ctx.fillStyle = '#1d5f86';
    ctx.fill(wat.areas);
    ctx.strokeStyle = '#1d5f86';
    ctx.lineWidth = Math.max(5, 1.4 * px);
    ctx.stroke(wat.lines);
  }
  // The buildings
  if (ppm > 0.55) {
    const T = 500;
    let read = false;
    ctx.fillStyle = 'rgba(148,163,184,0.42)';
    for (let tx = Math.floor((cx - r - x0) / T); tx <= Math.floor((cx + r - x0) / T); tx++) {
      for (let tz = Math.floor((cz - r - z0) / T); tz <= Math.floor((cz + r - z0) / T); tz++) {
        if (tx < 0 || tz < 0) continue;
        const id = tx * 100 + tz;
        let p = houses.get(id);
        if (!p) {
          // (one square read per picture)
          const l = read ? null : footprints(tx, tz);
          if (!l) continue;
          read = true;
          p = new Path2D();
          for (const q of l) {
            p.moveTo(q[0], q[1]);
            for (let i = 2; i < q.length; i += 2) p.lineTo(q[i], q[i + 1]);
            p.closePath();
          }
          if (houses.size > 120) houses.delete(houses.keys().next().value as number);
          houses.set(id, p);
        }
        ctx.fill(p);
      }
    }
  }
  // The streets, the small ones first
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const wide = (k: number) => Math.max([12, 11, 9.5, 8, 7, 5.5, 4, 3][k], ([3, 3, 2.6, 2, 1.5, 1.1, 0.8, 0.8][k]) * px);
  if (ppm > 0.22) {
    const near = ydeStreetsNear(cx, cz, Math.min(r + 60, 6000));
    for (let k = 7; k >= 0; k--) {
      if (ppm < LOOK[k][1]) continue;
      const p = new Path2D(), dirt = new Path2D();
      for (const e of near) {
        if (st.k[e] !== k) continue;
        const q = st.fl[e] & Y_PAVED ? p : dirt;
        for (let i = st.from[e]; i < st.from[e + 1]; i++) if (i === st.from[e]) q.moveTo(st.px[i], st.pz[i]); else q.lineTo(st.px[i], st.pz[i]);
      }
      ctx.lineWidth = wide(k);
      ctx.strokeStyle = LOOK[k][0];
      ctx.stroke(p);
      ctx.strokeStyle = '#a5795a';
      ctx.stroke(dirt);
    }
  } else {
    const all = streetPaths();
    for (let k = 7; all && k >= 0; k--) {
      if (ppm < LOOK[k][1]) continue;
      ctx.lineWidth = wide(k);
      ctx.strokeStyle = LOOK[k][0];
      ctx.stroke(all[k]);
    }
  }
  if (!big) return;
  // The names of the streets in sight, once each, along them
  if (ppm > 0.35) {
    const done = new Map<string, { x: number; z: number }[]>();
    let n = 0;
    for (const e of ydeStreetsNear(cx, cz, Math.min(r, 3000)).sort((a, b) => st.k[a] - st.k[b] || st.len[b] - st.len[a])) {
      if (n > 60) break;
      if (st.k[e] > (ppm > 1.6 ? 7 : ppm > 0.8 ? 4 : 3)) continue;
      const name = ydeStreetName(e);
      if (!name || st.len[e] * ppm < name.length * 6.4) continue;
      const m = (st.from[e] + st.from[e + 1] - 1) >> 1, i = Math.max(st.from[e], m - 1), j = Math.min(st.from[e + 1] - 1, i + 1);
      const x = (st.px[i] + st.px[j]) / 2, z = (st.pz[i] + st.pz[j]) / 2;
      if (done.get(name)?.some((q) => Math.hypot(q.x - x, q.z - z) < 700 * Math.max(1, px))) continue;
      done.set(name, [...(done.get(name) ?? []), { x, z }]);
      let a = Math.atan2(st.pz[j] - st.pz[i], st.px[j] - st.px[i]);
      if (a > Math.PI / 2) a -= Math.PI;
      else if (a < -Math.PI / 2) a += Math.PI;
      label(name, x, z, st.k[e] < 3 ? 13 : 11, st.k[e] < 3 ? '#fde68a' : '#e2e8f0', a);
      n++;
    }
  }
  for (const p of places) label(p.name, p.x, p.z + 16 * px, ppm > 0.12 ? 12 : 10, '#ffffff');
};
}

export const drawYaounde = cityMap(YAOUNDE, YDE_PLACES, (tx, tz) => getEngine()?.yaoundeFootprints(tx, tz));
export const drawDakar = cityMap(DAKAR, DKR_PLACES, (tx, tz) => getEngine()?.dakarFootprints(tx, tz));
