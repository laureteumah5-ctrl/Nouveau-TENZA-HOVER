// Traffic light timing shared by the rendered signals, the traffic AI, the
// pedestrians and the autopilot (pure function of time, so every system sees
// the same colour), and the STOP signs of the junctions without lights.
//
// Fixed-time plan like an urban junction controller:
//   north-south green 20 s → amber 3 s → all red 2 s →
//   east-west green 20 s → amber 3 s → all red 2 s   (50 s cycle)
// Junctions are coordinated in a "green wave": at the traffic speed (≈ 42 km/h)
// a vehicle travelling south or east keeps meeting green lights, the other
// directions get the usual mix. Pedestrians start crossing only while the
// cross traffic still has enough red time left for them to reach the far kerb.
//
// Junctions without lights are on the ring road round the city (|x| or |z| =
// 600). The ring road has priority: the streets that meet it, and the access
// road coming in from the highway at the east gate, have a STOP sign. Its
// corners are bends (nobody stops).
import { BLOCK_SIZE, CITY_HALF, ROAD_HALF } from '../../data/world';

export const SIGNAL_GREEN = 20; // s
export const SIGNAL_AMBER = 3; // s
export const SIGNAL_ALL_RED = 2; // s
const PHASE = SIGNAL_GREEN + SIGNAL_AMBER + SIGNAL_ALL_RED; // one direction
export const SIGNAL_CYCLE = PHASE * 2; // seconds
/** Speed of the green wave (m/s). */
export const SIGNAL_WAVE_SPEED = 11.7;

/** 'flash': the junction is switched to flashing amber (out of service / at night): give way, then go. */
export type SignalColor = 'green' | 'yellow' | 'red' | 'flash';
export type SignalAxis = 'ns' | 'ew';

/** Position of intersection (ix, iz) in its cycle at `time` (0 … SIGNAL_CYCLE). */
function cycleTime(ix: number, iz: number, time: number): number {
  const offset = -(ix + iz) / SIGNAL_WAVE_SPEED;
  return (((time + offset) % SIGNAL_CYCLE) + SIGNAL_CYCLE) % SIGNAL_CYCLE;
}

// ---------------------------------------------------------------------------------------------
// Junction controllers
// ---------------------------------------------------------------------------------------------
// Each junction near the player has its own controller (the others follow the
// fixed plan above, which is also where a controller starts from, so nothing
// jumps). Its cycle runs through six phases:
//   0 north-south green → 1 north-south amber → 2 all red →
//   3 east-west green   → 4 east-west amber   → 5 all red
// so two crossing directions never have green together. It adapts to the
// traffic: a green is held longer (up to +12 s) while cars keep coming and
// nobody waits on the other road, and ends early (after 8 s at least) when
// nobody comes any more and someone waits across — never while a pedestrian
// is still on the crossing of the road that would get the green. A junction
// can also be switched to flashing amber (out of service; the outer streets
// from 1 h to 5 h at night): everyone gives way, then goes.

/** A green lasts at least this long, and can be held this much longer (s). */
export const SIGNAL_MIN_GREEN = 8;
export const SIGNAL_MAX_EXTEND = 12;

export interface JunctionController {
  ix: number;
  iz: number;
  /** 0 … 5 (see above), and the time spent in it (s). */
  phase: number;
  t: number;
}
export interface JunctionDemand {
  /** Vehicles (and the rider) coming to the junction along each axis, within ~60 m. */
  ns: number;
  ew: number;
  /** Pedestrians on the crossings of the road carrying each axis's traffic. */
  walkNS?: number;
  walkEW?: number;
}

const jkey = (ix: number, iz: number) => `${ix},${iz}`;
const controllers = new Map<string, JunctionController>();
const flashing = new Set<string>();
const nightFlashing = new Set<string>();

const GREEN_PHASE: Record<SignalAxis, number> = { ns: 0, ew: 3 };
const nominal = (phase: number) => (phase % 3 === 0 ? SIGNAL_GREEN : phase % 3 === 1 ? SIGNAL_AMBER : SIGNAL_ALL_RED);

