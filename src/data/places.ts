// NaviCity's destinations: every place of the world one can ride to, by kind,
// read from the data the world is built from (a new gas station, store… is a
// destination by itself), the streets, and the addresses of the homes for the
// search. Pure data: the big map and the tests use it.
import { WILLIS } from './cityLots';
import { CHARGING_STATIONS, NPC_SPOTS } from './stations';
import { ALL_CHARGERS, LOT_CHARGERS } from './curbChargers';
import { GAS_STATIONS, gasToWorld } from './gasStations';
import { SELF_WASH_MIDDLES } from './cityWash';
import { IC, REST_AREAS, restHeadingTo, restKm, restPoint } from './highway';
import { MT_PLATEAU, MT_VIEWPOINT, WASH_STATIONS, mtFrame, onMountain } from './mountain';
import { TENZA_STORES, storeWaypoint } from './store';
import { LOT_GATE, TENZA_LOTS, lotToWorld } from './parking';
import { POLICE_STATIONS, policeDoor } from './police';
import { CITY_HOSPITAL, HOSPITAL_EXIT } from './hospital';
import { PLOW_DEPOT, PLOW_DEPOT_GATE } from './plowDepot';
import { ERABLES, STREETS, erWorld, streetNameAt } from './erables';
import { POND_AT } from './pondPark';
import { RES, RES_NAME, RES_ROUNDABOUT, RES_ROUNDABOUT_NAME, RES_STREETS, resStreetNameAt, resWorld } from './residential';
import { RES_HOMES, homeToLocal } from './residentialLots';
import { METRO_STATIONS, metroFront } from './metro';
import { NPCS_LIST } from './npcs';
import { YAOUNDE } from './yaounde';
import { DAKAR } from './dakar';
import { dkrPlaces, ydePlaces, ydeStreetsNamed } from './yaoundePlaces';
import { worldAt, type WorldId } from './worlds';
import { AIRPORTS } from './airports';
import { BLOCK_COORDS, CITY_HALF, ROAD_COORDS, isInCityArea, isParkBlock, nearestRoadCoord, streetName, zoneAt, type Zone } from './world';

export type PlaceKind = 'airport' | 'charge' | 'gas' | 'wash' | 'store' | 'police' | 'health' | 'rest' | 'parking' | 'visit' | 'people' | 'metro';
/** The kinds, in the order of the categories. */
export const PLACE_KINDS: PlaceKind[] = ['airport', 'metro', 'charge', 'gas', 'wash', 'store', 'police', 'health', 'rest', 'parking', 'visit', 'people'];

/** How a kind is drawn, in the list and on the map. */
export const PLACE_STYLE: Record<PlaceKind | 'home' | 'street' | 'pin', { icon: string; color: string }> = {
  airport: { icon: '✈️', color: '#0369a1' },
  metro: { icon: 'Ⓜ️', color: '#1d4ed8' },
  charge: { icon: '⚡', color: '#059669' },
  gas: { icon: '⛽', color: '#d97706' },
  wash: { icon: '🚿', color: '#0284c7' },
  store: { icon: '🛹', color: '#0e7490' },
  police: { icon: '👮', color: '#1d4ed8' },
  health: { icon: '🏥', color: '#e11d48' },
  rest: { icon: '🅿️', color: '#b45309' },
  parking: { icon: '🅿️', color: '#0b5cad' },
  visit: { icon: '📍', color: '#7c3aed' },
  people: { icon: '💬', color: '#be185d' },
  home: { icon: '🏠', color: '#ca8a04' },
  street: { icon: '🛣️', color: '#475569' },
  pin: { icon: '📌', color: '#475569' },
};

/** An airport as a destination: before its doors. */
export const airportPlace = (w: WorldId): Place => ({ id: AIRPORTS[w].id, name: AIRPORTS[w].name, kind: 'airport', x: AIRPORTS[w].exit.x, z: AIRPORTS[w].exit.z, at: { x: AIRPORTS[w].terminal.x, z: AIRPORTS[w].terminal.z } });

export interface Place {
  id: string;
  name: string;
  kind: PlaceKind | 'home' | 'street' | 'pin';
  /** Where one stops. */
  x: number;
  z: number;
  /** Where its badge is on the map (the middle of the site), when not there. */
  at?: { x: number; z: number };
  /** Its power (chargers). */
  kw?: number;
  /** A kerbside post (many of them: listed near the rider only). */
  post?: boolean;
  /** One more word on it: the way of a rest area, what a person does. */
  note?: string;
}

