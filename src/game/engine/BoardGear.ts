// The objects the player screwed on the board (data/boardGear), in 3D: made of
// simple shapes in code, all those of a board joined in one mesh for the solid
// parts, one for what lights up, one for the glow round it and one for the clear
// plastic (one draw call each, usually one to three in all). Materials
// shared by every board; built again only when the code changes. The flag and
// the antenna sway in the shader: nothing is done per frame here but the lights.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { PLATE, SHELF, decodeGear, gearFrame, gearModel, type BoardSurface, type GearId, type PlacedGear } from '../../data/boardGear';
import { getGlowTexture } from '../world/textures';
import { deckMeshes } from './DeckSpot';

type Kind = 'body' | 'glow' | 'halo' | 'glass';
type Pieces = Record<Kind, THREE.BufferGeometry[]>;
const KINDS: readonly Kind[] = ['body', 'glow', 'halo', 'glass'];

// --- Materials (one of each for the whole game) -------------------------------------------------------
/** Seconds, for what sways. */
const clock = { value: 0 };
let mats: { body: THREE.MeshStandardMaterial; glow: THREE.MeshBasicMaterial; off: THREE.MeshBasicMaterial; glass: THREE.MeshStandardMaterial; depth: THREE.MeshDepthMaterial } | null = null;

/** Each vertex brings its colour, its roughness, its metalness, and how far it sways (board's frame) with its phase. */
function swaying(m: THREE.Material, surface: boolean) {
  m.onBeforeCompile = (s) => {
    s.uniforms.tzGearTime = clock;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec3 rmp;\nattribute vec3 sway;\nuniform float tzGearTime;${surface ? '\nvarying vec2 vRm;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n\ttransformed += sway * ( sin( tzGearTime * 7.0 + rmp.z ) + 0.4 * sin( tzGearTime * 11.3 + rmp.z * 1.7 ) );${surface ? '\n\tvRm = rmp.xy;' : ''}`);
    if (!surface) return;
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vRm;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vRm.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vRm.y;');
  };
  m.customProgramCacheKey = () => `tz-gear-${surface}`;
}
function materials() {
  if (mats) return mats;
  const body = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  swaying(body, true);
  swaying(depth, false);
  mats = {
    body, depth,
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    off: new THREE.MeshBasicMaterial({ vertexColors: true, color: 0x3a3a3a }),
    glass: new THREE.MeshStandardMaterial({ color: 0x9fd8ea, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false }),
  };
  return mats;
}

// --- Shapes ---------------------------------------------------------------------------------------------
const CHROME = [0xd9dfe7, 0.18, 1] as const;
const STEEL = [0x8d96a3, 0.35, 0.9] as const;
const BLACK = [0x1b1e25, 0.5, 0.2] as const;
const RUBBER = [0x0e0f12, 0.92, 0] as const;
type Look = readonly [hex: number, rough: number, metal: number];

const col = new THREE.Color();
/** Coloured, without index nor UV, ready to be joined with the others. */
function paint(g: THREE.BufferGeometry, [hex, rough, metal]: Look): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g, n = out.getAttribute('position').count;
  if (out !== g) g.dispose();
  const c = new Float32Array(n * 3), rm = new Float32Array(n * 3);
  col.set(hex);
  for (let i = 0; i < n; i++) {
    col.toArray(c, i * 3);
    rm[i * 3] = rough;
    rm[i * 3 + 1] = metal;
  }
  out.deleteAttribute('uv');
  out.setAttribute('color', new THREE.BufferAttribute(c, 3));
  out.setAttribute('rmp', new THREE.BufferAttribute(rm, 3));
  out.setAttribute('sway', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  return out;
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, l: Look) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), l);
const soft = (w: number, h: number, d: number, r: number, x: number, y: number, z: number, l: Look, lite: boolean) =>
  lite ? box(w, h, d, x, y, z, l) : paint(new RoundedBoxGeometry(w, h, d, 2, r).translate(x, y, z), l);
/** A cylinder along y (or z, or x), its middle at (x, y, z). */
function rod(r1: number, r2: number, h: number, seg: number, x: number, y: number, z: number, l: Look, along: 'x' | 'y' | 'z' = 'y', open = false) {
  const g = new THREE.CylinderGeometry(r2, r1, h, seg, 1, open);
  if (along === 'z') g.rotateX(Math.PI / 2);
  if (along === 'x') g.rotateZ(-Math.PI / 2);
  return paint(g.translate(x, y, z), l);
}
const ring = (r: number, t: number, seg: number, x: number, y: number, z: number, l: Look, flat = false) => {
  const g = new THREE.TorusGeometry(r, t, 6, seg);
  if (flat) g.rotateX(Math.PI / 2);
  return paint(g.translate(x, y, z), l);
};
const tube = (pts: [number, number, number][], r: number, seg: number, round: number, l: Look) =>
  paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), seg, r, round), l);

