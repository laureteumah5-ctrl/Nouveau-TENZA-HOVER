// Background music of the game menus (start-up screens and pause menu): the
// tracks of its playlist one after the other, faded in and out, with mute /
// previous / next / seek for the menu music bar. Changing the playlist (the
// Christmas theme on or off) crossfades from the track playing to the new one. Browsers only allow audio
// after a user gesture: the first click / key press starts it.
import { GAME_TRACKS, gameTrackUrl, type GameTrack } from '../data/music';

const MUTE_KEY = 'TENZA_MENU_MUSIC_MUTED';

export interface MenuMusicState {
  title: string;
  index: number;
  count: number;
  current: number;
  duration: number;
  muted: boolean;
  playing: boolean;
}

class MenuMusic {
  private audio: HTMLAudioElement | null = null;
  private tracks: GameTrack[] = GAME_TRACKS;
  private idx = 0;
  private active = false;
  private muted = false;
  private volume = 0.25;
  private fade: ReturnType<typeof setInterval> | null = null;
  private waitingGesture = false;
  private listeners = new Set<() => void>();
  private snapshot: MenuMusicState | null = null;

  constructor() {
    try {
      this.muted = localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      this.muted = false;
    }
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit() {
    this.snapshot = null;
    this.listeners.forEach((fn) => fn());
  }

  /** Stable snapshot (for useSyncExternalStore). */
  getState(): MenuMusicState {
    if (!this.snapshot) {
      const a = this.audio;
      const tr = this.tracks[this.idx] ?? this.tracks[0];
      this.snapshot = {
        title: tr.title,
        index: this.idx,
        count: this.tracks.length,
        current: a ? a.currentTime : 0,
        duration: a && Number.isFinite(a.duration) && a.duration > 0 ? a.duration : tr.duration,
        muted: this.muted,
        playing: Boolean(a && !a.paused),
      };
    }
    return this.snapshot;
  }

  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.audio && this.active && !this.muted && !this.fade) this.audio.volume = this.volume;
  }

  /**
   * Another playlist (the same one: nothing happens). Playing, the new first
   * track comes in while the current one fades out (a crossfade of 2.5 s).
   */
  setPlaylist(tracks: GameTrack[]) {
    if (!tracks.length || (tracks.length === this.tracks.length && tracks.every((t, i) => t.id === this.tracks[i].id))) return;
    this.tracks = tracks;
    this.idx = 0;
    const old = this.audio;
    if (!old || old.paused || !this.active || this.muted) {
      if (old) this.load();
      this.emit();
      return;
    }
    // the outgoing track keeps playing on its own while it fades away
    if (this.fade) clearInterval(this.fade);
    this.fade = null;
    this.audio = null;
    const a = this.ensure();
    a.volume = 0;
    this.tryPlay();
    const from = old.volume, steps = 25, ms = 2500;
    let i = 0;
    const iv = setInterval(() => {
      i++;
      old.volume = Math.max(0, from * (1 - i / steps));
      if (i >= steps) {
        clearInterval(iv);
        old.pause();
        old.removeAttribute('src');
        old.load();
      }
    }, ms / steps);
    this.fadeTo(this.volume, ms);
    this.emit();
  }

  setActive(on: boolean) {
    if (on === this.active) return;
    this.active = on;
    if (on) {
      if (!this.muted) this.start();
    } else this.fadeTo(0, 700, () => this.audio?.pause());
  }

  toggleMute() {
    this.muted = !this.muted;
    try {
      localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0');
    } catch {
      // storage unavailable: the choice lasts for this session
    }
    if (this.muted) this.fadeTo(0, 300, () => this.audio?.pause());
    else if (this.active) this.start();
    this.emit();
  }

  next() {
    this.go((this.idx + 1) % this.tracks.length);
  }

  previous() {
    const a = this.audio;
    if (a && a.currentTime > 3) {
      a.currentTime = 0;
      this.emit();
      return;
    }
    this.go((this.idx - 1 + this.tracks.length) % this.tracks.length);
  }

  /** Jump to a fraction (0..1) of the current track. */
  seek(frac: number) {
    const a = this.ensure();
    const d = this.getState().duration;
    if (d > 0) a.currentTime = Math.max(0, Math.min(d - 0.1, frac * d));
    this.emit();
  }

  private go(i: number) {
    this.idx = i;
    this.load();
    if (this.active && !this.muted) this.start();
    this.emit();
  }

  private ensure(): HTMLAudioElement {
    if (!this.audio) {
      const a = new Audio();
      a.preload = 'auto';
      a.addEventListener('ended', () => {
        if (a !== this.audio) return; // (a track faded out by a new playlist)
        this.idx = (this.idx + 1) % this.tracks.length;
        this.load();
        if (this.active && !this.muted) this.tryPlay();
        this.emit();
      });
      for (const ev of ['timeupdate', 'loadedmetadata', 'play', 'pause']) a.addEventListener(ev, () => { if (a === this.audio) this.emit(); });
      this.audio = a;
      this.load();
    }
    return this.audio;
  }

  private load() {
    if (this.audio) this.audio.src = gameTrackUrl(this.tracks[this.idx].file);
  }

  private start() {
    const a = this.ensure();
    a.volume = 0;
    this.tryPlay();
    this.fadeTo(this.volume, 1200);
  }

  private tryPlay() {
    const a = this.ensure();
    a.play().catch(() => {
      // Autoplay blocked until the player clicks or presses a key
      if (this.waitingGesture) return;
      this.waitingGesture = true;
      const retry = () => {
        window.removeEventListener('pointerdown', retry);
        window.removeEventListener('keydown', retry);
        this.waitingGesture = false;
        if (this.active && !this.muted) {
          a.play().catch(() => undefined);
          this.fadeTo(this.volume, 1200);
        }
      };
      window.addEventListener('pointerdown', retry);
      window.addEventListener('keydown', retry);
    });
  }

  private fadeTo(target: number, ms: number, done?: () => void) {
    const a = this.audio;
    if (!a) return;
    if (this.fade) clearInterval(this.fade);
    const from = a.volume, steps = 20;
    let i = 0;
    this.fade = setInterval(() => {
      i++;
      a.volume = Math.max(0, Math.min(1, from + ((target - from) * i) / steps));
      if (i >= steps) {
        if (this.fade) clearInterval(this.fade);
        this.fade = null;
        done?.();
      }
    }, ms / steps);
  }
}

export const menuMusic = new MenuMusic();
