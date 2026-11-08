// An app's icon tile (home screen, dock, search, window titles) and a window
// title made of the app's icon and its name.
import React from 'react';
import type { PhoneAppId } from '../../systems/Phone';
import { APP_COLOR_CLASSES, appDef } from './apps';

/** The TENZA app's icon: a hoverboard floating over a lit ring, the brand under it. */
export const TenzaGlyph: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg viewBox="0 0 64 64" className={className} aria-hidden>
    <defs>
      <radialGradient id="tzg-bg" cx="50%" cy="35%" r="75%"><stop offset="0" stopColor="#0e7490" /><stop offset="0.6" stopColor="#0b1220" /><stop offset="1" stopColor="#020617" /></radialGradient>
      <linearGradient id="tzg-deck" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#334155" /><stop offset="0.5" stopColor="#94a3b8" /><stop offset="1" stopColor="#334155" /></linearGradient>
    </defs>
    <rect width="64" height="64" fill="url(#tzg-bg)" />
    <ellipse cx="32" cy="38" rx="17" ry="5" fill="none" stroke="#22d3ee" strokeWidth="2.2" opacity="0.95" />
    <ellipse cx="32" cy="38" rx="11" ry="2.8" fill="#22d3ee" opacity="0.35" />
    <path d="M13 27 Q32 21 51 27 L49 30.5 Q32 25.5 15 30.5 Z" fill="url(#tzg-deck)" />
    <path d="M15 30.5 Q32 25.5 49 30.5" stroke="#67e8f9" strokeWidth="1.3" fill="none" />
    <circle cx="20" cy="31.5" r="1.6" fill="#a5f3fc" /><circle cx="44" cy="31.5" r="1.6" fill="#a5f3fc" />
    <text x="32" y="55" textAnchor="middle" fontSize="8.5" fontWeight="800" letterSpacing="1.6" fill="#e0f2fe" fontFamily="system-ui, sans-serif">TENZA</text>
  </svg>
);

export const AppIcon: React.FC<{ id: PhoneAppId; size?: number; className?: string; badge?: number | 'dot' | null }> = ({ id, size = 52, className = '', badge }) => {
  const a = appDef(id);
  const Icon = a.icon;
  const radius = Math.round(size * 0.27);
  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center bg-gradient-to-b border ${APP_COLOR_CLASSES[a.color]} ${className}`}
      style={{ width: size, height: size, borderRadius: radius }}
      aria-hidden
    >
      {id === 'tenza'
        ? <span className="block w-full h-full overflow-hidden" style={{ borderRadius: radius - 1 }}><TenzaGlyph className="w-full h-full" /></span>
        : <Icon style={{ width: size * 0.5, height: size * 0.5 }} strokeWidth={2.1} />}
      {badge ? (
        badge === 'dot'
          ? <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-rose-500 border-2 border-slate-950" />
          : <span className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 rounded-full bg-rose-500 border-2 border-slate-950 text-[10px] font-black text-white flex items-center justify-center">{badge > 99 ? '99+' : badge}</span>
      ) : null}
    </span>
  );
};

/** A window's title: the app's icon at the left of its name. */
export const AppTitle: React.FC<{ id: PhoneAppId; size?: number; className?: string; children?: React.ReactNode }> = ({ id, size = 32, className = '', children }) => (
  <span className={`inline-flex items-center gap-2.5 min-w-0 ${className}`}>
    <AppIcon id={id} size={size} />
    <span className="truncate">{appDef(id).appName}</span>
    {children}
  </span>
);
