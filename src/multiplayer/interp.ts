// Smooth motion of the other riders: their positions arrive ~12 times a
// second, a little irregularly; each one is drawn slightly in the past
// (DELAY) between the two samples around that moment, and carried on along
// its heading for a short while when the next sample is late.

export interface RideSample {
  /** Local arrival time (ms). */
  at: number;
  x: number;
  y: number;
  z: number;
  h: number;
  sp: number;
}

export const INTERP_DELAY = 140; // ms
const MAX_EXTRAPOLATE = 350; // ms
const KEEP = 12;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class RideBuffer {
  private samples: RideSample[] = [];

  push(s: RideSample) {
    const last = this.samples[this.samples.length - 1];
    // A big jump (teleport, respawn): no sliding across the map
    if (last && Math.hypot(s.x - last.x, s.z - last.z) > 60) this.samples = [];
    if (last && s.at <= last.at) s = { ...s, at: last.at + 1 };
    this.samples.push(s);
    if (this.samples.length > KEEP) this.samples.shift();
  }

  get latest(): RideSample | null {
    return this.samples[this.samples.length - 1] ?? null;
  }

  /** Pose to draw at local time `now` (ms). */
  sample(now: number): { x: number; y: number; z: number; h: number; sp: number } | null {
    const s = this.samples;
    if (!s.length) return null;
    const t = now - INTERP_DELAY;
    if (t <= s[0].at) return { ...s[0] };
    for (let i = s.length - 1; i > 0; i--) {
      const a = s[i - 1], b = s[i];
      if (t >= a.at && t <= b.at) {
        const k = (t - a.at) / Math.max(1, b.at - a.at);
        return {
          x: a.x + (b.x - a.x) * k,
          y: a.y + (b.y - a.y) * k,
          z: a.z + (b.z - a.z) * k,
          h: a.h + wrap(b.h - a.h) * k,
          sp: a.sp + (b.sp - a.sp) * k,
        };
      }
    }
    // Later than the last sample: carry on along the heading for a moment
    const last = s[s.length - 1];
    const ahead = Math.min(MAX_EXTRAPOLATE, t - last.at) / 1000;
    return {
      x: last.x + Math.sin(last.h) * last.sp * ahead,
      y: last.y,
      z: last.z + Math.cos(last.h) * last.sp * ahead,
      h: last.h,
      sp: last.sp,
    };
  }
}
