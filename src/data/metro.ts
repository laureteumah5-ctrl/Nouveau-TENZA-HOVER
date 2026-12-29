// The TENZA metro: one underground line, a loop through every town and
// district of the map. Its entrances stand on the pavements; the tunnel and
// its 3D stations are built apart from the streets (the ground of the map has
// one height per point), in a closed strip of land nobody rides on, METRO.
// One cell of the strip per station, the same length for all, repeated along
// x; the end of the last cell meets the start of the first one.
// Pure data (no import from the map: world.ts reads it).

export type MetroZone = 'city' | 'a1' | 'cedres' | 'erables' | 'mont';
export interface MetroStation {
  id: string;
  name: string;
  zone: MetroZone;
  /** The entrance on the street: the middle of its shelter, the way one comes out of it (heading). */
  x: number;
  z: number;
  heading: number;
}

const P = Math.PI;
/** An entrance on a city block's pavement (its centre given), facing north. */
const block = (id: string, name: string, bx: number, bz: number): MetroStation => ({ id, name, zone: 'city', x: bx - 15.2, z: bz - 12, heading: P });

/** The stations in the order of the line (eastbound), a loop. */
export const METRO_STATIONS: MetroStation[] = [
  block('M-LAKE', 'Clark / Lake', 30, -150),
  block('M-WASHINGTON', 'Washington', 270, -30),
  block('M-VANBUREN', 'State / Van Buren', 150, 270),
  block('M-ADAMS', 'Adams', 30, 150),
  block('M-SUD', 'Porte Sud', 330, 390),
  block('M-WILLIS', 'Willis / Monroe', -270, 90),
  block('M-OUEST', 'Pulsar', -390, 150),
  block('M-NORD', 'Saturne', -210, -390),
  block('M-TITAN', 'Titan', 390, -270),
  { id: 'M-CHENES', name: 'Aire des Chênes', zone: 'a1', x: 1957.64, z: 4761.27, heading: 5.11 },
  { id: 'M-PLAINE', name: 'Aire de la Plaine', zone: 'a1', x: 5838.28, z: 9446.77, heading: 1.86 },
  // (on the grass between the gas station, whose cars drive out along its side, and the chargers)
  { id: 'M-ERABLES', name: 'Les Érables', zone: 'erables', x: 8984.2, z: 11800, heading: P / 2 },
  { id: 'M-PEUPLIERS', name: 'Les Peupliers', zone: 'erables', x: 9421, z: 11911, heading: -P / 2 },
  { id: 'M-SOMMET', name: 'Sommet du Mont Givré', zone: 'mont', x: 14507.6, z: 8392.6, heading: 1.4866 },
  { id: 'M-HETRES', name: 'Les Hêtres', zone: 'cedres', x: -5315.5, z: -24728, heading: -P / 2 },
  { id: 'M-MAGNOLIAS', name: 'Les Magnolias', zone: 'cedres', x: -3963, z: -23622, heading: P },
  { id: 'M-EPINETTES', name: 'Les Épinettes', zone: 'cedres', x: -5346.5, z: -22444, heading: P / 2 },
  { id: 'M-CHARMES', name: 'Les Charmes', zone: 'cedres', x: -6723, z: -21250, heading: 0 },
  { id: 'M-CEDRES', name: 'Porte des Cèdres', zone: 'cedres', x: -5315.5, z: -20116, heading: -P / 2 },
  { id: 'M-AIRE-N', name: 'Aire des Cèdres', zone: 'a1', x: -1548.14, z: -11248.86, heading: 2.29 },
];
export const METRO_COLOR: Record<MetroZone, number> = { city: 0x0ea5e9, a1: 0xf59e0b, cedres: 0x22c55e, erables: 0xf43f5e, mont: 0xa78bfa };
const N = METRO_STATIONS.length;

