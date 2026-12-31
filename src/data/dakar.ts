// Dakar, life size, from the same open data as Yaoundé (scripts/yaounde/build.py
// dakar): its streets, buildings, relief, the satellite's ground and the ocean
// round the Cap-Vert peninsula. Read and drawn as Yaoundé is (data/openCity.ts,
// world/YaoundeBuilder.ts); its own cars and people (engine/DakarTraffic.ts …).
//
// Frame: metres from lon -17.4, lat 14.72 (x east, z south), moved to DKR.
// Heights: metres above the sea's floor drawn under the water (the sea: DKR_SEA).
import { OpenCity, Y_NET, Y_ONEWAY, Y_PAVED, type P } from './openCity';

/** lon -17.4, lat 14.72 in the world. */
export const DKR = { x: -70000, z: 0 };
/** The part of the peninsula that is there (from Almadies to Guédiawaye, down to the Plateau), from DKR. */
export const DKR_BOX = { x0: -15500, x1: 7400, z0: -8700, z1: 7100 };
/** The Place de l'Indépendance (the Plateau's centre). */
export const DKR_PLATEAU = { x: DKR.x - 3451, z: DKR.z + 5585 };
/** Where a player arrives the first time: by the Place de l'Indépendance (put on a street once read). */
export const DKR_START = { x: DKR_PLATEAU.x + 40, z: DKR_PLATEAU.z, heading: Math.PI / 2 };
/** The water's surface (m): the land is drawn from there up, the sea's floor under it. */
export const DKR_SEA = 3;
export const DAKAR_CREDITS = '© OpenStreetMap contributors · Overture Maps (ODbL) · Google Open Buildings (CC BY 4.0) · Microsoft ML Buildings (ODbL) · Copernicus DEM & Sentinel-2 © EU/ESA/DLR/Airbus · Poly Haven (CC0)';

/** The airport Léopold-Sédar-Senghor (Yoff): its real runway 03/21, 3,490 m, its apron and terminal (local metres). */
export const DKR_RUNWAY = { ax: -8735, az: -4154, bx: -8285, bz: -698, half: 22.5 };
export const DKR_APRON: [number, number][] = [[-10040, -2650], [-9390, -2425], [-9290, -2440], [-9130, -2600], [-9960, -2850], [-10060, -2760]];
/** The terminal: its middle, along its front, in depth; its front (to the street) faces north-north-west. */
export const DKR_TERMINAL = { x: -9734, z: -2835, w: 172, d: 46, heading: Math.atan2(0.28, -0.96) };

export const DAKAR = new OpenCity({ dir: 'dakar', origin: DKR, box: DKR_BOX, level: levelDakar });

/** The sea at its level (the floor drawn DKR_SEA under it); the runway and the apron on one even ground. */
function levelDakar(h: Uint16Array, nx: number, nz: number, step: number, x0: number, z0: number, sea: Uint8Array | null) {
  const S = DKR_SEA * 100;
  for (let i = 0; i < h.length; i++) h[i] = sea?.[i] ? 0 : Math.min(65535, h[i] + S);
  const at = (x: number, z: number) => h[Math.max(0, Math.min(nz - 1, Math.round((z - z0) / step))) * nx + Math.max(0, Math.min(nx - 1, Math.round((x - x0) / step)))];
  const { ax, az, bx, bz, half } = DKR_RUNWAY, L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L;
  const y0 = at(ax + ux * L * 0.1, az + uz * L * 0.1), y1 = at(ax + ux * L * 0.9, az + uz * L * 0.9), slope = (y1 - y0) / (L * 0.8);
  // (the apron and the terminal: the mean of the ground there)
  const ring = [...DKR_APRON];
  let sum = 0, cnt = 0;
  for (const [x, z] of ring) { sum += at(x, z); cnt++; }
  const flat = sum / cnt, EASE = 120;
  const inRing = (x: number, z: number) => {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, zi] = ring[i], [xj, zj] = ring[j];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
    }
    return c;
  };
  const T = DKR_TERMINAL;
  for (let iz = 0; iz < nz; iz++) {
    const z = z0 + iz * step;
    if (z < Math.min(az, bz) - 400 || z > Math.max(az, bz) + 400) continue;
    for (let ix = 0; ix < nx; ix++) {
      const x = x0 + ix * step;
      if (x < -10700 || x > -7700) continue;
      const i = iz * nx + ix;
      if (sea?.[i]) continue;
      const s = (x - ax) * ux + (z - az) * uz, d = (x - ax) * uz - (z - az) * ux;
      const out = (a: number, b: number, v: number) => Math.max(a - v, v - b, 0);
      const fr = Math.hypot(out(-80, L + 80, s), out(-half - 60, half + 60, d));
      if (fr < EASE) {
        const k = 1 - fr / EASE, w = k * k * (3 - 2 * k), y = y0 + (Math.max(0, Math.min(L, s)) - L * 0.1) * slope;
        h[i] = Math.max(S, Math.round(h[i] + (y - h[i]) * w));
        continue;
      }
      // (the apron, the terminal and a little round them)
      const near = inRing(x, z) || Math.hypot(x - T.x, z - T.z) < T.w / 2 + 40;
      const fa = near ? 0 : Math.min(...ring.map(([px, pz]) => Math.hypot(x - px, z - pz)), Math.hypot(x - T.x, z - T.z) - T.w / 2 - 40);
      if (fa < EASE) {
        const k = 1 - fa / EASE, w = k * k * (3 - 2 * k);
        h[i] = Math.max(S, Math.round(h[i] + (flat - h[i]) * w));
      }
    }
  }
}