/** A controller in step with the fixed plan at `time`. */
export function controllerAt(ix: number, iz: number, time: number): JunctionController {
  let local = cycleTime(ix, iz, time), phase = 0;
  while (local >= nominal(phase)) {
    local -= nominal(phase);
    phase = (phase + 1) % 6;
  }
  return { ix, iz, phase, t: local };
}

/** Is junction (ix, iz) flashing amber? */
export function isFlashing(ix: number, iz: number): boolean {
  const k = jkey(ix, iz);
  return flashing.has(k) || nightFlashing.has(k);
}
/** Switch junction (ix, iz) to flashing amber (out of service) or back to its lights. */
export function setJunctionFlashing(ix: number, iz: number, on: boolean) {
  if (on) flashing.add(jkey(ix, iz));
  else flashing.delete(jkey(ix, iz));
}
/** The outer streets flash at night (1 h → 5 h): their junctions at 420 m and more from the centre. */
export function nightFlashes(ix: number, iz: number, hour: number): boolean {
  return hour >= 1 && hour < 5 && Math.max(Math.abs(ix), Math.abs(iz)) >= 420 && hasSignal(ix, iz);
}

/**
 * Keep a controller for every junction within `radius` of (px, pz) (made in
 * step with the fixed plan), drop the far ones, set the night flashing.
 */
export function controlJunctions(px: number, pz: number, time: number, hour = 12, radius = 420) {
  const B = 60;
  const x0 = Math.ceil((px - radius) / B) * B, x1 = Math.floor((px + radius) / B) * B;
  const z0 = Math.ceil((pz - radius) / B) * B, z1 = Math.floor((pz + radius) / B) * B;
  for (const [k, c] of controllers) {
    if (Math.abs(c.ix - px) > radius + 120 || Math.abs(c.iz - pz) > radius + 120) controllers.delete(k);
  }
  nightFlashing.clear();
  for (let ix = x0; ix <= x1; ix += B) {
    for (let iz = z0; iz <= z1; iz += B) {
      if (!hasSignal(ix, iz)) continue;
      const k = jkey(ix, iz);
      if (!controllers.has(k)) controllers.set(k, controllerAt(ix, iz, time));
      if (nightFlashes(ix, iz, hour)) nightFlashing.add(k);
    }
  }
}
/** Forget every controller and flashing junction (tests, a new game). */
export function resetJunctions() {
  controllers.clear();
  flashing.clear();
  nightFlashing.clear();
}
export function junctionController(ix: number, iz: number): JunctionController | undefined {
  return controllers.get(jkey(ix, iz));
}
export const junctionCount = () => controllers.size;

/** One step of a controller: `dt` seconds, with the traffic waiting / coming now. */
export function stepController(c: JunctionController, dt: number, d: JunctionDemand) {
  c.t += dt;
  if (c.phase % 3 === 0) {
    const own: SignalAxis = c.phase === 0 ? 'ns' : 'ew', other: SignalAxis = own === 'ns' ? 'ew' : 'ns';
    const mine = d[own], theirs = d[other];
    // (pedestrians still crossing the road that would get the green)
    const walkers = (other === 'ns' ? d.walkNS : d.walkEW) ?? 0;
    const gapOut = c.t >= SIGNAL_MIN_GREEN && mine === 0 && theirs > 0 && walkers === 0;
    const hold = c.t < SIGNAL_GREEN || (mine > 0 && theirs === 0 && c.t < SIGNAL_GREEN + SIGNAL_MAX_EXTEND);
    if (gapOut || !hold) {
      c.phase = (c.phase + 1) % 6;
      c.t = 0;
    }
  } else if (c.t >= nominal(c.phase)) {
    c.phase = (c.phase + 1) % 6;
    c.t = 0;
  }
}
/** Step every controller (`demandOf`: the traffic at a junction). */
export function tickJunctions(dt: number, demandOf: (ix: number, iz: number) => JunctionDemand) {
  for (const c of controllers.values()) stepController(c, dt, demandOf(c.ix, c.iz));
}