/** The strip: the middle of the first cell, the length of a cell, the middle of the platforms across, the height of their floor. */
export const METRO = { x: -8600, step: 140, z: 7000, y: 3 };
/** The length of the loop (m). */
export const METRO_LENGTH = N * METRO.step;
/** Across the strip (m from its middle): platform edge (screen doors), train, tunnel wall; the ceiling over the floor. */
export const METRO_BOX = { edge: 4.6, train0: 4.85, train1: 7.65, wall: 8.3, ceiling: 4.4, half: 26 };
/** The stairs up, at both ends of the platform (from its middle), and the gates before them. */
export const METRO_STAIRS = { x0: 20.6, x1: 26, half: 1.7, gates: 17.4 };
/** A trip's price ($), taken by the gates on the way in; the ticket is good till one goes out after riding. */
export const METRO_FARE = 3;
/** The ways through the gates: their middles across the platform, half their width. */
export const METRO_GATES = { ways: [-3.375, -2.025, -0.675, 0.675, 2.025, 3.375], half: 0.555 };
/** The entrance's shelter: along its way out (u) and across (v), the point where one goes in and comes out. */
export const METRO_ENTRANCE = { u0: -2.2, u1: 1.6, half: 1.25, front: 3 };
/** A train: half its length, where its doors are (from its middle), half a door, the room inside (from the strip's middle). */
export const METRO_TRAIN = { half: 18, doors: [-15, -9, -3, 3, 9, 15], door: 0.8, in0: 5.35, in1: 6.65, inX: 17.1, ceiling: 2.45 };
/** From one station to the next (s): the stop, then the way. */
export const METRO_LEG = { stop: 10, ride: 12, total: 22, open: 0.9, close: 8.6, accel: 4 };

/** The strip goes on past its two ends (m): a train going round the loop is still whole there. */
export const METRO_SPARE = 24;
export const inMetro = (x: number, z: number) =>
  Math.abs(z - METRO.z) <= METRO_BOX.wall + 1.5 && x >= METRO.x - METRO.step - METRO_SPARE && x <= METRO.x + METRO_LENGTH + METRO_SPARE;

const mod = (a: number, n: number) => ((a % n) + n) % n;
/** The cell (station) at a place of the strip, not wrapped (−1 … N). */
export const metroCellAt = (x: number) => Math.round((x - METRO.x) / METRO.step);
export const metroStation = (cell: number): MetroStation => METRO_STATIONS[mod(cell, N)];
export const metroCellX = (cell: number) => METRO.x + cell * METRO.step;

/** The point before an entrance (one goes in there on foot, and comes out there). */
export function metroFront(st: MetroStation, u = METRO_ENTRANCE.front, v = 0): { x: number; z: number; heading: number } {
  const s = Math.sin(st.heading), c = Math.cos(st.heading);
  return { x: st.x + s * u + c * v, z: st.z + c * u - s * v, heading: st.heading };
}
/** The entrance one stands before (its index), or −1. */
export function metroEntranceAt(x: number, z: number, reach = 2.1): number {
  return METRO_STATIONS.findIndex((st) => {
    const f = metroFront(st, 2.4);
    return Math.abs(f.x - x) < reach && Math.abs(f.z - z) < reach && Math.hypot(f.x - x, f.z - z) < reach;
  });
}
/** At the foot of one of the stairs up. */
export const atMetroStairs = (x: number, z: number) => {
  const lx = Math.abs(x - metroCellX(metroCellAt(x)));
  return inMetro(x, z) && Math.abs(z - METRO.z) < METRO_STAIRS.half + 0.7 && lx > METRO_STAIRS.x0 - 2 && lx < METRO_STAIRS.x1;
};
/** Where one stands having come down: at the foot of the stairs, facing the platform. */
export const metroArrival = (i: number) => ({ x: metroCellX(i) - METRO_STAIRS.x0 + 0.9, z: METRO.z, heading: P / 2 });
/** How far one is from the row of gates of their end of the platform (m; > 0 on the stairs' side). */
export const metroGateSide = (x: number) => Math.abs(x - metroCellX(metroCellAt(x))) - METRO_STAIRS.gates;
/** Where a place of the strip is on the map: before the entrance of its station (else the place itself). */
export function metroStreet(x: number, z: number): { x: number; z: number; heading?: number } {
  return inMetro(x, z) ? metroFront(metroStation(metroCellAt(x))) : { x, z };
}

