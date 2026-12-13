// The city's snowplow depot: a block of its own (no building of the city
// there) in the north-east of the city, with a garage hall at the back (three
// doors onto the yard), a salt dome, and the yard in front where the snowplows
// wait between the snowfalls. When their work is over the snowplows drive back
// here: along the street to the south of the block (z = -420) going west, they
// turn in at the gate. Pure data (no three.js): the builder, the traffic, the
// map and the tests use it.

/** The block (centre) and its name. */
export const PLOW_DEPOT = { x: 450, z: -450, name: 'Centre de déneigement' };
/** The street in front (its z), the gate (x) and the lane the plows come in by (z: the north side, going west). */
export const PLOW_DEPOT_STREET = PLOW_DEPOT.z + 30;
export const PLOW_DEPOT_GATE = { x: PLOW_DEPOT.x, z: PLOW_DEPOT.z + 18 };
export const PLOW_DEPOT_LANE_Z = PLOW_DEPOT_STREET - 7;
/** The junctions either side of the gate: the plows come from the east one going west, past the gate. */
export const PLOW_DEPOT_APPROACH = { x: PLOW_DEPOT.x + 30, z: PLOW_DEPOT_STREET };
export const PLOW_DEPOT_PAST = { x: PLOW_DEPOT.x - 30, z: PLOW_DEPOT_STREET };
/** Where the plows wait in the yard (world), facing the street (heading 0: +z). */
export const PLOW_DEPOT_BAYS: { x: number; z: number; heading: number }[] = [-9, 0, 9].map((dx) => ({ x: PLOW_DEPOT.x + dx, z: PLOW_DEPOT.z + 3, heading: 0 }));
/** The garage hall: x / z from the block's centre, its height. */
export const PLOW_DEPOT_HALL = { x0: -15, x1: 15, z0: -17, z1: -5, h: 7.5 };
/** The salt dome (world centre, radius). */
export const PLOW_DEPOT_DOME = { x: PLOW_DEPOT.x + 13.5, z: PLOW_DEPOT.z + 12, r: 3.6 };

const near = (a: number, b: number) => Math.abs(a - b) < 1;
/** The depot's block (no building on it). */
export const isDepotBlock = (bx: number, bz: number) => near(PLOW_DEPOT.x, bx) && near(PLOW_DEPOT.z, bz);
/** A plow going home is at the gate: on the street's north half (going west), level with it. */
export const atDepotGate = (x: number, z: number) => Math.abs(x - PLOW_DEPOT_GATE.x) < 4 && z <= PLOW_DEPOT_STREET && z > PLOW_DEPOT_STREET - 12;
