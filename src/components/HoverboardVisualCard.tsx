import React from 'react';
import { fmtMoney, fmtSpeed, localizeText } from '../utils/units';
import { getStoredLanguage, t, type SupportedLanguage } from '../utils/i18n';
import { ALL_BOARDS, SUPPORTER_BOARD_ID } from '../data/hoverboards';

interface HoverboardVisualCardProps {
  modelId: number;
  className?: string;
  /** Language of the tags (the saved one by default). */
  lang?: SupportedLanguage;
}

/** "450 $ • 55 KM/H" in the currency and units shown. */
const priceSpeed = (usd: number, kmh: number) => `${fmtMoney(usd, { cents: false })} • ${fmtSpeed(kmh).toUpperCase()}`;

/** TENZA VOLT-X: a render of its 3D model (src/assets/models/tenza-volt-x.glb). */
const VOLT_X_IMAGE = new URL('../assets/hoverboards/tenza-volt-x.webp', import.meta.url).href;
/** TENZA RIDE-X: a render of its 3D model (tenza_ride_x.glb). */
const RIDE_X_IMAGE = new URL('../assets/hoverboards/tenza-ride-x.webp', import.meta.url).href;

/** TENZA ÉCLAT (Supporter Pack): the designer's render of its 3D model. */
export const ECLAT_IMAGE = new URL('../assets/hoverboards/tenza-eclat.webp', import.meta.url).href;

/** Classes of one Hoverboard-X picture card (full strings, for Tailwind). */
interface CardTheme { frame: string; title: string; chip: string; well: string; glow: string; tag: string }

/** The last Hoverboard-X boards: renders of their 3D models, the price and speed from the data. */
const X_CARDS: Record<number, { icon: string; image: string; theme: CardTheme; tags: (lang: SupportedLanguage) => string[] }> = {
  16: {
    icon: '🛸',
    image: new URL('../assets/hoverboards/tenza-hoverboard-x.webp', import.meta.url).href,
    theme: {
      frame: 'from-[#071a24] to-[#03080d] border-cyan-400/50 shadow-[0_0_30px_rgba(34,211,238,0.25)]',
      title: 'text-cyan-300', chip: 'bg-cyan-500/20 text-cyan-100 border-cyan-400/50', well: 'border-cyan-500/30',
      glow: 'bg-[#22d3ee]', tag: 'bg-cyan-500/10 border-cyan-500/30 text-cyan-200',
    },
    tags: (l) => [t('card_hover_32', l), t('card_thrusters_2', l), localizeText('75 km')],
  },
  17: {
    icon: '🛹',
    image: new URL('../assets/hoverboards/tenza-e-skate.webp', import.meta.url).href,
    theme: {
      frame: 'from-[#08142a] to-[#03060f] border-blue-400/50 shadow-[0_0_30px_rgba(59,130,246,0.25)]',
      title: 'text-blue-300', chip: 'bg-blue-500/20 text-blue-100 border-blue-400/50', well: 'border-blue-500/30',
      glow: 'bg-[#3b82f6]', tag: 'bg-blue-500/10 border-blue-500/30 text-blue-200',
    },
    tags: (l) => [t('card_remote', l), t('card_modes_3', l), localizeText('32 km')],
  },
  18: {
    icon: '🎆',
    image: new URL('../assets/hoverboards/tenza-new-year-2027.webp', import.meta.url).href,
    theme: {
      frame: 'from-[#1c1606] to-[#070502] border-amber-400/60 shadow-[0_0_30px_rgba(251,191,36,0.3)]',
      title: 'text-amber-300', chip: 'bg-amber-500/20 text-amber-100 border-amber-400/50', well: 'border-amber-500/30',
      glow: 'bg-[#fbbf24]', tag: 'bg-amber-500/10 border-amber-500/30 text-amber-200',
    },
    tags: (l) => [t('card_limited', l), t('card_fireworks', l), localizeText('100 km')],
  },
  19: {
    icon: '🎄',
    image: new URL('../assets/hoverboards/tenza-noel-2026.webp', import.meta.url).href,
    theme: {
      frame: 'from-[#2a0709] to-[#0b0203] border-red-500/50 shadow-[0_0_30px_rgba(239,68,68,0.28)]',
      title: 'text-red-300', chip: 'bg-red-500/20 text-red-100 border-red-400/50', well: 'border-emerald-500/30',
      glow: 'bg-[#22c55e]', tag: 'bg-red-500/10 border-red-500/30 text-red-100',
    },
    tags: (l) => [t('card_garland', l), t('card_turbines_2', l), localizeText('120 km')],
  },
  [SUPPORTER_BOARD_ID]: {
    icon: '💠',
    image: ECLAT_IMAGE,
    theme: {
      frame: 'from-[#04201c] to-[#02070a] border-emerald-400/50 shadow-[0_0_30px_rgba(16,185,129,0.28)]',
      title: 'text-emerald-300', chip: 'bg-emerald-500/20 text-emerald-100 border-emerald-400/50', well: 'border-cyan-500/30',
      glow: 'bg-[#00e676]', tag: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-100',
    },
    tags: (l) => [t('supporter_title', l), 'Autopilot Pro', localizeText('600 km')],
  },
};

