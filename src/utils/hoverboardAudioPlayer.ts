// Hoverboard MP3 & Music Player Engine with Web Audio Analyzer.
// In game the music comes out of the hoverboard itself: a Web Audio panner
// placed on the board (the engine updates it every frame with the camera as
// the listener), so it fades and pans as the rider walks away from the board.
import { GAME_TRACKS, GAME_TRACK_ARTIST, gameTrackUrl } from '../data/music';

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  url: string;
  isCustom: boolean;
  duration?: number;
  liked?: boolean;
  isRadio?: boolean;
  radioFreq?: string;
  radioGenre?: string;
  /** Built-in synthetic loop, rendered on first play (keeps start-up fast). */
  synth?: { bpm: number; baseFreq: number };
}

export interface RadioStation {
  id: string;
  frequency: string;
  freqNum: number;
  name: string;
  genre: string;
  signal: number;
  color: string;
  track: MusicTrack;
}

export type LoopMode = 'none' | 'track' | 'all';

type Listener = () => void;

class HoverboardAudioPlayer {
  private audio: HTMLAudioElement;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private panner: PannerNode | null = null;
  private spatial = false;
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

  // Radio FM System
  private radioStations: RadioStation[] = [];
  private currentRadioIndex = 0;
  private isScanningRadio = false;
  private currentFreqDisplay = 88.0;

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
    // Generate synth audio blob presets so player has music even before importing MP3s
    // (rendered lazily on first play, see resolveUrl)
    // Base playlist: the game soundtrack (public/music)
    this.playlist = GAME_TRACKS.map((tr) => ({
      id: tr.id, title: tr.title, artist: GAME_TRACK_ARTIST, url: gameTrackUrl(tr.file), isCustom: false, duration: tr.duration,
    }));

