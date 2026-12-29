// The drivers at the gas stations (pure: no three.js): each car stopped at a
// pump has its driver out — round to the filler, the nozzle in, waiting, back
// in the car. Worked out from the cars at the pumps (TrafficSystem.pumpCars),
// so every game of a shared world shows the same. People drawn by the
// pedestrians' renderer (a police car's: Agent Lucas, OfficerModel), hoses by the stations' builder.
import { SIDEWALK_HEIGHT } from '../../data/world';
import { gasClerk, gasDriverState, gasFiller, gasHeading, gasPump, gasToWorld, type GasStationDef } from '../../data/gasStations';
import type { LocalPerson } from './ErablesLife';
import type { PumpCar } from './TrafficSystem';

export interface GasHose {
  /** From the pump to the car's filler (world). */
  ax: number; ay: number; az: number;
  bx: number; by: number; bz: number;
}
/** Steps (rad) per metre walked, as the walkers' (PeopleModels' WALK_PHASE_PER_M). */
const PHASE_PER_M = Math.PI / 0.6;

export class GasLife {
  people: LocalPerson[] = [];
  hoses: GasHose[] = [];

  /** Those behind the tills of `shops`. */
  static clerks(shops: { st: GasStationDef; id: number }[]): LocalPerson[] {
    return shops.map(({ st, id }) => {
      const c = gasClerk(st);
      return { id: 790_000 + id, x: c.x, y: SIDEWALK_HEIGHT, z: c.z, heading: c.heading, phase: 0, jog: false, moving: false, role: 'clerk' };
    });
  }

  /** `dims`: a car type's width and length. */
  update(cars: PumpCar[], dims: (type: PumpCar['type']) => { w: number; l: number; h: number }) {
    this.people.length = this.hoses.length = 0;
    for (const c of cars) {
      const { w, l } = dims(c.type);
      const d = gasDriverState(c.lane, c.stop, w, l, c.t, c.total);
      if (!d) continue;
      const p = gasToWorld(c.st, d.x, d.z);
      const who: LocalPerson = {
        id: 800_000 + c.id, x: p.x, y: SIDEWALK_HEIGHT, z: p.z, heading: gasHeading(c.st, d.heading),
        phase: d.walked * PHASE_PER_M, jog: false, moving: d.moving, role: c.type === 'police' ? 'officer' : 'driver', reach: d.filling,
      };
      this.people.push(who);
      if (!d.filling) continue;
      const f = gasFiller(c.lane, c.stop, w, l), q = gasPump(c.lane, c.stop);
      const a = gasToWorld(c.st, q.x, q.z - 0.3), b = gasToWorld(c.st, f.x, f.z + 0.12);
      this.hoses.push({ ax: a.x, ay: SIDEWALK_HEIGHT + 1.55, az: a.z, bx: b.x, by: SIDEWALK_HEIGHT + 0.92, bz: b.z });
      if (who.role === 'officer') who.grip = { x: b.x, y: SIDEWALK_HEIGHT + 0.94, z: b.z };
    }
  }
}