/** Where `axis` stands in controller c: its colour, the time before it changes, before its next green. */
function fromController(c: JunctionController, axis: SignalAxis): { color: SignalColor; left: number; toGreen: number } {
  const g = GREEN_PHASE[axis];
  const rest = Math.max(0, nominal(c.phase) - c.t);
  if (c.phase === g) return { color: 'green', left: Math.max(0.5, rest), toGreen: 0 };
  if (c.phase === g + 1) return { color: 'yellow', left: rest, toGreen: rest + SIGNAL_ALL_RED + nominal(g + 3) + SIGNAL_AMBER + SIGNAL_ALL_RED };
  // red: the rest of this phase, then the phases up to our green (at their nominal length)
  let toGreen = rest;
  for (let p = (c.phase + 1) % 6; p !== g; p = (p + 1) % 6) toGreen += nominal(p);
  return { color: 'red', left: toGreen, toGreen };
}

/** Colour seen by traffic moving along the given axis at intersection (ix, iz). */
export function getSignal(ix: number, iz: number, axis: SignalAxis, time: number): SignalColor {
  if (flashing.size + nightFlashing.size && isFlashing(ix, iz)) return 'flash';
  const c = controllers.size ? controllers.get(jkey(ix, iz)) : undefined;
  if (c) return fromController(c, axis).color;
  const t = cycleTime(ix, iz, time);
  const local = axis === 'ns' ? t : (t + PHASE) % SIGNAL_CYCLE; // east-west runs half a cycle later
  if (local < SIGNAL_GREEN) return 'green';
  if (local < SIGNAL_GREEN + SIGNAL_AMBER) return 'yellow';
  return 'red';
}

/** Seconds before the colour seen along `axis` changes (a red: before the next green; flashing: no change). */
export function signalTimeLeft(ix: number, iz: number, axis: SignalAxis, time: number): number {
  if (flashing.size + nightFlashing.size && isFlashing(ix, iz)) return Infinity;
  const c = controllers.size ? controllers.get(jkey(ix, iz)) : undefined;
  if (c) return fromController(c, axis).left;
  const t = cycleTime(ix, iz, time);
  const local = axis === 'ns' ? t : (t + PHASE) % SIGNAL_CYCLE;
  if (local < SIGNAL_GREEN) return SIGNAL_GREEN - local;
  if (local < SIGNAL_GREEN + SIGNAL_AMBER) return SIGNAL_GREEN + SIGNAL_AMBER - local;
  return SIGNAL_CYCLE - local;
}

/** Seconds before traffic along `axis` gets the green light (0 while it is green, or flashing). */
export function timeToGreen(ix: number, iz: number, axis: SignalAxis, time: number): number {
  if (flashing.size + nightFlashing.size && isFlashing(ix, iz)) return 0;
  const c = controllers.size ? controllers.get(jkey(ix, iz)) : undefined;
  if (c) return fromController(c, axis).toGreen;
  const t = cycleTime(ix, iz, time);
  const local = axis === 'ns' ? t : (t + PHASE) % SIGNAL_CYCLE;
  return local < SIGNAL_GREEN ? 0 : SIGNAL_CYCLE - local;
}

/**
 * The pedestrian light of the crossings over the road carrying `traffic`:
 * 'walk' while that traffic is red with at least `clearance` seconds of red
 * left (time to reach the far kerb), 'dont' otherwise, 'off' when the
 * junction is flashing (cross when the road is clear).
 */
export type PedLight = 'walk' | 'dont' | 'off';
export function pedSignal(ix: number, iz: number, traffic: SignalAxis, time: number, clearance: number): PedLight {
  if (flashing.size + nightFlashing.size && isFlashing(ix, iz)) return 'off';
  return getSignal(ix, iz, traffic, time) === 'red' && signalTimeLeft(ix, iz, traffic, time) >= clearance ? 'walk' : 'dont';
}

/** Junction (ix, iz) controlled by traffic lights (every junction inside the ring road). */
export function hasSignal(ix: number, iz: number): boolean {
  return Math.abs(ix) < CITY_HALF - 0.5 && Math.abs(iz) < CITY_HALF - 0.5;
}

/** STOP sign for traffic moving along `axis` ('ns' = along z) at junction (ix, iz). */
export function hasStopSign(ix: number, iz: number, axis: 'ns' | 'ew'): boolean {
  const ex = Math.abs(ix) >= CITY_HALF - 0.5, ez = Math.abs(iz) >= CITY_HALF - 0.5;
  if (ex === ez) return false; // lights inside, bends at the corners
  return ez ? axis === 'ns' : axis === 'ew';
}

