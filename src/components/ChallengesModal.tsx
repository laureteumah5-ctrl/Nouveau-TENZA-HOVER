import React from 'react';
import { GameState, INITIAL_CHALLENGES } from '../types';
import { X, Sparkles, CheckCircle2, Award, ArrowRight } from 'lucide-react';
import { audioEngine } from '../utils/audio';

interface ChallengesModalProps {
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  onClose: () => void;
}

export const ChallengesModal: React.FC<ChallengesModalProps> = ({ gameState, setGameState, onClose }) => {
  const claimedSet = new Set(gameState.claimedChallengeIds || []);

  const claimReward = (challengeId: string, reward: number) => {
    if (claimedSet.has(challengeId)) return;
    audioEngine.playPurchaseSound();
    setGameState((prev) => ({
      ...prev,
      money: prev.money + reward,
      claimedChallengeIds: [...(prev.claimedChallengeIds || []), challengeId],
    }));
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-lg flex items-center justify-center p-6 animate-in fade-in duration-200">
      <div className="bg-[#0a0a10] border border-white/20 w-full max-w-3xl rounded-3xl overflow-hidden shadow-[0_0_50px_rgba(245,158,11,0.2)] flex flex-col max-h-[85vh]">
        
        {/* Header */}
        <div className="p-6 border-b border-white/10 flex justify-between items-center bg-black/40">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-amber-600/20 border border-amber-500/40 flex items-center justify-center text-amber-400">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl font-bold tracking-tight text-white uppercase italic flex items-center space-x-2">
                <span>Quêtes & Défis Street</span>
              </h2>
              <p className="text-white/40 text-xs">Accomplissez les objectifs de pilotage pour débloquer des primes en Cash TENZA</p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10 text-white/60 hover:text-white flex items-center justify-center transition-all"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-4 custom-scrollbar">
          {[...INITIAL_CHALLENGES, ...(gameState.dynamicChallenges || [])].map((ch) => {
            let currentVal = 0;
            if (ch.id === 'speed_40') currentVal = gameState.playerSpeedKmh;
            if (ch.id === 'speed_100') currentVal = gameState.playerSpeedKmh;
            if (ch.id === 'distance_5') currentVal = gameState.totalOdometerKm - (gameState.dailyOdometerStartKm ?? 0);
            if (ch.id === 'no_fall_2') currentVal = gameState.sessionDistanceKm;
            if (ch.id === 'collect_5') currentVal = gameState.collectiblesFound - (gameState.dailyCollectiblesStart ?? 0);
            if (ch.id === 'overdrive_boost') currentVal = gameState.isOverdriveActive ? 1 : (gameState.claimedChallengeIds?.includes('overdrive_boost') ? 1 : 0);
            
            if (ch.id.startsWith('dyn_speed_')) currentVal = gameState.playerSpeedKmh;
            if (ch.id.startsWith('dyn_distance_')) currentVal = gameState.totalOdometerKm - (gameState.dailyOdometerStartKm ?? 0);
            if (ch.id.startsWith('dyn_collect_')) currentVal = gameState.collectiblesFound - (gameState.dailyCollectiblesStart ?? 0);

            const isClaimed = claimedSet.has(ch.id);
            const isCompleted = isClaimed || currentVal >= ch.targetValue;
            const progressRatio = isClaimed ? 1 : Math.min(Math.max(currentVal / ch.targetValue, 0), 1);

            return (
              <div
                key={ch.id}
                className={`border p-5 rounded-2xl flex items-center justify-between transition-all ${
                  isClaimed
                    ? 'bg-emerald-950/20 border-emerald-500/30'
                    : isCompleted
                    ? 'bg-amber-950/30 border-amber-500/50 shadow-[0_0_20px_rgba(245,158,11,0.15)]'
                    : 'bg-white/5 border-white/10 hover:border-white/20'
                }`}
              >
                <div className="flex items-start space-x-4 flex-1 mr-6">
                  <div className={`w-10 h-10 rounded-xl border flex items-center justify-center mt-1 shrink-0 ${
                    isClaimed
                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400'
                      : isCompleted
                      ? 'bg-amber-500/20 border-amber-500/40 text-amber-400 animate-bounce'
                      : 'bg-white/5 border-white/10 text-white/50'
                  }`}>
                    <Award className="w-5 h-5" />
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center space-x-2">
                      <h3 className="text-base font-bold text-white">{ch.title}</h3>
                      {isClaimed && (
                        <span className="bg-emerald-500/20 text-emerald-300 text-[10px] font-mono font-bold px-2 py-0.5 rounded border border-emerald-500/40">
                          PAYÉ
                        </span>
                      )}
                    </div>
                    <p className="text-white/50 text-xs mb-3">{ch.description}</p>

                    {/* Progress Bar */}
                    <div className="w-full h-2 bg-white/10 rounded-full overflow-hidden border border-white/5">
                      <div
                        className={`h-full transition-all duration-300 ${
                          isClaimed ? 'bg-emerald-400' : 'bg-amber-500 shadow-[0_0_10px_#f59e0b]'
                        }`}
                        style={{ width: `${progressRatio * 100}%` }}
                      />
                    </div>
                    <div className="mt-1 text-right text-[10px] font-mono text-white/40">
                      {isClaimed ? `${ch.targetValue} / ${ch.targetValue} ${ch.unit}` : `${currentVal.toFixed(1)} / ${ch.targetValue} ${ch.unit}`}
                    </div>
                  </div>
                </div>

                <div>
                  {isClaimed ? (
                    <div className="px-4 py-2.5 bg-emerald-900/40 border border-emerald-500/40 rounded-xl text-emerald-300 text-xs font-mono font-bold flex items-center space-x-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      <span>Réclamé (+{ch.rewardMoney} $)</span>
                    </div>
                  ) : isCompleted ? (
                    <button
                      onClick={() => claimReward(ch.id, ch.rewardMoney)}
                      className="px-5 py-3 bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs uppercase tracking-widest rounded-xl transition-all shadow-[0_0_15px_rgba(245,158,11,0.5)] flex items-center space-x-2 cursor-pointer active:scale-95"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Réclamer +{ch.rewardMoney} $</span>
                    </button>
                  ) : (
                    <div className="px-4 py-2 bg-white/5 border border-white/10 rounded-xl text-white/30 text-xs font-mono font-bold">
                      +{ch.rewardMoney} $
                    </div>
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
