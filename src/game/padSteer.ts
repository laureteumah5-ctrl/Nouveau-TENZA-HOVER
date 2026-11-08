// Laptop touchpad: where the virtual handlebar is (-1 … 1, null when it is not
// in use), written by the engine each frame for its gauge on the HUD (which
// moves its marker without re-rendering).
let value: number | null = null;
const frameListeners = new Set<() => void>();
const presentListeners = new Set<() => void>();

export const padSteer = {
  get value(): number | null {
    return value;
  },
  get present(): boolean {
    return value !== null;
  },
  set(v: number | null) {
    const was = value !== null;
    if (v === value) return;
    value = v;
    frameListeners.forEach((l) => l());
    if (was !== (v !== null)) presentListeners.forEach((l) => l());
  },
  onFrame(l: () => void): () => void {
    frameListeners.add(l);
    return () => frameListeners.delete(l);
  },
  onPresent(l: () => void): () => void {
    presentListeners.add(l);
    return () => presentListeners.delete(l);
  },
};
