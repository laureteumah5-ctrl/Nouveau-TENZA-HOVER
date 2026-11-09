// First person, phone out: where the screen of the 3D phone held in front of
// the eyes is on the page (CSS px), so the phone's interface is drawn right on
// it. The engine writes it each frame (the same object, nothing allocated);
// the phone (React) follows it without re-rendering, and only hears when it
// starts or stops being there.

export interface FpScreenRect {
  /** Top left corner, size (px). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** 0 … 1: how far the phone is out (the interface fades in with it). */
  alpha: number;
}

let rect: FpScreenRect | null = null;
const frameListeners = new Set<() => void>();
const presentListeners = new Set<() => void>();

export const fpPhoneScreen = {
  get rect(): FpScreenRect | null {
    return rect;
  },
  /** The 3D phone's screen is in front of the eyes now. */
  get present(): boolean {
    return rect !== null;
  },
  set(r: FpScreenRect | null) {
    const was = rect !== null;
    rect = r;
    frameListeners.forEach((l) => l());
    if (was !== (r !== null)) presentListeners.forEach((l) => l());
  },
  /** Called each frame the rectangle is written. */
  onFrame(l: () => void): () => void {
    frameListeners.add(l);
    return () => frameListeners.delete(l);
  },
  /** Called when it appears or goes away (useSyncExternalStore). */
  onPresent(l: () => void): () => void {
    presentListeners.add(l);
    return () => presentListeners.delete(l);
  },
};
