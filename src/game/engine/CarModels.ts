// Traffic cars drawn with the designer's models (tenza_city.blend, see
// CityModels): per car type its paint (the car's colour from the game's
// palette, per instance), glass, trim, lights and, for the police, the two
// halves of the light bar (flashing red / blue); the four wheels of every car
// are instances of one wheel (tyre + chrome rim) that spins with the distance
// driven, the front ones steering into the turns. Blinkers (the .blend has
// none): an amber lamp at each corner, beside the headlights and above the
// tail lights, flashing on the side of a lane change or a turn.
// All instanced (only the cars there are drawn): about 25 draw calls for the whole traffic,
// one more for all the wipers (see Wipers).
import * as THREE from 'three';
import type { CityModels } from './CityModels';
import { FAR, mergeColored, withIndex } from './cityLods';
import { addVehicleSnow, packFilm } from './SnowLayer';
import { yaoundeCar } from './YaoundeCars';
import { YDE_CAR_DIMS, YDE_CAR_TYPES, YDE_WHEELS, type YdeCarType } from './YaoundeFleet';
import { CAR_FRONT, CAR_REAR, NEVER, WiperBlades, addGlassFilm, findPane, markPanes, type Pane, type WiperState } from './Wipers';

export type CityCarType = 'taxi' | 'police' | 'sedan' | 'suv' | 'van';
export type CarType = CityCarType | YdeCarType;
/** The cars of TENZA. */
export const CAR_TYPES: CityCarType[] = ['taxi', 'police', 'sedan', 'suv', 'van'];
/** Every vehicle of the traffic, those of Yaoundé too (their order: their codes in the shared world). */
export const ALL_CAR_TYPES: CarType[] = [...CAR_TYPES, ...YDE_CAR_TYPES];
/** Size of each type (as in city_npcs.py's CARS). */
export const CAR_DIMS: Record<CarType, { w: number; l: number; h: number }> = {
  taxi: { w: 2.0, l: 4.6, h: 1.5 },
  police: { w: 2.0, l: 4.8, h: 1.55 },
  sedan: { w: 2.0, l: 4.5, h: 1.45 },
  suv: { w: 2.1, l: 4.9, h: 1.9 },
  van: { w: 2.2, l: 5.4, h: 2.4 },
  ...YDE_CAR_DIMS,
};
/** Wheel radius (m): a turn of the wheel every 2πr of road. */
export const WHEEL_RADIUS = 0.36;

/** Where the four wheels of a type are: x (±), axle height, z (±; front +). */
export function wheelLayout(type: CarType): { x: number; y: number; z: number; back: number } {
  const own = YDE_WHEELS[type as YdeCarType];
  if (own) return { x: own.x, y: own.r, z: own.front, back: own.rear };
  const d = CAR_DIMS[type];
  return { x: d.w / 2 - 0.17, y: 0.36, z: 0.32 * d.l, back: -0.32 * d.l };
}
/** Its wheels against the model's: across, round (null: the model's own size). */
const wheelSize = (type: CarType): [number, number] | null => {
  const own = YDE_WHEELS[type as YdeCarType];
  return own ? [own.tyre / 0.24, own.r / WHEEL_RADIUS] : null;
};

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
  /** Far from the camera: the light version (no turning wheels). */
  far?: boolean;
  /** Snow lying on it (0 … 1). */
  snow?: number;
  /** The ice of a freezing rain on it (0 … 1). */
  ice?: number;
  /** Its wipers (none: a glass nobody wipes), and whether the blades are drawn (near the camera). */
  wipe?: WiperState;
  blades?: boolean;
}

const _size = new THREE.Vector3();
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

/** Draws the first `n` instances (only those are sent to the graphics card). */
export function show(im: THREE.InstancedMesh, n: number) {
  im.count = n;
  im.visible = n > 0;
  if (!n) return;
  for (const a of [im.instanceMatrix, im.instanceColor]) {
    if (!a) continue;
    a.clearUpdateRanges();
    a.addUpdateRange(0, n * a.itemSize);
    a.needsUpdate = true;
  }
}

interface TypeMeshes {
  paint: THREE.InstancedMesh;
  glass: THREE.InstancedMesh;
  trim: THREE.InstancedMesh;
  lights: THREE.InstancedMesh;
  barRed: THREE.InstancedMesh | null;
  barBlue: THREE.InstancedMesh | null;
  /** Cars of this type drawn this frame (the instances used come first). */
  n: number;
  /** The light version: paint, lamps, and all the rest (glass, trim, wheels) in one. */
  far: { paint: THREE.InstancedMesh; rest: THREE.InstancedMesh; lights: THREE.InstancedMesh } | null;
  nFar: number;
  /** Light bars: those of near and far cars together. */
  nBar: number;
  /** The snow on each car drawn (near, far): shared by its parts. */
  snow: THREE.InstancedBufferAttribute;
  snowFar: THREE.InstancedBufferAttribute;
  /** Its windscreen and rear window; where the wipers of each car drawn near are (WiperState k, rest). */
  panes: Pane[];
  wipe: THREE.InstancedBufferAttribute;
  wipeFar: THREE.InstancedBufferAttribute;
}

