// The metro in 3D (src/data/metro.ts): the entrances on the pavements (a glass
// shelter over the stairs, its M), and underground the platforms (gates,
// benches, screen doors, signs, the map of the line), the tunnel and the
// trains. A single model of a cell (station and tunnel) and of a train, shown
// again for the few around the rider, only while they are down there.
import * as THREE from 'three';
import type { CollisionWorld, ColliderRef } from '../engine/CollisionSystem';
import { Buf, rgb } from './HighwayBuilder';
import { getGroundHeight } from '../../data/world';
import {
  METRO, METRO_BOX, METRO_COLOR, METRO_ENTRANCE, METRO_FARE, METRO_FURNITURE, METRO_GATES, METRO_LENGTH, METRO_SPARE, METRO_STAIRS, METRO_STATIONS, METRO_TRAIN,
  metroCellAt, metroCellX, metroDoorsPass, metroGateSide, metroPeople, metroPhase, metroStation, metroWait, type MetroStation, type MetroTrack,
} from '../../data/metro';

type RGB = [number, number, number];
const C = {
  floorA: rgb(0x868d98), floorB: rgb(0x767d88), edge: rgb(0xfacc15), stone: rgb(0x6b7280), tileA: rgb(0xd3d8df), tileB: rgb(0xbcc3cd), low: rgb(0x374151),
  ceil: rgb(0x2c323b), beam: rgb(0x222730), dark: rgb(0x111827), bed: rgb(0x1f2329), rail: rgb(0x9ca3af), sleeper: rgb(0x2f343c), tunnel: rgb(0x343a43), cable: rgb(0x15181d),
  steel: rgb(0xaab4c2), frame: rgb(0x334155), glass: rgb(0xbae6fd), wood: rgb(0xb07a48), white: rgb(0xf1f5f9), seat: rgb(0x1d4ed8), seatB: rgb(0x2563eb), blue: rgb(0x1e40af), green: rgb(0x14532d),
  red: rgb(0xef4444), step: rgb(0x565c66),
};
const LIT = { lamp: rgb(0xfff4d6), cold: rgb(0xe0f2fe), white: rgb(0xffffff), go: rgb(0x4ade80), warn: rgb(0xfbbf24) };
/** Trains farther than this from the rider are not drawn (m). */
const SEEN = 150;

