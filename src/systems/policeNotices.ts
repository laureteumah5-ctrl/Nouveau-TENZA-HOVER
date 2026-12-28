// What happens with the police (engine/PoliceSystem), told to the player: the
// notices (stars only: no fine before the arrest), and the arrest with its fine (systems/Hospital's bills: paid now,
// or a debt growing by 12 % a game day).
import type { GameState } from '../types';
import type { PoliceEvent } from '../game/engine/PoliceSystem';
import { notify, tr } from './GameRules';
import { deferBill, fineBill } from './Hospital';
import { audioEngine } from '../utils/audio';
import { fmtSpeed } from '../utils/units';

const starText = (n: number) => '★'.repeat(n);

export function applyPolice(s: GameState, e: PoliceEvent): GameState {
  switch (e.type) {
    case 'offence':
      return notify(s, tr(s, `n_police_${e.offence}`, { stars: starText(e.stars), speed: fmtSpeed(e.kmh ?? 0), limit: fmtSpeed(e.limit ?? 0) }), 'danger');
    case 'lost':
      return notify(s, tr(s, 'n_police_lost'), 'info');
    case 'patrol':
      return notify(s, tr(s, 'n_police_patrol'), 'warning');
    case 'all':
      return notify(s, tr(s, 'n_police_all'), 'danger');
    case 'spotted':
      return notify(s, tr(s, 'n_police_spotted', { stars: starText(e.stars) }), 'danger');
    case 'found':
      return notify(s, tr(s, 'n_police_found', { stars: starText(e.stars) }), 'danger');
    case 'over':
      return notify(s, tr(s, 'n_police_over'), 'success');
    case 'arrested': {
      const bill = fineBill({ fine: e.fine, offences: e.offences }, e.stars);
      const next: GameState = { ...s, isAutopilotOn: false, isCruiseControlOn: false, isLaneKeepOn: false };
      // (another bill waits for its answer: this one goes straight to the debts)
      if (s.pendingBill) return { ...deferBill({ ...next, pendingBill: bill }), pendingBill: s.pendingBill };
      return { ...next, pendingBill: bill };
    }
  }
}

export function onPolice(e: PoliceEvent, setGameState: (f: (p: GameState) => GameState) => void) {
  if (e.type === 'arrested') audioEngine.playBuzzer();
  else if (e.type === 'over' || e.type === 'lost') audioEngine.playChime();
  setGameState((p) => applyPolice(p, e));
}
