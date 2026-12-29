// The road signs (world/roadSigns.ts): letters big enough to be read from
// afar, and plates that stand in nobody's way — no post nor panel on a road,
// none through another sign or hiding it (npm test).
import '../ai/lab/headless';
import { strict as assert } from 'node:assert';
import * as THREE from 'three';
import { ACCESS_ROAD, EXIT_ROAD, HW_FENCE, HW_LENGTH, HW_RAIL, HW_START, OVERPASSES, hwFenceAt, hwFrame, hwHeight, hwPoint, hwProject, onOuterRoad, roadsAt } from '../src/data/highway';
import { CITY_HALF, ROAD_HALF } from '../src/data/world';
import { ERABLES, ER_BOUNDS, ER_JUNCTIONS, erWorld, insideErables, onStreet } from '../src/data/erables';
import { MT_EDGE, MT_HAIRPINS, MT_LENGTH, MT_RAIL, mountainTerrain, mtFrame, mtProject } from '../src/data/mountain';
import { RES, RES_JUNCTIONS, insideResidential, onResStreet } from '../src/data/residential';
import { RADARS } from '../src/data/radars';
import { CollisionWorld } from '../src/game/engine/CollisionSystem';
import { CAP, PLATE_STEP, READ_PER_M, ROAD_SIGNS, SPEED_DIGITS, SPEED_SIGN, STOP_CITY, STOP_DISTRICT, STOP_LETTERS, fitSignText, guessWidth, layoutSign, signMargin, signReach, type SignKind } from '../src/game/world/roadSigns';
import { SIGNS, buildHighway } from '../src/game/world/HighwayBuilder';
import { buildMountain } from '../src/game/world/MountainBuilder';
import { buildErables } from '../src/game/world/ErablesBuilder';
import { buildResidential } from '../src/game/world/ResidentialBuilder';
import { speedSignSpots } from '../src/game/world/SpeedSignBuilder';
import { stopApproaches } from '../src/game/world/signals';

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
};

console.log('Panneaux de route');

/** A sign as built: its plate's centre, the way it faces, its size, its posts (world). */
interface Built { x: number; y: number; z: number; ry: number; w: number; h: number; kind: SignKind | null; title: string; subtitle: string; posts: [number, number][] }
const signsOf = (g: THREE.Object3D): Built[] => {
  const out: Built[] = [], p = new THREE.Vector3(), q = new THREE.Quaternion(), e = new THREE.Euler();
  g.updateMatrixWorld(true);
  g.traverse((o) => {
    if (o.name !== 'road-sign') return;
    o.getWorldPosition(p);
    e.setFromQuaternion(o.getWorldQuaternion(q), 'YXZ');
    const u = o.userData as { kind: SignKind; title: string; subtitle: string; posts: [number, number][] };
    out.push({ x: p.x, y: p.y, z: p.z, ry: e.y, w: u.kind.w, h: u.kind.h, ...u });
  });
  return out;
};
/** A point of a plate, `u` along it (−0.5 … 0.5), `v` up it. */
const on = (s: Built, u: number, v = 0) => ({ x: s.x + Math.cos(s.ry) * u * s.w, y: s.y + v * s.h, z: s.z - Math.sin(s.ry) * u * s.w });
const label = (s: Built) => `${s.title} (${s.x.toFixed(0)}, ${s.z.toFixed(0)})`;

const world = new CollisionWorld();
const highway = buildHighway(new THREE.Scene(), world, { shadows: false, detail: 0.05 });
for (let i = 0, was = -1; i < 400 && highway.built() !== was; i++) {
  was = highway.built();
  highway.update(0, 0, 1e6);
}
const hwSigns = signsOf(highway.group);
/** The round signs as plates facing their traffic. */
const round: Built[] = speedSignSpots().map((p) => ({
  x: p.x, y: p.y + SPEED_SIGN.y * p.scale, z: p.z, ry: p.face, w: 2 * SPEED_SIGN.r * p.scale, h: 2 * SPEED_SIGN.r * p.scale, kind: null, title: String(p.kmh), subtitle: '', posts: [[p.x, p.z]],
}));

