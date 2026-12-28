// Going past whoever is slow. TENZA PILOT does it by itself, by the lane on its
// left; the "Overtake" button of the autopilot asks for it once, from any lane
// that has one beside it. This only says which lane to ask for: the usual
// autopilot looks at the blind spots and changes lane (AutopilotSystem). On its
// own again: back to the player's lane.
import { CITY_LANE_OFFSET, type CityLane } from '../game/engine/RoutePlanner';
import type { LaneView } from './CoPilot';
import type { Mover, PilotBody } from './observation';
import type { Track } from './track';
import { wantedGap } from './follow';

export interface Lanes { cityLane: CityLane; highwayLane: 'left' | 'center' | 'right' }
/** From one lane to the next (m), in town and on the highway alike. */
const LANE = 4.4;
/** Worth it when they are this much slower than us (m/s), for this long (s). */
const SLOWER = 2.5, AFTER = 1.5;
/** No gap after so long (s): it stays behind, and looks again later. */
const PATIENCE = 15;
/** Not waiting at a light or in a jam: they do ride (m/s). */
const RIDES = 2;
/** The highway's left lane is for 110 km/h and more. */
const LEFT_MIN = 112 / 3.6;

/** Back in its own lane this long before leaving that road (m). */
const HOME = { town: 90, fast: 450 };

export interface Around { track: Track; s: number; body: PilotBody; lane: LaneView; movers: readonly Mover[]; distance: number; top: number }

/** The button: how long it looks for a gap (s), and how much slower they may be (m/s). */
const ASK = 20, ASK_SLOWER = 0.8;
/** What becomes of a request: going; over; nobody in front; they ride as fast as us; no lane for it; no gap in time. */
export type PassNews = 'go' | 'done' | 'nobody' | 'fast' | 'lane' | 'gap';
/** The lane beside, in town, by which to go past. */
const BESIDE: Partial<Record<CityLane, CityLane>> = { outer: 'inner', inner: 'outer', hover: 'outer' };

export class Overtake {
  /** In the left lane, or asking for it. */
  out = false;
  /** The line it left, and where on it; over in the other lane; since when it asks (s). */
  private from: { track: Track; s: number } | null = null;
  private across = false;
  private since = 0;
  /** On the highway (else in town). */
  private fast = false;
  private slow = 0;
  /** Speed of the one in front a moment ago: pulling away from a light is not being slow. */
  private pace = 0;
  private free = 0;
  /** The button was pressed: seconds left to find a gap; this pass comes from it. */
  private want = 0;
  private asked = false;
  /** Metres from the lane it left to the other one (+ to the right), and the player's lanes then. */
  private step = -LANE;
  private via: CityLane = 'inner';
  private kept = '';
  /** To be told to the player (the button only). */
  private said: PassNews | null = null;

  reset() {
    this.out = this.across = this.asked = false;
    this.from = null;
    this.slow = this.free = this.want = 0;
  }

  /** The button: go past whoever is in front (pressed again: never mind). */
  ask() {
    if (this.want > 0 || (this.out && this.asked)) this.reset();
    else if (!this.out) this.want = ASK;
  }
  /** 0: no pass asked for; 1: looking for a gap; 2: going past. */
  get state(): 0 | 1 | 2 {
    return this.out ? 2 : this.want > 0 ? 1 : 0;
  }
  /** The button's, not the model's own idea. */
  get byHand() {
    return this.asked || this.want > 0;
  }
  news(): PassNews | null {
    const n = this.said;
    this.said = null;
    return n;
  }
  private drop(why: PassNews) {
    this.reset();
    this.said = why;
  }

