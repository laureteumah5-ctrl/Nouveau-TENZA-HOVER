import React, { useState } from 'react';
import {
  Play, Settings, Keyboard, ShoppingBag, Map as MapIcon, Trophy, Wrench, Music, BarChart3, GraduationCap, Code2, Database,
  LocateFixed, User, Shield, Gauge,
} from 'lucide-react';
import type { GameState, GameSettings, QualityMode } from '../types';
import { SUPPORTED_LANGUAGES, SupportedLanguage, setStoredLanguage, t } from '../utils/i18n';
import { DEFAULT_SETTINGS } from '../systems/SaveSystem';
import { audioEngine } from '../utils/audio';

type Target = 'shop' | 'map' | 'challenges' | 'station' | 'music' | 'stats' | 'tutorial' | 'devhub' | 'optimizer' | 'login' | 'insurance';

interface Props {
  isOpen: boolean;
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  onResume: () => void;
  onOpen: (m: Target) => void;
  onResetPosition: () => void;
}

const QUALITIES: { id: QualityMode; desc: string }[] = [
  { id: 'light', desc: 'quality_light_desc' },
  { id: 'standard', desc: 'quality_standard_desc' },
  { id: 'high', desc: 'quality_high_desc' },
  { id: 'ultra', desc: 'quality_ultra_desc' },
];

