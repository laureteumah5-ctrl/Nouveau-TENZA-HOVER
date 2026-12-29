// Pause menu, steampunk style: brass frame and riveted iron plate over an
// illustrated steampunk city, plaque buttons (brass medallion + teal glass
// screen), tabs Menu / Settings / Controls, menu music bar as a brass cylinder.
import React, { useEffect, useState } from 'react';
import {
  Play, Settings, Keyboard, Map as MapIcon, Trophy, Wrench, Music, BarChart3, GraduationCap, Code2, Database,
  LocateFixed, PencilRuler, User, Shield, Gauge, Users, Sun, MessageSquareText, Sparkles, Globe2,
} from 'lucide-react';
import { ChristmasBackdrop, ChristmasGarland, ChristmasRibbon, christmasTheme } from './christmas';
import { Rivets, SteampunkBackdrop } from './steampunk';
import { speedFxOn } from '../systems/SpeedRush';
import type { GameState, GameSettings, QualityMode } from '../types';
import { SUPPORTED_LANGUAGES, SupportedLanguage, setStoredLanguage, t } from '../utils/i18n';
import { FlagIcon } from './FlagIcon';
import { SKYBOX_MODES, skyboxAt } from '../data/skybox';
import { CurrencyUnitsSettings } from './CurrencyUnitsSettings';
import { ExperienceSettings } from './ExperienceSettings';
import { HoverColorSettings } from './HoverColorSettings';
import { TouchSettings } from './TouchSettings';
import { TouchpadSettings } from './TouchpadShell';
import type { GameAction } from '../game/engine/InputManager';
import { useHasTouch, useIsTouch } from '../utils/device';
import { notify, tr } from '../systems/GameRules';
import { hoverboardAudioPlayer } from '../utils/hoverboardAudioPlayer';
import { DEFAULT_SETTINGS } from '../systems/SaveSystem';
import { audioEngine } from '../utils/audio';
import { APP_VERSION, BUILD_DATE, buildDateLabel } from '../version';
import { PwaStrip } from './PwaControls';
import { useSwUpdate } from '../pwa/registerSW';
import { appName } from './phone/apps';
import type { PhoneAppId } from '../systems/Phone';

const TENZA_LOGO = new URL('../assets/brand/tenza-logo.webp', import.meta.url).href;

type Target = 'shop' | 'map' | 'challenges' | 'station' | 'music' | 'stats' | 'tutorial' | 'devhub' | 'optimizer' | 'login' | 'insurance' | 'multiplayer' | 'feedback' | 'news' | 'custom' | 'world';

interface Props {
  isOpen: boolean;
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  onResume: () => void;
  onOpen: (m: Target) => void;
  onResetPosition: () => void;
  /** Menu music bar, shown under the panel (brass cylinder). */
  musicBar?: React.ReactNode;
  /** A game action from the Controls list (touchpad mode: no keyboard). */
  onGameAction?: (a: GameAction) => void;
  /** Opened from the phone on a tab (Manual = controls). */
  initialTab?: 'menu' | 'settings' | 'controls';
  /** Save and go back to the start screen. */
  onQuit?: () => void;
  /** Saves, then reloads the page (the graphics settings that only apply at load). */
  onReload?: () => void;
}

/** Touchpad mode: the keyboard-only actions as menu buttons (the radial menu has them too). */
const PAD_ACTIONS: GameAction[] = ['view', 'freeCam', 'lights', 'autopilot', 'cruise', 'horn', 'power', 'laneKeep', 'regen', 'driveMode', 'timeCycle', 'speedLimit', 'map', 'chat', 'help'];

const QUALITIES: { id: QualityMode; desc: string }[] = [
  { id: 'mobile', desc: 'qd_mobile' },
  { id: 'light', desc: 'qd_light' },
  { id: 'standard', desc: 'qd_standard' },
  { id: 'high', desc: 'qd_high' },
  { id: 'ultra', desc: 'qd_ultra' },
];

const SETTINGS_GROUPS = ['graphics', 'audio', 'controls', 'interface'] as const;
type SettingsGroup = (typeof SETTINGS_GROUPS)[number];

