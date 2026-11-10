// Traffic cars drawn with the designer's models (tenza_city.blend, see
// CityModels): per car type its paint (the car's colour from the game's
// palette, per instance), glass, trim, lights and, for the police, the two
// halves of the light bar (flashing red / blue); the four wheels of every car
// are instances of one wheel (tyre + chrome rim) that spins with the distance
// driven, the front ones steering into the turns. Blinkers (the .blend has
// none): an amber lamp at each corner, beside the headlights and above the
// tail lights, flashing on the side of a lane change or a turn.
// All instanced (only the cars there are drawn): about 25 draw calls for the whole traffic.
import * as THREE from 'three';
import type { CityModels } from './CityModels';

export type CarType = 'taxi' | 'police' | 'sedan' | 'suv' | 'van';
export const CAR_TYPES: CarType[] = ['taxi', 'police', 'sedan', 'suv', 'van'];
/** Size of each type (as in city_npcs.py's CARS). */
export const CAR_DIMS: Record<CarType, { w: number; l: number; h: number }> = {
  taxi: { w: 2.0, l: 4.6, h: 1.5 },
  police: { w: 2.0, l: 4.8, h: 1.55 },
  sedan: { w: 2.0, l: 4.5, h: 1.45 },
  suv: { w: 2.1, l: 4.9, h: 1.9 },
  van: { w: 2.2, l: 5.4, h: 2.4 },
};
/** Wheel radius (m): a turn of the wheel every 2πr of road. */
export const WHEEL_RADIUS = 0.36;

/** Where the four wheels of a type are: x (±), axle height, z (±; front +). */
export function wheelLayout(type: CarType): { x: number; y: number; z: number } {
  const d = CAR_DIMS[type];
  return { x: d.w / 2 - 0.17, y: 0.36, z: 0.32 * d.l };
}

/** What the traffic gives for each car drawn this frame. */
export interface CarPose {
  type: CarType;
  matrix: THREE.Matrix4;
  color: THREE.Color;
  /** Wheel turn (rad, grows with the distance driven). */
  spin: number;
  /** Front wheels steering angle (rad, + = to the left). */
  steer: number;
  /** Police: light bar phase (true = red side lit), and how bright. */
  barRed: boolean;
  /** Blinker: side (-1 left, 1 right, 0 none, 2 both: unlocked / hazard) and flash phase (lit or not). */
  blink?: -1 | 0 | 1 | 2;
  blinkOn?: boolean;
}

const BLINK_ON = new THREE.Color(1, 0.55, 0.05);
const BLINK_OFF = new THREE.Color(0.22, 0.1, 0.02);

/** Blinker lamps of a type, from where its lights are: centre and size (car frame, x > 0 = left side). */
function blinkerLamps(lights: THREE.BufferGeometry, l: number): { pos: THREE.Vector3; size: THREE.Vector3 }[] {
  const p = lights.attributes.position;
  const front = new THREE.Box3(), rear = new THREE.Box3();
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    if (v.x <= 0) continue;
    // the lamps at the very ends (not a taxi sign on the roof)
    if (v.z > 0.4 * l) front.expandByPoint(v);
    else if (v.z < -0.4 * l) rear.expandByPoint(v);
  }
  const out: { pos: THREE.Vector3; size: THREE.Vector3 }[] = [];
  for (const side of [1, -1]) {
    if (!front.isEmpty()) {
      // beside the headlight, on the outside
      out.push({ pos: new THREE.Vector3(side * (front.max.x + 0.06), (front.min.y + front.max.y) / 2, front.max.z - 0.025), size: new THREE.Vector3(0.1, front.max.y - front.min.y, 0.06) });
    }
    if (!rear.isEmpty()) {
      // the outer part of the tail light, just above it
      out.push({ pos: new THREE.Vector3(side * (rear.max.x - 0.07), rear.max.y + 0.035, rear.min.z + 0.025), size: new THREE.Vector3(0.14, 0.05, 0.06) });
    }
  }
  return out;
}

const BAR_RED_ON = new THREE.Color(1, 0.08, 0.06);
const BAR_RED_OFF = new THREE.Color(0.18, 0.02, 0.02);
const BAR_BLUE_ON = new THREE.Color(0.12, 0.35, 1);
const BAR_BLUE_OFF = new THREE.Color(0.02, 0.04, 0.16);

interface TypeMeshes {
  paint: THREE.InstancedMesh;
  glass: THREE.InstancedMesh;
  trim: THREE.InstancedMesh;
  lights: THREE.InstancedMesh;
  barRed: THREE.InstancedMesh | null;
  barBlue: THREE.InstancedMesh | null;
  /** Cars of this type drawn this frame (the instances used come first). */
  n: number;
}

export class CarFleet {
  readonly group = new THREE.Group();
  private types = {} as Record<CarType, TypeMeshes>;
  private tyre: THREE.InstancedMesh;
  private rim: THREE.InstancedMesh;
  private wheels = 0;
  /** Blinker lamps: one box instanced at every corner of every car. */
  private blinker: THREE.InstancedMesh;
  private lamps = {} as Record<CarType, { pos: THREE.Vector3; size: THREE.Vector3 }[]>;
  private lampCount = 0;
  private s = new THREE.Matrix4();
  private w = new THREE.Matrix4();
  private t = new THREE.Matrix4();
  private r = new THREE.Matrix4();
  private flip = new THREE.Matrix4().makeRotationY(Math.PI);

