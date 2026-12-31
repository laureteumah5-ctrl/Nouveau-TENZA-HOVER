// NaviCity's destinations in Yaoundé and Dakar: the places everyone knows, the
// charging posts, then what the open maps name there (pharmacies, health
// centres, petrol stations, police, markets, ministries, hotels…), and the
// streets. Read once the town's files are (data/openCity.ts).
import type { Place, PlaceKind } from './places';
import { YAOUNDE, YDE_PLACES } from './yaounde';
import { DAKAR, DKR_PLACES } from './dakar';
import type { OpenCity } from './openCity';
import { YDE_CHARGERS } from './yaoundeChargers';
import { YDE_STORES } from './yaoundeStores';
import { AIRPORTS, type Airport } from './airports';

/** What a named building is, from its name (the first that matches). */
const KINDS: [PlaceKind, RegExp][] = [
  ['police', /\b(commissariat (du|central|de police)|poste de police|h[oô]tel de police|gendarmerie)/i],
  ['health', /pharmacie|h[oô]pital|clinique|centre (de sant|m[eé]dical|hospitalier)|dispensaire|urgences/i],
  ['gas', /\b(total ?energies|total|tradex|oilibya|ola energy|mrs|bocom|neptune oil|petrolex|gulfin|green oil|texaco)\b|station.?service/i],
  ['visit', /mus[eé]e|^minist[eè]re|palais|stade|basilique|cath[eé]drale|^march[eé]|monument|ambassade|^universit|h[oô]tel|assembl[eé]e nationale|s[eé]nat|lyc[eé]e|biblioth[eè]que/i],
];

/** The destinations of a town (`own`: its stores, chargers… already as places). */
function townPlaces(city: OpenCity, tag: string, air: Airport, known: { id: string; name: string; x: number; z: number }[], own: () => Place[]) {
let list: Place[] | null = null;
const YDE = city.origin;
const stop = (x: number, z: number) => {
  const p = city.pose(x, z);
  return { x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10 };
};
return (): Place[] => {
  const f = city.file();
  if (!f) return [];
  if (list) return list;
  const out: Place[] = [
    { id: air.id, name: air.name, kind: 'airport', x: air.exit.x, z: air.exit.z, at: { x: air.terminal.x, z: air.terminal.z } },
    ...known.map((p): Place => ({ id: p.id, name: p.name, kind: 'visit', ...stop(p.x, p.z), at: { x: p.x, z: p.z } })),
    ...own(),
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
    out.push({ id: `${tag}-N${i}`, name, kind, ...stop(x, z), at: { x, z } });
  });
  list = out;
  return out;
};
}
export const ydePlaces = townPlaces(YAOUNDE, 'YDE', AIRPORTS.yaounde, YDE_PLACES, () => [
  ...YDE_STORES.map((s): Place => ({ id: s.id, name: s.name, kind: 'store', x: Math.round(s.door.x * 10) / 10, z: Math.round(s.door.z * 10) / 10, at: { x: s.x, z: s.z } })),
  ...YDE_CHARGERS.map((c): Place => ({ id: c.id, name: c.name, kind: 'charge', x: c.x, z: c.z, kw: c.maxKw, post: c.maxKw < 150 })),
]);
export const dkrPlaces = townPlaces(DAKAR, 'DKR', AIRPORTS.dakar, DKR_PLACES, () => []);

/** The streets of the town whose name `has` what is searched, each at its point nearest (x, z). */
export function ydeStreetsNamed(x: number, z: number, has: (name: string) => boolean, city: OpenCity = YAOUNDE): Place[] {
  const f = city.file(), st = city.streets();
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
  return [...want].filter(([, w]) => w.d < Infinity).map(([i, w]) => ({ id: `${city === YAOUNDE ? 'YDE' : 'DKR'}-ST${i}`, name: f.names[i - 1], kind: 'street', x: Math.round(w.x), z: Math.round(w.z) }));
}
