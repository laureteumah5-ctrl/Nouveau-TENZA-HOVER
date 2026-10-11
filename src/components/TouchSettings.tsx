// Pause › Settings › Touch (shown on touch devices): touch controls on / off,
// steering by swiping or tilting, automatic acceleration, sensitivity,
// left-handed zones, vibrations, and the gestures tutorial again.
import React from 'react';
import { Smartphone } from 'lucide-react';
import type { GameSettings } from '../types';
import { t, type SupportedLanguage } from '../utils/i18n';
import { requestTiltPermission } from '../utils/device';

export const TouchSettings: React.FC<{
  lang: SupportedLanguage;
  settings: GameSettings;
  setSetting: <K extends keyof GameSettings>(k: K, v: GameSettings[K]) => void;
  /** Tilt refused / unavailable: a notification. */
  onTiltRefused: () => void;
}> = ({ lang, settings, setSetting, onTiltRefused }) => {
  const mode = settings.touchControls ?? 'auto';
  const steering = settings.touchSteering ?? 'swipe';
  const sens = settings.touchSensitivity ?? 1;
  const choice = <T extends string>(value: T, current: T, label: string, onPick: (v: T) => void) => (
    <button key={value} onClick={() => onPick(value)} role="radio" aria-checked={current === value} className={`sp-btn p-2 min-h-11 ${current === value ? 'sp-primary' : ''}`}>
      <span className="sp-screen text-xs">{label}</span>
    </button>
  );
  const toggle = (label: string, value: boolean, onChange: (v: boolean) => void) => (
    <button onClick={() => onChange(!value)} className="flex items-center justify-between gap-3 w-full px-3 py-2 min-h-11 sp-inset text-xs sp-engraved text-left">
      <span>{label}</span>
      <span className="sp-switch" data-on={value}><i /></span>
    </button>
  );
  // The tilt asks for the gyroscope from this tap (iOS); refused: stay on swiping
  const pickSteering = async (v: 'swipe' | 'tilt') => {
    if (v === 'tilt' && !(await requestTiltPermission())) {
      onTiltRefused();
      return;
    }
    setSetting('touchSteering', v);
  };
  return (
    <section className="sp-inset p-3 space-y-3" data-testid="touch-settings">
      <h3 className="sp-serif text-sm font-bold uppercase tracking-wider text-teal-200 flex items-center gap-1.5"><Smartphone className="w-4 h-4" />{t('touch_title', lang)}</h3>
      <div className="space-y-1.5">
        <div className="text-xs sp-engraved">{t('touch_controls', lang)}</div>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={t('touch_controls', lang)}>
          {(['auto', 'on', 'off'] as const).map((v) => choice(v, mode, t(`touch_${v}`, lang), (x) => setSetting('touchControls', x)))}
        </div>
      </div>
      <div className="space-y-1.5">
        <div className="text-xs sp-engraved">{t('touch_steering', lang)}</div>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t('touch_steering', lang)}>
          {(['swipe', 'tilt'] as const).map((v) => choice(v, steering, t(`touch_${v}`, lang), (x) => { void pickSteering(x); }))}
        </div>
      </div>
      <label className="block">
        <div className="flex justify-between text-xs sp-engraved mb-1"><span>{t('touch_sensitivity', lang)}</span><span className="font-mono text-teal-200">{sens.toFixed(1)}</span></div>
        <input type="range" min={0.5} max={2} step={0.1} value={sens} onChange={(e) => setSetting('touchSensitivity', Number(e.target.value))} className="w-full accent-teal-400 min-h-8" />
      </label>
      <div className="grid md:grid-cols-2 gap-2">
        {toggle(t('touch_auto_accel', lang), settings.touchAutoAccel !== false, (v) => setSetting('touchAutoAccel', v))}
        {toggle(t('touch_left_handed', lang), Boolean(settings.touchLeftHanded), (v) => setSetting('touchLeftHanded', v))}
        {toggle(t('touch_haptics', lang), settings.touchHaptics !== false, (v) => setSetting('touchHaptics', v))}
        <button onClick={() => setSetting('touchTutorialSeen', false)} className="sp-btn p-2 min-h-11"><span className="sp-screen text-xs">{t('touch_tutorial_again', lang)}</span></button>
      </div>
      <p className="text-[10px] sp-engraved opacity-80">{t('touch_note', lang)}</p>
    </section>
  );
};
