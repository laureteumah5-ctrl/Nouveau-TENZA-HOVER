// NaviCity's destinations in Yaoundé: the places everyone knows, the charging
// posts, then what the open maps name there (pharmacies, health centres,
// petrol stations, police, markets, ministries, hotels…), and its streets.
// Read once the town's files are (data/yaounde.ts loadYaounde).
import type { Place, PlaceKind } from './places';
import { YDE, YDE_PLACES, ydeFile, ydeStreets } from './yaounde';
import { YDE_CHARGERS } from './yaoundeChargers';
import { ydePose } from './worlds';
import { YDE_STORES } from './yaoundeStores';
import { AIRPORTS } from './airports';

/** What a named building is, from its name (the first that matches). */
const KINDS: [PlaceKind, RegExp][] = [
  ['police', /\b(commissariat (du|central|de police)|poste de police|h[oô]tel de police|gendarmerie)/i],
  ['health', /pharmacie|h[oô]pital|clinique|centre (de sant|m[eé]dical|hospitalier)|dispensaire|urgences/i],
  ['gas', /\b(total ?energies|total|tradex|oilibya|ola energy|mrs|bocom|neptune oil|petrolex|gulfin|green oil|texaco)\b|station.?service/i],
  ['visit', /mus[eé]e|^minist[eè]re|palais|stade|basilique|cath[eé]drale|^march[eé]|monument|ambassade|^universit|h[oô]tel|assembl[eé]e nationale|s[eé]nat|lyc[eé]e|biblioth[eè]que/i],
];

let list: Place[] | null = null;
export function ydePlaces(): Place[] {
  const f = ydeFile();
  if (!f) return [];
  if (list) return list;
  const air = AIRPORTS.yaounde;
  const out: Place[] = [
    { id: air.id, name: air.name, kind: 'airport', x: air.exit.x, z: air.exit.z, at: { x: air.terminal.x, z: air.terminal.z } },
    ...YDE_PLACES.map((p): Place => ({ id: p.id, name: p.name, kind: 'visit', ...stop(p.x, p.z), at: { x: p.x, z: p.z } })),
    ...YDE_STORES.map((s): Place => ({ id: s.id, name: s.name, kind: 'store', x: Math.round(s.door.x * 10) / 10, z: Math.round(s.door.z * 10) / 10, at: { x: s.x, z: s.z } })),
    ...YDE_CHARGERS.map((c): Place => ({ id: c.id, name: c.name, kind: 'charge', x: c.x, z: c.z, kw: c.maxKw, post: c.maxKw < 150 })),
  ];
  const seen = new Set(out.map((p) => p.name.toLowerCase()));
  f.named.forEach(([raw, lx, lz], i) => {
    const kind = KINDS.find(([, r]) => r.test(raw))?.[0];
    const name = raw.split(';')[0].trim();
    if (!kind || name.length < 3 || (kind === 'police' && /haut|pharmacie/i.test(name))) return;
    const x = YDE.x + lx, z = YDE.z + lz;
    // (one wing after the other: once)
    const key = name.toLowerCase();
    if (seen.has(key) && out.some((p) => p.name.toLowerCase() === key && Math.hypot((p.at ?? p).x - x, (p.at ?? p).z - z) < 400)) return;
    seen.add(key);
    out.push({ id: `YDE-N${i}`, name, kind, ...stop(x, z), at: { x, z } });
  });
  list = out;
  return out;
}
const stop = (x: number, z: number) => {
  const p = ydePose(x, z);
  return { x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10 };
};

/** The streets of the town whose name `has` what is searched, each at its point nearest (x, z). */
export function ydeStreetsNamed(x: number, z: number, has: (name: string) => boolean): Place[] {
  const f = ydeFile(), st = ydeStreets();
  if (!f || !st) return [];
  const want = new Map<number, { d: number; x: number; z: number }>();
  f.names.forEach((n, i) => { if (has(n)) want.set(i + 1, { d: Infinity, x: 0, z: 0 }); });
  if (!want.size) return [];
  for (let e = 0; e < st.count; e++) {
    const w = want.get(st.name[e]);
    if (!w) continue;
    const m = (st.from[e] + st.from[e + 1] - 1) >> 1, d = Math.hypot(st.px[m] - x, st.pz[m] - z);
    if (d < w.d) Object.assign(w, { d, x: st.px[m], z: st.pz[m] });
  }
  return [...want].filter(([, w]) => w.d < Infinity).map(([i, w]) => ({ id: `YDE-ST${i}`, name: f.names[i - 1], kind: 'street', x: Math.round(w.x), z: Math.round(w.z) }));
}
