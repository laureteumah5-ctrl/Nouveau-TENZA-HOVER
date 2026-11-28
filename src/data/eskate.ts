// TENZA E-SKATE: an electric skateboard (four motorised wheels, a power
// button on the deck, a wireless X-REMOTE). Pure rules (no three.js): its
// modes, the power-on / power-off sequence, the remote and its radio link,
// the throttle wheel, the direction button. The engine, the HUD, the shop and
// the tests read them. (Gameplay values, not real-world performance claims.)

/** Id of the e-skate in HOVERBOARD_MODELS. */
export const ESKATE_ID = 17;

export type SkateMode = 'eco' | 'street' | 'sport';
/** The game's drive modes (V) map onto the skate's: standard is STREET. */
export const skateModeOf = (driving: 'eco' | 'standard' | 'sport' | undefined): SkateMode =>
  driving === 'eco' ? 'eco' : driving === 'sport' ? 'sport' : 'street';
export const drivingModeOf = (m: SkateMode): 'eco' | 'standard' | 'sport' => (m === 'street' ? 'standard' : m);
/** Top speed (km/h) and how briskly it pulls (× the board's acceleration) in each mode. */
export const SKATE_MODES: Record<SkateMode, { kmh: number; accel: number; label: string }> = {
  eco: { kmh: 15, accel: 0.55, label: 'ECO' },
  street: { kmh: 35, accel: 1, label: 'STREET' },
  sport: { kmh: 55, accel: 1.45, label: 'SPORT' },
};
export const nextSkateMode = (m: SkateMode): SkateMode => (m === 'eco' ? 'street' : m === 'street' ? 'sport' : 'eco');
/** Backwards (the direction button): never faster than this (km/h). */
export const SKATE_REVERSE_KMH = 8;

/** Hold E (or the power button) this long to switch the board on or off (s). */
export const POWER_HOLD = 1;
/** A press shorter than this is a tap (get on / off the board) (s). */
export const TAP_MAX = 0.4;
/** Power-on: button lit at once, the LEDs coming on one after the other, then BOARD READY (s). */
export const BOOT_TIME = 1.6;
/** Power-off: the LEDs going out (s). */
export const SHUTDOWN_TIME = 0.9;
/** The board can only be switched off standing still (m/s). */
export const STILL = 0.4;

export type BoardPower = 'off' | 'booting' | 'on' | 'shutting';
export interface PowerState {
  phase: BoardPower;
  /** Time in the phase (s). */
  t: number;
}
/** LEDs lit (0 … 1) at this point of the power sequence: they come on progressively, go out quicker. */
export function ledLevel(p: PowerState): number {
  if (p.phase === 'on') return 1;
  if (p.phase === 'off') return 0;
  if (p.phase === 'booting') return Math.max(0, Math.min(1, (p.t - 0.15) / (BOOT_TIME - 0.35)));
  return Math.max(0, 1 - p.t / SHUTDOWN_TIME);
}
/** The power button's light (0 … 1): lit as soon as it is pressed in. */
export function buttonLight(p: PowerState, held: number): number {
  if (p.phase === 'off') return Math.min(1, held / POWER_HOLD) * 0.6;
  if (p.phase === 'shutting') return Math.max(0, 1 - p.t / (SHUTDOWN_TIME * 0.6));
  return 1;
}
/** One step of the power sequence: booting becomes on, shutting becomes off. */
export function stepPower(p: PowerState, dt: number): { state: PowerState; ready: boolean; off: boolean } {
  const t = p.t + dt;
  if (p.phase === 'booting' && t >= BOOT_TIME) return { state: { phase: 'on', t: 0 }, ready: true, off: false };
  if (p.phase === 'shutting' && t >= SHUTDOWN_TIME) return { state: { phase: 'off', t: 0 }, ready: false, off: true };
  return { state: { phase: p.phase, t }, ready: false, off: false };
}
/**
 * The power button held `held` s: on when off; off when on and the board
 * stands still (else refused: 'moving').
 */
export function pressPower(p: PowerState, held: number, speed: number): { state: PowerState; result: 'none' | 'on' | 'off' | 'moving' } {
  if (held < POWER_HOLD) return { state: p, result: 'none' };
  if (p.phase === 'off') return { state: { phase: 'booting', t: 0 }, result: 'on' };
  if (p.phase === 'on') {
    if (Math.abs(speed) > STILL) return { state: p, result: 'moving' };
    return { state: { phase: 'shutting', t: 0 }, result: 'off' };
  }
  return { state: p, result: 'none' };
}