test('lettres : elles remplissent leur panneau, sans jamais en déborder', () => {
  for (const s of hwSigns) {
    const k = s.kind!, l = layoutSign(s.title, s.subtitle, k.tw, k.th, guessWidth), m = signMargin(k.th);
    const parts = [l.title, ...(l.sub ? [l.sub] : [])];
    let bottom = m - 1;
    for (const f of parts) for (let i = 0; i < f.lines.length; i++) {
      assert.ok(f.base[i] - CAP * f.px >= bottom - 1 && f.base[i] <= k.th - m, `${label(s)}: line ${f.lines[i]}`);
      bottom = f.base[i];
      // (drawn at most 14 % narrower than the letters are)
      assert.ok(guessWidth(f.lines[i]) * f.px * 0.86 <= k.tw - 2 * m, `${label(s)}: ${f.lines[i]} too wide`);
    }
    // the lines of letters take most of the plate's height (it was 42 % of it), unless the title already fills its width
    const share = parts.reduce((a, f) => a + f.px * f.lines.length, 0) / k.th;
    const full = l.title.lines.some((t) => guessWidth(t) * l.title.px * 0.86 > (k.tw - 2 * m) * 0.9);
    assert.ok(share > 0.62 || (full && share > 0.45), `${label(s)}: ${(share * 100).toFixed(0)} %`);
    // the same words, whatever the cut
    assert.equal(l.title.lines.join(' ').replace(/[ ·]+/g, ' '), s.title.replace(/[ ·]+/g, ' '));
  }
  // never cut between a number and its unit, nor after an arrow
  for (const t of ['LES ÉRABLES  13,1 km', 'AIRE DES CHÊNES  500 m', '↗ CENTRE-VILLE', 'Sommet 55 km · 1 950 m · 70 km/h']) {
    for (const l of fitSignText(t, 100, 200, guessWidth).lines) assert.ok(!/^(km|m|kW)\b/.test(l) && !/[↗·]$/.test(l), `${t} → ${l}`);
  }
});

test('à distance : chaque sorte de panneau se lit bien avant d’y arriver', () => {
  const far = (kind: SignKind, m: number) => {
    const l = hwSigns.filter((s) => s.kind === kind);
    assert.ok(l.length > 0);
    for (const s of l) {
      const r = signReach(kind, s.title, s.subtitle);
      assert.ok(r.readTitle > m && (!s.subtitle || r.readSub > m * 0.6), `${label(s)}: ${r.readTitle.toFixed(0)} m, ${r.readSub.toFixed(0)} m`);
    }
  };
  far(ROAD_SIGNS.gantry, 220); // (it was 125 m)
  far(ROAD_SIGNS.panel, 150); // (82 m)
  far(ROAD_SIGNS.overpass, 230); // (48 m)
  far(ROAD_SIGNS.tunnel, 270); // (nothing: it was inside the concrete)
  far(ROAD_SIGNS.kmPost, 60); // (22 m)
  far(ROAD_SIGNS.rest, 100);
  for (const [k, a, b, m] of [
    [ROAD_SIGNS.mtStart, 'Route du Mont Givré', 'Sommet 55 km · 1 950 m · 70 km/h', 130], [ROAD_SIGNS.mtSnow, 'Chaussée enneigée', 'Adhérence réduite · prudence', 100],
    [ROAD_SIGNS.mtKm, 'km 10', 'Sommet 45 km · 356 m', 100], [ROAD_SIGNS.mtHairpin, 'Lacet 12', '1412 m · 40 km/h', 80],
    [ROAD_SIGNS.arch, 'QUARTIER DES CÈDRES', 'bienvenue · boulevard 50 · rues 40', 200], [ROAD_SIGNS.arch, 'LES ÉRABLES', 'bienvenue · zone 30', 200],
    [ROAD_SIGNS.plate, 'Boulevard des Cèdres', '', 60], [ROAD_SIGNS.plate, 'Rue des Érables', '', 60], [ROAD_SIGNS.deadEnd, 'Impasse des Pinsons', 'voie sans issue', 60],
  ] as [SignKind, string, string, number][]) assert.ok(signReach(k, a, b).readTitle > m, `${a}: ${signReach(k, a, b).readTitle.toFixed(0)} m`);
  // round signs and STOP: their figures on a 256 px face
  const digits = (scale: number, px: number) => ((px * CAP) / 256) * 2 * SPEED_SIGN.r * scale * READ_PER_M;
  assert.ok(digits(2, SPEED_DIGITS.three) > 240 && digits(1.3, SPEED_DIGITS.two) > 200 && digits(1.1, SPEED_DIGITS.two) > 170);
  const stop = (r: number) => ((STOP_LETTERS * CAP) / 256) * 2 * r * READ_PER_M;
  assert.ok(stop(STOP_CITY.r) > 125 && stop(STOP_DISTRICT.r) > 90, `${stop(STOP_CITY.r)}, ${stop(STOP_DISTRICT.r)}`);
  // textures: light enough for a phone
  for (const k of Object.values(ROAD_SIGNS) as SignKind[]) {
    assert.ok(k.tw <= 832 && k.tw * k.th <= 832 * 260, 'texture size');
    assert.ok(Math.abs(k.tw / k.th / (k.w / k.h) - 1) < 0.03, 'letters neither stretched nor flattened');
  }
});