const NPC_AT = new Map(NPC_SPOTS.map((s) => [s.id, s]));

/** Every destination but the streets and the homes. */
export const PLACES: Place[] = [
  // The stations, then the posts (the rest areas' stations have their own category)
  ...CHARGING_STATIONS.filter((s) => s.type !== 'highway').map((s): Place => ({ id: s.id, name: s.name, kind: 'charge', x: s.x, z: s.z, kw: s.maxKw })),
  ...(() => {
    // (a car park has two posts, a store its workshop's: one line each)
    const seen = new Set<string>();
    const lots = new Set(LOT_CHARGERS.map((c) => c.id));
    return ALL_CHARGERS.flatMap((s): Place[] => {
      if (s.type !== 'curb' || s.id.startsWith('YDE-')) return [];
      const name = lots.has(s.id) ? s.name.replace(/\s*[·#-]?\s*(borne\s*)?\d+$/i, '') : s.name;
      if (lots.has(s.id) && seen.has(name)) return [];
      seen.add(name);
      return [{ id: s.id, name, kind: 'charge', x: s.x, z: s.z, kw: s.maxKw, post: true }];
    });
  })(),
  ...GAS_STATIONS.map((g): Place => ({ id: g.id, name: g.name, kind: 'gas', ...gasToWorld(g, 15, 6), at: { x: g.x, z: g.z } })),
  ...SELF_WASH_MIDDLES.map((w): Place => ({ id: w.id.slice(0, -2), name: w.name, kind: 'wash', x: w.x, z: w.z + 6, at: { x: w.x, z: w.z } })),
  ...WASH_STATIONS.map((w): Place => ({ id: w.id, name: w.name, kind: 'wash', x: w.x, z: w.z })),
  ...TENZA_STORES.map((s): Place => ({ id: s.id, kind: 'store', ...storeWaypoint(s), at: { x: s.x, z: s.z } })),
  ...POLICE_STATIONS.map((s): Place => ({ id: s.id, name: s.name, kind: 'police', ...policeDoor(s), at: { x: s.x, z: s.z } })),
  airportPlace('tenza'),
  { id: 'HOSPITAL', name: CITY_HOSPITAL.name, kind: 'health', x: HOSPITAL_EXIT.x, z: HOSPITAL_EXIT.z, at: { x: CITY_HOSPITAL.x, z: CITY_HOSPITAL.z } },
  ...REST_AREAS.map((r): Place => {
    const p = restPoint(r, 0, 60);
    const st = CHARGING_STATIONS.find((s) => s.type === 'highway' && s.name === `${r.name} · ${restHeadingTo(r)}` && Math.hypot(s.x - p.x, s.z - p.z) < 200);
    return { id: r.id, name: `${r.name} · ${restKm(r)}`, kind: 'rest', x: st?.x ?? p.x, z: st?.z ?? p.z, kw: st?.maxKw, note: restHeadingTo(r) };
  }),
  ...METRO_STATIONS.map((m): Place => ({ id: m.id, name: `Métro ${m.name}`, kind: 'metro', x: metroFront(m).x, z: metroFront(m).z, at: { x: m.x, z: m.z } })),
  ...TENZA_LOTS.map((l): Place => ({ id: l.id, name: l.name, kind: 'parking', ...lotToWorld(l, LOT_GATE.x, LOT_GATE.z), at: { x: l.x, z: l.z } })),
  // Sights and ways in
  { id: 'CENTRE', name: 'Centre-ville · Le Loop', kind: 'visit', x: 0, z: 0 },
  { id: 'WILLIS', name: 'Willis Tower', kind: 'visit', x: WILLIS.x, z: WILLIS.z },
  { id: 'BOARD-TRADE', name: 'Chicago Board of Trade', kind: 'visit', x: -30, z: 210 },
  ...BLOCK_COORDS.flatMap((x) => BLOCK_COORDS.filter((z) => isParkBlock(x, z)).map((z): Place => ({
    id: `PARK${x}_${z}`, name: `Parc · ${streetName(true, nearestRoadCoord(z - 1))}, ${streetName(false, nearestRoadCoord(x - 1))}`, kind: 'visit', x, z,
  }))),
  { id: 'PLOW-DEPOT', name: PLOW_DEPOT.name, kind: 'visit', x: PLOW_DEPOT_GATE.x, z: PLOW_DEPOT_GATE.z, at: { x: PLOW_DEPOT.x, z: PLOW_DEPOT.z } },
  { id: 'GATE-E', name: 'Porte Est', kind: 'visit', x: CITY_HALF, z: 0 },
  { id: 'IC-A1', name: 'Échangeur A1', kind: 'visit', x: IC.x, z: IC.z },
  { id: 'RES', name: RES_NAME, kind: 'visit', x: RES.x, z: RES.z - 60 },
  { id: 'RES-RP', name: RES_ROUNDABOUT_NAME, kind: 'visit', ...resWorld(RES_ROUNDABOUT.x + RES_ROUNDABOUT.r, RES_ROUNDABOUT.z) },
  { id: 'ERABLES', name: 'Les Érables', kind: 'visit', x: ERABLES.x, z: ERABLES.z - 100 },
  { id: 'POND', name: 'Parc de l’Étang des Mésanges', kind: 'visit', x: ERABLES.x + POND_AT.x, z: ERABLES.z + 1.8, at: { x: ERABLES.x + POND_AT.x, z: ERABLES.z + POND_AT.z } },
  { id: 'MT-ROUTE', name: 'Route du Mont Givré', kind: 'visit', x: mtFrame(300).x, z: mtFrame(300).z },
  { id: 'MT-TOP', name: 'Sommet du Mont Givré (1 950 m)', kind: 'visit', x: MT_PLATEAU.x, z: MT_PLATEAU.z },
  { id: 'MT-VIEW', name: 'Belvédère du Mont Givré', kind: 'visit', x: MT_VIEWPOINT.x, z: MT_VIEWPOINT.z },
  ...NPCS_LIST.map((n): Place => ({ id: `NPC-${n.id}`, name: n.name, kind: 'people', x: NPC_AT.get(n.id)?.x ?? n.position.x, z: NPC_AT.get(n.id)?.z ?? n.position.z, note: n.title })),
];

const dist = (p: { x: number; z: number }, x: number, z: number) => Math.hypot(p.x - x, p.z - z);
/** The places of a kind (or all), the nearest first; the kerbside posts only when asked. */
export function placesNear(x: number, z: number, kind: PlaceKind | null = null, posts = true): Place[] {
  return placesOf(x, z).filter((p) => (!kind || p.kind === kind) && (posts || !p.post)).sort((a, b) => dist(a, x, z) - dist(b, x, z));
}
/** Every destination of the world (x, z) is in. */
export const placesOf = (x: number, z: number): Place[] => {
  const world = worldAt(x, z);
  if (world === 'yaounde') return ydePlaces();
  if (world === 'dakar') return dkrPlaces().length ? dkrPlaces() : [airportPlace('dakar')];
  return PLACES;
};
export const nearestPlace = (x: number, z: number, kind: PlaceKind): Place | undefined => placesNear(x, z, kind)[0];

/** The name of the street at a point (up to a house's front garden away in town), if any. */
export function streetAt(x: number, z: number): string | null {
  const w = worldAt(x, z);
  if (w !== 'tenza') {
    const c = w === 'dakar' ? DAKAR : YAOUNDE, n = c.ready() ? c.nearestStreet(x, z, 40) : null;
    return (n && c.streetName(n.e)) || null;
  }
  if (isInCityArea(x, z)) {
    const rx = nearestRoadCoord(x), rz = nearestRoadCoord(z);
    const dx = Math.abs(x - rx), dz = Math.abs(z - rz);
    return dx < dz ? streetName(false, rx) : streetName(true, rz);
  }
  return streetNameAt(x, z) ?? resStreetNameAt(x, z) ?? (onMountain(x, z, 2) ? 'Route du Mont Givré' : null);
}
export const zoneOf = (p: { x: number; z: number }): Zone => zoneAt(p.x, p.z);

// ---------------------------------------------------------------------------------------------
// The search: places, streets, addresses
// ---------------------------------------------------------------------------------------------
/** Lower case, no accents, plain spaces. */
export const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’'·,\-()]/g, ' ').replace(/\s+/g, ' ').trim();

const mid = (v: number) => {
  // (the middle of a block: never in the middle of a crossing)
  const c = Math.max(-CITY_HALF + 30, Math.min(CITY_HALF - 30, v));
  return Math.floor(c / 60) * 60 + 30;
};
const clamp = (v: number, a: number, b: number) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), v));
/** Every street, at its point nearest the rider. */
export function streetsNear(x: number, z: number): Place[] {
  const at = (name: string, px: number, pz: number): Place => ({ id: `ST-${name}-${zoneAt(px, pz)}`, name, kind: 'street', x: Math.round(px), z: Math.round(pz) });
  const out: Place[] = [];
  for (const c of ROAD_COORDS) out.push(at(streetName(true, c), mid(x), c), at(streetName(false, c), c, mid(z)));
  for (const s of STREETS) {
    const a = erWorld(s.a.x, s.a.z), b = erWorld(s.b.x, s.b.z);
    out.push(at(s.name, (a.x + b.x) / 2, (a.z + b.z) / 2));
  }
  for (const s of RES_STREETS) {
    // (off the crossings at its ends)
    const a = resWorld(s.a.x, s.a.z), b = resWorld(s.b.x, s.b.z), alongX = s.a.z === s.b.z;
    const inset = (p: number, q: number) => p + Math.sign(q - p) * 60;
    out.push(alongX ? at(s.name, clamp(x, inset(a.x, b.x), inset(b.x, a.x)), a.z) : at(s.name, a.x, clamp(z, inset(a.z, b.z), inset(b.z, a.z))));
  }
  return out;
}

