// Making way for the police: a police car after another player comes up from
// behind, siren on. The autopilots (the usual one and TENZA PILOT) take the
// right lane and slow down until it has gone past, then go back to the
// player's lane. Like the overtaking, this only says which lane to ask for:
// the usual autopilot looks at the blind spots and changes lane.
import type { Lanes } from './overtake';

export interface PoliceNear { x: number; z: number; heading: number; speed: number }
export interface Rider { x: number; z: number; heading: number; speed: number }

/** Heard from this far behind (m), on the same road (m aside), until this far in front. */
const BEHIND = 110, ASIDE = 10, PAST = 8;
/** It stays on the right this much longer (s): often another car follows. */
const AFTER = 3;
/** Share of the chosen speed kept meanwhile. */
const EASY = 0.75;

export class GiveWay {
  private left = 0;
  private said = false;

  get on() {
    return this.left > 0;
  }
  /** Share of the player's speed. */
  get pace() {
    return this.on ? EASY : 1;
  }
  reset() {
    this.left = 0;
    this.said = false;
  }

  update(dt: number, me: Rider, police: readonly PoliceNear[]) {
    const fx = Math.sin(me.heading), fz = Math.cos(me.heading);
    const coming = police.some((p) => {
      const dx = p.x - me.x, dz = p.z - me.z, behind = -(dx * fx + dz * fz);
      if (behind < -PAST || behind > BEHIND || Math.abs(dx * fz - dz * fx) > ASIDE) return false;
      // (our way, and catching up: not one that rides behind at our pace)
      return Math.sin(p.heading) * fx + Math.cos(p.heading) * fz > 0.6 && p.speed > Math.max(4, me.speed * (this.on ? 0.8 : 1.05));
    });
    this.left = coming ? AFTER : Math.max(0, this.left - dt);
    if (!this.on) this.said = false;
  }

  /** The lanes to ask for: the right one (the hover lane is out of its way already). */
  lanes(own: Lanes): Lanes {
    return this.on ? { highwayLane: 'right', cityLane: own.cityLane === 'inner' ? 'outer' : own.cityLane } : own;
  }

  /** To be told to the player, once each time. */
  news(): boolean {
    if (!this.on || this.said) return false;
    this.said = true;
    return true;
  }
}
