// Small helpers of the phone's apps: the rider's live position read at a
// gentle pace (not 20 times a second), durations and distances as words, the
// compass direction of a point.
import { useEffect, useState } from 'react';
import { telemetryStore, type Telemetry } from '../../systems/telemetry';
import { fmtDist, metres } from '../../utils/units';

type Live = Pick<Telemetry, 'x' | 'z' | 'heading' | 'speedKmh' | 'mounted' | 'boardX' | 'boardZ' | 'batteryKm' | 'rangeKm'>;
const pick = (t: Telemetry): Live => ({ x: t.x, z: t.z, heading: t.heading, speedKmh: t.speedKmh, mounted: t.mounted, boardX: t.boardX, boardZ: t.boardZ, batteryKm: t.batteryKm, rangeKm: t.rangeKm });

/** The rider's position, speed and board, read every `ms` (the phone's lists do not need more). */
export function useLivePos(ms = 1000): Live {
  const [v, setV] = useState(() => pick(telemetryStore.get()));
  useEffect(() => {
    const iv = setInterval(() => setV(pick(telemetryStore.get())), ms);
    return () => clearInterval(iv);
  }, [ms]);
  return v;
}

/** 45 s · 12 min · 1 h 05. */
export function fmtDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

/** 250 m · 1.2 km (in the player's units). */
export const fmtMeters = (m: number) => (m < 1000 ? metres(Math.round(m / 10) * 10) : fmtDist(m / 1000));

/** Compass direction from (x, z) to (tx, tz): 0 north (-z), 2 east (+x), 4 south, 6 west. */
export function compassIndex(x: number, z: number, tx: number, tz: number): number {
  const a = Math.atan2(tx - x, -(tz - z));
  return ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8;
}