test('autoroute : ni poteau ni panneau sur une chaussée ; ceux du dessus laissent passer', () => {
  assert.ok(hwSigns.filter((s) => s.kind === ROAD_SIGNS.gantry || s.kind === ROAD_SIGNS.panel).length >= SIGNS.length + 18, `${hwSigns.length} signs`);
  assert.equal(hwSigns.filter((s) => s.kind === ROAD_SIGNS.overpass).length, OVERPASSES.length * 2);
  for (const s of hwSigns) {
    for (const [x, z] of s.posts) assert.ok(!onOuterRoad(x, z) && !roadsAt(x, z, [], 0.3).length, `${label(s)}: a post on a road`);
    const ground = s.y - s.kind!.up, bottom = s.y - s.h / 2 - ground;
    if (s.kind === ROAD_SIGNS.gantry) assert.ok(bottom > 6, `${label(s)}: ${bottom.toFixed(1)} m above the road`);
    else if (s.kind !== ROAD_SIGNS.overpass && s.kind !== ROAD_SIGNS.tunnel && s.kind !== ROAD_SIGNS.rest) {
      for (let u = -0.5; u <= 0.5; u += 0.05) {
        const p = on(s, u);
        assert.ok(!onOuterRoad(p.x, p.z), `${label(s)}: over a road`);
      }
    }
    if (s.kind === ROAD_SIGNS.overpass || s.kind === ROAD_SIGNS.tunnel) {
      const h = hwProject(s.x, s.z, false)!;
      assert.ok(s.y - s.h / 2 - hwHeight(h.s) > 6, `${label(s)}: too low`);
    }
  }
  // the gantries' own posts, and the panels between the guard rail and the fence
  for (const g of SIGNS) {
    if (g.gantry) {
      for (const off of [0.2, 16.6]) {
        const p = hwPoint(g.s, g.side * off);
        assert.ok(!onOuterRoad(p.x, p.z), `${g.title}: a gantry's post on a road`);
      }
    } else {
      const s = hwSigns.find((q) => q.title === g.title && q.subtitle === g.subtitle && Math.hypot(q.x - hwPoint(g.s, g.side * 19).x, q.z - hwPoint(g.s, g.side * 19).z) < 3)!;
      const offs = [-0.5, 0.5].map((u) => Math.abs(hwProject(on(s, u).x, on(s, u).z, true)!.off));
      assert.ok(Math.min(...offs) > HW_RAIL && Math.max(...offs) < Math.max(HW_FENCE, hwFenceAt(g.s, g.side)), `${label(s)}: ${offs}`);
    }
  }
  // the round signs: beside the lanes (the ones on the central reservation too)
  for (const s of round) for (const u of [-0.5, 0.5]) {
    const p = on(s, u);
    const h = hwProject(p.x, p.z, false);
    if (h && Math.abs(h.off) < 3 && h.d < 3) assert.ok(Math.abs(h.off) < 2.2, `${label(s)}: over a lane`);
    else if (Math.max(Math.abs(p.x), Math.abs(p.z)) > CITY_HALF + ROAD_HALF + 1) assert.ok(insideErables(p.x, p.z) ? !onStreet(p.x - ERABLES.x, p.z - ERABLES.z) : insideResidential(p.x, p.z) ? !onResStreet(p.x - RES.x, p.z - RES.z) : !onOuterRoad(p.x, p.z), `${label(s)}: over a road`);
  }
});

