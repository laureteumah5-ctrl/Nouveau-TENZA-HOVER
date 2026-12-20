// My home's front door (locked to the other players or not, kept on this
// device) and, online, the other player's home I am at (its owner, whether
// their TV is on): read by the engine, the HUD, the TV and the multiplayer.

const LOCK_KEY = 'tenza-home-locked';

export interface HomeHere {
  id: number;
  code: string;
  name: string;
  locked: boolean;
  tv: boolean;
}

let locked = (() => {
  try {
    return localStorage.getItem(LOCK_KEY) !== '0';
  } catch {
    return true;
  }
})();
let here: HomeHere | null = null;
/** At my home (on its lot), and its garage door wanted open: written by the engine. */
let atHome = false;
let garageOpen = false;
/** A garage order from the phone, for the engine. */
let garageOrder: boolean | null = null;
/** The last rings at my door (newest first). */
let bells: { name: string; at: number }[] = [];
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

export const homeShare = {
  /** My front door locked to the others (locked at first). */
  get locked(): boolean {
    return locked;
  },
  setLocked(on: boolean) {
    if (on === locked) return;
    locked = on;
    try {
      localStorage.setItem(LOCK_KEY, on ? '1' : '0');
    } catch {
      // (not kept: private window)
    }
    tell();
  },
  /** Another player's home I am at (online, its owner in my world), or null. */
  get here(): HomeHere | null {
    return here;
  },
  setHere(h: HomeHere | null) {
    if (h === here || (h && here && h.id === here.id && h.code === here.code && h.name === here.name && h.locked === here.locked && h.tv === here.tv)) return;
    here = h;
    tell();
  },
  /** At my home; its garage open (the engine, each frame). */
  get atHome(): boolean {
    return atHome;
  },
  get garageOpen(): boolean {
    return garageOpen;
  },
  setMine(at: boolean, garage: boolean) {
    if (at === atHome && garage === garageOpen) return;
    atHome = at;
    garageOpen = garage;
    tell();
  },
  /** The phone opens or shuts my garage (done by the engine, at home). */
  orderGarage(open: boolean) {
    garageOrder = open;
  },
  takeGarageOrder(): boolean | null {
    const o = garageOrder;
    garageOrder = null;
    return o;
  },
  get bells(): readonly { name: string; at: number }[] {
    return bells;
  },
  rang(name: string, at = Date.now()) {
    bells = [{ name, at }, ...bells].slice(0, 5);
    tell();
  },
  subscribe(l: () => void): () => void {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};
