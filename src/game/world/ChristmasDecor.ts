// Christmas outside (in season, 20 November → 6 January; Settings ›
// Interface › Décorations de Noël): strings of lights wound round the city's
// street and park trees and hung across the downtown streets, a big decorated
// Christmas tree (star, baubles, presents) in every park and on the roundabout
// of Les Érables, the houses of Les Érables lit along their eaves, their
// garden trees wound with coloured lights, snowmen in some gardens.
//
// Cheap: all the bulbs are a few Points (three groups twinkling in turn), the
// trees and the snowmen two instanced meshes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getGlowTexture } from './textures';
import { ERABLES, ER_KERB, erablesDistance } from '../../data/erables';
import { CITY_FENCE } from '../../data/world';

/** The city's lights are drawn up to this far from its middle, plus the view distance. */
const CITY_REACH = CITY_FENCE;
import { FACING_DIR, HOUSES } from '../../data/erablesLots';
import { roofOf } from './HouseModel';
import { erablesTrees } from './ErablesBuilder';
import type { CollisionWorld } from '../engine/CollisionSystem';

export interface DecorSpots {
  /** The city's trees (crown: a sphere of radius 1.9 s at 4.2 s; pines: a cone 4.2 s high from 2.3 s). */
  trees: { x: number; y: number; z: number; s: number; pine: boolean }[];
  parks: { x: number; y: number; z: number }[];
  /** The street lights' heads (the garlands across the streets hang between them). */
  heads: THREE.Vector3[];
}

