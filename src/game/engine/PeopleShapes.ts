// The passers-by's bodies, sculpted in code: every piece is a stack of rounded
// sections (a waist, shoulders, calves, a jaw…) in the frame of its joint, as
// PeopleModels poses them (limbs hang along -y, facing +z). Two levels of
// detail from the same sections: near (about 3,300 triangles a person) and far
// (about 700). Colours: `chan` picks the person's own (0 skin, 1 shirt,
// 2 trousers, 3 hair, 4 soles, 5 accent, 6 shoes), `color` shades it (folds,
// under the chin, the worn knees of the trousers). The face and the prints on
// the clothes are painted by the shader (PeopleModels).
import * as THREE from 'three';

export const SKIN = 0, SHIRT = 1, PANTS = 2, HAIR = 3, SOLE = 4, ACCENT = 5, SHOE = 6;

/** A section: height, half width, half depth, its middle's shift, whose colour, how dark, how square (2 = an ellipse). */
type Ring = [y: number, rx: number, rz: number, cx?: number, cz?: number];
interface Style { chan: number; shade?: (y: number, a: number) => number; square?: number; warp?: (p: THREE.Vector3, a: number) => void }

/** Collects pieces into one geometry. */
class Sculpt {
  pos: number[] = [];
  chan: number[] = [];
  col: number[] = [];
  idx: number[] = [];

  vertex(p: THREE.Vector3, chan: number, shade: number): number {
    this.pos.push(p.x, p.y, p.z);
    this.chan.push(chan);
    this.col.push(shade, shade, shade);
    return this.chan.length - 1;
  }

  /** Rows of `n` points going round, joined into a skin, closed at both ends. `at(row, angle)`: angle 0 is the front (+z). */
  skin(rows: number, n: number, at: (r: number, a: number, out: THREE.Vector3) => { chan: number; shade: number }, ends: [boolean, boolean] = [true, true]) {
    const p = new THREE.Vector3(), mid = new THREE.Vector3();
    const first = this.chan.length;
    for (let r = 0; r < rows; r++) {
      for (let k = 0; k < n; k++) {
        const s = at(r, (k / n) * Math.PI * 2, p);
        this.vertex(p, s.chan, s.shade);
      }
    }
    for (let r = 0; r + 1 < rows; r++) {
      for (let k = 0; k < n; k++) {
        const a = first + r * n + k, b = first + r * n + ((k + 1) % n), c = a + n, d = b + n;
        this.idx.push(a, c, b, b, c, d);
      }
    }
    for (const [i, r] of [[0, 0], [1, rows - 1]] as const) {
      if (!ends[i]) continue;
      mid.set(0, 0, 0);
      let s = { chan: 0, shade: 1 };
      for (let k = 0; k < n; k++) {
        s = at(r, (k / n) * Math.PI * 2, p);
        mid.add(p);
      }
      const m = this.vertex(mid.multiplyScalar(1 / n), s.chan, s.shade);
      for (let k = 0; k < n; k++) {
        const a = first + r * n + k, b = first + r * n + ((k + 1) % n);
        if (i === 0) this.idx.push(m, a, b);
        else this.idx.push(m, b, a);
      }
    }
  }

  /** A stack of rounded sections from the top down. */
  loft(rings: Ring[], n: number, st: Style, ends: [boolean, boolean] = [true, true]) {
    const e = 2 / (st.square ?? 2);
    this.skin(rings.length, n, (r, a, out) => {
      const [y, rx, rz, cx = 0, cz = 0] = rings[r];
      const s = Math.sin(a), c = Math.cos(a);
      out.set(cx + Math.sign(s) * Math.abs(s) ** e * rx, y, cz + Math.sign(c) * Math.abs(c) ** e * rz);
      st.warp?.(out, a);
      return { chan: st.chan, shade: st.shade?.(y, a) ?? 1 };
    }, ends);
  }

  geometry(mirror = false): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(this.pos), idx = this.idx.slice();
    if (mirror) {
      for (let i = 0; i < pos.length; i += 3) pos[i] = -pos[i];
      for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]];
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('chan', new THREE.Uint8BufferAttribute(new Uint8Array(this.chan), 1));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

