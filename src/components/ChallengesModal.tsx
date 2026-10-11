import React from 'react';
import { Award, CheckCircle2, Sparkles, X, Gauge, Route, Gem, Scale, Zap } from 'lucide-react';
import type { GameState } from '../types';
import { getAllDailyChallenges, getChallengeKind, getChallengeProgress } from '../data/challenges';
import { claimChallenge } from '../systems/GameRules';
import { audioEngine } from '../utils/audio';
import { t } from '../utils/i18n';
import { distUnit, distValue, fmtMoney, localizeText, speedUnit, speedValue } from '../utils/units';

const ICONS = { speed: Gauge, distance: Route, collect: Gem, no_fall: Scale, overdrive: Zap };

export const ChallengesModal: React.FC<{ gameState: GameState; setGameState: React.Dispatch<React.SetStateAction<GameState>>; onClose: () => void }> = ({ gameState, setGameState, onClose }) => {
  const lang = gameState.language || 'fr';
  const claimed = new Set(gameState.claimedChallengeIds || []);
  const list = getAllDailyChallenges(gameState);

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4 short:p-0 short:items-stretch">
      <div className="w-full max-w-3xl max-h-[88dvh] flex flex-col bg-[#080a12] border border-amber-400/25 rounded-3xl overflow-hidden shadow-[0_0_40px_rgba(245,158,11,0.15)] short:max-w-none short:w-full short:h-dvh short:max-h-dvh short:rounded-none short:border-0">
        <div className="flex items-center justify-between p-5 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-300"><Sparkles className="w-5 h-5" /></div>
            <div>
              <h2 className="text-lg font-bold text-white uppercase">{t('quests_challenges', lang)}</h2>
              <p className="text-xs text-white/40">{t('challenges_subtitle', lang)}</p>
            </div>
          </div>
          <button onClick={onClose} className="w-10 h-10 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-5 overflow-y-auto space-y-3">
          {list.map((ch) => {
            const kind = getChallengeKind(ch.id);
            const Icon = ICONS[kind];
            const cur = getChallengeProgress(ch, gameState);
            const isClaimed = claimed.has(ch.id);
            const done = isClaimed || cur >= ch.targetValue;
            const ratio = isClaimed ? 1 : Math.min(1, Math.max(0, cur / ch.targetValue));
            const fmt = (v: number) => (ch.unit === 'km' ? distValue(v).toFixed(2) : ch.unit === 'km/h' ? Math.floor(speedValue(v)).toString() : Math.floor(v).toString());
            return (
              <div key={ch.id} className={`p-4 rounded-2xl border flex items-center gap-4 ${isClaimed ? 'bg-emerald-950/20 border-emerald-500/30' : done ? 'bg-amber-950/30 border-amber-400/60' : 'bg-white/[0.03] border-white/10'}`}>
                <div className={`w-11 h-11 shrink-0 rounded-xl flex items-center justify-center ${done ? 'bg-amber-400/20 text-amber-300' : 'bg-white/5 text-cyan-300'}`}><Icon className="w-5 h-5" /></div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-white text-sm">{localizeText(ch.title)}</span>
                    {ch.id.startsWith('dyn_') && <span className="text-[9px] px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-200 font-mono">{t('daily', lang)}</span>}
                  </div>
                  <p className="text-xs text-white/50">{localizeText(ch.description)}</p>
                  <div className="mt-2 h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div className={`h-full ${done ? 'bg-amber-400' : 'bg-cyan-400'}`} style={{ width: `${ratio * 100}%` }} />
                  </div>
                  <div className="flex justify-between text-[10px] font-mono text-white/40 mt-1">
                    <span>{fmt(Math.min(cur, ch.targetValue))} / {fmt(ch.targetValue)} {ch.unit === 'km' ? distUnit() : ch.unit === 'km/h' ? speedUnit() : ch.unit}</span>
                    <span className="text-amber-300">+{fmtMoney(ch.rewardMoney)}</span>
                  </div>
                </div>
                <div className="w-28 shrink-0">
                  {isClaimed ? (
                    <div className="text-emerald-300 text-xs font-bold flex items-center justify-center gap-1"><CheckCircle2 className="w-4 h-4" />{t('claimed', lang)}</div>
                  ) : done ? (
                    <button
                      onClick={() => {
                        audioEngine.playPurchaseSound();
                        setGameState((p) => claimChallenge(p, ch.id));
                      }}
                      className="w-full py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-black text-xs font-black flex items-center justify-center gap-1"
                    >
                      <Award className="w-4 h-4" /> {t('claim', lang)}
                    </button>
                  ) : (
                    <div className="text-center text-[11px] text-white/40 font-mono">{Math.round(ratio * 100)}%</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