export interface StopApproach {
  ix: number;
  iz: number;
  /** Heading of the traffic that stops (forward = (sin h, cos h)). */
  heading: number;
  /** Coming in by the access road (outside the city) rather than from a street. */
  ramp: boolean;
}

/** Every approach with a STOP sign: 76 streets meeting the ring road + the access road at the east gate. */
export function stopApproaches(): StopApproach[] {
  const out: StopApproach[] = [];
  const H = CITY_HALF;
  for (let k = -H + 60; k <= H - 60; k += 60) {
    for (const sg of [1, -1]) {
      // Junction on the south (+z) / north (-z) side: the street runs along z
      out.push({ ix: k, iz: sg * H, heading: sg > 0 ? 0 : Math.PI, ramp: false });
      // East (+x) / west (-x) side: the street runs along x
      out.push({ ix: sg * H, iz: k, heading: sg > 0 ? Math.PI / 2 : -Math.PI / 2, ramp: false });
      // (the east gate: coming in from the highway by the access road)
      if (k === 0 && sg > 0) out.push({ ix: H, iz: 0, heading: -Math.PI / 2, ramp: true });
    }
  }
  return out;
}

/**
 * A rider going from `a` to `b` (one frame) along a street of the city: did it
 * enter a junction at a red light? (Amber and flashing lights: no.)
 */
export function ranRedLight(a: { x: number; z: number }, b: { x: number; z: number }, time: number): boolean {
  const dx = b.x - a.x, dz = b.z - a.z, alongX = Math.abs(dx) > Math.abs(dz);
  const s0 = alongX ? a.x : a.z, s1 = alongX ? b.x : b.z, lat = alongX ? b.z : b.x, dir = Math.sign(s1 - s0);
  const road = Math.round(lat / BLOCK_SIZE) * BLOCK_SIZE;
  if (!dir || Math.abs(lat - road) > ROAD_HALF) return false;
  // (the junction's edge: where its cross street begins)
  const at = Math.round((s1 + dir * ROAD_HALF) / BLOCK_SIZE) * BLOCK_SIZE, edge = at - dir * ROAD_HALF;
  if ((s0 - edge) * dir >= 0 || (s1 - edge) * dir < 0) return false;
  const ix = alongX ? at : road, iz = alongX ? road : at;
  return hasSignal(ix, iz) && getSignal(ix, iz, alongX ? 'ew' : 'ns', time) === 'red';
}

/**
 * A red light (or an amber the rider can still stop for) ahead of a rider at
 * (x, z) riding along a street of the city at `speed` (m/s, heading `heading`):
 * the "ATTENTION : FEU ROUGE" warning. Only a warning: nothing is held back.
 */
export function redLightAhead(x: number, z: number, heading: number, speed: number, time: number): { ix: number; iz: number; dist: number } | null {
  if (speed < 2 || Math.max(Math.abs(x), Math.abs(z)) > CITY_HALF) return null;
  const fx = Math.sin(heading), fz = Math.cos(heading);
  const alongX = Math.abs(fx) > 0.85;
  if (!alongX && Math.abs(fz) < 0.85) return null;
  const s = alongX ? x : z, dir = Math.sign(alongX ? fx : fz), lat = alongX ? z : x;
  const road = Math.round(lat / BLOCK_SIZE) * BLOCK_SIZE;
  if (Math.abs(lat - road) > ROAD_HALF) return null;
  const nextI = dir > 0 ? Math.ceil((s + 0.5) / BLOCK_SIZE) * BLOCK_SIZE : Math.floor((s - 0.5) / BLOCK_SIZE) * BLOCK_SIZE;
  const dist = (nextI - dir * (ROAD_HALF + 4.6) - s) * dir;
  if (dist < -1 || dist > Math.max(24, speed * 3.2)) return null;
  const ix = alongX ? nextI : road, iz = alongX ? road : nextI;
  if (!hasSignal(ix, iz)) return null;
  const c = getSignal(ix, iz, alongX ? 'ew' : 'ns', time);
  return c === 'red' || (c === 'yellow' && (speed * speed) / (2 * 3.2) < dist + 0.6) ? { ix, iz, dist } : null;
}