/** How finely: points round a limb / the torso / the head, and whether every section is kept. */
interface Detail { limb: number; torso: number; head: number; fine: boolean }
const NEAR: Detail = { limb: 12, torso: 18, head: 22, fine: true };
const FAR_D: Detail = { limb: 6, torso: 8, head: 8, fine: false };
/** Far away: one section in two (the ends kept). */
const thin = (rings: Ring[], d: Detail): Ring[] => (d.fine ? rings : rings.filter((_, i) => i === 0 || i === rings.length - 1 || i % 2 === 0));

const bump = (x: number, at: number, w: number) => Math.exp(-(((x - at) / w) ** 2));

// --- Torso ------------------------------------------------------------------------------------
const TORSO: Record<'f' | 'm', { hips: Ring[]; shirt: Ring[]; neck: Ring[] }> = {
  m: {
    hips: [[0.09, 0.14, 0.096], [0.03, 0.152, 0.104], [-0.02, 0.158, 0.11], [-0.06, 0.15, 0.106], [-0.1, 0.11, 0.084], [-0.115, 0.05, 0.05]],
    shirt: [
      [0.592, 0.056, 0.058, 0, -0.004], [0.578, 0.082, 0.07, 0, -0.008], [0.556, 0.132, 0.08, 0, -0.012], [0.532, 0.182, 0.086, 0, -0.012], [0.49, 0.198, 0.1, 0, -0.008],
      [0.41, 0.186, 0.117], [0.33, 0.172, 0.116, 0, 0.002], [0.24, 0.159, 0.111, 0, 0.002], [0.15, 0.154, 0.109, 0, 0.002], [0.06, 0.16, 0.113], [-0.005, 0.167, 0.119], [-0.012, 0.156, 0.108],
    ],
    neck: [[0.72, 0.05, 0.056, 0, 0.004], [0.66, 0.052, 0.056], [0.61, 0.057, 0.058, 0, -0.006], [0.575, 0.075, 0.066, 0, -0.01]],
  },
  f: {
    hips: [[0.09, 0.126, 0.09], [0.03, 0.15, 0.104], [-0.03, 0.163, 0.116, 0, -0.004], [-0.07, 0.154, 0.11], [-0.108, 0.11, 0.084], [-0.122, 0.05, 0.05]],
    shirt: [
      [0.59, 0.048, 0.05, 0, -0.004], [0.576, 0.072, 0.06, 0, -0.008], [0.552, 0.114, 0.07, 0, -0.012], [0.528, 0.152, 0.076, 0, -0.01], [0.485, 0.164, 0.088, 0, -0.006],
      [0.41, 0.153, 0.1], [0.33, 0.14, 0.098], [0.24, 0.123, 0.088], [0.17, 0.122, 0.087], [0.08, 0.142, 0.1], [0.0, 0.16, 0.115, 0, -0.002], [-0.007, 0.15, 0.106]],
    neck: [[0.72, 0.042, 0.048, 0, 0.004], [0.66, 0.043, 0.047], [0.61, 0.048, 0.05, 0, -0.006], [0.572, 0.064, 0.058, 0, -0.01]],
  },
};
export function torsoShape(body: 'f' | 'm', far = false): THREE.BufferGeometry {
  const d = far ? FAR_D : NEAR, T = TORSO[body], s = new Sculpt();
  s.loft(thin(T.hips, d), d.torso, { chan: PANTS, square: 2.35, shade: (y) => (y < -0.09 ? 0.7 : 0.95) }, [false, true]);
  s.loft(thin(T.shirt, d), d.torso, {
    chan: SHIRT, square: 2.35,
    // folds at the waist, darker by the arms, the hem
    shade: (y, a) => (1 - 0.13 * bump(Math.abs(Math.sin(a)), 1, 0.3) * bump(y, 0.38, 0.16)) * (1 - 0.07 * bump(y, 0.13, 0.035) * (0.5 + 0.5 * Math.sin(a * 5))) * (y < 0 ? 0.6 : 1),
    warp: body === 'f'
      ? (p) => { if (p.z > 0.02) p.z += 0.036 * bump(p.y, 0.385, 0.062) * (0.72 + 0.28 * bump(Math.abs(p.x), 0.068, 0.045)); }
      : (p) => { if (p.z > 0.02) p.z += 0.012 * bump(p.y, 0.42, 0.06) * bump(Math.abs(p.x), 0.075, 0.06); },
  }, [true, true]);
  s.loft(thin(T.neck, d), d.fine ? 12 : 6, { chan: SKIN, shade: (y) => (y > 0.64 ? 0.7 : 0.92) }, [false, false]);
  return s.geometry();
}

