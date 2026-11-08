import React, { useState, useEffect, useRef } from 'react';
import { hoverboardAudioPlayer, MusicTrack, LoopMode } from '../utils/hoverboardAudioPlayer';
import {
  Play,
  Pause,
  SkipForward,
  SkipBack,
  Volume2,
  VolumeX,
  Upload,
  Music,
  Trash2,
  Repeat,
  Shuffle,
  X,
  Disc,
  Radio,
  Heart,
  Sparkles
} from 'lucide-react';
import { AppIcon } from './phone/AppIcon';
import { appName } from './phone/apps';

interface MusicPlayerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const MusicPlayerModal: React.FC<MusicPlayerModalProps> = ({ isOpen, onClose }) => {
  const [playerState, setPlayerState] = useState(hoverboardAudioPlayer.getState());
  const [activeTab, setActiveTab] = useState<'player' | 'radio'>('player');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const unsubscribe = hoverboardAudioPlayer.subscribe(() => {
      setPlayerState(hoverboardAudioPlayer.getState());
    });
    return () => {
      unsubscribe();
    };
  }, []);

  // Equalizer canvas animation loop
  useEffect(() => {
    if (!isOpen) return;
    let animId: number;

    const renderSpectrum = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const width = canvas.width;
          const height = canvas.height;
          ctx.clearRect(0, 0, width, height);

          const freqData = hoverboardAudioPlayer.getFrequencyData();
          const barCount = 18;
          const barWidth = (width / barCount) - 1.5;

          for (let i = 0; i < barCount; i++) {
            const val = playerState.isPlaying ? (freqData[i] || Math.sin(Date.now() * 0.006 + i) * 70 + 80) : 10;
            const barHeight = (val / 255) * height;

            const gradient = ctx.createLinearGradient(0, height, 0, 0);
            gradient.addColorStop(0, '#06b6d4'); // Cyan
            gradient.addColorStop(0.5, '#a855f7'); // Purple
            gradient.addColorStop(1, '#ec4899'); // Pink

            ctx.fillStyle = gradient;
            ctx.fillRect(i * (barWidth + 1.5), height - barHeight, barWidth, barHeight);
          }
        }
      }
      animId = requestAnimationFrame(renderSpectrum);
    };

    renderSpectrum();

    return () => {
      cancelAnimationFrame(animId);
    };
  }, [isOpen, playerState.isPlaying]);

  if (!isOpen) return null;

  const {
    playlist,
    currentTrack,
    currentTrackIndex,
    isPlaying,
    volume,
    isMuted,
    loopMode,
    isShuffle,
    currentTime,
    duration,
  } = playerState;

  const formatTime = (secs: number) => {
    if (isNaN(secs) || secs < 0) return '0:00';
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      hoverboardAudioPlayer.importMp3Files(e.target.files);
      e.target.value = '';
    }
  };

  const generateInfiniteSynth = () => {
    hoverboardAudioPlayer.generateRandomSynthTrack();
  };

  const toggleLike = (trackId: string) => {
    hoverboardAudioPlayer.toggleLikeTrack(trackId);
  };

  const handleDelete = (trackId: string) => {
    hoverboardAudioPlayer.removeTrack(trackId);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-3 short:p-0 short:items-stretch">
      <div className="relative w-full max-w-md bg-slate-950 border-2 border-cyan-500/50 rounded-xl shadow-[0_0_40px_rgba(6,182,212,0.3)] overflow-hidden text-slate-100 flex flex-col short:max-w-none short:w-full short:h-dvh short:max-h-dvh short:rounded-none short:border-0">
        
        {/* Compact Header */}
        <div className="flex items-center justify-between px-4 py-2.5 bg-gradient-to-r from-slate-900 via-cyan-950/40 to-slate-900 border-b border-cyan-500/30">
          <div className="flex items-center space-x-2">
            <AppIcon id="music" size={24} />
            <span className="text-sm font-extrabold tracking-wider text-fuchsia-200">
              {appName('music')}
            </span>
          </div>

          {/* Mode Switcher Tabs */}
          <div className="flex items-center bg-slate-900 p-0.5 rounded-lg border border-slate-800 text-[10px] font-mono font-bold">
            <button
              onClick={() => setActiveTab('player')}
              className={`px-2 py-1 rounded-md transition-all cursor-pointer flex items-center space-x-1 ${
                activeTab === 'player'
                  ? 'bg-cyan-500 text-slate-950 shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Music className="w-3 h-3" />
              <span>LECTEUR</span>
            </button>
            <button
              onClick={() => setActiveTab('radio')}
              className={`px-2 py-1 rounded-md transition-all cursor-pointer flex items-center space-x-1 ${
                activeTab === 'radio'
                  ? 'bg-pink-500 text-slate-950 shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Radio className="w-3 h-3" />
              <span>SCAN RADIO</span>
            </button>
          </div>

          <button
            onClick={onClose}
            className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800/80 transition-all cursor-pointer"
            title="Fermer (Échap)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Compact Body */}
        <div className="p-4 space-y-3 flex-1 overflow-y-auto">

          {/* RADIO FM SCANNER TAB */}
          {activeTab === 'radio' && (
            <div className="space-y-3">
              {/* Digital FM Frequency Gauge Banner */}
              <div className="p-3 bg-gradient-to-r from-slate-900 via-pink-950/30 to-slate-900 rounded-lg border border-pink-500/30 relative overflow-hidden">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center space-x-2">
                    <span className="w-2 h-2 rounded-full bg-pink-500 animate-ping" />
                    <span className="text-[10px] font-mono font-bold text-pink-400 uppercase tracking-wider">
                      RECEPTEUR CYBER RADIO FM
                    </span>
                  </div>
                  <span className="text-[9px] font-mono font-bold text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/30">
                    📶 {playerState.isScanningRadio ? 'RECHERCHE...' : '98% SIGNAL'}
                  </span>
                </div>

                {/* Big Frequency Dial Display */}
                <div className="flex items-center justify-between bg-black/60 p-2.5 rounded-lg border border-slate-800">
                  <div className="flex items-baseline space-x-1">
                    <span className="text-2xl font-extrabold font-mono text-pink-300 tracking-tight">
                      {playerState.currentFreqDisplay.toFixed(1)}
                    </span>
                    <span className="text-xs font-mono font-bold text-pink-500">MHz FM</span>
                  </div>

                  {/* Scan Button */}
                  <button
                    onClick={() => hoverboardAudioPlayer.scanRandomRadioStation()}
                    disabled={playerState.isScanningRadio}
                    className={`px-3 py-1.5 rounded-lg bg-gradient-to-r from-pink-500 to-purple-600 hover:from-pink-400 hover:to-purple-500 text-white font-bold text-[10px] shadow-lg border border-pink-400/40 transition-all flex items-center space-x-1.5 cursor-pointer transform active:scale-95 ${
                      playerState.isScanningRadio ? 'animate-pulse opacity-70 cursor-wait' : ''
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5 text-pink-200" />
                    <span>{playerState.isScanningRadio ? 'BALAYAGE...' : 'SCANNER FM'}</span>
                  </button>
                </div>

                {/* Frequency Dial Ruler */}
                <div className="mt-2.5 pt-1.5 border-t border-slate-800 flex items-center justify-between text-[8px] font-mono text-slate-500">
                  <span>88.0</span>
                  <div className="flex-1 mx-2 h-1 bg-slate-900 rounded relative overflow-hidden">
                    <div
                      className="absolute top-0 bottom-0 bg-gradient-to-r from-pink-500 to-purple-500 transition-all duration-300"
                      style={{
                        width: '8px',
                        left: `${Math.min(100, Math.max(0, ((playerState.currentFreqDisplay - 88) / 20) * 100))}%`,
                      }}
                    />
                  </div>
                  <span>108.0</span>
                </div>
              </div>

              {/* Scanned Stations List */}
              <div className="space-y-1.5">
                <span className="text-[10px] font-extrabold font-mono text-pink-300 uppercase tracking-wider flex items-center justify-between">
                  <span className="flex items-center space-x-1">
                    <Radio className="w-3 h-3 text-pink-400" />
                    <span>STATIONS CAPTÉES ({playerState.radioStations?.length || 0})</span>
                  </span>
                  <span className="text-[9px] text-slate-400 font-normal">Cliquer pour régler la station</span>
                </span>

                <div className="max-h-40 overflow-y-auto space-y-1 pr-1 custom-scrollbar text-[11px]">
                  {playerState.radioStations?.map((st, idx) => {
                    const isTuned = playerState.currentRadioIndex === idx && currentTrack?.isRadio;
                    return (
                      <div
                        key={st.id}
                        onClick={() => hoverboardAudioPlayer.tuneRadioStation(idx)}
                        className={`p-2 rounded-lg border transition-all cursor-pointer flex items-center justify-between ${
                          isTuned
                            ? 'bg-pink-500/20 text-pink-200 border-pink-500/40 shadow-[0_0_15px_rgba(236,72,153,0.2)]'
                            : 'bg-slate-900/60 hover:bg-slate-800/80 text-slate-300 border-slate-900/80'
                        }`}
                      >
                        <div className="flex items-center space-x-2.5 truncate">
                          <span
                            className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border text-slate-950"
                            style={{ backgroundColor: st.color }}
                          >
                            {st.frequency}
                          </span>
                          <div className="truncate">
                            <p className="font-bold font-mono text-xs truncate text-white">
                              {st.name}
                            </p>
                            <p className="text-[9px] text-slate-400 truncate">
                              Style: {st.genre} • Signal {st.signal}%
                            </p>
                          </div>
                        </div>

                        {isTuned && isPlaying && (
                          <div className="flex items-center space-x-1 text-pink-400 animate-pulse text-[10px] font-mono font-bold">
                            <span>EN DIRECT</span>
                            <span className="w-1.5 h-1.5 rounded-full bg-pink-400" />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
          
          {/* Track Banner (Compact row layout) */}
          <div className="p-3 bg-gradient-to-r from-slate-900 to-cyan-950/40 rounded-lg border border-cyan-500/20 flex items-center gap-3">
            <div className="relative flex-shrink-0">
              <div className={`w-12 h-12 rounded-full bg-gradient-to-tr from-cyan-500 via-purple-500 to-pink-500 p-0.5 flex items-center justify-center shadow-lg ${isPlaying ? 'animate-spin shadow-cyan-500/20' : ''}`} style={{ animationDuration: '8s' }}>
                <div className="w-full h-full bg-slate-950 rounded-full flex items-center justify-center">
                  <Disc className="w-6 h-6 text-cyan-400" />
                </div>
              </div>
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-center space-x-2">
                <span className="text-[8px] font-bold px-1.5 py-0.5 bg-cyan-500/20 text-cyan-300 rounded border border-cyan-500/30">
                  {currentTrack?.isCustom ? 'LOCAL MP3' : currentTrack?.synth ? 'SYNTH' : 'BANDE-SON'}
                </span>
                {currentTrack?.liked && (
                  <Heart className="w-3 h-3 text-red-500 fill-current animate-pulse" />
                )}
              </div>
              <h3 className="text-xs font-bold text-white truncate font-mono mt-0.5">
                {currentTrack ? currentTrack.title : 'Aucun morceau chargé'}
              </h3>
              <p className="text-[10px] text-slate-400 truncate">
                {currentTrack ? currentTrack.artist : 'Utilisez les options ci-dessous'}
              </p>
            </div>

            {/* Micro Equalizer Bar */}
            <div className="w-20 h-6 flex-shrink-0">
              <canvas ref={canvasRef} width={80} height={24} className="w-full h-full rounded bg-black/40 border border-slate-900" />
            </div>
          </div>

          {/* Scrub & Progress Bar */}
          <div className="space-y-1 bg-slate-900/40 p-2.5 rounded-lg border border-slate-900">
            <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
              <span>{formatTime(currentTime)}</span>
              <span>{formatTime(duration)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={duration || 100}
              value={currentTime || 0}
              onChange={(e) => hoverboardAudioPlayer.seek(Number(e.target.value))}
              className="w-full h-1 bg-slate-850 rounded appearance-none cursor-pointer accent-cyan-400"
            />
          </div>

          {/* Compact Button Bar */}
          <div className="flex items-center justify-between bg-slate-900/30 p-2 rounded-lg border border-slate-900">
            <div className="flex items-center space-x-1">
              {/* Loop */}
              <button
                onClick={() => {
                  const nextMode: LoopMode = loopMode === 'none' ? 'all' : loopMode === 'all' ? 'track' : 'none';
                  hoverboardAudioPlayer.setLoopMode(nextMode);
                }}
                className={`p-1.5 rounded-md border text-[9px] font-mono transition-all flex items-center space-x-0.5 cursor-pointer ${
                  loopMode !== 'none'
                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                    : 'bg-slate-900 text-slate-500 border-slate-800 hover:text-white'
                }`}
                title="Répéter"
              >
                <Repeat className="w-3.5 h-3.5" />
                {loopMode === 'track' && <span className="font-extrabold text-[8px]">1</span>}
              </button>

              {/* Shuffle */}
              <button
                onClick={() => hoverboardAudioPlayer.toggleShuffle()}
                className={`p-1.5 rounded-md border transition-all cursor-pointer ${
                  isShuffle
                    ? 'bg-purple-500/20 text-purple-300 border-purple-500/40'
                    : 'bg-slate-900 text-slate-500 border-slate-800 hover:text-white'
                }`}
                title="Aléatoire"
              >
                <Shuffle className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Playback controls */}
            <div className="flex items-center space-x-1.5">
              <button
                onClick={() => hoverboardAudioPlayer.previous()}
                className="p-1.5 rounded-md bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 transition-all cursor-pointer"
              >
                <SkipBack className="w-3.5 h-3.5" />
              </button>

              <button
                onClick={() => hoverboardAudioPlayer.togglePlay()}
                className="p-2 rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-bold transition-all cursor-pointer transform hover:scale-105 active:scale-95"
              >
                {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
              </button>

              <button
                onClick={() => hoverboardAudioPlayer.next()}
                className="p-1.5 rounded-md bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 transition-all cursor-pointer"
              >
                <SkipForward className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Volume */}
            <div className="flex items-center space-x-1">
              <button
                onClick={() => hoverboardAudioPlayer.toggleMute()}
                className="p-1 text-slate-400 hover:text-cyan-300 cursor-pointer"
              >
                {isMuted || volume === 0 ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={isMuted ? 0 : volume}
                onChange={(e) => hoverboardAudioPlayer.setVolume(Number(e.target.value))}
                className="w-12 h-1 bg-slate-800 rounded appearance-none cursor-pointer accent-cyan-400"
              />
            </div>
          </div>

          {/* Action Row: MP3 Import & Infinite Generative Synth */}
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              onClick={() => fileInputRef.current?.click()}
              className="px-2.5 py-1.5 bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-500 hover:to-pink-500 text-white font-bold text-[10px] rounded-lg shadow border border-purple-400/30 transition-all flex items-center justify-center space-x-1 cursor-pointer"
            >
              <Upload className="w-3 h-3" />
              <span>IMPORTER MP3</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              multiple
              onChange={handleFileUpload}
              className="hidden"
            />

            <button
              onClick={generateInfiniteSynth}
              className="px-2.5 py-1.5 bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-bold text-[10px] rounded-lg shadow border border-cyan-400/30 transition-all flex items-center justify-center space-x-1 cursor-pointer"
              title="Ajoute une nouvelle musique de synthétiseur unique à l'infini !"
            >
              <Sparkles className="w-3 h-3 text-cyan-200" />
              <span>SYNTHÉ INFINI</span>
            </button>
          </div>

          {/* Track List */}
          <div className="space-y-1.5">
            <span className="text-[10px] font-extrabold font-mono text-cyan-300 uppercase tracking-wider flex items-center space-x-1">
              <Music className="w-3 h-3 text-cyan-400" />
              <span>LISTE DE MORCEAUX ({playlist.length})</span>
            </span>

            <div className="max-h-36 overflow-y-auto space-y-1 pr-1 custom-scrollbar text-[11px]">
              {playlist.length === 0 ? (
                <div className="p-4 text-center text-slate-500 italic bg-slate-900/40 rounded-lg border border-slate-900">
                  Aucune musique.
                </div>
              ) : (
                playlist.map((track, idx) => {
                  const isCurrent = idx === currentTrackIndex;
                  return (
                    <div
                      key={track.id}
                      onClick={() => hoverboardAudioPlayer.play(idx)}
                      className={`flex items-center justify-between p-1.5 rounded-lg border transition-all cursor-pointer ${
                        isCurrent
                          ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                          : 'bg-slate-900/60 hover:bg-slate-800/80 text-slate-300 border-slate-900/80'
                      }`}
                    >
                      <div className="flex items-center space-x-2 truncate mr-2">
                        <span className="text-[9px] font-mono font-bold text-slate-500 w-4 text-right">
                          {isCurrent && isPlaying ? '▶' : idx + 1}
                        </span>
                        <div className="truncate">
                          <p className={`font-bold font-mono truncate ${isCurrent ? 'text-cyan-200' : 'text-slate-200'}`}>
                            {track.title}
                          </p>
                          <p className="text-[9px] text-slate-400 truncate">
                            {track.artist}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center space-x-1 flex-shrink-0">
                        {/* Like/Heart Button */}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleLike(track.id);
                          }}
                          className={`p-1 rounded hover:bg-slate-800 transition-all cursor-pointer`}
                          title={track.liked ? "Ne plus aimer (permet la suppression)" : "Aimer la musique (bloque la suppression)"}
                        >
                          <Heart className={`w-3 h-3 ${track.liked ? 'text-red-500 fill-current' : 'text-slate-500 hover:text-slate-300'}`} />
                        </button>

                        {/* Delete Button (disabled/hidden if liked) */}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!track.liked) handleDelete(track.id);
                          }}
                          disabled={track.liked}
                          className={`p-1 rounded transition-all cursor-pointer ${
                            track.liked 
                              ? 'text-slate-700 cursor-not-allowed opacity-30' 
                              : 'text-slate-500 hover:text-red-400 hover:bg-red-500/10'
                          }`}
                          title={track.liked ? "Musique aimée : suppression bloquée !" : "Supprimer du lecteur"}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

        </div>
      </div>
    </div>
  );
};