export const dakarReady = DAKAR.ready;
export const insideDakar = DAKAR.inside;
/** On land (false at sea and outside the town). */
export const dakarLandAt = (x: number, z: number): boolean => insideDakar(x, z) && !DAKAR.seaAt(x, z);
/** Distance to what one cannot pass: the shore, or the edge of the box. */
export function dakarEdgeDistance(x: number, z: number): number {
  if (!dakarLandAt(x, z)) return 0;
  for (const r of [12, 25, 50]) for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) if (DAKAR.seaAt(x + dx * r, z + dz * r)) return r / 2;
  return Math.min(1000, DAKAR.edgeDistance(x, z));
}
export const dakarGroundHeight = DAKAR.groundHeight;
/** The way by the streets, as points (null: none). */
export const dakarRoute = (from: P, to: P): P[] | null => DAKAR.route(from, to);
export const dakarRoadPoint = (from: P, random: () => number = Math.random, min = 250, max = 1000): P | null => DAKAR.roadPoint(from, random, min, max);

/** A street for the cars and the people: class (0 the widest … 7 a path), 1 paved | 2 one-way (along its points) | 4 open to cars, its width. */
export interface DakarRoadSegment {
  kind: number;
  flags: number;
  width: number;
  points: { x: number; z: number }[];
}
export function dakarRoadsNear(x: number, z: number, reach: number): DakarRoadSegment[] {
  const st = DAKAR.streets();
  if (!st) return [];
  const out: DakarRoadSegment[] = [];
  for (const e of DAKAR.streetsNear(x, z, reach)) {
    const points: P[] = [];
    for (let i = st.from[e]; i < st.from[e + 1]; i++) points.push({ x: st.px[i], z: st.pz[i] });
    out.push({ kind: st.k[e], flags: (st.fl[e] & Y_PAVED ? 1 : 0) | (st.fl[e] & Y_ONEWAY ? 2 : 0) | (st.fl[e] & Y_NET ? 4 : 0), width: st.half[e] * 2, points });
  }
  return out;
}

/** The places everyone knows (from the open maps' own points; local metres from DKR). */
const PLACES: [string, string, number, number][] = [
  ['independance', "Place de l'Indépendance", -3451, 5585],
  ['gare', 'Gare de Dakar', -3591, 4914],
  ['sandaga', 'Marché Sandaga', -4068, 5529],
  ['cathedrale', 'Cathédrale du Souvenir africain', -4051, 6042],
  ['mosquee', 'Grande Mosquée de Dakar', -4582, 4633],
  ['mcn', 'Musée des Civilisations Noires', -3776, 4708],
  ['hopital', 'Hôpital Principal', -3723, 6388],
  ['ucad', 'Université Cheikh Anta Diop', -6896, 3652],
  ['colobane', 'Gare Routière de Colobane', -4619, 2509],
  ['stade', 'Stade Léopold Sédar Senghor', -5589, -2963],
  ['phare', 'Phare des Mamelles', -10966, -419],
  ['divinite', 'Mosquée de la Divinité', -9739, 470],
  ['yoff', 'Grande Mosquée de Yoff', -8265, -4404],
  ['pikine', 'Grande Mosquée de Pikine', 845, -4983],
];
export const DKR_PLACES = PLACES.map(([id, name, x, z]) => ({ id: `DKR-${id}`, name, x: DKR.x + x, z: DKR.z + z }));
