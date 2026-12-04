// Mode tournage (F9 / F10): the shots of the cinematic camera, to film a
// trailer without any interface. Pure maths (no three.js): where the camera
// is and what it looks at, for each shot, at time t into it.
//
// Two kinds of shots:
//  - around the rider (they follow the board wherever it rides): orbit,
//    low tracking, from the front, roadside fly-by, drone;
//  - over the world (the rider is left where it is): the Mont Givré seen from
//    its summit, a flight up its road, a travelling shot along the A1, the city
//    from above.
import { MT_LENGTH, MT_PLATEAU, MT_TOP, mtFrame, mtProject } from '../data/mountain';
import { HIGHWAY_LENGTH, getHighwayPointAtS, getHighwayS } from '../utils/navigation';

export type ShotId = 'orbit' | 'side' | 'front' | 'flyby' | 'drone' | 'peak' | 'mtroad' | 'highway' | 'city';
/** In the order F10 goes through them. */
export const SHOTS: ShotId[] = ['orbit', 'side', 'front', 'flyby', 'drone', 'peak', 'mtroad', 'highway', 'city'];
/** The shots over the world (the world is built round the camera, not the rider). */
export const WORLD_SHOTS: ReadonlySet<ShotId> = new Set<ShotId>(['peak', 'mtroad', 'highway', 'city']);

export interface Rider {
  x: number;
  y: number;
  z: number;
  /** Heading (rad, 0 = +z) and forward speed (m/s). */
  heading: number;
  speed: number;
}
export interface ShotPose {
  pos: { x: number; y: number; z: number };
  look: { x: number; y: number; z: number };
  fov: number;
  /** Follow the pose softly (shots round the rider) or exactly (flights). */
  smooth: boolean;
}
/** What a shot keeps from one frame to the next (the fly-by's spot, where a flight started). */
export interface ShotMemory {
  spot?: { x: number; y: number; z: number };
  s0?: number;
}

const wrap = (s: number, len: number) => ((s % len) + len) % len;

/**
 * The camera of `shot`, `t` seconds into it. `ground(x, z)`: the height of
 * the land there (the camera stays above it). `mem` keeps what the shot
 * chose when it started.
 */
