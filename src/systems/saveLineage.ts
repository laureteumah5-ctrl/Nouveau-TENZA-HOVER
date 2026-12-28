// Which save of an account goes on: this device's or the online one?
// Every save sent online has a number, and carries the numbers it was built
// on. A device keeps the ones it sent or received (`Step`): it then knows
// whether the online save continues its own, the other way round, or whether
// both were played on their own since — only then is the player asked. The
// clocks of the devices are never compared.
import type { GameState } from '../types';
import type { SavePayload } from './CloudAccounts';
import { sha256Hex } from './AccountSystem';

/** A save this device sent or received, and what there was in it. */
export interface Step {
  id: string;
  /** Mark of the progression ('': received inside another one; '*': sent before the marks existed). */
  h: string;
  play: number;
  odo: number;
  money: number;
  own: string;
  /** The server has it for sure. */
  ok?: boolean;
}

/** What is left to one device: its graphics, its volume, its controls. */
const DEVICE_STATE = ['performanceMode', 'maxNpcTraffic', 'physicsDebug'] as const;
const DEVICE_SETTINGS = [
  'masterVolume', 'sfxVolume', 'cameraSensitivity', 'invertY', 'maxPedestrians', 'showControlsHint', 'showFps', 'mouseLook', 'mouseControls', 'speedFx',
  'touchControls', 'touchSteering', 'touchAutoAccel', 'touchSensitivity', 'touchLeftHanded', 'touchHaptics', 'touchTutorialSeen', 'touchHintRuns', 'qualityChosen',
  'touchpadControls', 'touchpadSensitivity', 'touchpadScrollUpAccelerates', 'touchpadSteerReturn', 'touchpadTutorialSeen', 'touchpadHintRuns', 'touchpadPromptAnswered',
  'classicHudButtons', 'phonePausesSolo',
];
/** What moves by itself, in a game left open that nobody plays. */
const BY_ITSELF = [
  'lastActiveTimestamp', 'timeOfDay', 'currentInGameDay', 'weather', 'blizzardSince', 'totalPlayTimeSec', 'subscriptionPlayTimeMinutes', 'music',
  'phoneBattery', 'currentBatteryKm', 'hoverboardBatteries', 'wanted', 'playerPosition', 'playerRotation', 'playerHealth',
];

type Loose = Record<string, unknown>;
const isObj = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v);
const stateOf = (s: SavePayload): Loose => (isObj(s.state) ? s.state : {});
const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const list = (v: unknown) => (Array.isArray(v) ? v : []);

/** The same text for the same content (the database puts the keys in another order). */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => stable(x ?? null)).join()}]`;
  if (!isObj(v)) return JSON.stringify(v ?? null);
  return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join()}}`;
}
const short = (text: string) => sha256Hex(text).slice(0, 16);

/** Mark of a progression: the same as long as nobody plays. */
export function markOf(save: SavePayload): string {
  const s: Loose = { ...stateOf(save) };
  for (const k of [...BY_ITSELF, ...DEVICE_STATE]) delete s[k];
  const kept = isObj(s.settings) ? Object.entries(s.settings).filter(([k]) => !DEVICE_SETTINGS.includes(k)) : [];
  if (kept.length) s.settings = Object.fromEntries(kept);
  else delete s.settings;
  return short(stable(s));
}
/** What the player has for good: boards, accessories, home, upgrades… */
function ownedMark(s: Loose): string {
  const sorted = (k: string) => list(s[k]).map(String).sort();
  return short(stable([sorted('ownedHoverboardIds'), sorted('ownedAccessoryIds'), sorted('ownedChargerIds'), sorted('unlockedLooks'), sorted('redeemedCodes'), s.boardUpgrades ?? null, s.ownedHome ?? null, isObj(s.supporter)]));
}

/** What a save holds, in a few numbers (to compare, and to show the player). */
export interface SaveSummary { money: number; km: number; boards: number; playSec: number; home: boolean; at: number; device: string }
export function summaryOf(save: SavePayload): SaveSummary {
  const s = stateOf(save);
  return { money: n(s.money), km: n(s.totalOdometerKm), boards: list(s.ownedHoverboardIds).length, playSec: n(s.totalPlayTimeSec), home: s.ownedHome != null, at: n(save.savedAt), device: typeof save.device === 'string' ? save.device.slice(0, 60) : '' };
}