/** Lets the part sway: how far (m) and its phase at each vertex, sideways (x of the object). */
function sways(g: THREE.BufferGeometry, by: (x: number, y: number, z: number) => [far: number, phase: number]): THREE.BufferGeometry {
  const p = g.getAttribute('position'), s = g.getAttribute('sway'), rm = g.getAttribute('rmp');
  for (let i = 0; i < p.count; i++) {
    const [far, phase] = by(p.getX(i), p.getY(i), p.getZ(i));
    s.setXYZ(i, far, 0, 0);
    rm.setZ(i, phase);
  }
  return g;
}
/** Other colours by place on the same part. */
function tinted(g: THREE.BufferGeometry, by: (x: number, y: number, z: number) => number | null): THREE.BufferGeometry {
  const p = g.getAttribute('position'), c = g.getAttribute('color');
  for (let i = 0; i < p.count; i += 3) {
    // (a colour per triangle, from its middle)
    const m = (k: 'getX' | 'getY' | 'getZ') => (p[k](i) + p[k](i + 1) + p[k](i + 2)) / 3, hex = by(m('getX'), m('getY'), m('getZ'));
    if (hex === null) continue;
    col.set(hex);
    for (let j = i; j < i + 3; j++) c.setXYZ(j, col.r, col.g, col.b);
  }
  return g;
}

/** The plate's thickness (its screws sit on it), and the rubber under it that takes up a curved deck. */
const PLATE_T = 0.006, RUBBER_T = 0.012;

