// The workbench of the « Personnaliser » menu: the player's own board in 3D on
// its stand, turned with a drag, zoomed with the wheel or two fingers; the
// object chosen, shown where it is aimed (green: it fits, red: it does not);
// the 3 s of the screwing and the shorter unscrewing. Its own small renderer
// (as the TENZA app's BoardViewer), freed when the menu closes. The rules are
// in data/boardGear, the objects in engine/BoardGear; the menu (React) only
// gets events.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { HoverboardCustomization } from '../../types';
import { BoardMesh, boardLook } from '../../game/engine/BoardMesh';
import { SCREW_Y, boardSurface, driverGeometry, gearClock, gearMaterial, gearMatrix, gearObject, gearPieces, screwGeometry, type MeshSurface } from '../../game/engine/BoardGear';
import { BoardSensors, sensorSpots } from '../../game/engine/BoardSensors';
import { deckMeshes } from '../../game/engine/DeckSpot';
import {
  GEAR, SCREW_TIME, SOLES, TURNS, UNSCREW_TIME, aimGear, deckLow, decodeGear, encodeGear, gearFrame, gearModel, nearFit, onEdge, screwAt, screwRise, stanceOf, unscrewAt,
  type AimHit, type GearBox, type GearFit, type GearId, type PlacedGear, type ScrewStep,
} from '../../data/boardGear';
import { CAMERAS } from '../../ai/sensors';
import { audioEngine } from '../../utils/audio';
import { getGlowTexture } from '../../game/world/textures';

export interface WorkbenchEvents {
  /** The object aimed moved (or its answer changed). */
  onAim: (g: PlacedGear, fit: GearFit) => void;
  /** A short animation ended. */
  onDone: () => void;
  /** The board's own model is there: objects can be placed. */
  onReady: () => void;
  /** The pictures of the objects, for the list. */
  onThumb: (id: GearId, url: string) => void;
  onLost: () => void;
}

/** Height of the board on the stand (m). */
const STAND = 0.36;
const VIEWS = [{ yaw: 0.62, pitch: 0.5 }, { yaw: Math.PI / 2, pitch: 0.34 }, { yaw: Math.PI - 0.62, pitch: 0.5 }, { yaw: 0, pitch: 1.42 }] as const;
/** The finger hides what it points at: aimed this much above it (px). */
const FINGER = 48;
const THUMB = 104;
const GREEN = 0x22e38a, RED = 0xff4a55;
/** Where an object likes to go, tried first (along the board: 1 nose, -1 tail). */
const LIKES: Record<GearId, number> = { light: 1, basket: 1, bell: 0.75, mirror: 0.75, bumper: 1, screen: 0.8, bottle: 0.7, grip: 0, speaker: 0, rear: -1, flag: -1, antenna: -0.9, blades: 1, turbo: -1, battery: 0, wing: -1 };

const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _m = new THREE.Matrix4(), _inv = new THREE.Matrix4();

export class Workbench {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(32, 1, 0.03, 40);
  private env: THREE.Texture;
  private pmrem: THREE.PMREMGenerator;
  private key: THREE.DirectionalLight;
  private bm: BoardMesh;
  private look;
  private led = new THREE.Color();
  private sensors: BoardSensors | null = null;
  private surface: MeshSurface | null = null;
  private pods: GearBox[] = [];
  /** Half its length (m), for the view. */
  private half = 1.25;
  private seen = '';
  private checkAt = 0;
  private ready = false;
  private bornAt = performance.now();
  private feet: THREE.Mesh;
  private floor: THREE.Object3D[] = [];

