// Voice Recognition & Microphone Stream Manager for TENZA Hover 3D Tutorial
// Supports SpeechRecognition / webkitSpeechRecognition and Web Audio API Analyser

export type VoiceAction = 'NEXT' | 'PREVIOUS' | 'SKIP' | 'UNKNOWN';

export interface VoiceCommandEvent {
  action: VoiceAction;
  transcript: string;
  confidence: number;
  keywordMatched: string;
}

export interface VoiceCommanderStatus {
  isSupported: boolean;
  isListening: boolean;
  hasPermission: boolean | null; // null = unprompted, true = granted, false = denied
  audioLevel: number; // 0 to 100
  lastTranscript: string;
  lastAction: VoiceAction | null;
  errorMessage: string | null;
}

// Check if SpeechRecognition is available in window
export function isSpeechRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window;
}

// Keyword dictionaries per language with phonetic tolerance
const VOICE_KEYWORDS: Record<string, { next: string[]; prev: string[]; skip: string[] }> = {
  fr: {
    next: [
      'suivant', 'suivante', 'suivants', 'suivantes', 'suivre', 'suite', 'next', 'continuer', 
      'continue', 'avance', 'avancer', 'd\'accord', 'ok', 'okay', 'oui', 'suivant s\'il vous plaît', 
      'passe', 'passer', 'après', 'allez', 'go', 'suiv'
    ],
    prev: [
      'précédent', 'précédente', 'précédents', 'retour', 'reculer', 'recule', 'back', 
      'previous', 'en arrière', 'avant', 'prec'
    ],
    skip: [
      'passer', 'passer le tutoriel', 'passer tutoriel', 'skip', 'terminer', 'quitter', 
      'fermer', 'fin', 'jouer', 'commencer', 'c\'est bon'
    ],
  },
  en: {
    next: ['next', 'continue', 'forward', 'proceed', 'go', 'ok', 'okay', 'yes', 'suivant', 'next please', 'ahead'],
    prev: ['previous', 'back', 'go back', 'return', 'prev', 'précédent'],
    skip: ['skip', 'skip tutorial', 'finish', 'close', 'quit', 'done', 'play', 'start'],
  },
  es: {
    next: ['siguiente', 'continuar', 'avanzar', 'adelante', 'next', 'ok', 'sí', 'vamos'],
    prev: ['anterior', 'atrás', 'volver', 'retroceder', 'back'],
    skip: ['saltar', 'omitir', 'terminar', 'cerrar', 'skip', 'jugar'],
  },
  de: {
    next: ['weiter', 'nächste', 'vorwärts', 'fortfahren', 'next', 'ok', 'ja'],
    prev: ['zurück', 'vorherige', 'rückwärts', 'back'],
    skip: ['überspringen', 'beenden', 'schließen', 'skip', 'spielen'],
  },
  ja: {
    next: ['次へ', 'つぎ', '進む', '次', 'ネクスト', 'next', 'ok', 'はい'],
    prev: ['前へ', 'まえ', '戻る', '前', 'バック', 'back'],
    skip: ['スキップ', '終了', '閉じる', 'パス', 'skip', 'プレイ'],
  },
};

export class TutorialVoiceCommander {
  private recognition: any = null;
  private mediaStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private animFrameId: number | null = null;
  private shouldBeListening = false;
  private langCode = 'fr-FR';
  private langKey = 'fr';
  private lastTriggerTime = 0;
  private cooldownMs = 800; // fast responsive cooldown
  private restartTimeout: any = null;

  private onCommandCallback?: (event: VoiceCommandEvent) => void;
  private onStatusChangeCallback?: (status: VoiceCommanderStatus) => void;
  private onAudioLevelCallback?: (level: number) => void;

  private currentStatus: VoiceCommanderStatus = {
    isSupported: isSpeechRecognitionSupported(),
    isListening: false,
    hasPermission: null,
    audioLevel: 0,
    lastTranscript: '',
    lastAction: null,
    errorMessage: null,
  };

  constructor(lang: string = 'fr') {
    this.setLanguage(lang);
  }

  public setLanguage(lang: string) {
    this.langKey = lang.toLowerCase() in VOICE_KEYWORDS ? lang.toLowerCase() : 'fr';
    const langMap: Record<string, string> = {
      fr: 'fr-FR',
      en: 'en-US',
      es: 'es-ES',
      de: 'de-DE',
      ja: 'ja-JP',
    };
    this.langCode = langMap[this.langKey] || 'fr-FR';

    if (this.recognition) {
      this.recognition.lang = this.langCode;
    }
  }