export function shotPose(shot: ShotId, t: number, r: Rider, mem: ShotMemory, ground: (x: number, z: number) => number): ShotPose {
  const fx = Math.sin(r.heading), fz = Math.cos(r.heading);
  // right of the board: forward × up
  const rx = -fz, rz = fx;
  const eye = { x: r.x, y: r.y + 1.1, z: r.z };
  const above = (p: { x: number; y: number; z: number }, h: number) => ({ ...p, y: Math.max(p.y, ground(p.x, p.z) + h) });
  switch (shot) {
    case 'orbit': {
      // slowly round the rider (a turn in 24 s), a little above the head
      const a = r.heading + Math.PI + t * ((Math.PI * 2) / 24);
      const pos = above({ x: r.x + Math.sin(a) * 6.5, y: r.y + 2.2, z: r.z + Math.cos(a) * 6.5 }, 0.6);
      return { pos, look: eye, fov: 55, smooth: true };
    }
    case 'side': {
      // tracking alongside, low (the road rushing by), a little ahead
      const pos = above({ x: r.x + rx * 3.6 + fx * 1.2, y: r.y + 0.7, z: r.z + rz * 3.6 + fz * 1.2 }, 0.35);
      return { pos, look: { x: eye.x + fx * 0.8, y: eye.y - 0.2, z: eye.z + fz * 0.8 }, fov: 50, smooth: true };
    }
    case 'front': {
      // ahead of the board, looking back at the rider coming (further at speed)
      const d = 6 + Math.min(6, Math.abs(r.speed) * 0.18);
      const pos = above({ x: r.x + fx * d - rx * 0.8, y: r.y + 1.3, z: r.z + fz * d - rz * 0.8 }, 0.5);
      return { pos, look: eye, fov: 48, smooth: true };
    }
    case 'flyby': {
      // a camera standing by the road ahead: the rider comes, passes, and it moves on
      const ahead = 18 + Math.abs(r.speed) * 1.6;
      const spot = mem.spot;
      const dx = spot ? spot.x - r.x : 0, dz = spot ? spot.z - r.z : 0;
      const along = dx * fx + dz * fz;
      if (!spot || along < -Math.max(14, Math.abs(r.speed) * 1.2) || Math.hypot(dx, dz) > ahead * 2.5) {
        const sx = r.x + fx * ahead + rx * 5, sz = r.z + fz * ahead + rz * 5;
        mem.spot = { x: sx, y: ground(sx, sz) + 1.4, z: sz };
      }
      return { pos: { ...mem.spot! }, look: eye, fov: 42, smooth: false };
    }
    case 'drone': {
      // high behind, rising slowly
      const h = 14 + Math.min(16, t * 0.6);
      const pos = above({ x: r.x - fx * (16 + h * 0.4), y: r.y + h, z: r.z - fz * (16 + h * 0.4) }, 4);
      return { pos, look: { x: r.x + fx * 6, y: r.y, z: r.z + fz * 6 }, fov: 58, smooth: true };
    }
    case 'peak': {
      // the summit of the Mont Givré: round its plateau (chalet, flag, the
      // valley far below), a turn in 50 s, close enough for every detail
      const a = t * ((Math.PI * 2) / 50);
      const c = MT_PLATEAU;
      const pos = above({ x: c.x + Math.sin(a) * 170, y: MT_TOP + 48, z: c.z + Math.cos(a) * 170 }, 25);
      return { pos, look: { x: c.x, y: MT_TOP + 4, z: c.z }, fov: 55, smooth: false };
    }
    case 'mtroad': {
      // up the mountain road, high above it (from where the rider is on it, else from its foot)
      if (mem.s0 === undefined) mem.s0 = mtProject(r.x, r.z, 80)?.s ?? 0;
      const s = wrap(mem.s0 + t * 40, MT_LENGTH);
      const f = mtFrame(s), g = mtFrame(Math.min(MT_LENGTH, s + 320));
      // (off to the side, so the hairpins swing through the picture without jerking the camera)
      const pos = above({ x: f.x - f.rx * 60, y: f.y + 90, z: f.z - f.rz * 60 }, 60);
      return { pos, look: { x: g.x, y: g.y, z: g.z }, fov: 55, smooth: true };
    }
    case 'highway': {
      // a travelling shot along the A1, beside it and a little above
      if (mem.s0 === undefined) mem.s0 = getHighwayS(r.x, r.z);
      const s = wrap(mem.s0 + t * 28, HIGHWAY_LENGTH);
      const p = getHighwayPointAtS(s), q = getHighwayPointAtS(wrap(s + 6, HIGHWAY_LENGTH));
      const len = Math.hypot(q.x - p.x, q.z - p.z) || 1;
      const ux = (q.x - p.x) / len, uz = (q.z - p.z) / len;
      const base = ground(p.x, p.z);
      const pos = above({ x: p.x + uz * 22, y: base + 9, z: p.z - ux * 22 }, 4);
      const ahead = getHighwayPointAtS(wrap(s + 70, HIGHWAY_LENGTH));
      return { pos, look: { x: ahead.x, y: ground(ahead.x, ahead.z) + 1, z: ahead.z }, fov: 50, smooth: true };
    }
    case 'city':
    default: {
      // the city from above, round its centre (a turn in 120 s)
      const a = t * ((Math.PI * 2) / 120);
      return { pos: { x: Math.sin(a) * 420, y: 160, z: Math.cos(a) * 420 }, look: { x: 0, y: 20, z: 0 }, fov: 55, smooth: false };
    }
  }
}

/** The next shot (F10), after the last one back to the normal camera (null). */
export function nextShot(cur: ShotId | null): ShotId | null {
  if (cur === null) return SHOTS[0];
  const i = SHOTS.indexOf(cur);
  return i < 0 || i === SHOTS.length - 1 ? null : SHOTS[i + 1];
}
