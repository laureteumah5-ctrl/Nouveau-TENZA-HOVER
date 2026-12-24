// The cameras and the distance sensors on the hoverboard (TENZA PILOT AI):
// where each one sits, where it looks and how far. They are the pilot's own
// senses (ai/observation.ts) told as parts: the directions and the reach of
// the rays are read from there, and `senseView` sorts by sensor the very data
// the model gets. Nothing here changes what the model receives.
import { OBS_AT, OBS_SIZE, castFan, type Mover, type PilotSense } from './observation';

/** How far the cameras see (m): the observation's own range (scripts/test-pilot-sensors.ts checks they agree). */
export const CAMERA_RANGE = 70;
/** How many people and vehicles the model reads, the nearest first. */
export const READ_MOVERS = (OBS_SIZE - OBS_AT.movers) / 7;

export interface BoardSensor {
  id: string;
  kind: 'camera' | 'distance';
  /** Its name (utils/i18n_pilot). */
  name: string;
  /** Place on the board, in shares of its size: x -1 left edge … 1 right edge, y 0 bottom … 1 top of the edge there, z -1 tail … 1 nose. */
  mount: { x: number; y: number; z: number };
  /** Where it looks (rad from the nose, + to the right), how wide (rad; 0: a single line), how far (m). */
  angle: number;
  fov: number;
  range: number;
}

/** On the edge of the board, towards `angle`. */
const edge = (angle: number, y: number) => {
  const x = Math.sin(angle), z = Math.cos(angle), k = Math.max(Math.abs(x), Math.abs(z)), r = (v: number) => Math.round((v / k) * 1e6) / 1e6 || 0;
  return { x: r(x), y, z: r(z) };
};

/** Four cameras, a quarter turn each: all round, every direction seen by one of them only. */
export const CAMERAS: readonly BoardSensor[] = (['front', 'right', 'rear', 'left'] as const).map((side, i) => {
  const angle = [0, Math.PI / 2, Math.PI, -Math.PI / 2][i];
  return { id: `cam-${side}`, kind: 'camera', name: `tp_cam_${side}`, mount: edge(angle, 1), angle, fov: Math.PI / 2, range: CAMERA_RANGE };
});

/** One distance sensor per ray of the observation (their directions and reach asked from it). */
export const DISTANCE_SENSORS: readonly BoardSensor[] = (() => {
  const out: BoardSensor[] = [];
  castFan(0, (dx, dz, reach) => {
    const angle = Math.atan2(-dx, dz);
    out.push({ id: `ray-${out.length}`, kind: 'distance', name: 'tp_ray', mount: edge(angle, 0.4), angle, fov: 0, range: reach });
    return Infinity;
  });
  return out;
})();

export const SENSORS: readonly BoardSensor[] = [...CAMERAS, ...DISTANCE_SENSORS];

/** Somebody on foot or on a board (as wide as a person), or a vehicle: the model only knows their size. */
export const kindOf = (m: Pick<Mover, 'hw'>): 'person' | 'vehicle' => (m.hw < 0.5 ? 'person' : 'vehicle');

export interface Seen {
  kind: 'person' | 'vehicle';
  /** From the board's middle (m), and the direction (rad from the nose, + to the right). */
  distance: number;
  angle: number;
  /** The way it faces, from ours (rad, + to the right); half length and half width (m). */
  facing: number;
  hl: number;
  hw: number;
  /** One of the nearest, which the model reads. */
  read: boolean;
}

export interface SensorView {
  cameras: { sensor: BoardSensor; seen: Seen[] }[];
  /** `hit`: something stands at `distance`; else the sensor's whole reach is free. */
  rays: { sensor: BoardSensor; distance: number; hit: boolean }[];
  /** The nearest one on our way, and the metres free before it. */
  front: { kind: Seen['kind']; gap: number } | null;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** The camera which has direction `angle` in its field. */
export const cameraAt = (angle: number) => CAMERAS.find((c) => {
  const a = wrap(angle - c.angle);
  return a >= -c.fov / 2 && a < c.fov / 2;
}) ?? CAMERAS[2];

/** What each sensor sees now. `track`, `s`, `lat`: the line followed, when there is one (else "in front" is straight ahead). */
export function senseView(o: Pick<PilotSense, 'body' | 'movers' | 'ray'> & Partial<Pick<PilotSense, 'track' | 's' | 'lat'>>): SensorView {
  const { body: b, track, s = 0, lat = 0 } = o;
  const sin = Math.sin(b.heading), cos = Math.cos(b.heading);
  const cameras = CAMERAS.map((sensor) => ({ sensor, seen: [] as Seen[] }));
  let front: SensorView['front'] = null;
  o.movers.map((m) => ({ m, d: Math.hypot(m.x - b.x, m.z - b.z) })).filter((n) => n.d < CAMERA_RANGE).sort((u, v) => u.d - v.d).forEach(({ m, d }, i) => {
    const dx = m.x - b.x, dz = m.z - b.z, ahead = dx * sin + dz * cos, right = -dx * cos + dz * sin;
    const kind = kindOf(m), angle = Math.atan2(right, ahead);
    cameras.find((c) => c.sensor === cameraAt(angle))!.seen.push({ kind, distance: d, angle, facing: wrap(b.heading - m.heading), hl: m.hl, hw: m.hw, read: i < READ_MOVERS });
    // (on our way: along the line followed, as wide as the pilot's own rule, ai/follow leadOf)
    let far = ahead, side = right;
    if (track) {
      const p = track.project(m.x, m.z, s + 25, 25, CAMERA_RANGE - 25);
      far = Math.min(p.s - s, d);
      side = p.lat - lat;
    }
    const gap = Math.max(0, far - m.hl - 0.55);
    if (far > 0 && ahead > 0 && Math.abs(side) <= m.hw + 0.8 && (!front || gap < front.gap)) front = { kind, gap };
  });
  const cast = castFan(b.heading, o.ray);
  const rays = DISTANCE_SENSORS.map((sensor, i) => ({ sensor, distance: Math.min(cast[i], sensor.range), hit: cast[i] < sensor.range }));
  return { cameras, rays, front };
}
