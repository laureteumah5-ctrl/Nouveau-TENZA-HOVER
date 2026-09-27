// Lets UI components (minimap, big map) query the running engine without
// prop drilling. Set by Game3D's onReady.
import type { GameEngine } from '../game/engine/GameEngine';

let current: GameEngine | null = null;

export function setEngine(e: GameEngine | null) {
  current = e;
}

export function getEngine(): GameEngine | null {
  return current;
}
