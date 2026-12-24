// TENZA PILOT goes past whoever is slow, when there is a second lane on its left
// and that lane is free. This only says which lane to ask for: the usual
// autopilot looks at the blind spots and changes lane (AutopilotSystem), and the
// model rides on in the new one. On its own again: back to the player's lane.
import type { CityLane } from '../game/engine/RoutePlanner';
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

  reset() {
    this.out = this.across = false;
    this.from = null;
    this.slow = this.free = 0;
  }

  /** The lanes to ask for, from those the player chose. */
  lanes(dt: number, own: Lanes, o: Around | null): Lanes {
    if (!o) this.reset();
    // (held at a light or a STOP sign: nothing changes there)
    else if (o.lane.stopAt !== null && o.lane.stopAt - o.lane.at < 25) {
      if (!this.out) this.slow = 0;
    }
    else if (this.out) {
      this.since += dt;
      this.free = this.back(own, o) ? this.free + dt : 0;
      if (this.free > 0.6) this.reset();
    } else {
      const lead = this.lead(o), gains = lead ? lead.speed - this.pace : 0;
      this.pace += gains * Math.min(1, dt / 1.5);
      this.slow = this.worth(own, o) && gains < 0.7 ? this.slow + dt : Math.max(0, this.slow - dt);
      if (this.slow > AFTER) {
        this.out = true;
        this.fast = o.track.kindAt(o.s) === 'highway';
        this.from = { track: o.track, s: o.s };
        this.across = false;
        this.since = 0;
        this.free = 0;
      }
    }
    if (!this.out) return own;
    return this.fast ? { ...own, highwayLane: 'left' } : { ...own, cityLane: 'inner' };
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

  private worth(own: Lanes, o: Around): boolean {
    const { lane, track, s, body: b } = o, v = Math.hypot(b.vx, b.vz), at = track.kindAt(s), fast = at === 'highway';
    if (!lane.plain || lane.stopAt !== null || (at !== 'lane' && !fast) || (fast ? own.highwayLane === 'left' : own.cityLane !== 'outer')) return false;
    const mine = Math.min(track.limitAt(s), o.top);
    if (fast && mine < LEFT_MIN - 1) return false;
    const lead = this.lead(o);
    if (!lead || lead.speed < RIDES || lead.speed > mine - SLOWER || lead.ds > wantedGap(o.distance, v) * 1.3 + 14) return false;
    // Straight on long enough to go past and come back
    const need = Math.min(fast ? 600 : 160, ((lead.ds + 20) / (mine - lead.speed)) * mine * 0.6);
    if (!this.straight(o, need + (fast ? HOME.fast : HOME.town))) return false;
    // Nobody standing there or crossing it (on foot, broken down, coming the other way)
    if (this.blocked(o, need)) return false;
    // Nobody slow in that lane either, nobody beside us
    return !this.in(o, -LANE).some((m) => (m.ds > -8 && m.ds < 14) || (m.ds >= 14 && m.ds < 70 && m.speed < mine - SLOWER) || (m.ds <= -8 && m.speed > v + 1 && -m.ds / (m.speed - v) < 5));
  }

  /** Whoever rides in front of us. */
  private lead(o: Around) {
    return this.in(o, 0).filter((m) => m.ds > 0).sort((a, c) => a.ds - c.ds)[0];
  }

  /** Somebody in the left lane, or about to be, who does not ride our way. */
  private blocked(o: Around, far: number): boolean {
    return o.movers.some((m) => {
      if (Math.hypot(m.x - o.body.x, m.z - o.body.z) > far + 10) return false;
      const p = o.track.project(m.x, m.z, o.s, 10, far + 10), h = o.track.at(p.s), along = Math.sin(m.heading) * h.hx + Math.cos(m.heading) * h.hz;
      return p.s > o.s - 5 && p.lat < 2 && p.lat > -LANE - 2.6 && (m.speed < RIDES || along < 0.7);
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
      this.across = p.lat < -LANE * 0.6;
      if (!this.across) {
        // Still in the first lane: moving over now, or waiting for a gap as long as it is worth it
        const q = o.track.at(o.s + 50), moving = !o.lane.plain || track.project(q.x, q.z, p.s + 50, 40, 60).lat < -LANE * 0.4;
        return this.since > PATIENCE || (!moving && !this.worth(own, o));
      }
    }
    // (changing lane now: it ends first)
    if (!o.lane.plain) return false;
    // (its way off, or the end of the trip, is near: back now)
    if (!this.straight(o, o.track.kindAt(o.s) === 'highway' ? HOME.fast : HOME.town)) return true;
    const v = Math.hypot(o.body.vx, o.body.vz);
    return !this.in(o, LANE).some((m) => m.ds > -14 && m.ds < Math.max(30, wantedGap(o.distance, v) + 10) && m.speed < v + 1);
  }
}
