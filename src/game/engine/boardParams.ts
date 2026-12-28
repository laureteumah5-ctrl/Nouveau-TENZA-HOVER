// What a board can do right now (thrust, brakes, steering, grip…), from its data
// sheet, the drive mode, its wear, the rider's gear and the ground. One place for
// the game and for the training lab of TENZA PILOT AI (ai/lab), so a pilot learns
// on the boards the players ride.
import type { HoverboardModel } from '../../types';
import type { DriveModeProfile, GameplayModifiers } from '../../utils/stats';
import type { BoardParams } from './HoverboardPhysics';
import { hoverLift } from './hoverLift';

export interface BoardParamsInput {
  board: HoverboardModel;
  mode: DriveModeProfile;
  mods: GameplayModifiers;
  /** Top speed now (m/s): mode, wear, dirt and overdrive included. */
  maxSpeed: number;
  /** The e-skate: its mode's push and its reverse speed (m/s); null for the other boards. */
  skate: { accel: number; reverse: number } | null;
  overdrive: boolean;
  /** Grip left by the snow, the mud and the water (see groundGrip), by the rain, by the fog. */
  mu: number;
  rainGrip: number;
  fogGrip: number;
  /** Ice under the board as it feels it (0 … 1): it brakes less and carries on where it was going (none: as on any other ground). */
  ice?: number;
  /** Height it always stands at (wheels, damaged levitation…), or null: it floats, higher with speed. */
  fixedHeight: number | null;
  /** Rated floating height (m), wear included. */
  ratedHover: number;
  speed: number;
  extraKg: number;
  gyro: boolean;
  antiFall: boolean;
  /** Overall condition and condition of the levitation (0 … 100). */
  health: number;
  levitation: number;
}

export function boardParams(o: BoardParamsInput): BoardParams {
  const { board, mode, mods, maxSpeed, mu, rainGrip, skate } = o;
  const accelLevel = board.accelerationLevel ?? 5;
  const handling = board.handlingLevel ?? 7;
  const tAccel = (2.4 + board.maxSpeedKmh / 70) * (1.25 - accelLevel * 0.05);
  const wheeled = Boolean(board.wheelInches);
  return {
    maxSpeed,
    // (backwards is as good as forwards; the e-skate's direction button: a walking pace)
    reverseMax: skate ? skate.reverse : maxSpeed,
    // (on snow and mud the thrust and the brakes can only use the grip there is)
    accel: (skate ? (35 / 3.6 / tAccel) * skate.accel : (maxSpeed / tAccel) * mode.accelMult) * mods.thrustMult * (o.overdrive ? 1.7 : 1) * (0.45 + 0.55 * mu),
    brakeDecel: (6 + accelLevel * 0.8) * mode.brakeMult * (0.85 + 0.15 * rainGrip) * (0.4 + 0.6 * mu) * (1 - 0.4 * (o.ice ?? 0)),
    steerRate: (1.9 + handling * 0.08) * mode.steerMult * mods.steeringMult * (0.75 + 0.25 * mu),
    grip: (5 + handling * 0.35) * rainGrip * o.fogGrip * (o.overdrive ? 0.85 : 1) * mu * mu,
    hoverHeight: o.fixedHeight ?? Math.max(0.03, o.ratedHover * hoverLift(o.speed, maxSpeed)),
    jumpVelocity: wheeled ? 3.4 : 5.5 + 1.8 * (board.jumpHeightMultiplier ?? 1.5),
    mass: (board.weightKg ?? 5) + 75 + o.extraKg,
    stabilization: o.gyro ? 14 + (o.antiFall ? 4 : 0) : 2,
    balanceTolerance: 1 + mods.balanceTolerance,
    fallImmune: mods.fallImmunity || mods.indestructible,
    instability: mods.indestructible ? 0 : Math.max(0, 1 - o.health / 40) + (o.levitation < 25 ? 0.3 : 0),
    airControl: 0.3,
    wheeled,
    ...(o.ice ? { hold: 1 - 0.72 * o.ice } : {}),
  };
}
