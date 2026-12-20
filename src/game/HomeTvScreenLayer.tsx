// The YouTube player of the home's TV, behind the game's canvas: fitted each
// frame onto the 3D screen's corners (the canvas lets it show there only, so
// walls, furniture and the rider in front of the TV still hide it). The TV
// remote's buttons reach it by postMessage (YouTube's player API protocol).
import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { homeTvScreen, rectToQuad, TV_PLAYER_H, TV_PLAYER_W, type TvPlayerState } from './homeTvScreen';
import { YT_HOST, YT_NOCOOKIE, youtubeEmbedUrl } from '../systems/youtube';

/** What a player message tells (infoDelivery / initialDelivery / onStateChange). */
export function playerInfo(data: unknown): Partial<TvPlayerState> | null {
  let m: unknown = data;
  if (typeof m === 'string') {
    try {
      m = JSON.parse(m);
    } catch {
      return null;
    }
  }
  const msg = m as { event?: unknown; info?: unknown } | null;
  if (!msg || typeof msg !== 'object') return null;
  const out: Partial<TvPlayerState> = {};
  if (msg.event === 'onStateChange' && typeof msg.info === 'number') out.state = msg.info;
  else if ((msg.event === 'infoDelivery' || msg.event === 'initialDelivery') && msg.info && typeof msg.info === 'object') {
    const i = msg.info as Record<string, unknown>;
    if (typeof i.playerState === 'number') out.state = i.playerState;
    if (typeof i.currentTime === 'number' && Number.isFinite(i.currentTime)) out.time = i.currentTime;
    if (typeof i.duration === 'number' && Number.isFinite(i.duration)) out.duration = i.duration;
    if (typeof i.volume === 'number') out.volume = Math.max(0, Math.min(100, i.volume));
    if (typeof i.muted === 'boolean') out.muted = i.muted;
  } else return null;
  return Object.keys(out).length ? out : null;
}

export const HomeTvScreenLayer: React.FC = () => {
  const video = useSyncExternalStore(homeTvScreen.onVideo, () => homeTvScreen.video, () => null);
  const account = useSyncExternalStore(homeTvScreen.onVideo, () => homeTvScreen.account, () => false);
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const host = account ? YT_HOST : YT_NOCOOKIE;

  useEffect(() => {
    if (!video) return;
    const place = () => {
      const el = box.current;
      if (!el) return;
      const c = homeTvScreen.corners;
      const m = c && rectToQuad(TV_PLAYER_W, TV_PLAYER_H, c);
      // (out of view: kept playing, just not shown)
      el.style.visibility = m ? 'visible' : 'hidden';
      if (m) el.style.transform = m;
    };
    place();
    return homeTvScreen.onFrame(place);
  }, [video]);

  // The player's news, and the remote's commands
  useEffect(() => {
    if (!video) return;
    let heard = false;
    const post = (o: object) => frame.current?.contentWindow?.postMessage(JSON.stringify(o), host);
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== host || e.source !== frame.current?.contentWindow) return;
      const info = playerInfo(e.data);
      if (!info) return;
      heard = true;
      homeTvScreen.setPlayer(info);
    };
    window.addEventListener('message', onMessage);
    // (the player talks once asked to: asked again until it answers)
    const listen = window.setInterval(() => {
      if (heard) window.clearInterval(listen);
      else post({ event: 'listening', id: 'tenza-tv', channel: 'widget' });
    }, 400);
    const off = homeTvScreen.onCommand((c) => post({ event: 'command', func: c.func, args: c.args, id: 'tenza-tv', channel: 'widget' }));
    return () => {
      window.removeEventListener('message', onMessage);
      window.clearInterval(listen);
      off();
    };
  }, [video, host]);

  if (!video) return null;
  const origin = typeof location !== 'undefined' && /^https?:$/.test(location.protocol) ? location.origin : undefined;
  return (
    <div className="absolute inset-0 overflow-hidden bg-black" aria-hidden="true" data-testid="home-tv-layer">
      <div ref={box} className="absolute left-0 top-0 bg-black" style={{ width: TV_PLAYER_W, height: TV_PLAYER_H, transformOrigin: '0 0', visibility: 'hidden' }}>
        <iframe
          ref={frame}
          key={`${host}:${video.id}:${video.start}`}
          className="h-full w-full border-0"
          src={youtubeEmbedUrl(video, { api: true, account, origin })}
          title="YouTube"
          allow="autoplay; encrypted-media; picture-in-picture"
          referrerPolicy="strict-origin-when-cross-origin"
          tabIndex={-1}
          data-testid="home-tv-player"
        />
      </div>
    </div>
  );
};
