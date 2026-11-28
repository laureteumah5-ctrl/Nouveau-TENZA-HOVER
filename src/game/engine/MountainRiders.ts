// NPC hoverboarders on the Route du Mont Givré: they ride up and down the
// mountain road on its paved shoulder (beside the cars' lane), slow down in
// the hairpins and on the snow, get white with snow up high (and brown in the
// muddy patches lower down), and now and then stop at a wash station to clean
// their board. Simple instanced figures (a board, a crouched rider), only near
// the player.
import * as THREE from 'three';
import { NET_LINKS, linkPoint, linksFrom, nearestOnNet, type NetLink } from './OuterNet';
import { MT_HALF, MT_START, WASH_BAY_OFF, WASH_STATIONS, mtProject, mudAt, onMountain, roadSnowAt, type WashStation } from '../../data/mountain';
import { getGroundHeight } from '../../data/world';
import { bendSpeed } from './NpcSpeeds';
import { boardGeometries } from './PeopleModels';

/** How far right of the centre line they ride: on the paved shoulder, clear of the cars. */
export const RIDER_OFF = MT_HALF + 0.75;
const MAX = 8;
const DRAW = 320;

interface Rider {
  link: NetLink;
  along: number;
  speed: number;
  cruise: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  pitch: number;
  /** Jacket and board colours. */
  jacket: THREE.Color;
  led: THREE.Color;
  snow: number;
  dirt: number;
  appear: number;
  vanish: number;
  wash?: { st: WashStation; at: number; phase: 'in' | 'wash' | 'out'; k: number; t: number };
  washed: Set<string>;
  sway: number;
}

const JACKETS = [0xef4444, 0x2563eb, 0x16a34a, 0xf59e0b, 0x7c3aed, 0x0ea5e9, 0xf8fafc, 0x111827, 0xdb2777];
const LEDS = [0x22d3ee, 0xa855f7, 0x22c55e, 0xf97316, 0xef4444, 0x38bdf8];

/** Merges geometries keeping their per-vertex colours. */
function mergeColored(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const parts = list.map((g) => (g.index ? g.toNonIndexed() : g));
  const n = parts.reduce((a, g) => a + g.attributes.position.count, 0);
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const arr = new Float32Array(n * 3);
    let o = 0;
    for (const g of parts) {
      arr.set(g.attributes[name].array as Float32Array, o);
      o += g.attributes[name].array.length;
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, 3));
  }
  out.computeBoundingSphere();
  return out;
}

/** A crouched rider on a board (local: +z ahead, feet on the deck): the jacket (`coat`), the rest. */
function riderGeometry(coat: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const col = (g: THREE.BufferGeometry, hex: number) => {
    const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
  };
  // (white parts take the instance's colour: the jacket; the rest keeps its own)
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number, rx = 0) => {
    if ((hex === 0xffffff) !== coat) return;
    const g = new THREE.BoxGeometry(w, h, d);
    if (rx) g.rotateX(rx);
    g.translate(x, y, z);
    parts.push(col(g, hex));
  };
  const Y = 0.1;
  // legs (bent: knees forward), feet across the deck
  for (const s of [-1, 1]) {
    box(0.15, 0.46, 0.16, s * 0.13, Y + 0.28, s * 0.18 + 0.05, 0x1f2937, -0.25);
    box(0.16, 0.42, 0.17, s * 0.13, Y + 0.68, s * 0.18 - 0.02, 0x1f2937, 0.35);
    box(0.13, 0.09, 0.28, s * 0.13, Y + 0.05, s * 0.18 + 0.06, 0x0f172a);
  }
  // body leaning forward, arms out for the balance
  box(0.42, 0.56, 0.26, 0, Y + 1.18, 0.06, 0xffffff, 0.3);
  for (const s of [-1, 1]) box(0.12, 0.5, 0.12, s * 0.33, Y + 1.12, 0.12, 0xffffff, -0.6);
  // head and helmet, goggles
  box(0.22, 0.24, 0.22, 0, Y + 1.6, 0.2, 0xe8b896);
  box(0.27, 0.15, 0.28, 0, Y + 1.74, 0.19, 0x111827);
  box(0.24, 0.07, 0.04, 0, Y + 1.62, 0.32, 0x38bdf8);
  return mergeColored(parts);
}

export class MountainRiders {
  readonly group = new THREE.Group();
  private riders: Rider[] = [];
  private body: THREE.InstancedMesh;
  private coat: THREE.InstancedMesh;
  private deck: THREE.InstancedMesh;
  private led: THREE.InstancedMesh;
  private snowCap: THREE.InstancedMesh;
  private m = new THREE.Matrix4();
  private m2 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private sv = new THREE.Vector3();
  private c = new THREE.Color();
  /** Snow falling now (0 … 1). */
  snowFalling = 0;
  /** How many riders there are (tests, debug). */
  get count(): number {
    return this.riders.length;
  }