const WARM = [0xffd27a, 0xfff1c2, 0xffb347];
const MULTI = [0xff3b3b, 0x34d058, 0xffd23f, 0x3b9bff, 0xff7ad9];
const hash = (a: number, b: number) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** The big tree: five tiers of fir, the trunk, presents round its foot (vertex colours), 8 m high. */
function bigTreeGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const paint = (g: THREE.BufferGeometry, c: number) => {
    const n = g.getAttribute('position').count, col = new Float32Array(n * 3), k = new THREE.Color(c);
    for (let i = 0; i < n; i++) col.set([k.r, k.g, k.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    return g.index ? g.toNonIndexed() : g;
  };
  parts.push(paint(new THREE.CylinderGeometry(0.35, 0.45, 1.2, 8).translate(0, 0.6, 0), 0x5b3a1e));
  for (let i = 0; i < 5; i++) {
    const r = 3.2 - i * 0.6, h = 2.4 - i * 0.2;
    parts.push(paint(new THREE.ConeGeometry(r, h, 10).translate(0, 1.6 + i * 1.25 + h / 2, 0), i % 2 ? 0x1f6b35 : 0x185c2d));
  }
  const gifts: [number, number, number, number][] = [[1.6, 0.9, 0.5, 0xd62828], [-1.4, 1.2, 0.6, 0x2f6fde], [0.4, -1.7, 0.45, 0xf2c14e], [-0.9, -1.3, 0.4, 0x2a9d8f], [1.9, -0.6, 0.35, 0xb5179e]];
  for (const [x, z, s, c] of gifts) parts.push(paint(new THREE.BoxGeometry(s * 1.4, s, s * 1.4).translate(x, s / 2, z), c));
  return mergeGeometries(parts)!;
}
/** A snowman: three balls of snow, a black hat, a carrot nose, a red scarf (1.7 m). */
function snowmanGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const paint = (g: THREE.BufferGeometry, c: number) => {
    const n = g.getAttribute('position').count, col = new Float32Array(n * 3), k = new THREE.Color(c);
    for (let i = 0; i < n; i++) col.set([k.r, k.g, k.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    return g.index ? g.toNonIndexed() : g;
  };
  parts.push(paint(new THREE.SphereGeometry(0.42, 12, 8).translate(0, 0.38, 0), 0xf4f7fb));
  parts.push(paint(new THREE.SphereGeometry(0.31, 12, 8).translate(0, 0.98, 0), 0xf4f7fb));
  parts.push(paint(new THREE.SphereGeometry(0.22, 12, 8).translate(0, 1.42, 0), 0xf4f7fb));
  parts.push(paint(new THREE.TorusGeometry(0.2, 0.05, 6, 14).rotateX(Math.PI / 2).translate(0, 1.24, 0), 0xc1121f));
  parts.push(paint(new THREE.CylinderGeometry(0.17, 0.17, 0.24, 12).translate(0, 1.72, 0), 0x111111));
  parts.push(paint(new THREE.CylinderGeometry(0.26, 0.26, 0.03, 14).translate(0, 1.6, 0), 0x111111));
  parts.push(paint(new THREE.ConeGeometry(0.04, 0.22, 6).rotateX(Math.PI / 2).translate(0, 1.43, 0.3), 0xff7b00));
  for (const x of [-0.07, 0.07]) parts.push(paint(new THREE.SphereGeometry(0.025, 6, 4).translate(x, 1.5, 0.2), 0x111111));
  for (const y of [0.85, 1.0, 1.12]) parts.push(paint(new THREE.SphereGeometry(0.03, 6, 4).translate(0, y, 0.3), 0x111111));
  return mergeGeometries(parts)!;
}

/** Bulbs (positions and colours) split in three twinkling groups. */
class Bulbs {
  readonly pos: number[][] = [[], [], []];
  readonly col: number[][] = [[], [], []];
  private c = new THREE.Color();
  add(x: number, y: number, z: number, color: number, k: number) {
    const g = k % 3;
    this.c.setHex(color);
    this.pos[g].push(x, y, z);
    this.col[g].push(this.c.r, this.c.g, this.c.b);
  }
}

export interface ChristmasDecor {
  group: THREE.Group;
  /** Each frame: shown or not, the twinkling, brighter at night (0 day … 1 night). */
  update(time: number, on: boolean, night: number, cam?: { x: number; z: number }, far?: number): void;
}

export function buildChristmasDecor(scene: THREE.Scene, collisions: CollisionWorld, spots: DecorSpots, opts: { shadows: boolean; lite?: boolean }): ChristmasDecor {
  const group = new THREE.Group();
  group.name = 'christmas';
  // (two areas, each drawn only within sight: the city, Les Érables)
  const cityG = new THREE.Group(), erG = new THREE.Group();
  group.add(cityG, erG);
  const bulbs = new Bulbs(), erBulbs = new Bulbs();
  let n = 0;

  // --- The city: lights wound round the trees ------------------------------------------------------
  spots.trees.forEach((t, ti) => {
    // (light qualities: one street tree out of two)
    if (opts.lite && ti % 2) return;
    const s = t.s;
    if (t.pine) {
      // (a cone: base radius 1.6 s at 2.3 s, top at 6.5 s)
      for (let i = 0; i < 22; i++) {
        const u = i / 22, h = 2.4 * s + u * 3.8 * s, r = 1.6 * s * (1 - u * 0.9) + 0.05;
        const a = u * Math.PI * 2 * 4 + hash(t.x, t.z) * 6;
        bulbs.add(t.x + Math.cos(a) * r, t.y + h, t.z + Math.sin(a) * r, MULTI[i % MULTI.length], n++);
      }
      return;
    }
    // (a round crown: a spiral round it)
    const cy = t.y + 4.2 * s, R = 1.92 * s;
    for (let i = 0; i < 16; i++) {
      const u = i / 15, v = -0.75 + u * 1.5;
      const a = u * Math.PI * 2 * 3.2 + hash(t.x, t.z) * 6, r = R * Math.sqrt(1 - v * v * 0.8);
      bulbs.add(t.x + Math.cos(a) * r, cy + v * R, t.z + Math.sin(a) * r, WARM[i % WARM.length], n++);
    }
  });
  // --- Garlands across the downtown streets, from one street light to the one facing it ------------
  const heads = spots.heads.filter((h) => Math.hypot(h.x, h.z) < 330);
  const used = new Set<number>();
  for (let i = 0; i < heads.length; i++) {
    if (used.has(i)) continue;
    let best = -1, bd = Infinity;
    for (let j = 0; j < heads.length; j++) {
      if (j === i || used.has(j)) continue;
      const d = Math.hypot(heads[j].x - heads[i].x, heads[j].z - heads[i].z);
      if (d > 8 && d < 22 && Math.abs(heads[j].y - heads[i].y) < 0.6 && d < bd) {
        best = j;
        bd = d;
      }
    }
    if (best < 0) continue;
    used.add(i);
    used.add(best);
    const a = heads[i], b = heads[best];
    for (let k = 0; k <= 26; k++) {
      const u = k / 26;
      const sag = 1.4 * 4 * u * (1 - u);
      bulbs.add(a.x + (b.x - a.x) * u, a.y + 0.3 + (b.y - a.y) * u - sag, a.z + (b.z - a.z) * u, k % 4 === 0 ? 0xff4040 : WARM[k % WARM.length], n++);
    }
  }

  // --- Les Érables: the eaves of the houses, their garden trees, snowmen ----------------------------
  const W = (x: number, z: number) => ({ x: x + ERABLES.x, z: z + ERABLES.z });
  const snowmen: THREE.Matrix4[] = [];
  for (const h of HOUSES) {
    const f = FACING_DIR[h.facing], l = { x: f.z, z: -f.x };
    const r = roofOf(h);
    const y = ER_KERB + r.wallTop - 0.08, front = h.d / 2 + r.over - 0.05, half = h.w / 2 + r.gable;
    const col = MULTI[h.id % MULTI.length], alt = WARM[h.id % WARM.length];
    const pal = hash(h.id, 5) < 0.5 ? [col, alt] : MULTI;
    const count = Math.max(8, Math.round(half * 2 / 0.4));
    for (let k = 0; k <= count; k++) {
      const s = -half + (2 * half * k) / count;
      // (hanging in small loops under the eaves)
      const p = W(h.x + f.x * front + l.x * s, h.z + f.z * front + l.z * s);
      erBulbs.add(p.x, y - 0.12 * Math.abs(Math.sin((k * Math.PI) / 3)), p.z, pal[k % pal.length], n++);
    }
    // a snowman in one garden out of three (in front, on the side away from the garage)
    if (hash(h.id, 9) < 0.34) {
      const d = h.d / 2 + 3.2, s = -h.garageSide * (h.w / 2 - 2.6);
      const p = W(h.x + f.x * d + l.x * s, h.z + f.z * d + l.z * s);
      snowmen.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, ER_KERB, p.z), new THREE.Quaternion().setFromAxisAngle(_Y, Math.atan2(f.x, f.z)), new THREE.Vector3(1, 1, 1)));
      collisions.addCircle(p.x, p.z, 0.45, ER_KERB + 1.8, 'prop');
    }
  }
  // the garden trees of the houses, wound with coloured lights (crown: radius 2.3 k at 4.3 k)
  for (const t of erablesTrees().slice(0, HOUSES.length)) {
    const p = W(t.x, t.z), cy = ER_KERB + 4.3 * t.k, R = 2.3 * t.k;
    for (let i = 0; i < 18; i++) {
      const u = i / 17, v = -0.7 + u * 1.4;
      const a = u * Math.PI * 2 * 3.4 + t.x, r = R * Math.sqrt(1 - v * v * 0.8);
      erBulbs.add(p.x + Math.cos(a) * r, cy + v * R * 0.95, p.z + Math.sin(a) * r, MULTI[i % MULTI.length], n++);
    }
  }

  // --- Big Christmas trees: the parks of the city, the roundabout of Les Érables ---------------------
  const bigSpots = [...spots.parks.map((p) => ({ x: p.x, y: p.y + 0.72, z: p.z, s: 1 })), { x: ERABLES.x, y: ER_KERB + 0.15, z: ERABLES.z, s: 0.9 }];
  const treeMats = bigSpots.map((p) => new THREE.Matrix4().makeScale(p.s, p.s, p.s).setPosition(p.x, p.y, p.z));
  const treeMesh = new THREE.InstancedMesh(bigTreeGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), treeMats.length);
  treeMats.forEach((m, i) => treeMesh.setMatrixAt(i, m));
  treeMesh.castShadow = opts.shadows && !opts.lite;
  treeMesh.receiveShadow = opts.shadows && !opts.lite;
  treeMesh.computeBoundingSphere();
  group.add(treeMesh);
  const starMat = new THREE.MeshBasicMaterial({ color: 0xffd23f, toneMapped: false });
  const star = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.45, 0).scale(1, 1.3, 0.35), starMat, bigSpots.length);
  bigSpots.forEach((p, i) => star.setMatrixAt(i, new THREE.Matrix4().makeScale(p.s, p.s, p.s).setPosition(p.x, p.y + 8.5 * p.s, p.z)));
  star.computeBoundingSphere();
  group.add(star);
  bigSpots.forEach((p, bi) => {
    // lights and baubles spiralling up the tiers (the last tree: the roundabout of Les Érables)
    const into = bi === bigSpots.length - 1 ? erBulbs : bulbs;
    for (let i = 0; i < 90; i++) {
      const u = i / 90, h = 1.8 + u * 6.2, r = (3.2 * (1 - u * 0.85) + 0.1) * p.s;
      const a = u * Math.PI * 2 * 7 + p.x;
      into.add(p.x + Math.cos(a) * r, p.y + h * p.s, p.z + Math.sin(a) * r, i % 3 === 0 ? 0xffd23f : MULTI[i % MULTI.length], n++);
    }
  });
  if (snowmen.length) {
    const sm = new THREE.InstancedMesh(snowmanGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), snowmen.length);
    snowmen.forEach((m, i) => sm.setMatrixAt(i, m));
    sm.castShadow = opts.shadows && !opts.lite;
    sm.computeBoundingSphere();
    erG.add(sm);
  }

  // --- The bulbs: three Points, twinkling in turn ------------------------------------------------------
  const mats: THREE.PointsMaterial[] = [];
  for (let g = 0; g < 3; g++) {
    const m = new THREE.PointsMaterial({
      size: 0.95, map: getGlowTexture(), vertexColors: true, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false, sizeAttenuation: true,
    });
    mats.push(m);
    for (const [b, parent] of [[bulbs, cityG], [erBulbs, erG]] as const) {
      if (!b.pos[g].length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos[g], 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(b.col[g], 3));
      geo.computeBoundingSphere();
      parent.add(new THREE.Points(geo, m));
    }
  }
  group.visible = false;
  scene.add(group);

  return {
    group,
    update(time, on, night, cam, far) {
      group.visible = on;
      if (!on) return;
      // each area only within sight (the city's fence, Les Érables' hedge)
      if (cam && far !== undefined) {
        cityG.visible = Math.max(Math.abs(cam.x), Math.abs(cam.z)) < CITY_REACH + far;
        erG.visible = erablesDistance(cam.x, cam.z) < far;
      }
      const base = 0.55 + 0.75 * night;
      mats.forEach((m, g) => {
        const tw = 0.7 + 0.3 * Math.sin(time * 2.2 + g * 2.1);
        m.color.setScalar(base * tw);
      });
      starMat.color.setRGB(1, 0.82, 0.25).multiplyScalar(0.8 + 0.4 * night + 0.15 * Math.sin(time * 3));
    },
  };
}
const _Y = new THREE.Vector3(0, 1, 0);
