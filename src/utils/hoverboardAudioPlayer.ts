// Hoverboard MP3 & Music Player Engine with Web Audio Analyzer.
// In game the music comes out of the hoverboard itself: a Web Audio panner
// placed on the board (the engine updates it every frame with the camera as
// the listener), so it fades and pans as the rider walks away from the board.
import { GAME_TRACKS, GAME_TRACK_ARTIST, gameTrackUrl } from '../data/music';
import { importedMusic } from './importedMusicStore';
import { MUSIC_MAX_M, MUSIC_REF_M, MUSIC_ROLLOFF, distanceGain } from './musicDistance';

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  url: string;
  isCustom: boolean;
  duration?: number;
  liked?: boolean;
}

export type LoopMode = 'none' | 'track' | 'all';

/** What the save keeps of the music player (the imported files stay on the device, in IndexedDB). */
export interface MusicSave {
  volume: number;
  muted: boolean;
  loop: LoopMode;
  shuffle: boolean;
  /** The track chosen and where it was (s). */
  trackId: string | null;
  time: number;
  /** Soundtrack tracks liked / taken out of the playlist. */
  liked: string[];
  removed: string[];
}

type Listener = () => void;

class HoverboardAudioPlayer {
  private audio: HTMLAudioElement;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private panner: PannerNode | null = null;
  private spatial = false;
  /** How far the listener (camera) is from the board (m), as last placed; null: not in game. */
  private boardNear: number | null = null;
  private listeners: Set<Listener> = new Set();

  private playlist: MusicTrack[] = [];
  private currentTrackIndex = 0;
  private isPlaying = false;
  /** The rider's own music is playing (a TENZA Store's music then stays quiet). */
  get playing(): boolean {
    return this.isPlaying;
  }
  private volume = 0.5;
  private isMuted = false;
  private loopMode: LoopMode = 'all';
  private isShuffle = false;
  private currentTime = 0;
  private duration = 0;
  private fadeInterval: any = null;
  /** Soundtrack tracks taken out of the playlist (kept in the save). */
  private removedOst = new Set<string>();
  /** A saved track not in the playlist yet (an imported one, still loading): chosen once it is there. */
  private pendingTrack: { id: string; time: number } | null = null;

  constructor() {
    this.audio = new Audio();
    this.audio.crossOrigin = 'anonymous';
    this.audio.volume = this.volume;

    // Default built-in Cyberpunk Hoverboard presets generated dynamically
    this.initDefaultTracks();

    // Event listeners
    this.audio.addEventListener('timeupdate', () => {
      this.currentTime = this.audio.currentTime || 0;
      this.duration = this.audio.duration || 0;
      this.notify();
    });

    this.audio.addEventListener('loadedmetadata', () => {
      this.duration = this.audio.duration || 0;
      this.notify();
    });

    this.audio.addEventListener('ended', () => {
      this.handleTrackEnded();
    });

    this.audio.addEventListener('error', (e) => {
      console.warn('Hoverboard Audio Player error:', e);
      this.handleTrackEnded();
    });
  }

  private initDefaultTracks() {
    // Base playlist: the game soundtrack (public/music)
    this.playlist = GAME_TRACKS.map((tr) => ({
      id: tr.id, title: tr.title, artist: GAME_TRACK_ARTIST, url: gameTrackUrl(tr.file), isCustom: false, duration: tr.duration,
    }));

    // the music imported earlier on this device (kept in IndexedDB)
    void this.restoreImported();
  }

  private resolveUrl(track: MusicTrack): string {
    return track.url;
  }

  /**
   * Multiplayer: the audio context (shared with the other players' boards, so
   * they have the same listener) and the address of a track another player
   * plays (game soundtrack), null when it is not one of these.
   */
  public sharedContext(): AudioContext | null {
    this.initWebAudio();
    return this.audioCtx;
  }
  public sharedTrackUrl(id: string): string | null {
    const track = this.playlist.find((t) => t.id === id && !t.isCustom);
    if (track) return this.resolveUrl(track);
    const ost = GAME_TRACKS.find((g) => g.id === id); // removed from my playlist: still the game's file
    return ost ? gameTrackUrl(ost.file) : null;
  }
  /** The track heard from my board right now, when the others can hear it too (null otherwise). */
  public sharedNowPlaying(): { id: string; time: number } | null {
    const track = this.playlist[this.currentTrackIndex];
    if (!this.isPlaying || !track || track.isCustom) return null;
    return { id: track.id, time: this.audio.currentTime || 0 };
  }
  /** Music volume chosen by the player (0 when muted). */
  public get effectiveVolume(): number {
    return this.isMuted ? 0 : this.volume;
  }

