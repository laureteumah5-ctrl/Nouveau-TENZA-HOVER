// The TV's remote, on screen while the living room TV is on: power, play /
// pause, ±10 s, previous / next video of the list, volume, mute, and the
// menu (the YouTube window, to pick another video).
import React, { useState, useSyncExternalStore } from 'react';
import { ChevronDown, LayoutGrid, Pause, Play, Power, Rewind, FastForward, SkipBack, SkipForward, Tv, Volume1, Volume2, VolumeX } from 'lucide-react';
import { t, type SupportedLanguage } from '../utils/i18n';
import { homeTvScreen } from '../game/homeTvScreen';
import { homeTvSync } from '../game/homeTvSync';
import { tvDuration } from '../systems/tvBrowse';

const STEP = 10;
const VOL_STEP = 10;

/** The remote's buttons, as commands (tests and the remote use the same). */
export const tvRemote = {
  // (another player's TV: only off for me)
  power: () => (homeTvScreen.shared !== null ? homeTvSync.stopWatching() : homeTvScreen.setVideo(null)),
  toggle: () => homeTvScreen.command({ func: homeTvScreen.player.state === 1 || homeTvScreen.player.state === 3 ? 'pauseVideo' : 'playVideo', args: [] }),
  seek: (by: number) => {
    const p = homeTvScreen.player;
    const end = p.duration > 0 ? p.duration - 1 : Infinity;
    homeTvScreen.command({ func: 'seekTo', args: [Math.max(0, Math.min(end, p.time + by)), true] });
  },
  volume: (by: number) => {
    const p = homeTvScreen.player;
    const v = Math.max(0, Math.min(100, Math.round((p.muted ? 0 : p.volume) + by)));
    if (p.muted && by > 0) homeTvScreen.command({ func: 'unMute', args: [] });
    homeTvScreen.command({ func: 'setVolume', args: [v] });
    if (v === 0) homeTvScreen.command({ func: 'mute', args: [] });
  },
  mute: () => homeTvScreen.command({ func: homeTvScreen.player.muted ? 'unMute' : 'mute', args: [] }),
  next: () => homeTvScreen.next(),
  prev: () => homeTvScreen.prev(),
};