// --- The X-REMOTE and its radio link -------------------------------------------------------------
export type Link = 'disconnected' | 'connecting' | 'connected' | 'low';
/** Pairing takes this long once the remote and the board are both on (s). */
export const CONNECT_TIME = 1.4;
/** The remote's range: a weak signal beyond LOW_RANGE m from the board, lost beyond MAX_RANGE m. */
export const LOW_RANGE = 14;
export const MAX_RANGE = 28;

export interface LinkState {
  link: Link;
  /** Time spent pairing (s). */
  t: number;
}
/**
 * The radio link after dt s: nothing while the remote or the board is off
 * (or out of range); pairing (CONNECTING) when both are on and in range,
 * CONNECTED after CONNECT_TIME, LOW SIGNAL far from the board (the board
 * still answers), DISCONNECTED out of range (it re-pairs on the way back).
 */
export function stepLink(l: LinkState, dt: number, o: { remoteOn: boolean; boardOn: boolean; distance: number }): LinkState {
  if (!o.remoteOn || !o.boardOn || o.distance > MAX_RANGE) return { link: 'disconnected', t: 0 };
  if (l.link === 'disconnected' || l.link === 'connecting') {
    const t = l.t + dt;
    return t >= CONNECT_TIME ? { link: o.distance > LOW_RANGE ? 'low' : 'connected', t: 0 } : { link: 'connecting', t };
  }
  return { link: o.distance > LOW_RANGE ? 'low' : 'connected', t: 0 };
}
/** Signal strength 0 … 4 bars (shown on the remote). */
export function signalBars(link: Link, distance: number): number {
  if (link === 'disconnected') return 0;
  if (link === 'connecting') return 1;
  return Math.max(1, Math.min(4, Math.round(4 - (distance / MAX_RANGE) * 3.5)));
}
/** The remote may drive the board (accelerate): connected, or a weak but live signal. */
export const canAccelerate = (link: Link) => link === 'connected' || link === 'low';

/**
 * The throttle wheel (-1 … 1: forwards accelerates, backwards brakes) turned
 * into what the board does: no acceleration without the link (the board
 * then brakes gently on its own, as a real one does when the signal is lost),
 * braking always works; the direction button chooses forwards or backwards.
 */
export function skateDrive(wheel: number, link: Link, dir: 1 | -1): { throttle: number; brake: number; failsafe: boolean } {
  const live = canAccelerate(link);
  const fwd = Math.max(0, wheel), brake = Math.max(0, -wheel);
  if (!live) return { throttle: 0, brake: Math.max(brake, 0.25), failsafe: true };
  return { throttle: fwd * dir, brake, failsafe: false };
}
/** The direction button: only standing still. */
export const flipDirection = (dir: 1 | -1, speed: number): 1 | -1 | null => (Math.abs(speed) <= STILL ? (-dir as 1 | -1) : null);

/** Riding stance: regular (left foot in front) or goofy (right foot in front). */
export type Stance = 'regular' | 'goofy';

/** What the rider chose for the e-skate (saved): stance, LED strips, the remote switched on. */
export interface SkateSettings {
  stance: Stance;
  ledsOn: boolean;
  remoteOn: boolean;
}
export const DEFAULT_SKATE: SkateSettings = { stance: 'regular', ledsOn: true, remoteOn: true };
export const skateSettingsOf = (v: Partial<SkateSettings> | null | undefined): SkateSettings => ({
  stance: v?.stance === 'goofy' ? 'goofy' : 'regular',
  ledsOn: v?.ledsOn !== false,
  remoteOn: v?.remoteOn !== false,
});

/** What the HUD's X-REMOTE shows (sent with each tick while the e-skate is the board). */
export interface SkateTelemetry {
  power: BoardPower;
  link: Link;
  bars: number;
  dir: 1 | -1;
  mode: SkateMode;
  remoteOn: boolean;
  ledsOn: boolean;
  stance: Stance;
  /** Distance to the board (m) and the trip on it (km). */
  distance: number;
  tripKm: number;
  /** Holding E / the power button: 0 … 1 of the second it takes. */
  hold: number;
}
