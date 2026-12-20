// Online, at another player's home: their TV shows what they watch, kept in
// step with them (the same video, its position within 3 s, paused when they
// pause). The guest may stop watching (the remote's power): it stays off
// till their host picks another video, or R by the TV starts it again.
import { homeShare } from './homeShare';
import { homeTvScreen } from './homeTvScreen';

/** How far the guest's position may drift from the host's before a jump (s). */
export const TV_SYNC_DRIFT = 3;

export interface HostTv {
  id: number;
  code: string;
  tv: { id: string; time: number; playing: boolean } | null;
}

let optOut: string | null = null;
let frameNext = false;

export const homeTvSync = {
  /** One step (about each second, and when the home I am at changes); `homes`: the other players' homes now. */
  tick(homes: HostTv[]) {
    const here = homeShare.here;
    const shared = homeTvScreen.shared !== null;
    // (a locked home: its TV is not for the street)
    if (!here || here.locked) {
      if (shared) homeTvScreen.setVideo(null);
      optOut = null;
      frameNext = false;
      return;
    }
    const tv = homes.find((h) => h.id === here.id && h.code === here.code)?.tv ?? null;
    if (!tv) {
      if (shared) homeTvScreen.setVideo(null);
      optOut = null;
      return;
    }
    const key = `${here.code}:${tv.id}`;
    if (optOut !== null && optOut !== key) optOut = null;
    if (optOut === key) return;
    const v = homeTvScreen.video;
    if (!v || !shared || v.id !== tv.id) {
      homeTvScreen.playFrom([{ id: tv.id, start: Math.floor(tv.time) }], 0, { shared: here.name, frame: frameNext });
      frameNext = false;
      return;
    }
    if (frameNext) {
      homeTvScreen.frame();
      frameNext = false;
    }
    const p = homeTvScreen.player;
    const playing = p.state === 1 || p.state === 3;
    // (the player told where it is: back in step with the host)
    if (p.time > 0 && Math.abs(p.time - tv.time) > TV_SYNC_DRIFT) homeTvScreen.command({ func: 'seekTo', args: [tv.time, true] });
    if (tv.playing && p.state === 2) homeTvScreen.command({ func: 'playVideo', args: [] });
    else if (!tv.playing && playing) homeTvScreen.command({ func: 'pauseVideo', args: [] });
  },
  /** The guest turns the host's TV off (for them): it stays off till the host's next video. */
  stopWatching() {
    const here = homeShare.here, v = homeTvScreen.video;
    if (here && v && homeTvScreen.shared !== null) optOut = `${here.code}:${v.id}`;
    homeTvScreen.setVideo(null);
  },
  /** R by the host's TV: watch it again (the view framed on it). */
  watch() {
    optOut = null;
    frameNext = true;
  },
  /** Tests. */
  _reset() {
    optOut = null;
    frameNext = false;
  },
};
