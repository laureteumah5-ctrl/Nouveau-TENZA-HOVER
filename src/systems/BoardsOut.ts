// Boards out at once: besides the equipped one, up to MAX_BOARDS_OUT of one's
// other boards (all of them with the Supporter Pack) can be set down in the
// world (TENZA app › Remote), each where it was put. On foot, E at one swaps it with the equipped board, which stays
// out where it was parked. Pure rules: the engine draws and drives them.
import type { GameState } from '../types';
import { equipHoverboard } from './GameRules';
import { isSupporter } from './Supporter';

export interface BoardOut {
  id: number;
  x: number;
  z: number;
  heading: number;
}

export const MAX_BOARDS_OUT = 3;

/** How many boards may be out: 3, or every other board owned with the Supporter Pack. */
export function maxBoardsOut(s: GameState): number {
  return isSupporter(s) ? Math.max(MAX_BOARDS_OUT, s.ownedHoverboardIds.length - 1) : MAX_BOARDS_OUT;
}

export type SpawnBlock = 'max' | 'equipped' | 'out' | 'unowned' | 'testDrive';

export function boardsOutOf(s: GameState): BoardOut[] {
  return s.boardsOut ?? [];
}

/** Owned boards that can still be set down (not ridden, not out yet). */
export function spawnableBoards(s: GameState): number[] {
  const out = new Set(boardsOutOf(s).map((b) => b.id));
  return s.ownedHoverboardIds.filter((id) => id !== s.equippedHoverboardId && !out.has(id));
}

/** Why `id` cannot be set down now, or null. */
export function spawnBlock(s: GameState, id: number): SpawnBlock | null {
  if (s.testDrive) return 'testDrive';
  if (!s.ownedHoverboardIds.includes(id)) return 'unowned';
  if (id === s.equippedHoverboardId) return 'equipped';
  const out = boardsOutOf(s);
  if (out.some((b) => b.id === id)) return 'out';
  if (out.length >= maxBoardsOut(s)) return 'max';
  return null;
}

const finite = (p: { x: number; z: number; heading: number }) => Number.isFinite(p.x) && Number.isFinite(p.z) && Number.isFinite(p.heading);

export function spawnBoard(s: GameState, id: number, pose: { x: number; z: number; heading: number }): GameState {
  if (spawnBlock(s, id) || !finite(pose)) return s;
  return { ...s, boardsOut: [...boardsOutOf(s), { id, x: pose.x, z: pose.z, heading: pose.heading }] };
}

/** Back to the garage (the list only: it waits on its rack at home). */
export function storeBoard(s: GameState, id: number): GameState {
  const out = boardsOutOf(s);
  if (!out.some((b) => b.id === id)) return s;
  return { ...s, boardsOut: out.filter((b) => b.id !== id) };
}

/**
 * On foot at a board that is out: it becomes the equipped one (its own
 * battery and parts), and the board ridden until now stays out at
 * `equippedPose` (where it was parked). Null when not possible.
 */
export function swapOutBoard(s: GameState, id: number, equippedPose: { x: number; z: number; heading: number }): GameState | null {
  if (s.isMounted || s.testDrive || !finite(equippedPose)) return null;
  const out = boardsOutOf(s);
  if (!out.some((b) => b.id === id) || !s.ownedHoverboardIds.includes(id)) return null;
  const prev = s.equippedHoverboardId;
  const next = equipHoverboard(s, id);
  if (next.equippedHoverboardId !== id) return null;
  const rest = out.filter((b) => b.id !== id);
  rest.push({ id: prev, x: equippedPose.x, z: equippedPose.z, heading: equippedPose.heading });
  return { ...next, boardsOut: rest };
}

/** New places of the boards out (driven with the remote); unknown ids are ignored. */
export function moveBoardsOut(s: GameState, poses: BoardOut[]): GameState {
  const out = boardsOutOf(s);
  let changed = false;
  const next = out.map((b) => {
    const p = poses.find((q) => q.id === b.id);
    if (!p || !finite(p) || (p.x === b.x && p.z === b.z && p.heading === b.heading)) return b;
    changed = true;
    return { id: b.id, x: p.x, z: p.z, heading: p.heading };
  });
  return changed ? { ...s, boardsOut: next } : s;
}

/** A saved (or edited) list cleaned: owned boards only, not the equipped one, once each, at most `max` (the first ones kept). */
export function sanitizeBoardsOut(raw: unknown, owned: number[], equipped: number, max = MAX_BOARDS_OUT): BoardOut[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const out: BoardOut[] = [];
  for (const v of raw) {
    if (out.length >= max) break;
    if (!v || typeof v !== 'object') continue;
    const r = v as Record<string, unknown>;
    const id = r.id, x = r.x, z = r.z, h = r.heading;
    if (typeof id !== 'number' || !Number.isInteger(id) || !owned.includes(id) || id === equipped || seen.has(id)) continue;
    if (typeof x !== 'number' || typeof z !== 'number' || typeof h !== 'number' || !Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(h)) continue;
    seen.add(id);
    out.push({ id, x, z, heading: h });
  }
  return out;
}

/** The state's list cleaned (after a sale, a switch from the garage, the Supporter Pack withdrawn: back to 3…); the same object when nothing changes. */
export function cleanBoardsOut(s: GameState): GameState {
  const out = boardsOutOf(s);
  const clean = sanitizeBoardsOut(out, s.ownedHoverboardIds, s.equippedHoverboardId, maxBoardsOut(s));
  if (clean.length === out.length) return s;
  return { ...s, boardsOut: clean };
}