test('autoroute : aucun panneau n’en touche ni n’en cache un autre', () => {
  const all = [...hwSigns, ...round.filter((s) => hwProject(s.x, s.z, false))];
  // (each one's volume: its plate, 20 cm thick)
  for (const a of all) for (const b of all) {
    if (a === b || Math.hypot(a.x - b.x, a.z - b.z) > (a.w + b.w) / 2 + 1) continue;
    for (let u = -0.5; u <= 0.5; u += 0.05) for (let v = -0.5; v <= 0.5; v += 0.1) {
      const p = on(a, u, v), dx = p.x - b.x, dz = p.z - b.z;
      const along = dx * Math.cos(b.ry) - dz * Math.sin(b.ry), off = dx * Math.sin(b.ry) + dz * Math.cos(b.ry);
      const r = b.kind ? Math.abs(along) < b.w / 2 && Math.abs(p.y - b.y) < b.h / 2 : Math.hypot(along, p.y - b.y) < b.w / 2;
      const mine = a.kind || Math.hypot(u, v) < 0.5;
      assert.ok(!(r && mine && Math.abs(off) < 0.1), `${label(a)} through ${label(b)}`);
    }
  }
  for (const r of RADARS) for (const s of hwSigns) {
    const dx = r.x - s.x, dz = r.z - s.z;
    assert.ok(Math.abs(dx * Math.sin(s.ry) + dz * Math.cos(s.ry)) > 1 || Math.abs(dx * Math.cos(s.ry) - dz * Math.sin(s.ry)) > s.w / 2 + 0.4 || s.y - s.h / 2 - r.y > 3.4, `${label(s)} at a radar`);
  }
  // Seen from the right lane, 60 m before: the whole plate, no other sign nor bridge in front of it
  const blocks = [...all];
  for (const g of SIGNS) {
    const f = hwFrame(g.s), d = 60, s0 = g.s - g.side * d, e = hwPoint(s0, g.side * 8.7), eye = { x: e.x, y: hwHeight(s0) + 1.7, z: e.z };
    const s = hwSigns.filter((q) => q.title === g.title && Math.hypot(q.x - f.x, q.z - f.z) < 25)[0];
    for (const u of [-0.45, 0, 0.45]) for (const v of [-0.4, 0.4]) {
      const p = on(s, u, v);
      for (const b of blocks) {
        if (b === s) continue;
        const nx = Math.sin(b.ry), nz = Math.cos(b.ry), da = (eye.x - b.x) * nx + (eye.z - b.z) * nz, db = (p.x - b.x) * nx + (p.z - b.z) * nz;
        if (da * db >= 0) continue;
        const t = da / (da - db), x = eye.x + (p.x - eye.x) * t, y = eye.y + (p.y - eye.y) * t, z = eye.z + (p.z - eye.z) * t;
        assert.ok(Math.abs((x - b.x) * nz - (z - b.z) * nx) > b.w / 2 || Math.abs(y - b.y) > b.h / 2, `${label(s)} hidden by ${label(b)}`);
      }
      for (const o of OVERPASSES) if ((o.s - s0) * g.side > 0 && (g.s - o.s) * g.side > 0) assert.ok((((o.s - s0) * g.side) / d) * (p.y - eye.y) + eye.y < hwHeight(o.s) + o.clearance, `${label(s)} behind a bridge`);
    }
  }
  // two signs of the same side leave each other room
  for (const a of SIGNS) for (const b of SIGNS) assert.ok(a === b || a.side !== b.side || Math.abs(a.s - b.s) >= 60, `${a.title} / ${b.title}`);
  assert.ok(SIGNS.every((g) => g.s > HW_START && g.s < HW_LENGTH));
  assert.ok(ACCESS_ROAD.pts.length > 0 && EXIT_ROAD.pts.length > 0);
});

test('ville : les STOP sont sur les trottoirs, plus haut que les passants', () => {
  for (const ap of stopApproaches().filter((a) => !a.ramp)) {
    assert.ok(ROAD_HALF + 1.2 - STOP_CITY.r > ROAD_HALF, `${ap.ix}, ${ap.iz}`);
  }
  assert.ok(STOP_CITY.y - STOP_CITY.r > 1.85 && STOP_CITY.y + STOP_CITY.r > STOP_CITY.pole, 'the plate hides the top of its pole');
  assert.ok(SPEED_SIGN.y - SPEED_SIGN.r > 2 && STOP_DISTRICT.y - STOP_DISTRICT.r > 1.8);
});

