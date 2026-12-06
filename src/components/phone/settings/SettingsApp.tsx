// The Settings app: the phone's own settings (wallpaper, display, sounds and
// vibrations, dock and apps) and the game's. The game's settings are not
// copied here: the button opens the pause menu on its Settings tab; only the
// phone's own game options (the HUD's former buttons, the phone pausing a
// solo game) are switched here.
import React from 'react';
import { Bell, ChevronLeft, ChevronRight, Gamepad2, Image as ImageIcon, LayoutGrid, Monitor, Volume2, X } from 'lucide-react';
import type { PhoneSettings } from '../../../types';
import { t } from '../../../utils/i18n';
import { audioEngine } from '../../../utils/audio';
import { REQUIRED_APPS, isPhoneAppId, moveInDock, toggleDock } from '../../../systems/Phone';
import { usePhoneCtx } from '../PhoneContext';
import { AppIcon, AppTitle } from '../AppIcon';
import { PHONE_APPS, appDef } from '../apps';
import { isAdminName } from '../../../systems/admins';
import { Row, Screen, Section, Segmented, Slider, Toggle } from '../ui';
import { WallpaperScreen } from './WallpaperScreen';

const DisplayScreen: React.FC = () => {
  const ctx = usePhoneCtx();
  const { lang, settings: s, setPhone } = ctx;
  return (
    <Screen title={t('set_display', lang)} onBack={ctx.back} backLabel={t('phone_back', lang)}>
      <div className="px-3 pt-3 space-y-1.5" data-testid="set-display">
        <div className="text-[11px] uppercase tracking-wider text-white/55 px-1">{t('disp_icon_size', lang)}</div>
        <Segmented value={s.iconSize} onChange={(v) => setPhone({ iconSize: v })} testId="disp-icons"
          options={[{ id: 'small', label: t('disp_small', lang) }, { id: 'normal', label: t('disp_normal', lang) }, { id: 'large', label: t('disp_large', lang) }]} />
        <div className="text-[11px] uppercase tracking-wider text-white/55 px-1 pt-2">{t('disp_clock', lang)}</div>
        <Segmented value={s.clock24h === null ? 'auto' : s.clock24h ? '24' : '12'} onChange={(v) => setPhone({ clock24h: v === 'auto' ? null : v === '24' })}
          options={[{ id: 'auto', label: t('disp_auto', lang) }, { id: '24', label: '24 h' }, { id: '12', label: '12 h' }]} />
        <div className="text-[11px] uppercase tracking-wider text-white/55 px-1 pt-2">{t('disp_frame', lang)}</div>
        <Segmented value={s.frame} onChange={(v) => setPhone({ frame: v })} testId="disp-frame"
          options={(['tenza', 'black', 'white', 'titanium', 'board'] as const).map((f) => ({ id: f, label: t(`frame_${f}`, lang) }))} />
      </div>
      <Section>
        <Toggle label={t('disp_names', lang)} value={s.showNames} onChange={(v) => setPhone({ showNames: v })} />
        <Toggle label={t('disp_lock', lang)} value={s.lockScreen} onChange={(v) => setPhone({ lockScreen: v })} testId="disp-lock" />
        <Toggle label={t('disp_in_hand', lang)} value={s.showInHand} onChange={(v) => setPhone({ showInHand: v })} testId="disp-in-hand" />
        <Toggle label={t('disp_fp_head', lang)} value={s.fpHeadDown} onChange={(v) => setPhone({ fpHeadDown: v })} testId="disp-fp-head" />
      </Section>
    </Screen>
  );
};

const SOUNDS: PhoneSettings['notifSound'][] = ['chime', 'ping', 'pop', 'bell', 'none'];

const SoundsScreen: React.FC = () => {
  const ctx = usePhoneCtx();
  const { lang, settings: s, setPhone } = ctx;
  return (
    <Screen title={t('set_sounds', lang)} onBack={ctx.back} backLabel={t('phone_back', lang)}>
      <Section title={t('snd_notif', lang)}>
        {SOUNDS.map((k) => (
          <button key={k} role="radio" aria-checked={s.notifSound === k} data-testid={`snd-${k}`}
            onClick={() => { setPhone({ notifSound: k }); if (k !== 'none') audioEngine.playPhoneNotif(k, s.phoneVolume); }}
            className="w-full min-h-12 px-3 flex items-center gap-3 text-left">
            <Volume2 className="w-4 h-4 text-cyan-200" />
            <span className="flex-1 text-[13px] text-white">{t(`snd_${k}`, lang)}</span>
            {s.notifSound === k && <span className="w-2.5 h-2.5 rounded-full bg-cyan-300" />}
          </button>
        ))}
      </Section>
      <Section>
        <Slider label={t('snd_volume', lang)} value={Math.round(s.phoneVolume * 100)} min={0} max={100} step={5}
          onChange={(v) => setPhone({ phoneVolume: v / 100 })} fmt={(v) => `${v} %`} />
        <Toggle label={t('snd_vibrate', lang)} value={s.vibrate} onChange={(v) => setPhone({ vibrate: v })} />
        <Toggle label={t('snd_dnd', lang)} desc={t('snd_dnd_desc', lang)} value={s.doNotDisturb} onChange={(v) => setPhone({ doNotDisturb: v })} testId="snd-dnd" />
      </Section>
    </Screen>
  );
};

