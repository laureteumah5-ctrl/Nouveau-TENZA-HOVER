// Voice commands of the tutorial ("suivant / précédent / passer", in the game
// language): the browser's speech recognition (SpeechRecognition /
// webkitSpeechRecognition), started from the click on the microphone button.
// Each spoken command acts once (the same words are heard again and again
// while the browser refines them); what was heard and why the microphone
// cannot listen (refused, blocked by the page, no microphone, no network,
// browser without speech recognition) are reported to the tutorial.

export type VoiceAction = 'NEXT' | 'PREVIOUS' | 'SKIP' | 'UNKNOWN';

export interface VoiceCommandEvent {
  action: VoiceAction;
  transcript: string;
  confidence: number;
  keywordMatched: string;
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

/** Where the microphone stands, for the tutorial to show. */
export type VoiceState = 'off' | 'starting' | 'listening' | 'stuck' | 'denied' | 'blocked' | 'nomic' | 'network' | 'unsupported';

interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort?(): void;
}
export type RecognitionCtor = new () => RecognitionLike;

function browserRecognition(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const LANG_CODES: Record<string, string> = { fr: 'fr-FR', en: 'en-US', es: 'es-ES', de: 'de-DE', ja: 'ja-JP' };

export class TutorialVoiceCommander {
  private rec: RecognitionLike | null = null;
  private wanted = false;
  private langKey = 'fr';
  private lastFire = 0;
  private handled = new Set<number>();
  private restarts: number[] = [];
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private startTimer: ReturnType<typeof setTimeout> | null = null;
  private commandFn?: (event: VoiceCommandEvent) => void;
  private stateFn?: (state: VoiceState, heard: string) => void;
  private state: VoiceState = 'off';
  private heard = '';

  constructor(lang = 'fr', private Ctor: RecognitionCtor | null = browserRecognition()) {
    this.setLanguage(lang);
  }

  setLanguage(lang: string) {
    this.langKey = lang.toLowerCase() in VOICE_KEYWORDS ? lang.toLowerCase() : 'fr';
    if (this.rec) this.rec.lang = LANG_CODES[this.langKey];
  }

  onCommand(cb: (event: VoiceCommandEvent) => void) {
    this.commandFn = cb;
  }

  onState(cb: (state: VoiceState, heard: string) => void) {
    this.stateFn = cb;
  }

  private setState(state: VoiceState, heard = this.heard) {
    this.state = state;
    this.heard = heard;
    this.stateFn?.(state, heard);
  }

  get listening() {
    return this.state === 'listening';
  }

  /** Words of a phrase (latin scripts); Japanese is matched inside the text. */
  parseTranscript(rawText: string): VoiceCommandEvent | null {
    const text = rawText.toLowerCase().normalize('NFC').replace(/[.,/#!$%^&*;:{}=\-_`~()?¿¡«»"]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!text) return null;
    const own = VOICE_KEYWORDS[this.langKey] || VOICE_KEYWORDS.fr;
    const merge = (k: 'next' | 'prev' | 'skip') => Array.from(new Set([...own[k], ...VOICE_KEYWORDS.fr[k], ...VOICE_KEYWORDS.en[k]]));
    const padded = ` ${text} `;
    const has = (kw: string) => (/^[\x00-\u024f\s']+$/.test(kw) ? padded.includes(` ${kw} `) : text.includes(kw));
    const tries: [VoiceAction, string[]][] = [['SKIP', merge('skip')], ['PREVIOUS', merge('prev')], ['NEXT', merge('next')]];
    for (const [action, words] of tries) {
      // Longest first: "passer le tutoriel" before "passe"
      for (const kw of [...words].sort((a, b) => b.length - a.length)) {
        if (has(kw)) return { action, transcript: rawText, confidence: 1, keywordMatched: kw };
      }
    }
    return { action: 'UNKNOWN', transcript: rawText, confidence: 0.5, keywordMatched: '' };
  }

  private fire(cmd: VoiceCommandEvent) {
    const now = Date.now();
    if (now - this.lastFire < 700) return;
    this.lastFire = now;
    this.commandFn?.(cmd);
  }

  /** Must be called from the click (the browser then asks for the microphone). */
  start(): boolean {
    if (!this.Ctor) {
      this.setState('unsupported');
      return false;
    }
    this.wanted = true;
    this.restarts = [];
    // Until the browser says it listens (it may first ask for the microphone)
    this.setState('starting', '');
    if (this.startTimer) clearTimeout(this.startTimer);
    this.startTimer = setTimeout(() => {
      if (this.state === 'starting') this.setState('stuck');
    }, 12000);
    this.open();
    return true;
  }

  private open() {
    const rec = new this.Ctor!();
    this.rec = rec;
    rec.lang = LANG_CODES[this.langKey];
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 3;
    rec.onstart = () => {
      this.handled.clear();
      this.setState('listening');
    };
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const alts = e.results[i];
        const said = (alts[0]?.transcript ?? '').trim();
        if (said) this.heard = said;
        if (this.handled.has(i)) continue;
        for (let j = 0; j < alts.length; j++) {
          const cmd = this.parseTranscript(alts[j]?.transcript ?? '');
          if (cmd && cmd.action !== 'UNKNOWN') {
            this.handled.add(i);
            this.fire(cmd);
            break;
          }
        }
      }
      this.setState('listening');
    };
    rec.onerror = (e) => {
      const err = e.error;
      if (err === 'no-speech' || err === 'aborted') return;
      const inFrame = typeof window !== 'undefined' && window.top !== window;
      const state: VoiceState =
        err === 'not-allowed' || err === 'service-not-allowed' ? (inFrame ? 'blocked' : 'denied')
          : err === 'audio-capture' ? 'nomic'
            : err === 'network' ? 'network'
              : 'unsupported';
      this.wanted = false;
      this.setState(state);
    };
    rec.onend = () => {
      if (this.rec !== rec) return;
      if (!this.wanted) {
        if (this.state === 'listening') this.setState('off');
        return;
      }
      // The browser ends a session now and then: listen again (not in a loop)
      const now = Date.now();
      this.restarts = this.restarts.filter((t) => now - t < 10000).concat(now);
      if (this.restarts.length > 5) {
        this.wanted = false;
        this.setState('network');
        return;
      }
      this.restartTimer = setTimeout(() => {
        if (!this.wanted || this.rec !== rec) return;
        try {
          rec.start();
        } catch {
          // already started
        }
      }, 250);
    };
    try {
      rec.start();
    } catch {
      this.wanted = false;
      this.setState('unsupported');
    }
  }

  stop() {
    this.wanted = false;
    if (this.restartTimer) clearTimeout(this.restartTimer);
    if (this.startTimer) clearTimeout(this.startTimer);
    const rec = this.rec;
    this.rec = null;
    if (rec) {
      rec.onstart = rec.onresult = rec.onerror = rec.onend = null;
      try {
        rec.stop();
      } catch {
        // not started
      }
    }
    this.setState('off', '');
  }
}
