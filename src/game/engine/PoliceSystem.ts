// The police after the rider: what it sees (speeding past a radar or near a
// police car, red lights, hits), the stars (systems/Wanted), and the cars that chase.
// A car on its beat near the offence takes up the chase; others arrive by the
// road behind the rider, one per star. At five stars every police car on duty
// round there drops its beat and joins in, and more arrive. They follow the rider's own way (its
// trail, so they pass wherever it passed), straight at the rider once near and
// in view, round the cars in their way; the rider stopped, they surround it:
// held there, an officer gets out of his car, runs up and arrests it
// (PoliceOfficer). They are solid: the scenery, the cars
// and the people stop them (or they go round); stuck, they back up and take the
// road. They never come or go in the rider's sight. The cars themselves belong to the
// traffic (drawn, solid, on the maps, seen by the autopilot and the NPCs).
// They look for the rider as described (PoliceDescription): other clothes, another
// board, and they no longer know where to go. Too slow on the motorway, the
// first patrol that sees the rider pulls them over for a check (IdentityCheck); a
// chase for speeding, or on the motorway, ends with the same check, not at once
// with the handcuffs.
import { passesRadar, radarAhead, radarsNear, type Radar } from '../../data/radars';
import { HW_LANE_OFFSETS, hwFrame, hwLaneAtOffset, hwPoint, hwProject, onOuterRoad } from '../../data/highway';
import { speedLimitAt } from '../../data/speedLimits';
import { getSurfaceKind } from '../../data/world';
import { MAX_STARS, commit, fromMemory, isKnown, isSpeeding, noWanted, patrolGone, spotted, tickWanted, toMemory, type Offence, type Wanted, type WantedMemory } from '../../systems/Wanted';
import { CUFF_SECS, PoliceOfficer, cuffCues, type OfficerWorld } from './PoliceOfficer';
import { boxPush, carsOverlap, halfSpan } from './carBox';
import { acrossRoad, roadSideAt, sameSide, type RoadSide } from '../../data/roadSide';
import { planRoute, pickRoamTarget } from './RoutePlanner';
import type { PoliceCar } from './TrafficSystem';
import { PoliceDescription, RECOGNISE, type Appearance } from './PoliceDescription';
import { IdentityCheck, SLOW_CASE, SLOW_FINE, SlowWatch, highwayWay, isSerious, papersFirst, type CheckCase, type CheckOutcome, type SlowRide } from './IdentityCheck';

interface P { x: number; z: number }
interface NearCar { id?: number; late?: boolean; x: number; y?: number; z: number; heading: number; speed: number; l?: number; w?: number }
/** What the police needs of the traffic (TrafficSystem; a stand-in in the tests). */
export interface PoliceTraffic {
  policeOnBeat(x: number, z: number, r: number): PoliceCar[];
  chaseWith(id: number): boolean;
  chaseSpawn(x: number, y: number, z: number, heading: number, speed: number): number;
  chaseCar(id: number): PoliceCar | null;
  chaseMove(id: number, x: number, z: number, heading: number, speed: number, siren: boolean): void;
  chaseSiren(id: number): void;
  chaseEnd(id: number, how: 'join' | 'gone'): boolean;
  getNearby(x: number, z: number, r: number): NearCar[];
  /** A car of the traffic (there) was hit by one of the police. */
  chaseHit?(x: number, z: number): void;
}
/** What stops a police car. */
export interface PoliceWorld {
  /** Pushes a disc (`r` m, its underside at `y`) out of the scenery: moves `p`, true when it touched. */
  solid(p: P, r: number, y: number): boolean;
  /** The people on foot or on a board around there (never run over on purpose). */
  people(x: number, z: number, r: number): { x: number; z: number; heading: number; speed: number }[];
  /** Low things an officer on foot goes round (the rider's board set down). */
  things?(): { x: number; z: number; heading: number; l: number; w: number }[];
  /** Did a rider going from a to b enter a junction at a red light? */
  ranRed?(a: P, b: P): boolean;
}
export interface PoliceRider {
  x: number; y: number; z: number; heading: number; vx: number; vz: number;
  mounted: boolean; ragdoll: boolean;
  /** Dead, in a shop or a house, in a test drive…: not chased, not seen. */
  hidden: boolean;
  /** The autopilot drives (its bumps are not the rider's offences). */
  autopilot: boolean;
  /** How they look, clothes and board (the same object as long as nothing changes). */
  appearance?: Appearance;
  /** Their pace on the motorway. */
  slow?: SlowRide;
  /** Do they look like the photo of their identity card. */
  matches?: boolean;
}
/** What is heard of the officer: a car door, the handcuffs taken out, shut on a wrist. */
export type OfficerCue = 'door' | 'cuffs' | 'click';
export type PoliceEvent =
  | { type: 'offence'; offence: Offence; stars: number; fine: number; kmh?: number; limit?: number; radar?: Radar }
  | { type: 'lost'; returns: number }
  | { type: 'patrol' }
  /** Five stars: every police car on duty joins the chase. */
  | { type: 'all' }
  | { type: 'spotted'; stars: number }
  /** Out of its sight for a while, then found again: the chase starts again. */
  | { type: 'found'; stars: number }
  | { type: 'over' }
  /** They no longer look as described (`both`: neither the clothes nor the board), or do again. */
  | { type: 'looks'; what: 'changed' | 'back'; both: boolean }
  /** Too slow for the motorway: told before any patrol minds. */
  | { type: 'slow' }
  /** A check: pulled over; the fine (`photo`: not as on their card, a new one made); off the board; recognised; let go. */
  | { type: 'check'; what: 'start' | 'getoff' | 'photo' | 'known' | 'void' }
  | { type: 'check'; what: 'fine'; fine: number; photo: boolean; offences: Wanted['offences'] }
  | { type: 'arrested'; fine: number; stars: number; offences: Wanted['offences'] };

type Mode = 'chase' | 'search' | 'leave' | 'check';
interface Unit {
  id: number;
  mode: Mode;
  /** Where it is on the rider's trail (running number), -1: not on it yet. */
  ti: number;
  route: P[] | null;
  ri: number;
  replan: number;
  /** Since it changed mode (s); time stopped, or far behind (s). */
  t: number;
  stuck: number;
  far: number;
  /** It has been near the rider (until then it is on its way, however far). */
  near: boolean;
  /** Turning right round where it is (the way: +1, its heading grows; 0: not). */
  round: number;
  /** Backing up (s left); then by the road for a while, not across (s left). */
  back: number;
  /** The way it turns while it backs up (+1: its heading grows). */
  turn: number;
  road: number;
  /** Until the next crash counts (s). */
  hitT: number;
  /** Its officer had no way to the rider from there: not him again for a while (s). */
  shutIn: number;
  /** It no longer knows where to look: round the streets. */
  lost: boolean;
}

/** Top speed of the police by stars (km/h). */
export const POLICE_KMH = [60, 120, 145, 170, 200, 240];
/** Five stars: the cars on duty called from this far (m), those there at least, the most of them (all in all). */
export const ALL_REACH = 700, ALL_CARS = 8, MAX_CARS = 14;
/** Trail: a point every STEP m, this many kept. */
const STEP = 2.5, TRAIL = 260;
/** Cars arrive this far behind on the trail (m). */
const ARRIVE = 125;
/** The police sees this far (m): chasing, on its beat; the speed it can judge from its beat. */
export const SEE_CHASE = 90, SEE_BEAT = 60, SEE_SPEED = 45, SEE_KNOWN = 24;
/** Held this long (s), stopped by a police car: an officer gets out; no officer could get to the rider: arrested all the same. */
export const GET_OUT = 0.35, ARREST_ANYWAY = 14;
const ARREST_REACH = 9;
/** In view this long (s) before the police is sure; out of view this long before it has lost sight; found again after this long: told. */
const FIND = 0.4, FORGET = 1, FOUND_AFTER = 3;
/** Between two checks (s): once let go with a fine; when it came to nothing. */
export const CHECK_AGAIN = 150, CHECK_AGAIN_VOID = 45;
/** On the motorway it sees this far that a line of cars crawls behind someone (m). */
const SEE_SLOW = 130;
/** For a check it stops this far behind the rider (m). */
const BEHIND = 7.5;
const ACC = 7, BRAKE = 12, LAT = 10;
/** A police car against the scenery: three discs in a row, this far apart, this wide (m). */
const DISCS = [1.35, 0, -1.35], DISC_R = 0.95;
/** Against the other cars, the box it is (half its length and width, m). */
const HALF_L = 2.4, HALF_W = 1;
/** Nobody sees a car come or go from this far (m), nor behind a building from HIDDEN m. */
export const FAR_SIGHT = 230, HIDDEN = 60;
/** Behind a rider who brakes hard: harder still (m/s²). */
const BRAKE_HARD = 20;