// ---------------------------------------------------------------------------------------------
// The timetable: a function of the clock only, so all the players see the same
// trains. On each track every train leaves its station at the same moment;
// the two tracks are half a turn apart.
// ---------------------------------------------------------------------------------------------
/** 1: the track on +z, trains going to the next station of the list; −1: the other one, the other way. */
export type MetroTrack = 1 | -1;

/** How far along its way a train is after `t` s of ride (0 … 1): it pulls away, runs, brakes. */
export function metroProgress(t: number): number {
  const { ride: T, accel: a } = METRO_LEG, v = 1 / (T - a);
  if (t <= 0) return 0;
  if (t >= T) return 1;
  // (smooth speed: a half-cosine up, a half-cosine down)
  const up = (u: number) => v * (u / 2 - (a / (2 * P)) * Math.sin((P * u) / a));
  if (t < a) return up(t);
  if (t > T - a) return 1 - up(T - t);
  return v * (a / 2 + t - a);
}

export interface MetroPhase {
  /** How many legs have been run since the start of the clock. */
  leg: number;
  /** Time in the leg (s). */
  t: number;
  /** Of the way to the next station (0 while stopped). */
  p: number;
  /** The doors: 0 shut … 1 open. */
  doors: number;
  /** Speed (m/s). */
  speed: number;
}
export function metroPhase(track: MetroTrack, clock: number): MetroPhase {
  const { stop, total, open, close } = METRO_LEG;
  const c = clock + (track < 0 ? total / 2 : 0), leg = Math.floor(c / total), t = c - leg * total;
  const p = metroProgress(t - stop);
  const doors = Math.max(0, Math.min(1, (t - open) / 0.8, (close + 0.8 - t) / 0.8));
  const speed = t > stop ? ((metroProgress(t - stop + 0.02) - metroProgress(t - stop - 0.02)) / 0.04) * METRO.step : 0;
  return { leg, t, p, doors, speed };
}
/** The trains of a track by their number (0 … N−1): where the middle of one is along the strip. */
export function metroTrainX(track: MetroTrack, train: number, clock: number): number {
  const f = metroPhase(track, clock);
  return metroCellX(mod(train + track * f.leg, N)) + track * f.p * METRO.step;
}
/** The train at (or leaving) a station. */
export const metroTrainAt = (track: MetroTrack, cell: number, clock: number) => mod(cell - track * metroPhase(track, clock).leg, N);
/** Seconds before a train of a track opens its doors at any station (0: open now). */
export function metroWait(track: MetroTrack, clock: number): number {
  const f = metroPhase(track, clock);
  return f.t < METRO_LEG.close ? 0 : METRO_LEG.total - f.t + METRO_LEG.open;
}

// ---------------------------------------------------------------------------------------------
// The furniture of a platform (the same in every station) and its people
// ---------------------------------------------------------------------------------------------
/** Solid things of a platform, from its middle: half sizes, height. */
export const METRO_FURNITURE: { kind: 'column' | 'bench' | 'machine' | 'gate' | 'map' | 'stairs'; x: number; z: number; hx: number; hz: number; h: number }[] = [
  ...[-1, 1].flatMap((k) => [
    ...[4.5, 12].flatMap((x) => [-1.9, 1.9].map((z) => ({ kind: 'column' as const, x: k * x, z, hx: 0.24, hz: 0.24, h: 4.4 }))),
    { kind: 'bench' as const, x: k * 8.2, z: 0, hx: 1.5, hz: 0.5, h: 0.95 },
    ...[-1, 1].map((s) => ({ kind: 'machine' as const, x: k * 25.5, z: s * 3.2, hx: 0.4, hz: 1.05, h: 2 })),
    ...[-3, -2, -1, 0, 1, 2, 3].map((i) => ({ kind: 'gate' as const, x: k * METRO_STAIRS.gates, z: i * 1.35, hx: 0.65, hz: 0.12, h: 1 })),
    { kind: 'stairs' as const, x: k * (METRO_STAIRS.x0 + METRO_STAIRS.x1) / 2, z: 0, hx: (METRO_STAIRS.x1 - METRO_STAIRS.x0) / 2, hz: METRO_STAIRS.half + 0.15, h: 4.4 },
  ]),
  { kind: 'map', x: 0, z: 0, hx: 1.6, hz: 0.12, h: 2.4 },
];

