// Background music of the game menus (start-up screens and pause menu): the
// soundtrack tracks one after the other, faded in and out. Browsers only allow
// audio after a user gesture: the first click / key press starts it.
import { GAME_TRACKS, gameTrackUrl } from '../data/music';

class MenuMusic {
  private audio: HTMLAudioElement | null = null;
  private idx = 0;
  private active = false;
  private volume = 0.4;
  private fade: ReturnType<typeof setInterval> | null = null;
  private waitingGesture = false;

  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.audio && this.active && !this.fade) this.audio.volume = this.volume;
  }

  setActive(on: boolean) {
    if (on === this.active) return;
    this.active = on;
    if (on) this.start();
    else this.fadeTo(0, 700, () => this.audio?.pause());
  }

  private ensure(): HTMLAudioElement {
    if (!this.audio) {
      const a = new Audio();
      a.preload = 'auto';
      a.addEventListener('ended', () => {
        this.idx = (this.idx + 1) % GAME_TRACKS.length;
        this.load();
        if (this.active) this.tryPlay();
      });
      this.audio = a;
      this.load();
    }
    return this.audio;
  }

  private load() {
    if (this.audio) this.audio.src = gameTrackUrl(GAME_TRACKS[this.idx].file);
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
        if (this.active) {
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