  constructor(scene: THREE.Scene, shadows: boolean) {
    this.group.name = 'mountain-riders';
    scene.add(this.group);
    const b = boardGeometries();
    const mk = (g: THREE.BufferGeometry, mat: THREE.Material, cast: boolean) => {
      const im = new THREE.InstancedMesh(g, mat, MAX);
      im.count = 0;
      im.frustumCulled = false;
      im.castShadow = cast && shadows;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(im);
      return im;
    };
    this.body = mk(riderGeometry(false), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }), true);
    this.coat = mk(riderGeometry(true), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }), true);
    this.deck = mk(b.deck, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.4 }), true);
    this.led = mk(b.led, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), false);
    this.snowCap = mk(new THREE.BoxGeometry(0.85, 1, 1.9).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0xf8fbff, roughness: 0.95 }), false);
    for (const im of [this.coat, this.deck, this.led]) im.setColorAt(0, new THREE.Color(0xffffff));
  }

  /** Wash stations' bays along the lane going up (found once). */
  private spots: Map<string, number> | null = null;
  private upLink(): NetLink | undefined {
    return NET_LINKS.find((l) => l.zone === 'mountain' && l.kind === 'lane' && l.len > 1000 && Math.hypot(l.pts[0].x - getStartX(), l.pts[0].z - getStartZ()) < 50);
  }
  private washSpots(): Map<string, number> {
    if (this.spots) return this.spots;
    const m = new Map<string, number>();
    const up = this.upLink();
    if (up) for (const w of WASH_STATIONS) {
      if (w.summit) continue;
      const h = nearestOnNet(w.x, w.z, { reach: 40, filter: (l) => l === up });
      if (h) m.set(w.id, h.along);
    }
    this.spots = m;
    return m;
  }
  /** Riders at a wash station's bay right now. */
  washBusy(): Set<string> {
    const out = new Set<string>();
    for (const r of this.riders) if (r.wash?.phase === 'wash') out.add(r.wash.st.id);
    return out;
  }

  private spawn(px: number, pz: number) {
    const lanes = NET_LINKS.filter((l) => l.zone === 'mountain' && l.kind === 'lane' && l.len > 1000);
    if (!lanes.length) return;
    const link = lanes[Math.floor(Math.random() * lanes.length)];
    const q = nearestOnNet(px, pz, { reach: 60, filter: (l) => l === link });
    if (!q) return;
    const along = Math.max(10, Math.min(link.len - 10, q.along + (Math.random() < 0.5 ? -1 : 1) * (90 + Math.random() * 110)));
    const p = linkPoint(link, along);
    if (this.riders.some((r) => Math.hypot(r.x - p.x, r.z - p.z) < 20)) return;
    const y = getGroundHeight(p.x, p.z);
    const cruise = 5 + Math.random() * 6;
    this.riders.push({
      link, along, speed: cruise * 0.8, cruise, x: p.x, y, z: p.z, heading: Math.atan2(p.dx, p.dz), pitch: 0,
      jacket: new THREE.Color(JACKETS[Math.floor(Math.random() * JACKETS.length)]),
      led: new THREE.Color(LEDS[Math.floor(Math.random() * LEDS.length)]),
      snow: roadSnowAt(y) * Math.random() * 0.8, dirt: Math.random() * 0.3, appear: 0, vanish: 0, washed: new Set(), sway: Math.random() * 6,
    });
  }

  update(dt: number, time: number, player: { x: number; z: number }, enabled: boolean) {
    const near = enabled && onMountain(player.x, player.z, 250);
    if (near && this.riders.length < MAX && Math.random() < dt * (this.riders.length < 3 ? 2 : 0.5)) this.spawn(player.x, player.z);
    for (const r of this.riders) {
      if (r.appear < 1) r.appear = Math.min(1, r.appear + dt * 1.5);
      if (Math.hypot(r.x - player.x, r.z - player.z) > DRAW || !near) r.vanish = Math.max(r.vanish, 0.01);
      if (r.vanish > 0) {
        r.vanish += dt * 1.5;
        continue;
      }
      this.ride(r, dt);
      // snow from the sky and from the snowy road, mud lower down; the snow melts slowly below the snow line
      const snowRoad = roadSnowAt(r.y);
      const h = mtProject(r.x, r.z, 20);
      r.snow = Math.min(1, r.snow + dt * (this.snowFalling / 140 + snowRoad * 0.006));
      if (snowRoad < 0.1 && this.snowFalling < 0.05) r.snow = Math.max(0, r.snow - dt / 300);
      if (h) r.dirt = Math.min(1, r.dirt + dt * mudAt(h.s) * 0.02 * Math.min(1, r.speed / 6));
    }
    this.riders = this.riders.filter((r) => r.vanish < 1);
    this.render(time);
  }

  private ride(r: Rider, dt: number) {
    const W = r.wash;
    let target = r.cruise * (1 - 0.3 * roadSnowAt(r.y));
    // the bends ahead (the hairpins): what a rider leans into
    const a = linkPoint(r.link, r.along);
    let h0 = Math.atan2(a.dx, a.dz);
    for (let d = 6; d <= 36; d += 6) {
      if (r.along + d >= r.link.len) break;
      const b = linkPoint(r.link, r.along + d);
      const h1 = Math.atan2(b.dx, b.dz);
      let dh = Math.abs(h1 - h0);
      if (dh > Math.PI) dh = Math.PI * 2 - dh;
      h0 = h1;
      if (dh > 1e-3) target = Math.min(target, bendSpeed(6 / dh, 1.2) + (d - 6) * 0.2);
    }
    if (W) {
      const toBay = W.at - r.along;
      if (W.phase === 'in') {
        target = Math.max(0, Math.min(target, 0.8 + toBay * 0.35));
        W.k = Math.max(W.k, Math.min(1, 1 - (toBay - 1) / 25));
        if (toBay < 0.4 && r.speed < 0.5) {
          W.phase = 'wash';
          W.t = 6 + Math.random() * 5;
        }
      } else if (W.phase === 'wash') {
        target = 0;
        r.speed = 0;
        W.t -= dt;
        r.snow = Math.max(0, r.snow - dt * 0.2);
        r.dirt = Math.max(0, r.dirt - dt * 0.2);
        if (W.t <= 0) W.phase = 'out';
      } else {
        W.k = Math.max(0, W.k - (Math.max(1, r.speed) * dt) / 20);
        if (W.k <= 0) r.wash = undefined;
      }
    } else {
      // now and then, a snowy or muddy board stops at the next wash station on the way up
      for (const [id, at] of this.washSpots()) {
        if (r.washed.has(id) || at - r.along < 30 || at - r.along > 45) continue;
        r.washed.add(id);
        if (r.link === this.upLink() && Math.random() < 0.2 + 0.7 * Math.max(r.snow, r.dirt)) {
          r.wash = { st: WASH_STATIONS.find((w) => w.id === id)!, at, phase: 'in', k: 0, t: 0 };
        }
      }
    }
    r.speed += (target - r.speed) * Math.min(1, dt * (target < r.speed ? 2.5 : 0.8));
    r.along += Math.max(0, r.speed) * dt;
    while (r.along >= r.link.len) {
      const outs = linksFrom(r.link.to).filter((l) => l.zone === 'mountain');
      if (!outs.length) {
        r.vanish = 0.01;
        r.along = r.link.len;
        break;
      }
      r.along -= r.link.len;
      r.link = outs[0];
      r.washed.clear();
    }
    const p = linkPoint(r.link, r.along);
    const rx = -p.dz, rz = p.dx;
    // on the shoulder (the bulb at the top: on its lane), or moved over into a lay-by
    const k = W ? W.k * W.k * (3 - 2 * W.k) : 0;
    const off = (r.link.kind === 'lane' ? RIDER_OFF - MT_HALF / 2 : 0) + (W ? (WASH_BAY_OFF - RIDER_OFF + 0.8) * k : 0);
    r.x = p.x + rx * off;
    r.z = p.z + rz * off;
    r.heading = Math.atan2(p.dx, p.dz);
    const y = getGroundHeight(r.x, r.z);
    r.pitch = Math.atan2(getGroundHeight(r.x + p.dx * 1.5, r.z + p.dz * 1.5) - getGroundHeight(r.x - p.dx * 1.5, r.z - p.dz * 1.5), 3);
    r.y = y;
  }

  private render(time: number) {
    let n = 0;
    for (const r of this.riders) {
      if (n >= MAX) break;
      const s = Math.max(0.001, (r.appear < 1 ? r.appear : 1) * (1 - Math.min(1, r.vanish)));
      const hover = 0.28 + Math.sin(time * 3 + r.sway) * 0.03;
      this.e.set(-r.pitch, r.heading, Math.sin(time * 1.3 + r.sway) * 0.05, 'YXZ');
      this.q.setFromEuler(this.e);
      this.m.compose(this.v.set(r.x, r.y + hover, r.z), this.q, this.sv.set(s, s, s));
      this.deck.setMatrixAt(n, this.m);
      // (the board's colour: darker with the mud)
      this.c.setRGB(0.9, 0.92, 0.95).lerp(this.c2.setRGB(0.32, 0.24, 0.16), r.dirt * 0.8);
      this.deck.setColorAt(n, this.c);
      this.led.setMatrixAt(n, this.m);
      this.led.setColorAt(n, r.led);
      this.body.setMatrixAt(n, this.m);
      this.coat.setMatrixAt(n, this.m);
      this.coat.setColorAt(n, this.c.copy(r.jacket).lerp(this.c2.setRGB(0.95, 0.97, 1), r.snow * 0.35));
      // snow on the deck, in front of and behind the feet
      this.m2.compose(this.v.set(0, 0.07, 0), _qi, this.sv.set(1, 0.01 + 0.07 * r.snow, 1));
      this.m.multiply(this.m2);
      if (r.snow < 0.08) this.m.makeScale(0, 0, 0);
      this.snowCap.setMatrixAt(n, this.m);
      n++;
    }
    for (const im of [this.body, this.coat, this.deck, this.led, this.snowCap]) {
      im.count = n;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  }
  private c2 = new THREE.Color();
}
const _qi = new THREE.Quaternion();
// (where the mountain road starts: the up lane begins there)
const getStartX = () => MT_START.x;
const getStartZ = () => MT_START.z;