export const PauseModal: React.FC<Props> = ({ isOpen, gameState, setGameState, onResume, onOpen, onResetPosition }) => {
  const [tab, setTab] = useState<'menu' | 'settings' | 'controls'>('menu');
  if (!isOpen) return null;
  const lang = gameState.language || 'fr';
  const settings: GameSettings = { ...DEFAULT_SETTINGS, ...(gameState.settings || {}) };
  const setSetting = <K extends keyof GameSettings>(k: K, v: GameSettings[K]) => setGameState((p) => ({ ...p, settings: { ...DEFAULT_SETTINGS, ...(p.settings || {}), [k]: v } }));

  const go = (m: Target) => {
    audioEngine.playChime();
    onResume();
    onOpen(m);
  };

  const menuBtn = (icon: React.ReactNode, label: string, onClick: () => void, accent = false) => (
    <button
      key={label}
      onClick={onClick}
      className={`flex items-center gap-2.5 px-4 py-3 rounded-2xl border text-sm font-semibold transition-all ${accent ? 'bg-cyan-400 text-black border-cyan-300 hover:bg-cyan-300' : 'bg-white/[0.04] border-white/10 text-white/85 hover:border-cyan-400/50 hover:bg-cyan-400/10'}`}
    >
      {icon} {label}
    </button>
  );

  const slider = (label: string, value: number, min: number, max: number, step: number, onChange: (v: number) => void, fmt: (v: number) => string) => (
    <label className="block">
      <div className="flex justify-between text-xs text-white/60 mb-1"><span>{label}</span><span className="font-mono text-white/80">{fmt(value)}</span></div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-cyan-400" />
    </label>
  );

  const toggle = (label: string, value: boolean, onChange: (v: boolean) => void) => (
    <button onClick={() => onChange(!value)} className="flex items-center justify-between w-full px-3 py-2 rounded-xl bg-white/[0.03] border border-white/10 text-xs text-white/75">
      <span>{label}</span>
      <span className={`w-9 h-5 rounded-full relative transition-colors ${value ? 'bg-cyan-400' : 'bg-white/15'}`}>
        <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${value ? 'left-[18px]' : 'left-0.5'}`} />
      </span>
    </button>
  );

  return (
    <div className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[92vh] overflow-y-auto bg-[#070910]/95 border border-cyan-400/25 rounded-3xl shadow-[0_0_50px_rgba(6,182,212,0.18)]">
        <div className="flex items-center justify-between p-5 border-b border-white/10">
          <div>
            <h2 className="text-2xl font-black tracking-tight text-white">{t('pause_title', lang)}</h2>
            <p className="text-xs text-white/40 font-mono">TENZA HOVER · v2.0 · {gameState.currentUserAccount || t('guest', lang)}</p>
          </div>
          <div className="flex gap-1 p-1 rounded-xl bg-white/5 border border-white/10">
            {(['menu', 'settings', 'controls'] as const).map((k) => (
              <button key={k} onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 ${tab === k ? 'bg-cyan-400 text-black' : 'text-white/60 hover:text-white'}`}>
                {k === 'menu' ? <Play className="w-3.5 h-3.5" /> : k === 'settings' ? <Settings className="w-3.5 h-3.5" /> : <Keyboard className="w-3.5 h-3.5" />}
                {t(`pause_tab_${k}`, lang)}
              </button>
            ))}
          </div>
        </div>

        {tab === 'menu' && (
          <div className="p-5 grid grid-cols-2 md:grid-cols-3 gap-2.5">
            {menuBtn(<Play className="w-4 h-4" />, t('resume', lang), onResume, true)}
            {menuBtn(<ShoppingBag className="w-4 h-4" />, t('shop', lang), () => go('shop'))}
            {menuBtn(<MapIcon className="w-4 h-4" />, t('map', lang), () => go('map'))}
            {menuBtn(<Trophy className="w-4 h-4" />, t('challenges', lang), () => go('challenges'))}
            {menuBtn(<BarChart3 className="w-4 h-4" />, t('statistics', lang), () => go('stats'))}
            {menuBtn(<Wrench className="w-4 h-4" />, t('station', lang), () => go('station'))}
            {menuBtn(<Shield className="w-4 h-4" />, t('insurance', lang), () => go('insurance'))}
            {menuBtn(<Music className="w-4 h-4" />, t('music', lang), () => go('music'))}
            {menuBtn(<GraduationCap className="w-4 h-4" />, t('tutorial', lang), () => go('tutorial'))}
            {menuBtn(<User className="w-4 h-4" />, t('account', lang), () => go('login'))}
            {menuBtn(<LocateFixed className="w-4 h-4" />, t('reset_position', lang), () => { onResetPosition(); })}
            {menuBtn(<Database className="w-4 h-4" />, t('data_optimizer', lang), () => go('optimizer'))}
            {menuBtn(<Code2 className="w-4 h-4" />, t('dev_hub', lang), () => go('devhub'))}
          </div>
        )}

        {tab === 'settings' && (
          <div className="p-5 space-y-5">
            <section>
              <h3 className="text-xs font-bold uppercase tracking-wider text-cyan-300 mb-2 flex items-center gap-1.5"><Gauge className="w-3.5 h-3.5" />{t('graphics_quality', lang)}</h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                {QUALITIES.map((q) => (
                  <button
                    key={q.id}
                    onClick={() => setGameState((p) => ({ ...p, performanceMode: q.id }))}
                    className={`text-left p-3 rounded-2xl border ${gameState.performanceMode === q.id ? 'bg-cyan-400/15 border-cyan-400 text-white' : 'bg-white/[0.03] border-white/10 text-white/70 hover:border-white/30'}`}
                  >
                    <div className="font-black text-sm">{q.id.toUpperCase()}</div>
                    <div className="text-[10px] text-white/45 leading-snug mt-0.5">{t(q.desc, lang)}</div>
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-white/35 mt-1">{t('quality_aa_note', lang)}</p>
            </section>
            <section className="grid md:grid-cols-2 gap-4">
              {slider(t('traffic_density', lang), gameState.maxNpcTraffic ?? 18, 0, 40, 1, (v) => setGameState((p) => ({ ...p, maxNpcTraffic: v })), (v) => `${v}`)}
              {slider(t('pedestrian_density', lang), settings.maxPedestrians, 0, 60, 2, (v) => setSetting('maxPedestrians', v), (v) => `${v}`)}
              {slider(t('master_volume', lang), settings.masterVolume, 0, 1, 0.05, (v) => setSetting('masterVolume', v), (v) => `${Math.round(v * 100)}%`)}
              {slider(t('sfx_volume', lang), settings.sfxVolume, 0, 1, 0.05, (v) => setSetting('sfxVolume', v), (v) => `${Math.round(v * 100)}%`)}
              {slider(t('camera_sensitivity', lang), settings.cameraSensitivity, 0.2, 3, 0.1, (v) => setSetting('cameraSensitivity', v), (v) => v.toFixed(1))}
            </section>
            <section className="grid md:grid-cols-2 gap-2">
              {toggle(t('mouse_controls', lang), settings.mouseControls !== false, (v) => setSetting('mouseControls', v))}
              {toggle(t('mouse_look', lang), settings.mouseLook, (v) => setSetting('mouseLook', v))}
              {toggle(t('invert_y', lang), settings.invertY, (v) => setSetting('invertY', v))}
              {toggle(t('show_controls', lang), settings.showControlsHint, (v) => setSetting('showControlsHint', v))}
              {toggle(t('dynamic_weather', lang), settings.dynamicWeather, (v) => setSetting('dynamicWeather', v))}
              {toggle(t('car_horns', lang), settings.carHorns !== false, (v) => setSetting('carHorns', v))}
              {toggle(t('show_fps', lang), settings.showFps, (v) => setSetting('showFps', v))}
              {toggle(t('auto_fall', lang), gameState.physicsDebug?.autoFallOnCollision ?? true, (v) => setGameState((p) => ({ ...p, physicsDebug: { ...p.physicsDebug!, autoFallOnCollision: v } })))}
              {toggle(t('emergency_eject', lang), gameState.physicsDebug?.emergencyAutoEject ?? true, (v) => setGameState((p) => ({ ...p, physicsDebug: { ...p.physicsDebug!, emergencyAutoEject: v } })))}
              {toggle(t('precise_throttle', lang), Boolean(gameState.isPreciseThrottleMode), (v) => setGameState((p) => ({ ...p, isPreciseThrottleMode: v })))}
            </section>
            <section>
              <h3 className="text-xs font-bold uppercase tracking-wider text-cyan-300 mb-2">{t('language', lang)}</h3>
              <div className="flex flex-wrap gap-2">
                {SUPPORTED_LANGUAGES.map((l) => (
                  <button
                    key={l.code}
                    onClick={() => {
                      setStoredLanguage(l.code as SupportedLanguage);
                      setGameState((p) => ({ ...p, language: l.code as SupportedLanguage }));
                    }}
                    className={`px-3 py-1.5 rounded-xl border text-xs ${lang === l.code ? 'bg-cyan-400 text-black border-cyan-300 font-bold' : 'bg-white/5 border-white/10 text-white/70'}`}
                  >
                    {l.flag} {l.nativeName}
                  </button>
                ))}
              </div>
            </section>
          </div>
        )}

        {tab === 'controls' && (
          <div className="p-5 grid md:grid-cols-2 gap-4 text-xs">
            {[
              ['controls_board', [['W A S D / Z Q S D', 'ctl_keys_fallback'], ['key_shift', 'ctl_overdrive'], ['key_space', 'ctl_jump'], ['E', 'ctl_interact_full'], ['F', 'ctl_power'], ['L', 'ctl_lights'], ['V', 'ctl_mode'], ['R', 'ctl_cruise_full'], ['+ / −', 'ctl_cruise_step'], ['P', 'ctl_autopilot_full'], ['J', 'ctl_lane_keep'], ['Z', 'ctl_ap_lane_left'], ['X', 'ctl_ap_exit'], ['C', 'ctl_cinematic'], ['K', 'ctl_time']]],
              ['controls_mouse', [['ctl_wheel_scroll', 'ctl_lever'], ['ctl_click_lr', 'ctl_feet'], ['ctl_middle_1', 'ctl_lever_0'], ['ctl_middle_2', 'ctl_lever_100'], ['ctl_middle_3', 'ctl_lever_rev'], ['ctl_mouse_move', 'ctl_camera'], ['Ctrl + ctl_right_drag', 'ctl_orbit'], ['I / O', 'ctl_zoom']]],
              ['controls_general', [['M', 'map'], ['G', 'music'], ['H', 'ctl_help'], [';', 'ctl_mouse_toggle'], ['key_esc', 'ctl_pause']]],
            ].map(([title, rows]) => (
              <div key={title as string} className="rounded-2xl bg-white/[0.03] border border-white/10 p-4">
                <h3 className="font-bold text-cyan-300 uppercase tracking-wider mb-2">{t(title as string, lang)}</h3>
                <div className="space-y-1.5">
                  {(rows as string[][]).map(([k, v]) => (
                    <div key={k + v} className="flex justify-between gap-3">
                      <kbd className="font-mono text-white/90 bg-white/10 rounded px-1.5 py-0.5">{k.split(' ').map((w) => (w.startsWith('ctl_') || w.startsWith('key_') ? t(w, lang) : w)).join(' ')}</kbd>
                      <span className="text-white/60 text-right">{((x) => x.charAt(0).toUpperCase() + x.slice(1))(t(v, lang))}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="px-5 py-3 border-t border-white/10 text-[10px] font-mono text-white/35 flex justify-between">
          <span>{t('pause_footer', lang)}</span>
          <span>{t('autosave_on', lang)}</span>
        </div>
      </div>
    </div>
  );
};
