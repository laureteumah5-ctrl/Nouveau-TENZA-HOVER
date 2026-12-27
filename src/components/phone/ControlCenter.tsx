// The control centre (swipe down from the status bar, or a click on it):
// tiles for the game's existing actions, each showing its state read from the
// game state; a tile that cannot be used says why. Its second tab keeps the
// latest notifications (this session only).
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  Bell, BellOff, Bot, Camera, Gauge, Lightbulb, Megaphone, Minus, Moon, Music, Plus, Power, RotateCcw, Route, Sun, Trash2, Video, Zap, Ban,
} from 'lucide-react';
import type { GameState, PhoneSettings } from '../../types';
import type { GameAction } from '../../game/engine/InputManager';
import { DOUBLE_P } from '../../game/engine/InputManager';
import { getAutopilotModule } from '../../data/hoverboards';
import { t, type SupportedLanguage } from '../../utils/i18n';
import { fmtSpeed } from '../../utils/units';
import { phoneClock, uses24h, type PhoneNotif } from '../../systems/Phone';
import { mp } from '../../multiplayer/service';
import { hoverboardAudioPlayer } from '../../utils/hoverboardAudioPlayer';

interface Props {
  gs: GameState;
  lang: SupportedLanguage;
  settings: PhoneSettings;
  setPhone: (patch: Partial<PhoneSettings>) => void;
  act: (a: GameAction) => void;
  horn: (on: boolean) => void;
  tab: 'control' | 'notifs';
  setTab: (t: 'control' | 'notifs') => void;
  notifs: PhoneNotif[];
  clearNotifs: () => void;
  onClose: () => void;
}

const TONE: Record<PhoneNotif['tone'], string> = {
  info: 'border-cyan-400/40', success: 'border-emerald-400/50', warning: 'border-amber-400/50', danger: 'border-rose-500/60',
};

