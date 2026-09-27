// Steampunk look of the pause menu: an illustrated backdrop (hazy golden sky,
// clock tower, smoking chimneys, domes, an airship, drifting embers) drawn in
// SVG, and small brass pieces (rivets) used by the panels. Styles live in
// index.css (.sp-*).
import React from 'react';

/** Rivets along the edges of a brass frame (absolute, inside a relative box). */
export const Rivets: React.FC<{ inset?: number }> = ({ inset = 4 }) => {
  const spots: React.CSSProperties[] = [];
  for (const top of [inset, `calc(100% - ${inset + 11}px)`]) {
    for (const left of [inset, '25%', '50%', '75%', `calc(100% - ${inset + 11}px)`]) spots.push({ top, left });
  }
  for (const left of [inset, `calc(100% - ${inset + 11}px)`]) for (const top of ['33%', '66%']) spots.push({ top, left });
  return <>{spots.map((s, i) => <span key={i} className="sp-rivet" style={s} />)}</>;
};

// Fixed pseudo-random embers / debris so the picture is the same every time
const DEBRIS = Array.from({ length: 34 }, (_, i) => {
  const r = (k: number) => {
    const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
    return x - Math.floor(x);
  };
  return { x: r(1) * 1600, y: r(2) * 900, s: 3 + r(3) * 9, rot: r(4) * 180, delay: -r(5) * 14, glow: r(6) < 0.35 };
});

const Chimney: React.FC<{ x: number; w: number; top: number; fill: string; smoke?: boolean; delay?: number }> = ({ x, w, top, fill, smoke, delay = 0 }) => (
  <g>
    <rect x={x} y={top} width={w} height={900 - top} fill={fill} />
    <rect x={x - 5} y={top - 8} width={w + 10} height={14} rx={2} fill={fill} />
    <rect x={x - 3} y={top + 40} width={w + 6} height={6} fill="#000" opacity={0.18} />
    {smoke && [0, 3, 6].map((d) => (
      <circle key={d} className="sp-smoke" cx={x + w / 2} cy={top - 20} r={26} fill="#d8cfc2" filter="url(#sp-blur)" style={{ animationDelay: `${delay - d}s` }} />
    ))}
  </g>
);

