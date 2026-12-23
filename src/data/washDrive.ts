// The ways of the cars and of the NPC riders through the self-service washes
// (data/cityWash): in the city, a right turn from the street to the south into
// a bay, out at the back into the street to the north (as at the gas
// stations); in the Quartier des Cèdres, a right turn from the avenue into a
// bay, then round the back of the canopy and back onto the avenue.
// Points are given from the site's centre (x east, z south) unless said.
// Pure data (no three.js): the traffic, the NPCs, the builder and the tests use it.
import { CITY_WASH_BAYS, CITY_WASH_BAY_Z, CITY_WASH_SITES, CITY_WASH_STATIONS, RES_WASH_SITES, RES_WASH_STATIONS } from './cityWash';
import { GAS_RAMP, GAS_HOLD_X, type GasStationDef } from './gasStations';
import type { WashStation } from './mountain';

type P = { x: number; z: number };
/** A wash as the traffic sees it: a gas station's frame (dir 3: its cars come along +z going -x), its bays. */
export interface WashDrive extends GasStationDef {
  wash: true;
  /** In the Quartier des Cèdres. */
  res: boolean;
  bays: WashStation[];
}
const drives = (sites: { x: number; z: number; name: string }[], stations: WashStation[], prefix: string, res: boolean): WashDrive[] =>
  sites.map((s, k) => ({ id: `${prefix}-${k}`, name: s.name, x: s.x, z: s.z, dir: 3, wash: true, res, bays: stations.slice(k * 3, k * 3 + 3) }));
export const CITY_WASH_DRIVES = drives(CITY_WASH_SITES, CITY_WASH_STATIONS, 'WASH-CITY', false);
export const RES_WASH_DRIVES = drives(RES_WASH_SITES, RES_WASH_STATIONS, 'WASH-RES', true);
export const WASH_DRIVES: WashDrive[] = [...CITY_WASH_DRIVES, ...RES_WASH_DRIVES];
export const isWashDrive = (st: GasStationDef): st is WashDrive => 'wash' in st;

/** The avenue of a district site: its kerb and the lane next to it (z); the pavement's inner edge. */
export const RES_WASH_KERB_Z = 19.7;
export const RES_WASH_LANE_Z = 21.95;
export const RES_WASH_WALK_Z = 17.2;
/** Where the cars come out of a district site (x), beside the canopy. */
export const RES_WASH_OUT_X = 14.2;
const CITY_LANE_Z = 23;
/** The city's hover lane, half next to the kerb. */
const CITY_HOVER_Z = 18.8;
/** Beside the kerb of the avenue: the hoverboarders of the district. */
export const RES_WASH_RIDER_Z = 20.5;
const TURN_R = 5.8;
/** Where (x from the centre) a rider turns off for a bay. */
export const riderTurnX = (bay: number): number => CITY_WASH_BAYS[bay] + 4;

/** A quarter turn round (cx, cz), radius r, from angle a0 to a1 (0: +x, π/2: +z). */
const arc = (cx: number, cz: number, r: number, a0: number, a1: number, n = 8): P[] =>
  Array.from({ length: n + 1 }, (_, k) => {
    const a = a0 + ((a1 - a0) * k) / n;
    return { x: cx + r * Math.cos(a), z: cz + r * Math.sin(a) };
  });
const H = Math.PI / 2;
/** Off a lane going west at z = `lane` (radius r) into the bay at x = `bx`, to its middle. */
const turnIn = (bx: number, lane: number, r: number): P[] => [...arc(bx + r, lane - r, r, H, 2 * H), { x: bx, z: CITY_WASH_BAY_Z }];
/** From the middle of a bay round the back of the canopy (radius r) and south beside it, to z = `hold`. */
const roundBack = (bx: number, r: number, hold: number): P[] => [
  { x: bx, z: CITY_WASH_BAY_Z }, ...arc(bx + r, -2.5, r, 2 * H, 3 * H), ...arc(RES_WASH_OUT_X - r, -2.5, r, 3 * H, 4 * H), { x: RES_WASH_OUT_X, z: hold },
];
const at = (s: P, pts: P[]): P[] => pts.map((p) => ({ x: s.x + p.x, z: s.z + p.z }));