interface Entry { place: Place; text: string }
let homes: Entry[] | null = null;
/** A home's place: on the path before its door. */
export const homePlace = (h: (typeof RES_HOMES)[number], x: number, z: number): Place => ({ id: `HOME-${h.id}`, name: h.address, kind: 'home', x, z });
const homeEntries = () => (homes ??= RES_HOMES.map((h) => {
  const l = homeToLocal(h, 0, h.d / 2 + 3), w = resWorld(l.x, l.z);
  return { place: homePlace(h, w.x, w.z), text: fold(h.address) };
}));
const PLACE_ENTRIES: Entry[] = PLACES.map((p) => ({ place: p, text: fold(p.name) }));

/**
 * What a search finds: every word typed begins a word of the name (or of
 * `kindWords`, the name of its category in the player's language). Places
 * first, then streets, then addresses; the nearest first in each.
 */
export function searchPlaces(q: string, x: number, z: number, kindWords: Partial<Record<PlaceKind, string>> = {}, limit = 40): Place[] {
  const words = fold(q).split(' ').filter(Boolean);
  if (!words.length) return [];
  const has = (text: string) => words.every((w) => text.startsWith(w) || text.includes(` ${w}`));
  const near = (l: Place[]) => l.sort((a, b) => dist(a, x, z) - dist(b, x, z));
  const kinds = Object.fromEntries(Object.entries(kindWords).map(([k, v]) => [k, fold(v ?? '')]));
  const w = worldAt(x, z);
  if (w !== 'tenza') {
    const found = near((w === 'dakar' ? dkrPlaces() : ydePlaces()).filter((p) => has(`${fold(p.name)} ${kinds[p.kind] ?? ''}`)));
    const main = found.filter((p) => !p.post);
    return [...main.slice(0, 25), ...near(ydeStreetsNamed(x, z, (n) => has(fold(n)), w === 'dakar' ? DAKAR : YAOUNDE)).slice(0, 20), ...found.filter((p) => p.post).slice(0, 12)].slice(0, limit);
  }
  const places = near(PLACE_ENTRIES.filter((e) => has(`${e.text} ${kinds[e.place.kind] ?? ''}`)).map((e) => e.place));
  const streets = near(streetsNear(x, z).filter((s) => has(fold(s.name))));
  const homesFound = near(homeEntries().filter((e) => has(e.text)).map((e) => e.place));
  // (a street typed whole comes before the forty posts along it)
  const main = places.filter((p) => !p.post), posts = places.filter((p) => p.post);
  return [...main, ...streets, ...posts.slice(0, 12), ...homesFound].slice(0, limit);
}
