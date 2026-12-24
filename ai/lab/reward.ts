// What the pilot is paid for (TENZA PILOT AI). All the numbers in one place:
// each training run writes them down with its results.
export const REWARD = {
  /** Per decision, at the speed allowed (going back costs as much). */
  progress: 0.1,
  /** Quick but never over: per (speed / speed allowed)², whole at the speed allowed, gone 5 % over it.
   *  (`progress` is paid by the metre: slow or quick, a trip was worth the same.) */
  pace: 0.08,
  /** Behind someone: at the distance asked for (src/ai/follow.ts), taken back when 30 % too close or worse. `pace` is then
   *  counted from their speed: nothing is lost by staying behind. */
  keep: 0.08,
  /** Over the speed allowed: per share over it (from 2 %: 5 to 10 % over used to be free, and even paid). */
  overspeed: 0.6,
  /** Off the line: per (offset / free width)², and per share of the free width up to a half (it kept 30 cm off). */
  offset: 0.02,
  centre: 0.05,
  /** Jerky: per squared change of the steering, of the pedals. */
  steerJerk: 0.2,
  driveJerk: 0.006,
  /** Swaying: per m/s sideways on a straight road with nobody to go round (it moved about its line for nothing, and players saw it). */
  sway: 0.12,
  /** Leaning: per g over 0.5, per share of the balance used over 0.4. */
  lateral: 0.1,
  balance: 0.1,
  /** About to hit something straight ahead (under 1.6 s at this speed). */
  danger: 0.2,
  /** The guard had to brake for it (only when it rides with the guard). 0.05 was too little: a candidate good at everything else leaned on it twice as often. */
  guard: 0.4,
  /** Standing still with nothing to wait for: no light, nobody in the way (the first model froze in front of people standing beside the road). */
  idle: 0.1,
  /** On its way to pass within 0.9 m of someone or of a vehicle in the next 2.5 s: more when closer and sooner. */
  near: 0.4,
  /** Once. (Raised by a third with `pace`: riding quicker must not make a hit a better deal.) Waiting 3 s costs 3 points: with the first numbers (-16 for a person) a risk of
   *  one in ten paid off, and the pilot did take it. Now it has to be under one in thirty.
   *  (Raised again after candidate 7: one person hit in 6000 trips is still one too many.)
   *  Out of the lane and never arriving cost more since a trip is worth more (`keep`): still less than hitting someone or a vehicle. */
  arrived: 10,
  crash: -40,
  hitVehicle: -110,
  hitPerson: -150,
  fell: -53,
  offTrack: -50,
  ranRed: -27,
  tooLong: -35,
} as const;
