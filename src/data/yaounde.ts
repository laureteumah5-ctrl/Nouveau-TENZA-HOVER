// Yaoundé, life size, from open data (scripts/yaounde/build.py): its streets,
// buildings, relief. One more place of the same world, far to the east of the
// rest, so the physics, the police, the online games and the save work there
// as anywhere. Nothing is downloaded until the player goes there.
//
// Frame: metres from the Poste Centrale (x east, z south), moved to YDE.
// Heights: metres above the lowest point of the town (`base`: its altitude).

import { OpenCity } from './openCity';
export type { P, YClass, YWater, YWorldFile, YStreets, YAt } from './openCity';
export { Y_PAVED, Y_ONEWAY, Y_NET } from './openCity';

/** The Poste Centrale in the world. */
export const YDE = { x: 30000, z: 0 };
/** The part of the town that is there, from the Poste Centrale (as in the builder). */
export const YDE_BOX = { x0: -8600, x1: 6600, z0: -8700, z1: 7800 };
/** Where a player arrives: Boulevard du 20 Mai, by the Poste Centrale (set on a lane when the streets are read). */
export const YDE_START = { x: YDE.x - 60, z: YDE.z - 40, heading: Math.PI * 0.75 };

/** The town's airport (Base aérienne 101, « Yaoundé Airport »): its real runway 03/21, 1,987 m, and its aprons (metres from the Poste Centrale). */
export const YDE_RUNWAY = { ax: -80, az: 3630, bx: 739, bz: 1804, half: 22.5 };
export const YDE_APRON: [number, number][] = [[110, 3202], [121, 3118], [105, 3128], [83, 3133], [40, 3114], [152, 2851], [166, 2843], [181, 2844], [214, 2862], [221, 2873], [226, 2890], [254, 2830], [234, 2838], [190, 2824], [185, 2818], [236, 2715], [148, 2677], [114, 2751], [-17, 3040], [-60, 3143], [-9, 3166], [9, 3137], [29, 3137], [77, 3161]];

/** The town (data/openCity.ts: the reading of its files, shared with Dakar). */
export const YAOUNDE = new OpenCity({ dir: 'yaounde', origin: YDE, box: YDE_BOX, level: levelAirport });

export const ydeReady = YAOUNDE.ready;
export const ydeFile = YAOUNDE.file;
export const ydeStreets = YAOUNDE.streets;
/** Inside the town's box (`margin`: that much further out). */
export const insideYaounde = YAOUNDE.inside;
/** Distance to the edge of the town's box, from inside. */
export const yaoundeEdgeDistance = YAOUNDE.edgeDistance;
/** Reads the town's files (`get`: a file of public/worlds/yaounde/). */
export const loadYaounde = (get: (name: string) => Promise<ArrayBuffer>) => YAOUNDE.load(get);

function levelAirport(h: Uint16Array, nx: number, nz: number, step: number, x0: number, z0: number) {
  const { ax, az, bx, bz } = YDE_RUNWAY, L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L, EASE = 110;
  const at = (s: number) => {
    const i = Math.round((az + uz * s - z0) / step) * nx + Math.round((ax + ux * s - x0) / step);
    return h[i];
  };
  const y0 = at(L * 0.12), slope = (at(L * 0.88) - y0) / (L * 0.76);
  for (let iz = 0; iz < nz; iz++) {
    const z = z0 + iz * step - az;
    if (z < bz - az - 300 || z > 300) continue;
    for (let ix = 0; ix < nx; ix++) {
      const x = x0 + ix * step - ax, s = x * ux + z * uz, d = x * uz - z * ux; // (d: towards the terminal)
      const out = (a: number, b: number, v: number) => Math.max(a - v, v - b, 0);
      const far = Math.min(Math.hypot(out(-60, L + 60, s), out(-50, 50, d)), Math.hypot(out(430, 1040, s), out(0, 212, d)));
      if (far >= EASE) continue;
      const k = 1 - far / EASE, w = k * k * (3 - 2 * k), i = iz * nx + ix;
      h[i] = Math.max(0, Math.round(h[i] + (y0 + (s - L * 0.12) * slope - h[i]) * w));
    }
  }
}