// --- Arms and legs (side: 1 for +x) --------------------------------------------------------------
export function upperArmShape(long: boolean, mirror: boolean, far = false): THREE.BufferGeometry {
  const d = far ? FAR_D : NEAR, s = new Sculpt();
  if (long) {
    s.loft(thin([[0.034, 0.018, 0.026, -0.022], [0.022, 0.038, 0.046, -0.012], [-0.012, 0.054, 0.058, -0.002], [-0.06, 0.056, 0.058], [-0.14, 0.05, 0.052], [-0.22, 0.045, 0.047], [-0.28, 0.043, 0.045], [-0.31, 0.032, 0.034]], d), d.limb, { chan: SHIRT });
  } else {
    s.loft(thin([[0.034, 0.018, 0.026, -0.022], [0.022, 0.038, 0.046, -0.012], [-0.012, 0.054, 0.058, -0.002], [-0.06, 0.058, 0.06], [-0.13, 0.059, 0.06], [-0.134, 0.046, 0.047]], d), d.limb, { chan: SHIRT, shade: (y) => (y < -0.132 ? 0.55 : 1) });
    s.loft(thin([[-0.1, 0.044, 0.046], [-0.17, 0.044, 0.046], [-0.24, 0.039, 0.041], [-0.28, 0.038, 0.04], [-0.31, 0.03, 0.032]], d), d.limb, { chan: SKIN, shade: (y) => (y > -0.15 ? 0.75 : 1) }, [false, true]);
  }
  return s.geometry(mirror);
}
export function forearmShape(long: boolean, mirror: boolean, far = false): THREE.BufferGeometry {
  const d = far ? FAR_D : NEAR, s = new Sculpt();
  if (long) {
    s.loft(thin([[0.032, 0.03, 0.032], [0, 0.043, 0.045], [-0.07, 0.044, 0.046], [-0.16, 0.038, 0.041], [-0.235, 0.034, 0.038], [-0.255, 0.035, 0.039], [-0.258, 0.026, 0.03]], d), d.limb, { chan: SHIRT, shade: (y) => (y < -0.25 ? 0.6 : 1) });
  } else {
    s.loft(thin([[0.03, 0.026, 0.028], [0, 0.038, 0.04], [-0.06, 0.04, 0.042], [-0.15, 0.033, 0.036], [-0.23, 0.024, 0.029], [-0.27, 0.022, 0.028]], d), d.limb, { chan: SKIN }, [true, false]);
  }
  // the hand, half closed: the palm turned to the body, the fingers curling forwards, a thumb
  const hand: Ring[] = [[-0.24, 0.021, 0.027], [-0.275, 0.021, 0.031, 0, 0.002], [-0.31, 0.022, 0.039, -0.002, 0.006], [-0.345, 0.021, 0.038, -0.006, 0.009], [-0.375, 0.018, 0.032, -0.014, 0.012], [-0.395, 0.011, 0.02, -0.022, 0.013]];
  s.loft(thin(hand, d), d.fine ? 10 : 5, { chan: SKIN, shade: (y, a) => (y < -0.34 && d.fine ? 0.9 + 0.1 * Math.cos(a * 4) : 1) }, [false, true]);
  if (d.fine) s.loft([[-0.285, 0.01, 0.011, -0.004, 0.032], [-0.315, 0.011, 0.012, -0.01, 0.046], [-0.342, 0.009, 0.01, -0.018, 0.05], [-0.352, 0.004, 0.005, -0.02, 0.05]], 6, { chan: SKIN });
  return s.geometry(mirror);
}
export function thighShape(mirror: boolean, far = false): THREE.BufferGeometry {
  const d = far ? FAR_D : NEAR, s = new Sculpt();
  s.loft(thin([[0.03, 0.045, 0.06], [0.01, 0.068, 0.085], [-0.05, 0.08, 0.092, -0.006], [-0.15, 0.079, 0.086, -0.004], [-0.27, 0.067, 0.072], [-0.38, 0.059, 0.063], [-0.44, 0.057, 0.061], [-0.485, 0.042, 0.044]], d), d.limb,
    { chan: PANTS, shade: (y, a) => (1 + 0.1 * bump(y, -0.4, 0.09) * Math.max(0, Math.cos(a))) * (1 - 0.18 * Math.max(0, -Math.sin(a)) * bump(y, -0.03, 0.12)) });
  return s.geometry(mirror);
}
export function shinShape(mirror: boolean, far = false): THREE.BufferGeometry {
  const d = far ? FAR_D : NEAR, s = new Sculpt();
  s.loft(thin([[0.04, 0.04, 0.042], [0, 0.056, 0.059], [-0.07, 0.054, 0.058, 0, -0.003], [-0.14, 0.053, 0.06, 0, -0.008], [-0.24, 0.048, 0.053, 0, -0.005], [-0.33, 0.046, 0.05], [-0.392, 0.049, 0.054], [-0.398, 0.038, 0.042]], d), d.limb,
    { chan: PANTS, shade: (y, a) => (y < -0.394 ? 0.5 : (1 + 0.1 * bump(y, 0, 0.06) * Math.max(0, Math.cos(a))) * (1 - 0.08 * bump(y, -0.35, 0.025))) });
  // (the sock, seen when the leg bends)
  s.loft([[-0.38, 0.035, 0.038], [-0.43, 0.034, 0.037]], d.fine ? 8 : 5, { chan: SKIN, shade: () => 0.85 }, [false, false]);
  return s.geometry(mirror);
}
/** A trainer: the sole, the upper rising to the ankle, the laces. */
export function footShape(mirror: boolean, far = false): THREE.BufferGeometry {
  const d = far ? FAR_D : NEAR, s = new Sculpt(), n = d.fine ? 16 : 8;
  // the outline seen from above: a narrower waist, the ball wider, the toes turned a little out
  const outline = (a: number, grow: number, out: THREE.Vector3, y: number) => {
    const c = Math.cos(a), z = 0.042 + c * 0.122, t = (z + 0.08) / 0.244;
    const w = 0.031 + 0.013 * bump(t, 0.72, 0.25) + 0.004 * bump(t, 0.12, 0.15);
    out.set((Math.sin(a) >= 0 ? 1 : -1) * Math.abs(Math.sin(a)) ** 0.75 * w * grow + 0.006 * t, y, 0.042 + c * 0.122 * (0.6 + 0.4 * grow));
    return t;
  };
  s.skin(3, n, (r, a, out) => {
    outline(a, r === 1 ? 1.08 : 1, out, [-0.04, -0.054, -0.07][r]);
    if (r === 2 && out.z > 0.13) out.y += 0.008; // (the toe lifts a touch)
    return { chan: SOLE, shade: r === 2 ? 0.7 : 1 };
  });
  const rows = d.fine ? 5 : 3;
  s.skin(rows, n, (r, a, out) => {
    const k = 1 - r / (rows - 1); // 1 at the ankle … 0 at the sole
    const t = outline(a, 1.02 - 0.03 * k, out, 0);
    // the top: high at the heel and the ankle, sloping to the toes
    const top = -0.03 + 0.062 * (1 - THREE.MathUtils.smoothstep(t, 0.36, 0.72)) + 0.01 * (1 - t);
    const pull = k ** 1.7;
    out.y = -0.046 + (top + 0.046) * Math.sin((k * Math.PI) / 2);
    out.x *= 1 - pull * 0.36 - (t > 0.7 ? pull * 0.4 : 0);
    out.z += (-0.012 - out.z) * pull * (t > 0.45 ? 0.62 : 0.12);
    return { chan: SHOE, shade: k > 0.9 ? 0.6 : 1 };
  }, [true, false]);
  return s.geometry(mirror);
}