/** Full-screen illustrated steampunk city behind the pause menu. */
export const SteampunkBackdrop: React.FC = () => (
  <svg className="absolute inset-0 w-full h-full" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden>
    <defs>
      <linearGradient id="sp-sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#bfa987" />
        <stop offset="0.3" stopColor="#ecd6a6" />
        <stop offset="0.55" stopColor="#c9a879" />
        <stop offset="0.8" stopColor="#6b594a" />
        <stop offset="1" stopColor="#2a221c" />
      </linearGradient>
      <radialGradient id="sp-sun" cx="0.66" cy="0.3" r="0.45">
        <stop offset="0" stopColor="#fff8dc" stopOpacity="1" />
        <stop offset="0.35" stopColor="#ffe6a8" stopOpacity="0.7" />
        <stop offset="1" stopColor="#ffe6a8" stopOpacity="0" />
      </radialGradient>
      <linearGradient id="sp-envelope" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#b59a74" />
        <stop offset="0.5" stopColor="#7d6446" />
        <stop offset="1" stopColor="#4a3824" />
      </linearGradient>
      <radialGradient id="sp-clockface" cx="0.45" cy="0.4" r="0.6">
        <stop offset="0" stopColor="#fbf2dc" />
        <stop offset="1" stopColor="#cdbb93" />
      </radialGradient>
      <filter id="sp-blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="9" /></filter>
      <filter id="sp-haze" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="22" /></filter>
      <radialGradient id="sp-vignette" cx="0.5" cy="0.5" r="0.75">
        <stop offset="0.55" stopColor="#000" stopOpacity="0" />
        <stop offset="1" stopColor="#000" stopOpacity="0.65" />
      </radialGradient>
    </defs>

    {/* Sky, sun, clouds */}
    <rect width="1600" height="900" fill="url(#sp-sky)" />
    <rect width="1600" height="900" fill="url(#sp-sun)" />
    <g filter="url(#sp-haze)" opacity="0.8">
      <ellipse cx="300" cy="170" rx="330" ry="70" fill="#8f7c66" />
      <ellipse cx="1250" cy="120" rx="360" ry="60" fill="#9b8770" />
      <ellipse cx="820" cy="420" rx="520" ry="90" fill="#f6e7c4" />
      <ellipse cx="200" cy="520" rx="300" ry="70" fill="#a08c73" />
    </g>

    {/* Far city */}
    <g fill="#8a7864" opacity="0.7">
      <Chimney x={160} w={34} top={300} fill="#8a7864" />
      <Chimney x={1010} w={26} top={330} fill="#8a7864" />
      <Chimney x={1085} w={30} top={260} fill="#8a7864" smoke delay={-2} />
      <rect x="240" y="470" width="220" height="430" />
      <ellipse cx="350" cy="470" rx="110" ry="60" />
      <rect x="880" y="520" width="260" height="380" />
    </g>

    {/* Clock tower (right of the panel on wide screens, like the chimneys) */}
    <g fill="#4a3b2f">
      <rect x="1345" y="190" width="120" height="710" />
      <rect x="1332" y="180" width="146" height="20" />
      <path d="M1345 180 Q1405 80 1465 180 Z" />
      <rect x="1399" y="52" width="12" height="70" />
      <circle cx="1405" cy="48" r="9" />
      <rect x="1322" y="340" width="166" height="12" />
      <rect x="1370" y="380" width="14" height="120" fill="#3a2e25" />
      <rect x="1426" y="380" width="14" height="120" fill="#3a2e25" />
    </g>
    <g>
      <circle cx="1405" cy="262" r="52" fill="#3a2e25" />
      <circle cx="1405" cy="262" r="45" fill="url(#sp-clockface)" stroke="#6d5236" strokeWidth="4" />
      {Array.from({ length: 12 }, (_, k) => {
        const a = (k / 12) * Math.PI * 2;
        return <line key={k} x1={1405 + Math.sin(a) * 36} y1={262 - Math.cos(a) * 36} x2={1405 + Math.sin(a) * 42} y2={262 - Math.cos(a) * 42} stroke="#3a2e25" strokeWidth="3" />;
      })}
      <line x1="1405" y1="262" x2="1405" y2="234" stroke="#2a2019" strokeWidth="4" strokeLinecap="round" />
      <line x1="1405" y1="262" x2="1427" y2="272" stroke="#2a2019" strokeWidth="3" strokeLinecap="round" />
      <circle cx="1405" cy="262" r="4" fill="#2a2019" />
    </g>
    {/* A second, far clock tower in the haze (centre, above the panel on tall screens) */}
    <g fill="#8a7864" opacity="0.75">
      <rect x="760" y="120" width="80" height="400" />
      <path d="M760 120 Q800 50 840 120 Z" />
      <circle cx="800" cy="175" r="30" fill="#cbbb97" stroke="#8a7864" strokeWidth="5" />
    </g>

    {/* Chimneys with smoke */}
    <g>
      <Chimney x={1215} w={46} top={120} fill="#5a4838" smoke delay={0} />
      <Chimney x={1500} w={40} top={110} fill="#5e4b3a" smoke delay={-4} />
      <Chimney x={1552} w={34} top={190} fill="#54432f" smoke delay={-7} />
      <Chimney x={250} w={34} top={210} fill="#5a4838" smoke delay={-2} />
    </g>

    {/* Domes and machinery */}
    <g fill="#3d3128">
      <rect x="20" y="560" width="200" height="340" />
      <path d="M20 560 Q120 440 220 560 Z" />
      <rect x="112" y="420" width="16" height="40" />
      <rect x="1360" y="600" width="240" height="300" />
      <path d="M1360 600 Q1480 470 1600 600 Z" />
      <circle cx="1470" cy="700" r="60" fill="#2f261f" />
      <circle cx="1470" cy="700" r="42" fill="none" stroke="#6b5236" strokeWidth="6" strokeDasharray="10 8" />
    </g>

    {/* Airship */}
    <g className="sp-airship">
      <ellipse cx="200" cy="90" rx="170" ry="58" fill="url(#sp-envelope)" />
      {[-110, -60, -10, 40, 90].map((dx) => (
        <path key={dx} d={`M${200 + dx} 34 Q${200 + dx + 8} 90 ${200 + dx} 146`} stroke="#3e2f1f" strokeWidth="2" fill="none" opacity="0.6" />
      ))}
      <path d="M36 90 L6 62 L6 118 Z" fill="#5a4530" />
      <line x1="130" y1="140" x2="150" y2="185" stroke="#2f2418" strokeWidth="2" />
      <line x1="270" y1="140" x2="250" y2="185" stroke="#2f2418" strokeWidth="2" />
      <path d="M110 185 L290 185 L270 215 L130 215 Z" fill="#5b3f24" />
      <rect x="140" y="192" width="120" height="10" fill="#e8c27a" opacity="0.7" />
      <ellipse cx="300" cy="200" rx="4" ry="18" fill="#3e2f1f" />
    </g>

    {/* Foreground pipes and fog */}
    <g fill="#241d17">
      <rect x="0" y="780" width="1600" height="120" />
      <rect x="120" y="700" width="30" height="90" />
      <rect x="1180" y="690" width="36" height="100" />
      <path d="M150 720 H420 V740 H170 V790 H150 Z" />
      <path d="M1216 720 H1380 V742 H1236 V790 H1216 Z" />
    </g>
    <g filter="url(#sp-haze)" opacity="0.45">
      <ellipse cx="300" cy="820" rx="420" ry="60" fill="#e6ddd0" />
      <ellipse cx="1300" cy="840" rx="420" ry="60" fill="#e6ddd0" />
    </g>

    {/* Drifting embers and debris */}
    {DEBRIS.map((d, i) => (
      <g key={i} transform={`translate(${d.x} ${d.y})`}>
        <rect
          className="sp-debris"
          width={d.s}
          height={d.s * 0.45}
          fill={d.glow ? '#f7a844' : '#2a2118'}
          opacity={d.glow ? 0.85 : 0.7}
          style={{ animationDelay: `${d.delay}s` }}
          transform={`rotate(${d.rot})`}
        />
      </g>
    ))}
    <rect width="1600" height="900" fill="url(#sp-vignette)" />
  </svg>
);