export const HomeTvRemote: React.FC<{ lang: SupportedLanguage; onMenu: () => void }> = ({ lang, onMenu }) => {
  const tr = (k: string) => t(k, lang);
  const video = useSyncExternalStore(homeTvScreen.onVideo, () => homeTvScreen.video, () => null);
  // (next / previous change with the list)
  const hasNext = useSyncExternalStore(homeTvScreen.onVideo, () => homeTvScreen.hasNext, () => false);
  const p = useSyncExternalStore(homeTvScreen.onPlayer, () => homeTvScreen.player, () => homeTvScreen.player);
  // (short screens, phones held sideways: folded at first)
  const shared = useSyncExternalStore(homeTvScreen.onVideo, () => homeTvScreen.shared, () => null);
  const [folded, setFolded] = useState(() => typeof window !== 'undefined' && window.innerHeight < 500);
  if (!video) return null;
  const playing = p.state === 1 || p.state === 3;
  const key = (label: string, onClick: () => void, icon: React.ReactNode, id: string, opts: { off?: boolean; big?: boolean; red?: boolean } = {}) => (
    <button
      type="button"
      onClick={onClick}
      disabled={opts.off}
      aria-label={label}
      title={label}
      data-testid={`tv-rm-${id}`}
      className={`flex items-center justify-center rounded-full border border-white/10 shadow-[inset_0_-2px_0_rgba(0,0,0,0.5)] transition active:scale-90 disabled:opacity-30 ${opts.big ? 'h-12 w-12' : 'h-9 w-9'} ${opts.red ? 'bg-red-600 hover:bg-red-500' : 'bg-[#2a2d34] hover:bg-[#3a3e47]'}`}
    >
      {icon}
    </button>
  );

  if (folded) {
    return (
      <button type="button" onClick={() => setFolded(false)} className="fixed right-3 top-28 z-[60] flex items-center gap-1 rounded-full border border-white/15 bg-[#16181d]/95 px-3 py-2 text-xs text-white shadow-lg" aria-label={tr('tv_rm_unfold')} data-testid="tv-rm-unfold">
        <Tv className="h-4 w-4 text-red-500" />
        {tr('tv_rm')}
      </button>
    );
  }
  const time = p.duration > 0 ? `${tvDuration(Math.max(1, p.time)) || '0:00'} / ${tvDuration(p.duration)}` : '';
  return (
    <div className="pointer-events-auto fixed right-3 top-28 z-[60] flex max-h-[calc(100dvh-7.5rem)] w-[148px] origin-top-right overflow-y-auto [@media(max-height:500px)]:scale-[0.8] select-none flex-col items-center gap-2 rounded-[28px] border border-white/15 bg-gradient-to-b from-[#1c1f25] to-[#101216] px-3 pb-4 pt-3 text-white shadow-[0_10px_30px_rgba(0,0,0,0.6)]" data-testid="tv-remote">
      <div className="flex w-full items-center justify-between">
        {key(tr('tv_rm_power'), tvRemote.power, <Power className="h-4 w-4" />, 'power', { red: true })}
        <button type="button" onClick={() => setFolded(true)} className="rounded-full p-1 text-slate-400 hover:bg-white/10 hover:text-white" aria-label={tr('tv_rm_fold')} title={tr('tv_rm_fold')} data-testid="tv-rm-fold">
          <ChevronDown className="h-4 w-4" />
        </button>
      </div>
      <div className="w-full truncate text-center text-[10px] text-slate-400" title={video.title}>{video.title ?? 'YouTube'}</div>
      {time && <div className="-mt-1 text-[10px] tabular-nums text-slate-500" data-testid="tv-rm-time">{time}</div>}
      {shared !== null && <div className="w-full rounded-full bg-red-600/20 px-2 py-0.5 text-center text-[10px] font-semibold text-red-300" data-testid="tv-rm-shared">{tr('tv_rm_shared').replace('{name}', shared)}</div>}
      {shared === null && <>
      <div className="flex items-center gap-1.5">
        {key(tr('tv_rm_back'), () => tvRemote.seek(-STEP), <Rewind className="h-4 w-4" />, 'back')}
        {key(playing ? tr('tv_rm_pause') : tr('tv_rm_play'), tvRemote.toggle, playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />, 'play', { big: true })}
        {key(tr('tv_rm_fwd'), () => tvRemote.seek(STEP), <FastForward className="h-4 w-4" />, 'fwd')}
      </div>
      <div className="flex items-center gap-6">
        {key(tr('tv_rm_prev'), tvRemote.prev, <SkipBack className="h-4 w-4" />, 'prev')}
        {key(tr('tv_rm_next'), tvRemote.next, <SkipForward className="h-4 w-4" />, 'next', { off: !hasNext })}
      </div>
      </>}
      <div className="flex items-center gap-1.5">
        {key(tr('tv_rm_voldown'), () => tvRemote.volume(-VOL_STEP), <Volume1 className="h-4 w-4" />, 'voldown')}
        {key(p.muted ? tr('tv_rm_unmute') : tr('tv_rm_mute'), tvRemote.mute, <VolumeX className={`h-4 w-4 ${p.muted ? 'text-red-400' : ''}`} />, 'mute')}
        {key(tr('tv_rm_volup'), () => tvRemote.volume(VOL_STEP), <Volume2 className="h-4 w-4" />, 'volup')}
      </div>
      <div className="h-1 w-20 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
        <div className="h-full bg-red-500" style={{ width: `${p.muted ? 0 : p.volume}%` }} />
      </div>
      {shared === null && <button type="button" onClick={onMenu} className="mt-1 flex w-full items-center justify-center gap-1 rounded-full bg-white/10 py-1.5 text-xs font-semibold hover:bg-white/20" data-testid="tv-rm-menu">
        <LayoutGrid className="h-3.5 w-3.5" />
        {tr('tv_rm_menu')}
      </button>}
      <div className="text-[9px] font-bold tracking-[0.3em] text-slate-600">TENZA</div>
    </div>
  );
};

export default HomeTvRemote;
