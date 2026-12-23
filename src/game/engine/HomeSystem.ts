// The homes of the Quartier des Cèdres, inside: the one the rider is at
// (its furniture and, if it is theirs, their boards switched off in the
// garage), its front door opening by itself before whoever may come in (its
// owner; a visitor of a home for sale), its garage door opened and shut with
// E (on foot inside it, or from outside); on foot by its rack, E (or a click)
// takes one of the boards there. Another home is private: its door stays shut.
// A home for sale is visited for HOME_VISIT_SECONDS from the moment one is
// inside; then the visitor is shown out and its door stays shut till they
// leave its lot. At home, on foot by the living room's TV, E switches it on.
// Online, another player's home (its owner in my world) opens to me when its
// owner left it unlocked (a guest: front door only, their TV seen); locked,
// its doorbell rings for them. On foot, the home's things are worked with R
// (on the board, the garage still with E); the owner locks / unlocks the
// front door there.
import { homeTvScreen } from '../homeTvScreen';
import { RES, RES_KERB } from '../../data/residential';
import { inRect, planCeiling, planOf } from '../../data/homePlan';
import { homeAt, homeToLocal, localToHome, type ResHome } from '../../data/residentialLots';
import type { HoverboardCustomization } from '../../types';
import type { ResidentialBuildResult } from '../world/ResidentialBuilder';

export type HomeAccess = 'owner' | 'guest' | 'visit' | 'locked';
/** What R (on foot) or E (on the board) does there (null: nothing). */
export type HomePrompt = 'garage_open' | 'garage_close' | 'locked' | 'board_take' | 'tv' | 'visit_over' | 'lock' | 'unlock' | 'bell' | 'guest_tv' | null;
/** Another player's home, its owner online in my world. */
export interface HostedHome { id: number; name: string; locked: boolean; tv: boolean }
/** A board of the garage's rack, with the spot (world) where it is put down once taken. */
export interface RackBoard { id: number; slot: number; x: number; z: number; heading: number }

/** How near the front door one must be for it to open (m). */
export const HOME_DOOR_REACH = 2.2;
/** How near the garage door for E to work, from outside (m); inside the garage, anywhere. */
export const HOME_GARAGE_REACH = 4;
/** How near a board of the rack, on foot, to take it with E (m). */
export const HOME_RACK_REACH = 1.3;
/** In the garage on foot this near one's own board, E steps on it (the garage's E gives way) (m). */
export const HOME_MOUNT_REACH = 1.8;
/** How near a board of the rack (world, horizontal) a click on it takes it (m). */
export const HOME_CLICK_REACH = 4;
/** How near the garage's charging point its owner's board charges (m); on foot, this near E opens its terminal. */
export const HOME_CHARGER_REACH = 2.8;
export const HOME_CHARGER_FOOT = 1.6;
/** How long a visit of a home for sale lasts, once inside (s). */
export const HOME_VISIT_SECONDS = 150;
/** How near the TV (horizontal, before it) E switches it on (m). */
export const HOME_TV_REACH = 3.6;
/** How near the front door (house frame, either side) the owner locks / unlocks it (m). */
export const HOME_LOCK_REACH = 1.7;
/** How far from the rack the board taken is put down (m). */
const RACK_OUT = 1.1;

export const homeAccess = (h: ResHome, owned: number | null, host?: HostedHome | null, taken?: ReadonlySet<number>): HomeAccess =>
  h.id === owned ? 'owner' : host ? (host.locked ? 'locked' : 'guest') : h.forSale && !taken?.has(h.id) ? 'visit' : 'locked';

export class HomeSystem {
  /** The player's home (HoverHome), or null. */
  owned: number | null = null;
  /** The homes other players have, online or not (HoverHome's register): no visit there. */
  taken: ReadonlySet<number> = new Set();
  /** My home's front door locked to the other players. */
  locked = true;
  /** The other players' homes (their owner online in my world). */
  hosted: HostedHome[] = [];
  /** The home I am at belongs to another player online: them (else null). */
  host: HostedHome | null = null;
  home: ResHome | null = null;
  access: HomeAccess = 'locked';
  prompt: HomePrompt = null;
  /** Inside its rooms or its garage: the height of the ceiling over the rider (above the lot), else null. */
  ceiling: number | null = null;
  /** At my home's charging point: the board may be plugged in; `now`: E opens its terminal. */
  atCharger = false;
  chargerNow = false;
  /** The rack's board E takes now (prompt 'board_take'). */
  rackBoard: RackBoard | null = null;
  /** The boards on the rack now, in the order of its slots. */
  private racked: number[] = [];
  /** The rack's order (a board keeps its slot; the one ridden till now takes the slot of the one taken). */
  private order: number[] = [];
  /** A visit: the seconds left (null: not visiting, or not inside yet). */
  visitLeft: number | null = null;
  /** The visit is over: the rider is inside and must be shown out (the engine moves them, then clears it). */
  showOut = false;
  /** The visit is over: the door stays shut till the rider leaves the lot. */
  private visitEnded = false;
  private door = 0;
  private garage = 0;
  private garageWanted = false;