export const ControlCenter: React.FC<Props> = ({ gs, lang, settings, setPhone, act, horn, tab, setTab, notifs, clearNotifs, onClose }) => {
  // (the player's getState is a new object each time: only what the tile shows is kept)
  const readMusic = () => {
    const m = hoverboardAudioPlayer.getState();
    return { isPlaying: m.isPlaying, title: m.currentTrack?.title ?? '' };
  };
  const [music, setMusic] = useState(readMusic);
  useEffect(() => hoverboardAudioPlayer.subscribe(() => {
    const m = readMusic();
    setMusic((p) => (p.isPlaying === m.isPlaying && p.title === m.title ? p : m));
  }), []);
  const snap = useSyncExternalStore(mp.subscribe, mp.getSnapshot);
  const armedAt = useRef(0);
  const module = getAutopilotModule(gs.autopilotModules, gs.equippedHoverboardId, gs.subscriptionTier);
  const mounted = gs.isMounted && !gs.isRagdoll;

  const tile = (key: string, icon: React.ReactNode, label: string, state: string, on: boolean, onClick: () => void, reason?: string) => (
    <button key={key} onClick={reason ? undefined : onClick} aria-disabled={Boolean(reason)} data-testid={`cc-${key}`} title={reason || label}
      className={`relative min-h-[76px] rounded-2xl p-2 flex flex-col items-start justify-between text-left border ${reason ? 'bg-white/[0.03] border-white/5 text-white/35' : on ? 'bg-cyan-400/90 border-cyan-200 text-slate-950' : 'bg-white/10 border-white/10 text-white'}`}>
      <span className={`w-8 h-8 rounded-full flex items-center justify-center ${on && !reason ? 'bg-slate-950/15' : 'bg-white/10'}`}>{icon}</span>
      <span className="w-full">
        <span className="block text-[11px] font-black leading-tight truncate">{label}</span>
        <span className={`block text-[10px] leading-tight truncate ${on && !reason ? 'text-slate-900/80' : 'text-white/55'}`}>{reason || state}</span>
      </span>
    </button>
  );

  const autopilot = () => {
    // Off: one tap takes over at once. On: a second tap right after the first, like P P.
    if (gs.isAutopilotOn) {
      act('autopilot');
      return;
    }
    const now = performance.now();
    if (now - armedAt.current < DOUBLE_P * 2) {
      armedAt.current = 0;
      act('autopilot');
    } else {
      armedAt.current = now;
      act('autopilotArm');
    }
  };
  const h24 = uses24h(lang, settings.clock24h);

  return (
    <div className="absolute inset-0 z-20 bg-slate-950/88 backdrop-blur-xl flex flex-col tz-fade" data-testid="phone-control-center">
      <div className="shrink-0 px-3 pt-3 pb-2 flex items-center gap-2">
        <div className="flex-1 p-1 flex gap-1 rounded-xl bg-white/10" role="tablist">
          {(['control', 'notifs'] as const).map((k) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
              className={`flex-1 min-h-9 rounded-lg text-[12px] font-black ${tab === k ? 'bg-white text-slate-950' : 'text-white/70'}`}>
              {k === 'control' ? t('phone_control', lang) : `${t('phone_notifs', lang)}${notifs.length ? ` · ${notifs.length}` : ''}`}
            </button>
          ))}
        </div>
        <button onClick={onClose} aria-label={t('phone_back', lang)} className="w-10 h-10 rounded-xl bg-white/10 text-white flex items-center justify-center text-lg">⌃</button>
      </div>
      {tab === 'control' ? (
        <div className="flex-1 min-h-0 overflow-y-auto tz-phone-scroll px-3 pb-3 grid grid-cols-4 @min-[520px]:grid-cols-6 gap-2 content-start">
          {tile('power', <Power className="w-4 h-4" />, t('cc_power', lang), t(gs.isBoardPowered !== false ? 'cc_on' : 'cc_off', lang), gs.isBoardPowered !== false, () => act('tenzaApp'))}
          {tile('lights', <Lightbulb className="w-4 h-4" />, t('cc_lights', lang), t(gs.isHeadlightOn ? 'cc_on' : 'cc_off', lang), Boolean(gs.isHeadlightOn), () => act('lights'))}
          {/* Cruise control: the tile, its speed − / + */}
          <div className={`col-span-2 min-h-[76px] rounded-2xl p-2 flex items-center gap-2 border ${gs.isCruiseControlOn ? 'bg-cyan-400/90 border-cyan-200 text-slate-950' : 'bg-white/10 border-white/10 text-white'}`} data-testid="cc-cruise">
            <button onClick={() => (gs.isCruiseControlOn || mounted) && act('cruise')} aria-disabled={!gs.isCruiseControlOn && !mounted} className="flex-1 min-w-0 h-full flex flex-col items-start justify-between text-left">
              <span className="w-8 h-8 rounded-full bg-white/15 flex items-center justify-center"><Gauge className="w-4 h-4" /></span>
              <span className="block text-[11px] font-black leading-tight">{t('cc_cruise', lang)}</span>
              <span className="block text-[10px] leading-tight opacity-75 truncate">{gs.isCruiseControlOn ? fmtSpeed(gs.cruiseSpeedKmh ?? 0) : mounted ? t('cc_off', lang) : t('cc_mount_first', lang)}</span>
            </button>
            <div className="flex flex-col gap-1">
              <button onClick={() => act('cruiseUp')} aria-label="+1" className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center"><Plus className="w-4 h-4" /></button>
              <button onClick={() => act('cruiseDown')} aria-label="-1" className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center"><Minus className="w-4 h-4" /></button>
            </div>
          </div>
          {tile('autopilot', <Bot className="w-4 h-4" />, t('cc_autopilot', lang), gs.isAutopilotOn ? t('cc_on', lang) : t('cc_ap_again', lang), Boolean(gs.isAutopilotOn), autopilot,
            !module ? t('cc_no_module', lang) : !mounted && !gs.isAutopilotOn ? t('cc_mount_first', lang) : undefined)}
          {tile('lane', <Route className="w-4 h-4" />, t('cc_lane', lang), t(gs.isLaneKeepOn ? 'cc_on' : 'cc_off', lang), Boolean(gs.isLaneKeepOn), () => act('laneKeep'),
            !mounted && !gs.isLaneKeepOn ? t('cc_mount_first', lang) : undefined)}
          {tile('regen', <RotateCcw className="w-4 h-4" />, t('cc_regen', lang), t(gs.isRegenOn ? 'cc_on' : 'cc_off', lang), Boolean(gs.isRegenOn), () => act('regen'))}
          {tile('mode', <Zap className="w-4 h-4" />, t('cc_mode', lang), (gs.drivingMode || 'standard').toUpperCase(), gs.drivingMode === 'sport', () => act('driveMode'))}
          {tile('view', <Camera className="w-4 h-4" />, t('cc_view', lang), t(gs.isFirstPersonView ? 'cc_fp' : 'cc_tp', lang), Boolean(gs.isFirstPersonView), () => act('view'))}
          {tile('freecam', <Video className="w-4 h-4" />, t('cc_freecam', lang), t(gs.isFreeCam ? 'cc_on' : 'cc_off', lang), Boolean(gs.isFreeCam), () => act('freeCam'))}
          {tile('time', gs.timeOfDay >= 7 && gs.timeOfDay < 19 ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />, t('cc_time', lang),
            gs.isDayNightAutoCycle ? t('cc_auto', lang) : phoneClock(gs.timeOfDay, h24), Boolean(gs.isDayNightAutoCycle), () => act('timeCycle'),
            snap.role === 'follower' ? t('cc_follow_host', lang) : undefined)}
          {tile('limit', <Ban className="w-4 h-4" />, t('cc_limit', lang), gs.isAutopilotOn || gs.isCruiseControlOn ? t('cc_on', lang) : '—', false, () => act('speedLimit'))}
          {tile('music', <Music className="w-4 h-4" />, t('cc_music', lang), music.isPlaying && music.title ? music.title : t('cc_off', lang), music.isPlaying, () => act('music'))}
          {/* The horn, as long as the tile is held */}
          <button data-testid="cc-horn"
            onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); horn(true); }}
            onPointerUp={() => horn(false)} onPointerCancel={() => horn(false)} onPointerLeave={() => horn(false)}
            onContextMenu={(e) => e.preventDefault()}
            className={`min-h-[76px] rounded-2xl p-2 flex flex-col items-start justify-between text-left border select-none touch-none ${mounted ? 'bg-amber-400/20 border-amber-300/40 text-amber-100' : 'bg-white/[0.03] border-white/5 text-white/35'}`}>
            <span className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center"><Megaphone className="w-4 h-4" /></span>
            <span className="w-full"><span className="block text-[11px] font-black">{t('cc_horn', lang)}</span><span className="block text-[10px] opacity-70">{mounted ? t('cc_horn_hold', lang) : t('cc_mount_first', lang)}</span></span>
          </button>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="shrink-0 px-3 pb-2 flex items-center gap-2">
            <button onClick={() => setPhone({ doNotDisturb: !settings.doNotDisturb })} data-testid="cc-dnd"
              className={`flex-1 min-h-10 rounded-xl px-3 text-[12px] font-bold flex items-center gap-2 ${settings.doNotDisturb ? 'bg-violet-500 text-white' : 'bg-white/10 text-white/80'}`}>
              {settings.doNotDisturb ? <BellOff className="w-4 h-4" /> : <Bell className="w-4 h-4" />}{t('phone_dnd', lang)}
            </button>
            <button onClick={clearNotifs} disabled={!notifs.length} className="min-h-10 px-3 rounded-xl bg-white/10 text-white/80 text-[12px] font-bold flex items-center gap-1.5 disabled:opacity-40">
              <Trash2 className="w-4 h-4" />{t('phone_notifs_clear', lang)}
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto tz-phone-scroll px-3 pb-3 space-y-1.5" data-testid="phone-notifs">
            {notifs.length === 0 && <p className="text-center text-[12px] text-white/45 pt-8">{t('phone_notifs_empty', lang)}</p>}
            {notifs.map((n) => (
              <div key={n.id} className={`rounded-xl bg-white/[0.07] border ${TONE[n.tone]} px-3 py-2`}>
                <div className="text-[12px] text-white leading-snug">{n.text}</div>
                <div className="text-[10px] text-white/40 mt-0.5">{new Date(n.at).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
