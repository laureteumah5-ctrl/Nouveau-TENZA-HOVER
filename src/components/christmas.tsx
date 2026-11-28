// The Christmas theme of the menus (settings › Interface › Thème du menu):
// snow falling over the steampunk city, snow on its roofs, a decorated fir
// with presents, a garland of blinking bulbs along the top of the brass
// frame, and a "Joyeux Noël" ribbon. Auto: from 20 November to 6 January.
import React from 'react';
import type { GameSettings } from '../types';

/** Christmas season (auto theme): 20 November → 6 January. */
export function isChristmasSeason(d = new Date()): boolean {
  const m = d.getMonth(), day = d.getDate();
  return (m === 10 && day >= 20) || m === 11 || (m === 0 && day <= 6);
}
/** Is the Christmas theme on? */
export function christmasTheme(settings: Partial<GameSettings> | undefined, d = new Date()): boolean {
  const t = settings?.menuTheme ?? 'auto';
  return t === 'noel' || (t === 'auto' && isChristmasSeason(d));
}

// The same flakes every time (no flicker when the menu re-renders)
const FLAKES = Array.from({ length: 70 }, (_, i) => {
  const r = (k: number) => {
    const x = Math.sin(i * 91.7 + k * 37.1) * 43758.5453;
    return x - Math.floor(x);
  };
  return { left: r(1) * 100, size: 3 + r(2) * 7, dur: 7 + r(3) * 9, delay: -r(4) * 16, drift: (r(5) - 0.5) * 80, blur: r(6) < 0.3 };
});

/** Over the backdrop: snow on the roofs, the tree and its presents, the falling snow. */
export const ChristmasBackdrop: React.FC = () => (
  <div className="absolute inset-0 pointer-events-none overflow-hidden" data-testid="xmas-backdrop" aria-hidden>
    <svg className="absolute inset-0 w-full h-full" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="xm-night" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0b1d3a" stopOpacity="0.55" />
          <stop offset="0.6" stopColor="#1e3a5f" stopOpacity="0.25" />
          <stop offset="1" stopColor="#0b1220" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="xm-glow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#fde68a" stopOpacity="0.9" />
          <stop offset="1" stopColor="#fde68a" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* a winter evening over the city */}
      <rect width="1600" height="900" fill="url(#xm-night)" />
      {/* snow on the roofs and the ground */}
      <g fill="#f8fbff">
        <path d="M1332 182 Q1405 160 1478 182 L1478 192 L1332 192 Z" />
        <path d="M1345 182 Q1405 70 1465 182 Q1405 118 1345 182 Z" opacity="0.9" />
        <rect x="1322" y="336" width="166" height="7" rx="3" />
        <path d="M0 860 Q200 835 420 852 T860 846 T1300 850 T1600 842 L1600 900 L0 900 Z" />
      </g>
      {/* the fir, its baubles and lights, the star, the presents */}
      <g transform="translate(150 520)">
        <rect x="-14" y="300" width="28" height="44" fill="#5b3a1e" />
        {[[0, 300, 150], [0, 220, 120], [0, 150, 92], [0, 88, 64]].map(([x, y, w], i) => (
          <path key={i} d={`M${x - w} ${y} L${x} ${y - 120} L${x + w} ${y} Z`} fill={i % 2 ? '#15803d' : '#166534'} />
        ))}
        {[[-60, 270, '#ef4444'], [50, 255, '#facc15'], [-20, 200, '#3b82f6'], [40, 160, '#ef4444'], [-35, 130, '#facc15'], [15, 90, '#a855f7'], [-75, 285, '#3b82f6'], [80, 288, '#ef4444']].map(([x, y, c], i) => (
          <circle key={i} cx={x as number} cy={y as number} r="9" fill={c as string} stroke="#fff" strokeOpacity="0.5" />
        ))}
        {Array.from({ length: 16 }, (_, i) => (
          <circle key={i} className="xm-bulb" cx={-90 + (i % 8) * 25 + (i > 7 ? 12 : 0)} cy={i > 7 ? 175 : 245} r="4" fill={['#fde047', '#f87171', '#60a5fa', '#4ade80'][i % 4]} style={{ animationDelay: `${(i % 5) * 0.3}s` }} />
        ))}
        <circle cx="0" cy="-36" r="34" fill="url(#xm-glow)" />
        <path d="M0 -58 L7 -40 L26 -40 L11 -29 L17 -10 L0 -21 L-17 -10 L-11 -29 L-26 -40 L-7 -40 Z" fill="#fde047" />
        {[[-120, 312, 60, 34, '#dc2626', '#facc15'], [-50, 318, 46, 28, '#2563eb', '#f8fafc'], [70, 308, 58, 38, '#16a34a', '#dc2626'], [130, 320, 40, 26, '#a855f7', '#fde047']].map(([x, y, w, h, c, r], i) => (
          <g key={i}>
            <rect x={x as number} y={y as number} width={w as number} height={h as number} fill={c as string} rx="3" />
            <rect x={(x as number) + (w as number) / 2 - 4} y={y as number} width="8" height={h as number} fill={r as string} />
            <rect x={x as number} y={(y as number) + (h as number) / 2 - 3} width={w as number} height="6" fill={r as string} />
          </g>
        ))}
      </g>
    </svg>
    {FLAKES.map((f, i) => (
      <span
        key={i}
        className="xm-flake"
        style={{
          left: `${f.left}%`, width: f.size, height: f.size, animationDuration: `${f.dur}s`, animationDelay: `${f.delay}s`,
          ['--xm-drift' as string]: `${f.drift}px`, filter: f.blur ? 'blur(1px)' : undefined,
        }}
      />
    ))}
  </div>
);

/** A garland of blinking bulbs along the top of the frame (absolute, inside it). */
export const ChristmasGarland: React.FC = () => (
  <div className="absolute -top-3 left-4 right-4 h-8 pointer-events-none z-10" data-testid="xmas-garland" aria-hidden>
    <svg className="w-full h-full" viewBox="0 0 1000 40" preserveAspectRatio="none">
      <path d="M0 6 Q62 30 125 6 T250 6 T375 6 T500 6 T625 6 T750 6 T875 6 T1000 6" fill="none" stroke="#14532d" strokeWidth="5" />
      <path d="M0 6 Q62 30 125 6 T250 6 T375 6 T500 6 T625 6 T750 6 T875 6 T1000 6" fill="none" stroke="#166534" strokeWidth="2" strokeDasharray="2 5" />
    </svg>
    <div className="absolute inset-0 flex justify-between px-2">
      {Array.from({ length: 24 }, (_, i) => (
        <span key={i} className="xm-bulb-dot" style={{ marginTop: 6 + Math.abs(Math.sin((i / 24) * Math.PI * 8)) * 12, background: ['#fde047', '#f87171', '#60a5fa', '#4ade80', '#f472b6'][i % 5], animationDelay: `${(i % 6) * 0.25}s` }} />
      ))}
    </div>
  </div>
);

/** The "Joyeux Noël" ribbon beside the title. */
export const ChristmasRibbon: React.FC<{ text: string }> = ({ text }) => (
  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gradient-to-r from-red-700 to-red-600 border border-yellow-300/70 text-yellow-100 text-[11px] font-bold shadow" data-testid="xmas-ribbon">
    🎄 {text}
  </span>
);