const onRoad = (q: P) => getSurfaceKind(q.x, q.z) === 'road' || onOuterRoad(q.x, q.z);
/** The highway's central reservation between two points: no way across for a car. */
const barred = (a: P & { y?: number }, b: P & { y?: number }) => {
  const r = roadSideAt(a.x, a.z, 0, a.y), s = r?.split ? roadSideAt(b.x, b.z, 0, b.y) : null;
  return r !== null && s !== null && acrossRoad(r, s);
};
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** The speed (m/s) to have now for the bends coming on a way, from its point `i`: slow enough for each when it gets there. */
function bendSpeed(pts: P[], i: number, c: { x: number; z: number; speed: number }): number {
  const reach = 12 + (c.speed * c.speed) / (2 * 8), bit = Math.max(4, c.speed * 0.3);
  let best = Infinity, d = Math.hypot(pts[i].x - c.x, pts[i].z - c.z), a = pts[i], h: number | null = null;
  for (let k = i + 1; k < pts.length && d < reach; k++) {
    const q = pts[k], l = Math.hypot(q.x - a.x, q.z - a.z);
    if (l < bit && k < pts.length - 1) continue; // (over a few metres: a way is a string of short straight bits)
    const to = Math.atan2(q.x - a.x, q.z - a.z);
    if (h !== null) {
      const turn = Math.abs(wrap(to - h));
      if (turn > 0.1) best = Math.min(best, Math.sqrt(LAT / Math.min(0.24, turn / Math.max(4, l)) + 2 * 8 * Math.max(0, d - 4)));
    }
    [h, a, d] = [to, q, d + l];
  }
  return best;
}

export class PoliceSystem {
  wanted: Wanted = noWanted();
  units: Unit[] = [];
  events: PoliceEvent[] = [];
  /** Being arrested: 0 … 1 (1: the officer has the rider). */
  arrest = 0;
  /** The officer on foot, one at a time. */
  officer: PoliceOfficer | null = null;
  /** For how long the rider has been stopped by the police (s). */
  heldT = 0;
  private cues: OfficerCue[] = [];
  private feet: OfficerWorld = {
    cars: (x, z, r) => [...this.traffic.getNearby(x, z, r), ...(this.world?.things?.() ?? [])],
    solid: (q, r, y) => this.world?.solid(q, r, y) ?? false,
  };
  /** The police has the rider in view now, from their side of the road. */
  seen = false;
  /** In view only of police cars on the other side of the road: that does not count. */
  across = false;
  /** The rider's road and side of it (null: off the roads). */
  private side: RoadSide | null = null;
  /** How sure the police is of what it sees (0 … 1); it has had the rider in view since the first star. */
  private eye = 0;
  private met = false;
  /** What the police knows the rider looks like. */
  readonly desc = new PoliceDescription();
  /** Their pace on the motorway, and the check it may bring. */
  readonly slow = new SlowWatch();
  check: IdentityCheck | null = null;
  private checkGap = 0;
  /** Their papers were asked for already, or could not be: arrested without them for a while (s). */
  private asked = 0;
  /** Someone is to be pulled over on the motorway, going this way (0: nobody; TrafficSystem.patrolDue). */
  patrolDue: 0 | 1 | -1 = 0;
  /** The rider has just left a check (read and cleared by the engine: the chase's opening). */
  fled = false;
  /** Radars and police on (Settings). */
  enabled = true;
  /** The radar just passed too fast (it flashes): which, and since when (s). */
  flash: { radar: Radar; t: number } | null = null;
  private trail: { x: number; y: number; z: number }[] = [];
  /** Running number of trail[0]. */
  private base = 0;
  private last: P | null = null;
  private speedT = 0;
  private callT = 0;
  private sirenT = 0;
  private hitT = 0;

  /** `clear`: nothing solid between two points at the height of a car's roof. */
  constructor(private traffic: PoliceTraffic, private clear: (a: P, b: P, y: number) => boolean, private rnd: () => number = Math.random, private world: PoliceWorld | null = null) {}

  /** Police cars that ran into something since last asked (`v`: how hard, m/s). */
  private crashes: { x: number; y: number; z: number; v: number }[] = [];
  drainCrashes() {
    return this.crashes.splice(0);
  }

  /** The officer's sounds since last asked. */
  drainCues() {
    return this.cues.length ? this.cues.splice(0) : this.cues;
  }

  /** From a save (or another account's). */
  restore(m: WantedMemory | null | undefined) {
    this.reset();
    this.officer = null;
    this.wanted = fromMemory(m, this.rnd);
    this.desc.restore(this.wanted.returns ? m?.desc ?? null : null);
    this.checkGap = 0;
  }
  get memory(): WantedMemory | null {
    const m = toMemory(this.wanted);
    return m && this.desc.level > 0 && this.desc.known ? { ...m, desc: this.desc.known } : m;
  }
  /** Nothing owed any more (paid, or the police turned off): the rider is free, the cars go. */
  reset() {
    this.officer?.release();
    this.clearWanted();
  }
  private clearWanted() {
    this.wanted = noWanted();
    this.check = null;
    this.desc.clear();
    this.arrest = this.heldT = 0;
    this.speedT = 0;
    for (const u of this.units) this.leave(u);
  }
  get stars() {
    return this.wanted.stars;
  }
  /** The police knows where the rider is: in view, or still looking as described. */
  private get knows(): boolean {
    return this.desc.level === 0 || this.seen;
  }
  /** A patrol looks for the rider (no star yet). */
  get searching() {
    return this.units.some((u) => u.mode === 'search');
  }
  /** Its cars after the rider (the maps). */
  positions(): P[] {
    return this.units.filter((u) => u.mode !== 'leave').map((u) => this.traffic.chaseCar(u.id)).filter((c): c is PoliceCar => c !== null).map((c) => ({ x: c.x, z: c.z }));
  }
  /** The same, as cars (their heights, the ways they face). */
  cars(): PoliceCar[] {
    const out: PoliceCar[] = [];
    for (const u of this.units) {
      const c = u.mode !== 'leave' || this.officer?.unit === u.id ? this.traffic.chaseCar(u.id) : null;
      if (c) out.push(c);
    }
    return out;
  }
  drain(): PoliceEvent[] {
    if (!this.events.length) return this.events;
    const e = this.events;
    this.events = [];
    return e;
  }

  /** The rider ran into something (the rider's own speed, m/s; `id`: the police car hit). */
  hit(what: 'vehicle' | 'police' | 'person', impact: number, rider: PoliceRider) {
    const own = Math.hypot(rider.vx, rider.vz);
    if (!this.enabled || rider.hidden || rider.autopilot || this.hitT > 0 || impact < 2.5 || own < 1 || this.check?.holds) return;
    this.hitT = 2.5;
    this.offend(what);
  }

