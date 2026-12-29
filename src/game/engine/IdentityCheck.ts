// The police asks for the papers (pure, tested by scripts/test-identity.ts):
//  - the slowest the police lets anyone go there: 60 km/h (110 in the left lane).
//    A board that cannot do 60, or a rider clearly under the minimum for a while
//    with nothing in their way: told first, then stopped by the first patrol
//    that sees them. It is a check, not an offence: no star;
//  - the check itself, step by step: the car behind, the officer walking up, the
//    papers, the card, the face. As on the photo: a fine and off one goes.
//    Someone else on the photo: off the board, please; who they are is checked, a
//    new photo made, and the fine is dearer (twice as much at least). Something
//    serious to answer for (someone hit, running away): arrested there, after that.
//    Leaving starts a chase (2 stars; 3 when asked to get off);
//  - the same check for a chased rider who stops, on the motorway or after
//    speeding: the papers come before the fine, or before the handcuffs.
// Each step has its limit, so that nobody is ever stuck in it.
import { HW_FAST_MIN, hwLaneAtOffset, hwProject, outerMinSpeed, type HwProjection } from '../../data/highway';
import { MAX_FINE, fineOf, starsAfter, type Offence, type Wanted } from '../../systems/Wanted';

/** The slowest one may go on the motorway for the police (km/h): its right lane; the left one (the game's own number). */
export const POLICE_MIN_KMH = 60, POLICE_MIN_LEFT_KMH = HW_FAST_MIN;
const _p = {} as HwProjection;
/** …where (x, z) is; 0 off its carriageways (hard shoulder, ramps, its two ends). */
export function policeMinKmh(x: number, z: number): number {
  if (!outerMinSpeed(x, z)) return 0;
  const p = hwProject(x, z, false, _p);
  return p && hwLaneAtOffset(p.off) === 'left' ? POLICE_MIN_LEFT_KMH : POLICE_MIN_KMH;
}
/** Which way one goes on the motorway there: 1, up it; -1, down (0: not on it). */
export function highwayWay(x: number, z: number): 0 | 1 | -1 {
  const p = hwProject(x, z, false, _p);
  return !p ? 0 : p.off > 0 ? 1 : -1;
}

/** This far under the minimum is « clearly » under it (km/h). */
export const SLOW_MARGIN = 8;
/** Told after this long (s; a board that cannot do 60: at once), stopped from this long on. */
export const SLOW_WARN = 5, SLOW_WARN_WEAK = 1.5, SLOW_DUE = 15;
/** Time to pick up speed after joining it (s). */
export const SLOW_JOIN = 8;

export interface SlowRide {
  /** The minimum there (km/h; 0: not on the carriageways). */
  min: number;
  /** What the board can do at best, how fast it goes (km/h). */
  topKmh: number;
  kmh: number;
  /** Not their fault: a jam or someone slow ahead, a breakdown, ice, a snowstorm, the autopilot braking for someone. */
  excused: boolean;
}

/** How long someone has been too slow on the motorway. */
export class SlowWatch {
  /** Too slow for this long (s); on the carriageways for this long (s). */
  t = 0;
  private on = 0;
  private told = false;
  /** Told, and still too slow. */
  warned = false;
  /** The next patrol that sees them stops them. */
  get due(): boolean {
    return this.told && this.t >= SLOW_DUE;
  }
  reset() {
    this.t = this.on = 0;
    this.told = this.warned = false;
  }
  /** 'warn' once, when it is time to tell them. */
  update(dt: number, r: SlowRide | undefined): 'warn' | null {
    if (!r || r.min <= 0) {
      this.reset();
      return null;
    }
    this.on += dt;
    const weak = r.topKmh < POLICE_MIN_KMH, slow = weak || r.kmh < r.min - SLOW_MARGIN;
    if (r.excused || !slow) {
      // (picking up speed again: soon forgotten)
      this.t = Math.max(0, this.t - dt * (r.excused ? 1 : 3));
      if (this.t === 0) this.told = false;
      this.warned = false;
      return null;
    }
    if (weak || this.on > SLOW_JOIN) this.t += dt;
    this.warned = this.told;
    if (this.told || this.t < (weak ? SLOW_WARN_WEAK : SLOW_WARN)) return null;
    this.told = this.warned = true;
    return 'warn';
  }
}