  /** The button's request: gone about as soon as there is room. */
  private request(dt: number, own: Lanes, o: Around) {
    this.want -= dt;
    const fast = o.track.kindAt(o.s) === 'highway';
    if (fast ? own.highwayLane === 'left' : !BESIDE[own.cityLane]) return this.drop('lane');
    if (this.want <= 0) return this.drop('gap');
    // (in a junction, changing lane: a moment later)
    if (!o.lane.plain || (!fast && o.track.kindAt(o.s) !== 'lane')) return;
    const lead = this.lead(o);
    if (!lead) return this.drop('nobody');
    if (lead.speed > this.topIn(o, fast) - ASK_SLOWER) return this.drop('fast');
    this.step = fast ? -LANE : CITY_LANE_OFFSET[BESIDE[own.cityLane]!] - CITY_LANE_OFFSET[own.cityLane];
    this.via = BESIDE[own.cityLane] ?? 'inner';
    if (!this.worth(own, o, true)) return;
    this.want = 0;
    this.go(o);
    this.asked = true;
    this.kept = `${own.cityLane}${own.highwayLane}`;
    this.said = 'go';
  }
  private go(o: Around) {
    this.out = true;
    this.fast = o.track.kindAt(o.s) === 'highway';
    this.from = { track: o.track, s: o.s };
    this.across = false;
    this.since = 0;
    this.free = 0;
  }
  /** Our speed once in the other lane (the highway's left lane: 110 km/h at least). */
  private topIn(o: Around, fast: boolean) {
    const mine = Math.min(o.track.limitAt(o.s), o.top);
    return fast ? Math.max(mine, Math.min(o.top, LEFT_MIN)) : mine;
  }

  /** The lanes to ask for, from those the player chose. `auto`: goes past by itself too (the model). */
  lanes(dt: number, own: Lanes, o: Around | null, auto = true): Lanes {
    // (the player picked another lane meanwhile: theirs)
    if (this.asked && this.kept !== `${own.cityLane}${own.highwayLane}`) this.reset();
    if (!o) {
      // (just asked: the line is not known yet)
      const want = this.out ? 0 : Math.max(0, this.want - dt);
      this.reset();
      this.want = want;
    }
    // (held at a light or a STOP sign: nothing changes there)
    else if (o.lane.stopAt !== null && o.lane.stopAt - o.lane.at < 25) {
      if (!this.out) this.slow = 0;
    }
    else if (this.out) {
      this.since += dt;
      this.free = this.back(own, o) ? this.free + dt : 0;
      if (this.free > 0.6) {
        if (this.asked) this.said = this.across ? 'done' : 'gap';
        this.reset();
      }
    } else if (this.want > 0) this.request(dt, own, o);
    else if (auto) {
      const lead = this.lead(o), gains = lead ? lead.speed - this.pace : 0;
      this.pace += gains * Math.min(1, dt / 1.5);
      this.step = -LANE;
      this.via = 'inner';
      this.slow = this.worth(own, o) && gains < 0.7 ? this.slow + dt : Math.max(0, this.slow - dt);
      if (this.slow > AFTER) this.go(o);
    }
    if (!this.out) return own;
    return this.fast ? { ...own, highwayLane: 'left' } : { ...own, cityLane: this.via };
  }

  /** Those riding our way in the lane `side` metres to our right, by how far ahead they are (their nearest end). */
  private in(o: Around, side: number): { ds: number; speed: number }[] {
    const l: { ds: number; speed: number }[] = [];
    for (const m of o.movers) {
      if (Math.hypot(m.x - o.body.x, m.z - o.body.z) > 95) continue;
      const p = o.track.project(m.x, m.z, o.s, 60, 95), h = o.track.at(p.s), along = Math.sin(m.heading) * h.hx + Math.cos(m.heading) * h.hz;
      if (along > 0.7 && Math.abs(p.lat - side) < 1.8) l.push({ ds: p.s - o.s, speed: m.speed * along });
    }
    return l;
  }