  private offend(o: Offence, over = 0, more: { kmh?: number; limit?: number; radar?: Radar } = {}) {
    const { fine, stars } = this.wanted;
    this.wanted = commit(this.wanted, o, over);
    this.events.push({ type: 'offence', offence: o, stars: this.wanted.stars, fine: this.wanted.fine - fine, ...more });
    if (stars < MAX_STARS && this.wanted.stars === MAX_STARS) this.events.push({ type: 'all' });
    // those looking for the rider have found it; a car near takes up the chase at once
    this.check = null;
    for (const u of this.units) if (u.mode === 'search' || u.mode === 'check') this.setMode(u, 'chase');
    this.callT = Math.min(this.callT, 0.4);
  }

  private setMode(u: Unit, m: Mode) {
    u.mode = m;
    u.t = 0;
    u.stuck = 0;
    u.route = null;
    u.replan = 0;
  }
  private leave(u: Unit) {
    if (u.mode !== 'leave') this.setMode(u, 'leave');
  }

  /** The rider seen from (x, z) within `r` m. */
  private sees(c: { x: number; z: number; y: number }, p: PoliceRider, r: number): boolean {
    const d = Math.hypot(c.x - p.x, c.z - p.z);
    if (d > r || Math.abs(c.y - p.y) > 12) return false;
    return d < 10 || this.clear(c, p, p.y + 2);
  }
  /** On the other side of the rider's road. */
  private over(c: PoliceCar): boolean {
    const it = this.side && roadSideAt(c.x, c.z, c.heading, c.y);
    return it !== null && acrossRoad(this.side!, it);
  }
  /** Placed to find the rider it sees: on their side of their road (the rider off the roads: from anywhere). */
  private finds(c: PoliceCar, p: PoliceRider): boolean {
    if (!this.side) return true;
    const d = Math.hypot(c.x - p.x, c.z - p.z);
    // (the rider stopped with the car right there, askew in a crossing or off the road: found too)
    if (d < ARREST_REACH && Math.hypot(p.vx, p.vz) < 3) return !this.over(c);
    const it = roadSideAt(c.x, c.z, c.heading, c.y);
    return it !== null && sameSide(this.side, it, d);
  }

  /** Out of the rider's sight: far away, or all of the car behind something big (not just a pole). */
  private unseen(q: P, p: PoliceRider): boolean {
    const d = Math.hypot(q.x - p.x, q.z - p.z);
    if (d >= FAR_SIGHT) return true;
    if (d < HIDDEN) return false;
    const ox = ((q.z - p.z) / d) * 2.6, oz = (-(q.x - p.x) / d) * 2.6;
    return [-1, -0.5, 0, 0.5, 1].every((k) => !this.clear({ x: q.x + ox * k, z: q.z + oz * k }, p, p.y + 2.5));
  }
  /** Room for a police car to be there. */
  private fits(q: P, y: number, heading: number): boolean {
    return !this.traffic.getNearby(q.x, q.z, 9).length && !DISCS.some((k) => this.world?.solid({ x: q.x + Math.sin(heading) * k, z: q.z + Math.cos(heading) * k }, DISC_R, y + 0.35));
  }

  update(dt: number, p: PoliceRider) {
    this.hitT = Math.max(0, this.hitT - dt);
    if (this.flash && (this.flash.t += dt) > 0.6) this.flash = null;
    if (!this.enabled && (isKnown(this.wanted) || this.units.some((u) => u.mode !== 'leave'))) this.reset();
    this.track(p);
    if (this.enabled && !p.hidden) this.watch(dt, p);
    if (this.enabled) {
      this.step(dt, p);
      this.papers(dt, p);
    }
    this.drive(dt, p);
    this.walk(dt, p);
  }

  /** The officer on foot, one step on. */
  private walk(dt: number, p: PoliceRider) {
    const o = this.officer;
    if (!o) return;
    const was = o.t, before = o.state;
    if (o.holding && p.hidden) o.release();
    o.again &&= this.wanted.stars > 0;
    const r = o.update(dt, p, this.traffic.chaseCar(o.unit), this.feet);
    if (before === 'cuff') this.cues.push(...cuffCues(was, o.state === 'cuff' ? o.t : CUFF_SECS));
    if (before !== 'in' && o.state === 'in') this.cues.push('door');
    const u = o.blocked && this.units.find((q) => q.id === o.unit);
    if (u) u.shutIn = 10;
    if (r === 'cuffed') this.arrested();
    // (back in his car; or he can't get to it: gone once out of sight)
    else if (r === 'gone' || (o.state === 'back' && o.t > 20 && (o.t > 60 || this.unseen(o, p)))) this.officer = null;
  }

  private arrested() {
    const { fine, stars, offences } = this.wanted;
    this.clearWanted();
    this.events.push({ type: 'arrested', fine, stars, offences });
  }

  /** The rider's trail (cleared when it is taken elsewhere). */
  private track(p: PoliceRider) {
    const e = this.trail[this.trail.length - 1];
    const d = e ? Math.hypot(e.x - p.x, e.z - p.z) : Infinity;
    if (d > 60) {
      this.base += this.trail.length;
      this.trail = [{ x: p.x, y: p.y, z: p.z }];
      for (const u of this.units) u.ti = -1;
      this.last = null;
      return;
    }
    if (d < STEP) return;
    // (one point per STEP however far one frame went)
    for (let k = STEP; k <= d; k += STEP) this.trail.push({ x: e.x + ((p.x - e.x) * k) / d, y: p.y, z: e.z + ((p.z - e.z) * k) / d });
    while (this.trail.length > TRAIL) {
      this.trail.shift();
      this.base++;
    }
  }

  /** Radars, and the speed near a police car. */
  private watch(dt: number, p: PoliceRider) {
    const from = this.last;
    this.last = { x: p.x, z: p.z };
    if (!p.mounted || p.ragdoll || this.officer?.holding || this.check) {
      this.speedT = 0;
      return;
    }
    const cop = () => this.traffic.policeOnBeat(p.x, p.z, SEE_BEAT).some((c) => this.sees(c, p, SEE_BEAT));
    // a red light in front of the police (not the autopilot's doing; chased already: it no longer counts)
    if (from && this.wanted.stars === 0 && !p.autopilot && Math.hypot(p.vx, p.vz) > 1.5 && Math.hypot(from.x - p.x, from.z - p.z) < 8 && this.world?.ranRed?.(from, p) && cop()) {
      this.offend('red');
      return;
    }
    const kmh = Math.hypot(p.vx, p.vz) * 3.6, limit = speedLimitAt(p.x, p.z, p.y);
    if (!isSpeeding(kmh, limit)) {
      this.speedT = 0;
      return;
    }
    if (from && Math.hypot(from.x - p.x, from.z - p.z) < 60) {
      for (const r of radarsNear(p.x, p.z)) {
        if (!passesRadar(r, from.x, from.z, p.x, p.z, p.y)) continue;
        this.flash = { radar: r, t: 0 };
        this.offend('radar', kmh - limit, { kmh, limit, radar: r });
        return;
      }
    }
    // (chased already: only the radars count the speed)
    if (this.wanted.stars > 0) return;
    const near = this.traffic.policeOnBeat(p.x, p.z, SEE_SPEED).some((c) => this.sees(c, p, SEE_SPEED));
    this.speedT = near ? this.speedT + dt : 0;
    if (this.speedT > 0.9) {
      this.speedT = 0;
      this.offend('speed', kmh - limit, { kmh, limit });
    }
  }