export class CarFleet {
  readonly group = new THREE.Group();
  private types: Partial<Record<CarType, TypeMeshes>> = {};
  private make: (type: CarType) => TypeMeshes;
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
  /** The wipers of all the cars near the camera. */
  private blades = new WiperBlades(240);

  /** `capacity`: cars of each type at most. */
  constructor(models: CityModels, private capacity: number, shadows: boolean) {
    this.group.name = 'traffic-cars';
    const paint = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.28, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08 });
    const farPaint = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.28, metalness: 0.35 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x0b1220, roughness: 0.06, metalness: 0.3 });
    const trim = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.1 });
    // (the snow: thick on the paint, swept off the panes by the wipers)
    addVehicleSnow(paint);
    addVehicleSnow(farPaint);
    addVehicleSnow(glass, 0.62);
    addGlassFilm(glass, CAR_FRONT, CAR_REAR);
    addVehicleSnow(trim, 0.8);
    // (all of a far car but its paint and lamps: its panes among the rest)
    const farRest = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.1 });
    addVehicleSnow(farRest, 0.8);
    addGlassFilm(farRest, CAR_FRONT, CAR_REAR, 'instance', true);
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
    this.make = (type) => {
      if (type in YDE_CAR_DIMS) {
        for (const [k, g] of Object.entries(yaoundeCar(type as YdeCarType))) {
          models.set(`car/${type}/${k}`, g);
          models.set(`car/${type}/${k}${FAR}`, withIndex(g, new Uint32Array(g.index!.array)));
        }
      }
      const p = mk(`car/${type}/paint`, paint, capacity, true)!;
      p.setColorAt(0, new THREE.Color());
      const br = mk(`car/${type}/barRed`, bar, capacity, false);
      const bb = mk(`car/${type}/barBlue`, bar, capacity, false);
      br?.setColorAt(0, BAR_RED_OFF);
      bb?.setColorAt(0, BAR_BLUE_OFF);
      const T: TypeMeshes = {
        paint: p,
        glass: mk(`car/${type}/glass`, glass, capacity, true)!,
        trim: mk(`car/${type}/trim`, trim, capacity, true)!,
        lights: mk(`car/${type}/lights`, lights, capacity, false)!,
        barRed: br,
        barBlue: bb,
        n: 0,
        far: null,
        nFar: 0,
        nBar: 0,
        snow: new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute,
        snowFar: new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute,
        panes: [],
        wipe: new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute,
        wipeFar: new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute,
      };
      const glassGeo = T.glass.geometry, panes = [findPane(glassGeo, 1, CAR_FRONT), findPane(glassGeo, -1, CAR_REAR)];
      markPanes(glassGeo, panes);
      T.panes = panes.filter((q) => q !== null);
      glassGeo.setAttribute('aWipe', T.wipe);
      for (const im of [p, T.glass, T.trim]) im.geometry.setAttribute('aSnow', T.snow);
      // the light version, all in 3 draw calls (no shadow: they start past its reach)
      const farParts = ['paint', 'glass', 'trim', 'lights'].map((k) => models.get(`car/${type}/${k}${FAR}`));
      const [tyreF, rimF] = [models.get(`car/wheel/tyre${FAR}`), models.get(`car/wheel/rim${FAR}`)];
      if (farParts.every(Boolean) && tyreF && rimF) {
        const L = wheelLayout(type), size = wheelSize(type);
        const wheelParts = [0, 1, 2, 3].filter((k) => L.x > 0 || !(k & 1)).flatMap((k) => {
          const x = k & 1 ? -L.x : L.x, at = new THREE.Matrix4().makeTranslation(x, L.y, k & 2 ? L.back : L.z);
          if (x < 0) at.multiply(this.flip);
          if (size) at.scale(new THREE.Vector3(size[0], size[1], size[1]));
          return [{ geo: tyreF, at }, { geo: rimF, at, color: new THREE.Color(0x8d929b) }];
        });
        models.set(`car/${type}/rest${FAR}`, mergeColored([{ geo: farParts[1]!, color: new THREE.Color(0x141d2e) }, { geo: farParts[2]! }, ...wheelParts]));
        T.far = {
          paint: mk(`car/${type}/paint${FAR}`, farPaint, capacity, false)!,
          rest: mk(`car/${type}/rest${FAR}`, farRest, capacity, false)!,
          lights: mk(`car/${type}/lights${FAR}`, lights, capacity, false)!,
        };
        T.far.paint.setColorAt(0, new THREE.Color());
        for (const im of [T.far.paint, T.far.rest]) im.geometry.setAttribute('aSnow', T.snowFar);
        const restGeo = T.far.rest.geometry;
        // (its glass comes first)
        markPanes(restGeo, panes, new Set(farParts[1]!.index!.array).size);
        restGeo.setAttribute('aWipe', T.wipeFar);
      }
      this.lamps[type] = blinkerLamps(models.get(`car/${type}/lights`)!, CAR_DIMS[type].l);
      return (this.types[type] = T);
    };
    for (const type of CAR_TYPES) this.make(type);
    const wheels = capacity * CAR_TYPES.length * 4;
    this.tyre = mk('car/wheel/tyre', new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 }), wheels, true)!;
    this.rim = mk('car/wheel/rim', new THREE.MeshStandardMaterial({ color: 0xc7cbd3, roughness: 0.18, metalness: 1 }), wheels, false)!;
    this.blinker = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), wheels);
    this.blinker.count = 0;
    this.blinker.frustumCulled = false;
    this.blinker.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.blinker.setColorAt(0, BLINK_OFF);
    this.group.add(this.blinker, this.blades.mesh);
  }

  /** Starts a frame: only the cars set until end() are drawn. */
  begin() {
    for (const m of Object.values(this.types)) m.n = m.nFar = m.nBar = 0;
    this.wheels = 0;
    this.lampCount = 0;
    this.blades.n = 0;
  }

  set(p: CarPose) {
    // (those of Yaoundé: made the first time one is seen)
    const m = this.types[p.type] ?? this.make(p.type);
    if (m.n + m.nFar >= this.capacity) return;
    if (m.barRed && m.barBlue) {
      const b = m.nBar++;
      m.barRed.setMatrixAt(b, p.matrix);
      m.barBlue.setMatrixAt(b, p.matrix);
      m.barRed.setColorAt(b, p.barRed ? BAR_RED_ON : BAR_RED_OFF);
      m.barBlue.setColorAt(b, p.barRed ? BAR_BLUE_OFF : BAR_BLUE_ON);
    }
    if (p.far && m.far) {
      const i = m.nFar++;
      m.snowFar.setX(i, packFilm(p.snow ?? 0, p.ice ?? 0));
      m.wipeFar.setXY(i, p.wipe?.k ?? NEVER, p.wipe?.rest ?? 0);
      m.far.paint.setMatrixAt(i, p.matrix);
      m.far.paint.setColorAt(i, p.color);
      m.far.rest.setMatrixAt(i, p.matrix);
      m.far.lights.setMatrixAt(i, p.matrix);
      // (its blinkers only while they flash)
      if (p.blink) this.blinkers(p);
      return;
    }
    const i = m.n++;
    m.snow.setX(i, packFilm(p.snow ?? 0, p.ice ?? 0));
    m.wipe.setXY(i, p.wipe?.k ?? NEVER, p.wipe?.rest ?? 0);
    if (p.blades) for (const pane of m.panes) this.blades.add(p.matrix, pane, p.wipe?.k ?? NEVER);
    m.paint.setMatrixAt(i, p.matrix);
    m.paint.setColorAt(i, p.color);
    m.glass.setMatrixAt(i, p.matrix);
    m.trim.setMatrixAt(i, p.matrix);
    m.lights.setMatrixAt(i, p.matrix);
    // Wheels: around the axle (spin), the front ones turned (steer); the right
    // ones (x < 0, the car facing +z) are the wheel turned round (spokes outside)
    const L = wheelLayout(p.type), size = wheelSize(p.type);
    for (let k = 0; k < 4 && this.wheels < this.tyre.instanceMatrix.count; k++) {
      if (L.x === 0 && k & 1) continue; // (a motorcycle)
      const x = k & 1 ? -L.x : L.x, z = k & 2 ? L.back : L.z;
      this.t.makeTranslation(x, L.y, z);
      this.w.multiplyMatrices(p.matrix, this.t);
      if (z > 0 && p.steer !== 0) this.w.multiply(this.r.makeRotationY(p.steer));
      this.w.multiply(this.r.makeRotationX(p.spin));
      if (x < 0) this.w.multiply(this.flip);
      if (size) this.w.scale(_size.set(size[0], size[1], size[1]));
      this.tyre.setMatrixAt(this.wheels, this.w);
      this.rim.setMatrixAt(this.wheels, this.w);
      this.wheels++;
    }
    this.blinkers(p);
  }

  /** Blinkers: those of the side shown lit while flashing. */
  private blinkers(p: CarPose) {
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
    for (const m of Object.values(this.types)) {
      for (const im of [m.paint, m.glass, m.trim, m.lights]) show(im, m.n);
      m.snow.needsUpdate = m.wipe.needsUpdate = m.n > 0;
      m.snowFar.needsUpdate = m.wipeFar.needsUpdate = m.nFar > 0;
      for (const im of [m.barRed, m.barBlue]) if (im) show(im, m.nBar);
      if (m.far) for (const im of [m.far.paint, m.far.rest, m.far.lights]) show(im, m.nFar);
    }
    show(this.tyre, this.wheels);
    show(this.rim, this.wheels);
    show(this.blinker, this.lampCount);
    show(this.blades.mesh, this.blades.n);
  }
}
