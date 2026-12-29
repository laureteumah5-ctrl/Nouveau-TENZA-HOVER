// TENZA OPTIMIZATION ENGINE (TOE): one place that keeps the drawing light
// round the player.
// - It follows the player (position and world).
// - The world the player is not in is put away whole (not drawn, not even
//   walked through each frame); Yaoundé's tiles load and unload by themselves
//   as the player moves (YaoundeBuilder), the TOE reports them.
// - Decor far away is put away, and brought back as the player comes near:
//   'detail' things (decorations, small props) beyond the detail distance,
//   'landmark' ones (shops, gas stations, car parks) beyond the view distance.
// - What the game needs is never put away: 'critical' things (and everything
//   not handed to it: police, players, traffic lights, chargers, signs, doors)
//   stay as they are.
// - It follows the computer: under 40 fps the decor's distance shrinks (down to 0.6;
//   buildings' at most to 0.9),
//   over 57 fps it grows back (up to 1.2 on HIGH and ULTRA), and the rain,
//   rings and snowflakes follow the same factor.
// Putting away = taking it out of its parent (its own `visible`, which other
// systems set, is left alone), so nothing is lost and it comes back as it was.
import * as THREE from 'three';
import type { WorldId } from '../../data/worlds';

export type ToeTier = 'critical' | 'landmark' | 'detail';

interface Item {
  obj: THREE.Object3D;
  parent: THREE.Object3D;
  x: number;
  z: number;
  r: number;
  tier: ToeTier;
  world: WorldId;
  away: boolean;
}

export interface ToeStats {
  managed: number;
  away: number;
  worlds: Partial<Record<WorldId, boolean>>;
  scale: number;
  particles: number;
}

const _box = new THREE.Box3(), _v = new THREE.Vector3();

export class Toe {
  static readonly LOW_FPS = 40;
  static readonly HIGH_FPS = 57;
  static readonly MIN_SCALE = 0.6;
  private items: Item[] = [];
  private worlds: { obj: THREE.Object3D; parent: THREE.Object3D; world: WorldId; away: boolean }[] = [];
  private next = 0;
  private low = 0;
  private high = 0;
  /** Distances against the quality's (PC adaptation). */
  scale = 1;
  maxScale = 1;
  detail = 240;
  view = 750;

  /** The quality's distances (m), and how far they may grow on a fast computer. */
  setDistances(detail: number, view: number, maxScale: number) {
    this.detail = detail;
    this.view = view;
    this.maxScale = maxScale;
    this.scale = Math.min(this.scale, maxScale);
  }

  /** A thing to keep near the player only (its place is measured now, it does not move). */
  add(obj: THREE.Object3D, tier: ToeTier, world: WorldId = 'tenza'): boolean {
    if (!obj.parent || tier === 'critical') return false;
    obj.updateWorldMatrix(true, true);
    _box.setFromObject(obj);
    if (_box.isEmpty()) return false;
    _box.getCenter(_v);
    const r = _box.getSize(new THREE.Vector3()).length() / 2;
    this.items.push({ obj, parent: obj.parent, x: _v.x, z: _v.z, r, tier, world, away: false });
    return true;
  }

  /** Each child of a group, those small enough to be one place (larger ones, spread over the city, stay as they are). */
  addChildren(group: THREE.Object3D, tier: ToeTier, maxRadius = 90, world: WorldId = 'tenza'): number {
    let n = 0;
    for (const c of [...group.children]) {
      group.updateWorldMatrix(true, false);
      c.updateWorldMatrix(false, true);
      _box.setFromObject(c);
      if (_box.isEmpty() || _box.getSize(_v).length() / 2 > maxRadius) continue;
      if (this.add(c, tier, world)) n++;
    }
    return n;
  }

  /** The whole of a world (its top-level objects): put away while the player is in the other one. */
  addWorld(obj: THREE.Object3D, world: WorldId) {
    if (obj.parent) this.worlds.push({ obj, parent: obj.parent, world, away: false });
  }

  private put(it: { obj: THREE.Object3D; parent: THREE.Object3D; away: boolean }, away: boolean) {
    if (it.away === away) return;
    it.away = away;
    if (away) it.parent.remove(it.obj);
    else it.parent.add(it.obj);
  }

  /** The limit of each tier (m, from the thing's edge). */
  limit(tier: ToeTier): number {
    // (buildings: never much inside the fog's end, even on a slow computer: they would pop up in plain view)
    return tier === 'detail' ? this.detail * this.scale : tier === 'landmark' ? Math.max(this.view, this.detail) * Math.max(0.9, this.scale) : Infinity;
  }

  /**
   * Each frame: the player's place and world. A slice of the things each
   * call (all of them within about a second), the worlds at once. `wide`:
   * the view from high above (in the plane): everything of the world shown.
   */
  update(x: number, z: number, world: WorldId, budget = 120, wide = false) {
    for (const w of this.worlds) this.put(w, w.world !== world);
    const n = this.items.length;
    if (!n) return;
    for (let k = 0; k < Math.min(budget, n); k++) {
      if (this.next >= n) this.next = 0;
      const it = this.items[this.next++];
      const d = Math.hypot(it.x - x, it.z - z) - it.r;
      // (a little further to come back than to go: no flicker on the edge)
      const lim = this.limit(it.tier) + (it.away ? 0 : 15);
      this.put(it, it.world !== world || (!wide && d > lim));
    }
  }

  /** All of them now (a jump: teleport, a new world, a new quality). */
  refresh(x: number, z: number, world: WorldId) {
    this.update(x, z, world, this.items.length);
  }

  /** The fps measured over `seconds`: true when the distances changed. */
  sample(fps: number, seconds = 1): boolean {
    if (fps < Toe.LOW_FPS) {
      this.low += seconds;
      this.high = 0;
    } else if (fps > Toe.HIGH_FPS) {
      this.high += seconds;
      this.low = 0;
    } else this.low = this.high = 0;
    if (this.low >= 2 && this.scale > Toe.MIN_SCALE) {
      this.scale = Math.max(Toe.MIN_SCALE, Math.round((this.scale - 0.1) * 100) / 100);
      this.low = 0;
      return true;
    }
    if (this.high >= 4 && this.scale < this.maxScale) {
      this.scale = Math.min(this.maxScale, Math.round((this.scale + 0.05) * 100) / 100);
      this.high = 0;
      return true;
    }
    return false;
  }

  /** Share of the rain, rings and snowflakes drawn (0.6 … 1). */
  get particles(): number {
    return Math.min(1, this.scale);
  }

  /** A thing handed to it, put away now? */
  isAway(obj: THREE.Object3D): boolean {
    return this.items.some((i) => i.obj === obj && i.away) || this.worlds.some((w) => w.obj === obj && w.away);
  }

  stats(): ToeStats {
    const worlds: Partial<Record<WorldId, boolean>> = {};
    for (const w of this.worlds) worlds[w.world] = !w.away;
    return { managed: this.items.length, away: this.items.filter((i) => i.away).length, worlds, scale: this.scale, particles: this.particles };
  }

  /** Everything back where it was. */
  dispose() {
    for (const it of this.items) this.put(it, false);
    for (const w of this.worlds) this.put(w, false);
    this.items = [];
    this.worlds = [];
  }
}
