import React, { useEffect } from 'react';
import { Monitor, Cpu, Mouse, CheckCircle2, Sparkles, ShieldCheck, Zap } from 'lucide-react';
import { audioEngine } from '../utils/audio';
import { getStoredLanguage, t } from '../utils/i18n';
import { ControlModeChoice, type ControlMode } from './TouchpadShell';

interface PcNoticeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAcknowledge: (dontShowAgain: boolean) => void;
  /** Mouse, touchpad or keyboard: the choice, kept in the settings. */
  mode: ControlMode;
  onPickMode: (m: ControlMode) => void;
}

export const PcNoticeModal: React.FC<PcNoticeModalProps> = ({ isOpen, onClose, onAcknowledge, mode, onPickMode }) => {
  const [dontShowAgain, setDontShowAgain] = React.useState<boolean>(false);
  const lang = getStoredLanguage();

  useEffect(() => {
    if (isOpen) {
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
          e.preventDefault();
          audioEngine.playChime();
          onAcknowledge(dontShowAgain);
          onClose();
        }
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }
  }, [isOpen, dontShowAgain, onAcknowledge, onClose]);

  if (!isOpen) return null;

  const handleConfirm = () => {
    audioEngine.playChime();
    onAcknowledge(dontShowAgain);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[99999] bg-black/85 backdrop-blur-md flex items-center justify-center p-4 sm:p-6 animate-in fade-in duration-300 select-none">
      {/* Background glow effects */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-cyan-500/10 rounded-full blur-[100px] pointer-events-none" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[350px] h-[350px] bg-purple-500/10 rounded-full blur-[80px] pointer-events-none" />

      <div className="relative w-full max-w-xl bg-[#0b0f19] border-2 border-cyan-500/40 rounded-3xl overflow-hidden shadow-[0_0_60px_rgba(6,182,212,0.3)] flex flex-col p-6 sm:p-8 text-white">
        {/* Top Header with Icon */}
        <div className="flex items-center space-x-4 mb-6">
          <div className="w-14 h-14 rounded-2xl bg-cyan-500/10 border border-cyan-400/30 flex items-center justify-center text-cyan-400 shadow-[0_0_20px_rgba(6,182,212,0.3)] shrink-0">
            <Monitor className="w-7 h-7" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <span className="text-[11px] font-mono font-bold tracking-widest text-cyan-400 uppercase bg-cyan-500/10 px-2.5 py-0.5 rounded-full border border-cyan-400/20">
                {t('pc_badge', lang)}
              </span>
              <span className="text-[11px] font-mono text-white/40 uppercase">
                TENZA HOVER 3D
              </span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white uppercase italic mt-1">
              {t('pc_title', lang)}
            </h2>
          </div>
        </div>

        {/* Core Notice Box */}
        <div className="space-y-4 mb-6 text-sm text-white/80 leading-relaxed font-sans">
          <div className="bg-cyan-950/30 border border-cyan-500/20 rounded-2xl p-4 flex items-start space-x-3">
            <Cpu className="w-5 h-5 text-cyan-400 mt-0.5 shrink-0" />
            <div>
              <h4 className="text-xs font-bold text-cyan-300 uppercase mb-1">
                {t('pc_rec_title', lang)}
              </h4>
              <p className="text-xs text-white/70">
                {t('pc_rec_text', lang)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="bg-white/5 border border-white/10 rounded-xl p-3.5 flex items-start space-x-3">
              <Mouse className="w-5 h-5 text-purple-400 mt-0.5 shrink-0" />
              <div>
                <h5 className="text-[11px] font-bold text-purple-300 uppercase">{t('pc_controls_title', lang)}</h5>
                <p className="text-[11px] text-white/60">
                  {t('pc_controls_text', lang)}
                </p>
              </div>
            </div>

            <div className="bg-white/5 border border-white/10 rounded-xl p-3.5 flex items-start space-x-3">
              <Zap className="w-5 h-5 text-amber-400 mt-0.5 shrink-0" />
              <div>
                <h5 className="text-[11px] font-bold text-amber-300 uppercase">{t('pc_engine_title', lang)}</h5>
                <p className="text-[11px] text-white/60">
                  {t('pc_engine_text', lang)}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Mouse, touchpad or keyboard: picking one starts the game with it */}
        <div className="mb-5 space-y-2">
          <h4 className="text-xs font-bold text-cyan-300 uppercase">{t('pc_choose', lang)}</h4>
          <ControlModeChoice lang={lang} value={mode} onPick={(m) => {
            onPickMode(m);
            handleConfirm();
          }} />
        </div>

        {/* Dont show again checkbox */}
        <div className="flex items-center justify-between pt-2 pb-5 border-t border-white/10">
          <label className="flex items-center space-x-2.5 cursor-pointer select-none text-xs text-white/60 hover:text-white/90 transition-colors">
            <input
              type="checkbox"
              checked={dontShowAgain}
              onChange={(e) => setDontShowAgain(e.target.checked)}
              className="w-4 h-4 rounded border-white/20 bg-white/5 text-cyan-500 focus:ring-cyan-400/40 cursor-pointer"
            />
            <span>{t('pc_dont_show', lang)}</span>
          </label>

          <span className="text-[11px] font-mono text-white/30 hidden sm:inline-block">
            {t('pc_keys_hint', lang)}
          </span>
        </div>

        {/* Big Action OK Button */}
        <button
          id="btn-confirm-pc-notice"
          onClick={handleConfirm}
          className="w-full py-4 bg-gradient-to-r from-cyan-500 via-sky-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-black font-black uppercase tracking-widest text-sm rounded-2xl transition-all shadow-[0_0_30px_rgba(6,182,212,0.4)] hover:shadow-[0_0_40px_rgba(6,182,212,0.6)] active:scale-95 flex items-center justify-center space-x-2 cursor-pointer"
        >
          <CheckCircle2 className="w-5 h-5 text-black" />
          <span>{t('pc_ok', lang)}</span>
        </button>
      </div>
    </div>
  );
};