  // the object aimed
  private aiming: { id: GearId; r: number; pinned: boolean } | null = null;
  private aim: AimHit | { x: number; z: number } = { x: 0, z: 0 };
  private at = { x: 0, z: 0 };
  private ghost: PlacedGear | null = null;
  private fit: GearFit = 'over';
  private ghostMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: GREEN, emissive: GREEN, emissiveIntensity: 0.35, roughness: 0.5, transparent: true, opacity: 0.72 }));
  private ghostKey = '';
  /** Not drawn with the others: aimed again, or in the hand of the screwdriver. */
  private hidden: GearId | null = null;
  private gearCode = '';
  private gearFor = '';

  // the animation
  private anim: { g: PlacedGear; out: boolean; t: number; root: THREE.Group; body: THREE.Group; screws: THREE.Mesh[]; heard: number; step: ScrewStep } | null = null;
  private screwGeo = screwGeometry();
  private driver = new THREE.Mesh(driverGeometry(), gearMaterial());
  private flash: THREE.Mesh;

  // the view
  private view = { yaw: 0.62, pitch: 0.5, zoom: 1, x: 0, y: 0, z: 0 };
  private want = { yaw: 0.62, pitch: 0.5, zoom: 1, x: 0, y: 0, z: 0 };
  private viewNo = 0;
  private pointers = new Map<number, { x: number; y: number; x0: number; y0: number; aims: boolean }>();
  private pinch = 0;
  private raf = 0;
  private last = performance.now();
  private acc = 0;
  private time = 0;
  private thumbs: GearId[] = GEAR.map((g) => g.id);
  private thumbCanvas = document.createElement('canvas');
  private ro: ResizeObserver;

  constructor(private el: HTMLElement, private boardId: number, private custom: HoverboardCustomization | null | undefined, private pilot: boolean, private lite: boolean, private ev: WorkbenchEvents) {
    const r = this.renderer = new THREE.WebGLRenderer({ alpha: true, antialias: !lite, powerPreference: 'low-power' });
    r.setPixelRatio(Math.min(lite ? 1.25 : 2, window.devicePixelRatio || 1));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.shadowMap.enabled = !lite;
    r.shadowMap.type = THREE.PCFShadowMap;
    const cv = r.domElement;
    Object.assign(cv.style, { width: '100%', height: '100%', touchAction: 'none', display: 'block' });
    cv.dataset.testid = 'custom-canvas';
    el.appendChild(cv);
    this.pmrem = new THREE.PMREMGenerator(r);
    this.env = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.env;
    this.scene.environmentIntensity = 0.75;
    this.scene.add(new THREE.HemisphereLight(0xd9ecff, 0x1a2233, 0.7));
    const key = this.key = new THREE.DirectionalLight(0xffffff, 2);
    key.position.set(1.6, 3.4, 1.9);
    key.castShadow = !lite;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -1.5, right: 1.5, top: 1.5, bottom: -1.5, near: 0.5, far: 7 });
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.006;
    this.scene.add(key);

    // the stand: a round mat, its lit ring, two padded posts
    const mat = new THREE.MeshStandardMaterial({ color: 0x141c29, roughness: 0.75, metalness: 0.25 }), pad = new THREE.MeshStandardMaterial({ color: 0x2a3444, roughness: 0.7, metalness: 0.35 });
    const lit = new THREE.MeshBasicMaterial({ color: 0x22d3ee, toneMapped: false });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, y: number, z = 0) => {
      const q = new THREE.Mesh(g, m);
      q.position.set(0, y, z);
      q.receiveShadow = !lite;
      this.scene.add(q);
      this.floor.push(q);
      return q;
    };
    add(new THREE.CylinderGeometry(1.42, 1.48, 0.06, 56), mat, -0.03);
    add(new THREE.TorusGeometry(1.4, 0.009, 6, 80).rotateX(Math.PI / 2), lit, 0.002);
    add(new THREE.CylinderGeometry(0.055, 0.075, STAND - 0.17, 16), pad, (STAND - 0.17) / 2);

    this.bm = new BoardMesh(!lite);
    this.bm.group.position.y = STAND;
    this.scene.add(this.bm.group);
    this.look = boardLook(boardId, custom);
    if (pilot && !lite) this.sensors = new BoardSensors(this.bm.group, () => []);

    // where the feet go: two soles, shown while aiming
    this.feet = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: soles(stanceOf(boardId) === 'side'), transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false }));
    this.feet.renderOrder = 4;
    this.feet.visible = false;
    this.bm.group.add(this.feet);
    this.feet.name = 'sensors'; // (not part of the board: DeckSpot)

    this.ghostMesh.visible = false;
    this.ghostMesh.renderOrder = 5;
    this.scene.add(this.ghostMesh);
    this.flash = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: getGlowTexture(), color: 0xbdf5ff, transparent: true, opacity: 0, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.flash.visible = false;
    this.flash.renderOrder = 6;
    this.scene.add(this.flash);
    this.driver.visible = false;
    this.driver.castShadow = !lite;
    this.scene.add(this.driver);

    this.ro = new ResizeObserver(this.size);
    this.ro.observe(el);
    this.size();
    cv.addEventListener('pointerdown', this.onDown);
    cv.addEventListener('pointermove', this.onMove);
    cv.addEventListener('pointerup', this.onUp);
    cv.addEventListener('pointercancel', this.onUp);
    cv.addEventListener('wheel', this.onWheel, { passive: false });
    cv.addEventListener('webglcontextlost', this.onLost);
    this.raf = requestAnimationFrame(this.loop);
  }

  // --- What the menu asks -------------------------------------------------------------------------------
  /** The board's look changed (a colour, a pattern, an object). */
  setCustom(custom: HoverboardCustomization | null | undefined) {
    if (custom === this.custom) return;
    this.custom = custom;
    this.look = boardLook(this.boardId, custom);
  }

  /** Starts aiming an object: first shown on a place where it fits. */
  start(id: GearId) {
    this.finish();
    const on = this.placed.find((g) => g.id === id);
    this.aiming = { id, r: on?.r ?? 0, pinned: false };
    this.hidden = id;
    this.feet.visible = true;
    this.ghostKey = '';
    if (on) this.aim = this.at = { x: on.p[0], z: on.p[2] };
    if (on) this.set(on, 'ok');
    else this.firstPlace(id);
    const z = this.ghost?.p[2] ?? 0;
    // (seen from the side it is on)
    if (Math.abs(z) > 0.3) this.turnTo(z > 0 ? 0 : 2);
  }

  cancel() {
    this.aiming = null;
    this.ghost = null;
    this.hidden = null;
    this.feet.visible = false;
    this.ghostMesh.visible = false;
    this.overview();
  }

  rotate(by: number) {
    const a = this.aiming;
    if (!a) return;
    a.r = (a.r + by + TURNS) % TURNS;
    this.place();
  }

  /** The object moved with the keys: across and along what is seen (m). */
  nudge(right: number, up: number) {
    if (!this.aiming || !this.surface) return;
    // (to the nearest quarter: along or across the board)
    const q = Math.round(this.view.yaw / (Math.PI / 2)) * (Math.PI / 2), c = Math.cos(q), s = Math.sin(q);
    this.aiming.pinned = true;
    this.at = { x: clamp(this.at.x + right * c - up * s, 0.75), z: clamp(this.at.z - right * s - up * c, 1.3) };
    this.from(this.at.x, this.at.z);
    this.place();
  }

  /** The place aimed at, when it fits. */
  get chosen(): PlacedGear | null {
    return this.fit === 'ok' ? this.ghost : null;
  }

  /** The screwing: down, the screws, the click. */
  screw(g: PlacedGear) {
    this.begin(g, false);
  }
  /** Taken off: the same backwards, quicker. */
  unscrew(g: PlacedGear) {
    this.begin(g, true);
  }
  /** To the end at once. */
  skip() {
    if (this.anim) this.anim.t = 99;
  }
  get busy(): boolean {
    return this.anim !== null;
  }

  nextView() {
    this.turnTo((this.viewNo + 1) % VIEWS.length);
  }
  zoom(f: number) {
    this.want.zoom = Math.max(0.35, Math.min(1.35, this.want.zoom * f));
  }

  // --- Aiming --------------------------------------------------------------------------------------------
  private get placed(): PlacedGear[] {
    return decodeGear(this.custom?.gear);
  }

  /** From above at (x, z). */
  private from(x: number, z: number) {
    this.aim = this.above(x, z) ?? { x, z };
  }

  /** The deck under (x, z), as if aimed at from straight above. */
  private above(x: number, z: number): AimHit | null {
    const f = this.surface!, t = f.top(x, z);
    return t && t.y > deckLow(f) ? { p: [x, t.y, z], n: [0, 1, 0] } : null;
  }
  private firstPlace(id: GearId) {
    const f = this.surface;
    if (!f || !this.aiming) return;
    const others = this.placed.filter((g) => g.id !== id), st = stanceOf(this.boardId), like = LIKES[id], edge = gearModel(id).on === 'edge';
    // (from where it likes to be towards the other end, the middle first, then the sides)
    for (let i = 0; i <= 50; i++) {
      const z = like >= 0 ? like * 1.12 - i * 0.045 : like * 1.12 + i * 0.045;
      for (const x of [0, 0.09, -0.09, 0.18, -0.18, 0.28, -0.28, 0.38, -0.38]) {
        const h = this.above(x, z);
        if (!h) continue;
        const g = aimGear(id, this.aiming.r, h, f), n = nearFit(g, others, f, st, this.pods);
        if (n.fit !== 'ok' || (!edge && onEdge(n.g))) continue;
        this.aim = h;
        this.at = { x, z };
        this.set(n.g, 'ok');
        return;
      }
    }
    this.from(0, like * 0.6);
    this.place();
  }

  /** Works out the place aimed at again. */
  private place() {
    const a = this.aiming, f = this.surface;
    if (!a || !f) return;
    const others = this.placed.filter((g) => g.id !== a.id), n = nearFit(aimGear(a.id, a.r, this.aim, f), others, f, stanceOf(this.boardId), this.pods);
    this.set(n.g, n.fit);
  }

  private set(g: PlacedGear, fit: GearFit) {
    this.ghost = g;
    this.fit = fit;
    // (its bracket turns round it on the edge: made again when that changes)
    const f = gearFrame(g), key = `${g.id}|${f.out ? `${g.r}|${Math.round(Math.atan2(f.out[0], f.out[2]) * 24)}` : 'top'}`;
    if (key !== this.ghostKey) {
      this.ghostKey = key;
      const p = gearPieces(g, true);
      this.ghostMesh.geometry.dispose();
      const parts = [p.body, p.glow, p.glass].filter((q): q is THREE.BufferGeometry => Boolean(q));
      this.ghostMesh.geometry = join(parts);
      p.halo?.dispose();
    }
    const mat = this.ghostMesh.material as THREE.MeshStandardMaterial;
    mat.color.setHex(fit === 'ok' ? GREEN : RED);
    mat.emissive.setHex(fit === 'ok' ? GREEN : RED);
    this.ghostMesh.visible = true;
    this.ev.onAim(g, fit);
  }

  /** The ray under a point of the screen, in the board's frame. */
  private ray(x: number, y: number) {
    const b = this.renderer.domElement.getBoundingClientRect();
    _v.set(((x - b.left) / b.width) * 2 - 1, 1 - ((y - b.top) / b.height) * 2, 0.5).unproject(this.camera);
    _inv.copy(this.bm.group.matrixWorld).invert();
    _o.copy(this.camera.position).applyMatrix4(_inv);
    _d.copy(_v.applyMatrix4(_inv)).sub(_o).normalize();
  }
  private point(x: number, y: number) {
    const f = this.surface;
    if (!this.aiming || !f) return;
    this.ray(x, y);
    const h = f.hit(_o, _d);
    if (h) this.aim = h;
    else {
      // (beside the board: at the deck's height)
      const k = (f.deck - _o.y) / _d.y;
      if (!Number.isFinite(k) || k <= 0) return;
      this.aim = { x: clamp(_o.x + _d.x * k, 0.8), z: clamp(_o.z + _d.z * k, 1.32) };
    }
    this.at = 'p' in this.aim ? { x: this.aim.p[0], z: this.aim.p[2] } : { ...this.aim };
    this.place();
  }
  /** Is this point of the screen on the board, or near the object aimed? */
  private onBoard(x: number, y: number): boolean {
    if (!this.surface) return false;
    if (this.ghost) {
      const b = this.renderer.domElement.getBoundingClientRect(), f = gearFrame(this.ghost);
      _w.set(...f.o).applyMatrix4(this.bm.group.matrixWorld).project(this.camera);
      if (Math.hypot(b.left + ((_w.x + 1) / 2) * b.width - x, b.top + ((1 - _w.y) / 2) * b.height - y) < 70) return true;
    }
    this.ray(x, y);
    return this.surface.hit(_o, _d) !== null;
  }

  // --- Mouse, fingers ------------------------------------------------------------------------------------
  private onDown = (e: PointerEvent) => {
    e.stopPropagation();
    if (this.anim) { this.skip(); return; }
    this.renderer.domElement.setPointerCapture?.(e.pointerId);
    // (a finger on the board moves the object; beside it, or the mouse held, turns the view)
    const aims = e.pointerType !== 'mouse' && this.aiming !== null && this.pointers.size === 0 && this.onBoard(e.clientX, e.clientY);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, aims });
    if (this.pointers.size === 2) {
      for (const p of this.pointers.values()) p.aims = false;
      this.pinch = this.spread();
    }
  };
  private spread() {
    const [a, b] = [...this.pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }
  private onMove = (e: PointerEvent) => {
    const p = this.pointers.get(e.pointerId);
    if (!p) {
      // (the mouse over the board: the object follows it until a click leaves it there)
      if (e.pointerType === 'mouse' && this.aiming && !this.aiming.pinned && !this.anim) this.point(e.clientX, e.clientY);
      return;
    }
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.pointers.size >= 2) {
      const d = this.spread();
      if (this.pinch > 0) this.zoom(this.pinch / Math.max(1, d));
      this.pinch = d;
      this.turn(dx / 2, dy / 2);
      return;
    }
    if (p.aims) {
      if (Math.hypot(p.x - p.x0, p.y - p.y0) > 6) this.point(p.x, p.y - FINGER);
      return;
    }
    if (Math.hypot(p.x - p.x0, p.y - p.y0) > 4) this.turn(dx, dy);
  };
  private onUp = (e: PointerEvent) => {
    const p = this.pointers.get(e.pointerId);
    this.pointers.delete(e.pointerId);
    this.pinch = 0;
    if (!p || !this.aiming || this.anim || e.type === 'pointercancel') return;
    // a click, a tap: there
    if (Math.hypot(p.x - p.x0, p.y - p.y0) <= 6) {
      this.point(p.x, p.y);
      this.aiming.pinned = true;
    }
  };
  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    e.stopPropagation();
    this.zoom(e.deltaY > 0 ? 1.1 : 1 / 1.1);
  };
  private onLost = (e: Event) => {
    e.preventDefault();
    this.ev.onLost();
  };
  private turn(dx: number, dy: number) {
    this.want.yaw -= dx * 0.009;
    this.want.pitch = Math.max(0.04, Math.min(1.5, this.want.pitch + dy * 0.007));
  }
  private turnTo(i: number) {
    this.viewNo = i;
    const v = VIEWS[i];
    // (the short way round)
    this.want.yaw = v.yaw + Math.round((this.view.yaw - v.yaw) / (Math.PI * 2)) * Math.PI * 2;
    this.want.pitch = v.pitch;
  }
  private overview() {
    Object.assign(this.want, { zoom: 1, x: 0, y: 0, z: 0 });
  }

  // --- The animation -------------------------------------------------------------------------------------
  private begin(g: PlacedGear, out: boolean) {
    this.finish();
    this.aiming = null;
    this.ghost = null;
    this.ghostMesh.visible = false;
    this.feet.visible = false;
    this.hidden = g.id;
    const root = new THREE.Group(), body = gearObject(g, this.lite), n = gearModel(g.id).screws;
    gearMatrix(g, _m).decompose(root.position, root.quaternion, root.scale);
    root.position.y += STAND;
    const inner = new THREE.Group();
    inner.add(body);
    const screws = n.map(([x, z]) => {
      const m = new THREE.Mesh(this.screwGeo, gearMaterial());
      m.position.set(x, SCREW_Y, z);
      inner.add(m);
      return m;
    });
    root.add(inner);
    this.scene.add(root);
    this.anim = { g, out, t: 0, root, body: inner, screws, heard: -1, step: screwAt(0, n.length) };
    Object.assign(this.want, { zoom: 0.5, x: root.position.x * 0.9, y: root.position.y - STAND, z: root.position.z * 0.9 });
    // (seen from its own side, a little from above)
    const yaw = Math.atan2(root.position.x, root.position.z || 0.01);
    const near = Math.atan2(Math.sin(yaw - this.view.yaw), Math.cos(yaw - this.view.yaw));
    if (Math.abs(near) > 1.1) this.want.yaw = this.view.yaw + near - Math.sign(near) * 0.7;
    this.want.pitch = Math.max(0.5, Math.min(0.95, this.view.pitch));
  }

  private play(dt: number) {
    const a = this.anim;
    if (!a) return;
    const all = a.out ? UNSCREW_TIME : SCREW_TIME, n = a.screws.length;
    a.t += dt;
    const s = a.out ? unscrewAt(a.t, n, a.step) : screwAt(a.t, n, a.step);
    a.body.position.y = s.lift;
    a.body.rotation.set(s.lean * 0.6, 0, s.lean);
    a.screws.forEach((m, i) => {
      m.position.y = SCREW_Y + screwRise(s.out[i]);
      if (i === s.screw || (a.out && s.phase === 'screw')) m.rotation.y = s.turn;
    });
    // the screwdriver, from one screw to the next
    this.driver.visible = s.screw >= 0;
    if (s.screw >= 0) {
      const to = a.screws[s.screw].position, from = a.screws[Math.max(0, s.screw - 1)].position, k = s.driver, coming = s.out[s.screw] > 0.99;
      _v.set(coming ? from.x + (to.x - from.x) * smooth(k) : to.x, to.y + 0.0035 + (1 - smooth(k)) * 0.05, coming ? from.z + (to.z - from.z) * smooth(k) : to.z);
      this.driver.position.copy(_v.applyMatrix4(a.root.matrixWorld));
      this.driver.quaternion.copy(a.root.quaternion);
      this.driver.rotateY(s.turn);
    }
    // what is heard: it lands, each screw, the click
    const heard = s.phase === 'down' ? -1 : s.phase === 'screw' ? Math.max(0, s.screw) : 9;
    if (heard > a.heard && a.t < all + 1) {
      if (!a.out && a.heard < 0) audioEngine.playScrewing('land');
      if (s.phase === 'screw') audioEngine.playScrewing('screw', a.out ? 0.6 : (1.6 / n) * 0.75);
      else if (!a.out) audioEngine.playScrewing('click');
      a.heard = heard;
    }
    this.flash.visible = s.flash > 0.01;
    if (this.flash.visible) {
      this.flash.position.copy(a.root.position);
      this.flash.quaternion.copy(this.camera.quaternion);
      this.flash.scale.setScalar(0.25 + (1 - s.flash) * 0.5);
      (this.flash.material as THREE.MeshBasicMaterial).opacity = s.flash * 0.6;
    }
    if (a.t >= all) {
      this.finish();
      this.overview();
      this.ev.onDone();
    }
  }
  private finish() {
    const a = this.anim;
    if (!a) return;
    this.anim = null;
    this.hidden = null;
    this.driver.visible = false;
    this.flash.visible = false;
    this.scene.remove(a.root);
    a.body.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.geometry !== this.screwGeo) m.geometry.dispose(); });
  }

  // --- The picture ---------------------------------------------------------------------------------------
  private size = () => {
    const w = Math.max(1, this.el.clientWidth), h = Math.max(1, this.el.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };

  /** The board's shape, read once its own model is there (and again if it changes). */
  private readBoard(now: number) {
    if (now < this.checkAt) return;
    this.checkAt = now + 350;
    // (its own model still being read: the code-built deck stands in; after a while it is kept)
    if (this.boardId > 10 && this.bm.showingClassic && now - this.bornAt < 9000) return;
    const key = `${this.bm.showingClassic}|${deckMeshes(this.bm.group).length}`;
    if (key === this.seen) return;
    this.seen = key;
    this.surface = boardSurface(this.bm.group);
    for (this.half = 1.25; this.half > 0.25 && !this.surface?.top(0, this.half) && !this.surface?.top(0, -this.half);) this.half -= 0.05;
    if (!this.lite) this.bm.group.traverse((o) => { if ((o as THREE.Mesh).isMesh && o !== this.feet) o.receiveShadow = true; });
    this.pods = this.pilot ? (sensorSpots(this.bm.group, [], CAMERAS)?.spots ?? []).map(({ sensor, pos }) => {
      // (nothing in front of its cameras)
      const s = Math.sin(-sensor.angle), c = Math.cos(-sensor.angle);
      return { c: [pos.x + s * 0.03, pos.y + 0.015, pos.z + c * 0.03], x: [c, 0, -s], y: [0, 1, 0], z: [s, 0, c], hx: 0.032, hy: 0.022, hz: 0.05 } as GearBox;
    }) : [];
    const side = stanceOf(this.boardId) === 'side', y = this.surface?.top(side ? 0 : 0.196, side ? 0.45 : 0)?.y ?? SOLES;
    this.feet.scale.set(side ? 0.42 : 0.56, 1, side ? 1.12 : 0.42);
    this.feet.position.y = y + 0.012;
    if (!this.ready && this.surface) {
      this.ready = true;
      this.ev.onReady();
    }
    if (this.aiming) this.place();
  }

  /** The pictures of the list: each object alone, two a frame. */
  private takeThumbs() {
    const n = this.lite ? 1 : 2, r = this.renderer, pr = r.getPixelRatio(), ctx = this.thumbCanvas.getContext('2d');
    if (!ctx || this.el.clientWidth < THUMB || this.el.clientHeight < THUMB) return;
    for (let i = 0; i < n && this.thumbs.length; i++) {
      const id = this.thumbs.shift()!, m = gearModel(id), scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(24, 1, 0.05, 10);
      const o = gearObject({ id, p: [0, 0, 0], n: m.on === 'edge' ? [0, 0, 1] : [0, 1, 0], r: 0 }, this.lite);
      scene.environment = this.env;
      const sun = new THREE.DirectionalLight(0xffffff, 2.2);
      sun.position.set(1, 2, 1.5);
      scene.add(o, sun, new THREE.HemisphereLight(0xffffff, 0x334155, 1));
      const flag = id === 'flag', back = id === 'mirror', h = m.size.h, big = flag ? 0.42 : Math.max(m.size.w, h, m.size.d) * 0.72;
      const mid = _v.set(0, flag ? 0.5 : h / 2 - (id === 'bumper' ? 0.04 : 0), flag ? -0.1 : 0);
      cam.position.copy(mid).add(_w.set(flag ? 1 : 0.5, 0.38, back ? -1 : flag ? 0.35 : 0.9).normalize().multiplyScalar((big * 1.12) / Math.tan((12 * Math.PI) / 180)));
      cam.lookAt(mid);
      r.setViewport(0, 0, THUMB, THUMB);
      r.setScissor(0, 0, THUMB, THUMB);
      r.setScissorTest(true);
      r.render(scene, cam);
      const px = Math.floor(THUMB * pr), cv = r.domElement;
      this.thumbCanvas.width = this.thumbCanvas.height = THUMB;
      ctx.drawImage(cv, 0, cv.height - px, px, px, 0, 0, THUMB, THUMB);
      this.ev.onThumb(id, this.thumbCanvas.toDataURL('image/png'));
      r.setScissorTest(false);
      r.setViewport(0, 0, this.el.clientWidth, this.el.clientHeight);
      o.traverse((q) => (q as THREE.Mesh).geometry?.dispose());
    }
  }

  private loop = (now: number) => {
    this.raf = requestAnimationFrame(this.loop);
    if (document.hidden) { this.last = now; return; }
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.acc += dt;
    this.last = now;
    if (this.lite && this.acc < 1 / 34) return;
    const step = this.acc;
    this.acc = 0;
    this.time += step;
    // the objects on it (without the one in the hand)
    const key = `${this.custom?.gear ?? ''}|${this.hidden ?? ''}`;
    if (key !== this.gearFor) {
      this.gearFor = key;
      this.gearCode = encodeGear(this.placed.filter((g) => g.id !== this.hidden));
    }
    const l = this.look;
    this.bm.update({
      time: this.time, dt: step, boardId: this.boardId, bodyColor: l.bodyColor, bodyMetal: l.bodyMetal, bodyRough: l.bodyRough, decal: l.decal,
      ledColor: this.led.set(l.led), animatedLed: l.animatedLed, lowBattery: false, powered: true, mounted: false, ragdoll: false, speed: 0, speedRatio: 0, overdrive: false,
      headlightOn: true, headlightColor: l.headlightColor, isUltimate: false, groundOffset: STAND, yawRate: 0, glow: l.glow, gear: this.gearCode, dark: 0.45,
    });
    gearClock(this.time);
    this.sensors?.update('idle', this.boardId, this.lite ? 'light' : 'high', this.time);
    this.readBoard(now);
    this.play(step);
    if (this.ghost && this.ghostMesh.visible) {
      gearMatrix(this.ghost, _m).decompose(this.ghostMesh.position, this.ghostMesh.quaternion, this.ghostMesh.scale);
      this.ghostMesh.position.y += STAND;
      (this.ghostMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.3 + 0.15 * Math.sin(this.time * 5);
      // (the view leans towards it)
      Object.assign(this.want, { x: this.ghost.p[0] * 0.45, y: 0, z: this.ghost.p[2] * 0.45 });
    }
    // the view, eased
    const k = 1 - Math.exp(-step * 7), v = this.view, w = this.want;
    v.yaw += (w.yaw - v.yaw) * k;
    v.pitch += (w.pitch - v.pitch) * k;
    v.zoom += (w.zoom - v.zoom) * k;
    v.x += (w.x - v.x) * k;
    v.y += (w.y - v.y) * k;
    v.z += (w.z - v.z) * k;
    // (the whole board in view, whatever the shape of the picture and the way it is turned)
    const half = this.half, tan = Math.tan((16 * Math.PI) / 180), wide = Math.abs(Math.sin(v.yaw)) * half + 0.5, tall = Math.abs(Math.cos(v.yaw)) * half * Math.sin(v.pitch) + 0.36;
    const dist = Math.max(wide / (tan * this.camera.aspect), tall / tan, 1.6) * v.zoom + 0.35;
    const ty = STAND + 0.06 + v.y;
    this.camera.position.set(v.x + Math.sin(v.yaw) * Math.cos(v.pitch) * dist, ty + Math.sin(v.pitch) * dist, v.z + Math.cos(v.yaw) * Math.cos(v.pitch) * dist);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(v.x, ty, v.z);
    if (this.thumbs.length) this.takeThumbs();
    this.renderer.render(this.scene, this.camera);
  };

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.finish();
    const cv = this.renderer.domElement;
    cv.removeEventListener('pointerdown', this.onDown);
    cv.removeEventListener('pointermove', this.onMove);
    cv.removeEventListener('pointerup', this.onUp);
    cv.removeEventListener('pointercancel', this.onUp);
    cv.removeEventListener('wheel', this.onWheel);
    cv.removeEventListener('webglcontextlost', this.onLost);
    this.bm.dispose();
    for (const o of [...this.floor, this.ghostMesh, this.flash, this.feet]) {
      const m = o as THREE.Mesh;
      m.geometry.dispose();
      const q = m.material as THREE.MeshBasicMaterial;
      if (o === this.feet) q.map?.dispose();
      q.dispose();
    }
    this.driver.geometry.dispose();
    this.screwGeo.dispose();
    this.key.shadow.dispose();
    this.env.dispose();
    this.pmrem.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    cv.remove();
  }

  /** Tests: the point of the screen over a place of the board. */
  screenOf(x: number, y: number, z: number): { x: number; y: number } {
    const b = this.renderer.domElement.getBoundingClientRect();
    _w.set(x, y, z).applyMatrix4(this.bm.group.matrixWorld).project(this.camera);
    return { x: b.left + ((_w.x + 1) / 2) * b.width, y: b.top + ((1 - _w.y) / 2) * b.height };
  }
}