/**
 * stop: pulled over, the police car behind; walk: the officer gets out and comes;
 * ask: the papers; card: he looks at it; face: at the rider; known: he has
 * recognised someone wanted; getoff: not the one on the photo, off the board;
 * stranger: the same on foot, just told; verify: he checks who they are; ok: the
 * fine, and off one goes.
 */
export type CheckPhase = 'stop' | 'walk' | 'ask' | 'card' | 'face' | 'known' | 'getoff' | 'stranger' | 'verify' | 'ok';
/** How it ended: a fine; the rider off (a chase); arrested; nothing (someone fell, was taken elsewhere, the car gone…). */
export type CheckOutcome = 'fine' | 'flee' | 'arrest' | 'void';
/** The longest each step lasts (s). */
export const CHECK_SECS: Record<CheckPhase, number> = { stop: 22, walk: 16, ask: 20, card: 3.6, face: 3, known: 3, getoff: 9, stranger: 2.8, verify: 3.4, ok: 5.5 };
/** Longer than all of them together: over, whatever happens. */
export const CHECK_MAX = 95;
/** The fine for being too slow ($). */
export const SLOW_FINE = fineOf('slow');
/** Not as on the photo: this much more ($), as much again as the fine itself. */
export const photoFine = (fine: number) => Math.max(fineOf('papers'), fine);

/** What the rider answers for: too slow, or a chase that ends here. */
export interface CheckCase {
  why: 'slow' | 'chase';
  fine: number;
  offences: Wanted['offences'];
  /** The stars they have. */
  stars: number;
}
export const SLOW_CASE: CheckCase = { why: 'slow', fine: SLOW_FINE, offences: { slow: 1 }, stars: 0 };
const SERIOUS: Offence[] = ['vehicle', 'person', 'police', 'flee'];
/** More than a fine: arrested. */
export const isSerious = (o: Wanted['offences']) => SERIOUS.some((k) => (o[k] ?? 0) > 0);
/** Chased and stopped there: is it for the papers first (on the motorway, or after speeding or a red light). */
export const papersFirst = (o: Wanted['offences'], x: number, z: number) => Boolean(o.radar || o.speed || o.red) || highwayWay(x, z) !== 0;
/** The stars for leaving: during the check; when asked to get off the board. */
export const LEAVE_STARS = 2, REFUSE_STARS = 3;
/** Riding away: faster than this (m/s), or this far from where they were stopped (m). */
const AWAY_SPEED = 2.5, AWAY = 6, TAKEN = 25;

export interface CheckInput {
  x: number;
  z: number;
  speed: number;
  mounted: boolean;
  /** Fallen, dead, in a shop…: no check any more. */
  down: boolean;
  /** The police car: still there; stopped by the rider. */
  car: boolean;
  carBy: boolean;
  /** Its officer: still in it, on his way, by the rider, off again. */
  officer: 'in' | 'coming' | 'here' | 'gone';
  /** The rider looks like their card. */
  matches: boolean;
  /** Something serious to answer for: arrested once the papers are seen. */
  wanted: boolean;
}

export class IdentityCheck {
  phase: CheckPhase = 'stop';
  /** In this step for (s), and since the start. */
  t = 0;
  total = 0;
  outcome: CheckOutcome | null = null;
  /** For leaving: the stars. */
  stars = 0;
  /** They were not the one on the photo: a new one is to be made. */
  photo = false;
  /** Time is up: the officer has them get off. */
  helpOff = false;
  private at: { x: number; z: number } | null = null;
  private said: 'papers' | 'leave' | null = null;