  /** The stars and the police's memory go by; the cars called. */
  private step(dt: number, p: PoliceRider) {
    let w = this.wanted;
    const cars = this.units.map((u) => ({ u, c: this.traffic.chaseCar(u.id) }));
    this.units = this.units.filter((_, i) => cars[i].c);
    this.across = false;
    this.side = p.hidden ? null : roadSideAt(p.x, p.z, p.heading, p.y);
    // (a check goes on: who they are, their papers will tell)
    if (this.check) {
      this.seen = false;
      this.eye = 0;
      return;
    }
    // how they look now, and how much harder that makes it to recognise them
    const news = this.desc.update(p.appearance, isKnown(w), () => cars.some(({ u, c }) => c !== null && u.mode !== 'leave' && this.sees(c, p, u.mode === 'chase' ? SEE_CHASE : 45))
      || this.traffic.policeOnBeat(p.x, p.z, SEE_BEAT).some((c) => this.sees(c, p, SEE_BEAT)), this.seen);
    if (news) this.events.push({ type: 'looks', what: news, both: this.desc.level === 2 });
    const eyes = RECOGNISE[this.desc.level];
    if (!p.hidden && isKnown(w)) {
      const r = (w.stars ? SEE_BEAT : SEE_KNOWN) * eyes.sight;
      const inView = [
        ...cars.filter(({ u, c }) => c !== null && u.mode !== 'leave' && this.sees(c, p, (u.mode === 'chase' ? SEE_CHASE : 45) * eyes.sight)).map(({ c }) => c!),
        ...this.traffic.policeOnBeat(p.x, p.z, r).filter((c) => this.sees(c, p, r)),
      ];
      const found = inView.some((c) => this.finds(c, p));
      this.across = !found && inView.some((c) => this.over(c));
      // (a moment to be sure, a moment to lose sight: not at every corner)
      this.eye = Math.max(0, Math.min(1, this.eye + (found ? dt / (FIND * eyes.time) : -dt / FORGET)));
      this.seen = this.seen ? this.eye > 0 : this.eye >= 1;
    } else {
      this.seen = false;
      this.eye = 0;
    }
    // (being arrested: nothing else goes on)
    if (this.officer?.holding) {
      this.arrest = 1;
      return;
    }
    if (w.stars === 0 && w.returns > 0 && this.seen) {
      // recognised: the stars are back
      this.wanted = spotted(w);
      for (const u of this.units) if (u.mode === 'search') this.setMode(u, 'chase');
      this.events.push({ type: 'spotted', stars: this.wanted.stars });
      if (this.wanted.stars === MAX_STARS) this.events.push({ type: 'all' });
      this.callT = 0;
      return;
    }
    // out of its sight for a while, and found again: the chase starts again
    if (w.stars > 0 && this.seen) {
      if (this.met && w.unseen > FOUND_AFTER) {
        this.events.push({ type: 'found', stars: w.stars });
        w = { ...w, chased: 0 };
        this.callT = this.sirenT = 0;
      }
      this.met = true;
    } else if (w.stars === 0) this.met = false;
    const r = tickWanted(w, dt, this.seen, this.rnd, eyes.lose);
    this.wanted = r.w;
    if (r.event === 'lost') {
      for (const u of this.units) this.leave(u);
      this.events.push(this.wanted.returns ? { type: 'lost', returns: this.wanted.returns } : { type: 'over' });
    } else if (r.event === 'flee') this.events.push({ type: 'offence', offence: 'flee', stars: this.wanted.stars, fine: this.wanted.fine - w.fine });
    else if (r.event === 'patrol') {
      if (this.call(p, 'search')) this.events.push({ type: 'patrol' });
      else this.wanted = { ...this.wanted, returnIn: 8 }; // (nowhere to come from yet)
    }
    // the patrol looks around a while, then gives up this time
    const s = this.units.find((u) => u.mode === 'search');
    if (s && s.t > 50 * eyes.lose) {
      this.leave(s);
      this.wanted = patrolGone(this.wanted, this.rnd);
      if (!this.wanted.returns) this.events.push({ type: 'over' });
    }
    if (this.wanted.stars > 0) {
      this.callT -= dt;
      const n = this.units.filter((u) => u.mode === 'chase').length;
      if (this.callT <= 0 && !p.hidden && this.knows) {
        const all = this.wanted.stars === MAX_STARS;
        this.callT = n === 0 ? 2.5 : all ? 3 : 6;
        if (all) this.callAll(p);
        if (n < (all ? ALL_CARS : this.wanted.stars)) this.call(p, 'chase');
      }
      this.hold(dt, p);
    } else this.arrest = this.heldT = 0;
  }

  /** Stopped (or down) with a police car right there: an officer gets out and comes for the rider. */
  private hold(dt: number, p: PoliceRider) {
    const v = Math.hypot(p.vx, p.vz);
    const near = !p.hidden && this.knows && this.units.some((u) => {
      const c = u.mode === 'chase' ? this.traffic.chaseCar(u.id) : null;
      return c !== null && Math.abs(c.y - p.y) < 4 && Math.hypot(c.x - p.x, c.z - p.z) < ARREST_REACH && !this.over(c);
    });
    const held = near && (v < 1.4 || p.ragdoll || (!p.mounted && v < 2.2));
    this.heldT = Math.max(0, this.heldT + (held ? dt : -dt * 3));
    const papers = this.asked <= 0 && papersFirst(this.wanted.offences, p.x, p.z);
    // (the papers: once they are on their feet)
    if (held && !this.officer && this.heldT > GET_OUT && !(papers && p.ragdoll)) {
      if (this.getOut(p, papers)) return;
    }
    // (nearer and nearer, on the HUD)
    const o = this.officer, d = o ? Math.hypot(o.x - p.x, o.z - p.z) : 0;
    const to = !o ? Math.min(0.15, this.heldT) : o.state === 'out' || o.state === 'run' ? Math.max(0.15, 0.9 - d * 0.05) : 0;
    this.arrest += Math.max(-dt / 1.2, Math.min(dt / 0.8, to - this.arrest));
    if (this.heldT < ARREST_ANYWAY) return;
    this.officer?.release();
    this.arrested();
  }

  /** Too slow on the motorway: told, then pulled over by a patrol that sees them; the check, one step on. */
  private papers(dt: number, p: PoliceRider) {
    this.checkGap = Math.max(0, this.checkGap - dt);
    this.asked = Math.max(0, this.asked - dt);
    const k = this.check;
    if (!k) {
      // (just checked: left alone a while)
      const free = p.mounted && !p.ragdoll && !p.hidden && this.wanted.stars === 0 && this.checkGap <= 0;
      if (this.slow.update(dt, free ? p.slow : undefined) === 'warn') this.events.push({ type: 'slow' });
      const due = this.slow.due && !this.officer;
      this.patrolDue = due ? highwayWay(p.x, p.z) : 0;
      if (due) this.pullOver(p);
      return;
    }
    this.patrolDue = 0;
    const c = this.traffic.chaseCar(k.unit), d = c ? Math.hypot(c.x - p.x, c.z - p.z) : Infinity;
    if (k.phase === 'walk' && !this.officer && c && c.speed < 0.8) {
      const side = PoliceOfficer.door(c, this.feet);
      if (side) {
        this.officer = new PoliceOfficer(k.unit, c, side, true);
        this.cues.push('door');
      }
    }
    const o = this.officer, was = k.phase;
    const out = k.update(dt, {
      x: p.x, z: p.z, speed: Math.hypot(p.vx, p.vz), mounted: p.mounted, down: p.hidden || p.ragdoll, car: c !== null, carBy: c !== null && c.speed < 0.8 && d < 13,
      officer: !o ? 'in' : o.talking ? 'here' : o.state === 'back' || o.state === 'in' ? 'gone' : 'coming', matches: p.matches !== false, wanted: isKnown(this.wanted) && isSerious(this.wanted.offences),
    });
    if (k.phase !== was) {
      if (k.phase === 'getoff' || k.phase === 'known') this.events.push({ type: 'check', what: k.phase });
      // (who they are is checked: a new photo)
      if (was === 'verify') this.events.push({ type: 'check', what: 'photo' });
    }
    if (out) this.endCheck(out, p);
  }