  private worth(own: Lanes, o: Around, asked = false): boolean {
    const { lane, track, s, body: b } = o, v = Math.hypot(b.vx, b.vz), at = track.kindAt(s), fast = at === 'highway';
    if (!lane.plain || lane.stopAt !== null || (at !== 'lane' && !fast) || (fast ? own.highwayLane === 'left' : !asked && own.cityLane !== 'outer')) return false;
    const mine = asked ? this.topIn(o, fast) : Math.min(track.limitAt(s), o.top);
    if (fast && mine < LEFT_MIN - 1) return false;
    const lead = this.lead(o);
    if (!lead || lead.speed < RIDES || lead.speed > mine - (asked ? ASK_SLOWER : SLOWER) || lead.ds > wantedGap(o.distance, v) * 1.3 + 14) return false;
    // Straight on long enough to go past and come back
    const need = Math.min(fast ? 600 : 160, ((lead.ds + 20) / (mine - lead.speed)) * mine * 0.6);
    if (!this.straight(o, need + (fast ? HOME.fast : HOME.town))) return false;
    // Nobody standing there or crossing it (on foot, broken down, coming the other way)
    if (this.blocked(o, need)) return false;
    // Nobody slow in that lane either, nobody beside us
    return !this.in(o, this.step).some((m) => (m.ds > -8 && m.ds < 14) || (m.ds >= 14 && m.ds < 70 && m.speed < mine - SLOWER) || (m.ds <= -8 && m.speed > v + 1 && -m.ds / (m.speed - v) < 5));
  }

  /** Whoever rides in front of us. */
  private lead(o: Around) {
    return this.in(o, 0).filter((m) => m.ds > 0).sort((a, c) => a.ds - c.ds)[0];
  }

  /** Somebody in the other lane, or about to be, who does not ride our way. */
  private blocked(o: Around, far: number): boolean {
    // (across the way: from our lane to a little past the other; the hover lane's other half goes the other way)
    const side = Math.sign(this.step), near = Math.abs(this.step) < LANE - 0.5 ? 1.9 : -2, end = Math.abs(this.step) + 2.6;
    return o.movers.some((m) => {
      if (Math.hypot(m.x - o.body.x, m.z - o.body.z) > far + 10) return false;
      const p = o.track.project(m.x, m.z, o.s, 10, far + 10), h = o.track.at(p.s), along = Math.sin(m.heading) * h.hx + Math.cos(m.heading) * h.hz;
      return p.s > o.s - 5 && p.lat * side > near && p.lat * side < end && (m.speed < RIDES || along < 0.7);
    });
  }

  /** The same road for `far` metres: no turning off, not there yet. */
  private straight({ track, s }: Around, far: number): boolean {
    if (s + far > track.length) return false;
    const at = track.kindAt(s);
    for (let d = 6; d < far; d += 6) if ((track.kindAt(s + d) === 'highway') !== (at === 'highway') || track.kindAt(s + d) === 'uturn' || (at === 'lane' && track.kindAt(s + d) === 'turn')) return false;
    return true;
  }

  /** Nobody to go past any more: our lane is free from a little behind us to well ahead. */
  private back(own: Lanes, o: Around): boolean {
    if (this.from && !this.across) {
      const { track, s } = this.from, p = track.project(o.body.x, o.body.z, s, 15, 60);
      this.from.s = p.s;
      this.across = p.lat * Math.sign(this.step) > Math.abs(this.step) * 0.6;
      if (!this.across) {
        // Still in the first lane: moving over now, or waiting for a gap as long as it is worth it
        const q = o.track.at(o.s + 50), moving = !o.lane.plain || track.project(q.x, q.z, p.s + 50, 40, 60).lat * Math.sign(this.step) > Math.abs(this.step) * 0.4;
        return this.since > PATIENCE || (!moving && !this.worth(own, o, this.asked));
      }
    }
    // (changing lane now: it ends first)
    if (!o.lane.plain) return false;
    // (its way off, or the end of the trip, is near: back now)
    if (!this.straight(o, o.track.kindAt(o.s) === 'highway' ? HOME.fast : HOME.town)) return true;
    const v = Math.hypot(o.body.vx, o.body.vz);
    return !this.in(o, -this.step).some((m) => m.ds > -14 && m.ds < Math.max(30, wantedGap(o.distance, v) + 10) && m.speed < v + 1);
  }
}
