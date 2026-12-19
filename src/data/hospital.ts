// The city's hospital, Hôpital TENZA: a block of its own downtown, just west
// of the start (no building of the city there). A white four-storey building
// at the back of the block, its entrance under a canopy facing the street to
// the south (+z), a forecourt in front. Riders who died come out here (their
// bill answered); on foot at the entrance desk, E: the injuries cared for.
// Pure data (no three.js): the builder, the engine, the map and the tests use it.

/** The block (centre) and its name. */
export const CITY_HOSPITAL = { x: -90, z: 30, name: 'Hôpital TENZA' };
/** The building: x / z from the block's centre, its height. */
export const HOSPITAL_BUILDING = { x0: -16, x1: 16, z0: -17, z1: 1, h: 16 };
/** The entrance (world): the middle of the front, under the canopy. */
export const HOSPITAL_DOOR = { x: CITY_HOSPITAL.x, z: CITY_HOSPITAL.z + HOSPITAL_BUILDING.z1 };
/** On foot this near the entrance: the desk (care for the injuries). */
export const HOSPITAL_DESK_REACH = 4.5;
/** Where one comes out after the hospital (world, heading 0: facing the street, +z). */
export const HOSPITAL_EXIT = { x: CITY_HOSPITAL.x, z: CITY_HOSPITAL.z + 8, heading: 0 };

const near = (a: number, b: number) => Math.abs(a - b) < 1;
/** The hospital's block (no building of the city on it). */
export const isHospitalBlock = (bx: number, bz: number) => near(CITY_HOSPITAL.x, bx) && near(CITY_HOSPITAL.z, bz);
/** At the entrance desk (on foot, in front of the doors). */
export const atHospitalDesk = (x: number, z: number) =>
  Math.abs(x - HOSPITAL_DOOR.x) < HOSPITAL_DESK_REACH && z >= HOSPITAL_DOOR.z - 0.5 && z < HOSPITAL_DOOR.z + HOSPITAL_DESK_REACH;