  /** A patrol on their side of the motorway, coming up behind them: lights on, it has them stop. */
  private pullOver(p: PoliceRider) {
    const s = Math.sin(p.heading), h = Math.cos(p.heading);
    for (const c of this.traffic.policeOnBeat(p.x, p.z, SEE_SLOW)) {
      if ((c.x - p.x) * s + (c.z - p.z) * h > -BEHIND || Math.abs(c.y - p.y) > 3 + Math.hypot(c.x - p.x, c.z - p.z) * 0.1 || !this.sees(c, p, SEE_SLOW) || !this.finds(c, p) || !this.traffic.chaseWith(c.id)) continue;
      this.startCheck(c.id);
      return;
    }
  }
  /** The check begins, by this car (already taken off its beat). */
  startCheck(id: number) {
    this.add(id, 'check', -1, null);
    const w = this.wanted;
    // (what the police still remembers goes with it)
    this.ask(id, isKnown(w) ? { ...SLOW_CASE, fine: SLOW_FINE + w.fine, offences: { ...w.offences, slow: 1 } } : SLOW_CASE);
  }
  private ask(id: number, of: CheckCase) {
    this.check = new IdentityCheck(id, of);
    this.arrest = this.heldT = 0;
    this.slow.reset();
    this.traffic.chaseSiren(id);
    this.events.push({ type: 'check', what: 'start' });
  }

  /** The rider taken elsewhere, the game left…: no check any more. */
  cancelCheck(p: PoliceRider) {
    if (this.check) this.endCheck('void', p);
  }
  /** The check is over: a fine, nothing, the arrest, or the rider is off (a chase). */
  private endCheck(how: CheckOutcome, p: PoliceRider) {
    const k = this.check!, u = this.units.find((o) => o.id === k.unit), o = this.officer;
    this.check = null;
    this.slow.reset();
    if (how === 'fine' || how === 'void') {
      this.checkGap = how === 'fine' ? CHECK_AGAIN : CHECK_AGAIN_VOID;
      o?.release();
      if (how === 'fine') {
        // (all of it is settled there)
        this.clearWanted();
        this.events.push({ type: 'check', what: 'fine', fine: k.fine, photo: k.photo, offences: k.offences });
      } else if (this.wanted.stars > 0) {
        // (chased all the same: the usual arrest next time)
        this.asked = CHECK_AGAIN_VOID;
        if (u) this.setMode(u, 'chase');
      } else {
        if (u) this.leave(u);
        this.events.push({ type: 'check', what: 'void' });
      }
      return;
    }
    // they have been seen from close up: described as they are now
    const before = this.wanted, known = before.returns > 0;
    this.desc.clear();
    this.seen = this.met = true;
    this.eye = 1;
    if (u) this.setMode(u, 'chase');
    if (how === 'arrest') {
      this.wanted = { ...(before.stars > 0 ? before : spotted(before)), fine: k.fine, offences: k.offences };
      if (!before.stars) this.events.push({ type: 'spotted', stars: this.wanted.stars });
      this.asked = CHECK_AGAIN_VOID;
      o?.after();
      return;
    }
    const w = commit(known ? spotted(before) : before, 'flee');
    this.wanted = { ...w, stars: Math.max(k.stars, known ? before.returnStars : 0, before.stars && w.stars) };
    this.events.push({ type: 'offence', offence: 'flee', stars: this.wanted.stars, fine: w.fine - before.fine });
    // (he runs back to his car; the others come)
    o?.release();
    if (o) o.calm = false;
    this.callT = 0.4;
    this.fled = true;
  }

  /** The nearest car stopped by the rider with room for its door: its officer gets out (`papers`: for a check, begun: true). */
  private getOut(p: PoliceRider, papers: boolean): boolean {
    let best: { u: Unit; c: PoliceCar; side: 1 | -1; d: number } | null = null;
    for (const u of this.units) {
      const c = u.mode === 'chase' ? this.traffic.chaseCar(u.id) : null, d = c ? Math.hypot(c.x - p.x, c.z - p.z) : Infinity;
      if (!c || u.shutIn > 0 || d > 15 || c.speed > 0.8 || Math.abs(c.y - p.y) > 3 || (best && best.d <= d) || barred(c, p)) continue;
      const side = PoliceOfficer.door(c, this.feet);
      if (side) best = { u, c, side, d };
    }
    if (!best) return false;
    if (papers) {
      const { fine, offences, stars } = this.wanted;
      this.setMode(best.u, 'check');
      this.ask(best.u.id, { why: 'chase', fine, offences, stars });
      return true;
    }
    this.officer = new PoliceOfficer(best.u.id, best.c, best.side);
    this.cues.push('door');
    return false;
  }

  private add(id: number, mode: Mode, ti: number, route: P[] | null): true {
    this.units.push({ id, mode, ti, route, ri: 0, replan: route ? 4 : 0, t: 0, stuck: 0, far: 0, near: false, round: 0, back: 0, turn: 1, road: 0, hitT: 0, shutIn: 0, lost: mode === 'leave' });
    return true;
  }

  /** Five stars: every police car on duty round there drops its beat. */
  private callAll(p: PoliceRider) {
    for (const c of this.traffic.policeOnBeat(p.x, p.z, ALL_REACH)) {
      if (this.units.length >= MAX_CARS) return;
      if (!barred(c, p) && this.traffic.chaseWith(c.id)) this.add(c.id, 'chase', -1, null);
    }
  }

  /** One more car: one on its beat near, else one arriving by the road behind the rider. */
  private call(p: PoliceRider, mode: Mode): boolean {
    const add = (id: number, ti: number, route: P[] | null) => this.add(id, mode, ti, route);
    for (const u of this.units) {
      // (one leaving, still near: back at it)
      const c = u.mode === 'leave' ? this.traffic.chaseCar(u.id) : null;
      if (c && Math.hypot(c.x - p.x, c.z - p.z) < 120 && !barred(c, p)) {
        this.setMode(u, mode);
        u.ti = -1;
        return true;
      }
    }
    for (const c of this.traffic.policeOnBeat(p.x, p.z, mode === 'chase' ? 130 : 220)) if (Math.abs(c.y - p.y) < 15 && !barred(c, p) && this.traffic.chaseWith(c.id)) return add(c.id, -1, null);
    const n = this.trail.length, v = Math.min(POLICE_KMH[Math.max(1, this.wanted.stars)] / 3.6, Math.hypot(p.vx, p.vz) + 4);
    // on the trail, far enough back and out of the way of what is there
    for (let i = n - 1 - Math.round(ARRIVE / STEP); i >= 2; i -= 6) {
      const a = this.trail[i], b = this.trail[i + 2];
      const h = Math.atan2(b.x - a.x, b.z - a.z);
      if (!this.unseen(a, p) || !this.fits(a, a.y, h)) continue;
      const id = this.traffic.chaseSpawn(a.x, a.y, a.z, h, mode === 'chase' ? v : 10);
      return id > 0 && add(id, this.base + i, null);
    }
    // no way behind yet (the rider has hardly moved): by the streets, from out of sight
    for (let k = 0; k < 6; k++) {
      const a = this.rnd() * Math.PI * 2, t = pickRoamTarget({ x: p.x, z: p.z, heading: a }, this.rnd);
      const path = planRoute({ x: p.x, z: p.z, heading: a }, t);
      if (!path) continue;
      let i = path.cum.findIndex((d) => d > 100);
      while (i > 0 && i < path.pts.length && !this.unseen(path.pts[i], p)) i += 3;
      if (i < 3 || i >= path.pts.length) continue;
      const q = path.pts[i], from = path.pts[i - 2], h = Math.atan2(from.x - q.x, from.z - q.z);
      if (!this.fits(q, p.y, h)) continue;
      const id = this.traffic.chaseSpawn(q.x, p.y, q.z, h, 8);
      if (!id) return false;
      const back = planRoute({ x: q.x, z: q.z, heading: h }, { x: p.x, z: p.z });
      return add(id, -1, back?.pts ?? path.pts.slice(0, i).reverse());
    }
    return false;
  }