export function stepOf(id: string, save: SavePayload, ok = false): Step {
  const s = stateOf(save);
  return { id, h: markOf(save), play: n(s.totalPlayTimeSec), odo: n(s.totalOdometerKm), money: n(s.money), own: ownedMark(s), ...(ok ? { ok } : {}) };
}
const bare = (id: string, h = ''): Step => ({ id, h, play: 0, odo: 0, money: 0, own: '', ok: true });

/** The numbers a save online was built on, its own last (`savedAt`: server time, its number when it has none). */
export const idsOf = (save: SavePayload, savedAt: number): string[] => {
  const ids = list(save.trail).filter((x): x is string => typeof x === 'string' && x.length < 40);
  return ids.length ? ids : [`s${savedAt}`];
};
/** What this device knows of its account's saves (a link made before the numbers: the last save it saw). */
export const trailOf = (link: { trail?: Step[]; seen: number }): Step[] => link.trail ?? (link.seen > 0 ? [bare(`s${link.seen}`, '*')] : []);

const KEEP = 40;
/** One more step; those without an answer are few (the last ones). */
export function addStep(trail: Step[], step: Step): Step[] {
  const waiting = trail.filter((x) => !x.ok).slice(-3);
  return [...trail.filter((x) => x.ok || waiting.includes(x)), step].slice(-KEEP);
}
/** After an online save was met: its numbers, then this device's; `mine`: what this device now has of it. */
export function joinTrail(trail: Step[], ids: string[], mine?: SavePayload): Step[] {
  const known = new Map(trail.map((x) => [x.id, x]));
  const top = ids[ids.length - 1];
  const theirs = ids.map((id) => (id === top && mine ? stepOf(id, mine, true) : { ...(known.get(id) ?? bare(id)), ok: true }));
  return [...theirs, ...(mine ? [] : trail.filter((x) => !ids.includes(x.id)))].slice(-KEEP);
}

/** Next to nothing done since this step: a minute or two of play, or a game left open. */
function near(save: SavePayload, a: Step): boolean {
  if (a.h === '*') return true;
  const s = stateOf(save);
  return ownedMark(s) === a.own && (n(s.totalPlayTimeSec) - a.play <= 120 || (n(s.totalOdometerKm) - a.odo < 0.1 && n(s.money) <= a.money + 0.5));
}
const blank = (save: SavePayload) => {
  const s = summaryOf(save);
  return s.playSec < 120 && s.km < 1 && s.boards <= 1 && !s.home;
};

export type Meeting = 'same' | 'keep' | 'take' | 'ask';
/**
 * This device's save meets the online one: the same, this one goes on
 * (`keep`), the online one goes on (`take`), or the player says (`ask`).
 * `quiet`: the game just opened, or nobody plays here.
 */
export function meet(mine: SavePayload, trail: Step[], online: SavePayload, savedAt: number, quiet: boolean): Meeting {
  if (markOf(mine) === markOf(online)) return 'same';
  const ids = idsOf(online, savedAt);
  const common = [...trail].reverse().find((x) => ids.includes(x.id));
  if (common) {
    if (common.id === ids[ids.length - 1]) return 'keep';
    return markOf(mine) === common.h || (quiet && near(mine, common)) ? 'take' : 'ask';
  }
  if (blank(online)) return blank(mine) ? 'same' : 'keep';
  if (blank(mine)) return 'take';
  return near(mine, stepOf('', online)) && near(online, stepOf('', mine)) ? 'same' : 'ask';
}

/** The save given up has something the other one has not. */
export function hasMore(given: SavePayload, kept: SavePayload): boolean {
  const a = summaryOf(given), b = summaryOf(kept);
  return a.km > b.km + 0.5 || a.playSec > b.playSec + 120 || a.boards > b.boards || (a.home && !b.home) || a.money > b.money + 100;
}

/** A save from another device, with this device's own graphics, volume and controls. */
export function forThisDevice(save: SavePayload, here: Partial<GameState>): SavePayload {
  const s: Loose = { ...stateOf(save) }, own = here as Loose;
  for (const k of DEVICE_STATE) {
    if (own[k] !== undefined) s[k] = own[k];
    else delete s[k];
  }
  const set: Loose = isObj(s.settings) ? { ...s.settings } : {}, mine: Loose = isObj(own.settings) ? own.settings : {};
  for (const k of DEVICE_SETTINGS) {
    if (mine[k] !== undefined) set[k] = mine[k];
    else delete set[k];
  }
  return { ...save, state: { ...s, settings: set } };
}
