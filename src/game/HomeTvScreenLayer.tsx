// The YouTube player of the home's TV, behind the game's canvas: fitted each
// frame onto the 3D screen's corners (the canvas lets it show there only, so
// walls, furniture and the rider in front of the TV still hide it).
import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { homeTvScreen, rectToQuad, TV_PLAYER_H, TV_PLAYER_W } from './homeTvScreen';
import { youtubeEmbedUrl } from '../systems/youtube';

export const HomeTvScreenLayer: React.FC = () => {
  const video = useSyncExternalStore(homeTvScreen.onVideo, () => homeTvScreen.video, () => null);
  const box = useRef<HTMLDivElement>(null);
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
  if (!video) return null;
  return (
    <div className="absolute inset-0 overflow-hidden bg-black" aria-hidden="true" data-testid="home-tv-layer">
      <div ref={box} className="absolute left-0 top-0 bg-black" style={{ width: TV_PLAYER_W, height: TV_PLAYER_H, transformOrigin: '0 0', visibility: 'hidden' }}>
        <iframe
          key={`${video.id}:${video.start}`}
          className="h-full w-full border-0"
          src={youtubeEmbedUrl(video)}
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