export interface MetroPerson { id: number; x: number; z: number; heading: number; walked: number; moving: boolean; task: 'wait' | 'ride' | 'out' }
type Pt = [number, number];
/** The lane kept free along each side of the platform, for walking from the gates to the doors. */
const LANE = 3.38, WALK = 1.5;
function along(path: Pt[], d: number): { x: number; z: number; heading: number; end: boolean } {
  let left = d;
  for (let i = 1; i < path.length; i++) {
    const [ax, az] = path[i - 1], [bx, bz] = path[i], l = Math.hypot(bx - ax, bz - az), h = Math.atan2(bx - ax, bz - az);
    if (left < l) return { x: ax + ((bx - ax) * left) / l, z: az + ((bz - az) * left) / l, heading: h, end: false };
    left -= l;
    if (i === path.length - 1) return { x: bx, z: bz, heading: h, end: true };
  }
  return { x: path[0][0], z: path[0][1], heading: 0, end: true };
}
/** The doors used by those who get on at leg `leg` (two people a track: those getting off use the two others). */
const doorOf = (leg: number, j: number) => METRO_TRAIN.doors[mod(leg, 2) ? (j ? 3 : 2) : j ? 4 : 1];

/**
 * The people of a station's platform and of the train of a track there (or
 * leaving it), places in the strip: they come down, wait, get on when the
 * doors open, ride to the next station, get off and go up. From the clock
 * only. `cell`: not wrapped.
 */
export function metroPeople(track: MetroTrack, cell: number, clock: number): MetroPerson[] {
  const f = metroPhase(track, clock), cx = metroCellX(cell), out: MetroPerson[] = [], sign = track;
  const idOf = (from: number, leg: number, j: number) => 810_000 + mod(from * 7919 + leg * 104729 + j * 31 + (track > 0 ? 0 : 50_021), 100_000);
  const put = (id: number, base: number, p: { x: number; z: number; heading: number }, walked: number, moving: boolean, task: MetroPerson['task']) =>
    out.push({ id, x: base + p.x, z: METRO.z + p.z, heading: p.heading, walked, moving, task });
  const face = sign > 0 ? 0 : P;
  const trainX = cx + track * f.p * METRO.step;
  for (const j of [0, 1]) {
    const side = j ? 1 : -1;
    const spotOf = (leg: number): Pt => [doorOf(leg, j) + side * 1.35, sign * LANE];
    const inside = (leg: number): Pt => [doorOf(leg, j) + side * 1.1, sign * 6.1];
    // (those who will get on at the next stop: down the stairs, through the gates, to their place)
    if (f.t >= METRO_LEG.close) {
      const leg = f.leg + 1, d = (f.t - METRO_LEG.close) * WALK * 1.15;
      const p = along([[side * 19.6, sign * 2.03], [side * 16.4, sign * 2.03], [side * 15.2, sign * LANE], spotOf(leg)], d);
      put(idOf(cell, leg, j), cx, p.end ? { ...p, heading: face } : p, d, !p.end, 'wait');
    }
    // (those of this stop: they wait, then get on; once the doors shut they ride)
    {
      const leg = f.leg, dx = doorOf(leg, j), d = Math.max(0, f.t - 2 - j * 0.3) * WALK;
      const p = along([spotOf(leg), [dx, sign * 4.0], [dx, sign * 5.7], inside(leg)], d);
      const waiting = d <= 0;
      put(idOf(cell, leg, j), p.end ? trainX : cx, waiting || p.end ? { ...p, heading: face } : p, d, !waiting && !p.end, p.end ? 'ride' : 'wait');
    }
    // (those who got on at the station before: off, and up the stairs)
    {
      const leg = f.leg - 1, dx = doorOf(leg, j), d = Math.max(0, f.t - 1.4 - j * 0.3) * WALK * 1.1;
      const path: Pt[] = [inside(leg), [dx, sign * 5.7], [dx, sign * 4.0], [dx + side * 1.2, sign * LANE], [side * 15.2, sign * LANE], [side * 16.4, sign * 2.03], [side * 19.6, sign * 2.03]];
      const p = along(path, d);
      if (!p.end) put(idOf(cell - track, leg, j), cx, d > 0 ? p : { ...p, heading: face }, d, d > 0, d > 0 ? 'out' : 'ride');
    }
  }
  // (two more, riding all along)
  const n = metroTrainAt(track, cell, clock);
  for (const j of [0, 1]) put(910_000 + (track > 0 ? 0 : 200) + n * 2 + j, trainX, { x: j ? 13 : -6.2, z: sign * 6.35, heading: face + (j ? 0.6 : P) }, 0, false, 'ride');
  return out;
}