/** Height of the ground (0 until the town is read): flat triangles between the points of the relief, as drawn. */
export const yaoundeGroundHeight = YAOUNDE.groundHeight;
/** How green the ground is (0 bare … 1 forest), seen from the satellite. */
export const yaoundeGreen = YAOUNDE.green;
/** The streets passing within `r` of a point (more or less: by squares of 100 m). */
export const ydeStreetsNear = YAOUNDE.streetsNear;
/** The street nearest to a point (`max`: no further than that; `net`: open to cars only). */
export const ydeNearestStreet = YAOUNDE.nearestStreet;
/** The street a point is on (null: beside the streets). */
export const ydeStreetAt = YAOUNDE.streetAt;
export const ydeStreetName = YAOUNDE.streetName;
export const yaoundeLimit = YAOUNDE.limit;
/** How fast the cars really go by class (m/s), a little less on the earth roads. */
export const ydeFlow = YAOUNDE.flow;
/** Cars per kilometre of street at the busiest hours, by class: the boulevards are full, the lanes of the quarters nearly empty. */
export const YDE_CARS = [30, 46, 44, 36, 26, 7, 4, 0];
/** How busy the streets are, by the hour (the morning and evening rush, the quiet of the night). */
export function ydeRush(hour: number): number {
  const at = [0.12, 0.08, 0.06, 0.06, 0.12, 0.35, 0.75, 1, 0.95, 0.8, 0.75, 0.78, 0.85, 0.82, 0.78, 0.85, 0.95, 1, 1, 0.85, 0.65, 0.45, 0.3, 0.2];
  const h = ((hour % 24) + 24) % 24, i = Math.floor(h), t = h - i;
  return at[i] * (1 - t) + at[(i + 1) % 24] * t;
}

export interface YPlace { id: string; name: string; x: number; z: number }
/** The places of the town everyone knows (from the map's own points). Local metres. */
const PLACES: [string, string, number, number][] = [
  ['poste', 'Poste Centrale', 11.5205, 3.8607],
  ['cathedrale', 'Cathédrale Notre-Dame-des-Victoires', 11.5212, 3.8622],
  ['hilton', 'Hilton Yaoundé', 11.5161, 3.865],
  ['gare', 'Gare Voyageurs', 11.5258, 3.8707],
  ['reunification', 'Monument de la Réunification', 11.5134, 3.8526],
  ['mokolo', 'Marché Mokolo', 11.5, 3.8742],
  ['melen', 'Marché Melen', 11.493, 3.8595],
  ['congres', 'Palais des Congrès', 11.5005, 3.8916],
  ['sports', 'Palais polyvalent des Sports', 11.512, 3.874],
  ['febe', 'Hôtel Mont Fébé', 11.4933, 3.9135],
  ['mvolye', 'Basilique de Mvolyé', 11.5067, 3.838],
  ['uy1', 'Université de Yaoundé I', 11.5007, 3.8581],
  ['omnisport', 'Stade Ahmadou-Ahidjo', 11.5405, 3.885],
  ['mvogbetsi', 'Stade de Mvog-Betsi', 11.4854, 3.8635],
];
const KX = 111320 * Math.cos((3.8607 * Math.PI) / 180), KY = 110574;
export const YDE_PLACES: YPlace[] = PLACES.map(([id, name, lon, lat]) => ({ id: `YDE-${id}`, name, x: Math.round(YDE.x + (lon - 11.5205) * KX), z: Math.round(YDE.z - (lat - 3.8607) * KY) }));

/** Whose data this is (shown in the menu, as their licences ask). */
export const YDE_CREDITS = '© OpenStreetMap contributors · Overture Maps (ODbL) · Google Open Buildings (CC BY 4.0) · Microsoft ML Buildings (ODbL) · Copernicus DEM & Sentinel-2 © EU/ESA/DLR/Airbus · Poly Haven (CC0)';