const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Several geometries in one (only what the ghost needs). */
function join(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const n = parts.reduce((l, g) => l + g.getAttribute('position').count, 0), p = new Float32Array(n * 3), q = new Float32Array(n * 3);
  let at = 0;
  for (const g of parts) {
    p.set(g.getAttribute('position').array as Float32Array, at);
    q.set(g.getAttribute('normal').array as Float32Array, at);
    at += g.getAttribute('position').count * 3;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(p, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(q, 3));
  return out;
}

/** The two soles, where the rider stands: side-on (one at each end) or facing the front (left and right). */
function soles(side: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  const [w, h] = side ? [192, 512] : [320, 240];
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  const sole = (x: number, y: number, turn: number, long: number) => {
    g.save();
    g.translate(x, y);
    g.rotate(turn);
    g.fillStyle = 'rgba(255,176,60,0.30)';
    g.strokeStyle = 'rgba(255,196,96,0.95)';
    g.lineWidth = 4;
    for (const [cy, rx, ry] of [[-long * 0.2, long * 0.19, long * 0.27], [long * 0.31, long * 0.15, long * 0.17]]) {
      g.beginPath();
      g.ellipse(0, cy, rx, ry, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    g.restore();
  };
  // (side-on: 1.12 m of the board along the picture, the soles across it)
  if (side) for (const k of [-1, 1]) sole(w / 2, h / 2 + (k * 0.45 * h) / 1.12, Math.PI / 2, 132);
  else for (const k of [-1, 1]) sole(w / 2 + (k * 0.196 * w) / 0.56, h / 2, 0, 170);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