/** Each object in its own frame: its plate's underside at y = 0, looking towards +z. */
const BUILD: Record<GearId, (p: Pieces, lite: boolean) => void> = {
  light(p, lite) {
    const s = lite ? 12 : 24;
    p.body.push(
      box(0.024, 0.03, 0.02, 0, 0.018, -0.004, STEEL),
      rod(0.036, 0.043, 0.06, s, 0, 0.07, -0.005, BLACK, 'z'),
      rod(0.02, 0.036, 0.022, s, 0, 0.07, -0.046, BLACK, 'z'),
      ring(0.0425, 0.0045, s, 0, 0.07, 0.027, CHROME),
      // (a little peak over the lens)
      paint(new THREE.CylinderGeometry(0.047, 0.047, 0.03, s, 1, true, -0.9, 1.8).rotateX(Math.PI / 2).rotateZ(Math.PI).translate(0, 0.07, 0.04), CHROME),
    );
    p.glow.push(paint(new THREE.SphereGeometry(0.039, s, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.4, 1).rotateX(Math.PI / 2).translate(0, 0.07, 0.026), [0xfff4d8, 1, 0]));
    p.halo.push(halo(0.2, 0, 0.07, 0.047, 0xffe9bd));
  },
  rear(p, lite) {
    p.body.push(
      box(0.05, 0.026, 0.016, 0, 0.018, -0.006, STEEL),
      soft(0.13, 0.044, 0.034, 0.012, 0, 0.05, -0.004, BLACK, lite),
      box(0.012, 0.03, 0.004, -0.057, 0.05, 0.014, [0xff9a1f, 0.3, 0.1]),
      box(0.012, 0.03, 0.004, 0.057, 0.05, 0.014, [0xff9a1f, 0.3, 0.1]),
    );
    for (let i = -2; i <= 2; i++) p.glow.push(box(0.016, 0.026, 0.006, i * 0.0195, 0.05, 0.0145, [i % 2 ? 0xff3a3a : 0xff1414, 1, 0]));
    p.halo.push(halo(0.17, 0, 0.05, 0.02, 0xff2a2a));
  },
  basket(p, lite) {
    const wood: Look = [0xb87f45, 0.8, 0], dark: Look = [0x8a5a2c, 0.85, 0], w = 0.24, d = 0.2, lean = 0.12;
    p.body.push(box(0.21, 0.008, 0.17, 0, 0.012, 0, dark));
    // slats round it, opening a little upwards
    for (let k = 0; k < 4; k++) {
      const y = 0.035 + k * 0.042, grow = k * 0.005, l = k % 2 ? dark : wood;
      for (const s of [-1, 1]) {
        p.body.push(paint(new THREE.BoxGeometry(w + grow, 0.03, 0.007).rotateX(s * lean).translate(0, y, s * (d / 2 + grow / 2)), l));
        p.body.push(paint(new THREE.BoxGeometry(0.007, 0.03, d + grow).rotateZ(-s * lean).translate(s * (w / 2 + grow / 2), y, 0), l));
      }
    }
    for (const x of [-1, 1]) for (const z of [-1, 1]) p.body.push(paint(new THREE.BoxGeometry(0.014, 0.165, 0.014).rotateX(z * 0.05).rotateZ(-x * 0.05).translate(x * 0.121, 0.092, z * 0.101), dark));
    p.body.push(ringBox(0.262, 0.222, 0.176, CHROME, lite));
    // a leather strap and its buckle
    p.body.push(box(0.022, 0.13, 0.004, 0.05, 0.1, 0.115, [0x5a2f16, 0.7, 0]), box(0.026, 0.018, 0.006, 0.05, 0.125, 0.117, [0xd6a544, 0.3, 1]));
  },
  bell(p, lite) {
    const s = lite ? 12 : 28, brass: Look = [0xe2b04a, 0.2, 1];
    p.body.push(
      rod(0.012, 0.012, 0.018, 10, 0, 0.014, 0, STEEL),
      paint(new THREE.SphereGeometry(0.042, s, lite ? 5 : 9, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.92, 1).translate(0, 0.026, 0), brass),
      ring(0.0425, 0.003, s, 0, 0.026, 0, brass, true),
      paint(new THREE.SphereGeometry(0.007, 8, 6).translate(0, 0.067, 0), CHROME),
      // the thumb lever
      paint(new THREE.BoxGeometry(0.012, 0.005, 0.03).rotateY(0.6).translate(0.04, 0.018, 0.026), BLACK),
      paint(new THREE.SphereGeometry(0.0075, 8, 6).translate(0.047, 0.021, 0.036), BLACK),
    );
  },
  flag(p, lite) {
    const s = lite ? 6 : 10;
    p.body.push(rod(0.016, 0.011, 0.05, s, 0, 0.03, 0, BLACK));
    for (let i = 0; i < (lite ? 2 : 4); i++) p.body.push(ring(0.008, 0.0022, 10, 0, 0.06 + i * 0.007, 0, STEEL, true));
    const bend = (y: number) => 0.006 * (Math.max(0, y - 0.08) / 0.6) ** 2;
    p.body.push(sways(paint(new THREE.CylinderGeometry(0.0032, 0.0045, 0.6, s, 6).translate(0, 0.37, 0), [0xf3f5f8, 0.4, 0.1]), (_x, y) => [bend(y), 0]));
    p.body.push(sways(paint(new THREE.SphereGeometry(0.0085, 10, 8).translate(0, 0.672, 0), [0xe2b04a, 0.25, 1]), () => [bend(0.67), 0]));
    // the cloth, a pennant behind the pole: it waves more and more towards its end
    const cloth = new THREE.PlaneGeometry(0.28, 0.19, lite ? 6 : 14, 3).rotateY(Math.PI / 2).translate(0, 0, -0.14);
    const at = cloth.getAttribute('position');
    for (let i = 0; i < at.count; i++) at.setY(i, 0.565 + at.getY(i) * (1 + (at.getZ(i) / 0.28) * 0.72));
    cloth.computeVertexNormals();
    p.body.push(sways(tinted(paint(cloth, [0x0891b2, 0.75, 0]), (_x, y, z) => (z > -0.075 ? 0xf8fafc : Math.abs(y - 0.565) < 0.02 ? 0xfacc15 : null)),
      (_x, y, z) => [bend(y) + 0.02 * Math.min(1, -z / 0.2), z * 24]));
  },
  mirror(p, lite) {
    const s = lite ? 14 : 28;
    p.body.push(
      rod(0.014, 0.011, 0.022, 10, 0, 0.016, 0, BLACK),
      tube([[0, 0.02, 0], [0, 0.09, 0.012], [0, 0.15, 0.012], [0, 0.205, 0.004]], 0.006, lite ? 6 : 12, 6, CHROME),
      paint(new THREE.SphereGeometry(0.06, s, lite ? 6 : 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.36, 0.45, 0.86).rotateX(Math.PI / 2).translate(0, 0.228, -0.002), BLACK),
      paint(new THREE.TorusGeometry(0.06, 0.0045, 6, s).scale(1.36, 0.86, 1).translate(0, 0.228, -0.002), CHROME),
      // the glass looks at the rider (behind)
      paint(new THREE.CircleGeometry(0.0585, s).scale(1.36, 0.86, 1).rotateY(Math.PI).translate(0, 0.228, -0.004), [0xeaf4ff, 0.03, 1]),
    );
  },
  bottle(p, lite) {
    const s = lite ? 12 : 24, blue: Look = [0x1fb6a6, 0.28, 0.1];
    p.body.push(
      rod(0.034, 0.034, 0.15, s, 0, 0.09, 0, blue),
      rod(0.0345, 0.0345, 0.045, s, 0, 0.09, 0, [0xf4f7fa, 0.4, 0], 'y', true),
      rod(0.034, 0.016, 0.025, s, 0, 0.1775, 0, blue),
      rod(0.017, 0.017, 0.022, s, 0, 0.2, 0, BLACK),
      rod(0.0095, 0.008, 0.02, 10, 0, 0.22, 0, [0xf4f7fa, 0.5, 0]),
      // the cage
      rod(0.041, 0.041, 0.012, s, 0, 0.012, 0, BLACK),
      ring(0.0375, 0.0035, s, 0, 0.05, 0, STEEL, true),
      ring(0.0375, 0.0035, s, 0, 0.128, 0, STEEL, true),
    );
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      p.body.push(rod(0.003, 0.003, 0.116, 6, Math.sin(a) * 0.038, 0.07, Math.cos(a) * 0.038, STEEL));
    }
  },
  speaker(p, lite) {
    const s = lite ? 14 : 28;
    p.body.push(soft(0.196, 0.094, 0.07, 0.016, 0, 0.055, 0, [0x23262f, 0.6, 0.15], lite));
    for (const x of [-0.052, 0.052]) {
      p.body.push(
        ring(0.034, 0.004, s, x, 0.055, 0.035, CHROME),
        paint(new THREE.CylinderGeometry(0.033, 0.012, 0.012, s, 1, true).rotateX(Math.PI / 2).translate(x, 0.055, 0.0305), [0x2f3440, 0.7, 0]),
        paint(new THREE.CircleGeometry(0.034, s).translate(x, 0.055, 0.0352), [0x101218, 0.85, 0]),
        paint(new THREE.SphereGeometry(0.013, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.5, 1).rotateX(Math.PI / 2).translate(x, 0.055, 0.035), CHROME),
      );
      p.glow.push(ring(0.0275, 0.0018, s, x, 0.055, 0.0365, [0x22d3ee, 1, 0]));
    }
    // knobs, a small handle
    for (const x of [-0.012, 0.012]) p.body.push(rod(0.0055, 0.0055, 0.008, 10, x, 0.088, 0.037, CHROME, 'z'));
    p.body.push(tube([[-0.06, 0.1, 0], [-0.052, 0.114, 0], [0.052, 0.114, 0], [0.06, 0.1, 0]], 0.0045, lite ? 6 : 14, 6, BLACK));
  },
  bumper(p, lite) {
    // (its two arms are screwed to the edge; the bar stands in front of it, at its height)
    const bar = tube([[-0.13, -0.014, -0.004], [-0.07, -0.014, 0.012], [0.07, -0.014, 0.012], [0.13, -0.014, -0.004]], 0.02, lite ? 14 : 26, lite ? 8 : 12, [0x17191f, 0.75, 0]);
    p.body.push(tinted(bar, (x) => (Math.abs(((x + 1) / 0.065) % 1) < 0.42 ? 0xfacc15 : null)));
    for (const x of [-1, 1]) p.body.push(
      paint(new THREE.SphereGeometry(0.02, 10, 8).translate(x * 0.13, -0.014, -0.004), [0x17191f, 0.75, 0]),
      box(0.03, 0.008, 0.05, x * 0.09, 0.002, -0.018, STEEL),
      box(0.034, 0.034, 0.006, x * 0.09, -0.012, -0.041, STEEL),
    );
  },
  grip(p, lite) {
    const s = lite ? 8 : 14;
    p.body.push(tube([[-0.08, 0.004, 0], [-0.079, 0.04, 0], [-0.06, 0.066, 0], [0.06, 0.066, 0], [0.079, 0.04, 0], [0.08, 0.004, 0]], 0.0075, lite ? 14 : 30, 8, CHROME));
    p.body.push(rod(0.0125, 0.0125, 0.1, s, 0, 0.0665, 0, RUBBER, 'x'));
    for (let i = -3; i <= 3; i++) p.body.push(paint(new THREE.TorusGeometry(0.0125, 0.0018, 5, s).rotateY(Math.PI / 2).translate(i * 0.014, 0.0665, 0), [0xef4444, 0.8, 0]));
    // (the feet stand beside its screws, turned in under the ends)
    for (const x of [-0.08, 0.08]) p.body.push(rod(0.013, 0.011, 0.01, s, x, 0.01, 0.0, STEEL));
  },
  antenna(p, lite) {
    p.body.push(rod(0.018, 0.012, 0.03, 12, 0, 0.02, 0, BLACK));
    for (let i = 0; i < (lite ? 3 : 6); i++) p.body.push(ring(0.0075, 0.0022, 10, 0, 0.038 + i * 0.0065, 0, STEEL, true));
    const bend = (y: number) => 0.016 * (Math.max(0, y - 0.07) / 0.4) ** 2;
    p.body.push(sways(paint(new THREE.CylinderGeometry(0.0018, 0.0032, 0.4, 6, 8).translate(0, 0.27, 0), BLACK), (_x, y) => [bend(y), 1.3]));
    const ball = paint(new THREE.SphereGeometry(0.026, lite ? 10 : 20, lite ? 8 : 14).translate(0, 0.474, 0), [0xff5b1f, 0.45, 0]);
    p.body.push(sways(tinted(ball, (_x, y) => (Math.abs(y - 0.474) < 0.006 ? 0xffffff : null)), () => [bend(0.474), 1.3]));
  },
  screen(p, lite) {
    const n = lite ? 8 : 16, r = 0.26, a = 0.58, tilt = -0.32;
    // a sheet of clear plastic, curved round the front and leaning back
    const sheet = (h: number, y: number, rr = r) => new THREE.CylinderGeometry(rr, rr, h, n, 1, true, -a, a * 2).translate(0, y, -r * 0.94).rotateX(tilt).translate(0, 0.02, 0.022);
    p.glass.push(paint(sheet(0.19, 0.105), [0xffffff, 0.1, 0]));
    p.body.push(
      paint(sheet(0.016, 0.014, r + 0.002), BLACK), paint(sheet(0.016, 0.014, r - 0.004), BLACK),
      paint(sheet(0.005, 0.2, r + 0.001), CHROME),
      box(0.03, 0.03, 0.012, -0.07, 0.018, 0.0, STEEL), box(0.03, 0.03, 0.012, 0.07, 0.018, 0.0, STEEL),
    );
  },
  blades(p, lite) {
    const edge: Look = [0xeaf2fa, 0.12, 1], s = lite ? 10 : 20;
    // a red arm, and three toothed cutting discs in front of it, half below the deck
    p.body.push(soft(0.17, 0.02, 0.03, 0.005, 0, 0.016, 0.012, [0xd9292b, 0.4, 0.3], lite), rod(0.005, 0.005, 0.18, 8, 0, 0.012, 0.034, STEEL, 'x'));
    for (const x of [-0.06, 0, 0.06]) {
      p.body.push(rod(0.026, 0.026, 0.004, s, x, 0.012, 0.034, STEEL, 'x'), rod(0.011, 0.011, 0.014, 10, x, 0.012, 0.034, BLACK, 'x'));
      const teeth = lite ? 8 : 12;
      for (let i = 0; i < teeth; i++) {
        const tooth = new THREE.ConeGeometry(0.0075, 0.014, 4).scale(0.35, 1, 1).translate(0, 0.031, 0);
        p.body.push(paint(tooth.rotateX((i / teeth) * Math.PI * 2 + x * 9).translate(x, 0.012, 0.034), edge));
      }
    }
  },
  turbo(p, lite) {
    const s = lite ? 14 : 28, y = 0.07;
    // (it blows where it looks: behind the board)
    p.body.push(
      box(0.03, 0.03, 0.1, 0, 0.02, 0, STEEL),
      rod(0.046, 0.048, 0.1, s, 0, y, -0.02, [0x2b303b, 0.35, 0.8], 'z'),
      rod(0.048, 0.036, 0.05, s, 0, y, 0.055, [0xc9d2dd, 0.25, 1], 'z', true),
      rod(0.05, 0.046, 0.022, s, 0, y, -0.081, CHROME, 'z', true),
      ring(0.049, 0.003, s, 0, y, -0.02, [0xff6a1a, 0.4, 0.2]), ring(0.049, 0.003, s, 0, y, 0.02, [0xff6a1a, 0.4, 0.2]),
      // the intake: a hub and its blades
      paint(new THREE.SphereGeometry(0.013, 10, 6).translate(0, y, -0.074), CHROME),
    );
    for (let i = 0; i < 8; i++) p.body.push(paint(new THREE.BoxGeometry(0.007, 0.034, 0.002).rotateY(0.6).translate(0, 0.026, 0).rotateZ((i / 8) * Math.PI * 2).translate(0, y, -0.0735), STEEL));
    p.glow.push(paint(new THREE.CircleGeometry(0.034, s).translate(0, y, 0.062), [0x4fc3ff, 1, 0]), ring(0.022, 0.003, s, 0, y, 0.066, [0xdff6ff, 1, 0]));
    p.halo.push(halo(0.24, 0, y, 0.082, 0x55c8ff));
  },
  battery(p, lite) {
    p.body.push(
      soft(0.15, 0.058, 0.1, 0.01, 0, 0.037, 0, [0x1f5f3a, 0.45, 0.2], lite),
      soft(0.156, 0.012, 0.104, 0.004, 0, 0.069, 0, BLACK, lite),
      box(0.012, 0.062, 0.104, -0.05, 0.038, 0, BLACK), box(0.012, 0.062, 0.104, 0.05, 0.038, 0, BLACK),
      // its two terminals and their cable
      rod(0.007, 0.007, 0.01, 10, -0.03, 0.078, -0.03, [0xe23b3b, 0.5, 0.1]), rod(0.007, 0.007, 0.01, 10, 0.03, 0.078, -0.03, STEEL),
      tube([[-0.03, 0.078, -0.03], [-0.06, 0.08, -0.034], [-0.082, 0.05, -0.02], [-0.084, 0.008, -0.004]], 0.004, lite ? 6 : 14, 6, [0xe23b3b, 0.6, 0]),
    );
    // the charge, in four bars on its front
    for (let i = 0; i < 4; i++) p.glow.push(box(0.011, 0.01 + i * 0.006, 0.003, -0.027 + i * 0.018, 0.026 + i * 0.003, 0.0515, [0x4dff88, 1, 0]));
  },
  wing(p, lite) {
    const red: Look = [0xd9292b, 0.35, 0.2];
    // two struts leaning back, the wing across them, a plate at each end
    for (const x of [-0.055, 0.055]) p.body.push(paint(new THREE.BoxGeometry(0.008, 0.1, 0.034).rotateX(-0.25).translate(x, 0.055, -0.006), STEEL));
    p.body.push(
      paint(new THREE.CylinderGeometry(0.036, 0.036, 0.27, lite ? 10 : 20).rotateZ(Math.PI / 2).scale(1, 0.2, 1).rotateX(0.2).translate(0, 0.108, -0.012), BLACK),
      paint(new THREE.BoxGeometry(0.27, 0.004, 0.012).translate(0, 0.117, -0.043), red),
      soft(0.006, 0.05, 0.085, 0.002, -0.136, 0.104, -0.007, red, lite), soft(0.006, 0.05, 0.085, 0.002, 0.136, 0.104, -0.007, red, lite),
    );
  },
};