  public onCommand(cb: (event: VoiceCommandEvent) => void) {
    this.onCommandCallback = cb;
  }

  public onStatusChange(cb: (status: VoiceCommanderStatus) => void) {
    this.onStatusChangeCallback = cb;
  }

  public onAudioLevel(cb: (level: number) => void) {
    this.onAudioLevelCallback = cb;
  }

  private updateStatus(partial: Partial<VoiceCommanderStatus>) {
    this.currentStatus = { ...this.currentStatus, ...partial };
    if (this.onStatusChangeCallback) {
      this.onStatusChangeCallback(this.currentStatus);
    }
  }

  // Parse speech transcript to matching command
  public parseTranscript(rawText: string): VoiceCommandEvent | null {
    const text = rawText.toLowerCase().trim().replace(/[.,\/#!$%\^&\*;:{}=\-_`~()]/g, "");
    if (!text) return null;

    const keywords = VOICE_KEYWORDS[this.langKey] || VOICE_KEYWORDS.fr;
    const universalKeywords = {
      next: Array.from(new Set([...keywords.next, ...VOICE_KEYWORDS.fr.next, ...VOICE_KEYWORDS.en.next])),
      prev: Array.from(new Set([...keywords.prev, ...VOICE_KEYWORDS.fr.prev, ...VOICE_KEYWORDS.en.prev])),
      skip: Array.from(new Set([...keywords.skip, ...VOICE_KEYWORDS.fr.skip, ...VOICE_KEYWORDS.en.skip])),
    };

    // Check for Skip command first
    for (const kw of universalKeywords.skip) {
      if (text.includes(kw)) {
        return { action: 'SKIP', transcript: rawText, confidence: 1.0, keywordMatched: kw };
      }
    }

    // Check for Next command ('suivant', 'next', etc.)
    for (const kw of universalKeywords.next) {
      if (text.includes(kw)) {
        return { action: 'NEXT', transcript: rawText, confidence: 1.0, keywordMatched: kw };
      }
    }

    // Check for Previous command ('précédent', 'retour', etc.)
    for (const kw of universalKeywords.prev) {
      if (text.includes(kw)) {
        return { action: 'PREVIOUS', transcript: rawText, confidence: 1.0, keywordMatched: kw };
      }
    }

    // Fuzzy check for partial match (e.g. "suiv", "suivante")
    if (text.includes('sui') || text.includes('nxt') || text.includes('avan')) {
      return { action: 'NEXT', transcript: rawText, confidence: 0.85, keywordMatched: 'suivant' };
    }

    return { action: 'UNKNOWN', transcript: rawText, confidence: 0.5, keywordMatched: '' };
  }

  // Manually trigger a simulated or UI command
  public triggerManualAction(action: VoiceAction, transcript: string = '') {
    const now = Date.now();
    if (now - this.lastTriggerTime >= this.cooldownMs) {
      this.lastTriggerTime = now;
      this.updateStatus({ lastTranscript: transcript || action, lastAction: action });
      if (this.onCommandCallback) {
        this.onCommandCallback({
          action,
          transcript: transcript || action,
          confidence: 1.0,
          keywordMatched: action.toLowerCase(),
        });
      }
    }
  }

  // Start speech recognition & microphone audio analyser
  public async start(): Promise<boolean> {
    this.shouldBeListening = true;

    try {
      this.updateStatus({ errorMessage: null });

      // Request microphone access for audio level metering
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        try {
          if (!this.mediaStream) {
            this.mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
            this.updateStatus({ hasPermission: true });
            this.setupAudioAnalyser(this.mediaStream);
          }
        } catch (permErr: any) {
          console.warn('[VoiceCommander] Mic getUserMedia warning:', permErr);
          this.updateStatus({
            hasPermission: false,
            errorMessage: 'Microphone non autorisé. Cliquez sur "Autoriser" pour parler.',
          });
        }
      }

      // Initialize SpeechRecognition
      const SpeechRecognitionConstructor =
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

      if (!SpeechRecognitionConstructor) {
        this.updateStatus({
          isSupported: false,
          errorMessage: 'Reconnaissance vocale non disponible sur ce navigateur. Utilisez les boutons classiques.',
        });
        return false;
      }

      if (!this.recognition) {
        this.recognition = new SpeechRecognitionConstructor();
        this.recognition.continuous = true;
        this.recognition.interimResults = true;
        this.recognition.maxAlternatives = 5;
        this.recognition.lang = this.langCode;

        this.recognition.onstart = () => {
          this.updateStatus({ isListening: true, errorMessage: null });
        };

        this.recognition.onresult = (event: any) => {
          let interimTranscript = '';
          let finalTranscript = '';

          for (let i = event.resultIndex; i < event.results.length; ++i) {
            const res = event.results[i];
            const transcriptPiece = res[0].transcript;
            if (res.isFinal) {
              finalTranscript += ' ' + transcriptPiece;
            } else {
              interimTranscript += ' ' + transcriptPiece;
            }
          }

          const effectiveText = (finalTranscript || interimTranscript).trim();
          if (!effectiveText) return;

          this.updateStatus({ lastTranscript: effectiveText });

          const command = this.parseTranscript(effectiveText);
          if (command && command.action !== 'UNKNOWN') {
            const now = Date.now();
            if (now - this.lastTriggerTime >= this.cooldownMs) {
              this.lastTriggerTime = now;
              this.updateStatus({ lastAction: command.action });

              if (this.onCommandCallback) {
                this.onCommandCallback(command);
              }
            }
          }
        };

        this.recognition.onerror = (event: any) => {
          console.warn('[VoiceCommander] SpeechRecognition notice:', event.error);
          if (event.error === 'not-allowed') {
            this.updateStatus({
              hasPermission: false,
              errorMessage: 'Accès microphone refusé.',
            });
            this.shouldBeListening = false;
          } else if (event.error === 'no-speech') {
            // Normal silence in speech recognition
          } else if (event.error === 'network') {
            this.updateStatus({
              errorMessage: 'Réseau vocal indisponible. Vous pouvez cliquer sur les boutons.',
            });
          }
        };

        this.recognition.onend = () => {
          if (this.shouldBeListening) {
            clearTimeout(this.restartTimeout);
            this.restartTimeout = setTimeout(() => {
              if (this.shouldBeListening && this.recognition) {
                try {
                  this.recognition.start();
                } catch {
                  // Ignore double start collisions
                }
              }
            }, 300);
          } else {
            this.updateStatus({ isListening: false });
          }
        };
      }

      try {
        this.recognition.start();
      } catch (startErr) {
        // Recognition might already be running
      }

      this.updateStatus({ isListening: true });
      return true;
    } catch (err: any) {
      console.error('[VoiceCommander] Failed to start:', err);
      this.updateStatus({
        isListening: false,
        errorMessage: err.message || 'Impossible de démarrer le microphone',
      });
      return false;
    }
  }

  // Setup Web Audio Analyser for live decibel volume gauge
  private setupAudioAnalyser(stream: MediaStream) {
    try {
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        this.audioCtx.resume();
      }
      if (!this.audioCtx) {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        this.audioCtx = new AudioCtx();
        const source = this.audioCtx.createMediaStreamSource(stream);
        this.analyser = this.audioCtx.createAnalyser();
        this.analyser.fftSize = 128;
        this.analyser.smoothingTimeConstant = 0.4;
        source.connect(this.analyser);
      }

      const bufferLength = this.analyser!.frequencyBinCount;
      const dataArray = new Uint8Array(bufferLength);

      const updateLevel = () => {
        if (!this.analyser || !this.shouldBeListening) {
          if (this.onAudioLevelCallback) this.onAudioLevelCallback(0);
          return;
        }

        this.analyser.getByteFrequencyData(dataArray);
        let sum = 0;
        for (let i = 0; i < bufferLength; i++) {
          sum += dataArray[i];
        }
        const avg = sum / bufferLength;
        const normalized = Math.min(100, Math.round((avg / 110) * 100));

        this.updateStatus({ audioLevel: normalized });
        if (this.onAudioLevelCallback) {
          this.onAudioLevelCallback(normalized);
        }

        this.animFrameId = requestAnimationFrame(updateLevel);
      };

      this.animFrameId = requestAnimationFrame(updateLevel);
    } catch (err) {
      console.warn('[VoiceCommander] Audio analyser setup warning:', err);
    }
  }

  // Stop listening and release microphone hardware
  public stop() {
    this.shouldBeListening = false;
    clearTimeout(this.restartTimeout);

    if (this.animFrameId) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }

    if (this.recognition) {
      try {
        this.recognition.onend = null;
        this.recognition.onerror = null;
        this.recognition.onresult = null;
        this.recognition.stop();
      } catch {
        // Ignore
      }
      this.recognition = null;
    }

    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((track) => track.stop());
      this.mediaStream = null;
    }

    if (this.audioCtx) {
      try {
        this.audioCtx.close();
      } catch {
        // Ignore
      }
      this.audioCtx = null;
      this.analyser = null;
    }

    this.updateStatus({ isListening: false, audioLevel: 0 });
  }

  public getStatus(): VoiceCommanderStatus {
    return this.currentStatus;
  }
}