/** Where (x from the centre) a car turns off the lane for a bay. */
export const washTurnX = (bay: number): number => CITY_WASH_BAYS[bay] + TURN_R;
/** A car's way from the lane to a bay (world). */
export const washArrivePath = (st: WashDrive, bay: number): P[] => at(st, turnIn(CITY_WASH_BAYS[bay], st.res ? RES_WASH_LANE_Z : CITY_LANE_Z, TURN_R));
/** A car's way from a bay to the street (world); `hold`: the point where it waits for a gap. */
export function washLeavePath(st: WashDrive, bay: number): { pts: P[]; hold: number } {
  const bx = CITY_WASH_BAYS[bay], r = TURN_R;
  if (st.res) {
    // (its nose short of the pavement)
    const pts = roundBack(bx, 4.3, 14), R = 5;
    const hold = pts.length - 1;
    pts.push(...arc(RES_WASH_OUT_X - R, RES_WASH_LANE_Z - R, R, 0, H), { x: RES_WASH_OUT_X - R - 3, z: RES_WASH_LANE_Z });
    return { pts: at(st, pts), hold };
  }
  const pts: P[] = [{ x: bx, z: CITY_WASH_BAY_Z }, { x: bx, z: GAS_HOLD_X }, ...arc(bx + r, r - CITY_LANE_Z, r, 2 * H, 3 * H)];
  // (never far past the stop line of the junction ahead)
  pts.push({ x: Math.max(bx + r + 1, Math.min(bx + r + 4.5, 10.8)), z: -CITY_LANE_Z });
  return { pts: at(st, pts), hold: 1 };
}
/** A rider's way into a bay (world), off the hover lane of the city, or off the kerb side of the avenue. */
export const riderWashIn = (st: WashDrive, bay: number, lane = st.res ? RES_WASH_RIDER_Z : CITY_HOVER_Z): P[] => at(st, turnIn(CITY_WASH_BAYS[bay], lane, 4));
/** ... and out again: into the hover lane of the street to the north, or round the back onto the avenue; `hold`: where they wait for a gap. */
export function riderWashOut(st: WashDrive, bay: number, lane = st.res ? RES_WASH_RIDER_Z : -CITY_HOVER_Z): { pts: P[]; hold: number } {
  const bx = CITY_WASH_BAYS[bay], r = 4;
  if (st.res) {
    const pts = roundBack(bx, 3.6, 15.6);
    const hold = pts.length - 1;
    pts.push(...arc(RES_WASH_OUT_X - r, lane - r, r, 0, H));
    return { pts: at(st, pts), hold };
  }
  return { pts: at(st, [{ x: bx, z: CITY_WASH_BAY_Z }, { x: bx, z: -11 }, ...arc(bx + r, lane + r, r, 2 * H, 3 * H)]), hold: 1 };
}

/** The wash whose site holds this point (world), if any. */
export function washDriveAt(x: number, z: number, m = 18): WashDrive | null {
  for (const s of WASH_DRIVES) if (Math.abs(x - s.x) <= m && Math.abs(z - s.z) <= m) return s;
  return null;
}
/** The bay a car or a board stands in, in its middle (world point), if any. */
export function washBayAt(x: number, z: number, reach = 0.8): { st: WashDrive; bay: number } | null {
  const st = washDriveAt(x, z);
  if (!st) return null;
  const bay = st.bays.findIndex((b) => Math.abs(b.x - x) < reach && Math.abs(b.z - z) < reach);
  return bay < 0 ? null : { st, bay };
}
/** Height of a car at a point of a wash (0 in the street, `slab` on the site and the pavement, the dropped kerbs' slope in between). */
export function washCarHeight(x: number, z: number, slab: number): number {
  for (const s of WASH_DRIVES) {
    const dx = x - s.x, dz = z - s.z;
    if (Math.abs(dx) > 20 || Math.abs(dz) > 22) continue;
    // how far in from the kerb
    const d = s.res ? RES_WASH_KERB_Z - dz : 18 - Math.max(Math.abs(dx), Math.abs(dz));
    return slab * Math.max(0, Math.min(1, (d + GAS_RAMP) / GAS_RAMP));
  }
  return 0;
}
/** Seconds a car is washed, from its id (the same in every game of a shared world). */
export function washTimeOf(id: number): number {
  const s = Math.sin(id * 57.3 + 2.2) * 43758.5453;
  return 12 + (s - Math.floor(s)) * 10;
}