export const PauseModal: React.FC<Props> = ({ isOpen, gameState, setGameState, onResume, onOpen, onResetPosition, musicBar, onGameAction, initialTab, onQuit, onReload }) => {
  // (the quality the game was loaded with: some settings only change on the next load)
  const [bootQuality] = useState(() => gameState.performanceMode || 'standard');
  // Quit takes two taps (a stray touch does not lose the game screen)
  const [quitArmed, setQuitArmed] = useState(false);
  // Volume of the music out of the board (the music player's own setting)
  const [musicVolume, setMusicVolume] = useState(() => hoverboardAudioPlayer.getState().volume);
  useEffect(() => hoverboardAudioPlayer.subscribe(() => setMusicVolume(hoverboardAudioPlayer.getState().volume)), []);
  const [tab, setTab] = useState<'menu' | 'settings' | 'controls'>('menu');
  const swVersion = useSwUpdate().current;
  const [group, setGroup] = useState<SettingsGroup>('graphics');
  // (each opening starts on the tab asked for, the menu otherwise)
  useEffect(() => {
    if (isOpen) setTab(initialTab ?? 'menu');
  }, [isOpen, initialTab]);
  const hasTouch = useHasTouch();
  const touchMode = useIsTouch(gameState.settings?.touchControls);
  if (!isOpen) return null;
  const padMode = !touchMode && Boolean(gameState.settings?.touchpadControls);
  const lang = gameState.language || 'fr';
  const settings: GameSettings = { ...DEFAULT_SETTINGS, ...(gameState.settings || {}) };
  const xmas = christmasTheme(settings);
  const setSetting = <K extends keyof GameSettings>(k: K, v: GameSettings[K]) => setGameState((p) => ({ ...p, settings: { ...DEFAULT_SETTINGS, ...(p.settings || {}), [k]: v } }));

  const go = (m: Target) => {
    audioEngine.playChime();
    onResume();
    onOpen(m);
  };

  // Plaque button: brass medallion with the icon, label on a teal glass screen
  const menuBtn = (icon: React.ReactNode, label: string, onClick: () => void, primary = false) => (
    <button key={label} onClick={onClick} className={`sp-btn ${primary ? 'sp-primary' : ''}`}>
      <span className="sp-medal">{icon}</span>
      <span className="sp-screen truncate">{label}</span>
    </button>
  );

  const slider = (label: string, value: number, min: number, max: number, step: number, onChange: (v: number) => void, fmt: (v: number) => string) => (
    <label className="block">
      <div className="flex justify-between text-[11px] sp-engraved mb-0.5"><span>{label}</span><span className="font-mono text-teal-200">{fmt(value)}</span></div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-teal-400" />
    </label>
  );

  const toggle = (label: string, value: boolean, onChange: (v: boolean) => void) => (
    <button onClick={() => onChange(!value)} className="flex items-center justify-between gap-2 w-full px-2.5 py-1.5 sp-inset text-[11px] sp-engraved text-left">
      <span>{label}</span>
      <span className="sp-switch" data-on={value}><i /></span>
    </button>
  );

  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto" role="dialog" aria-modal="true" aria-label={t('pause_title', lang)}>
      <SteampunkBackdrop />
      {xmas && <ChristmasBackdrop />}
      <div className="relative min-h-full flex flex-col items-center justify-center gap-5 px-4 py-6">
        <div className="sp-frame w-full max-w-4xl relative">
          {xmas && <ChristmasGarland />}
          <Rivets />
          <div className="sp-plate p-3 md:p-4">
            {/* Title plate + tabs plate */}
            <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 mb-3">
              <div className="sp-copper px-4 py-2.5 min-w-0 flex items-center gap-3">
                {/* the game's logo */}
                <img src={TENZA_LOGO} alt="TENZA" className="w-12 h-12 md:w-14 md:h-14 rounded-md object-cover shadow-[0_2px_8px_rgba(0,0,0,0.5)] shrink-0 -rotate-3" data-testid="pause-logo" />
                <div className="min-w-0">
                  <h2 className="sp-serif sp-title text-3xl md:text-4xl font-extrabold leading-none flex items-center gap-2 flex-wrap">{t('pause_title', lang)}{xmas && <ChristmasRibbon text={t('xmas_greeting', lang)} />}</h2>
                  <p className="sp-engraved text-xs md:text-sm mt-1 font-semibold">TENZA HOVER - v{APP_VERSION}{BUILD_DATE ? ` (${buildDateLabel(lang)})` : ''}{swVersion ? <span className="opacity-70" data-testid="sw-version"> · cache {swVersion}</span> : null} - {gameState.currentUserAccount || t('guest', lang)}</p>
                </div>
              </div>
              <div className="sp-copper p-2 flex flex-wrap items-center gap-1.5 self-stretch min-w-0" role="tablist">
                {(['menu', 'settings', 'controls'] as const).map((k) => (
                  <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className="sp-tab">
                    {k === 'menu' ? <Play className="w-3.5 h-3.5" /> : k === 'settings' ? <Settings className="w-3.5 h-3.5" /> : <Keyboard className="w-3.5 h-3.5" />}
                    {k === 'controls' ? appName('manual') : t(`pause_tab_${k}`, lang)}
                  </button>
                ))}
              </div>
            </div>

            {tab === 'menu' && <div className="px-1 pb-2"><PwaStrip lang={lang} /></div>}
            {tab === 'menu' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 p-1">
                {menuBtn(<Play className="w-6 h-6" />, t('resume', lang), onResume, true)}
                {menuBtn(<MapIcon className="w-5 h-5" />, appName('map'), () => go('map'))}
                {menuBtn(<Globe2 className="w-5 h-5" />, t('world_menu', lang), () => go('world'))}
                {menuBtn(<Trophy className="w-5 h-5" />, appName('challenges'), () => go('challenges'))}
                {menuBtn(<BarChart3 className="w-5 h-5" />, appName('stats'), () => go('stats'))}
                {menuBtn(<Wrench className="w-5 h-5" />, appName('station'), () => go('station'))}
                {menuBtn(<PencilRuler className="w-5 h-5" />, t('cz_title', lang), () => go('custom'))}
                {menuBtn(<Shield className="w-5 h-5" />, appName('insurance'), () => go('insurance'))}
                {menuBtn(<Music className="w-5 h-5" />, appName('music'), () => go('music'))}
                {menuBtn(<GraduationCap className="w-5 h-5" />, t('tutorial', lang), () => go('tutorial'))}
                {menuBtn(<User className="w-5 h-5" />, appName('profile'), () => go('login'))}
                {menuBtn(<LocateFixed className="w-5 h-5" />, t('reset_position', lang), () => { onResetPosition(); })}
                {menuBtn(<Database className="w-5 h-5" />, appName('storage'), () => go('optimizer'))}
                {menuBtn(<Code2 className="w-5 h-5" />, appName('dev'), () => go('devhub'))}
                {menuBtn(<Users className="w-5 h-5" />, appName('crew'), () => go('multiplayer'))}
                {menuBtn(<Sparkles className="w-5 h-5" />, t('news_title', lang), () => go('news'))}
                {menuBtn(<MessageSquareText className="w-5 h-5" />, appName('feedback'), () => go('feedback'))}
              </div>
            )}

            {tab === 'settings' && (
              <div className="p-1 space-y-2" data-testid="settings-compact">
                {/* One group at a time: the settings fit on one screen */}
                <div className="flex flex-wrap gap-1.5" role="tablist" data-testid="settings-groups">
                  {SETTINGS_GROUPS.map((g) => (
                    <button key={g} role="tab" aria-selected={group === g} onClick={() => setGroup(g)} className="sp-tab text-xs" data-testid={`settings-group-${g}`}>
                      {t(`set_group_${g}`, lang)}
                    </button>
                  ))}
                </div>

                {group === 'graphics' && (
                  <>
                    <section className="sp-inset p-2">
                      <h3 className="sp-serif text-xs font-bold uppercase tracking-wider text-teal-200 mb-1.5 flex items-center gap-1.5"><Gauge className="w-3.5 h-3.5" />{t('graphics_quality', lang)}</h3>
                      <div className={`grid grid-cols-2 md:grid-cols-5 gap-1.5`}>
                        {QUALITIES.map((q) => (
                          <button
                            key={q.id}
                            title={t(q.desc, lang)}
                            onClick={() => setGameState((p) => ({ ...p, performanceMode: q.id, settings: { ...DEFAULT_SETTINGS, ...(p.settings || {}), qualityChosen: true } }))}
                            className={`sp-btn p-1.5 justify-center ${gameState.performanceMode === q.id ? 'sp-primary' : ''}`}
                          >
                            <span className="sp-screen text-xs">{q.id.toUpperCase()}</span>
                          </button>
                        ))}
                      </div>
                      {/* what the chosen quality does, as the game applies it */}
                      <p className="mt-1.5 text-[11px] leading-snug text-white/75" data-testid="quality-desc">
                        {t(QUALITIES.find((q) => q.id === (gameState.performanceMode || 'standard'))?.desc ?? 'qd_standard', lang)}
                      </p>
                      <p className="mt-1 text-[10.5px] leading-snug text-teal-200/70">{t('q_live', lang)}</p>
                      {(gameState.performanceMode || 'standard') !== bootQuality && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-2" data-testid="quality-reload">
                          <span className="text-[10.5px] text-amber-200/90 flex-1 min-w-[12rem]">{t('q_reload_note', lang)}</span>
                          {onReload && <button onClick={onReload} className="sp-btn px-2 py-1 text-xs" data-testid="quality-reload-btn">{t('q_reload_btn', lang)}</button>}
                        </div>
                      )}
                    </section>
                    {/* The painted sky (data/skybox): by the game's hour, one of the three, or the classic gradient */}
                    <section className="sp-inset p-2" data-testid="sky-setting">
                      <h3 className="sp-serif text-xs font-bold uppercase tracking-wider text-teal-200 mb-1.5 flex items-center gap-1.5"><Sun className="w-3.5 h-3.5" />{t('sky_title', lang)}</h3>
                      <div className="grid grid-cols-3 md:grid-cols-5 gap-1.5">
                        {SKYBOX_MODES.map((m) => (
                          <button
                            key={m}
                            data-testid={`sky-${m}`}
                            onClick={() => setGameState((p) => ({ ...p, skybox: m }))}
                            className={`sp-btn p-1.5 justify-center ${(gameState.skybox ?? 'auto') === m ? 'sp-primary' : ''}`}
                          >
                            <span className="sp-screen text-xs">{t(`sky_${m}`, lang)}</span>
                          </button>
                        ))}
                      </div>
                      <p className="mt-1.5 text-[11px] leading-snug text-white/75">
                        {(gameState.skybox ?? 'auto') === 'auto'
                          ? t('sky_desc_auto', lang, { now: t(`sky_${skyboxAt(gameState.timeOfDay ?? 12)}`, lang) })
                          : gameState.skybox === 'classic' ? t('sky_desc_classic', lang) : t('sky_desc_fixed', lang)}
                      </p>
                    </section>
                    <section className="grid md:grid-cols-2 gap-x-4 gap-y-2 sp-inset p-2">
                      {slider(t('traffic_density', lang), gameState.maxNpcTraffic ?? 18, 0, 40, 1, (v) => setGameState((p) => ({ ...p, maxNpcTraffic: v })), (v) => `${v}`)}
                      {slider(t('pedestrian_density', lang), settings.maxPedestrians, 0, 60, 2, (v) => setSetting('maxPedestrians', v), (v) => `${v}`)}
                    </section>
                    <section className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                      {toggle(t('dynamic_weather', lang), settings.dynamicWeather, (v) => setSetting('dynamicWeather', v))}
                      {toggle(t('police_setting', lang), settings.police !== false, (v) => setSetting('police', v))}
                      {toggle(t('police_films', lang), settings.policeFilms !== false, (v) => setSetting('policeFilms', v))}
                      {toggle(t('show_fps', lang), settings.showFps, (v) => setSetting('showFps', v))}
                      {toggle(t('speed_fx', lang), speedFxOn(settings), (v) => setSetting('speedFx', v))}
                    </section>
                  </>
                )}

                {group === 'audio' && (
                  <>
                    <section className="grid md:grid-cols-2 gap-x-4 gap-y-2 sp-inset p-2">
                      {slider(t('master_volume', lang), settings.masterVolume, 0, 1, 0.05, (v) => setSetting('masterVolume', v), (v) => `${Math.round(v * 100)}%`)}
                      {slider(t('sfx_volume', lang), settings.sfxVolume, 0, 1, 0.05, (v) => setSetting('sfxVolume', v), (v) => `${Math.round(v * 100)}%`)}
                      {slider(t('board_music_volume', lang), musicVolume, 0, 1, 0.05, (v) => hoverboardAudioPlayer.setVolume(v), (v) => `${Math.round(v * 100)}%`)}
                    </section>
                    <section className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                      {toggle(t('car_horns', lang), settings.carHorns !== false, (v) => setSetting('carHorns', v))}
                    </section>
                  </>
                )}

                {group === 'controls' && (
                  <>
                    <section className="sp-inset p-2">
                      {slider(t('camera_sensitivity', lang), settings.cameraSensitivity, 0.2, 3, 0.1, (v) => setSetting('cameraSensitivity', v), (v) => v.toFixed(1))}
                    </section>
                    <section className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                      {toggle(t('mouse_controls', lang), settings.mouseControls !== false, (v) => setSetting('mouseControls', v))}
                      {toggle(t('mouse_look', lang), settings.mouseLook, (v) => setSetting('mouseLook', v))}
                      {toggle(t('invert_y', lang), settings.invertY, (v) => setSetting('invertY', v))}
                      {toggle(t('show_controls', lang), settings.showControlsHint, (v) => setSetting('showControlsHint', v))}
                      {toggle(t('precise_throttle', lang), Boolean(gameState.isPreciseThrottleMode), (v) => setGameState((p) => ({ ...p, isPreciseThrottleMode: v })))}
                      {toggle(t('auto_fall', lang), gameState.physicsDebug?.autoFallOnCollision ?? true, (v) => setGameState((p) => ({ ...p, physicsDebug: { ...p.physicsDebug!, autoFallOnCollision: v } })))}
                      {toggle(t('emergency_eject', lang), gameState.physicsDebug?.emergencyAutoEject ?? true, (v) => setGameState((p) => ({ ...p, physicsDebug: { ...p.physicsDebug!, emergencyAutoEject: v } })))}
                    </section>
                    {(hasTouch || settings.touchControls === 'on') && (
                      <TouchSettings lang={lang} settings={settings} setSetting={setSetting}
                        onTiltRefused={() => setGameState((p) => notify(p, tr(p, 'n_tilt_unavailable'), 'warning'))} />
                    )}
                    {(!hasTouch || settings.touchpadControls) && (
                      <TouchpadSettings lang={lang} settings={settings} setSettings={(patch) => setGameState((p) => ({ ...p, settings: { ...DEFAULT_SETTINGS, ...(p.settings || {}), ...patch } }))} />
                    )}
                  </>
                )}

                {group === 'interface' && (
                  <>
                    <section className="sp-inset p-2" data-testid="settings-theme">
                      <h3 className="sp-serif text-xs font-bold uppercase tracking-wider text-teal-200 mb-1.5">{t('menu_theme', lang)}</h3>
                      <div className="flex flex-wrap gap-1.5">
                        {(['auto', 'noel', 'classic'] as const).map((k) => (
                          <button key={k} role="tab" aria-selected={(settings.menuTheme ?? 'auto') === k} onClick={() => setSetting('menuTheme', k)} className="sp-tab text-xs" data-testid={`theme-${k}`}>
                            {t(`menu_theme_${k}`, lang)}
                          </button>
                        ))}
                      </div>
                    </section>
                    <section className="sp-inset p-2" data-testid="settings-xmas-decor">
                      <h3 className="sp-serif text-xs font-bold uppercase tracking-wider text-teal-200 mb-1.5">{t('xmas_decor', lang)}</h3>
                      <div className="flex flex-wrap gap-1.5">
                        {(['auto', 'on', 'off'] as const).map((k) => (
                          <button key={k} role="tab" aria-selected={(settings.outdoorXmas ?? 'auto') === k} onClick={() => setSetting('outdoorXmas', k)} className="sp-tab text-xs" data-testid={`xmas-decor-${k}`}>
                            {t(`xmas_decor_${k}`, lang)}
                          </button>
                        ))}
                      </div>
                    </section>
                    <section className="sp-inset p-2" data-testid="settings-film">
                      <h3 className="sp-serif text-xs font-bold uppercase tracking-wider text-teal-200 mb-1">{t('film_mode', lang)}</h3>
                      <p className="text-[11px] text-white/60 mb-1.5">{t('film_mode_hint', lang)}</p>
                      <div className="flex flex-wrap gap-1.5">
                        <button onClick={() => onGameAction?.('filmMode')} className="sp-tab text-xs" data-testid="film-toggle">{t(gameState.isFilmMode ? 'film_leave' : 'film_enter', lang)}</button>
                        <button onClick={() => onGameAction?.('filmShot')} className="sp-tab text-xs" data-testid="film-next">{t('film_next', lang)}</button>
                      </div>
                    </section>
                    <section className="grid grid-cols-1 md:grid-cols-2 gap-1.5" data-testid="settings-interface">
                      {toggle(t('ui_classic_hud', lang), Boolean(settings.classicHudButtons), (v) => setSetting('classicHudButtons', v))}
                      {toggle(t('ui_phone_pauses', lang), Boolean(settings.phonePausesSolo), (v) => setSetting('phonePausesSolo', v))}
                    </section>
                    <section className="sp-inset p-2">
                      <h3 className="sp-serif text-xs font-bold uppercase tracking-wider text-teal-200 mb-1.5">{t('language', lang)}</h3>
                      <div className="flex flex-wrap gap-1.5">
                        {SUPPORTED_LANGUAGES.map((l) => (
                          <button
                            key={l.code}
                            onClick={() => {
                              setStoredLanguage(l.code as SupportedLanguage);
                              setGameState((p) => ({ ...p, language: l.code as SupportedLanguage }));
                            }}
                            role="tab"
                            aria-selected={lang === l.code}
                            className="sp-tab text-xs"
                          >
                            <FlagIcon code={l.code} /> {l.nativeName.replace(/\s*\(.*\)$/, '')}
                          </button>
                        ))}
                      </div>
                    </section>
                    <CurrencyUnitsSettings lang={lang} settings={settings} money={gameState.money} setSetting={setSetting} />
                    <HoverColorSettings lang={lang} settings={settings} setSetting={setSetting} />
                    <ExperienceSettings lang={lang} settings={settings} setSetting={setSetting} />
                  </>
                )}

                {/* Quit: closes the game's site (two taps: a stray touch does not close it) */}
                {onQuit && (
                  <div className="flex items-center gap-2 sp-inset p-2" data-testid="settings-quit">
                    <p className="flex-1 text-[10px] sp-engraved leading-snug">{t('quit_game_hint', lang)}</p>
                    <button type="button" data-testid="btn-quit-game" onClick={() => (quitArmed ? onQuit() : setQuitArmed(true))}
                      className={`sp-btn px-3 py-1.5 shrink-0 ${quitArmed ? 'sp-primary' : ''}`}>
                      <span className="sp-screen text-xs">{quitArmed ? t('quit_game_confirm', lang) : t('quit_game', lang)}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {tab === 'controls' && touchMode && (
              <div className="p-1 grid md:grid-cols-2 gap-3 text-xs" data-testid="gestures-list">
                {([
                  ['controls_gestures', ['lever', 'double', 'boost_hold', 'two_up', 'two_hold', 'steer', 'cam', 'flick', 'tilt', 'auto', 'board_btn']],
                  ['controls_gestures_foot', ['two_left', 'pinch', 'double_left', 'three', 'pause', 'center', 'walk', 'free', 'free_two', 'free_taps']],
                ] as const).map(([title, rows]) => (
                  <div key={title} className="sp-inset p-3">
                    <h3 className="sp-serif font-bold text-teal-200 uppercase tracking-wider mb-2">{t(title, lang)}</h3>
                    <div className="space-y-1.5">
                      {rows.map((k) => (
                        <div key={k} className="flex justify-between gap-3">
                          <span className="font-bold text-[#1c120a] bg-[#d9b47c] border border-[#5d3d17] rounded px-1.5 py-0.5">{t(`g_${k}`, lang)}</span>
                          <span className="sp-engraved text-right opacity-90">{t(`e_${k}`, lang)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {tab === 'controls' && padMode && (
              <div className="p-1 space-y-3 text-xs" data-testid="touchpad-controls">
                <div className="grid md:grid-cols-2 gap-3">
                  {([
                    ['controls_pad', ['steer', 'lever', 'boost', 'burst', 'jump', 'clicks', 'cam', 'pinch', 'tap']],
                    ['controls_pad_more', ['radial', 'walk', 'walk2', 'free', 'free2', 'free3']],
                  ] as const).map(([title, rows]) => (
                    <div key={title} className="sp-inset p-3">
                      <h3 className="sp-serif font-bold text-teal-200 uppercase tracking-wider mb-2">{t(title, lang)}</h3>
                      <div className="space-y-1.5">
                        {rows.map((k) => (
                          <div key={k} className="flex justify-between gap-3">
                            <span className="font-bold text-[#1c120a] bg-[#d9b47c] border border-[#5d3d17] rounded px-1.5 py-0.5">{t(`p_${k}`, lang)}</span>
                            <span className="sp-engraved text-right opacity-90">{t(`q_${k}`, lang)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="sp-inset p-3">
                  <h3 className="sp-serif font-bold text-teal-200 uppercase tracking-wider mb-2">{t('pad_actions', lang)}</h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
                    {PAD_ACTIONS.map((a) => (
                      <button key={a} onClick={() => onGameAction?.(a)} className="sp-btn p-2 min-h-11"><span className="sp-screen text-xs">{t(`rad_${a}`, lang)}</span></button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {tab === 'controls' && !touchMode && !padMode && (
              <div className="p-1 grid md:grid-cols-2 gap-3 text-xs">
                {[
                  ['controls_board', [['W A S D / Z Q S D', 'ctl_keys_fallback'], ['key_shift', 'ctl_overdrive'], ['key_space', 'ctl_jump'], ['E', 'ctl_interact_full'], ['L', 'ctl_lights'], ['V', 'ctl_mode'], ['R', 'ctl_cruise_full'], ['+ / −', 'ctl_cruise_step'], ['P ×2', 'ctl_autopilot_full'], ['N', 'ctl_speed_limit'], ['J', 'ctl_lane_keep'], ['Z', 'ctl_ap_lane_left'], ['X', 'ctl_ap_exit'], ['U', 'ctl_ap_entry'], ['F', 'ctl_pass'], ['Q', 'ctl_regen'], ['↓ / ↑', 'ctl_acc_gap'], ['K', 'ctl_horn'], ['C', 'ctl_view'], ['F8 / B', 'ctl_cinematic'], ['Y', 'ctl_time']]],
                  ['controls_mouse', [['ctl_wheel_scroll', 'ctl_lever'], ['ctl_click_lr', 'ctl_feet'], ['ctl_middle_1', 'ctl_lever_0'], ['ctl_middle_2', 'ctl_lever_100'], ['ctl_middle_3', 'ctl_lever_rev'], ['ctl_middle_regen', 'ctl_lever_regen'], ['ctl_mouse_move', 'ctl_camera'], ['Ctrl + ctl_right_drag', 'ctl_orbit'], ['I / O', 'ctl_zoom']]],
                  ['controls_general', [['Tab / ²', 'ctl_phone'], ['app:tenza', 'ctl_tenza_board'], ['M', 'app:map'], ['G', 'app:music'], ['H', 'ctl_help'], [';', 'ctl_mouse_toggle'], ['T', 'ctl_chat'], ['key_esc', 'ctl_pause']]],
                ].map(([title, rows]) => (
                  <div key={title as string} className="sp-inset p-3">
                    <h3 className="sp-serif font-bold text-teal-200 uppercase tracking-wider mb-2">{t(title as string, lang)}</h3>
                    <div className="space-y-1.5">
                      {(rows as string[][]).map(([k, v]) => (
                        <div key={k + v} className="flex justify-between gap-3">
                          <kbd className="whitespace-nowrap font-mono text-[#1c120a] font-bold bg-[#d9b47c] border border-[#5d3d17] rounded px-1.5 py-0.5 shadow-[inset_0_1px_0_rgba(255,240,200,0.7)]">{k.split(' ').map((w) => (w.startsWith('ctl_') || w.startsWith('key_') ? t(w, lang) : w)).join(' ')}</kbd>
                          <span className="sp-engraved text-right opacity-90">{v.startsWith('app:') ? appName(v.slice(4) as PhoneAppId) : ((x) => x.charAt(0).toUpperCase() + x.slice(1))(t(v, lang))}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-3 px-2 pt-2 border-t border-[#5a4020] text-xs sp-engraved flex justify-between gap-3 opacity-90">
              <span>{t('pause_footer', lang)}</span>
              <span>{t('autosave_on', lang)}</span>
            </div>
          </div>
        </div>
        {musicBar}
      </div>
    </div>
  );
};