// ---------------------------------------------------------------------------------------------
// The walls a rider cannot cross in a train, at the platform's edge
// ---------------------------------------------------------------------------------------------
export interface MetroAboard { track: MetroTrack; train: number }
/** Half the width of someone on foot. */
const BODY = 0.3;
/** Whether the doors let one through (else they push back). */
export const metroDoorsPass = (f: MetroPhase) => f.doors > 0.6;
/**
 * Keeps someone on foot in the train (or lets them out by its open doors);
 * someone on the platform is only stopped by the screen doors' colliders.
 * Returns the train they are in after that, or null.
 */
export function metroHold(pos: { x: number; z: number }, clock: number): MetroAboard | null {
  const dz = pos.z - METRO.z, az = Math.abs(dz), track: MetroTrack = dz > 0 ? 1 : -1, B = METRO_TRAIN;
  if (!inMetro(pos.x, pos.z) || az <= METRO_BOX.edge + 0.12) {
    // (in the doorway when the doors shut: back on the platform)
    if (inMetro(pos.x, pos.z) && az > METRO_BOX.edge - 0.4 && Math.abs(pos.x - metroCellX(metroCellAt(pos.x))) < METRO_BOX.half && !metroDoorsPass(metroPhase(track, clock))) pos.z = METRO.z + track * (METRO_BOX.edge - 0.4);
    return null;
  }
  const f = metroPhase(track, clock);
  // (the train they are in: the nearest of that track)
  const cell = Math.round((pos.x - METRO.x - track * f.p * METRO.step) / METRO.step), tx = metroCellX(cell) + track * f.p * METRO.step;
  let lx = Math.max(-B.inX, Math.min(B.inX, pos.x - tx)), z = Math.min(az, B.in1);
  if (z < B.in0) {
    const door = metroDoorsPass(f) ? B.doors.find((d) => Math.abs(lx - d) < B.door + 0.25) : undefined;
    // (against the wall beside a door: they stay in; well in the doorway: kept between its sides)
    if (door === undefined || (z > B.in0 - 0.25 && Math.abs(lx - door) > B.door - BODY + 0.1)) z = B.in0;
    else lx = Math.max(door - B.door + BODY, Math.min(door + B.door - BODY, lx));
  }
  pos.x = tx + lx;
  pos.z = METRO.z + track * z;
  return { track, train: metroTrainAt(track, cell, clock) };
}