// --- Head ---------------------------------------------------------------------------------------
/** The skull and the jaw: sections from the top down (centre of the head at 0). */
const SKULL: Ring[] = [
  [0.139, 0.012, 0.016, 0, -0.012], [0.132, 0.04, 0.05, 0, -0.012], [0.115, 0.063, 0.082, 0, -0.012], [0.086, 0.079, 0.102, 0, -0.01], [0.05, 0.086, 0.109, 0, -0.006],
  [0.012, 0.086, 0.108, 0, -0.003], [-0.025, 0.082, 0.102, 0, 0], [-0.06, 0.075, 0.093, 0, 0.004], [-0.09, 0.065, 0.079, 0, 0.013], [-0.115, 0.05, 0.057, 0, 0.03], [-0.13, 0.031, 0.034, 0, 0.049], [-0.136, 0.012, 0.014, 0, 0.056],
];
/** The skull's section at a height. */
function skullAt(y: number): [rx: number, rz: number, cz: number] {
  let k = 0;
  while (k < SKULL.length - 2 && y < SKULL[k + 1][0]) k++;
  const a = SKULL[k], b = SKULL[k + 1], t = THREE.MathUtils.clamp((a[0] - y) / (a[0] - b[0]), 0, 1);
  const m = (i: 1 | 2 | 4) => (a[i] ?? 0) + ((b[i] ?? 0) - (a[i] ?? 0)) * t;
  return [m(1), m(2), m(4)];
}
const table = (pts: [number, number][]) => (x: number) => {
  let k = 0;
  while (k < pts.length - 2 && x > pts[k + 1][0]) k++;
  const [x0, y0] = pts[k], [x1, y1] = pts[k + 1];
  return y0 + (y1 - y0) * THREE.MathUtils.smoothstep(x, x0, x1);
};
/** From the front (0) round to the back (π). */
const round = (a: number) => Math.min(a, Math.PI * 2 - a);

