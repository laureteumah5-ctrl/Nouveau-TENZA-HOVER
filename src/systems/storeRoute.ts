// « Aller au TENZA Store »: the waypoint before the entrance of the nearest
// store (the map, the TENZA app, NaviCity); the autopilot drives there like to
// any waypoint.
import type { GameState } from '../types';
import { nearestStore, storeWaypoint } from '../data/store';
import { notify, tr } from './GameRules';

export function routeToNearestStore(s: GameState): GameState {
  const p = s.playerPosition ?? { x: 0, z: 0 };
  const { store } = nearestStore(p.x, p.z);
  return notify({ ...s, pinnedWaypoint: storeWaypoint(store) }, tr(s, 'st_n_route', { name: store.name }), 'success');
}
