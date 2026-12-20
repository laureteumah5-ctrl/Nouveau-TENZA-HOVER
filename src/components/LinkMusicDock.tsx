// Sonix's mini player for music links: the platform's own embedded player
// (or the audio file), kept on screen while one plays the game; it can be
// folded to a small bar (the music goes on) or closed.
import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { ChevronDown, ChevronUp, Music, X } from 'lucide-react';
import { linkMusic } from '../systems/linkMusic';
import { PLATFORM_NAMES } from '../systems/musicLinks';
import { hoverboardAudioPlayer } from '../utils/hoverboardAudioPlayer';
import { getStoredLanguage, t } from '../utils/i18n';

export const LinkMusicDock: React.FC = () => {
  const cur = useSyncExternalStore(linkMusic.subscribe, () => linkMusic.current, () => null);
  const [folded, setFolded] = useState(false);
  const lang = getStoredLanguage();
  // (the game's own player started: the link stops)
  useEffect(() => hoverboardAudioPlayer.subscribe(() => {
    if (hoverboardAudioPlayer.getState().isPlaying && linkMusic.current) linkMusic.stop();
  }), []);
  useEffect(() => setFolded(false), [cur?.saved.id]);
  if (!cur) return null;
  const { saved, link } = cur;
  const title = saved.title || link.label;
  return (
    <div className="pointer-events-auto fixed left-3 top-[268px] z-[60] w-[300px] max-w-[calc(100vw-24px)] overflow-hidden rounded-xl border border-fuchsia-400/40 bg-slate-950/95 shadow-[0_0_24px_rgba(217,70,239,0.3)]" data-testid="link-dock">
      <div className="flex items-center gap-2 px-2.5 py-1.5 text-[11px] text-slate-200">
        <Music className="h-3.5 w-3.5 shrink-0 text-fuchsia-300" />
        <span className="shrink-0 rounded bg-fuchsia-500/20 px-1.5 py-0.5 text-[9px] font-bold text-fuchsia-200">{PLATFORM_NAMES[link.platform]}</span>
        <span className="min-w-0 flex-1 truncate font-semibold" title={title}>{title}</span>
        <button type="button" onClick={() => setFolded((f) => !f)} className="rounded p-0.5 text-slate-400 hover:bg-white/10 hover:text-white" aria-label={t(folded ? 'sx_unfold' : 'sx_fold', lang)} title={t(folded ? 'sx_unfold' : 'sx_fold', lang)} data-testid="link-dock-fold">
          {folded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
        </button>
        <button type="button" onClick={() => linkMusic.stop()} className="rounded p-0.5 text-slate-400 hover:bg-white/10 hover:text-white" aria-label={t('sx_stop', lang)} title={t('sx_stop', lang)} data-testid="link-dock-stop">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      {/* (folded: still loaded, the music goes on) */}
      <div style={folded ? { height: 0, overflow: 'hidden' } : undefined}>
        {link.kind === 'audio' ? (
          <audio key={saved.id} src={link.src} controls autoPlay className="block w-full" data-testid="link-dock-audio" />
        ) : (
          <iframe
            key={saved.id}
            src={link.src}
            title={title}
            width={300}
            height={link.height}
            className="block w-full border-0"
            allow="autoplay; encrypted-media; clipboard-write; picture-in-picture"
            referrerPolicy="strict-origin-when-cross-origin"
            loading="eager"
            data-testid="link-dock-frame"
          />
        )}
      </div>
    </div>
  );
};

export default LinkMusicDock;
