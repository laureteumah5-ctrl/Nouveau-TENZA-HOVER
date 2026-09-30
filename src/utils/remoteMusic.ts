// Multiplayer: the music the other players play comes out of their boards.
// Each rider close enough who plays a track the game has (soundtrack or radio
// preset) gets an audio element on the same Web Audio context as my own board
// (same listener: the camera), placed on their board with a panner, kept in
// step with their position in the track. Their imported MP3s stay on their
// device (nothing to play here). Muted players and "Musique des autres
// joueurs" off in the multiplayer window: nothing is played.
import { hoverboardAudioPlayer } from './hoverboardAudioPlayer';

/** Closer than this (m) the music of another board can be heard. */
export const REMOTE_MUSIC_RANGE = 120;
/** Boards heard at the same time (the nearest ones). */
export const REMOTE_MUSIC_MAX = 3;
/** Drift from the other player's position in the track (s) before jumping to it. */
const RESYNC = 1.5;

export interface RemoteMusicSource {
  key: string;
  x: number;
  y: number;
  z: number;
  /** Track id and position (s) when it was received, local time of reception (ms). */
  track: string;
  time: number;
  at: number;
}

interface Voice {
  audio: HTMLAudioElement;
  node: MediaElementAudioSourceNode;
  panner: PannerNode;
  gain: GainNode;
  track: string;
}

class RemoteMusic {
  private voices = new Map<string, Voice>();

  /** Called by the engine a few times a second with the riders of my world. */
  update(sources: RemoteMusicSource[], listener: { x: number; z: number }, now = performance.now()) {
    const heard = sources
      .map((s) => ({ s, d: Math.hypot(s.x - listener.x, s.z - listener.z) }))
      .filter((o) => o.d < REMOTE_MUSIC_RANGE)
      .sort((a, b) => a.d - b.d)
      .slice(0, REMOTE_MUSIC_MAX)
      .map((o) => o.s);
    const keep = new Set(heard.map((s) => s.key));
    for (const key of [...this.voices.keys()]) if (!keep.has(key)) this.drop(key);
    if (!heard.length) return;
    const ctx = hoverboardAudioPlayer.sharedContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => undefined);
    const volume = hoverboardAudioPlayer.effectiveVolume;
    for (const s of heard) {
      let v = this.voices.get(s.key);
      if (v && v.track !== s.track) {
        this.drop(s.key);
        v = undefined;
      }
      if (!v) {
        const url = hoverboardAudioPlayer.sharedTrackUrl(s.track);
        if (!url) continue;
        v = this.voice(ctx, url, s.track);
        if (!v) continue;
        this.voices.set(s.key, v);
      }
      // Where the other player is in the track now
      const dur = Number.isFinite(v.audio.duration) && v.audio.duration > 0 ? v.audio.duration : 0;
      let want = s.time + (now - s.at) / 1000;
      if (dur) want %= dur;
      if (v.audio.readyState >= 1 && Math.abs(v.audio.currentTime - want) > RESYNC && (!dur || Math.abs(Math.abs(v.audio.currentTime - want) - dur) > RESYNC)) {
        try {
          v.audio.currentTime = want;
        } catch {
          // not seekable yet: next time
        }
      }
      if (v.audio.paused) v.audio.play().catch(() => undefined);
      const t = ctx.currentTime;
      v.gain.gain.setTargetAtTime(volume, t, 0.1);
      if (v.panner.positionX) {
        v.panner.positionX.setTargetAtTime(s.x, t, 0.08);
        v.panner.positionY.setTargetAtTime(s.y + 0.3, t, 0.08);
        v.panner.positionZ.setTargetAtTime(s.z, t, 0.08);
      } else v.panner.setPosition(s.x, s.y + 0.3, s.z);
    }
  }

  /** Nothing to hear any more (left the multiplayer, option off…). */
  stopAll() {
    for (const key of [...this.voices.keys()]) this.drop(key);
  }

  get playing(): { key: string; track: string; time: number; paused: boolean }[] {
    return [...this.voices.entries()].map(([key, v]) => ({ key, track: v.track, time: v.audio.currentTime, paused: v.audio.paused }));
  }

  private voice(ctx: AudioContext, url: string, track: string): Voice | null {
    try {
      const audio = new Audio();
      audio.crossOrigin = 'anonymous';
      audio.loop = true;
      audio.preload = 'auto';
      audio.src = url;
      const node = ctx.createMediaElementSource(audio);
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const panner = ctx.createPanner();
      // Same sound as my own board's music (see hoverboardAudioPlayer)
      panner.panningModel = 'equalpower';
      panner.distanceModel = 'inverse';
      panner.refDistance = 8;
      panner.maxDistance = 400;
      panner.rolloffFactor = 1.1;
      node.connect(gain);
      gain.connect(panner);
      panner.connect(ctx.destination);
      return { audio, node, panner, gain, track };
    } catch {
      return null;
    }
  }

  private drop(key: string) {
    const v = this.voices.get(key);
    if (!v) return;
    this.voices.delete(key);
    try {
      v.audio.pause();
      v.node.disconnect();
      v.gain.disconnect();
      v.panner.disconnect();
      v.audio.removeAttribute('src');
      v.audio.load();
    } catch {
      // already gone
    }
  }
}

export const remoteMusic = new RemoteMusic();

// Test hook (automated browser tests): the other boards heard right now.
if (typeof window !== 'undefined') {
  (window as unknown as { __TENZA_REMOTE_MUSIC__?: () => unknown }).__TENZA_REMOTE_MUSIC__ = () => remoteMusic.playing;
}
