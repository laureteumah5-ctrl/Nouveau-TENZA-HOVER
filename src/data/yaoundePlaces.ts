// NaviCity's destinations in Yaoundé and Dakar: the places everyone knows, the
// charging posts, then what the open maps name there (pharmacies, health
// centres, petrol stations, police, markets, ministries, hotels…), and the
// streets. Read once the town's files are (data/openCity.ts).
import type { Place, PlaceKind } from './places';
import { YAOUNDE, YDE_PLACES } from './yaounde';
import { DAKAR, DKR_PLACES } from './dakar';
import type { OpenCity } from './openCity';
import { YDE_CHARGERS } from './yaoundeChargers';
import { DKR_STORES, YDE_STORES, type YdeStore } from './yaoundeStores';
import { AIRPORTS, type Airport } from './airports';
import { dakarHospital, ydeHospital } from './worlds';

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
const storePlaces = (l: YdeStore[]) => l.map((s): Place => ({ id: s.id, name: s.name, kind: 'store', x: Math.round(s.door.x * 10) / 10, z: Math.round(s.door.z * 10) / 10, at: { x: s.x, z: s.z } }));
export const ydePlaces = townPlaces(YAOUNDE, 'YDE', AIRPORTS.yaounde, YDE_PLACES, () => [
  ...storePlaces(YDE_STORES),
  ...YDE_CHARGERS.map((c): Place => ({ id: c.id, name: c.name, kind: 'charge', x: c.x, z: c.z, kw: c.maxKw, post: c.maxKw < 150 })),
]);
export const dkrPlaces = townPlaces(DAKAR, 'DKR', AIRPORTS.dakar, DKR_PLACES, () => storePlaces(DKR_STORES));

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

// ---- The hospitals of a town: where one is cared for (the desk, as at Hôpital TENZA) ----
const CARE = /h[oô]pital|hospital|clinique|centre hospitalier|\bCHU\b/i;
const NOT_CARE = /morgue|v[eé]t[eé]rinaire|pharmac|[eé]tat civil|ancien|labo/i;
export interface TownHospital {
  name: string;
  /** The desk: in front, at the street's edge. */
  x: number;
  z: number;
  /** The building. */
  at: { x: number; z: number };
}
const care: Partial<Record<'yaounde' | 'dakar', TownHospital[]>> = {};
/** Every hospital and clinic the open maps name in the town, its main hospital first (empty until it is read). */
export function townHospitals(world: 'yaounde' | 'dakar'): TownHospital[] {
  const done = care[world];
  if (done) return done;
  const places = world === 'dakar' ? dkrPlaces() : ydePlaces();
  if (!places.length) return [];
  const main = world === 'dakar' ? dakarHospital() : ydeHospital();
  const named = places.filter((p) => (p.kind === 'health' || p.kind === 'visit') && CARE.test(p.name) && !NOT_CARE.test(p.name));
  const near = named.filter((p) => Math.hypot(p.x - main.x, p.z - main.z) < 400).sort((a, b) => Math.hypot(a.x - main.x, a.z - main.z) - Math.hypot(b.x - main.x, b.z - main.z))[0];
  const out: TownHospital[] = [{ name: near?.name ?? (world === 'dakar' ? 'Hôpital de Dakar' : 'Hôpital de Yaoundé'), x: main.x, z: main.z, at: near?.at ?? { x: main.x, z: main.z } }];
  for (const p of named) {
    // (one desk per hospital: its wings and the main one's own name, once)
    if (out.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 60)) continue;
    out.push({ name: p.name, x: p.x, z: p.z, at: p.at ?? { x: p.x, z: p.z } });
  }
  care[world] = out;
  return out;
}
/** The hospital whose desk is within reach (on foot), if any. */
export const townHospitalAt = (world: 'yaounde' | 'dakar', x: number, z: number, reach = 4.5): TownHospital | null =>
  townHospitals(world).find((h) => Math.abs(h.x - x) < reach && Math.abs(h.z - z) < reach && Math.hypot(h.x - x, h.z - z) < reach) ?? null;
/** The nearest hospital of the town. */
export const nearestTownHospital = (world: 'yaounde' | 'dakar', x: number, z: number): TownHospital | null =>
  townHospitals(world).reduce<TownHospital | null>((b, h) => (!b || Math.hypot(h.x - x, h.z - z) < Math.hypot(b.x - x, b.z - z) ? h : b), null);