/** Hair over the skull, down to `edge(angle)`, `thick(angle, 0 top … 1 edge)` deep. */
function hairCap(s: Sculpt, d: Detail, chan: number, edge: (a: number) => number, thick: (a: number, v: number) => number) {
  const rows = d.fine ? 8 : 5, top = 0.139;
  s.skin(rows + 1, d.head, (r, a, out) => {
    const v = Math.min(1, r / (rows - 1)), low = edge(round(a));
    const y = top - 0.004 - (top - 0.004 - low) * (1 - Math.cos((v * Math.PI) / 2)) ** 0.9;
    const [rx, rz, cz] = skullAt(y);
    out.set(Math.sin(a) * rx, y, cz + Math.cos(a) * rz);
    // (the last row goes back in under the hair)
    const t = r === rows ? -0.004 : thick(round(a), v);
    const l = Math.hypot(out.x, out.y - 0.01, out.z) || 1;
    out.x += (out.x / l) * t;
    out.y += ((out.y - 0.01) / l) * t;
    out.z += (out.z / l) * t;
    return { chan, shade: r === rows ? 0.5 : 0.86 + 0.14 * Math.cos(a * 11 + v * 3) * (d.fine ? 1 : 0) + 0.06 * (1 - v) };
  });
}
const HAIRLINE = table([[0, 0.083], [0.55, 0.08], [0.95, 0.056], [1.18, 0.018], [1.3, -0.002], [1.42, 0.022], [1.85, 0.02], [2.15, -0.055], [Math.PI, -0.075]]);

