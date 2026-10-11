import React from 'react';
import { BatteryCharging, Coins, Sparkles, Zap } from 'lucide-react';
import { t } from '../utils/i18n';
import { fmtMoney } from '../utils/units';

export const DailyRewardModal: React.FC<{ amount: number; lang: string; onClose: () => void }> = ({ amount, lang, onClose }) => {
  const l = lang as 'fr';
  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-6 short:p-0 short:items-stretch">
      <div className="bg-[#0b0c14] border border-amber-500/40 w-full max-w-md rounded-3xl p-8 text-center shadow-[0_0_50px_rgba(245,158,11,0.2)] short:max-w-none short:w-full short:h-dvh short:max-h-dvh short:rounded-none short:border-0 short:overflow-y-auto">
        <div className="mx-auto w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 mb-5">
          <Sparkles className="w-8 h-8" />
        </div>
        <h2 className="text-2xl font-black text-white uppercase italic mb-2">{t('daily_bonus_title', l)}</h2>
        <p className="text-white/60 text-sm mb-6">{t('daily_bonus_desc', l)}</p>
        <div className="grid grid-cols-2 gap-3 mb-6">
          <div className="bg-white/5 border border-white/10 rounded-2xl p-4 flex flex-col items-center">
            <Coins className="w-7 h-7 text-amber-400 mb-1" />
            <span className="text-lg font-extrabold text-amber-300">+{fmtMoney(amount)}</span>
          </div>
          <div className="bg-white/5 border border-white/10 rounded-2xl p-4 flex flex-col items-center">
            <BatteryCharging className="w-7 h-7 text-cyan-400 mb-1" />
            <span className="text-lg font-extrabold text-cyan-300">100%</span>
          </div>
        </div>
        <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-2xl p-3 mb-6 text-left flex items-start gap-2">
          <Zap className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
          <p className="text-[11px] text-white/60">{t('daily_challenges_reset', l)}</p>
        </div>
        <button onClick={onClose} className="w-full py-3.5 bg-amber-500 hover:bg-amber-400 text-black font-black uppercase tracking-widest rounded-2xl transition-all">
          {t('daily_bonus_start', l)}
        </button>
      </div>
    </div>
  );
};