  /** `capacity`: cars of each type at most. */
  constructor(models: CityModels, private capacity: number, shadows: boolean) {
    this.group.name = 'traffic-cars';
    const paint = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.28, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x0b1220, roughness: 0.06, metalness: 0.3 });
    const trim = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.1 });
    const lights = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    const bar = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const mk = (key: string, mat: THREE.Material, count: number, cast: boolean) => {
      const geo = models.get(key);
      if (!geo) return null;
      const m = new THREE.InstancedMesh(geo, mat, count);
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = cast && shadows;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(m);
      return m;
    };
    for (const type of CAR_TYPES) {
      const p = mk(`car/${type}/paint`, paint, capacity, true)!;
      p.setColorAt(0, new THREE.Color());
      const br = mk(`car/${type}/barRed`, bar, capacity, false);
      const bb = mk(`car/${type}/barBlue`, bar, capacity, false);
      br?.setColorAt(0, BAR_RED_OFF);
      bb?.setColorAt(0, BAR_BLUE_OFF);
      this.types[type] = {
        paint: p,
        glass: mk(`car/${type}/glass`, glass, capacity, true)!,
        trim: mk(`car/${type}/trim`, trim, capacity, true)!,
        lights: mk(`car/${type}/lights`, lights, capacity, false)!,
        barRed: br,
        barBlue: bb,
        n: 0,
      };
    }
    const wheels = capacity * CAR_TYPES.length * 4;
    this.tyre = mk('car/wheel/tyre', new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 }), wheels, true)!;
    this.rim = mk('car/wheel/rim', new THREE.MeshStandardMaterial({ color: 0xc7cbd3, roughness: 0.18, metalness: 1 }), wheels, false)!;
    for (const type of CAR_TYPES) this.lamps[type] = blinkerLamps(models.get(`car/${type}/lights`)!, CAR_DIMS[type].l);
    this.blinker = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), wheels);
    this.blinker.count = 0;
    this.blinker.frustumCulled = false;
    this.blinker.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.blinker.setColorAt(0, BLINK_OFF);
    this.group.add(this.blinker);
  }

  /** Starts a frame: only the cars set until end() are drawn. */
  begin() {
    for (const type of CAR_TYPES) this.types[type].n = 0;
    this.wheels = 0;
    this.lampCount = 0;
  }

  set(p: CarPose) {
    const m = this.types[p.type];
    if (m.n >= this.capacity) return;
    const i = m.n++;
    m.paint.setMatrixAt(i, p.matrix);
    m.paint.setColorAt(i, p.color);
    m.glass.setMatrixAt(i, p.matrix);
    m.trim.setMatrixAt(i, p.matrix);
    m.lights.setMatrixAt(i, p.matrix);
    if (m.barRed && m.barBlue) {
      m.barRed.setMatrixAt(i, p.matrix);
      m.barBlue.setMatrixAt(i, p.matrix);
      m.barRed.setColorAt(i, p.barRed ? BAR_RED_ON : BAR_RED_OFF);
      m.barBlue.setColorAt(i, p.barRed ? BAR_BLUE_OFF : BAR_BLUE_ON);
    }
    // Wheels: around the axle (spin), the front ones turned (steer); the right
    // ones (x < 0, the car facing +z) are the wheel turned round (spokes outside)
    const L = wheelLayout(p.type);
    for (let k = 0; k < 4; k++) {
      const x = k & 1 ? -L.x : L.x, z = k & 2 ? -L.z : L.z;
      this.t.makeTranslation(x, L.y, z);
      this.w.multiplyMatrices(p.matrix, this.t);
      if (z > 0 && p.steer !== 0) this.w.multiply(this.r.makeRotationY(p.steer));
      this.w.multiply(this.r.makeRotationX(p.spin));
      if (x < 0) this.w.multiply(this.flip);
      this.tyre.setMatrixAt(this.wheels, this.w);
      this.rim.setMatrixAt(this.wheels, this.w);
      this.wheels++;
    }
    // Blinkers: those of the side shown lit while flashing
    for (const lamp of this.lamps[p.type]) {
      if (this.lampCount >= this.blinker.instanceMatrix.count) break;
      this.w.multiplyMatrices(p.matrix, this.t.makeTranslation(lamp.pos.x, lamp.pos.y, lamp.pos.z));
      this.w.multiply(this.s.makeScale(lamp.size.x, lamp.size.y, lamp.size.z));
      this.blinker.setMatrixAt(this.lampCount, this.w);
      const lit = p.blinkOn && p.blink !== 0 && p.blink !== undefined && (p.blink === 2 || Math.sign(lamp.pos.x) === -p.blink);
      this.blinker.setColorAt(this.lampCount, lit ? BLINK_ON : BLINK_OFF);
      this.lampCount++;
    }
  }

  /** Draws what was set this frame. */
  end() {
    for (const type of CAR_TYPES) {
      const m = this.types[type];
      for (const im of [m.paint, m.glass, m.trim, m.lights, m.barRed, m.barBlue]) {
        if (!im) continue;
        im.count = m.n;
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      }
    }
    this.tyre.count = this.rim.count = this.wheels;
    this.tyre.instanceMatrix.needsUpdate = true;
    this.rim.instanceMatrix.needsUpdate = true;
    this.blinker.count = this.lampCount;
    this.blinker.instanceMatrix.needsUpdate = true;
    if (this.blinker.instanceColor) this.blinker.instanceColor.needsUpdate = true;
  }
}