  /** Every car after the rider, one step on. */
  private drive(dt: number, p: PoliceRider) {
    this.sirenT -= dt;
    let loud: { id: number; d: number } | null = null;
    const n = this.trail.length, end = this.base + n - 1;
    const rv = Math.hypot(p.vx, p.vz);
    const chasing = this.units.filter((u) => u.mode === 'chase').length;
    let slot = 0;
    for (const u of [...this.units]) {
      const c = this.traffic.chaseCar(u.id);
      if (!c) {
        this.units = this.units.filter((o) => o !== u);
        continue;
      }
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      // (its officer is out: it waits for him there)
      if (this.officer?.unit === u.id) {
        slot++;
        u.stuck = u.back = 0;
        this.steer(dt, u, c, c.x + Math.sin(c.heading) * 10, c.z + Math.cos(c.heading) * 10, 0, p, d);
        continue;
      }
      u.t += dt;
      const drop = () => {
        this.traffic.chaseEnd(u.id, 'gone');
        this.units = this.units.filter((o) => o !== u);
      };
      if (u.mode === 'leave') {
        // (off on its beat again, as soon as it is on a lane)
        if (u.t > 2.5 && Math.floor(u.t * 4) !== Math.floor((u.t - dt) * 4) && this.traffic.chaseEnd(u.id, 'join')) {
          this.units = this.units.filter((o) => o !== u);
          continue;
        }
        // (gone once the rider can't see it: never under its eyes)
        if (d > 520 || (u.t > 4 && this.unseen(c, p))) {
          drop();
          continue;
        }
      } else {
        // left far behind, or stuck out of sight: gone (another one may arrive nearer)
        // (one called from further away is on its way: a minute to get there)
        u.near ||= d < 200 || u.t > 60;
        u.far = d > FAR_SIGHT && u.near ? u.far + dt : 0;
        if (d > (u.near ? 520 : ALL_REACH + 250) || u.far > 5 || (u.stuck > 6 && this.unseen(c, p))) {
          drop();
          continue;
        }
      }
      u.hitT -= dt;
      u.shutIn -= dt;
      u.road -= dt;
      u.stuck = c.speed < 0.6 && d > 14 ? u.stuck + dt : 0;
      if (u.back > 0) {
        u.back -= dt;
        this.reverse(dt, u, c);
        continue;
      }
      const me = slot++;
      // (nobody who looks like the one described: it goes round the streets there, looking)
      const roams = u.mode === 'leave' || (u.mode !== 'check' && !this.knows);
      if (roams !== u.lost) {
        u.lost = roams;
        if (u.mode !== 'leave') [u.route, u.replan, u.ti] = [null, 0, -1];
      }
      let top = (u.mode === 'leave' ? 45 : roams ? 50 : u.mode === 'chase' ? POLICE_KMH[Math.max(1, this.wanted.stars)] : u.mode === 'check' ? 130 : 65) / 3.6;
      const look = 5 + c.speed * 0.42;
      let tx = c.x + Math.sin(c.heading) * 10, tz = c.z + Math.cos(c.heading) * 10, want = 0;
      if (roams) {
        if (u.mode !== 'leave' || u.t > 2.5) {
          if (!u.route && u.replan <= 0) {
            u.replan = 5;
            u.route = planRoute(c, pickRoamTarget(c, this.rnd))?.pts ?? null;
            u.ri = 0;
          }
          const q = u.route ? this.along(u, u.route, c, look) : null;
          if (q) [tx, tz, want] = [q.x, q.z, Math.min(top, bendSpeed(u.route!, u.ri, c))];
        }
      } else if (u.mode === 'check') {
        // up behind the rider, on the same line as them, and stopped there
        const s = Math.sin(p.heading), h = Math.cos(p.heading), at = (c.x - p.x) * s + (c.z - p.z) * h, left = -BEHIND - at;
        const on = Math.min(-2, at + Math.max(9, c.speed * 0.9));
        tx = p.x + s * on;
        tz = p.z + h * on;
        // (still far: along the carriageway, by the lane the rider is not in)
        const it = left > 14 ? hwProject(c.x, c.z) : null, me = it && hwProject(p.x, p.z);
        if (it && me && it.off * me.off > 0) {
          const way = Math.sign(it.off), q = hwPoint(it.s + way * Math.max(look, 14), left > 40 ? way * HW_LANE_OFFSETS[hwLaneAtOffset(me.off) === 'left' ? 1 : 0] : me.off);
          [tx, tz] = [q.x, q.z];
        }
        want = left < 0.4 ? Math.max(0, rv - 2) : Math.min(top, rv * 0.95 + Math.min(left * 0.6, Math.sqrt(5 * left)));
        if (rv < 1.5 && left < 1) want = 0;
      } else {
        const lane = this.ahead(c, p, look);
        const direct = !lane && d < 32 && Math.abs(c.y - p.y) < 3 && this.clearWide(c, p) && !barred(c, p);
        if (direct) u.road = 0;
        if (u.ti >= 0 && u.ti < this.base) u.ti = d < 60 ? -1 : this.base;
        if (lane) {
          [tx, tz, want] = [lane.x, lane.z, Math.min(top, rv * 0.6)];
          u.ti = -1;
          u.route = null;
          u.replan = 0;
        } else if (direct) {
          // near: right behind the rider, one each side of it; the rider stopped: all round it
          // (more than five: a second ring behind the first, in the gaps)
          const a = p.heading + Math.PI + (rv < 4 ? [0, 1.1, -1.1, 2.3, -2.3][me % 5] + Math.floor(me / 5) * 0.55 : [0, 0.9, -0.9, 0.35, -0.35][me % 5]);
          const r = rv < 4 ? 5.2 + Math.floor(me / 5) * 6 : 6.5 + rv * 0.12 + Math.floor(me / 3) * 5;
          tx = p.x + Math.sin(a) * r + p.vx * 0.35;
          tz = p.z + Math.cos(a) * r + p.vz * 0.35;
          const g = Math.hypot(tx - c.x, tz - c.z);
          const ahead = (tx - c.x) * Math.sin(c.heading) + (tz - c.z) * Math.cos(c.heading);
          want = ahead < 0 && g < 9 ? Math.max(0, rv - 3) : Math.min(top, rv + g * 0.7);
          if (rv < 2 && (g < 1.8 || d < 5)) want = 0;
          u.ti = end;
          u.route = null;
        } else {
          if (u.ti < 0 && u.road <= 0) {
            // to the trail: its nearest point in view, the latest first
            for (let i = n - 1; i >= 0; i -= 3) {
              const q = this.trail[i];
              if (Math.hypot(q.x - c.x, q.z - c.z) < 34 && this.clearWide(c, q) && !barred(c, q)) {
                u.ti = this.base + i;
                u.route = null;
                break;
              }
            }
          }
          if (u.ti >= 0) {
            let i = u.ti - this.base;
            top = Math.min(top, bendSpeed(this.trail, i, c));
            while (i < n - 1 && Math.hypot(this.trail[i].x - c.x, this.trail[i].z - c.z) < look) i++;
            u.ti = this.base + i;
            const q = this.trail[i], left = (n - 1 - i) * STEP + Math.hypot(q.x - c.x, q.z - c.z);
            [tx, tz] = [q.x, q.z];
            want = Math.min(top, u.mode === 'chase' ? rv + Math.max(0, left - 8) * 0.45 : Math.max(0, left - 6) * 0.6);
          } else {
            u.replan -= dt;
            if (u.replan <= 0) {
              u.replan = 3.5;
              u.route = planRoute(c, { x: p.x, z: p.z })?.pts ?? u.route;
              u.ri = 0;
            }
            const q = u.route ? this.along(u, u.route, c, look) : null;
            if (q) [tx, tz, want] = [q.x, q.z, Math.min(top, bendSpeed(u.route!, u.ri, c))];
          }
        }
        if (u.mode === 'chase' && (!loud || d < loud.d)) loud = { id: u.id, d };
      }
      if (roams && u.replan > 0) u.replan -= dt;
      // held by something in its way: back a little, then by the road
      if (want > 1.5 && u.stuck > 0 && Math.floor(u.stuck / 2.5) !== Math.floor((u.stuck - dt) / 2.5)) {
        u.back = 1.8;
        u.turn = Math.sign(wrap(Math.atan2(tx - c.x, tz - c.z) - c.heading)) || 1;
        u.road = 8;
        u.ti = -1;
        u.route = null;
        u.replan = 0;
      }
      this.steer(dt, u, c, tx, tz, want, p, d);
    }
    if (loud && chasing && this.sirenT <= 0 && loud.d < 160) {
      this.sirenT = 4.1;
      this.traffic.chaseSiren(loud.id);
    }
  }