  constructor(private res: ResidentialBuildResult) {}

  /**
   * Each frame: where the rider is (world; y their feet), the boards they own
   * (shown in their garage); `parkedDist`: on foot, how far their own board is
   * (undefined: on it).
   */
  update(dt: number, x: number, y: number, z: number, boards: () => { id: number; custom?: HoverboardCustomization | null }[], parkedDist?: number) {
    const lx = x - RES.x, lz = z - RES.z;
    const h = homeAt(lx, lz);
    if (h !== this.home) {
      // (the home left: its doors shut at once, its TV goes off)
      if (this.home) {
        this.res.setDoors(this.home.id, 0, 0);
        homeTvScreen.setVideo(null);
      }
      this.home = h;
      this.door = 0;
      this.garage = 0;
      this.garageWanted = false;
      this.visitLeft = null;
      this.visitEnded = false;
      this.showOut = false;
    }
    this.prompt = null;
    this.ceiling = null;
    this.rackBoard = null;
    this.atCharger = this.chargerNow = false;
    if (!h) {
      this.racked = [];
      this.res.setActive(null, []);
      return;
    }
    this.host = h.id === this.owned ? null : this.hosted.find((o) => o.id === h.id) ?? null;
    this.access = homeAccess(h, this.owned, this.host, this.taken);
    const list = this.access === 'owner' ? this.arrange(boards()) : [];
    this.res.setActive(h.id, list);
    const p = planOf(h), at = localToHome(h, lx, lz);
    const D = p.door, GD = p.garageDoor;
    const dDoor = Math.hypot(at.x - (D.x0 + D.x1) / 2, at.z - p.doorZ);
    const dGarage = Math.hypot(at.x - (GD.x0 + GD.x1) / 2, at.z - p.garageZ);
    const inGarage = inRect(p.garage, at.x, at.z), inside = inGarage || inRect(p.living, at.x, at.z);
    // (a visit: counted from the first step inside; at its end, shown out)
    if (this.access === 'visit' && !this.visitEnded) {
      if (this.visitLeft === null && inside) this.visitLeft = HOME_VISIT_SECONDS;
      if (this.visitLeft !== null) {
        this.visitLeft = Math.max(0, this.visitLeft - dt);
        if (this.visitLeft <= 0) {
          this.visitEnded = true;
          this.visitLeft = null;
          this.showOut = inside;
          this.garageWanted = false;
        }
      }
    } else if (this.access !== 'visit') this.visitLeft = null;
    // (the garage: the owner, a visitor; the front door: a guest too)
    const may = this.access === 'owner' || (this.access === 'visit' && !this.visitEnded);
    const mayDoor = may || this.access === 'guest';
    const onFoot = parkedDist !== undefined;
    this.racked = list.slice(0, p.rack.length).map((b) => b.id);
    // (on foot by the rack: its nearest board, unless one's own board is nearer)
    if (parkedDist !== undefined && inGarage) {
      let best = -1, bd = HOME_RACK_REACH;
      this.racked.forEach((_, i) => {
        const d = Math.hypot(at.x - p.rack[i].x, at.z - p.rack[i].z);
        if (d < bd) (best = i), (bd = d);
      });
      if (best >= 0 && bd < parkedDist) this.rackBoard = rackSpot(h, p.rack[best], this.racked[best], best);
    }
    // (the charging point: its owner's; on foot the rack's boards and one's own board nearer go first)
    if (this.access === 'owner' && inGarage) {
      const d = Math.hypot(at.x - p.charger.x, at.z - p.charger.z);
      this.atCharger = d < HOME_CHARGER_REACH;
      this.chargerNow = this.atCharger && (parkedDist === undefined || (d < HOME_CHARGER_FOOT && d < parkedDist && !this.rackBoard));
    }
    // (the front door: open before whoever may come in, while near it)
    const doorTo = mayDoor && dDoor < HOME_DOOR_REACH ? 1 : 0;
    if (this.rackBoard) this.prompt = 'board_take';
    // (the owner on foot at the front door: locks / unlocks it for the others)
    else if (this.access === 'owner' && onFoot && dDoor < HOME_LOCK_REACH) this.prompt = this.locked ? 'unlock' : 'lock';
    else if (parkedDist !== undefined && parkedDist < HOME_MOUNT_REACH && inGarage && may) this.prompt = null;
    // (on the board in the garage, E steps off: its door is worked on foot, or from outside)
    else if (may && (inGarage ? parkedDist !== undefined : dGarage < HOME_GARAGE_REACH)) this.prompt = this.garageWanted ? 'garage_close' : 'garage_open';
    // (at home on foot in the living room, before the TV)
    else if (this.access === 'owner' && onFoot && nearTv(p.tv, at.x, at.z, y - RES_KERB - p.living.y0)) this.prompt = 'tv';
    // (a guest by the host's TV: what plays on it)
    else if (this.access === 'guest' && onFoot && this.host?.tv && nearTv(p.tv, at.x, at.z, y - RES_KERB - p.living.y0)) this.prompt = 'guest_tv';
    else if (this.access === 'visit' && this.visitEnded && dDoor < HOME_DOOR_REACH + 0.6) this.prompt = 'visit_over';
    // (another's home, outside at its door: its doorbell)
    else if ((this.access === 'locked' || this.access === 'guest') && !inside && dDoor < HOME_DOOR_REACH + 0.6) this.prompt = onFoot ? 'bell' : 'locked';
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
  /** My garage door opened or shut from afar (the phone's HoverHome); only at home. */
  setGarage(open: boolean): boolean {
    if (this.access !== 'owner' || !this.home) return false;
    this.garageWanted = open;
    return true;
  }
  interact(): boolean {
    if (this.prompt !== 'garage_open' && this.prompt !== 'garage_close') return false;
    this.garageWanted = !this.garageWanted;
    return true;
  }

  /** The boards in the rack's order: each keeps its slot, a newcomer takes a slot left free. */
  private arrange<T extends { id: number }>(list: T[]): T[] {
    const by = new Map(list.map((b) => [b.id, b]));
    const slots: (number | null)[] = this.order.map((id) => (by.has(id) ? id : null));
    const fresh = list.map((b) => b.id).filter((id) => !this.order.includes(id));
    for (let i = 0; i < slots.length && fresh.length; i++) if (slots[i] === null) slots[i] = fresh.shift()!;
    this.order = [...slots.filter((id): id is number => id !== null), ...fresh];
    return this.order.map((id) => by.get(id)!);
  }

  /** A board of the rack taken (E on it, or a click on it): where it is put down; null if it is not on the rack. */
  takeBoard(id?: number): RackBoard | null {
    const h = this.home;
    if (!h || this.access !== 'owner') return null;
    if (id === undefined) return this.rackBoard;
    const i = this.racked.indexOf(id);
    return i < 0 ? null : rackSpot(h, planOf(h).rack[i], id, i);
  }

  get garageOpen() {
    return this.garageWanted;
  }
}

/** Before the living room's TV (it faces −x), near enough, on its floor (`up`: how high above that floor). */
export function nearTv(tv: { x: number; z: number; w: number }, x: number, z: number, up: number): boolean {
  return up > -0.5 && up < 1.2 && x < tv.x - 0.2 && Math.hypot(x - tv.x, z - tv.z) < HOME_TV_REACH && Math.abs(z - tv.z) < tv.w / 2 + 1.6;
}

/** Before a slot of the rack, out in the garage: the board taken lies there, along the wall (world). */
export function rackSpot(h: ResHome, slot: { x: number; z: number; face: number }, id: number, i: number): RackBoard {
  // (the wall's inward normal in the house frame; the board along the wall)
  const nx = Math.sin(slot.face), nz = Math.cos(slot.face);
  const l = homeToLocal(h, slot.x + nx * RACK_OUT, slot.z + nz * RACK_OUT);
  const ax = homeToLocal(h, slot.x + nz, slot.z - nx), o = homeToLocal(h, slot.x, slot.z);
  return { id, slot: i, x: RES.x + l.x, z: RES.z + l.z, heading: Math.atan2(ax.x - o.x, ax.z - o.z) };
}
