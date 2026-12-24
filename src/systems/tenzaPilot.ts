// TENZA PILOT's switch: only with the Elite Ultra insurance (says so otherwise);
// and its panel "what the AI sees", opened and closed.
import { hasTenzaPilot } from '../game/engine/PilotRide';
import type { GameState } from '../types';
import { notify, tr } from './GameRules';

export function toggleTenzaPilot(s: GameState): GameState {
  if (!hasTenzaPilot(s)) return notify({ ...s, tenzaPilot: false }, tr(s, 'n_tp_locked'), 'warning');
  const on = !s.tenzaPilot;
  return notify({ ...s, tenzaPilot: on }, tr(s, !on ? 'n_tp_off' : s.isAutopilotOn ? 'n_tp_on' : 'n_tp_on_later'), on ? 'success' : 'info');
}

/** TENZA PILOT is asked for, and allowed. */
export const pilotOn = (s: GameState) => hasTenzaPilot(s) && Boolean(s.tenzaPilot);
export const togglePilotView = (s: GameState): GameState => ({ ...s, settings: { ...s.settings!, pilotView: !s.settings?.pilotView } });
