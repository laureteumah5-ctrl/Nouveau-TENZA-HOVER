// The speed effect's words, like a manga panel's: a burst behind, the speed
// reached or the cars brushed past in a row, for a second. Never in the way of
// a click; no blinking.
import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { RUSH_COLORS } from '../../game/engine/speedColors';
import { speedBanner } from '../../systems/SpeedRush';
import { t, type SupportedLanguage } from '../../utils/i18n';
import { fmtSpeed, speedUnit } from '../../utils/units';

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
/** A star of uneven spikes round an ellipse (viewBox 0 0 400 160). */
const BURST = (() => {
  const pts: string[] = [], n = 22;
  for (let i = 0; i < n * 2; i++) {
    const a = (i / (n * 2)) * Math.PI * 2, out = i % 2 === 0;
    const r = out ? 0.86 + 0.14 * Math.abs(Math.sin(i * 12.9898)) : 0.62 + 0.06 * Math.sin(i * 4.1);
    pts.push(`${(200 + Math.cos(a) * 198 * r).toFixed(1)},${(80 + Math.sin(a) * 78 * r).toFixed(1)}`);
  }
  return pts.join(' ');
})();

export const SpeedBanner: React.FC<{ lang: SupportedLanguage }> = ({ lang }) => {
  const b = useSyncExternalStore(speedBanner.subscribe, speedBanner.get);
  // (one shown before this screen came up is not shown again)
  const [seen, setSeen] = useState(b?.key ?? 0);
  useEffect(() => {
    if (!b || b.key === seen) return;
    const id = window.setTimeout(() => setSeen(b.key), b.event.type === 'near' ? 1000 : 1500);
    return () => window.clearTimeout(id);
  }, [b, seen]);
  if (!b || b.key === seen) return null;
  const e = b.event;
  const color = hex(e.type === 'tier' ? RUSH_COLORS[e.tier] : e.type === 'record' ? RUSH_COLORS[4] : RUSH_COLORS[Math.min(5, e.combo)]);
  if (e.type === 'near') {
    return (
      <div key={b.key} className={`rush-near ${e.side < 0 ? 'rush-left' : 'rush-right'}`} style={{ '--rush': color } as React.CSSProperties}>
        {t('rush_near', lang)}{e.combo > 1 && <b> ×{e.combo}</b>}
      </div>
    );
  }
  return (
    <div key={b.key} className="rush-banner" style={{ '--rush': color } as React.CSSProperties}>
      <svg viewBox="0 0 400 160" aria-hidden="true"><polygon points={BURST} /></svg>
      <div className="rush-speed">{e.type === 'tier' ? <>{e.value} <small>{speedUnit()}</small></> : fmtSpeed(e.kmh)}</div>
      <div className="rush-word">{t(e.type === 'tier' ? `rush_${e.tier}` : 'rush_record', lang)}</div>
    </div>
  );
};
