// What the pilot is paid for (TENZA PILOT AI). All the numbers in one place:
// each training run writes them down with its results.
export const REWARD = {
  /** Per decision, at the speed allowed (going back costs as much). */
  progress: 0.1,
  /** Over the speed allowed: per share over it (from 5 %). */
  overspeed: 0.3,
  /** Off the line: per (offset / free width)². */
  offset: 0.02,
  /** Jerky: per squared change of the steering, of the pedals. */
  steerJerk: 0.03,
  driveJerk: 0.006,
  /** Leaning: per g over 0.5, per share of the balance used over 0.4. */
  lateral: 0.1,
  balance: 0.1,
  /** About to hit something (under 1.2 s at this speed). */
  danger: 0.08,
  /** Once: */
  arrived: 10,
  crash: -10,
  hitVehicle: -12,
  hitPerson: -16,
  fell: -12,
  offTrack: -10,
  ranRed: -6,
  tooLong: -8,
} as const;