  /**
   * On the rider's carriageway of the highway but ahead of them, where nobody
   * turns round: a point of the other lane further on, to go gently and let
   * them come past; null anywhere else.
   */
  private ahead(c: PoliceCar, p: PoliceRider, look: number): P | null {
    const me = this.side, it = me?.split ? roadSideAt(c.x, c.z, c.heading, c.y) : null;
    if (!me || !it?.split || acrossRoad(me, it)) return null;
    const way = Math.sign(it.lat), f = hwFrame(it.s!);
    if ((it.s! - me.s!) * way < 2 || (p.vx * f.fx + p.vz * f.fz) * way < 5) return null;
    return hwPoint(it.s! + way * look, way * HW_LANE_OFFSETS[hwLaneAtOffset(me.lat) === 'left' ? 1 : 0]);
  }

  /** The point `look` m ahead on a route. */
  private along(u: Unit, pts: P[], c: P, look: number): P | null {
    if (u.ri === 0) {
      // (from where it is: the nearest point of the start)
      let bd = Infinity;
      for (let i = 0; i < Math.min(pts.length, 60); i++) {
        const d = Math.hypot(pts[i].x - c.x, pts[i].z - c.z);
        if (d < bd) [bd, u.ri] = [d, i];
      }
    }
    while (u.ri < pts.length - 1 && Math.hypot(pts[u.ri].x - c.x, pts[u.ri].z - c.z) < look) u.ri++;
    if (u.ri >= pts.length - 1 && Math.hypot(pts[u.ri].x - c.x, pts[u.ri].z - c.z) < 5) {
      u.route = null;
      return null;
    }
    return pts[u.ri];
  }

  /** The first of these ways with room for it, one on the road if any. */
  private way(c: PoliceCar, ks: number[], at: (k: number) => P): number | undefined {
    const free = ks.filter((k) => this.clearWide(c, at(k)));
    return free.find((k) => onRoad(at(k))) ?? free[0];
  }

  /** Room for a car between two points. */
  private clearWide(a: P & { y?: number }, b: P): boolean {
    const y = (a.y ?? 0) + 0.5;
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, ox = (-dz / l) * 0.9, oz = (dx / l) * 0.9;
    return this.clear({ x: a.x + ox, z: a.z + oz }, { x: b.x + ox, z: b.z + oz }, y) && this.clear({ x: a.x - ox, z: a.z - oz }, { x: b.x - ox, z: b.z - oz }, y);
  }

  /** A few metres back, turning towards where it wants to go. */
  private reverse(dt: number, u: Unit, c: PoliceCar) {
    const heading = c.heading + u.turn * 0.45 * dt, v = 3;
    const to = this.collide(u, c, { x: c.x, z: c.z, heading }, -v, dt);
    // (a car behind it: it stays there)
    if (Math.hypot(to.x - c.x, to.z - c.z) < v * dt * 0.2) u.back = 0;
    this.traffic.chaseMove(u.id, to.x, to.z, to.heading, Math.abs(to.v) * 0.2, u.mode === 'chase');
  }

  /** The cars round a police car, on the same road as it (not over a bridge, nor under). */
  private others(u: Unit, c: PoliceCar, r: number): NearCar[] {
    return this.traffic.getNearby(c.x, c.z, r).filter((o) => (o.id !== undefined ? o.id !== u.id : Math.hypot(o.x - c.x, o.z - c.z) > 0.55) && Math.abs((o.y ?? c.y) - c.y) < 3).map((o) => {
      if (!o.late) return o;
      // (another player's police, seen a third of a second late: as long as the way it has gone since, and some room round it)
      const go = o.speed * 0.35;
      return { ...o, x: o.x + (Math.sin(o.heading) * go) / 2, z: o.z + (Math.cos(o.heading) * go) / 2, l: (o.l ?? 4.8) + go + 0.4, w: (o.w ?? 2) + 0.4 };
    });
  }

  /**
   * On its way from `to` at `v` m/s (< 0: backwards) for `dt`, stopped by the
   * scenery and the traffic: pushed out of what it touches, its speed into it
   * lost, sliding along when it only grazes it. Never further into another car
   * than it is already.
   */
  private collide(u: Unit, c: PoliceCar, to: { x: number; z: number; heading: number }, v: number, dt: number): { x: number; z: number; heading: number; v: number } {
    const steps = Math.max(1, Math.ceil((Math.abs(v) * dt) / 0.8)), h = dt / steps;
    const others = this.others(u, c, 11 + Math.abs(v) * dt);
    let { x, z, heading } = to, worst = 0;
    const touch = (nx: number, nz: number, deep: number, ovx: number, ovz: number) => {
      // (out of it no faster than it went in: never a jump)
      const out = Math.min(deep, (Math.abs(v) + 4) * h);
      x += nx * out;
      z += nz * out;
      const fx = Math.sin(heading), fz = Math.cos(heading), n = fx * nx + fz * nz;
      const into = -((fx * v - ovx) * nx + (fz * v - ovz) * nz);
      if (into <= 0) return 0;
      worst = Math.max(worst, into);
      const left = Math.abs(v) - into * Math.abs(n);
      v = Math.sign(v) * Math.max(0, left);
      // grazing: it slides along
      if (Math.abs(n) < 0.8) heading += Math.max(-2 * h, Math.min(2 * h, wrap(Math.atan2(fx - n * nx, fz - n * nz) - heading)));
      return into;
    };
    for (let i = 0; i < steps; i++) {
      x += Math.sin(heading) * v * h;
      z += Math.cos(heading) * v * h;
      for (const o of others) {
        const t = boxPush({ x, z, heading }, o);
        if (t && touch(t.nx, t.nz, t.deep, Math.sin(o.heading) * o.speed, Math.cos(o.heading) * o.speed) > 1.5) this.traffic.chaseHit?.(o.x, o.z);
      }
      if (this.world) for (const k of DISCS) {
        const q = { x: x + Math.sin(heading) * k, z: z + Math.cos(heading) * k }, ax = q.x, az = q.z;
        if (!this.world.solid(q, DISC_R, c.y + 0.35)) continue;
        const d = Math.hypot(q.x - ax, q.z - az);
        if (d > 1e-4) touch((q.x - ax) / d, (q.z - az) / d, d, 0, 0);
      }
    }
    // (between two cars, or turning beside one: not turned, else where it was)
    const was = others.map((o) => Math.max(0.03, carsOverlap(c, o)));
    const fits = (h: number) => others.every((o, i) => carsOverlap({ x, z, heading: h }, o) <= was[i]);
    if (!fits(heading)) {
      heading = c.heading;
      if (!fits(heading)) {
        [x, z] = [c.x, c.z];
        v *= 0.5;
      }
    }
    if (worst > 2.5 && u.hitT <= 0) {
      u.hitT = 0.7;
      this.crashes.push({ x: x + Math.sin(heading) * 2.2 * Math.sign(v || 1), y: c.y, z: z + Math.cos(heading) * 2.2 * Math.sign(v || 1), v: worst });
    }
    return { x, z, heading, v };
  }