  /** `unit`: the police car. */
  constructor(readonly unit: number, readonly of: CheckCase = SLOW_CASE) {}

  /** The player's answer (a button, a key). */
  answer(a: 'papers' | 'leave') {
    this.said = a;
  }
  /** The board stays where it is: the game holds it (asked to get off, the rider may ride away). */
  get holds(): boolean {
    return this.outcome === null && this.phase !== 'getoff';
  }
  /** The player can answer now: hand the papers over; leave. */
  get canGive(): boolean {
    return this.phase === 'ask';
  }
  get canLeave(): boolean {
    return this.phase !== 'verify';
  }
  /** Seconds left to answer (null: nothing asked). */
  get left(): number | null {
    return this.phase === 'ask' || this.phase === 'getoff' ? Math.max(0, CHECK_SECS[this.phase] - this.t) : null;
  }
  get fine(): number {
    return Math.min(MAX_FINE, this.of.fine + (this.photo ? photoFine(this.of.fine) : 0));
  }
  get offences(): Wanted['offences'] {
    return this.photo ? { ...this.of.offences, papers: 1 } : this.of.offences;
  }
  /** The stars leaving now would bring. */
  get risk(): number {
    return Math.max(this.phase === 'getoff' ? REFUSE_STARS : LEAVE_STARS, this.of.stars && starsAfter(this.of.stars, 'flee'));
  }

  private to(p: CheckPhase) {
    this.phase = p;
    this.t = 0;
    this.said = null;
  }
  private end(o: CheckOutcome, stars = 0): CheckOutcome {
    this.stars = stars;
    return (this.outcome = o);
  }

  /** One step; how it ended, once. */
  update(dt: number, i: CheckInput): CheckOutcome | null {
    if (this.outcome) return null;
    this.t += dt;
    this.total += dt;
    const said = this.said, late = this.t >= CHECK_SECS[this.phase];
    this.said = null;
    const gone = this.at ? Math.hypot(i.x - this.at.x, i.z - this.at.z) : 0;
    if (i.down || !i.car || this.total > CHECK_MAX || (gone > TAKEN && this.phase !== 'getoff')) return this.end('void');
    // (on foot, or stopped: from there on)
    if (this.phase !== 'stop' && !this.at) this.at = { x: i.x, z: i.z };
    if (this.phase !== 'stop' && this.phase !== 'walk' && this.phase !== 'ok' && i.officer !== 'here' && this.t > 0.5) return this.end('void');
    if (said === 'leave') {
      if (this.phase === 'ok') return this.end('fine');
      if (this.canLeave) return this.end('flee', this.risk);
    }
    switch (this.phase) {
      case 'stop':
        if (i.speed < 0.6 && i.carBy) this.to('walk');
        else if (late) return this.end('void');
        return null;
      case 'walk':
        if (i.officer === 'here') this.to('ask');
        else if (late || i.officer === 'gone') return this.end('void');
        return null;
      case 'ask':
        // (nothing answered: they are handed over all the same)
        if (said === 'papers' || late) this.to('card');
        return null;
      case 'card':
        if (late) this.to('face');
        return null;
      case 'face':
        if (!late) return null;
        this.photo = !i.matches;
        this.to(!i.matches ? (i.mounted ? 'getoff' : 'stranger') : i.wanted ? 'known' : 'ok');
        return null;
      case 'getoff':
        if (!i.mounted) this.to('verify');
        else if (i.speed > AWAY_SPEED || gone > AWAY) return this.end('flee', this.risk);
        else if (late) this.helpOff = true;
        return null;
      case 'stranger':
        if (late) this.to('verify');
        return null;
      case 'verify':
        if (late) this.to(i.wanted ? 'known' : 'ok');
        return null;
      case 'known':
        return late ? this.end('arrest') : null;
      case 'ok':
        return late ? this.end('fine') : null;
    }
  }
}