export type HairShape = 'short' | 'afro' | 'bun' | 'long' | 'cap';
export function headShape(style: HairShape, far = false): THREE.BufferGeometry {
  const d = far ? FAR_D : NEAR, s = new Sculpt();
  // the head: flatter in front, the eyes' hollows, cheekbones
  s.loft(thin(SKULL, d), d.head, {
    chan: SKIN, shade: (y) => (y < -0.1 ? 0.86 : 1),
    warp: (p) => {
      if (p.z <= 0.03) return;
      p.z -= 0.007 * bump(p.y, 0.012, 0.022) * bump(Math.abs(p.x), 0.036, 0.022);
      p.z += 0.004 * bump(p.y, -0.066, 0.02) * bump(p.x, 0, 0.03);
    },
  });
  // nose and ears
  s.loft(d.fine
    ? [[0.022, 0.006, 0.006, 0, 0.099], [0, 0.0085, 0.013, 0, 0.102], [-0.018, 0.0125, 0.02, 0, 0.102], [-0.029, 0.0155, 0.02, 0, 0.1], [-0.037, 0.011, 0.012, 0, 0.098]]
    : [[0.02, 0.005, 0.006, 0, 0.1], [-0.026, 0.015, 0.02, 0, 0.1], [-0.037, 0.008, 0.01, 0, 0.098]], d.fine ? 8 : 4, { chan: SKIN, shade: (y) => (y < -0.033 ? 0.7 : 1) });
  for (const side of [1, -1]) {
    s.loft(d.fine
      ? [[0.03, 0.006, 0.008, side * 0.086, -0.006], [0.02, 0.01, 0.017, side * 0.09, -0.01], [0, 0.009, 0.017, side * 0.089, -0.008], [-0.018, 0.007, 0.011, side * 0.084, -0.002], [-0.028, 0.004, 0.006, side * 0.081, 0.001]]
      : [[0.03, 0.006, 0.008, side * 0.086, -0.006], [0.005, 0.01, 0.017, side * 0.09, -0.01], [-0.026, 0.004, 0.006, side * 0.081, 0]], d.fine ? 7 : 4, { chan: SKIN, shade: () => 0.92 });
  }
  if (style === 'afro') {
    hairCap(s, d, HAIR, HAIRLINE, (a, v) => (0.055 + 0.008 * Math.cos(a * 9) * Math.sin(v * 12)) * (1 - 0.55 * v ** 4) * (a < 0.9 ? 0.72 + 0.28 * (a / 0.9) : 1));
  } else if (style === 'cap') {
    hairCap(s, d, HAIR, HAIRLINE, () => 0.007);
    // the cap in the accent colour: crown and peak
    const crown = table([[0, 0.062], [1.2, 0.056], [Math.PI, 0.034]]);
    hairCap(s, d, ACCENT, crown, (_a, v) => 0.016 + 0.006 * Math.sin(v * Math.PI));
    const n = d.fine ? 12 : 6;
    s.skin(3, n, (r, a, out) => {
      const w = [1, 1, 0.98][r];
      out.set(Math.sin(a) * 0.078 * w, 0.066 + [0.006, 0, -0.004][r] - 0.02 * Math.max(0, Math.cos(a)) - 0.05 * (Math.sin(a) * 0.078) ** 2 * 40 * 0.1, 0.112 + Math.cos(a) * 0.072 * w);
      return { chan: ACCENT, shade: r === 2 ? 0.6 : 0.88 };
    });
  } else {
    const soft = style === 'short' ? 0.016 : 0.011;
    // (short: fuller on top, a side parting; tied back or long: close to the head)
    hairCap(s, d, HAIR, HAIRLINE, (a, v) => soft * (1 - 0.35 * v) + (style === 'short' && a < 1.1 ? 0.01 * Math.sin(v * Math.PI * 0.8) : 0));
    if (style === 'bun') {
      s.loft(([[0.052, 0.008, 0.008], [0.044, 0.026, 0.026], [0.02, 0.041, 0.04], [-0.006, 0.043, 0.042], [-0.03, 0.03, 0.03], [-0.04, 0.01, 0.01]] as Ring[]).map(([y, x, z]) => [y + 0.075, x, z, 0, -0.125] as Ring), d.fine ? 12 : 6, { chan: HAIR, shade: (_y, a) => 0.88 + 0.12 * Math.cos(a * 6) });
    }
    if (style === 'long') {
      // the lengths: a curtain from one temple round the back to the other, down to the shoulders
      const n = d.fine ? 16 : 7, rows = d.fine ? 6 : 3, base = s.chan.length, p = new THREE.Vector3();
      const from = 1.32, to = Math.PI * 2 - 1.32;
      for (const inner of [0, 1]) {
        for (let r = 0; r < rows; r++) {
          for (let k = 0; k < n; k++) {
            const a = from + ((to - from) * k) / (n - 1), v = r / (rows - 1);
            const y = 0.045 - v * (0.225 + 0.02 * Math.cos(a * 7));
            const wide = 1 + 0.12 * Math.sin(v * Math.PI * 0.75);
            p.set(Math.sin(a) * (0.099 * wide - inner * 0.02), y, -0.012 + Math.cos(a) * ((Math.cos(a) < 0 ? 0.122 : 0.1) * wide - inner * 0.02) - 0.012 * v);
            s.vertex(p, HAIR, inner ? 0.55 : 0.86 + 0.14 * Math.cos(a * 11));
          }
        }
      }
      const at = (i: number, r: number, k: number) => base + i * rows * n + r * n + k;
      for (let r = 0; r + 1 < rows; r++) {
        for (let k = 0; k + 1 < n; k++) {
          s.idx.push(at(0, r, k), at(0, r + 1, k), at(0, r, k + 1), at(0, r, k + 1), at(0, r + 1, k), at(0, r + 1, k + 1));
          s.idx.push(at(1, r, k), at(1, r, k + 1), at(1, r + 1, k), at(1, r, k + 1), at(1, r + 1, k + 1), at(1, r + 1, k));
        }
        for (const [k, f] of [[0, 1], [n - 1, 0]] as const) {
          const q = [at(0, r, k), at(1, r, k), at(0, r + 1, k), at(1, r + 1, k)];
          if (f) s.idx.push(q[0], q[1], q[2], q[1], q[3], q[2]);
          else s.idx.push(q[0], q[2], q[1], q[1], q[2], q[3]);
        }
      }
      for (let k = 0; k + 1 < n; k++) s.idx.push(at(0, rows - 1, k), at(1, rows - 1, k), at(0, rows - 1, k + 1), at(0, rows - 1, k + 1), at(1, rows - 1, k), at(1, rows - 1, k + 1));
    }
  }
  return s.geometry();
}

