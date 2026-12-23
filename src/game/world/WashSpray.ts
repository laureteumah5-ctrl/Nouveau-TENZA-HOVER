// The water of a wash bay in use (the mountain's stations, the city's and the
// Quartier des Cèdres'): jets from both sides over the car or the board, the
// splashes on the ground, a light mist, the wet floor. Drops have a blue rim
// round a white core: they show on a floor bright with sun as well as at night.
import * as THREE from 'three';

const JETS = 260;
const SPLASHES = 90;
const MIST = 16;
/** Half width and half length (m) of what the water covers. */
const HALF_W = 2;
const HALF_L = 2.6;

export interface WashSpray {
  /** Stands in the middle of the bay, on its floor, turned along it. */
  group: THREE.Group;
  animate(time: number): void;
}

const canvas = (size: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture => {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};
/** A round spot whose colour changes from its middle out. */
const spot = (stops: [number, string][]) => canvas(64, (g) => {
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [at, col] of stops) r.addColorStop(at, col);
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
});
let textures: { drop: THREE.Texture; mist: THREE.Texture; wet: THREE.Texture } | null = null;
const maps = () => (textures ??= {
  drop: spot([[0, 'rgba(255,255,255,1)'], [0.3, 'rgba(235,248,255,1)'], [0.5, 'rgba(56,160,235,0.95)'], [0.75, 'rgba(20,105,200,0.55)'], [1, 'rgba(20,105,200,0)']]),
  mist: spot([[0, 'rgba(120,185,230,0.55)'], [0.5, 'rgba(120,185,230,0.25)'], [1, 'rgba(120,185,230,0)']]),
  // (dark in the middle, fading out before the edge: no square on the ground)
  wet: spot([[0, 'rgba(14,42,70,0.75)'], [0.6, 'rgba(18,60,98,0.6)'], [0.85, 'rgba(30,95,150,0.3)'], [1, 'rgba(30,95,150,0)']]),
});

export function createWashSpray(): WashSpray {
  const group = new THREE.Group();
  const points = (n: number, map: THREE.Texture, size: number) => {
    const geo = new THREE.BufferGeometry();
    const pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    pos.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', pos);
    const p = new THREE.Points(geo, new THREE.PointsMaterial({ map, size, transparent: true, depthWrite: false, toneMapped: false }));
    p.frustumCulled = false;
    p.renderOrder = 2;
    group.add(p);
    return pos;
  };
  const wet = new THREE.Mesh(
    new THREE.PlaneGeometry(HALF_W * 2.9, HALF_L * 3),
    new THREE.MeshBasicMaterial({ map: maps().wet, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  );
  wet.rotation.x = -Math.PI / 2;
  wet.position.y = 0.06;
  wet.renderOrder = 1;
  group.add(wet);
  const drops = points(JETS + SPLASHES, maps().drop, 0.2), mist = points(MIST, maps().mist, 2);

  const animate = (time: number) => {
    // the jets: up from either side, over the roof of a car, down its flanks
    for (let i = 0; i < JETS; i++) {
      const side = i % 2 ? 1 : -1, t = (time * 1.4 + i * 0.137) % 1;
      drops.setXYZ(
        i,
        side * (HALF_W - t * 1.1) + Math.sin(i * 7.7) * 0.14,
        0.9 + t * 4.1 - t * t * 4.6 + Math.sin(i * 3.1) * 0.12,
        -HALF_L + ((i * 0.618) % 1) * HALF_L * 2 + Math.sin(time * 2 + i) * 0.12,
      );
    }
    // the splashes: small hops off the ground, all round
    for (let k = 0; k < SPLASHES; k++) {
      const t = (time * 2.1 + k * 0.271) % 1, a = k * 2.4, r = 1 + 0.35 * t;
      drops.setXYZ(JETS + k, Math.cos(a) * 1.35 * r, 0.08 + 1.5 * t * (1 - t), Math.sin(a) * HALF_L * r);
    }
    for (let k = 0; k < MIST; k++) {
      const t = (time * 0.35 + k * 0.382) % 1, a = k * 2.4;
      mist.setXYZ(k, Math.cos(a) * (1.2 + t * 0.6), 0.4 + t * 1.7, Math.sin(a) * HALF_L);
    }
    drops.needsUpdate = mist.needsUpdate = true;
  };
  return { group, animate };
}