const DockScreen: React.FC = () => {
  const ctx = usePhoneCtx();
  const { lang, settings: s, setPhone } = ctx;
  const dock = s.dock.filter(isPhoneAppId);
  return (
    <Screen title={t('set_dock', lang)} onBack={ctx.back} backLabel={t('phone_back', lang)}>
      <Section title={t('dock_title', lang)} note={t('dock_hint', lang)}>
        {dock.map((id, i) => (
          <div key={id} className="min-h-12 px-3 flex items-center gap-2" data-testid={`dock-row-${id}`}>
            <AppIcon id={id} size={30} />
            <span className="flex-1 text-[13px] text-white">{appDef(id).appName}</span>
            <button onClick={() => setPhone({ dock: moveInDock(s.dock, id, -1) })} disabled={i === 0} aria-label={t('dock_left', lang)} className="w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center disabled:opacity-30"><ChevronLeft className="w-4 h-4" /></button>
            <button onClick={() => setPhone({ dock: moveInDock(s.dock, id, 1) })} disabled={i === dock.length - 1} aria-label={t('dock_right', lang)} className="w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center disabled:opacity-30"><ChevronRight className="w-4 h-4" /></button>
            <button onClick={() => setPhone({ dock: toggleDock(s.dock, id).dock })} aria-label={t('phone_dock_remove', lang)} className="w-9 h-9 rounded-lg bg-rose-500/20 text-rose-200 flex items-center justify-center"><X className="w-4 h-4" /></button>
          </div>
        ))}
      </Section>
      <Section title={t('apps_title', lang)} note={t('apps_search_note', lang)}>
        {PHONE_APPS.filter((a) => a.id !== 'admin' || isAdminName(ctx.gs.currentUserAccount)).map((a) => {
          const required = REQUIRED_APPS.includes(a.id);
          const hidden = s.hiddenApps.includes(a.id);
          const inDock = dock.includes(a.id);
          return (
            <div key={a.id} className="min-h-12 px-3 flex items-center gap-2">
              <AppIcon id={a.id} size={30} />
              <span className="flex-1 min-w-0"><span className="block text-[13px] text-white truncate">{a.appName}</span><span className="block text-[10.5px] text-white/45 truncate">{t(a.descKey, lang)}</span></span>
              {required ? <span className="text-[10.5px] text-white/45">{t('apps_required', lang)}</span> : (
                <button data-testid={`apps-toggle-${a.id}`} disabled={inDock && !hidden}
                  onClick={() => setPhone({ hiddenApps: hidden ? s.hiddenApps.filter((x) => x !== a.id) : [...s.hiddenApps, a.id] })}
                  className={`min-h-9 px-3 rounded-lg text-[11px] font-bold disabled:opacity-30 ${hidden ? 'bg-cyan-400 text-slate-950' : 'bg-white/10 text-white'}`}>
                  {hidden ? t('apps_show', lang) : t('apps_hide', lang)}
                </button>
              )}
            </div>
          );
        })}
      </Section>
      <div className="h-4" />
    </Screen>
  );
};

export const SettingsApp: React.FC = () => {
  const ctx = usePhoneCtx();
  const { lang, gs } = ctx;
  const sub = ctx.route.path[0];
  if (sub === 'wallpaper') return <WallpaperScreen />;
  if (sub === 'display') return <DisplayScreen />;
  if (sub === 'sounds') return <SoundsScreen />;
  if (sub === 'dock') return <DockScreen />;
  const setGame = (patch: { classicHudButtons?: boolean; phonePausesSolo?: boolean }) => ctx.setGs((p) => ({ ...p, settings: { ...p.settings!, ...patch } }));
  return (
    <Screen title={<AppTitle id="settings" size={26} />} onBack={ctx.back} backLabel={t('phone_back', lang)}>
      <div data-testid="settings-main">
        <Section title={t('set_phone', lang)}>
          <Row icon={<ImageIcon className="w-4 h-4" />} label={t('set_wallpaper', lang)} onClick={() => ctx.push('wallpaper')} chevron testId="set-wallpaper" />
          <Row icon={<Monitor className="w-4 h-4" />} label={t('set_display', lang)} onClick={() => ctx.push('display')} chevron testId="set-display-row" />
          <Row icon={<Bell className="w-4 h-4" />} label={t('set_sounds', lang)} onClick={() => ctx.push('sounds')} chevron testId="set-sounds" />
          <Row icon={<LayoutGrid className="w-4 h-4" />} label={t('set_dock', lang)} onClick={() => ctx.push('dock')} chevron testId="set-dock" />
        </Section>
        <Section title={t('set_game', lang)}>
          <Row icon={<Gamepad2 className="w-4 h-4" />} label={t('set_game_open', lang)} desc={t('set_game_desc', lang)} onClick={() => ctx.open({ kind: 'pause', tab: 'settings' })} chevron testId="set-game" />
          <Toggle label={t('ui_classic_hud', lang)} value={Boolean(gs.settings?.classicHudButtons)} onChange={(v) => setGame({ classicHudButtons: v })} testId="set-classic-hud" />
          <Toggle label={t('ui_phone_pauses', lang)} value={Boolean(gs.settings?.phonePausesSolo)} onChange={(v) => setGame({ phonePausesSolo: v })} testId="set-phone-pauses" />
        </Section>
        <div className="h-4" />
      </div>
    </Screen>
  );
};