/** The basket's rim: four thin bars. */
function ringBox(w: number, d: number, y: number, l: Look, lite: boolean): THREE.BufferGeometry {
  const t = 0.0045, s = lite ? 5 : 8;
  return mergeGeometries([
    rod(t, t, w, s, 0, y, d / 2, l, 'x'), rod(t, t, w, s, 0, y, -d / 2, l, 'x'),
    rod(t, t, d, s, w / 2, y, 0, l, 'z'), rod(t, t, d, s, -w / 2, y, 0, l, 'z'),
  ])!;
}
/** The glow round a light: a square facing where it shines (the glow texture on it). */
function halo(size: number, x: number, y: number, z: number, hex: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(size, size), n = g.getAttribute('position').count, c = new Float32Array(n * 3);
  g.translate(x, y, z);
  col.set(hex);
  for (let i = 0; i < n; i++) col.toArray(c, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

/** A screw's head, its top at y = 0.0035 (the thread under it), and its cross. */
const screwHead = (x: number, y: number, z: number, thread: boolean) => {
  const parts = [
    rod(0.0065, 0.0058, 0.0035, 10, x, y + 0.00175, z, CHROME),
    box(0.0078, 0.0004, 0.0018, x, y + 0.0036, z, [0x20242c, 0.6, 0.5]), box(0.0018, 0.0004, 0.0078, x, y + 0.0036, z, [0x20242c, 0.6, 0.5]),
  ];
  if (thread) parts.push(rod(0.0012, 0.0028, 0.026, 8, x, y - 0.013, z, STEEL));
  return mergeGeometries(parts)!;
};
/** One screw alone, turning (the screwing). */
export const screwGeometry = () => screwHead(0, 0, 0, true);
/** A small screwdriver, its tip at the origin, standing up. */
export function driverGeometry(): THREE.BufferGeometry {
  const grip: Look = [0xf59e0b, 0.35, 0.05];
  const parts = [
    rod(0.0022, 0.0034, 0.012, 8, 0, 0.006, 0, STEEL), rod(0.0034, 0.0034, 0.075, 10, 0, 0.049, 0, CHROME),
    rod(0.008, 0.0095, 0.012, 14, 0, 0.09, 0, BLACK), rod(0.0135, 0.0145, 0.058, 8, 0, 0.125, 0, grip),
    paint(new THREE.SphereGeometry(0.0145, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.6, 1).translate(0, 0.154, 0), BLACK),
  ];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    parts.push(rod(0.0022, 0.0022, 0.05, 5, Math.sin(a) * 0.0135, 0.125, Math.cos(a) * 0.0135, BLACK));
  }
  return mergeGeometries(parts)!;
}
/** Height of the screws' heads on the plate (m, object's frame). */
export const SCREW_Y = PLATE_T;

/** The bracket that holds it on the edge, in the object's own frame. */
function bracket(g: PlacedGear, p: Pieces) {
  const f = gearFrame(g), m = gearModel(g.id), o = f.out!;
  // the shelf, from the edge to the plate's far side (outwards: +z here, turned after)
  const cx = o[0] * f.x[0] + o[2] * f.x[2], cz = o[0] * f.z[0] + o[2] * f.z[2], wide = Math.min(0.14, Math.abs(cz) * m.base.w + Math.abs(cx) * m.base.d) * 0.92;
  const d = Math.hypot(f.o[0] - g.p[0], f.o[2] - g.p[2]), low = -SHELF.up;
  const parts = [
    box(wide, SHELF.thick, f.reach, 0, -SHELF.thick / 2, f.reach / 2 - d, STEEL),
    box(PLATE.w, PLATE.h, 0.006, 0, low, 0.002 - d, STEEL),
    ...[-1, 1].map((s) => rod(0.006, 0.0052, 0.004, 8, s * PLATE.w * 0.34, low - 0.006, 0.007 - d, CHROME, 'z')),
  ];
  // two gussets under the shelf
  for (const s of [-1, 1]) {
    const tri = new THREE.BufferGeometry(), x = s * Math.min(wide, PLATE.w) * 0.3, l = f.reach * 0.7;
    tri.setAttribute('position', new THREE.Float32BufferAttribute([x, -SHELF.thick, -d, x, low - PLATE.h / 2, -d, x, -SHELF.thick, l - d], 3));
    tri.computeVertexNormals();
    parts.push(paint(tri, STEEL));
  }
  const b = mergeGeometries(parts)!;
  b.rotateY(Math.atan2(cx, cz));
  p.body.push(b);
}

/** One object in its own frame, joined by kind (kinds it does not have: null). */
export function gearPieces(g: PlacedGear, lite: boolean, screws = true): Record<Kind, THREE.BufferGeometry | null> {
  const p: Pieces = { body: [], glow: [], halo: [], glass: [] }, m = gearModel(g.id);
  BUILD[g.id](p, lite);
  if (g.id !== 'bumper') {
    p.body.push(lite ? box(m.base.w, PLATE_T, m.base.d, 0, PLATE_T / 2, 0, BLACK) : paint(new RoundedBoxGeometry(m.base.w, PLATE_T, m.base.d, 1, 0.0025).translate(0, PLATE_T / 2, 0), BLACK));
    if (g.n[1] < 0.7) bracket(g, p);
    else p.body.push(box(m.base.w * 0.96, RUBBER_T, m.base.d * 0.94, 0, -RUBBER_T / 2 + 0.0005, 0, RUBBER));
  }
  if (screws) for (const [x, z] of m.screws) p.body.push(screwHead(x, SCREW_Y, z, false));
  const out = {} as Record<Kind, THREE.BufferGeometry | null>;
  for (const k of KINDS) out[k] = p[k].length ? mergeGeometries(p[k])! : null;
  for (const k of KINDS) for (const x of p[k]) x.dispose();
  return out;
}

const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
/** Where it stands on the board. */
export function gearMatrix(g: PlacedGear, m = new THREE.Matrix4()): THREE.Matrix4 {
  const f = gearFrame(g);
  return m.makeBasis(_x.set(...f.x), _y.set(...f.y), _z.set(...f.z)).setPosition(...f.o);
}
/** Baked where it stands (what sways turns with it). */
function bake(geo: THREE.BufferGeometry, m: THREE.Matrix4): THREE.BufferGeometry {
  geo.applyMatrix4(m);
  const s = geo.getAttribute('sway');
  if (s) for (let i = 0; i < s.count; i++) {
    const far = s.getX(i);
    if (far) s.setXYZ(i, m.elements[0] * far, m.elements[1] * far, m.elements[2] * far);
  }
  return geo;
}

/** The objects of one board (under BoardMesh's group). */
export class GearSet {
  readonly group = new THREE.Group();
  private code = '';
  private meshes: Record<Kind, THREE.Mesh | null> = { body: null, glow: null, halo: null, glass: null };
  /** Its own: how strong the glow is depends on where the board is. */
  private haloMat = new THREE.MeshBasicMaterial({ map: getGlowTexture(), vertexColors: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });

  constructor(private shadows: boolean, private lite: boolean) {
    this.group.name = 'gear';
  }

  /** `dark`: 0 by day, 1 at night. */
  update(code: string, powered: boolean, dark: number, time: number) {
    if (code !== this.code) this.build(code);
    if (!code) return;
    clock.value = time;
    const m = materials(), k = this.meshes;
    if (k.glow) k.glow.material = powered ? m.glow : m.off;
    if (k.halo) {
      this.haloMat.opacity = powered ? 0.12 + 0.75 * dark : 0;
      k.halo.visible = powered;
    }
  }

  private build(code: string) {
    this.code = code;
    this.clear();
    const by: Pieces = { body: [], glow: [], halo: [], glass: [] }, at = new THREE.Matrix4();
    for (const g of decodeGear(code)) {
      const p = gearPieces(g, this.lite);
      gearMatrix(g, at);
      for (const k of KINDS) if (p[k]) by[k].push(bake(p[k]!, at));
    }
    const m = materials();
    for (const k of KINDS) {
      if (!by[k].length) continue;
      const mesh = new THREE.Mesh(mergeGeometries(by[k])!, k === 'halo' ? this.haloMat : m[k]);
      for (const g of by[k]) g.dispose();
      mesh.castShadow = mesh.receiveShadow = this.shadows && k === 'body';
      if (k === 'body') mesh.customDepthMaterial = m.depth;
      if (k === 'halo') mesh.renderOrder = 3;
      this.meshes[k] = mesh;
      this.group.add(mesh);
    }
  }

  private clear() {
    for (const k of KINDS) {
      const m = this.meshes[k];
      if (!m) continue;
      this.group.remove(m);
      m.geometry.dispose();
      this.meshes[k] = null;
    }
  }

  /** (the shared materials stay) */
  dispose() {
    this.clear();
    this.code = '';
    this.haloMat.dispose();
  }
}

/** One object alone, in its own frame, without its screws: the one being screwed in the menu. */
export function gearObject(g: PlacedGear, lite: boolean): THREE.Group {
  const o = new THREE.Group(), p = gearPieces(g, lite, false), m = materials();
  for (const k of ['body', 'glow', 'glass'] as const) {
    if (!p[k]) continue;
    const mesh = new THREE.Mesh(p[k]!, m[k]);
    mesh.castShadow = mesh.receiveShadow = k === 'body';
    o.add(mesh);
  }
  p.halo?.dispose();
  return o;
}
/** The material of the solid parts (the screws, the screwdriver). */
export const gearMaterial = (): THREE.Material => materials().body;
/** For what is shown in the menu only: the swaying goes on without a board. */
export const gearClock = (time: number) => { clock.value = time; };

// --- The board's surface --------------------------------------------------------------------------------
export interface SurfaceHit { p: [number, number, number]; n: [number, number, number]; turns: boolean }
export interface MeshSurface extends BoardSurface {
  /** The first thing under a ray (board's frame), its normal towards it; `turns`: a wheel or a fan. */
  hit(o: THREE.Vector3, d: THREE.Vector3): SurfaceHit | null;
  /** How many meshes it was read from (a model that arrives later: read again). */
  meshes: number;
}

/** The map of the heights: its cells (m) and its bounds. */
const CELL = 0.006, GX = 0.9, GZ = 1.4, NX = Math.ceil((GX * 2) / CELL), NZ = Math.ceil((GZ * 2) / CELL);
/** Heights kept (m), and the slices for the level rays. */
const Y0 = -0.4, Y1 = 0.6, SLICE = 0.01, SLICES = Math.round((Y1 - Y0) / SLICE);

/** Reads the shape of the board shown: every triangle once, in its own frame. */
export function boardSurface(board: THREE.Object3D, skip: readonly THREE.Object3D[] = []): MeshSurface | null {
  const meshes = deckMeshes(board, skip);
  if (!meshes.length) return null;
  board.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(board.matrixWorld).invert(), m = new THREE.Matrix4(), v = new THREE.Vector3();
  let count = 0;
  for (const q of meshes) count += (q.geometry.index ?? q.geometry.getAttribute('position')).count;
  const T = new Float32Array(count * 3), turning = new Uint8Array(count / 3);
  let n = 0;
  for (const q of meshes) {
    let turns = false;
    for (let a: THREE.Object3D | null = q; a && a !== board; a = a.parent) if (a.userData.turns) turns = true;
    const p = q.geometry.getAttribute('position'), idx = q.geometry.index, c = (idx ?? p).count;
    m.multiplyMatrices(inv, q.matrixWorld);
    for (let i = 0; i + 2 < c; i += 3) {
      let lo = Infinity, hi = -Infinity;
      for (let k = 0; k < 3; k++) {
        v.fromBufferAttribute(p, idx ? idx.getX(i + k) : i + k).applyMatrix4(m).toArray(T, n * 9 + k * 3);
        lo = Math.min(lo, v.y);
        hi = Math.max(hi, v.y);
      }
      if (hi < Y0 || lo > Y1) continue;
      turning[n++] = turns ? 1 : 0;
    }
  }
  if (!n) return null;
  // the highest point over each cell, and the triangles met at each height
  const H = new Float32Array(NX * NZ).fill(-Infinity), F = new Float32Array(NX * NZ);
  const slices: number[][] = Array.from({ length: SLICES }, () => []);
  for (let t = 0; t < n; t++) {
    const i = t * 9, ax = T[i], ay = T[i + 1], az = T[i + 2], bx = T[i + 3], by = T[i + 4], bz = T[i + 5], cx = T[i + 6], cy = T[i + 7], cz = T[i + 8];
    const s0 = Math.max(0, Math.floor((Math.min(ay, by, cy) - Y0) / SLICE)), s1 = Math.min(SLICES - 1, Math.floor((Math.max(ay, by, cy) - Y0) / SLICE));
    for (let s = s0; s <= s1; s++) slices[s].push(t);
    const det = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
    if (Math.abs(det) < 1e-12) continue;
    // (its slope, for how flat it is)
    const ny = Math.abs(det), nx = (by - ay) * (cz - az) - (cy - ay) * (bz - az), nz = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay), flat = ny / Math.hypot(nx, ny, nz);
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) + GX) / CELL - 0.5)), i1 = Math.min(NX - 1, Math.floor((Math.max(ax, bx, cx) + GX) / CELL - 0.5));
    const k0 = Math.max(0, Math.ceil((Math.min(az, bz, cz) + GZ) / CELL - 0.5)), k1 = Math.min(NZ - 1, Math.floor((Math.max(az, bz, cz) + GZ) / CELL - 0.5));
    for (let gx = i0; gx <= i1; gx++) for (let gz = k0; gz <= k1; gz++) {
      const x = (gx + 0.5) * CELL - GX - ax, z = (gz + 0.5) * CELL - GZ - az;
      const u = (x * (cz - az) - (cx - ax) * z) / det, w = ((bx - ax) * z - x * (bz - az)) / det;
      if (u < -1e-4 || w < -1e-4 || u + w > 1.0001) continue;
      const y = ay + u * (by - ay) + w * (cy - ay), at = gx * NZ + gz;
      if (y > H[at]) {
        H[at] = y;
        F[at] = flat;
      }
    }
  }

  /** Distance along the ray to triangle t, or Infinity. */
  const meet = (t: number, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): number => {
    const i = t * 9, ax = T[i], ay = T[i + 1], az = T[i + 2];
    const e1x = T[i + 3] - ax, e1y = T[i + 4] - ay, e1z = T[i + 5] - az, e2x = T[i + 6] - ax, e2y = T[i + 7] - ay, e2z = T[i + 8] - az;
    const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-12) return Infinity;
    const sx = ox - ax, sy = oy - ay, sz = oz - az, u = (sx * px + sy * py + sz * pz) / det;
    if (u < 0 || u > 1) return Infinity;
    const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, w = (dx * qx + dy * qy + dz * qz) / det;
    if (w < 0 || u + w > 1) return Infinity;
    const k = (e2x * qx + e2y * qy + e2z * qz) / det;
    return k > 1e-5 ? k : Infinity;
  };

  // the deck's usual height: the middle one of those along its middle line
  const mid: number[] = [];
  for (let z = -0.5; z <= 0.5; z += 0.05) for (const x of [-0.08, 0, 0.08]) {
    const y = H[Math.floor((x + GX) / CELL) * NZ + Math.floor((z + GZ) / CELL)];
    if (y > -Infinity) mid.push(y);
  }
  mid.sort((a, b) => a - b);

  return {
    meshes: meshes.length,
    deck: mid[mid.length >> 1] ?? 0.07,
    top(x, z, exact) {
      // (the cell and those round it: small gaps between two parts do not count)
      const gx = Math.floor((x + GX) / CELL), gz = Math.floor((z + GZ) / CELL);
      const w = exact ? 0 : 1;
      let y = -Infinity, flat = 0;
      for (let i = Math.max(0, gx - w); i <= Math.min(NX - 1, gx + w); i++) for (let k = Math.max(0, gz - w); k <= Math.min(NZ - 1, gz + w); k++) {
        const at = i * NZ + k;
        if (H[at] > y) { y = H[at]; flat = F[at]; }
      }
      return y === -Infinity ? null : { y, flat };
    },
    edge(x, y, z, nx, nz) {
      const s = Math.floor((y - Y0) / SLICE);
      if (s < 0 || s >= SLICES) return null;
      let best = Infinity, by = -1;
      for (const t of slices[s]) {
        const k = meet(t, x + nx, y, z + nz, -nx, 0, -nz);
        if (k < best) { best = k; by = t; }
      }
      return best === Infinity || turning[by] ? null : best - 1;
    },
    hit(o, d) {
      let best = Infinity, t = -1;
      for (let i = 0; i < n; i++) {
        const k = meet(i, o.x, o.y, o.z, d.x, d.y, d.z);
        if (k < best) { best = k; t = i; }
      }
      if (t < 0) return null;
      const i = t * 9, a = _x.fromArray(T, i), b = _y.fromArray(T, i + 3).sub(a), c = _z.fromArray(T, i + 6).sub(a), nn = b.cross(c).normalize();
      if (nn.dot(d) > 0) nn.negate();
      return { p: [o.x + d.x * best, o.y + d.y * best, o.z + d.z * best], n: [nn.x, nn.y, nn.z], turns: turning[t] === 1 };
    },
  };
}