  private initWebAudio() {
    if (!this.audioCtx) {
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        this.audioCtx = new AudioCtx();
        this.analyser = this.audioCtx.createAnalyser();
        this.analyser.fftSize = 64;

        this.sourceNode = this.audioCtx.createMediaElementSource(this.audio);
        this.sourceNode.connect(this.analyser);
        // Positional source on the hoverboard (see setBoardPosition)
        this.panner = this.audioCtx.createPanner();
        this.panner.panningModel = 'equalpower';
        this.panner.distanceModel = 'inverse';
        this.panner.refDistance = MUSIC_REF_M; // full volume while riding (camera a few metres behind)
        this.panner.maxDistance = MUSIC_MAX_M;
        this.panner.rolloffFactor = MUSIC_ROLLOFF;
        this.analyser.connect(this.panner);
        this.panner.connect(this.audioCtx.destination);
      } catch {
        // Fallback if mediaElementSource fails on custom CORS blobs
      }
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume();
    }
  }

  /**
   * Places the music on the hoverboard (world position) and the listener on the
   * camera; null = not in game (menus): plain stereo, full volume.
   */
  public setBoardPosition(
    board: { x: number; y: number; z: number } | null,
    listener?: { x: number; y: number; z: number; fx: number; fy: number; fz: number },
  ) {
    const ctx = this.audioCtx, p = this.panner;
    // (kept even before its own music ever played: Sonix's links use it)
    this.boardNear = board && listener ? Math.hypot(board.x - listener.x, board.y - listener.y, board.z - listener.z) : null;
    if (!ctx) return;
    const t = ctx.currentTime;
    const L = ctx.listener;
    const setL = (x: number, y: number, z: number, fx: number, fy: number, fz: number) => {
      if (L.positionX) {
        L.positionX.setTargetAtTime(x, t, 0.05);
        L.positionY.setTargetAtTime(y, t, 0.05);
        L.positionZ.setTargetAtTime(z, t, 0.05);
        L.forwardX.setTargetAtTime(fx, t, 0.05);
        L.forwardY.setTargetAtTime(fy, t, 0.05);
        L.forwardZ.setTargetAtTime(fz, t, 0.05);
        L.upX.value = 0;
        L.upY.value = 1;
        L.upZ.value = 0;
      } else {
        L.setPosition(x, y, z);
        L.setOrientation(fx, fy, fz, 0, 1, 0);
      }
    };
    const setP = (x: number, y: number, z: number) => {
      if (!p) return;
      if (p.positionX) {
        p.positionX.setTargetAtTime(x, t, 0.05);
        p.positionY.setTargetAtTime(y, t, 0.05);
        p.positionZ.setTargetAtTime(z, t, 0.05);
      } else p.setPosition(x, y, z);
    };
    if (board && listener) {
      this.spatial = true;
      setL(listener.x, listener.y, listener.z, listener.fx, listener.fy, listener.fz);
      setP(board.x, board.y, board.z);
    } else if (this.spatial) {
      this.spatial = false;
      setL(0, 0, 0, 0, 0, -1);
      setP(0, 0, -1); // just in front of the listener: full volume, centred
    }
  }

  /**
   * The board's loudness where the listener stands (0..1), as the panner
   * hears it (inverse distance): for the players that cannot go through it
   * (Sonix's music links, in their platform's own player).
   */
  public boardGain(): number {
    return this.boardNear === null ? 1 : distanceGain(this.boardNear);
  }

  public getSpatialDebug() {
    const p = this.panner, L = this.audioCtx?.listener;
    return {
      spatial: this.spatial,
      playing: this.isPlaying,
      boardDistance: this.boardNear,
      boardGain: this.boardGain(),
      source: p && p.positionX ? { x: p.positionX.value, y: p.positionY.value, z: p.positionZ.value } : null,
      listener: L && L.positionX ? { x: L.positionX.value, y: L.positionY.value, z: L.positionZ.value } : null,
    };
  }

  public getFrequencyData(): Uint8Array {
    if (!this.analyser) {
      return new Uint8Array(16);
    }
    const dataArray = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(dataArray);
    return dataArray;
  }

  /** Puts back the tracks imported in earlier sessions (after the soundtrack, in import order). */
  private async restoreImported() {
    const saved = await importedMusic.all();
    if (!saved.length) return;
    for (const r of saved) {
      if (this.playlist.some((t) => t.id === r.id)) continue;
      this.playlist.push({ id: r.id, title: r.title, artist: r.artist, url: URL.createObjectURL(r.blob), isCustom: true, liked: r.liked });
    }
    if (this.pendingTrack) this.cue(this.pendingTrack.id, this.pendingTrack.time);
    this.notify();
  }

  /** The player as the save keeps it. */
  public exportState(): MusicSave {
    const track = this.playlist[this.currentTrackIndex];
    return {
      volume: Math.round(this.volume * 100) / 100, muted: this.isMuted, loop: this.loopMode, shuffle: this.isShuffle,
      trackId: track?.id ?? null, time: Math.round(this.audio.currentTime || this.currentTime || 0),
      liked: this.playlist.filter((t) => t.liked && !t.isCustom).map((t) => t.id),
      removed: [...this.removedOst],
    };
  }

  /**
   * The player as a save left it: volume, mute, loop, shuffle, liked and
   * removed soundtrack tracks, and the track it was on (ready at its place,
   * not playing). While music plays, only the settings change.
   */
  public applySaved(m: MusicSave | null | undefined) {
    if (!m) return;
    this.volume = Math.max(0, Math.min(1, m.volume));
    this.isMuted = m.muted;
    this.loopMode = m.loop;
    this.isShuffle = m.shuffle;
    if (!this.fadeInterval) this.audio.volume = this.isMuted ? 0 : this.volume;
    for (const t of this.playlist) if (!t.isCustom) t.liked = m.liked.includes(t.id);
    if (!this.isPlaying) {
      this.removedOst = new Set(m.removed);
      this.playlist = this.playlist.filter((t) => t.isCustom || !this.removedOst.has(t.id));
      if (m.trackId) this.cue(m.trackId, m.time);
    }
    this.notify();
  }

  /** Puts the player on a track at a time, without playing (later, if the track is not loaded yet). */
  private cue(id: string, time: number) {
    const idx = this.playlist.findIndex((t) => t.id === id);
    if (idx < 0) {
      this.pendingTrack = { id, time };
      return;
    }
    this.pendingTrack = null;
    if (this.isPlaying) return;
    this.currentTrackIndex = idx;
    this.audio.src = this.resolveUrl(this.playlist[idx]);
    const at = Math.max(0, time);
    const seek = () => {
      if (Number.isFinite(this.audio.duration) && at < this.audio.duration - 1) this.audio.currentTime = at;
      this.currentTime = this.audio.currentTime;
      this.notify();
    };
    if (this.audio.readyState >= 1) seek();
    else this.audio.addEventListener('loadedmetadata', seek, { once: true });
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.listeners.forEach((fn) => fn());
  }

  public importMp3Files(files: FileList | File[]) {
    const fileArray = Array.from(files);
    let addedFirst = false;

    for (const file of fileArray) {
      if (!file.type.startsWith('audio/') && !file.name.match(/\.(mp3|wav|ogg|m4a|flac|aac)$/i)) {
        continue;
      }

      const url = URL.createObjectURL(file);
      // Format clean title from filename
      let title = file.name.replace(/\.[^/.]+$/, ''); // remove extension
      let artist = 'Custom Import';

      if (title.includes('-')) {
        const parts = title.split('-');
        artist = parts[0].trim();
        title = parts.slice(1).join('-').trim();
      }

      const newTrack: MusicTrack = {
        id: 'user_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
        title,
        artist,
        url,
        isCustom: true,
      };

      this.playlist.push(newTrack);
      void importedMusic.put({ id: newTrack.id, title, artist, liked: false, added: Date.now(), blob: file });
      if (!addedFirst) {
        addedFirst = true;
      }
    }

    if (addedFirst && this.playlist.length > 0) {
      // Auto-play newly imported track if currently stopped
      if (!this.isPlaying) {
        this.play(this.playlist.length - fileArray.length);
      }
    }

    this.notify();
  }

  private animateVolume(targetVolume: number, durationMs: number): Promise<void> {
    if (this.fadeInterval) {
      clearInterval(this.fadeInterval);
      this.fadeInterval = null;
    }

    return new Promise((resolve) => {
      const startVolume = this.audio.volume;
      const diff = targetVolume - startVolume;
      if (Math.abs(diff) < 0.01 || durationMs <= 0) {
        this.audio.volume = targetVolume;
        resolve();
        return;
      }

      const steps = 15;
      const stepTime = durationMs / steps;
      let currentStep = 0;

      this.fadeInterval = setInterval(() => {
        currentStep++;
        const progress = currentStep / steps;
        const currentVol = startVolume + diff * progress;
        this.audio.volume = Math.max(0, Math.min(1, currentVol));

        if (currentStep >= steps) {
          clearInterval(this.fadeInterval);
          this.fadeInterval = null;
          this.audio.volume = targetVolume;
          resolve();
        }
      }, stepTime) as any;
    });
  }

  public play(index?: number) {
    this.initWebAudio();

    const hasIndex = typeof index === 'number' && index >= 0 && index < this.playlist.length;
    const isNewTrack = hasIndex && index !== this.currentTrackIndex;

    if (isNewTrack || (!this.audio.src && this.playlist.length > 0)) {
      if (this.isPlaying && this.audio.src && !this.audio.ended) {
        this.animateVolume(0, 60).then(() => {
          if (hasIndex) {
            this.currentTrackIndex = index!;
          }
          const track = this.playlist[this.currentTrackIndex];
          this.audio.src = this.resolveUrl(track);
          this.audio.volume = 0;
          this.audio.play().then(() => {
            this.isPlaying = true;
            this.animateVolume(this.isMuted ? 0 : this.volume, 60);
            this.notify();
          }).catch((err) => {
            console.warn('Playback error:', err);
            this.isPlaying = false;
            this.notify();
          });
        });

        if (hasIndex) {
          this.currentTrackIndex = index!;
        }
        this.isPlaying = true;
        this.notify();
        return;
      } else {
        if (hasIndex) {
          this.currentTrackIndex = index!;
        }
        const track = this.playlist[this.currentTrackIndex];
        this.audio.src = this.resolveUrl(track);
        this.audio.volume = 0;
        this.audio.play().then(() => {
          this.isPlaying = true;
          this.animateVolume(this.isMuted ? 0 : this.volume, 60);
          this.notify();
        }).catch((err) => {
          console.warn('Playback error:', err);
          this.isPlaying = false;
          this.notify();
        });
        return;
      }
    }

    this.audio.play().then(() => {
      this.isPlaying = true;
      this.animateVolume(this.isMuted ? 0 : this.volume, 60);
      this.notify();
    }).catch((err) => {
      console.warn('Playback error:', err);
      this.isPlaying = false;
      this.notify();
    });
  }

  public pause() {
    if (this.isPlaying) {
      this.isPlaying = false;
      this.notify();
      this.animateVolume(0, 300).then(() => {
        if (!this.isPlaying) {
          this.audio.pause();
          this.audio.volume = this.isMuted ? 0 : this.volume;
        }
      });
    } else {
      this.audio.pause();
      this.isPlaying = false;
      this.notify();
    }
  }

  public togglePlay() {
    if (this.isPlaying) {
      this.pause();
    } else {
      this.play();
    }
  }

  public next() {
    if (this.playlist.length === 0) return;

    let nextIndex = this.currentTrackIndex;
    if (this.isShuffle) {
      nextIndex = Math.floor(Math.random() * this.playlist.length);
      if (this.playlist.length > 1 && nextIndex === this.currentTrackIndex) {
        nextIndex = (nextIndex + 1) % this.playlist.length;
      }
    } else {
      nextIndex = (this.currentTrackIndex + 1) % this.playlist.length;
    }

    this.play(nextIndex);
  }

  public previous() {
    if (this.playlist.length === 0) return;

    if (this.currentTime > 3) {
      this.seek(0);
      return;
    }

    const prevIndex = (this.currentTrackIndex - 1 + this.playlist.length) % this.playlist.length;
    this.play(prevIndex);
  }

  private handleTrackEnded() {
    if (this.loopMode === 'track') {
      this.seek(0);
      this.play();
    } else if (this.loopMode === 'all') {
      this.next();
    } else {
      if (this.currentTrackIndex < this.playlist.length - 1) {
        this.next();
      } else {
        this.isPlaying = false;
        this.notify();
      }
    }
  }

  public seek(timeSeconds: number) {
    if (this.audio.duration) {
      this.audio.currentTime = Math.max(0, Math.min(timeSeconds, this.audio.duration));
      this.currentTime = this.audio.currentTime;
      this.notify();
    }
  }

  public setVolume(val: number) {
    this.volume = Math.max(0, Math.min(1, val));
    if (!this.fadeInterval) {
      this.audio.volume = this.isMuted ? 0 : this.volume;
    }
    this.notify();
  }

  public toggleMute() {
    this.isMuted = !this.isMuted;
    if (!this.fadeInterval) {
      this.audio.volume = this.isMuted ? 0 : this.volume;
    } else {
      this.audio.volume = this.isMuted ? 0 : this.audio.volume;
    }
    this.notify();
  }

  public setLoopMode(mode: LoopMode) {
    this.loopMode = mode;
    this.notify();
  }

  public toggleShuffle() {
    this.isShuffle = !this.isShuffle;
    this.notify();
  }

  public toggleLikeTrack(id: string) {
    const idx = this.playlist.findIndex((t) => t.id === id);
    if (idx !== -1) {
      this.playlist[idx].liked = !this.playlist[idx].liked;
      if (this.playlist[idx].isCustom) void importedMusic.setLiked(id, Boolean(this.playlist[idx].liked));
      this.notify();
    }
  }

  public removeTrack(id: string) {
    const idx = this.playlist.findIndex((t) => t.id === id);
    if (idx !== -1) {
      const removedTrack = this.playlist[idx];
      if (removedTrack.liked) {
        return; // Liked tracks cannot be deleted
      }
      if (removedTrack.isCustom) {
        URL.revokeObjectURL(removedTrack.url);
        void importedMusic.remove(removedTrack.id);
      } else this.removedOst.add(removedTrack.id);
      this.playlist.splice(idx, 1);

      if (idx === this.currentTrackIndex) {
        if (this.playlist.length > 0) {
          this.currentTrackIndex = this.currentTrackIndex % this.playlist.length;
          if (this.isPlaying) {
            this.play(this.currentTrackIndex);
          }
        } else {
          this.pause();
          this.audio.src = '';
        }
      } else if (idx < this.currentTrackIndex) {
        this.currentTrackIndex--;
      }

      this.notify();
    }
  }

  // Getters
  public getState() {
    return {
      playlist: [...this.playlist],
      currentTrack: this.playlist[this.currentTrackIndex] || null,
      currentTrackIndex: this.currentTrackIndex,
      isPlaying: this.isPlaying,
      volume: this.volume,
      isMuted: this.isMuted,
      loopMode: this.loopMode,
      isShuffle: this.isShuffle,
      currentTime: this.currentTime,
      duration: this.duration,
    };
  }
}

export const hoverboardAudioPlayer = new HoverboardAudioPlayer();

// Test hook (automated browser tests): where the music is placed.
if (typeof window !== 'undefined') {
  (window as unknown as { __TENZA_MUSIC__?: () => unknown }).__TENZA_MUSIC__ = () => hoverboardAudioPlayer.getSpatialDebug();
  (window as unknown as { __TENZA_MUSIC_PLAY__?: () => void }).__TENZA_MUSIC_PLAY__ = () => hoverboardAudioPlayer.play();
}
