// The police films, in 16:9 (pure, tested by scripts/test-identity.ts): which
// shot to show at each moment of a check (IdentityCheck) and of a chase that
// begins, where the camera stands for it, and the black bars that bring the
// picture to 16:9. The engine draws it (GameEngine.film), the bars and the
// words are components/PoliceCinema.
import type { CheckPhase } from './IdentityCheck';

/** The bars (px) round a 16:9 picture in a window: above and below, or on both sides. */
export function cinemaBars(w: number, h: number): { x: number; y: number } {
  if (w <= 0 || h <= 0) return { x: 0, y: 0 };
  const wide = w * 9 > h * 16;
  return { x: wide ? Math.round((w - (h * 16) / 9) / 2) : 0, y: wide ? 0 : Math.round((h - (w * 9) / 16) / 2) };
}
/** The camera's angle (°, top to bottom of the window) for a shot of `fov` in the 16:9 picture: in a narrow window it is only a band of it. */
export const filmFov = (fov: number, aspect: number): number => (Math.atan(Math.tan((fov * Math.PI) / 360) * Math.max(1, 16 / 9 / aspect)) * 360) / Math.PI;

export type CinemaKind = 'check' | 'chase' | 'arrest';
/**
 * lights: the police car behind, seen from before the rider; pull: both stopped,
 * from the side; walk: the officer comes; talk: the two of them; card: him,
 * looking at the card; face: the rider's face; officer: him speaking; off: the
 * rider and their board; start: the police car sets off; flee: the rider, the
 * car behind; gap: both from the side, high up.
 */
export type CinemaShot = 'lights' | 'pull' | 'walk' | 'talk' | 'card' | 'face' | 'officer' | 'off' | 'start' | 'flee' | 'gap';

/** The shot of a check: by its step, how long into it, and whether the rider still moves. */
export function checkShot(phase: CheckPhase, t: number, moving: boolean): CinemaShot {
  switch (phase) {
    case 'stop': return moving ? 'lights' : 'pull';
    case 'walk': return t < 1.6 ? 'pull' : 'walk';
    case 'ask': return t < 2.2 ? 'officer' : 'talk';
    case 'card': return 'card';
    case 'face': return 'face';
    case 'getoff': return t < 2 ? 'officer' : 'off';
    case 'stranger': return 'officer';
    case 'verify': return 'talk';
    case 'known': return t < 1.4 ? 'officer' : 'face';
    case 'ok': return t < 2.8 ? 'officer' : 'talk';
  }
}

/** The opening of a chase (s), its shots one after the other. */
export const CHASE_SHOTS: [CinemaShot, number][] = [['start', 1.1], ['flee', 1.1], ['gap', 1]];
export const CHASE_SECS = CHASE_SHOTS.reduce((a, s) => a + s[1], 0);
export function chaseShot(t: number): CinemaShot {
  let at = 0;
  for (const [s, d] of CHASE_SHOTS) if (t < (at += d)) return s;
  return CHASE_SHOTS[CHASE_SHOTS.length - 1][0];
}
/** Not again for this long (s). */
export const CHASE_AGAIN = 60;
/** From this many stars, a chase that begins has its opening (a check left: always). */
export const CHASE_STARS = 3;
/** The police car that shows in it must be this near (m); waited for this long (s). */
const CHASE_NEAR = 140, CHASE_WAIT = 7;
/** Skipped by a tap or a key, but not by the one that was just pressed to flee (s). */
export const SKIP_FROM = 0.5;
/** Alone, a chase that begins at speed goes by in slow motion (×), faster than this (m/s). */
export const CHASE_SLOW = 0.35, SLOW_FROM = 8;

/** When the opening of a chase plays, and for how long yet. */
export class ChaseOpening {
  /** Playing for (s), null: not. */
  t: number | null = null;
  /** The game's pace meanwhile. */
  pace = 1;
  private stars = 0;
  private wait = 0;
  private rest = 0;

  /** `fled`: a check has just been left; `car`: how far the nearest police car after the rider is (m); `on`: wanted by the player. */
  update(dt: number, i: { stars: number; fled: boolean; car: number; speed: number; on: boolean; alone: boolean }): boolean {
    this.rest = Math.max(0, this.rest - dt);
    const began = this.stars === 0 && i.stars >= CHASE_STARS;
    this.stars = i.stars;
    if (this.t !== null) {
      this.t += dt;
      if (this.t >= CHASE_SECS || i.stars === 0) this.stop();
      return this.t !== null;
    }
    if (i.fled || began) this.wait = CHASE_WAIT;
    if (this.wait <= 0) return false;
    this.wait = i.stars > 0 ? this.wait - dt : 0;
    if (!i.on || this.rest > 0) this.wait = 0;
    else if (this.wait > 0 && i.car < CHASE_NEAR) {
      this.wait = 0;
      this.rest = CHASE_AGAIN;
      this.t = 0;
      this.pace = i.alone && i.speed > SLOW_FROM ? CHASE_SLOW : 1;
    }
    return this.t !== null;
  }
  stop() {
    this.t = null;
    this.pace = 1;
    this.wait = 0;
  }
  /** A tap, a key: over (false: too soon). */
  skip(): boolean {
    if (this.t === null || this.t < SKIP_FROM) return false;
    this.stop();
    return true;
  }
}

