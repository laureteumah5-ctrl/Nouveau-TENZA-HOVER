// Kerbside charging posts along the city streets, on top of the plaza stations
// and the highway rest areas: a slim post on the pavement at the kerb, right
// next to the hover lane (the rider stops in the hover lane to plug in).
// Laid out on a diagonal lattice of blocks (about one every 130 m), never on
// the blocks along the ring road (STOP signs there) nor on plaza blocks. On
// its block side a post stands 12 m from the middle, clear of the lamp, tree,
// bin, hydrant, subway entrance and corner signal pole of the street furniture
// (see CityBuilder).
import { BLOCK_COORDS, BLOCK_SIZE, CITY_HALF, hash2, isPlazaBlock, streetName } from './world';
import { CHARGING_STATIONS, STATION_INTERACT_RADIUS, type ChargingStationDef } from './stations';
import { STORE_CHARGERS } from './store';
import { LOT_POSTS, TENZA_LOTS, lotHeading, lotToWorld } from './parking';
import { DISTRICT_CHARGERS } from './districtChargers';

/** Distance of a post from its block centre (the kerb is at 18 m, the hover lane at 19.4 m). */
export const CURB_POST_OFFSET = 17.1;
/** Along the block side, from its middle. */
export const CURB_POST_ALONG = 12;
/** Kerbside posts are reached from the hover lane or the pavement next to them. */
export const CURB_INTERACT_RADIUS = 3.6;

function buildCurbChargers(): ChargingStationDef[] {
  const out: ChargingStationDef[] = [];
  BLOCK_COORDS.forEach((bx, i) => {
    BLOCK_COORDS.forEach((bz, j) => {
      if ((i + 2 * j) % 5 !== 2) return;
      if (Math.abs(bx) >= CITY_HALF - BLOCK_SIZE || Math.abs(bz) >= CITY_HALF - BLOCK_SIZE) return;
      if (isPlazaBlock(bx, bz)) return;
      // Block side: 0 = south (+z), 1 = north (-z), 2 = east (+x), 3 = west (-x)
      const side = Math.floor(hash2(bx, bz, 91) * 4);
      const o = CURB_POST_OFFSET, a = CURB_POST_ALONG;
      const [x, z, facing] = side === 0 ? [bx + a, bz + o, 0] : side === 1 ? [bx + a, bz - o, Math.PI]
        : side === 2 ? [bx + o, bz + a, Math.PI / 2] : [bx - o, bz + a, -Math.PI / 2];
      const street = side < 2 ? streetName(true, bz + (side === 0 ? 30 : -30)) : streetName(false, bx + (side === 2 ? 30 : -30));
      const fast = hash2(bx, bz, 92) < 0.3;
      out.push({ id: `CURB-${out.length + 1}`, name: `Borne ${street}`, x, z, type: 'curb', maxKw: fast ? 150 : 22, facing, street });
    });
  });
  return out;
}

export const CURB_CHARGERS: ChargingStationDef[] = buildCurbChargers();

/**
 * The posts of the TENZA car parks (data/parking.ts): two each, at the inner
 * end of each group of hoverboard bays, facing the walkway between them.
 * Posts like the kerbside ones (reached from the bays and the walkway).
 */
export const LOT_CHARGERS: ChargingStationDef[] = TENZA_LOTS.flatMap((lot) => LOT_POSTS.map((p, i): ChargingStationDef => {
  const w = lotToWorld(lot, p.x, p.z);
  return { id: `${lot.id}-C${i + 1}`, name: `Borne ${lot.name}`, x: w.x, z: w.z, type: 'curb', maxKw: 50, facing: lotHeading(lot, p.x < 0 ? Math.PI / 2 : -Math.PI / 2), street: lot.name };
}));

/** Every charging point: plaza stations, highway rest areas, kerbside posts, the TENZA car parks' posts, the posts outside the city (Cèdres, Érables, Mont Givré) and the TENZA Stores (workshop, charging corner). */
export const ALL_CHARGERS: ChargingStationDef[] = [...CHARGING_STATIONS, ...CURB_CHARGERS, ...LOT_CHARGERS, ...DISTRICT_CHARGERS, ...STORE_CHARGERS];

/**
 * The charging point in the garage of the player's home (data/homePlan.ts
 * `charger`): for its owner only, wherever their home is — so it is not among
 * ALL_CHARGERS (its place here is not used).
 */
export const HOME_CHARGER: ChargingStationDef = { id: 'HOME-CHARGER', name: 'TENZA Home', x: 0, z: 0, type: 'curb', maxKw: 150 };

export function getChargerById(id: string | undefined | null): ChargingStationDef | undefined {
  if (!id) return undefined;
  if (id === HOME_CHARGER.id) return HOME_CHARGER;
  return ALL_CHARGERS.find((s) => s.id === id);
}

/** Radius (m) inside which the rider can use this charger. */
export function chargerRadius(st: ChargingStationDef): number {
  // (a store's zones are its workshop and charging corner: data/store.ts storeZoneLocal)
  if (st.type === 'store') return 0;
  return st.type === 'curb' ? CURB_INTERACT_RADIUS : STATION_INTERACT_RADIUS;
}

/** Nearest charger of any kind (straight-line distance). */
export function findNearestCharger(x: number, z: number): { station: ChargingStationDef; dist: number } {
  let best = ALL_CHARGERS[0], bestD = Infinity;
  for (const s of ALL_CHARGERS) {
    const d = Math.hypot(s.x - x, s.z - z);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return { station: best, dist: bestD };
}