test('montagne : panneaux derrière la glissière, hors de terre, jamais l’un sur l’autre', () => {
  const mt = buildMountain(new THREE.Scene(), world, { shadows: false, detail: 0.1 });
  const found = new Map<string, Built>();
  for (let s = 0; s <= MT_LENGTH; s += 150) {
    const f = mtFrame(s);
    for (let i = 0; i < 3; i++) mt.update(f.x, f.z, 100);
    for (const b of signsOf(mt.group)) found.set(label(b), b);
  }
  const l = [...found.values()];
  assert.ok(l.length >= MT_HAIRPINS.length + 10 + 2, `${l.length} signs`);
  for (const s of l) {
    for (const u of [-0.5, 0, 0.5]) {
      const p = on(s, u), h = mtProject(p.x, p.z)!;
      assert.ok(Math.abs(h.d) > MT_RAIL && Math.abs(h.d) > MT_EDGE, `${label(s)}: ${h.d.toFixed(1)} m from the middle`);
      assert.ok(mountainTerrain(p.x, p.z) < s.y - s.h / 2 - 1, `${label(s)}: in the ground`);
    }
    for (const b of l) assert.ok(b === s || Math.hypot(b.x - s.x, b.z - s.z) > 20, `${label(s)} / ${label(b)}`);
  }
});

// (it waits for the player's models, which are not there in Node)
const er = buildErables(new THREE.Scene(), world, { shadows: false, detail: 0.3 });
await new Promise((r) => setTimeout(r, 200));
test('quartiers : l’arche et son nom hors de la pierre, les plaques de rue et les STOP hors des chaussées', () => {
  const boards = (g: THREE.Object3D, kinds: SignKind[]) => {
    const out: { x: number; y: number; z: number; ry: number; w: number; h: number }[] = [], p = new THREE.Vector3(), q = new THREE.Quaternion(), e = new THREE.Euler();
    g.updateMatrixWorld(true);
    g.traverse((o) => {
      const geo = (o as THREE.Mesh).geometry;
      if (!(geo instanceof THREE.PlaneGeometry) || !kinds.some((k) => k.w === geo.parameters.width && k.h === geo.parameters.height)) return;
      o.getWorldPosition(p);
      e.setFromQuaternion(o.getWorldQuaternion(q), 'YXZ');
      out.push({ x: p.x, y: p.y, z: p.z, ry: e.y, w: geo.parameters.width, h: geo.parameters.height });
    });
    return out;
  };
  const gate = erWorld(0, ER_BOUNDS.z0);
  for (let i = 0; i < 4; i++) er.update(gate.x, gate.z, 400, 0);
  const erArch = boards(er.group, [ROAD_SIGNS.arch]);
  assert.equal(erArch.length, 2);
  for (const a of erArch) assert.ok(Math.abs(a.z - gate.z) > 0.46, 'the name is inside the stone');
  const erPlates = boards(er.group, [ROAD_SIGNS.plate, ROAD_SIGNS.deadEnd]);
  assert.ok(erPlates.length >= ER_JUNCTIONS.filter((j) => j.kind === 'cross').length, `${erPlates.length} faces`);
  const res = buildResidential(new THREE.Scene(), world, { shadows: false, detail: 0.3 });
  const resArch = boards(res.group, [ROAD_SIGNS.arch]);
  assert.equal(resArch.length, 2);
  for (const a of resArch) assert.ok(Math.abs(a.z - RES.z) > 0.46);
  let plates = 0;
  const check = (b: { x: number; z: number; ry: number; w: number }, street: (x: number, z: number) => boolean, what: string) => {
    for (const u of [-0.5, 0, 0.5]) assert.ok(!street(b.x + Math.cos(b.ry) * u * b.w, b.z - Math.sin(b.ry) * u * b.w), `${what} at ${b.x.toFixed(1)}, ${b.z.toFixed(1)} over a street`);
  };
  for (const b of erPlates) check(b, (x, z) => onStreet(x - ERABLES.x, z - ERABLES.z), 'Les Érables: a plate');
  for (const j of RES_JUNCTIONS.filter((q) => q.kind === 'cross')) {
    for (let i = 0; i < 3; i++) res.update(RES.x + j.x, RES.z + j.z, 60, 0);
    for (const b of boards(res.group, [ROAD_SIGNS.plate])) {
      plates++;
      check(b, (x, z) => onResStreet(x - RES.x, z - RES.z), 'Cèdres: a plate');
    }
  }
  assert.ok(plates > 20 && PLATE_STEP > ROAD_SIGNS.plate.h);
});

console.log(`\n${passed} tests passed`);