export interface Actor { x: number; y: number; z: number; heading: number }
export interface CinemaPose { px: number; py: number; pz: number; lx: number; ly: number; lz: number; fov: number }

/** The face of the rider on foot (lower, riding: knees bent) and of the officer above the ground (m). */
const EYES = 1.62, RIDE_UP = -0.12, HIS_EYES = 1.72;

/**
 * Where the camera stands for a shot, written into `out`. `side`: 1, on the
 * rider's right; -1, on their left. `t`: how long the shot has been on (a slow
 * move in). Without a car or an officer, the shot is on the rider alone.
 */
export function cinemaPose(shot: CinemaShot, t: number, rider: Actor, mounted: boolean, car: Actor | null, officer: Actor | null, side: 1 | -1, out: CinemaPose): CinemaPose {
  const s = Math.sin(rider.heading), c = Math.cos(rider.heading);
  // (a point `f` m ahead of the rider, `r` m to their right)
  const put = (f: number, r: number, y: number) => {
    out.px = rider.x + s * f - c * r;
    out.pz = rider.z + c * f + s * r;
    out.py = rider.y + y;
  };
  const look = (x: number, y: number, z: number, fov: number) => {
    out.lx = x;
    out.ly = y;
    out.lz = z;
    out.fov = fov;
  };
  const eyes = rider.y + EYES + (mounted ? RIDE_UP : 0);
  const slow = Math.min(1, t / 4);
  // the way from the rider to the officer (standing where he would without him)
  let ox = c * 0.84 + s * 0.55, oz = -s * 0.84 + c * 0.55, od = 1.4;
  if (officer) {
    const dx = officer.x - rider.x, dz = officer.z - rider.z;
    od = Math.max(0.6, Math.hypot(dx, dz));
    ox = dx / od;
    oz = dz / od;
  }
  switch (shot) {
    case 'lights': {
      put(4.6, 1.5 * side, 1.25);
      look(rider.x - s * 2.5, rider.y + 1.05, rider.z - c * 2.5, 46);
      return out;
    }
    case 'pull': {
      const back = car ? Math.min(12, Math.hypot(car.x - rider.x, car.z - rider.z)) / 2 : 3;
      put(2.2 - slow * 0.8, 5.4 * side, 1.7);
      look(rider.x - s * back, rider.y + 0.9, rider.z - c * back, 52);
      return out;
    }
    case 'walk': {
      // over the rider's shoulder, towards him
      out.px = rider.x - ox * 1.5 - oz * 0.75 * side;
      out.pz = rider.z - oz * 1.5 + ox * 0.75 * side;
      out.py = rider.y + 1.85;
      const near = Math.min(od, 7);
      look(rider.x + ox * near, rider.y + 1.15, rider.z + oz * near, 42);
      return out;
    }
    case 'talk':
    case 'off': {
      const wide = shot === 'off';
      put(wide ? 4.3 : 3.6 - slow * 0.3, (wide ? 2 : 1.1) * side, wide ? 1.35 : 1.6);
      const k = Math.min(1, od * 0.5);
      look(rider.x + ox * k, rider.y + (wide ? 0.95 : 1.25), rider.z + oz * k, wide ? 44 : 38);
      return out;
    }
    case 'card':
    case 'officer': {
      // from beside the rider's head: him, chest and face
      const at = officer ?? { x: rider.x + ox * od, y: rider.y, z: rider.z + oz * od }, close = shot === 'card';
      const d = (close ? 1.5 : 1.45) - slow * 0.12;
      out.px = at.x - ox * d - oz * 0.42 * side;
      out.pz = at.z - oz * d + ox * 0.42 * side;
      out.py = at.y + (close ? 1.78 : 1.62);
      // (the card is shown on the left of the picture: him on its right)
      const by = close ? 0.24 : 0;
      look(at.x + oz * by, at.y + (close ? HIS_EYES - 0.14 : HIS_EYES - 0.1), at.z - ox * by, close ? 38 : 34);
      return out;
    }
    case 'face': {
      // from the officer's eyes, nearer and nearer
      const d = 1.25 - slow * 0.25;
      out.px = rider.x + ox * d;
      out.pz = rider.z + oz * d;
      out.py = eyes + 0.06;
      look(rider.x - oz * 0.2, eyes, rider.z + ox * 0.2, 30);
      return out;
    }
    case 'start': {
      const a = car ?? rider, as = Math.sin(a.heading), ac = Math.cos(a.heading);
      out.px = a.x + as * 5.2 - ac * 1.2 * side;
      out.pz = a.z + ac * 5.2 + as * 1.2 * side;
      out.py = a.y + 0.75;
      look(a.x, a.y + 0.95, a.z, 50);
      return out;
    }
    case 'flee': {
      put(4.4 + slow, 1.4 * side, 1);
      look(rider.x - s, rider.y + 1.15, rider.z - c, 54);
      return out;
    }
    case 'gap': {
      const back = car ? Math.min(14, Math.hypot(car.x - rider.x, car.z - rider.z)) / 2 : 3;
      put(-back + 3, 8.5 * side, 3.6);
      look(rider.x - s * back, rider.y + 0.8, rider.z - c * back, 56);
      return out;
    }
  }
}
