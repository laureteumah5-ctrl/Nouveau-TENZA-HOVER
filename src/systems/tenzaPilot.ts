// TENZA PILOT's switch: only with the Elite Ultra insurance (says so otherwise).
import { hasTenzaPilot } from '../game/engine/PilotRide';
import type { GameState } from '../types';
import { notify, tr } from './GameRules';

export function toggleTenzaPilot(s: GameState): GameState {
  if (!hasTenzaPilot(s)) return notify({ ...s, tenzaPilot: false }, tr(s, 'n_tp_locked'), 'warning');
  const on = !s.tenzaPilot;
  return notify({ ...s, tenzaPilot: on }, tr(s, !on ? 'n_tp_off' : s.isAutopilotOn ? 'n_tp_on' : 'n_tp_on_later'), on ? 'success' : 'info');
}
