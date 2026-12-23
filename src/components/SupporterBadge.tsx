// Le badge « SUPPORTER » : profil, boutique, et en ligne (liste des joueurs,
// messages). À part de la carte du pack : le jeu l'affiche sans la charger.
import React from 'react';
import { BadgeCheck } from 'lucide-react';

export const SupporterBadge: React.FC<{ className?: string; /** La coche seule (messages en jeu). */ mini?: boolean }> = ({ className = '', mini = false }) => (
  <span title="Supporter" aria-label="Supporter" className={`inline-flex items-center gap-0.5 rounded-full bg-gradient-to-r from-cyan-300 to-emerald-300 text-slate-950 align-middle ${mini ? 'p-px' : 'px-1.5 py-0.5'} text-[9.5px] font-black tracking-wide ${className}`} data-testid="supporter-badge">
    <BadgeCheck className="w-3 h-3" />{mini ? null : 'SUPPORTER'}
  </span>
);
