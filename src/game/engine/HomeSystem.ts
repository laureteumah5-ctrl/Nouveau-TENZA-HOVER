// The homes of the Quartier des Cèdres, inside: the one the rider is at
// (its furniture and, if it is theirs, their boards switched off in the
// garage), its front door opening by itself before whoever may come in (its
// owner; a visitor of a home for sale), its garage door opened and shut with
// E. Another home is private: its door stays shut.
import { RES, RES_KERB } from '../../data/residential';
import { inRect, planCeiling, planOf } from '../../data/homePlan';
import { homeAt, localToHome, type ResHome } from '../../data/residentialLots';
import type { HoverboardCustomization } from '../../types';
import type { ResidentialBuildResult } from '../world/ResidentialBuilder';

export type HomeAccess = 'owner' | 'visit' | 'locked';
/** What E does there (null: nothing). */
export type HomePrompt = 'garage_open' | 'garage_close' | 'locked' | null;

/** How near the front door one must be for it to open (m). */
export const HOME_DOOR_REACH = 2.2;
/** How near the garage door for E to work, from outside (m); inside the garage, anywhere. */
export const HOME_GARAGE_REACH = 4;

export const homeAccess = (h: ResHome, owned: number | null): HomeAccess => (h.id === owned ? 'owner' : h.forSale ? 'visit' : 'locked');

export class HomeSystem {
  /** The player's home (HoverHome), or null. */
  owned: number | null = null;
  home: ResHome | null = null;
  access: HomeAccess = 'locked';
  prompt: HomePrompt = null;
  /** Inside its rooms or its garage: the height of the ceiling over the rider (above the lot), else null. */
  ceiling: number | null = null;
  private door = 0;
  private garage = 0;
  private garageWanted = false;

  constructor(private res: ResidentialBuildResult) {}

  /** Each frame: where the rider is (world; y their feet), the boards they own (shown in their garage). */
  update(dt: number, x: number, y: number, z: number, boards: () => { id: number; custom?: HoverboardCustomization | null }[]) {
    const lx = x - RES.x, lz = z - RES.z;
    const h = homeAt(lx, lz);
    if (h !== this.home) {
      // (the home left: its doors shut at once)
      if (this.home) this.res.setDoors(this.home.id, 0, 0);
      this.home = h;
      this.door = 0;
      this.garage = 0;
      this.garageWanted = false;
    }
    this.prompt = null;
    this.ceiling = null;
    if (!h) {
      this.res.setActive(null, []);
      return;
    }
    this.access = homeAccess(h, this.owned);
    this.res.setActive(h.id, this.access === 'owner' ? boards() : []);
    const p = planOf(h), at = localToHome(h, lx, lz);
    const D = p.door, GD = p.garageDoor;
    const dDoor = Math.hypot(at.x - (D.x0 + D.x1) / 2, at.z - p.doorZ);
    const dGarage = Math.hypot(at.x - (GD.x0 + GD.x1) / 2, at.z - p.garageZ);
    const inGarage = inRect(p.garage, at.x, at.z);
    const may = this.access !== 'locked';
    // (the front door: open before whoever may come in, while near it)
    const doorTo = may && dDoor < HOME_DOOR_REACH ? 1 : 0;
    if (may && (inGarage || dGarage < HOME_GARAGE_REACH)) this.prompt = this.garageWanted ? 'garage_close' : 'garage_open';
    else if (!may && dDoor < HOME_DOOR_REACH + 0.6) this.prompt = 'locked';
    if (!may) this.garageWanted = false;
    const step = (v: number, to: number, rate: number) => (v < to ? Math.min(to, v + rate * dt) : Math.max(to, v - rate * dt));
    this.door = step(this.door, doorTo, 1.8);
    this.garage = step(this.garage, this.garageWanted ? 1 : 0, 0.45);
    this.res.setDoors(h.id, this.door, this.garage);
    // (the ceiling of the level the rider is on: the garage's, under the upper floor, the living room's full height, upstairs)
    const ly = y - RES_KERB, c = planCeiling(p, at.x, at.z, ly);
    this.ceiling = c !== null && c > ly + 1 ? c : null;
  }

  /** E: opens or shuts the garage (true: it did something). */
  interact(): boolean {
    if (this.prompt !== 'garage_open' && this.prompt !== 'garage_close') return false;
    this.garageWanted = !this.garageWanted;
    return true;
  }

  get garageOpen() {
    return this.garageWanted;
  }
}