export interface MetroVisuals {
  /** The entrances near the rider; underground (`clock` given): the cells, trains and doors around them. */
  update(x: number, z: number, far: number, clock: number | null, dt?: number, gateOpen?: boolean): void;
  /** Lets the rider (at `x`) through the screen doors and the gates, or not. */
  setDoors(clock: number, x: number, gateOpen: boolean): void;
}

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const css = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
/** The M in its circle. */
function drawM(g: CanvasRenderingContext2D, x: number, y: number, r: number, back = '#1d4ed8') {
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = back;
  g.beginPath();
  g.arc(x, y, r * 0.88, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#ffffff';
  g.font = `900 ${Math.round(r * 1.25)}px sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('M', x, y + r * 0.06);
  g.textBaseline = 'alphabetic';
}
/** « No hoverboards »: a board and its rider crossed out in red. */
const noBoardTexture = () => canvasTexture(256, 256, (g) => {
  g.clearRect(0, 0, 256, 256);
  g.fillStyle = '#dc2626';
  g.beginPath();
  g.arc(128, 128, 126, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.arc(128, 128, 100, 0, Math.PI * 2);
  g.fill();
  // the board, its glow under it
  g.lineCap = 'round';
  g.strokeStyle = '#111827';
  g.lineWidth = 17;
  g.beginPath();
  g.moveTo(58, 160);
  g.quadraticCurveTo(68, 172, 84, 172);
  g.lineTo(172, 172);
  g.quadraticCurveTo(188, 172, 198, 160);
  g.stroke();
  g.lineWidth = 7;
  for (const x of [92, 128, 164]) {
    g.beginPath();
    g.moveTo(x - 9, 192);
    g.lineTo(x + 9, 192);
    g.stroke();
  }
  // the rider
  g.fillStyle = '#111827';
  g.beginPath();
  g.arc(134, 62, 15, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = 20;
  g.beginPath();
  g.moveTo(130, 90);
  g.lineTo(124, 122);
  g.stroke();
  g.lineWidth = 13;
  for (const [a, b] of [[104, 158], [152, 158]]) {
    g.beginPath();
    g.moveTo(124, 124);
    g.lineTo(a, b);
    g.stroke();
  }
  g.lineWidth = 10;
  g.beginPath();
  g.moveTo(92, 108);
  g.lineTo(130, 92);
  g.lineTo(166, 110);
  g.stroke();
  g.strokeStyle = '#dc2626';
  g.lineWidth = 20;
  g.beginPath();
  g.moveTo(56, 56);
  g.lineTo(200, 200);
  g.stroke();
});
/** The price of a trip, over the gates. */
const fareTexture = () => canvasTexture(768, 128, (g) => {
  g.fillStyle = '#0b1530';
  g.fillRect(0, 0, 768, 128);
  drawM(g, 66, 64, 46);
  g.textAlign = 'left';
  g.fillStyle = '#ffffff';
  g.font = 'bold 62px sans-serif';
  g.fillText('Trajet', 132, 86);
  g.textAlign = 'right';
  g.fillStyle = '#fbbf24';
  g.font = '900 78px sans-serif';
  g.fillText(`${METRO_FARE} $`, 740, 92);
});
/** The name of a station, white on dark blue, a line of its colour under it. */
const nameTexture = (st: MetroStation) => canvasTexture(1024, 160, (g) => {
  g.fillStyle = '#0b1530';
  g.fillRect(0, 0, 1024, 160);
  g.fillStyle = css(METRO_COLOR[st.zone]);
  g.fillRect(0, 138, 1024, 22);
  drawM(g, 78, 68, 52);
  g.fillStyle = '#ffffff';
  g.font = 'bold 76px sans-serif';
  g.textAlign = 'left';
  g.fillText(st.name, 156, 96, 840);
});
/** The map of the line: the loop, every station, where one is. */
const mapTexture = (here: MetroStation) => canvasTexture(1024, 640, (g) => {
  g.fillStyle = '#f8fafc';
  g.fillRect(0, 0, 1024, 640);
  g.fillStyle = '#0b1530';
  g.fillRect(0, 0, 1024, 74);
  drawM(g, 44, 37, 28);
  g.fillStyle = '#ffffff';
  g.textAlign = 'left';
  g.font = 'bold 36px sans-serif';
  g.fillText('MÉTRO TENZA', 88, 50);
  // (two rows: the first half of the loop to the right, the other back to the left)
  const n = METRO_STATIONS.length, half = Math.ceil(n / 2), x0 = 175, dx = (1024 - x0 - 185) / (half - 1), yOf = (i: number) => (i < half ? 290 : 410);
  const xOf = (i: number) => (i < half ? x0 + i * dx : x0 + (n - 1 - i) * dx * ((half - 1) / Math.max(1, n - half - 1)));
  g.lineWidth = 14;
  g.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    g.strokeStyle = css(METRO_COLOR[METRO_STATIONS[i].zone]);
    g.beginPath();
    g.moveTo(xOf(i), yOf(i));
    g.lineTo(xOf(j), yOf(j));
    g.stroke();
  }
  METRO_STATIONS.forEach((st, i) => {
    const me = st.id === here.id, x = xOf(i), y = yOf(i);
    g.fillStyle = me ? '#dc2626' : '#ffffff';
    g.strokeStyle = '#0b1530';
    g.lineWidth = 5;
    g.beginPath();
    g.arc(x, y, me ? 17 : 11, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.save();
    g.translate(x + (i < half ? 6 : -4), y + (i < half ? -24 : 26));
    g.rotate(-0.85);
    g.fillStyle = me ? '#dc2626' : '#0b1530';
    g.font = `${me ? 'bold ' : ''}25px sans-serif`;
    g.textAlign = i < half ? 'left' : 'right';
    g.fillText(st.name, 0, 8, 235);
    g.restore();
  });
});

export function buildMetro(scene: THREE.Scene, collisions: CollisionWorld, opts: { shadows: boolean }): MetroVisuals {
  // --- On the street -------------------------------------------------------------------------
  const streetMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2 });
  const paneMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.18, depthWrite: false, fog: false });
  const streetLit = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const mTex = canvasTexture(128, 128, (g) => {
    g.clearRect(0, 0, 128, 128);
    drawM(g, 64, 64, 62);
  });
  const mMat = new THREE.MeshBasicMaterial({ map: mTex, toneMapped: false, transparent: true, alphaTest: 0.4 });
  const fareMat = new THREE.MeshBasicMaterial({ map: fareTexture(), toneMapped: false, fog: false });
  const banMat = new THREE.MeshBasicMaterial({ map: noBoardTexture(), toneMapped: false, transparent: true, alphaTest: 0.4, fog: false });
  const entrances: { st: MetroStation; g: THREE.Group }[] = [];
  for (const st of METRO_STATIONS) {
    const y = getGroundHeight(st.x, st.z), E = METRO_ENTRANCE, s = Math.sin(st.heading), c = Math.cos(st.heading);
    /** u along the way out, v across. */
    const at = (u: number, v: number) => ({ x: s * u + c * v, z: c * u - s * v });
    const b = new Buf(0, 0), lit = new Buf(0, 0), pane = new Buf(0, 0);
    const box = (u0: number, u1: number, v0: number, v1: number, y0: number, h: number, col: RGB, to = b) => {
      const p = at((u0 + u1) / 2, (v0 + v1) / 2);
      to.box(p.x, y0, p.z, Math.abs(v1 - v0), h, Math.abs(u1 - u0), st.heading, col);
    };
    const { u0, u1, half: w } = E;
    // the stairs going down (steps darker and darker), the wall at their end, the two parapets
    const n = 9;
    for (let i = 0; i < n; i++) {
      const a = u1 - ((u1 - u0 - 0.15) * i) / n, z = u1 - ((u1 - u0 - 0.15) * (i + 1)) / n, k = 1 - (i + 1) / (n + 1);
      box(z, a, -w + 0.12, w - 0.12, 0.012, 0.01, [C.step[0] * k * k, C.step[1] * k * k, C.step[2] * k * k]);
      box(a - 0.05, a, -w + 0.12, w - 0.12, 0.02, 0.008, [C.edge[0] * k, C.edge[1] * k, C.edge[2] * k]);
    }
    box(u0, u0 + 0.12, -w, w, 0, 2.5, C.dark);
    box(u0 + 0.13, u0 + 0.15, -w + 0.25, w - 0.25, 1.75, 0.3, LIT.cold, lit);
    for (const k of [-1, 1]) {
      box(u0, u1, k * w, k * (w - 0.12), 0, 0.95, C.green);
      box(u0, u1, k * w, k * (w - 0.1), 0.95, 0.06, C.steel);
      box(u0 + 0.1, u1 - 0.5, k * (w - 0.05), k * (w - 0.07), 1.01, 1.45, C.glass, pane);
      for (const u of [u0 + 0.06, -0.4, u1 - 0.5]) box(u - 0.05, u + 0.05, k * w, k * (w - 0.1), 0.95, 1.6, C.frame);
    }
    box(u0 - 0.1, u1 - 0.1, -w - 0.15, w + 0.15, 2.5, 0.14, C.frame);
    box(u1 - 0.12, u1 - 0.08, -w - 0.1, w + 0.1, 2.2, 0.34, C.blue);
    box(u0 + 0.4, u1 - 0.5, -0.12, 0.12, 2.46, 0.04, LIT.lamp, lit);
    // the pole of the M, at the corner of the way in
    const pole = at(u1 - 0.05, w + 0.02);
    b.box(pole.x, 0, pole.z, 0.1, 3.5, 0.1, st.heading, C.frame);
    const g = new THREE.Group();
    g.position.set(st.x, y, st.z);
    for (const o of [b.mesh(streetMat, opts.shadows), lit.mesh(streetLit), pane.mesh(paneMat)]) if (o) {
      o.castShadow = opts.shadows && o.material === streetMat;
      g.add(o);
    }
    for (const turn of [0, Math.PI]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), mMat);
      m.position.set(pole.x, 3.75, pole.z);
      m.rotation.y = st.heading + turn;
      m.translateZ(0.03);
      g.add(m);
      // (no hoverboards down there: they wait outside)
      const no = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.6), banMat);
      no.position.set(pole.x, 2.92, pole.z);
      no.rotation.y = st.heading + turn;
      no.translateZ(0.06);
      g.add(no);
    }
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.41), new THREE.MeshBasicMaterial({ map: nameTexture(st), toneMapped: false }));
    const pp = at(u1 - 0.07, 0);
    plate.position.set(pp.x, 2.37, pp.z);
    plate.rotation.y = st.heading;
    g.add(plate);
    scene.add(g);
    g.visible = false;
    entrances.push({ st, g });
    // (solid: the two parapets, the end; the stairs themselves too: one goes down with E)
    const seg = (ua: number, va: number, ub: number, vb: number, top: number) => {
      const p = at(ua, va), q = at(ub, vb);
      collisions.addSegment(st.x + p.x, st.z + p.z, st.x + q.x, st.z + q.z, 0.08, y + top, 'prop');
    };
    for (const v of [-w + 0.08, w - 0.08]) seg(u0 + 0.08, v, u1 - 0.08, v, 2.6);
    for (const u of [u0 + 0.08, -1.5, -0.8, -0.1, 0.5, u1 - 0.6]) seg(u, -w + 0.08, u, w - 0.08, 2.6);
  }

  // --- Underground: what is solid --------------------------------------------------------------
  const { edge, wall, half, ceiling: H, train0, train1 } = METRO_BOX, TOP = 1000, Z = METRO.z, N = METRO_STATIONS.length;
  const start = METRO.x - METRO.step - METRO_SPARE, end = METRO.x + METRO_LENGTH + METRO_SPARE;
  for (const k of [-1, 1]) collisions.addBox(start, end, Math.min(Z + k * wall, Z + k * (wall + 1)), Math.max(Z + k * wall, Z + k * (wall + 1)), TOP, 'building');
  for (let i = -1; i < N; i++) collisions.addBox(i < 0 ? start : metroCellX(i) + half, i === N - 1 ? end : metroCellX(i + 1) - half, Z - edge, Z + edge, TOP, 'building');
  /** The screen doors of a track, all of them at once (they open together). */
  const doorRefs = {} as Record<MetroTrack, ColliderRef>;
  for (const track of [1, -1] as const) {
    const z0 = Math.min(Z + track * (edge - 0.05), Z + track * (edge + 0.06)), z1 = z0 + 0.11;
    doorRefs[track] = collisions.addBox(start, end, z0, z1, TOP, 'prop');
    for (let i = 0; i < N; i++) {
      const cx = metroCellX(i);
      let from = -half;
      for (const d of [...METRO_TRAIN.doors, half + METRO_TRAIN.door]) {
        collisions.addBox(cx + from, cx + d - METRO_TRAIN.door, z0, z1, TOP, 'prop');
        from = d + METRO_TRAIN.door;
      }
    }
  }
  for (let i = 0; i < N; i++) for (const f of METRO_FURNITURE) {
    const x = metroCellX(i) + f.x;
    collisions.addBox(x - f.hx, x + f.hx, Z + f.z - f.hz, Z + f.z + f.hz, METRO.y + f.h, 'prop');
  }

  /** The flaps of the gates, a row at each end of a platform: solid, but for whoever has paid. */
  const gateRefs = Array.from({ length: N }, (_, i) => ([-1, 1] as const).map((k) => {
    const x = metroCellX(i) + k * METRO_STAIRS.gates;
    return collisions.addBox(x - 0.06, x + 0.06, Z - edge, Z + edge, TOP, 'prop');
  }));

  // --- Underground: the models -----------------------------------------------------------------
  // (lit by their own lamps, day and night, whatever the weather)
  const roomMat = new THREE.MeshStandardMaterial({ color: 0x858585, vertexColors: true, roughness: 0.6, metalness: 0.02, fog: false });
  roomMat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += vColor.rgb * 0.42;');
  };
  const litMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false });
  const doors = METRO_TRAIN.doors, dw = METRO_TRAIN.door;

  type Set = { room: Buf; lit: Buf; pane: Buf };
  const newSet = (): Set => ({ room: new Buf(0, 0), lit: new Buf(0, 0), pane: new Buf(0, 0) });
  const box = (to: Buf, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, col: RGB, top = col) =>
    to.box((x0 + x1) / 2, y0, (z0 + z1) / 2, x1 - x0, y1 - y0, Math.abs(z1 - z0), 0, col, top);
  const meshes = (s: Set) => ([[s.room, roomMat], [s.lit, litMat], [s.pane, paneMat]] as const).map(([b, m]) => b.mesh(m)).filter((m): m is THREE.Mesh => m !== null);

  const cell = newSet(), accent = new Buf(0, 0), names = new Buf(0, 0), maps = new Buf(0, 0), boards = new Buf(0, 0), bans = new Buf(0, 0), fares = new Buf(0, 0);
  {
    const { room, lit, pane } = cell, L = METRO.step / 2;
    // the floor: tiles, the yellow line before the doors
    const nx = 26, nz = 5, tx = (2 * half) / nx, tz = (2 * (edge - 0.5)) / nz;
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) box(room, -half + i * tx, -half + (i + 1) * tx, -0.1, 0, -(edge - 0.5) + k * tz, -(edge - 0.5) + (k + 1) * tz, (i + k) % 2 ? C.floorA : C.floorB);
    for (const k of [-1, 1]) {
      box(room, -half, half, -0.1, 0.001, k * (edge - 0.5), k * (edge - 0.36), C.edge);
      box(room, -half, half, -0.1, 0, k * (edge - 0.36), k * edge, C.stone);
      box(room, -half, half, -1.1, -0.1, k * (edge - 0.3), k * edge, C.dark);
      // the track: its bed, sleepers, rails
      box(room, -L, L, -1.2, -1.1, k * edge, k * wall, C.bed);
      for (let x = -L + 1; x < L; x += 2.5) box(room, x - 0.13, x + 0.13, -1.1, -1.04, k * 5.1, k * 7.4, C.sleeper);
      for (const r of [5.53, 6.97]) box(room, -L, L, -1.04, -0.92, k * r - 0.04, k * r + 0.04, C.rail);
      // the wall across the track: tiles in the station, bare in the tunnel, its cables and lamps
      for (let i = 0; i < 26; i++) box(room, -half + i * 2, -half + i * 2 + 2, 0.5, H, k * wall, k * (wall + 0.2), i % 2 ? C.tileA : C.tileB);
      box(room, -half, half, -1.2, 0.5, k * wall, k * (wall + 0.2), C.low);
      box(accent, -half, half, 3.05, 3.3, k * (wall - 0.03), k * wall, LIT.white);
      for (const [a, b] of [[-L, -half], [half, L]]) {
        box(room, a, b, -1.2, H, k * wall, k * (wall + 0.2), C.tunnel);
        for (const y of [0.9, 1.15, 1.4]) box(room, a, b, y, y + 0.09, k * (wall - 0.1), k * wall, C.cable);
        box(room, a, b, -1.2, H, k * (edge - 0.1), k * edge, C.tunnel);
        box(room, a, b, -0.35, -0.25, k * edge, k * (edge + 0.1), C.cable);
        for (let x = Math.ceil(a / 8) * 8 + 2; x < b; x += 8) {
          box(lit, x - 0.6, x + 0.6, 2.55, 2.68, k * (wall - 0.09), k * wall, LIT.lamp);
          box(lit, x + 3.6, x + 4.4, 1.6, 1.72, k * edge, k * (edge + 0.06), LIT.cold);
        }
      }
    }
    // the ceiling, its beams and lamps
    box(room, -L, L, H, H + 0.2, -wall, wall, C.ceil);
    for (let x = -24; x <= 24; x += 6) box(room, x - 0.15, x + 0.15, H - 0.3, H, -wall, wall, C.beam);
    for (let x = -21; x <= 21; x += 6) for (const z of [-3.1, 0, 3.1]) box(lit, x - 1.4, x + 1.4, H - 0.07, H, z - 0.14, z + 0.14, LIT.lamp);
    // the ends of the platform: the wall, the stairs going up, their rails
    for (const k of [-1, 1]) {
      const X = (a: number) => k * a, bx = (to: Buf, a: number, b: number, y0: number, y1: number, z0: number, z1: number, col: RGB) => box(to, Math.min(X(a), X(b)), Math.max(X(a), X(b)), y0, y1, z0, z1, col);
      const S = METRO_STAIRS, steps = 14;
      for (const [z0, z1] of [[-edge, -S.half], [S.half, edge]]) {
        bx(room, half - 0.05, half + 0.2, 0, H, z0, z1, C.tileA);
        bx(room, half - 0.07, half - 0.05, 0, 0.5, z0, z1, C.low);
        bx(accent, half - 0.08, half - 0.05, 3.05, 3.3, z0, z1, LIT.white);
      }
      for (let i = 0; i < steps; i++) {
        const a = S.x0 + ((S.x1 - S.x0) * i) / steps, b = S.x0 + ((S.x1 - S.x0) * (i + 1)) / steps, y = ((i + 1) * 0.3);
        bx(room, a, b, 0, y, -S.half, S.half, i % 2 ? C.floorA : C.floorB);
        bx(room, a, a + 0.06, y - 0.05, y + 0.005, -S.half, S.half, C.edge);
      }
      bx(lit, half - 0.02, half, 3.2, H, -S.half, S.half, LIT.cold);
      for (const s of [-1, 1]) {
        bx(room, S.x0, S.x1, 0, 1.15, s * S.half, s * (S.half + 0.14), C.steel);
        bx(pane, S.x0 + 0.4, S.x1, 1.15, H, s * (S.half + 0.05), s * (S.half + 0.09), C.glass);
      }
      // (the way out, over the foot of the stairs)
      bx(room, S.x0 - 0.1, S.x0, 2.7, 3.2, -1.5, 1.5, C.blue);
      for (const [z0, z1, y0, y1] of [[-1.2, -1.02, 2.78, 3.12], [-1.02, -0.8, 2.94, 3.12], [-0.8, -0.58, 3.02, 3.12]]) bx(lit, S.x0 - 0.13, S.x0 - 0.1, y0, y1, z0, z1, LIT.go);
    }
    // the furniture
    for (const f of METRO_FURNITURE) {
      const x0 = f.x - f.hx, x1 = f.x + f.hx, z0 = f.z - f.hz, z1 = f.z + f.hz;
      if (f.kind === 'column') {
        box(room, x0, x1, 0, H, z0, z1, C.steel);
        box(room, x0 - 0.05, x1 + 0.05, 0, 0.3, z0 - 0.05, z1 + 0.05, C.low);
        box(accent, x0 - 0.02, x1 + 0.02, 2.2, 2.6, z0 - 0.02, z1 + 0.02, LIT.white);
      } else if (f.kind === 'bench') {
        box(room, x0, x1, 0.42, 0.5, z0, z1, C.wood);
        box(room, x0, x1, 0.55, 0.95, f.z - 0.05, f.z + 0.05, C.wood);
        for (const x of [x0 + 0.2, f.x, x1 - 0.2]) box(room, x - 0.04, x + 0.04, 0, 0.6, z0 + 0.08, z1 - 0.08, C.frame);
      } else if (f.kind === 'gate') {
        box(room, x0, x1, 0, 0.92, z0, z1, C.steel, C.frame);
        box(lit, x0 + 0.1, x0 + 0.4, 0.92, 0.94, z0 + 0.04, z1 - 0.04, LIT.go);
        box(lit, x1 - 0.4, x1 - 0.1, 0.92, 0.94, z0 + 0.04, z1 - 0.04, LIT.go);
      } else if (f.kind === 'machine') {
        // (a ticket machine and a drinks one, side by side)
        const face = f.x > 0 ? x0 : x1, k = f.x > 0 ? -1 : 1, lo = (a: number, b: number) => [Math.min(a, b), Math.max(a, b)] as const;
        const [a, b] = lo(face, face + k * 0.02);
        box(room, x0, x1, 0, f.h, z0, f.z - 0.03, C.blue);
        box(room, x0, x1, 0, f.h, f.z + 0.03, z1, C.red);
        box(lit, a, b, 1.15, 1.65, z0 + 0.15, f.z - 0.2, LIT.cold);
        box(room, a, b, 0.75, 0.95, z0 + 0.25, f.z - 0.3, C.dark);
        box(lit, a, b, 0.7, 1.8, f.z + 0.15, z1 - 0.15, LIT.cold);
        for (let i = 0; i < 12; i++) {
          const [c, d] = lo(face + k * 0.02, face + k * 0.05), z = f.z + 0.22 + (i % 4) * 0.17, y = 0.8 + Math.floor(i / 4) * 0.34;
          box(room, c, d, y, y + 0.22, z, z + 0.09, [C.red, C.green, C.edge, C.seat][(i * 5 + 1) % 4]);
        }
      } else if (f.kind === 'map') {
        box(room, x0, x1, 0.25, f.h, z0, z1, C.frame);
        for (const x of [x0 + 0.2, x1 - 0.2]) box(room, x - 0.05, x + 0.05, 0, 0.3, z0, z1, C.frame);
      }
    }
    // the screen doors: glass panels, their posts, the lit band over them
    for (const k of [-1, 1]) {
      const z0 = k * (edge - 0.03), z1 = k * (edge + 0.03);
      let from = -half;
      for (const d of [...doors, half + dw]) {
        const to = d - dw;
        box(pane, from, to, 0.1, 2.25, z0, z1, C.glass);
        box(room, from, to, 0, 0.1, k * (edge - 0.05), k * (edge + 0.05), C.frame);
        for (const x of [from + 0.04, to - 0.04]) box(room, x - 0.05, x + 0.05, 0, 2.25, k * (edge - 0.06), k * (edge + 0.06), C.steel);
        from = d + dw;
      }
      box(room, -half, half, 2.25, 2.55, k * (edge - 0.09), k * (edge + 0.09), C.frame);
      box(accent, -half, half, 2.36, 2.44, k * (edge - 0.1), k * (edge - 0.09), LIT.white);
    }
    // the signs: the name on the walls and over the platform; the next trains; the map
    const plane = (to: Buf, cx: number, y0: number, y1: number, cz: number, w: number, normal: 'x+' | 'x-' | 'z+' | 'z-') => {
      const s = w / 2;
      const [ax, az] = normal === 'z+' ? [1, 0] : normal === 'z-' ? [-1, 0] : normal === 'x+' ? [0, -1] : [0, 1];
      const hint: RGB = normal === 'z+' ? [0, 0, 1] : normal === 'z-' ? [0, 0, -1] : normal === 'x+' ? [1, 0, 0] : [-1, 0, 0];
      to.quad([cx - ax * s, y0, cz - az * s], [cx + ax * s, y0, cz + az * s], [cx + ax * s, y1, cz + az * s], [cx - ax * s, y1, cz - az * s], LIT.white, hint, [[0, 0], [1, 0], [1, 1], [0, 1]]);
    };
    for (const x of [-18, -6, 6, 18]) {
      plane(names, x, 1.7, 2.45, -wall + 0.04, 4.8, 'z+');
      plane(names, x, 1.7, 2.45, wall - 0.04, 4.8, 'z-');
    }
    for (const x of [-14.5, 14.5]) {
      box(room, x - 0.06, x + 0.06, 3.0, 3.62, -1.9, 1.9, C.dark);
      for (const z of [-1.5, 1.5]) box(room, x - 0.03, x + 0.03, 3.62, H, z - 0.03, z + 0.03, C.frame);
      plane(names, x + 0.07, 3.03, 3.59, 0, 3.6, 'x+');
      plane(names, x - 0.07, 3.03, 3.59, 0, 3.6, 'x-');
    }
    // (no hoverboards: on the ground at the foot of the stairs, and hung on each side of the name)
    for (const k of [-1, 1]) {
      const x = k * (METRO_STAIRS.gates + 1.75), s = 0.85;
      bans.quad([x + k * s, 0.012, -k * s], [x + k * s, 0.012, k * s], [x - k * s, 0.012, k * s], [x - k * s, 0.012, -k * s], LIT.white, [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]);
      for (const z of [-2.5, 2.5]) {
        box(room, k * 14.5 - 0.03, k * 14.5 + 0.03, 3.6, H, z - 0.03, z + 0.03, C.frame);
        plane(bans, k * 14.5 + 0.04, 2.8, 3.6, z, 0.8, 'x+');
        plane(bans, k * 14.5 - 0.04, 2.8, 3.6, z, 0.8, 'x-');
      }
    }
    for (const x of [-3, 3]) {
      box(room, x - 0.06, x + 0.06, 2.75, 3.65, -1.85, 1.85, C.dark);
      for (const z of [-1.5, 1.5]) box(room, x - 0.03, x + 0.03, 3.65, H, z - 0.03, z + 0.03, C.frame);
      plane(boards, x + 0.07, 2.78, 3.62, 0, 3.6, 'x+');
      plane(boards, x - 0.07, 2.78, 3.62, 0, 3.6, 'x-');
    }
    // (the price of a trip, over the gates; the glass that closes the row at its two ends)
    for (const k of [-1, 1]) {
      const x = k * METRO_STAIRS.gates;
      box(room, x - 0.05, x + 0.05, 2.62, 3.16, -1.62, 1.62, C.dark);
      for (const z of [-1.4, 1.4]) box(room, x - 0.03, x + 0.03, 3.16, H, z - 0.03, z + 0.03, C.frame);
      plane(fares, x + k * 0.06, 2.65, 3.13, 0, 2.88, k > 0 ? 'x+' : 'x-');
      for (const s of [-1, 1]) box(pane, x - 0.02, x + 0.02, 0.1, 1, s * 4.17, s * edge, C.glass);
    }
    plane(maps, 0, 0.42, 2.34, 0.13, 3.05, 'z+');
    plane(maps, 0, 0.42, 2.34, -0.13, 3.05, 'z-');
  }

  // the train, on the track of +z (turned half round for the other one)
  const train = newSet();
  const T = METRO_TRAIN.half, TH = 2.75;
  {
    const { room, lit, pane } = train, z0 = train0, z1 = train1;
    box(room, -T, T, -0.12, -0.02, z0, z1, C.stone, C.stone);
    box(room, -T + 0.6, T - 0.6, -0.85, -0.12, z0 + 0.15, z1 - 0.15, C.dark);
    box(room, -T, T, TH, TH + 0.18, z0, z1, C.steel);
    box(room, -T + 0.1, T - 0.1, TH - 0.12, TH, z0 + 0.08, z1 - 0.08, C.white);
    for (let x = -T + 1.5; x < T - 1; x += 3) box(lit, x - 1.1, x + 1.1, TH - 0.15, TH - 0.12, 6.1, 6.4, LIT.lamp);
    // (a wall with windows between two uprights)
    const side = (a: number, b: number, zz0: number, zz1: number) => {
      box(room, a, b, -0.02, 0.95, zz0, zz1, C.steel);
      box(room, a, b, 0.62, 0.8, zz0 - 0.012, zz1 + 0.012, C.seatB);
      box(room, a, b, 2.02, TH, zz0, zz1, C.steel);
      const n = Math.max(1, Math.round((b - a) / 2.1)), w = (b - a) / n;
      for (let i = 0; i <= n; i++) box(room, Math.max(a, a + i * w - 0.12), Math.min(b, a + i * w + 0.12), 0.95, 2.02, zz0, zz1, C.frame);
      box(pane, a, b, 0.95, 2.02, (zz0 + zz1) / 2 - 0.01, (zz0 + zz1) / 2 + 0.01, C.glass);
    };
    side(-T, T, z1 - 0.08, z1);
    let from = -T;
    for (const d of [...doors, T + dw]) {
      side(from, d - dw, z0, z0 + 0.08);
      if (d <= T) {
        box(room, d - dw, d + dw, 2.12, TH, z0, z0 + 0.08, C.steel);
        box(lit, d - 0.35, d + 0.35, 2.3, 2.4, z0 + 0.08, z0 + 0.1, LIT.warn);
        for (const s of [-1, 1]) box(room, d + s * (dw + 0.14) - 0.02, d + s * (dw + 0.14) + 0.02, 0, TH - 0.12, z0 + 0.2, z0 + 0.24, C.edge);
      }
      from = d + dw;
    }
    // the two ends: the cab's window, its lamps
    for (const k of [-1, 1]) {
      const [a, b] = [k * T, k * (T - 0.1)].sort((p, q) => p - q);
      box(room, a, b, -0.02, 1, z0, z1, C.seatB);
      box(room, a, b, 1, 2.1, z0 + 0.3, z1 - 0.3, C.dark);
      box(room, a, b, 1, 2.1, z0, z0 + 0.3, C.steel);
      box(room, a, b, 1, 2.1, z1 - 0.3, z1, C.steel);
      box(room, a, b, 2.1, TH, z0, z1, C.steel);
      const [c, d] = [k * T, k * (T + 0.03)].sort((p, q) => p - q);
      for (const z of [z0 + 0.45, z1 - 0.45]) box(lit, c, d, 0.35, 0.55, z - 0.2, z + 0.2, k > 0 ? LIT.white : C.red);
    }
    // the way from one car to the other
    for (const [a, b] of [[z0 + 0.08, z0 + 0.45], [z1 - 0.5, z1 - 0.08]]) box(room, -0.25, 0.25, 0, TH - 0.12, a, b, C.frame);
    box(room, -0.25, 0.25, 2.2, TH - 0.12, z0 + 0.45, z1 - 0.5, C.frame);
    // the seats along the far side, the bars to hold
    for (const [a, b] of [[-T + 0.6, -0.5], [0.5, T - 0.6]]) {
      const n = Math.floor((b - a) / 0.55);
      for (let i = 0; i < n; i++) {
        const x = a + ((b - a) * i) / n;
        box(room, x + 0.02, x + 0.51, 0.4, 0.5, z1 - 0.56, z1 - 0.1, i % 2 ? C.seat : C.seatB);
        box(room, x + 0.02, x + 0.51, 0.5, 1, z1 - 0.17, z1 - 0.1, i % 2 ? C.seat : C.seatB);
      }
      box(room, a, b, 0, 0.4, z1 - 0.42, z1 - 0.1, C.low);
      box(room, a, b, 2.03, 2.06, 5.62, 5.65, C.edge);
      for (let x = a + 1.2; x < b; x += 3.3) box(room, x - 0.02, x + 0.02, 0, TH - 0.12, z1 - 0.62, z1 - 0.58, C.edge);
    }
  }
  /** The leaves of the six doors of a side, one half of them (`k`: which way they slide), at `z` from the middle of the strip. */
  const leaves = (k: 1 | -1, z: number, glassy: boolean): Set => {
    const s = newSet();
    for (const d of doors) {
      const a = k > 0 ? d : d - dw, b = a + dw, t = 0.035;
      box(s.room, a, b, 0, glassy ? 0.12 : 0.95, z - t, z + t, glassy ? C.frame : C.steel);
      box(s.room, a, b, glassy ? 2.13 : 1.98, glassy ? 2.25 : 2.12, z - t, z + t, glassy ? C.frame : C.steel);
      for (const x of [a + 0.04, b - 0.04]) box(s.room, x - 0.04, x + 0.04, 0, glassy ? 2.25 : 2.12, z - t, z + t, glassy ? C.frame : C.steel);
      box(s.pane, a, b, glassy ? 0.12 : 0.95, glassy ? 2.13 : 1.98, z - 0.01, z + 0.01, C.glass);
      if (!glassy) box(s.room, a, b, 0.62, 0.8, z - t - 0.01, z + t + 0.01, C.seatB);
    }
    return s;
  };

  const under = new THREE.Group();
  under.name = 'metro';
  under.visible = false;
  scene.add(under);
  /** Copies of a model (the same geometry). */
  const copies = (list: THREE.Mesh[], n: number) => Array.from({ length: n }, () => {
    const g = new THREE.Group();
    for (const m of list) {
      const c = new THREE.Mesh(m.geometry, m.material);
      c.frustumCulled = true;
      g.add(c);
    }
    return g;
  });
  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = 768;
  boardCanvas.height = 180;
  const boardTex = new THREE.CanvasTexture(boardCanvas);
  boardTex.colorSpace = THREE.SRGBColorSpace;
  const boardMat = new THREE.MeshBasicMaterial({ map: boardTex, toneMapped: false, fog: false });
  let boardKey = '';
  const drawBoard = (at: number, clock: number) => {
    const waits = ([1, -1] as const).map((k) => Math.ceil(metroWait(k, clock)));
    const key = `${at}|${waits.join('|')}`;
    if (key === boardKey) return;
    boardKey = key;
    const g = boardCanvas.getContext('2d')!;
    g.fillStyle = '#05070d';
    g.fillRect(0, 0, 768, 180);
    ([1, -1] as const).forEach((k, i) => {
      const y = 62 + i * 84;
      g.fillStyle = '#fbbf24';
      g.textAlign = 'left';
      g.font = 'bold 52px sans-serif';
      g.fillText(`${k > 0 ? '①' : '②'} ${metroStation(at + k).name}`, 18, y, 560);
      g.textAlign = 'right';
      g.fillStyle = waits[i] === 0 ? '#4ade80' : '#fbbf24';
      g.fillText(waits[i] === 0 ? '●' : `${waits[i]} s`, 750, y, 160);
    });
    boardTex.needsUpdate = true;
  };

  const SLOTS = 3;
  const cellMeshes = meshes(cell);
  const textures = new Map<string, { name: THREE.Texture; map: THREE.Texture }>();
  const texturesOf = (st: MetroStation) => {
    let t = textures.get(st.id);
    if (!t) textures.set(st.id, (t = { name: nameTexture(st), map: mapTexture(st) }));
    return t;
  };
  const slide = (s: Set, n: number) => copies(meshes(s), n);
  const slots = copies(cellMeshes, SLOTS).map((g) => {
    const accentMat = new THREE.MeshBasicMaterial({ toneMapped: false, fog: false });
    const nameMat = new THREE.MeshBasicMaterial({ toneMapped: false, fog: false }), mapMat = new THREE.MeshBasicMaterial({ toneMapped: false, fog: false });
    g.add(accent.mesh(accentMat)!, names.mesh(nameMat)!, maps.mesh(mapMat)!, boards.mesh(boardMat)!, bans.mesh(banMat)!, fares.mesh(fareMat)!);
    under.add(g);
    return { g, accentMat, nameMat, mapMat, at: NaN };
  });
  const screenL = slide(leaves(-1, edge, true), SLOTS * 2), screenR = slide(leaves(1, edge, true), SLOTS * 2);
  const MAXT = 8;
  const bodies = copies(meshes(train), MAXT), carL = slide(leaves(-1, train0 + 0.02, false), MAXT), carR = slide(leaves(1, train0 + 0.02, false), MAXT);
  for (const g of [...screenL, ...screenR, ...bodies, ...carL, ...carR]) under.add(g);
  /** Puts a model of the +z side at x of the strip, on a track's side, its leaves slid by `dx`. */
  const place = (g: THREE.Group, x: number, track: MetroTrack, dx = 0) => {
    g.visible = true;
    g.rotation.y = track > 0 ? 0 : Math.PI;
    g.position.set(x + (track > 0 ? dx : -dx), METRO.y, Z);
  };

  // (the gates' flaps: two glass leaves a way, turned aside to let one through; red shut, green open)
  const WAYS = METRO_GATES.ways, LEAVES = SLOTS * 2 * WAYS.length * 2;
  const leafGeo = new THREE.BoxGeometry(METRO_GATES.half - 0.03, 0.72, 0.03);
  leafGeo.translate((METRO_GATES.half - 0.03) / 2, 0.56, 0);
  const flaps = new THREE.InstancedMesh(leafGeo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.62, toneMapped: false, fog: false }), LEAVES);
  flaps.name = 'metroGates';
  flaps.frustumCulled = false;
  under.add(flaps);
  const wayOpen = new Float32Array(2 * WAYS.length), RED = new THREE.Color(0xf87171), GREEN = new THREE.Color(0x4ade80), tint = new THREE.Color();
  const leafM = new THREE.Matrix4(), leafQ = new THREE.Quaternion(), leafP = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0);
  let gatesAt = NaN;
  const drawGates = (mid: number, x: number, z: number, clock: number, dt: number, gateOpen: boolean) => {
    if (mid !== gatesAt) wayOpen.fill(0);
    gatesAt = mid;
    // (who goes through: the people of the platform, and the rider once the trip is paid)
    const at = [1, -1].flatMap((t) => metroPeople(t as MetroTrack, mid, clock)).filter((p) => p.moving && Math.abs(metroGateSide(p.x)) < 1.5);
    const cx = metroCellX(mid);
    let n = 0;
    for (let c = mid - 1; c <= mid + 1; c++) for (const k of [-1, 1]) for (let w = 0; w < WAYS.length; w++) {
      const wz = Z + WAYS[w], i = (k > 0 ? WAYS.length : 0) + w;
      let o = 0;
      if (c === mid) {
        const near = (px: number, pz: number) => (px - cx) * k > 0 && Math.abs(pz - wz) < METRO_GATES.half + 0.1;
        const go = (gateOpen && near(x, z)) || at.some((p) => near(p.x, p.z));
        o = wayOpen[i] = Math.max(0, Math.min(1, wayOpen[i] + (go ? dt : -dt) * 4));
      }
      tint.lerpColors(RED, GREEN, o);
      for (const s of [-1, 1]) {
        // (hinged on its cabinet; open, it lies along it, towards the platform)
        const a = (s > 0 ? Math.PI / 2 : -Math.PI / 2), open = k > 0 ? Math.PI : 0;
        let d = open - a;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        leafP.set(metroCellX(c) + k * METRO_STAIRS.gates, METRO.y, wz + s * METRO_GATES.half);
        leafQ.setFromAxisAngle(UP, a + d * o);
        flaps.setMatrixAt(n, leafM.compose(leafP, leafQ, ONE));
        flaps.setColorAt(n++, tint);
      }
    }
    flaps.instanceMatrix.needsUpdate = true;
    if (flaps.instanceColor) flaps.instanceColor.needsUpdate = true;
  };

  const setDoors = (clock: number, x: number, gateOpen: boolean) => {
    const cell = ((metroCellAt(x) % N) + N) % N;
    gateRefs.forEach((row, i) => row.forEach((r) => { r.top = gateOpen && i === cell ? -1000 : TOP; }));
    for (const track of [1, -1] as const) doorRefs[track].top = metroDoorsPass(metroPhase(track, clock)) ? -1000 : TOP;
  };
  const update = (x: number, z: number, far: number, clock: number | null, dt = 0, gateOpen = false) => {
    for (const e of entrances) e.g.visible = clock === null && Math.hypot(e.st.x - x, e.st.z - z) < Math.min(far, 260);
    under.visible = clock !== null;
    if (clock === null) return;
    const mid = metroCellAt(x);
    let t = 0;
    for (const g of [...bodies, ...carL, ...carR]) g.visible = false;
    for (let c = mid - 1; c <= mid + 1; c++) {
      const k = ((c % SLOTS) + SLOTS) % SLOTS, s = slots[k];
      if (s.at !== c) {
        s.at = c;
        const st = metroStation(c), tex = texturesOf(st);
        s.g.position.set(metroCellX(c), METRO.y, Z);
        s.accentMat.color.setHex(METRO_COLOR[st.zone]);
        s.nameMat.map = tex.name;
        s.mapMat.map = tex.map;
        s.nameMat.needsUpdate = s.mapMat.needsUpdate = true;
      }
    }
    for (const track of [1, -1] as const) {
      const f = metroPhase(track, clock), open = f.doors * (dw - 0.06);
      for (let c = mid - 1; c <= mid + 1; c++) {
        const i = (((c % SLOTS) + SLOTS) % SLOTS) * 2 + (track > 0 ? 0 : 1);
        place(screenL[i], metroCellX(c), track, -open);
        place(screenR[i], metroCellX(c), track, open);
      }
      for (let c = mid - 2; c <= mid + 2 && t < MAXT; c++) {
        const tx = metroCellX(c) + track * f.p * METRO.step;
        if (Math.abs(tx - x) > SEEN) continue;
        place(bodies[t], tx, track);
        place(carL[t], tx, track, -open);
        place(carR[t], tx, track, open);
        t++;
      }
    }
    drawBoard(mid, clock);
    drawGates(mid, x, z, clock, dt, gateOpen);
  };
  return { update, setDoors };
}
