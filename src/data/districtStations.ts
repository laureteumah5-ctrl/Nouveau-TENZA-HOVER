// The TENZA charging stations outside the city: in the Quartier des Cèdres (on
// the free corner of a crossing), in Les Érables (by the avenue, on Rue des
// Peupliers) and on the Route du Mont Givré (each in its own lay-by, and one on
// the summit's plateau). The same station as the city's (two terminals, a sign,
// a hologram) under a canopy, its front towards the street.
import type { ChargingStationDef } from './stations';
import { DISTRICT_STATION_R, RES_STATIONS_LOCAL, resWorld } from './residential';
import { ER_STATIONS_LOCAL, erWorld } from './erables';
import { MT_CHARGE_LAYBYS, MT_CHARGE_OFF, MT_FLANK, MT_PLATEAU, mtFrame } from './mountain';

export { DISTRICT_STATION_R };
const KW = 350;

const mountain = (): ChargingStationDef[] => {
  const out = MT_CHARGE_LAYBYS.map((l, i): ChargingStationDef => {
    const f = mtFrame(l.s);
    return {
      id: `STATION-MT-${i + 1}`, name: `Station Mont Givré · km ${Math.round(l.s / 1000)}`, x: f.x + f.rx * MT_CHARGE_OFF, z: f.z + f.rz * MT_CHARGE_OFF,
      type: 'district', maxKw: KW, facing: Math.atan2(-f.rx, -f.rz),
    };
  });
  // the summit: across the road's arrival from the kerbside posts, before the wash
  const u = MT_FLANK.u, n = MT_FLANK.n, x = MT_PLATEAU.x - u.x * 25 - n.x * 21, z = MT_PLATEAU.z - u.z * 25 - n.z * 21;
  out.push({ id: 'STATION-MT-TOP', name: 'Station du Sommet', x, z, type: 'district', maxKw: KW, facing: Math.atan2(MT_PLATEAU.x - x, MT_PLATEAU.z - z) });
  return out;
};

export const DISTRICT_STATIONS: ChargingStationDef[] = [
  ...RES_STATIONS_LOCAL.map((s): ChargingStationDef => ({ id: s.id, name: s.name, ...resWorld(s.x, s.z), type: 'district', maxKw: KW, facing: s.facing })),
  ...ER_STATIONS_LOCAL.map((s): ChargingStationDef => ({ id: s.id, name: s.name, ...erWorld(s.x, s.z), type: 'district', maxKw: KW, facing: s.facing })),
  ...mountain(),
];

/** In front of a district station, under its canopy: where a rider stops to charge (between the terminals and the street). */
export const districtStationFront = (st: ChargingStationDef, d = 1.5) => ({ x: st.x + Math.sin(st.facing ?? 0) * d, z: st.z + Math.cos(st.facing ?? 0) * d });