export const HoverboardVisualCard: React.FC<HoverboardVisualCardProps> = ({ modelId, className = "", lang: langProp }) => {
  const lang = langProp ?? getStoredLanguage();
  const xCard = X_CARDS[modelId];
  const xModel = xCard && ALL_BOARDS.find((b) => b.id === modelId);
  if (xCard && xModel) {
    const th = xCard.theme;
    return (
      <div className={`relative bg-gradient-to-b ${th.frame} border rounded-2xl p-4 overflow-hidden flex flex-col items-center justify-between ${className}`} data-testid={`board-card-${modelId}`}>
        <div className="w-full flex justify-between items-center mb-2 gap-2">
          <span className={`text-[10px] font-mono font-extrabold uppercase tracking-widest truncate ${th.title}`}>{xCard.icon} {xModel.name}</span>
          <span className={`text-[9px] font-mono px-2 py-0.5 rounded font-bold border shrink-0 ${th.chip}`}>{modelId === SUPPORTER_BOARD_ID ? fmtSpeed(xModel.maxSpeedKmh).toUpperCase() : priceSpeed(xModel.price, xModel.maxSpeedKmh)}</span>
        </div>
        <div className={`relative w-full h-36 flex items-center justify-center my-2 bg-black/50 rounded-xl border p-2 overflow-hidden ${th.well}`}>
          <div className={`absolute left-[14%] right-[14%] bottom-3 h-4 rounded-[50%] opacity-30 blur-xl ${th.glow}`} />
          <img src={xCard.image} alt={xModel.name} loading="lazy" className="relative max-h-full max-w-full object-contain" />
        </div>
        <div className="w-full grid grid-cols-3 gap-1 text-[8px] font-mono text-center">
          {xCard.tags(lang).map((tag) => <span key={tag} className={`rounded border py-0.5 truncate px-0.5 ${th.tag}`}>{tag}</span>)}
        </div>
      </div>
    );
  }

  if (modelId === 15) {
    // TENZA RIDE-X (Hoverboard-X): self-balancing, on two off-road wheels
    return (
      <div className={`relative bg-gradient-to-b from-[#0b1424] to-[#04070d] border border-sky-500/50 rounded-2xl p-4 overflow-hidden shadow-[0_0_30px_rgba(30,139,255,0.25)] flex flex-col items-center justify-between ${className}`}>
        <div className="w-full flex justify-between items-center mb-2">
          <span className="text-[10px] font-mono font-extrabold text-sky-300 uppercase tracking-widest">🔵 TENZA RIDE-X</span>
          <span className="text-[9px] font-mono px-2 py-0.5 rounded bg-sky-500/20 text-sky-200 font-bold border border-sky-400/50">{priceSpeed(100, 15)}</span>
        </div>
        <div className="relative w-full h-36 flex items-center justify-center my-2 bg-black/50 rounded-xl border border-sky-500/30 p-2 overflow-hidden">
          <div className="absolute left-[18%] right-[18%] bottom-3 h-4 rounded-[50%] bg-[#1e8bff] opacity-30 blur-xl" />
          <img src={RIDE_X_IMAGE} alt="TENZA RIDE-X" loading="lazy" className="relative max-h-full max-w-full object-contain rounded-lg" />
        </div>
        <div className="w-full grid grid-cols-3 gap-1 text-[8px] font-mono text-center">
          <span className="rounded bg-sky-500/10 border border-sky-500/30 text-sky-200 py-0.5">{t('card_self_balancing', lang)}</span>
          <span className="rounded bg-sky-500/10 border border-sky-500/30 text-sky-200 py-0.5">{t('card_wheels_85', lang)}</span>
          <span className="rounded bg-sky-500/10 border border-sky-500/30 text-sky-200 py-0.5">{localizeText('20 km')}</span>
        </div>
      </div>
    );
  }

  if (modelId === 14) {
    // TENZA VOLT-X (Hoverboard-X): visible energy core, lit by the speed
    return (
      <div className={`relative bg-gradient-to-b from-[#06122b] to-[#03060f] border border-blue-500/50 rounded-2xl p-4 overflow-hidden shadow-[0_0_30px_rgba(31,107,255,0.3)] flex flex-col items-center justify-between ${className}`}>
        <div className="w-full flex justify-between items-center mb-2">
          <span className="text-[10px] font-mono font-extrabold text-blue-300 uppercase tracking-widest">⚡ TENZA VOLT-X</span>
          <span className="text-[9px] font-mono px-2 py-0.5 rounded bg-blue-500/20 text-blue-200 font-bold border border-blue-400/50">{priceSpeed(450, 55)}</span>
        </div>
        <div className="relative w-full h-36 flex items-center justify-center my-2 bg-black/50 rounded-xl border border-blue-500/30 p-2 overflow-hidden">
          {/* Levitation glow under the board, and the core's pulse */}
          <div className="absolute left-[12%] right-[12%] bottom-3 h-5 rounded-[50%] bg-[#1f6bff] opacity-40 blur-xl" />
          <div className="absolute left-1/2 top-[38%] w-16 h-8 -translate-x-1/2 rounded-[50%] bg-cyan-200 opacity-50 blur-xl animate-pulse" />
          <img src={VOLT_X_IMAGE} alt="TENZA VOLT-X" loading="lazy" className="relative max-h-full max-w-full object-contain drop-shadow-[0_0_14px_rgba(31,107,255,0.55)]" />
        </div>
        <div className="w-full grid grid-cols-3 gap-1 text-[8px] font-mono text-center">
          <span className="rounded bg-blue-500/10 border border-blue-500/30 text-blue-300 py-0.5">{t('card_volt_low', lang)}</span>
          <span className="rounded bg-blue-500/20 border border-blue-400/40 text-blue-100 py-0.5">{t('card_volt_core', lang)}</span>
          <span className="rounded bg-cyan-400/25 border border-cyan-300/60 text-white py-0.5 shadow-[0_0_8px_rgba(103,232,249,0.6)]">{t('card_volt_trail', lang)}</span>
        </div>
      </div>
    );
  }

  if (modelId === 0) {
    // TENZA DÉBUT
    return (
      <div className={`relative bg-gradient-to-b from-[#181820] to-[#0d0d12] border border-white/20 rounded-2xl p-4 overflow-hidden shadow-2xl flex flex-col items-center justify-between ${className}`}>
        {/* Header Badge */}
        <div className="w-full flex justify-between items-center mb-2">
          <span className="text-[10px] font-mono font-bold text-white/50 uppercase tracking-widest">TENZA DÉBUT</span>
          <span className="text-[9px] font-mono px-2 py-0.5 rounded bg-white/10 text-white font-bold border border-white/20">{priceSpeed(0, 10)}</span>
        </div>

        {/* Vector Rendering matching Tenza Début image */}
        <div className="relative w-full h-36 flex items-center justify-center my-2 bg-black/40 rounded-xl border border-white/5 p-2">
          <svg viewBox="0 0 400 200" className="w-full h-full drop-shadow-[0_0_15px_rgba(255,255,255,0.4)]">
            {/* Ambient Ground Glow */}
            <ellipse cx="200" cy="170" rx="150" ry="15" fill="#ffffff" opacity="0.15" filter="blur(10px)" />
            
            {/* Main Chassis Base */}
            <path d="M 40,110 L 360,110 C 380,110 390,125 380,135 L 360,145 C 340,150 60,150 40,145 L 20,135 C 10,125 20,110 40,110 Z" fill="#1a1a22" stroke="#ffffff" strokeWidth="2" opacity="0.9" />
            
            {/* Top Deck Carbon Texture */}
            <path d="M 50,112 L 350,112 C 365,112 375,120 370,128 L 350,132 C 330,135 70,135 50,132 L 30,128 C 25,120 35,112 50,112 Z" fill="#262630" />
            
            {/* Hex Grip Pads */}
            <rect x="70" y="115" width="90" height="15" rx="4" fill="#0d0d12" stroke="#ffffff" strokeWidth="0.8" opacity="0.8" />
            <rect x="240" y="115" width="90" height="15" rx="4" fill="#0d0d12" stroke="#ffffff" strokeWidth="0.8" opacity="0.8" />
            
            {/* Center Logo */}
            <rect x="180" y="116" width="40" height="12" rx="3" fill="#111" stroke="#fff" strokeWidth="0.5" />
            <text x="200" y="125" textAnchor="middle" fill="#fff" fontSize="8" fontFamily="monospace" fontWeight="bold">TENZA</text>

            {/* Perimeter 360 LED Strip Light (Pure White) */}
            <path d="M 30,132 C 100,142 300,142 370,132" fill="none" stroke="#ffffff" strokeWidth="5" strokeLinecap="round" filter="drop-shadow(0 0 8px #ffffff)" />
            <path d="M 30,132 C 100,142 300,142 370,132" fill="none" stroke="#e2e8f0" strokeWidth="2" strokeLinecap="round" />
            
            {/* Front Headlights */}
            <ellipse cx="60" cy="136" rx="12" ry="3" fill="#ffffff" filter="drop-shadow(0 0 10px #ffffff)" />
            <ellipse cx="340" cy="136" rx="12" ry="3" fill="#ffffff" filter="drop-shadow(0 0 10px #ffffff)" />
          </svg>
        </div>

        <p className="text-[10px] text-white/60 font-mono text-center mt-1">Bandeau LED blanc 360° • Stabilisateur gyro</p>
      </div>
    );
  }

  if (modelId === 1) {
    // TENZA ROLARS
    return (
      <div className={`relative bg-gradient-to-b from-[#0e1726] to-[#090d16] border border-blue-500/30 rounded-2xl p-4 overflow-hidden shadow-[0_0_25px_rgba(59,130,246,0.15)] flex flex-col items-center justify-between ${className}`}>
        <div className="w-full flex justify-between items-center mb-2">
          <span className="text-[10px] font-mono font-bold text-blue-400 uppercase tracking-widest">TENZA ROLARS</span>
          <span className="text-[9px] font-mono px-2 py-0.5 rounded bg-blue-500/20 text-blue-300 font-bold border border-blue-500/30">{priceSpeed(100, 15)}</span>
        </div>

        {/* Vector Rendering matching Tenza Rolars image */}
        <div className="relative w-full h-36 flex items-center justify-center my-2 bg-black/40 rounded-xl border border-blue-500/20 p-2">
          <svg viewBox="0 0 400 200" className="w-full h-full drop-shadow-[0_0_15px_rgba(59,130,246,0.6)]">
            <ellipse cx="200" cy="170" rx="160" ry="18" fill="#3b82f6" opacity="0.25" filter="blur(12px)" />
            
            {/* Illuminated Wheels */}
            <circle cx="50" cy="135" r="30" fill="#111827" stroke="#3b82f6" strokeWidth="4" />
            <circle cx="50" cy="135" r="18" fill="#1e293b" stroke="#60a5fa" strokeWidth="2" />
            <circle cx="350" cy="135" r="30" fill="#111827" stroke="#3b82f6" strokeWidth="4" />
            <circle cx="350" cy="135" r="18" fill="#1e293b" stroke="#60a5fa" strokeWidth="2" />

            {/* Central Bridge */}
            <path d="M 70,120 L 330,120 C 345,120 355,130 350,140 L 330,148 C 310,152 90,152 70,148 L 50,140 C 45,130 55,120 70,120 Z" fill="#1e293b" stroke="#3b82f6" strokeWidth="1.5" />
            
            {/* Foot Pads */}
            <rect x="90" y="122" width="80" height="16" rx="4" fill="#0f172a" stroke="#3b82f6" strokeWidth="0.8" />
            <rect x="230" y="122" width="80" height="16" rx="4" fill="#0f172a" stroke="#3b82f6" strokeWidth="0.8" />
            
            {/* Neon Blue Side Strips */}
            <path d="M 60,142 C 120,150 280,150 340,142" fill="none" stroke="#3b82f6" strokeWidth="6" strokeLinecap="round" filter="drop-shadow(0 0 10px #3b82f6)" />
            <path d="M 60,142 C 120,150 280,150 340,142" fill="none" stroke="#93c5fd" strokeWidth="2" strokeLinecap="round" />

            {/* Digital Screen */}
            <rect x="180" y="124" width="40" height="14" rx="3" fill="#090d16" stroke="#60a5fa" strokeWidth="1" />
            <text x="200" y="134" textAnchor="middle" fill="#60a5fa" fontSize="7" fontFamily="monospace" fontWeight="bold">{localizeText('15 KM/H')}</text>
          </svg>
        </div>

        <p className="text-[10px] text-blue-300/70 font-mono text-center mt-1">Néons Bleus Cyberpunk • Roues lumineuses Tron</p>
      </div>
    );
  }

  if (modelId === 2) {
    // TENZA ROULONS 2
    return (
      <div className={`relative bg-gradient-to-b from-[#1a0f28] to-[#0c0715] border border-purple-500/30 rounded-2xl p-4 overflow-hidden shadow-[0_0_25px_rgba(168,85,247,0.15)] flex flex-col items-center justify-between ${className}`}>
        <div className="w-full flex justify-between items-center mb-2">
          <span className="text-[10px] font-mono font-bold text-purple-400 uppercase tracking-widest">TENZA ROULONS 2</span>
          <span className="text-[9px] font-mono px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 font-bold border border-purple-500/30">{priceSpeed(200, 20)}</span>
        </div>

        {/* Vector Rendering matching Tenza Roulons 2 image */}
        <div className="relative w-full h-36 flex items-center justify-center my-2 bg-black/40 rounded-xl border border-purple-500/20 p-2">
          <svg viewBox="0 0 400 200" className="w-full h-full drop-shadow-[0_0_15px_rgba(168,85,247,0.6)]">
            {/* Wet Asphalt Purple Glow */}
            <ellipse cx="200" cy="175" rx="170" ry="20" fill="#a855f7" opacity="0.3" filter="blur(14px)" />
            
            {/* Lévitation Thruster Rings */}
            <ellipse cx="110" cy="160" rx="45" ry="12" fill="none" stroke="#a855f7" strokeWidth="5" filter="drop-shadow(0 0 12px #a855f7)" />
            <ellipse cx="110" cy="160" rx="45" ry="12" fill="none" stroke="#e9d5ff" strokeWidth="2" />

            <ellipse cx="290" cy="160" rx="45" ry="12" fill="none" stroke="#a855f7" strokeWidth="5" filter="drop-shadow(0 0 12px #a855f7)" />
            <ellipse cx="290" cy="160" rx="45" ry="12" fill="none" stroke="#e9d5ff" strokeWidth="2" />

            {/* Main Chassiss Body */}
            <path d="M 50,110 L 350,110 C 370,110 385,122 375,138 L 350,148 C 320,154 80,154 50,148 L 25,138 C 15,122 30,110 50,110 Z" fill="#180b26" stroke="#a855f7" strokeWidth="1.8" />
            
            {/* Purple LED Side Neon */}
            <path d="M 40,135 C 100,146 300,146 360,135" fill="none" stroke="#c084fc" strokeWidth="5" strokeLinecap="round" filter="drop-shadow(0 0 10px #c084fc)" />

            {/* Spec Tag */}
            <text x="200" y="130" textAnchor="middle" fill="#d8b4fe" fontSize="8" fontFamily="monospace" fontWeight="bold">FLOTTEMENT: 10 CM | POIDS: ~7 KG</text>
          </svg>
        </div>

        <p className="text-[10px] text-purple-300/70 font-mono text-center mt-1">Lévitation Pur Violet • Double Tuyère 10cm</p>
      </div>
    );
  }

  if (modelId === 3) {
    // TENZA ROULIS 5
    return (
      <div className={`relative bg-gradient-to-b from-[#08202d] to-[#040e16] border border-cyan-500/40 rounded-2xl p-4 overflow-hidden shadow-[0_0_30px_rgba(6,182,212,0.2)] flex flex-col items-center justify-between ${className}`}>
        <div className="w-full flex justify-between items-center mb-2">
          <span className="text-[10px] font-mono font-bold text-cyan-400 uppercase tracking-widest">TENZA ROULIS 5</span>
          <span className="text-[9px] font-mono px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 font-bold border border-cyan-500/40">{priceSpeed(300, 45)}</span>
        </div>

        {/* Vector Rendering matching Tenza Roulis 5 image */}
        <div className="relative w-full h-36 flex items-center justify-center my-2 bg-black/40 rounded-xl border border-cyan-500/30 p-2">
          <svg viewBox="0 0 400 200" className="w-full h-full drop-shadow-[0_0_20px_rgba(6,182,212,0.8)]">
            {/* Cyan High Energy Glow */}
            <ellipse cx="200" cy="175" rx="180" ry="22" fill="#06b6d4" opacity="0.35" filter="blur(16px)" />
            
            {/* Dual Toroidal Cyan Thrusters */}
            <ellipse cx="100" cy="162" rx="55" ry="14" fill="none" stroke="#06b6d4" strokeWidth="6" filter="drop-shadow(0 0 15px #06b6d4)" />
            <ellipse cx="100" cy="162" rx="55" ry="14" fill="none" stroke="#cff4fc" strokeWidth="2.5" />

            <ellipse cx="300" cy="162" rx="55" ry="14" fill="none" stroke="#06b6d4" strokeWidth="6" filter="drop-shadow(0 0 15px #06b6d4)" />
            <ellipse cx="300" cy="162" rx="55" ry="14" fill="none" stroke="#cff4fc" strokeWidth="2.5" />

            {/* Aggressive Chassis Body */}
            <path d="M 40,105 L 360,105 C 385,105 395,120 380,138 L 350,150 C 310,156 90,156 50,150 L 20,138 C 5,120 15,105 40,105 Z" fill="#0a1924" stroke="#06b6d4" strokeWidth="2" />
            
            {/* Digital Telemetry HUD Screen */}
            <rect x="150" y="112" width="100" height="20" rx="4" fill="#02090e" stroke="#22d3ee" strokeWidth="1" />
            <text x="200" y="125" textAnchor="middle" fill="#22d3ee" fontSize="8" fontFamily="monospace" fontWeight="bold">{localizeText('45 KM/H | 50 KM')}</text>

            {/* Cyan Animated Strip */}
            <path d="M 30,138 C 100,148 300,148 370,138" fill="none" stroke="#22d3ee" strokeWidth="6" strokeLinecap="round" filter="drop-shadow(0 0 12px #22d3ee)" />
          </svg>
        </div>

        <p className="text-[10px] text-cyan-300/80 font-mono text-center mt-1">{localizeText('Bolide Ultime • Écran HUD Télémétrie • 45 km/h')}</p>
      </div>
    );
  }

  if (modelId === 4) {
    // TENZA APEX WORLD CUP 2026
    return (
      <div className={`relative bg-gradient-to-b from-[#2a1a08] to-[#120a02] border border-amber-500/40 rounded-2xl p-4 overflow-hidden shadow-[0_0_30px_rgba(245,158,11,0.25)] flex flex-col items-center justify-between ${className}`}>
        <div className="w-full flex justify-between items-center mb-2">
          <span className="text-[10px] font-mono font-bold text-amber-400 uppercase tracking-widest">WORLD CUP 2026</span>
          <span className="text-[9px] font-mono px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold border border-amber-500/40">{priceSpeed(500, 65)}</span>
        </div>

        <div className="relative w-full h-36 flex items-center justify-center my-2 bg-black/40 rounded-xl border border-amber-500/30 p-2">
          <svg viewBox="0 0 400 200" className="w-full h-full drop-shadow-[0_0_20px_rgba(245,158,11,0.8)]">
            <ellipse cx="200" cy="175" rx="180" ry="22" fill="#f59e0b" opacity="0.4" filter="blur(16px)" />
            
            {/* Gold Thruster Rings */}
            <ellipse cx="90" cy="160" rx="55" ry="14" fill="none" stroke="#f59e0b" strokeWidth="6" filter="drop-shadow(0 0 15px #f59e0b)" />
            <ellipse cx="90" cy="160" rx="55" ry="14" fill="none" stroke="#fef08a" strokeWidth="2.5" />

            <ellipse cx="310" cy="160" rx="55" ry="14" fill="none" stroke="#f59e0b" strokeWidth="6" filter="drop-shadow(0 0 15px #f59e0b)" />
            <ellipse cx="310" cy="160" rx="55" ry="14" fill="none" stroke="#fef08a" strokeWidth="2.5" />

            {/* World Cup Gold Body */}
            <path d="M 35,102 L 365,102 C 388,102 398,118 382,136 L 352,148 C 310,154 90,154 48,148 L 18,136 C 2,118 12,102 35,102 Z" fill="#2d1c08" stroke="#f59e0b" strokeWidth="2" />
            
            {/* Trophy Emblem */}
            <circle cx="200" cy="120" r="12" fill="#f59e0b" stroke="#fff" strokeWidth="1" />
            <text x="200" y="124" textAnchor="middle" fill="#000" fontSize="10" fontWeight="bold">🏆</text>

            <path d="M 25,136 C 100,148 300,148 375,136" fill="none" stroke="#fbbf24" strokeWidth="6" strokeLinecap="round" filter="drop-shadow(0 0 12px #f59e0b)" />
          </svg>
        </div>

        <p className="text-[10px] text-amber-300/80 font-mono text-center mt-1">{localizeText('Édition Coupe du Monde 2026 • Lévitation Dorée • 65 km/h')}</p>
      </div>
    );
  }

  // TENZA QUANTUM ZERO
  if (modelId === 5) {
    return (
      <div className={`relative bg-gradient-to-b from-[#2a081a] to-[#12020a] border border-pink-500/40 rounded-2xl p-4 overflow-hidden shadow-[0_0_35px_rgba(236,72,153,0.3)] flex flex-col items-center justify-between ${className}`}>
        <div className="w-full flex justify-between items-center mb-2">
          <span className="text-[10px] font-mono font-bold text-pink-400 uppercase tracking-widest">TENZA QUANTUM ZERO</span>
          <span className="text-[9px] font-mono px-2 py-0.5 rounded bg-pink-500/20 text-pink-300 font-bold border border-pink-500/40">{priceSpeed(750, 85)}</span>
        </div>

        <div className="relative w-full h-36 flex items-center justify-center my-2 bg-black/40 rounded-xl border border-pink-500/30 p-2">
          <svg viewBox="0 0 400 200" className="w-full h-full drop-shadow-[0_0_25px_rgba(236,72,153,0.9)]">
            <ellipse cx="200" cy="175" rx="190" ry="24" fill="#ec4899" opacity="0.45" filter="blur(18px)" />
            <ellipse cx="85" cy="158" rx="60" ry="15" fill="none" stroke="#ec4899" strokeWidth="7" filter="drop-shadow(0 0 18px #ec4899)" />
            <ellipse cx="85" cy="158" rx="60" ry="15" fill="none" stroke="#fbcfe8" strokeWidth="3" />
            <ellipse cx="315" cy="158" rx="60" ry="15" fill="none" stroke="#ec4899" strokeWidth="7" filter="drop-shadow(0 0 18px #ec4899)" />
            <ellipse cx="315" cy="158" rx="60" ry="15" fill="none" stroke="#fbcfe8" strokeWidth="3" />
            <path d="M 30,100 L 370,100 C 392,100 400,116 385,135 L 355,148 C 310,155 90,155 45,148 L 15,135 C 0,116 8,100 30,100 Z" fill="#1f0814" stroke="#ec4899" strokeWidth="2.2" />
            <rect x="140" y="110" width="120" height="22" rx="4" fill="#090206" stroke="#f472b6" strokeWidth="1.2" />
            <text x="200" y="124" textAnchor="middle" fill="#f472b6" fontSize="9" fontFamily="monospace" fontWeight="bold">{localizeText('PLASMA ZERO | 85 KM/H')}</text>
            <path d="M 20,135 C 100,148 300,148 380,135" fill="none" stroke="#f472b6" strokeWidth="7" strokeLinecap="round" filter="drop-shadow(0 0 15px #ec4899)" />
          </svg>
        </div>
        <p className="text-[10px] text-pink-300/80 font-mono text-center mt-1">{localizeText('Prototype Matière Noire • Propulsion Plasma • 85 km/h')}</p>
      </div>
    );
  }

  if (modelId === 6) {
    // TENZA CHRONOS SUPERLUMINAL
    return (
      <div className={`relative bg-gradient-to-b from-[#062c1e] to-[#02100a] border border-emerald-500/40 rounded-2xl p-4 overflow-hidden shadow-[0_0_35px_rgba(16,185,129,0.3)] flex flex-col items-center justify-between ${className}`}>
        <div className="w-full flex justify-between items-center mb-2">
          <span className="text-[10px] font-mono font-bold text-emerald-400 uppercase tracking-widest">CHRONOS SUPERLUMINAL</span>
          <span className="text-[9px] font-mono px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/40">{priceSpeed(1250, 110)}</span>
        </div>
        <div className="relative w-full h-36 flex items-center justify-center my-2 bg-black/40 rounded-xl border border-emerald-500/30 p-2">
          <svg viewBox="0 0 400 200" className="w-full h-full drop-shadow-[0_0_25px_rgba(16,185,129,0.9)]">
            <ellipse cx="200" cy="175" rx="190" ry="24" fill="#10b981" opacity="0.45" filter="blur(18px)" />
            <ellipse cx="80" cy="156" rx="65" ry="16" fill="none" stroke="#10b981" strokeWidth="8" filter="drop-shadow(0 0 20px #10b981)" />
            <ellipse cx="80" cy="156" rx="65" ry="16" fill="none" stroke="#a7f3d0" strokeWidth="3" />
            <ellipse cx="320" cy="156" rx="65" ry="16" fill="none" stroke="#10b981" strokeWidth="8" filter="drop-shadow(0 0 20px #10b981)" />
            <ellipse cx="320" cy="156" rx="65" ry="16" fill="none" stroke="#a7f3d0" strokeWidth="3" />
            <path d="M 25,98 L 375,98 C 398,98 406,115 390,135 L 358,150 C 310,158 90,158 42,150 L 10,135 C -6,115 2,98 25,98 Z" fill="#041a11" stroke="#10b981" strokeWidth="2.5" />
            <rect x="135" y="108" width="130" height="24" rx="4" fill="#020906" stroke="#34d399" strokeWidth="1.5" />
            <text x="200" y="123" textAnchor="middle" fill="#34d399" fontSize="9" fontFamily="monospace" fontWeight="bold">{localizeText('CHRONOS | 110 KM/H')}</text>
            <path d="M 15,135 C 100,150 300,150 385,135" fill="none" stroke="#34d399" strokeWidth="8" strokeLinecap="round" filter="drop-shadow(0 0 15px #10b981)" />
          </svg>
        </div>
        <p className="text-[10px] text-emerald-300/80 font-mono text-center mt-1">{localizeText('Réacteurs Supraconducteurs • 110 km/h')}</p>
      </div>
    );
  }

  if (modelId === 7) {
    // TENZA CELESTIAL APEX OVERLORD
    return (
      <div className={`relative bg-gradient-to-b from-[#322405] to-[#120d02] border border-yellow-500/40 rounded-2xl p-4 overflow-hidden shadow-[0_0_35px_rgba(234,179,8,0.3)] flex flex-col items-center justify-between ${className}`}>
        <div className="w-full flex justify-between items-center mb-2">
          <span className="text-[10px] font-mono font-bold text-yellow-400 uppercase tracking-widest">CELESTIAL OVERLORD</span>
          <span className="text-[9px] font-mono px-2 py-0.5 rounded bg-yellow-500/20 text-yellow-300 font-bold border border-yellow-500/40">{priceSpeed(2500, 140)}</span>
        </div>
        <div className="relative w-full h-36 flex items-center justify-center my-2 bg-black/40 rounded-xl border border-yellow-500/30 p-2">
          <svg viewBox="0 0 400 200" className="w-full h-full drop-shadow-[0_0_25px_rgba(234,179,8,0.9)]">
            <ellipse cx="200" cy="175" rx="190" ry="24" fill="#eab308" opacity="0.45" filter="blur(18px)" />
            <ellipse cx="75" cy="155" rx="70" ry="17" fill="none" stroke="#eab308" strokeWidth="8" filter="drop-shadow(0 0 20px #eab308)" />
            <ellipse cx="75" cy="155" rx="70" ry="17" fill="none" stroke="#fef08a" strokeWidth="3" />
            <ellipse cx="325" cy="155" rx="70" ry="17" fill="none" stroke="#eab308" strokeWidth="8" filter="drop-shadow(0 0 20px #eab308)" />
            <ellipse cx="325" cy="155" rx="70" ry="17" fill="none" stroke="#fef08a" strokeWidth="3" />
            <path d="M 20,95 L 380,95 C 404,95 412,114 395,135 L 362,152 C 310,160 90,160 38,152 L 5,135 C -12,114 -4,95 20,95 Z" fill="#2b2003" stroke="#eab308" strokeWidth="2.8" />
            <rect x="130" y="106" width="140" height="26" rx="4" fill="#0d0a01" stroke="#facc15" strokeWidth="1.5" />
            <text x="200" y="122" textAnchor="middle" fill="#facc15" fontSize="9" fontFamily="monospace" fontWeight="bold">{localizeText('OVERLORD | 140 KM/H')}</text>
            <path d="M 10,135 C 100,152 300,152 390,135" fill="none" stroke="#facc15" strokeWidth="8" strokeLinecap="round" filter="drop-shadow(0 0 15px #eab308)" />
          </svg>
        </div>
        <p className="text-[10px] text-yellow-300/80 font-mono text-center mt-1">{localizeText('Confinement Antimatière Doré • 140 km/h')}</p>
      </div>
    );
  }

  if (modelId === 8) {
    // TENZA NEBULA SINGULARITY X
    return (
      <div className={`relative bg-gradient-to-b from-[#21093b] to-[#0a0214] border border-purple-500/40 rounded-2xl p-4 overflow-hidden shadow-[0_0_35px_rgba(139,92,246,0.3)] flex flex-col items-center justify-between ${className}`}>
        <div className="w-full flex justify-between items-center mb-2">
          <span className="text-[10px] font-mono font-bold text-purple-400 uppercase tracking-widest">NEBULA SINGULARITY X</span>
          <span className="text-[9px] font-mono px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 font-bold border border-purple-500/40">{priceSpeed(5000, 180)}</span>
        </div>
        <div className="relative w-full h-36 flex items-center justify-center my-2 bg-black/40 rounded-xl border border-purple-500/30 p-2">
          <svg viewBox="0 0 400 200" className="w-full h-full drop-shadow-[0_0_25px_rgba(139,92,246,0.9)]">
            <ellipse cx="200" cy="175" rx="190" ry="24" fill="#8b5cf6" opacity="0.45" filter="blur(18px)" />
            <ellipse cx="70" cy="154" rx="75" ry="18" fill="none" stroke="#8b5cf6" strokeWidth="9" filter="drop-shadow(0 0 22px #8b5cf6)" />
            <ellipse cx="70" cy="154" rx="75" ry="18" fill="none" stroke="#ddd6fe" strokeWidth="3.5" />
            <ellipse cx="330" cy="154" rx="75" ry="18" fill="none" stroke="#8b5cf6" strokeWidth="9" filter="drop-shadow(0 0 22px #8b5cf6)" />
            <ellipse cx="330" cy="154" rx="75" ry="18" fill="none" stroke="#ddd6fe" strokeWidth="3.5" />
            <path d="M 15,92 L 385,92 C 410,92 418,112 400,135 L 365,154 C 310,162 90,162 35,154 L 0,135 C -18,112 -10,92 15,92 Z" fill="#18072b" stroke="#8b5cf6" strokeWidth="3" />
            <rect x="125" y="104" width="150" height="28" rx="4" fill="#06020c" stroke="#a78bfa" strokeWidth="1.8" />
            <text x="200" y="121" textAnchor="middle" fill="#a78bfa" fontSize="9" fontFamily="monospace" fontWeight="bold">{localizeText('SINGULARITY | 180 KM/H')}</text>
            <path d="M 5,135 C 100,154 300,154 395,135" fill="none" stroke="#a78bfa" strokeWidth="9" strokeLinecap="round" filter="drop-shadow(0 0 18px #8b5cf6)" />
          </svg>
        </div>
        <p className="text-[10px] text-purple-300/80 font-mono text-center mt-1">{localizeText('Moteur à Trous de Ver • 180 km/h')}</p>
      </div>
    );
  }

  if (modelId === 9) {
    // TENZA CYBER PHANTOM 4D
    return (
      <div className={`relative bg-gradient-to-b from-[#032e35] to-[#010f12] border border-cyan-400/40 rounded-2xl p-4 overflow-hidden shadow-[0_0_35px_rgba(0,240,255,0.3)] flex flex-col items-center justify-between ${className}`}>
        <div className="w-full flex justify-between items-center mb-2">
          <span className="text-[10px] font-mono font-bold text-cyan-300 uppercase tracking-widest">CYBER PHANTOM 4D</span>
          <span className="text-[9px] font-mono px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-200 font-bold border border-cyan-400/40">{priceSpeed(7500, 210)}</span>
        </div>
        <div className="relative w-full h-36 flex items-center justify-center my-2 bg-black/40 rounded-xl border border-cyan-400/30 p-2">
          <svg viewBox="0 0 400 200" className="w-full h-full drop-shadow-[0_0_25px_rgba(0,240,255,0.9)]">
            <ellipse cx="200" cy="175" rx="190" ry="24" fill="#00f0ff" opacity="0.45" filter="blur(18px)" />
            <ellipse cx="65" cy="152" rx="80" ry="19" fill="none" stroke="#00f0ff" strokeWidth="9" filter="drop-shadow(0 0 25px #00f0ff)" />
            <ellipse cx="65" cy="152" rx="80" ry="19" fill="none" stroke="#cffafe" strokeWidth="3.5" />
            <ellipse cx="335" cy="152" rx="80" ry="19" fill="none" stroke="#00f0ff" strokeWidth="9" filter="drop-shadow(0 0 25px #00f0ff)" />
            <ellipse cx="335" cy="152" rx="80" ry="19" fill="none" stroke="#cffafe" strokeWidth="3.5" />
            <path d="M 10,90 L 390,90 C 415,90 425,110 405,135 L 370,156 C 310,165 90,165 30,156 L -5,135 C -25,110 -15,90 10,90 Z" fill="#021c21" stroke="#00f0ff" strokeWidth="3.2" />
            <rect x="120" y="102" width="160" height="30" rx="4" fill="#01070a" stroke="#22d3ee" strokeWidth="2" />
            <text x="200" y="120" textAnchor="middle" fill="#22d3ee" fontSize="9" fontFamily="monospace" fontWeight="bold">{localizeText('PHANTOM 4D | 210 KM/H')}</text>
            <path d="M 0,135 C 100,156 300,156 400,135" fill="none" stroke="#22d3ee" strokeWidth="9" strokeLinecap="round" filter="drop-shadow(0 0 20px #00f0ff)" />
          </svg>
        </div>
        <p className="text-[10px] text-cyan-300/80 font-mono text-center mt-1">{localizeText('Distorsion Holographique 4D • 210 km/h')}</p>
      </div>
    );
  }

  if (modelId === 10) {
    // TENZA SOLAR FLARE ULTRA
    return (
      <div className={`relative bg-gradient-to-b from-[#3d1105] to-[#140301] border border-orange-500/40 rounded-2xl p-4 overflow-hidden shadow-[0_0_35px_rgba(255,69,0,0.3)] flex flex-col items-center justify-between ${className}`}>
        <div className="w-full flex justify-between items-center mb-2">
          <span className="text-[10px] font-mono font-bold text-orange-400 uppercase tracking-widest">SOLAR FLARE ULTRA</span>
          <span className="text-[9px] font-mono px-2 py-0.5 rounded bg-orange-500/20 text-orange-300 font-bold border border-orange-500/40">{priceSpeed(10000, 240)}</span>
        </div>
        <div className="relative w-full h-36 flex items-center justify-center my-2 bg-black/40 rounded-xl border border-orange-500/30 p-2">
          <svg viewBox="0 0 400 200" className="w-full h-full drop-shadow-[0_0_25px_rgba(255,69,0,0.9)]">
            <ellipse cx="200" cy="175" rx="190" ry="24" fill="#ff4500" opacity="0.45" filter="blur(18px)" />
            <ellipse cx="60" cy="150" rx="85" ry="20" fill="none" stroke="#ff4500" strokeWidth="10" filter="drop-shadow(0 0 25px #ff4500)" />
            <ellipse cx="60" cy="150" rx="85" ry="20" fill="none" stroke="#fed7aa" strokeWidth="4" />
            <ellipse cx="340" cy="150" rx="85" ry="20" fill="none" stroke="#ff4500" strokeWidth="10" filter="drop-shadow(0 0 25px #ff4500)" />
            <ellipse cx="340" cy="150" rx="85" ry="20" fill="none" stroke="#fed7aa" strokeWidth="4" />
            <path d="M 5,88 L 395,88 C 420,88 430,108 410,135 L 372,158 C 310,168 90,168 28,158 L -10,135 C -30,108 -20,88 5,88 Z" fill="#2b0a02" stroke="#ff4500" strokeWidth="3.5" />
            <rect x="115" y="100" width="170" height="32" rx="4" fill="#080201" stroke="#fb923c" strokeWidth="2" />
            <text x="200" y="119" textAnchor="middle" fill="#fb923c" fontSize="9" fontFamily="monospace" fontWeight="bold">{localizeText('SOLAR FLARE | 240 KM/H')}</text>
            <path d="M -5,135 C 100,158 300,158 405,135" fill="none" stroke="#fb923c" strokeWidth="10" strokeLinecap="round" filter="drop-shadow(0 0 20px #ff4500)" />
          </svg>
        </div>
        <p className="text-[10px] text-orange-300/80 font-mono text-center mt-1">{localizeText('Fusion Solaire Plasma • 240 km/h')}</p>
      </div>
    );
  }

  if (modelId === 11) {
    // TENZA TITAN GODMODE GENESIS
    return (
      <div className={`relative bg-gradient-to-b from-[#2e2e38] to-[#0a0a0f] border border-white/50 rounded-2xl p-4 overflow-hidden shadow-[0_0_40px_rgba(255,255,255,0.35)] flex flex-col items-center justify-between ${className}`}>
        <div className="w-full flex justify-between items-center mb-2">
          <span className="text-[10px] font-mono font-bold text-white uppercase tracking-widest">GODMODE GENESIS</span>
          <span className="text-[9px] font-mono px-2 py-0.5 rounded bg-white/20 text-white font-bold border border-white/50">{priceSpeed(15000, 280)}</span>
        </div>
        <div className="relative w-full h-36 flex items-center justify-center my-2 bg-black/40 rounded-xl border border-white/30 p-2">
          <svg viewBox="0 0 400 200" className="w-full h-full drop-shadow-[0_0_30px_rgba(255,255,255,0.9)]">
            <ellipse cx="200" cy="175" rx="195" ry="25" fill="#ffffff" opacity="0.5" filter="blur(18px)" />
            <ellipse cx="55" cy="148" rx="90" ry="21" fill="none" stroke="#ffffff" strokeWidth="10" filter="drop-shadow(0 0 30px #ffffff)" />
            <ellipse cx="55" cy="148" rx="90" ry="21" fill="none" stroke="#e2e8f0" strokeWidth="4.5" />
            <ellipse cx="345" cy="148" rx="90" ry="21" fill="none" stroke="#ffffff" strokeWidth="10" filter="drop-shadow(0 0 30px #ffffff)" />
            <ellipse cx="345" cy="148" rx="90" ry="21" fill="none" stroke="#e2e8f0" strokeWidth="4.5" />
            <path d="M 0,85 L 400,85 C 428,85 438,105 415,135 L 375,160 C 310,170 90,170 25,160 L -15,135 C -38,105 -28,85 0,85 Z" fill="#1e1e26" stroke="#ffffff" strokeWidth="3.8" />
            <rect x="110" y="98" width="180" height="34" rx="4" fill="#050508" stroke="#ffffff" strokeWidth="2.2" />
            <text x="200" y="118" textAnchor="middle" fill="#ffffff" fontSize="9" fontFamily="monospace" fontWeight="bold">{localizeText('GODMODE GENESIS | 280 KM/H')}</text>
            <path d="M -10,135 C 100,160 300,160 410,135" fill="none" stroke="#ffffff" strokeWidth="10" strokeLinecap="round" filter="drop-shadow(0 0 25px #ffffff)" />
          </svg>
        </div>
        <p className="text-[10px] text-white/90 font-mono text-center mt-1">{localizeText('Coque Diamant Crystal Pur • 300 km/h')}</p>
      </div>
    );
  }

  if (modelId === 13) {
    return (
      <div className={`relative bg-gradient-to-b from-[#3b0764] via-[#1e1b4b] to-[#090514] border-2 border-fuchsia-500 rounded-2xl p-4 overflow-hidden shadow-[0_0_60px_rgba(217,70,239,0.7)] flex flex-col items-center justify-between ${className}`}>
        <div className="w-full flex justify-between items-center mb-2">
          <span className="text-[10px] font-mono font-extrabold text-fuchsia-300 uppercase tracking-widest animate-pulse">⚡ 100K SURPUISSANT</span>
          <span className="text-[9px] font-mono px-2.5 py-0.5 rounded bg-fuchsia-500/30 text-fuchsia-200 font-extrabold border border-fuchsia-400">{priceSpeed(100000, 380)}</span>
        </div>

        <div className="relative w-full h-36 flex items-center justify-center my-2 bg-black/80 rounded-xl border-2 border-fuchsia-400/60 p-2 shadow-[inset_0_0_25px_rgba(217,70,239,0.4)]">
          <svg viewBox="0 0 400 200" className="w-full h-full drop-shadow-[0_0_40px_rgba(217,70,239,1)]">
            <ellipse cx="200" cy="175" rx="195" ry="26" fill="#d946ef" opacity="0.7" filter="blur(16px)" />
            <ellipse cx="200" cy="175" rx="140" ry="18" fill="#38bdf8" opacity="0.5" filter="blur(12px)" />

            <ellipse cx="50" cy="142" rx="95" ry="22" fill="none" stroke="#d946ef" strokeWidth="12" filter="drop-shadow(0 0 30px #d946ef)" />
            <ellipse cx="50" cy="142" rx="95" ry="22" fill="none" stroke="#38bdf8" strokeWidth="5" />

            <ellipse cx="350" cy="142" rx="95" ry="22" fill="none" stroke="#d946ef" strokeWidth="12" filter="drop-shadow(0 0 30px #d946ef)" />
            <ellipse cx="350" cy="142" rx="95" ry="22" fill="none" stroke="#38bdf8" strokeWidth="5" />

            <path d="M -5,78 L 405,78 C 435,78 445,102 420,135 L 378,162 C 310,175 90,175 22,162 L -20,135 C -45,102 -35,78 -5,78 Z" fill="#180b2b" stroke="#d946ef" strokeWidth="5" />
            <path d="M 15,88 L 385,88 C 405,88 415,102 398,128 L 365,152 C 300,162 100,162 35,152 L 2,128 C -15,102 -5,88 15,88 Z" fill="#31103f" stroke="#38bdf8" strokeWidth="3" />

            <rect x="90" y="92" width="220" height="38" rx="6" fill="#090514" stroke="#d946ef" strokeWidth="2.5" />
            <text x="200" y="110" textAnchor="middle" fill="#f0abfc" fontSize="10" fontFamily="monospace" fontWeight="extrabold">{localizeText('🚀 HYPERION 380 KM/H 🚀')}</text>
            <text x="200" y="122" textAnchor="middle" fill="#38bdf8" fontSize="8" fontFamily="monospace" fontWeight="bold">SANS ASSURANCE • 450 KM • AUTOPILOT PRO</text>

            <path d="M -15,135 C 100,165 300,165 415,135" fill="none" stroke="#d946ef" strokeWidth="12" strokeLinecap="round" filter="drop-shadow(0 0 30px #d946ef)" />
            <path d="M -15,135 C 100,165 300,165 415,135" fill="none" stroke="#38bdf8" strokeWidth="4" strokeLinecap="round" />
          </svg>
        </div>

        <p className="text-[10px] text-fuchsia-200 font-mono text-center font-bold mt-1">{localizeText('Vitesse 380 KM/H • Autonomie 450 km • Sans Assurance • Autopilot Pro')}</p>
      </div>
    );
  }

  // TENZA ULTIMATE GODMODE INFINITY (MODEL 12)
  return (
    <div className={`relative bg-gradient-to-b from-[#052b36] via-[#1a0b36] to-[#04020a] border-2 border-cyan-400 rounded-2xl p-4 overflow-hidden shadow-[0_0_50px_rgba(0,240,255,0.6)] flex flex-col items-center justify-between ${className}`}>
      <div className="w-full flex justify-between items-center mb-2">
        <span className="text-[10px] font-mono font-extrabold text-cyan-300 uppercase tracking-widest animate-pulse">👑 HOVERBOARD ULTIME</span>
        <span className="text-[9px] font-mono px-2.5 py-0.5 rounded bg-cyan-500/30 text-cyan-200 font-extrabold border border-cyan-400">{priceSpeed(50000, 300)}</span>
      </div>

      <div className="relative w-full h-36 flex items-center justify-center my-2 bg-black/60 rounded-xl border-2 border-cyan-400/50 p-2 shadow-[inset_0_0_20px_rgba(0,240,255,0.3)]">
        <svg viewBox="0 0 400 200" className="w-full h-full drop-shadow-[0_0_35px_rgba(0,240,255,1)]">
          {/* Divine Gold & Cyan Ground Plasma Aura */}
          <ellipse cx="200" cy="175" rx="195" ry="26" fill="#00f0ff" opacity="0.6" filter="blur(16px)" />
          <ellipse cx="200" cy="175" rx="140" ry="18" fill="#fbbf24" opacity="0.4" filter="blur(12px)" />

          {/* Holographic Divine Wings / Rings */}
          <ellipse cx="50" cy="142" rx="95" ry="22" fill="none" stroke="#00f0ff" strokeWidth="12" filter="drop-shadow(0 0 30px #00f0ff)" />
          <ellipse cx="50" cy="142" rx="95" ry="22" fill="none" stroke="#fef08a" strokeWidth="5" />

          <ellipse cx="350" cy="142" rx="95" ry="22" fill="none" stroke="#00f0ff" strokeWidth="12" filter="drop-shadow(0 0 30px #00f0ff)" />
          <ellipse cx="350" cy="142" rx="95" ry="22" fill="none" stroke="#fef08a" strokeWidth="5" />

          {/* Ultimate Godmode Chassis */}
          <path d="M -5,78 L 405,78 C 435,78 445,102 420,135 L 378,162 C 310,175 90,175 22,162 L -20,135 C -45,102 -35,78 -5,78 Z" fill="#0f172a" stroke="#00f0ff" strokeWidth="4.5" />
          <path d="M 15,88 L 385,88 C 405,88 415,102 398,128 L 365,152 C 300,162 100,162 35,152 L 2,128 C -15,102 -5,88 15,88 Z" fill="#1e1b4b" stroke="#fbbf24" strokeWidth="2.5" />

          {/* Glowing HUD Screen */}
          <rect x="100" y="92" width="200" height="38" rx="6" fill="#020617" stroke="#00f0ff" strokeWidth="2.5" />
          <text x="200" y="110" textAnchor="middle" fill="#00f0ff" fontSize="10" fontFamily="monospace" fontWeight="extrabold">👑 ULTIMATE GODMODE 👑</text>
          <text x="200" y="122" textAnchor="middle" fill="#fef08a" fontSize="8" fontFamily="monospace" fontWeight="bold">{localizeText('300 KM/H • 400 KM • 0% TAXE')}</text>

          {/* Radiant Energy Line */}
          <path d="M -15,135 C 100,165 300,165 415,135" fill="none" stroke="#00f0ff" strokeWidth="12" strokeLinecap="round" filter="drop-shadow(0 0 30px #00f0ff)" />
          <path d="M -15,135 C 100,165 300,165 415,135" fill="none" stroke="#fef08a" strokeWidth="4" strokeLinecap="round" />
        </svg>
      </div>

      <p className="text-[10px] text-cyan-200 font-mono text-center font-bold mt-1">{localizeText('Autonomie 400 km • Autopilot Pro Inclus • Taxe 0% + Boost Distance')}</p>
    </div>
  );
};