/** A bike helmet over the new, smaller head; its vents dark, the straps. In white: the person's colour paints it. */
export function helmetShape(far = false): THREE.BufferGeometry {
  const d = far ? FAR_D : NEAR, s = new Sculpt();
  hairCap(s, d, 255, table([[0, 0.062], [1.3, 0.045], [Math.PI, 0.02]]), (a, v) => 0.034 + 0.006 * Math.sin(v * Math.PI));
  for (let i = 0; i < s.chan.length; i++) {
    const x = s.pos[i * 3], y = s.pos[i * 3 + 1];
    const vent = d.fine && y > 0.09 && Math.abs(Math.abs(x) - 0.045) < 0.012 ? 0.12 : 1;
    s.col[i * 3] = s.col[i * 3 + 1] = s.col[i * 3 + 2] = vent;
  }
  return s.geometry();
}
export function headbandShape(far = false): THREE.BufferGeometry {
  const s = new Sculpt(), n = far ? 8 : 22;
  s.skin(4, n, (r, a, out) => {
    const y = 0.076 - [0, 0, 0.026, 0.026][r] - 0.02 * (1 - Math.cos(a)) * 0.5;
    const [rx, rz, cz] = skullAt(y), t = [0.004, 0.019, 0.019, 0.004][r];
    out.set(Math.sin(a) * (rx + t), y, cz + Math.cos(a) * (rz + t));
    return { chan: 255, shade: 1 };
  }, [false, false]);
  return s.geometry();
}
