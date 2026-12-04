// The TENZA Stores in the running game: their buildings (StoreBuilder), the
// detailed inside of the store the rider is near (StoreInterior, built under
// INTERIOR_BUILD_DIST, freed beyond INTERIOR_FREE_DIST), the sliding doors
// (they open for a rider on foot within DOOR_OPEN_DIST, never for a board, and
// for the city's people going in or out),
// and what the rider can do where they stand: the point in front of them
// (a board on display, the walls, the studio, the counter…), the workshop or
// charging zone, the front of a store (park the board there).
import * as THREE from 'three';
import {
  DOOR_OPEN_DIST, INTERIOR_BUILD_DIST, INTERIOR_FREE_DIST, STORE_FRONT, TENZA_STORES, atStoreFront, nearestRackSlot, nearestStore, pickStorePoint,
  storeAt, storeZoneLocal, toLocal, toLocalHeading, toWorld, type StorePoint, type TenzaStoreDef,
} from '../../data/store';
import type { HoverboardCustomization } from '../../types';
import { CollisionWorld } from './CollisionSystem';
import { animateStoreVisuals, buildStores, placeDoor, type StoreVisuals } from '../world/StoreBuilder';
import { StoreInterior, type InteriorQuality, type StoreLabel } from '../world/StoreInterior';

export interface StoreFrame {
  /** The store the rider is inside, if any. */
  inside: TenzaStoreDef | null;
  /** What E would do there (a board, the walls, the studio, the counter…). */
  point: StorePoint | null;
  /** In the workshop's zone (a service station) or the charging corner. */
  zone: 'workshop' | 'charge' | null;
  /** In front of a store (where riding up offers to park the board). */
  front: TenzaStoreDef | null;
}

export class StoreSystem {
  readonly visuals: StoreVisuals;
  private interior: StoreInterior;
  private frame: StoreFrame = { inside: null, point: null, zone: null, front: null };
  private selected: number | null = null;
  private studio: { id: number; custom: HoverboardCustomization | null | undefined } = { id: 0, custom: null };
  private labels: StoreLabel[] | null = null;

  /**
   * How near the store the inside is drawn (m): it is seen only through its
   * door and its front windows, from close (shorter on the light qualities).
   */
  interiorShowDist = 70;

  constructor(private scene: THREE.Scene, collisions: CollisionWorld, private q: InteriorQuality & { glassTransmission: boolean }) {
    this.visuals = buildStores(scene, collisions, { shadows: q.shadows, glassTransmission: q.glassTransmission });
    this.interior = new StoreInterior(this.visuals.group, this.visuals.logoTex, q);
  }

  /** The store's price tags, from the player's own prices (redrawn when they change). */
  setLabels(labels: StoreLabel[]) {
    this.labels = labels;
    this.interior.setLabels(labels);
  }

  /** The board shown on the studio's turntable (the rider's, with what is being tried on). */
  setStudio(boardId: number, custom: HoverboardCustomization | null | undefined) {
    this.studio = { id: boardId, custom };
    this.interior.setStudio(boardId, custom);
  }

  /** The board whose sheet is open (lifted, brighter). */
  select(boardId: number | null) {
    this.selected = boardId;
    this.interior.select(boardId);
  }

  bought(boardId: number) {
    this.interior.bought(boardId);
  }

  /** World position of a board on display in the store the rider is in. */
  boardWorld(boardId: number, out: THREE.Vector3): THREE.Vector3 | null {
    return this.interior.boardWorld(boardId, out);
  }

  /** World position of the studio's turntable board in the store the rider is in. */
  studioWorld(out: THREE.Vector3): THREE.Vector3 | null {
    return this.interior.studioWorld(out);
  }

  /** Where a board ridden up to a store goes when the rider steps off (a rack slot), if there is one near. */
  rackFor(x: number, z: number): { x: number; z: number; heading: number } | null {
    const { store, dist } = nearestStore(x, z);
    if (dist > 40 || !atStoreFront(store, x, z)) return null;
    return nearestRackSlot(store, x, z);
  }

  /** A free spot on the racks of a store (a board just bought, or back from a test ride). */
  rackOf(st: TenzaStoreDef): { x: number; z: number; heading: number } {
    const p = toWorld(st, 0, 10.3);
    return nearestRackSlot(st, p.x, p.z, 100) ?? { x: p.x, z: p.z, heading: 0 };
  }

  /** `people`: the city's people on foot near the doors (the doors open for them too). */
  update(dt: number, time: number, p: { x: number; z: number; heading: number; mounted: boolean; ragdoll: boolean }, night: number, people: readonly { x: number; z: number }[] = []): StoreFrame {
    const v = this.visuals;
    animateStoreVisuals(v, dt, time, night);

    // The detailed inside: the store the rider is near
    const near = nearestStore(p.x, p.z);
    if (near.dist < INTERIOR_BUILD_DIST) {
      if (this.interior.store !== near.store) {
        this.interior.setStore(near.store);
        if (this.labels) this.interior.setLabels(this.labels);
        this.interior.setStudio(this.studio.id, this.studio.custom);
        this.interior.select(this.selected);
      }
    } else if (near.dist > INTERIOR_FREE_DIST && this.interior.isBuilt) {
      this.interior.dispose();
      this.interior = new StoreInterior(v.group, v.logoTex, this.q);
    }
    // (the inside, with its 22 boards on display, only when it can be seen: near the store)
    const shown = this.interior.isBuilt && near.dist < this.interiorShowDist;
    if (this.interior.group.visible !== shown && this.interior.isBuilt) this.interior.group.visible = shown;
    if (shown) this.interior.update(dt, night);

    // Doors: open for a rider on foot coming near (inside or out), closed for a board; for the people of the city too
    v.doors.forEach((d, i) => {
      const st = d.store;
      if (Math.abs(p.x - st.x) > 120 || Math.abs(p.z - st.z) > 120) {
        if (d.open > 0) {
          d.open = 0;
          placeDoor(v, d, i);
        }
        return;
      }
      const atDoor = (x: number, z: number) => {
        if (Math.abs(x - st.x) > 16 || Math.abs(z - st.z) > 16) return false;
        const l = toLocal(st, x, z);
        return Math.hypot(l.x, l.z - STORE_FRONT) < DOOR_OPEN_DIST;
      };
      const want = (!p.mounted && !p.ragdoll && atDoor(p.x, p.z)) || people.some((q) => atDoor(q.x, q.z)) ? 1 : 0;
      if (want === d.open) return;
      d.open = want > d.open ? Math.min(1, d.open + dt * 2.4) : Math.max(0, d.open - dt * 1.6);
      placeDoor(v, d, i);
    });

    // Where the rider is
    const f = this.frame;
    f.inside = storeAt(p.x, p.z);
    f.point = null;
    f.zone = null;
    f.front = null;
    if (f.inside) {
      const l = toLocal(f.inside, p.x, p.z);
      f.point = pickStorePoint(l.x, l.z, toLocalHeading(f.inside, p.heading));
      f.zone = storeZoneLocal(l.x, l.z);
    } else if (near.dist < 40 && atStoreFront(near.store, p.x, p.z)) {
      f.front = near.store;
    }
    return f;
  }

  /** Every store (the maps, the tests). */
  get stores(): readonly TenzaStoreDef[] {
    return TENZA_STORES;
  }

  dispose() {
    this.interior.dispose();
    this.scene.remove(this.visuals.group);
  }
}