    this.initRadioStations();
  }

  private initRadioStations() {
    const defaultStations = [
      { freq: '88.5 FM', num: 88.5, name: 'CYBER TECHNO 88.5', genre: 'Cyberpunk Techno', bpm: 138, freqBase: 180, color: '#06b6d4' },
      { freq: '92.3 FM', num: 92.3, name: 'RETRO NEON WAVE', genre: 'Synthwave 80s', bpm: 112, freqBase: 240, color: '#ec4899' },
      { freq: '96.7 FM', num: 96.7, name: 'LO-FI MIDNIGHT', genre: 'Lo-Fi Chillhop', bpm: 84, freqBase: 150, color: '#a855f7' },
      { freq: '101.5 FM', num: 101.5, name: 'ELECTRO FUNK HIGHWAY', genre: 'Electro Funk', bpm: 124, freqBase: 310, color: '#f59e0b' },
      { freq: '104.9 FM', num: 104.9, name: 'DYSTOPIAN AMBIENT', genre: 'Dark Drone Ambient', bpm: 72, freqBase: 110, color: '#3b82f6' },
      { freq: '107.7 FM', num: 107.7, name: 'FUTURE WAVE DROP', genre: 'Future Bass', bpm: 130, freqBase: 380, color: '#10b981' },
    ];

    this.radioStations = defaultStations.map((st, idx) => {
      const track: MusicTrack = {
        id: `radio_preset_${idx}`,
        title: st.name,
        artist: `${st.freq} • ${st.genre}`,
        url: '',
        synth: { bpm: st.bpm, baseFreq: st.freqBase },
        isCustom: false,
        isRadio: true,
        radioFreq: st.freq,
        radioGenre: st.genre,
        duration: 30,
      };

      return {
        id: `st_${idx}`,
        frequency: st.freq,
        freqNum: st.num,
        name: st.name,
        genre: st.genre,
        signal: Math.floor(Math.random() * 15) + 85,
        color: st.color,
        track,
      };
    });
  }

  private resolveUrl(track: MusicTrack): string {
    if (!track.url && track.synth) track.url = this.createSyntheticTrack(track.title, track.artist, track.synth.bpm, track.synth.baseFreq);
    return track.url;
  }

  /**
   * Multiplayer: the audio context (shared with the other players' boards, so
   * they have the same listener) and the address of a track another player
   * plays (game soundtrack or radio preset), null when it is not one of these.
   */
  public sharedContext(): AudioContext | null {
    this.initWebAudio();
    return this.audioCtx;
  }
  public sharedTrackUrl(id: string): string | null {
    const track = this.playlist.find((t) => t.id === id && !t.isCustom) ?? this.radioStations.find((r) => r.track.id === id)?.track;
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

  // Generates a local synth audio loop WAV blob for instant offline playback
  private createSyntheticTrack(title: string, artist: string, bpm: number, baseFreq: number): string {
    const sampleRate = 22050;
    const durationSec = 30;
    const numSamples = sampleRate * durationSec;
    const buffer = new Float32Array(numSamples);

    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      const beat = (t * (bpm / 60)) % 1;
      const kick = Math.sin(2 * Math.PI * 60 * Math.exp(-beat * 15)) * (beat < 0.2 ? 1 - beat / 0.2 : 0);
      const bass = Math.sin(2 * Math.PI * baseFreq * 0.5 * t) * 0.3 * (1 + 0.2 * Math.sin(2 * Math.PI * 4 * t));
      const synth = Math.sin(2 * Math.PI * (baseFreq + 100 * Math.sin(t * 2)) * t) * 0.25;
      const hihat = (Math.random() - 0.5) * (beat > 0.4 && beat < 0.6 ? 0.2 : 0.02);
      buffer[i] = Math.max(-1, Math.min(1, kick + bass + synth + hihat));
    }

    // Convert to WAV Blob URL
    const wavBuffer = this.encodeWAV(buffer, sampleRate);
    const blob = new Blob([wavBuffer], { type: 'audio/wav' });
    return URL.createObjectURL(blob);
  }

  private encodeWAV(samples: Float32Array, sampleRate: number): ArrayBuffer {
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);

    /* RIFF identifier */
    this.writeString(view, 0, 'RIFF');
    /* RIFF chunk length */
    view.setUint32(4, 36 + samples.length * 2, true);
    /* RIFF type */
    this.writeString(view, 8, 'WAVE');
    /* format chunk identifier */
    this.writeString(view, 12, 'fmt ');
    /* format chunk length */
    view.setUint32(16, 16, true);
    /* sample format (raw) */
    view.setUint16(20, 1, true);
    /* channel count (1) */
    view.setUint16(22, 1, true);
    /* sample rate */
    view.setUint32(24, sampleRate, true);
    /* byte rate (sample rate * block align) */
    view.setUint32(28, sampleRate * 2, true);
    /* block align (channel count * bytes per sample) */
    view.setUint16(32, 2, true);
    /* bits per sample */
    view.setUint16(34, 16, true);
    /* data chunk identifier */
    this.writeString(view, 36, 'data');
    /* data chunk length */
    view.setUint32(40, samples.length * 2, true);

    // Write samples
    let offset = 44;
    for (let i = 0; i < samples.length; i++, offset += 2) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }

    return buffer;
  }

  private writeString(view: DataView, offset: number, string: string) {
    for (let i = 0; i < string.length; i++) {
      view.setUint8(offset + i, string.charCodeAt(i));
    }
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
        this.panner.refDistance = 8; // full volume while riding (camera a few metres behind)
        this.panner.maxDistance = 400;
        this.panner.rolloffFactor = 1.1;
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

  public getSpatialDebug() {
    const p = this.panner, L = this.audioCtx?.listener;
    return {
      spatial: this.spatial,
      playing: this.isPlaying,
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
      this.notify();
    }
  }

  public generateRandomSynthTrack() {
    const prefixes = ['Hyper', 'Cyber', 'Neon', 'Quantum', 'Glitch', 'Chrono', 'Pixel', 'Aero', 'Solar', 'Plasma'];
    const suffixes = ['Drive', 'Cruise', 'Pulse', 'Overdrive', 'Specter', 'Shift', 'Wave', 'Core', 'Infinity', 'Zero'];
    const artists = ['Tenza Beats', 'Synth Core', 'Cyberpunk DJ', 'Night Runner', 'Omega System', 'Apex Audio'];
    
    const title = prefixes[Math.floor(Math.random() * prefixes.length)] + ' ' + suffixes[Math.floor(Math.random() * suffixes.length)] + ' ' + (Math.floor(Math.random() * 900) + 100).toString();
    const artist = artists[Math.floor(Math.random() * artists.length)];
    const bpm = Math.floor(Math.random() * 50) + 90; // 90 to 140
    const baseFreq = Math.floor(Math.random() * 200) + 150; // 150 to 350
    
    const synthUrl = this.createSyntheticTrack(title, artist, bpm, baseFreq);
    const newTrack: MusicTrack = {
      id: 'gen_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
      title,
      artist,
      url: synthUrl,
      isCustom: false,
      duration: 30
    };
    
    this.playlist.push(newTrack);
    this.notify();
  }

  public scanRandomRadioStation() {
    if (this.isScanningRadio) return;
    this.isScanningRadio = true;
    this.notify();

    // Generate a random frequency between 88.0 and 107.9
    const freqNum = Number((Math.random() * (107.9 - 88.0) + 88.0).toFixed(1));
    const frequency = `${freqNum} FM`;

    const genres = [
      { genre: 'Cyberpunk Synthwave', bpm: 118, freqBase: 220, color: '#06b6d4' },
      { genre: 'Neo Industrial Techno', bpm: 136, freqBase: 190, color: '#ec4899' },
      { genre: 'Lo-Fi Night Drive', bpm: 82, freqBase: 160, color: '#a855f7' },
      { genre: 'Future Electro Funk', bpm: 125, freqBase: 320, color: '#f59e0b' },
      { genre: 'Heavy Synth Core', bpm: 142, freqBase: 410, color: '#ef4444' },
      { genre: 'Dystopian Ambient', bpm: 70, freqBase: 120, color: '#3b82f6' },
      { genre: 'Glitch Hop 2099', bpm: 105, freqBase: 280, color: '#10b981' },
      { genre: 'Hyperpop Express', bpm: 150, freqBase: 450, color: '#f43f5e' },
    ];

    const selGenre = genres[Math.floor(Math.random() * genres.length)];
    const prefixes = ['RADIO', 'FM', 'STATION', 'NEON', 'CYBER', 'HYPER', 'OVERDRIVE', 'PULSE', 'SPECTRUM'];
    const name = `${prefixes[Math.floor(Math.random() * prefixes.length)]} ${selGenre.genre.split(' ')[0].toUpperCase()} ${freqNum}`;

    const url = this.createSyntheticTrack(name, `${frequency} • ${selGenre.genre}`, selGenre.bpm, selGenre.freqBase);

    const newTrack: MusicTrack = {
      id: `radio_scan_${Date.now()}`,
      title: name,
      artist: `${frequency} • ${selGenre.genre}`,
      url,
      isCustom: false,
      isRadio: true,
      radioFreq: frequency,
      radioGenre: selGenre.genre,
      duration: 30,
    };

    const newStation: RadioStation = {
      id: `st_scan_${Date.now()}`,
      frequency,
      freqNum,
      name,
      genre: selGenre.genre,
      signal: Math.floor(Math.random() * 20) + 80,
      color: selGenre.color,
      track: newTrack,
    };

    // Scan frequency animation
    let stepCount = 0;
    const interval = setInterval(() => {
      stepCount++;
      this.currentFreqDisplay = Number((88.0 + Math.random() * 19.9).toFixed(1));
      this.notify();

      if (stepCount >= 10) {
        clearInterval(interval);
        this.currentFreqDisplay = freqNum;
        this.radioStations.unshift(newStation);
        this.currentRadioIndex = 0;
        this.isScanningRadio = false;

        // Add track to playlist if not present and play
        const existingIdx = this.playlist.findIndex((t) => t.id === newTrack.id);
        if (existingIdx !== -1) {
          this.play(existingIdx);
        } else {
          this.playlist.unshift(newTrack);
          this.play(0);
        }
        this.notify();
      }
    }, 80);
  }

  public tuneRadioStation(index: number) {
    if (index >= 0 && index < this.radioStations.length) {
      this.currentRadioIndex = index;
      const station = this.radioStations[index];
      this.currentFreqDisplay = station.freqNum;

      let playlistIdx = this.playlist.findIndex((t) => t.id === station.track.id);
      if (playlistIdx === -1) {
        this.playlist.unshift(station.track);
        playlistIdx = 0;
      }
      this.play(playlistIdx);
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
      }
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
      radioStations: [...this.radioStations],
      currentRadioIndex: this.currentRadioIndex,
      isScanningRadio: this.isScanningRadio,
      currentFreqDisplay: this.currentFreqDisplay,
    };
  }
}

export const hoverboardAudioPlayer = new HoverboardAudioPlayer();

// Test hook (automated browser tests): where the music is placed.
if (typeof window !== 'undefined') {
  (window as unknown as { __TENZA_MUSIC__?: () => unknown }).__TENZA_MUSIC__ = () => hoverboardAudioPlayer.getSpatialDebug();
  (window as unknown as { __TENZA_MUSIC_PLAY__?: () => void }).__TENZA_MUSIC_PLAY__ = () => hoverboardAudioPlayer.play();
}