  /** Towards (tx, tz) at `want` m/s: no faster than the bend allows, round the cars in the way, never into the rider. */
  private steer(dt: number, u: Unit, c: PoliceCar, tx: number, tz: number, want: number, p: PoliceRider, d: number) {
    const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
    // something of the scenery in the way: round it, by the nearer side with room; none: gently
    if (want > 0 && this.world && !this.clearWide(c, { x: tx, z: tz })) {
      const l = Math.hypot(tx - c.x, tz - c.z) || 1, lx = (tz - c.z) / l, lz = -(tx - c.x) / l;
      const free = this.way(c, [2, -2, 4, -4], (k) => ({ x: tx + lx * k, z: tz + lz * k }));
      if (free !== undefined) [tx, tz] = [tx + lx * free, tz + lz * free];
      want = Math.min(want, free !== undefined ? 14 : 6);
    }
    let brake = BRAKE;
    // the cars round it: how far ahead (a) and to its left (l) they are, the room they take there, their speed its way
    const cars = this.others(u, c, 60).map((o) => {
      const dx = o.x - c.x, dz = o.z - c.z, h = halfSpan(o.heading - c.heading, o.l ?? 4.8, o.w ?? 2);
      return { a: dx * fx + dz * fz, l: dx * fz - dz * fx, long: h.along + HALF_L, wide: h.across + HALF_W, v: o.speed * Math.cos(o.heading - c.heading) };
    });
    if (want > 0) {
      const reach = 7 + c.speed * 0.9;
      let near: (typeof cars)[number] | null = null;
      for (const o of cars) if (o.a > 0 && o.a + Math.min(0, o.v) < reach && Math.abs(o.l) < o.wide + 0.5 && (!near || o.a < near.a)) near = o;
      if (near) {
        // over to the freer side (left is (cos h, −sin h)), on the road, no other car there
        const { a, l } = near, tl = (tx - c.x) * fz - (tz - c.z) * fx;
        const at = (k: number) => ({ x: tx + fz * k * 3.4, z: tz - fx * k * 3.4 });
        const open = (l > 0 ? [-1, 1] : [1, -1]).filter((k) => !cars.some((o) => o !== near && o.a > -6 && o.a < a + 8 && Math.abs(o.l - tl - k * 3.4) < o.wide));
        const free = this.way(c, open, at);
        if (free !== undefined) ({ x: tx, z: tz } = at(free));
      }
      // always able to stop short of the one ahead
      for (const o of cars) {
        if (o.a <= 0 || Math.abs(o.l) > o.wide + 0.15) continue;
        const free = Math.max(0, o.v) + Math.sqrt(2 * 9 * Math.max(0, o.a - o.long - 0.5 + Math.min(0, o.v)));
        if (free >= want) continue;
        want = free;
        brake = BRAKE_HARD;
      }
    }
    // people ahead: slow enough to stop, and wide of them
    if (want > 0) for (const o of [...(this.world?.people(c.x, c.z, 8 + c.speed * 1.2) ?? []), ...(this.officer ? [this.officer] : [])]) {
      const dx = o.x - c.x, dz = o.z - c.z, a = dx * fx + dz * fz;
      if (a <= 0) continue;
      const t = Math.min(1.5, a / Math.max(3, c.speed)); // (where they will be when it gets there)
      const l = (dx + Math.sin(o.heading) * o.speed * t) * fz - (dz + Math.cos(o.heading) * o.speed * t) * fx;
      if (Math.abs(l) > 1.9) continue;
      const s = l > 0 ? -1 : 1;
      tx += fz * s * 2.2;
      tz -= fx * s * 2.2;
      want = Math.min(want, Math.max(Math.abs(l) < 1.5 ? 0 : 1, Math.sqrt(2 * 9 * Math.max(0, a - 4))));
      brake = BRAKE_HARD;
    }
    let e = wrap(Math.atan2(tx - c.x, tz - c.z) - c.heading);
    // the way is behind it: right round where it is, on the side where the road is
    if (Math.abs(e) < 0.35 || want <= 0) u.round = 0;
    else if (!u.round && Math.abs(e) > 1.9) {
      const s = Math.sign(e) || 1, room = (k: number) => ({ x: c.x + fz * k * 7.5 + fx * 3, z: c.z - fx * k * 7.5 + fz * 3 });
      u.round = Math.abs(e) > 2.4 && !onRoad(room(s)) && onRoad(room(-s)) ? -s : s;
    }
    if (u.round && Math.abs(e) > 1.6) e = Math.abs(e) * u.round;
    // (a car right beside it: not over into it)
    if (c.speed > 2 && cars.some((o) => o.l * e > 0 && Math.abs(o.a) < o.long && Math.abs(o.l) < o.wide + 0.4)) e = 0;
    const L = Math.max(3, Math.hypot(tx - c.x, tz - c.z));
    const k = u.round ? 0.24 : Math.min(0.24, (2 * (Math.abs(e) > Math.PI / 2 ? 1 : Math.abs(Math.sin(e)))) / L); // (the tightest a car turns: about 4 m)
    if (k > 0.004) want = Math.min(want, Math.sqrt(LAT / k));
    // the rider right in front: no ramming
    const ax = p.x - c.x, az = p.z - c.z, along = ax * fx + az * fz;
    if (u.mode !== 'leave' && !p.hidden && along > 0 && d < 14 && Math.abs(ax * fz - az * fx) < 1.9) {
      want = Math.min(want, Math.max(0, p.vx * fx + p.vz * fz) + Math.max(0, along - 4.2) * 1.3);
    }
    // coming up to it: always able to stop short of it
    if (u.mode !== 'leave' && !p.hidden && along > 0 && Math.abs(ax * fz - az * fx) < 4 + along * 0.4) {
      want = Math.min(want, Math.max(0, p.vx * fx + p.vz * fz) + Math.sqrt(2 * 6 * Math.max(0, d - 5.2)));
      brake = BRAKE_HARD;
    }
    // the rider and it closing in on each other, at a corner or face to face: slow enough to stop in the room left
    const los = along / Math.max(0.1, d);
    if (u.mode !== 'leave' && !p.hidden && d < 45 && los > 0.2) {
      const closing = (Math.sqrt(2 * 14 * Math.max(0, d - 5.5)) + (p.vx * ax + p.vz * az) / d) / los;
      if (closing < want) {
        want = Math.max(0, closing);
        brake = BRAKE_HARD;
      }
    }
    // another police car crossing its way in a moment: the later one lets the other by
    for (const q of this.units) {
      const o = q === u ? null : this.traffic.chaseCar(q.id);
      if (!o || Math.abs(o.y - c.y) > 3) continue;
      if (c.speed > 4 && o.speed > 4 && this.units.indexOf(q) < this.units.indexOf(u) && [0.3, 0.6, 0.9].some((t) => carsOverlap(
        { x: c.x + fx * c.speed * t, z: c.z + fz * c.speed * t, heading: c.heading },
        { x: o.x + Math.sin(o.heading) * o.speed * t, z: o.z + Math.cos(o.heading) * o.speed * t, heading: o.heading }) > 0)) {
        want = Math.min(want, c.speed * 0.5);
        brake = BRAKE_HARD;
      }
    }
    const speed = Math.max(0, want > c.speed ? Math.min(want, c.speed + ACC * dt) : Math.max(want, c.speed - brake * dt));
    // (braking from high speed: no more than the tyres hold)
    const turn = Math.min(Math.abs(e), Math.min(k, (LAT * 1.5) / Math.max(1, speed * speed)) * speed * dt * 1.1 + (speed > 0.5 ? 0.02 * dt : 0));
    const heading = c.heading + Math.sign(e) * turn;
    const to = this.collide(u, c, { x: c.x, z: c.z, heading }, speed, dt);
    this.traffic.chaseMove(u.id, to.x, to.z, to.heading, to.v, u.mode === 'chase' || u.mode === 'check' || this.officer?.unit === u.id);
  }

  /** The next radar ahead (HUD). */
  radarAhead(p: PoliceRider, range = 250) {
    return this.enabled && p.mounted && !p.hidden ? radarAhead(p.x, p.z, p.y, p.vx, p.vz, range) : null;
  }
}
