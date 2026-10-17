import type { TagKind } from '../app/types.js';
import { NETWORK_VOICE_ERRORS, isFrench, pickFrenchVoice, pickLocalFallback, pickNaturalFrenchFemale } from './voiceSelection.js';
import { BROWSER_FIRST_AUDIO_TIMEOUT_MS } from './voiceChain.js';

export interface BrowserSpeechSegment {
  text: string;
  tags: { kind: TagKind; value: string; offset: number }[];
}

export interface BrowserSpeechDebugInfo {
  engine: string;
  /** §2C.25 — voix utilisée pour la dernière phrase (null = voix par défaut du navigateur). */
  voice?: string | null;
  lipSyncLevel: 'B-speech';
  boundaryEvents: number;
  boundarySupported: boolean;
  estimatedDurationMs: number;
}

export type MouthViseme = 'aa' | 'ee' | 'ih' | 'oh' | 'ou';
export type MouthActivityCallback = (intensity: number, viseme: MouthViseme) => void;

/**
 * §2C.22 — clé du choix MANUEL uniquement (menu « Voix »). L'ancienne clé
 * (`vrm-chat-browser-voice`) stockait aussi la voix choisie automatiquement :
 * elle n'est plus lue, pour qu'une voix automatique ne passe pas pour un choix.
 */
const VOICE_STORAGE_KEY = 'vrm-chat-browser-voice-v2';
/** Au-delà, une voix en ligne sans début de lecture est abandonnée (repli local). */
const ONLINE_VOICE_START_TIMEOUT_MS = BROWSER_FIRST_AUDIO_TIMEOUT_MS;

export class BrowserSpeech {
  private boundaryWarned = false;
  private currentReject: ((reason?: unknown) => void) | null = null;
  private currentAbortCleanup: (() => void) | null = null;
  private activityTimer: number | null = null;
  /** Choix manuel (menu « Voix ») ; null = sélection automatique. */
  private selectedVoice: SpeechSynthesisVoice | null = null;
  private boundaryEvents = 0;
  /** §2C.25 — nom de la voix utilisée pour la dernière phrase (diagnostic). */
  private lastVoiceName: string | null = null;
  private boundarySupported = true;
  private estimatedDurationMs = 0;
  private readonly mouthActivity?: MouthActivityCallback;
  private currentViseme: MouthViseme = 'aa';

  constructor(mouthActivity?: MouthActivityCallback) {
    this.mouthActivity = mouthActivity;
    this.selectedVoice = this.readStoredVoice();
  }

  /**
   * §2C.24 — `policy` : 'natural' choisit une voix Edge Natural française féminine si elle
   * existe (niveau 3 de la chaîne), sinon la sélection locale d'avant. Un choix manuel passe avant.
   */
  async speak(segment: BrowserSpeechSegment, signal: AbortSignal, policy: 'natural' | 'local' = 'local'): Promise<void> {
    const text = segment.text.trim();
    if (!text) return;
    if (signal.aborted) throw this.abortError();

    const synthesis = window.speechSynthesis;
    if (!synthesis) throw new Error('speechSynthesis indisponible');

    const voices = await this.waitForVoices();
    const natural = policy === 'natural' ? pickNaturalFrenchFemale(voices) : null;
    const voice = this.selectedVoice ?? natural ?? this.selectVoice(voices);
    this.estimatedDurationMs = this.estimateDuration(text);
    try {
      await this.speakWithVoice(text, voice, signal);
    } catch (error) {
      // §2C.22 — voix en ligne en échec (réseau, pas de démarrage) : repli une fois vers une voix locale.
      const code = (error as { code?: string }).code ?? '';
      if (voice && !voice.localService && NETWORK_VOICE_ERRORS.has(code) && !signal.aborted) {
        const local = pickLocalFallback(voices);
        if (local && local !== voice) {
          console.warn(`[lipsync] voix en ligne indisponible (${code}), repli sur ${local.name}`);
          await this.speakWithVoice(text, local, signal);
          return;
        }
      }
      throw error;
    }
  }

  private speakWithVoice(text: string, voice: SpeechSynthesisVoice | null, signal: AbortSignal): Promise<void> {
    const synthesis = window.speechSynthesis;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'fr-FR';
    utterance.rate = 1.0;
    utterance.pitch = 1.05;
    utterance.voice = voice;
    this.lastVoiceName = voice?.name ?? null;
    this.boundaryEvents = 0;

    return new Promise<void>((resolve, reject) => {
      let settled = false;
      let startTimer: number | null = null;
      const clearStartTimer = () => {
        if (startTimer !== null) window.clearTimeout(startTimer);
        startTimer = null;
      };
      const finish = (callback: () => void) => {
        if (settled) return;
        settled = true;
        clearStartTimer();
        this.stopActivity();
        this.currentReject = null;
        this.currentAbortCleanup?.();
        this.currentAbortCleanup = null;
        callback();
      };
      const failWith = (code: string, message: string) => {
        finish(() => reject(Object.assign(new Error(message), { code })));
      };

      // Voix en ligne : si aucun démarrage n'arrive, on coupe et on laisse le repli agir.
      if (voice && !voice.localService) {
        startTimer = window.setTimeout(() => {
          startTimer = null;
          if (settled) return;
          synthesis.cancel();
          failWith('timeout', 'speechSynthesis: voix en ligne sans démarrage');
        }, ONLINE_VOICE_START_TIMEOUT_MS);
      }

      utterance.onstart = () => {
        clearStartTimer();
        this.currentViseme = this.visemeForText(text);
        this.startActivity();
      };
      utterance.onboundary = (event) => {
        this.boundaryEvents++;
        this.boundarySupported = true;
        this.currentViseme = this.visemeForText(text.slice(event.charIndex));
        this.estimatedDurationMs = Math.max(
          this.estimatedDurationMs,
          performance.now() + this.estimateDuration(text.slice(event.charIndex))
        );
      };
      utterance.onend = () => {
        if (this.boundaryEvents === 0) {
          this.boundarySupported = false;
          // Un seul avertissement par instance (l'app n'en crée qu'une par
          // session ; la voix reste estimée ensuite).
          if (!this.boundaryWarned) {
            this.boundaryWarned = true;
            console.warn('[lipsync] voix navigateur sans boundary events : visèmes estimés sur la phrase (niveau B)');
          }
        }
        finish(resolve);
      };
      utterance.onerror = (event) => {
        failWith(String(event.error), `speechSynthesis: ${event.error}`);
      };

      const abort = () => {
        this.cancelCurrent();
        finish(() => reject(this.abortError()));
      };
      signal.addEventListener('abort', abort, { once: true });
      this.currentAbortCleanup = () => signal.removeEventListener('abort', abort);
      this.currentReject = (reason) => finish(() => reject(reason));
      synthesis.speak(utterance);
    });
  }

  interrupt(): void {
    this.cancelCurrent();
  }

  clear(): void {
    this.cancelCurrent();
  }

  getVoices(): SpeechSynthesisVoice[] {
    return window.speechSynthesis?.getVoices() ?? [];
  }

  setVoice(voiceName: string): void {
    if (!voiceName) {
      this.selectedVoice = null;
      try { localStorage.removeItem(VOICE_STORAGE_KEY); } catch { /* stockage indisponible : choix non mémorisé */ }
      return;
    }
    const voice = this.getVoices().find((candidate) => candidate.name === voiceName) ?? null;
    this.selectedVoice = voice;
    try { if (voice) localStorage.setItem(VOICE_STORAGE_KEY, voice.name); } catch { /* idem */ }
  }

  getSelectedVoice(): SpeechSynthesisVoice | null {
    return this.selectedVoice;
  }

  getDebugInfo(): BrowserSpeechDebugInfo {
    // §2C.25 — voix réellement utilisée pour la dernière phrase (et non seulement le choix manuel).
    const voice = this.lastVoiceName ?? this.selectedVoice?.name ?? null;
    return {
      engine: `browser:${voice ?? 'default'}`,
      voice,
      lipSyncLevel: 'B-speech',
      boundaryEvents: this.boundaryEvents,
      boundarySupported: this.boundarySupported,
      estimatedDurationMs: this.estimatedDurationMs
    };
  }

  private async waitForVoices(): Promise<SpeechSynthesisVoice[]> {
    const synthesis = window.speechSynthesis;
    const voices = synthesis.getVoices();
    if (voices.length > 0) return voices;

    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        synthesis.removeEventListener('voiceschanged', finish);
        resolve(synthesis.getVoices());
      };
      synthesis.addEventListener('voiceschanged', finish, { once: true });
      window.setTimeout(finish, 2000);
    });
  }

  /**
   * §2C.22 — voix automatique (non mémorisée) : meilleure voix française
   * (voiceSelection.ts), sinon la première voix disponible (comportement d'avant).
   */
  private selectVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
    const preferred = pickFrenchVoice(voices) ?? voices[0] ?? null;
    if (!preferred || !isFrench(preferred)) {
      console.warn('[lipsync] aucune voix française, voix par défaut utilisée');
    }
    return preferred;
  }

  /** Choix manuel mémorisé (lecture protégée : stockage indisponible = pas de choix). */
  private readStoredVoice(): SpeechSynthesisVoice | null {
    try {
      const name = localStorage.getItem(VOICE_STORAGE_KEY);
      if (!name) return null;
      return this.getVoices().find((voice) => voice.name === name) ?? null;
    } catch {
      return null;
    }
  }

  private estimateDuration(text: string): number {
    const pauses = (text.match(/[,.!?;:]/g)?.length ?? 0) * 180;
    return text.length * 62 + pauses;
  }

  private startActivity(): void {
    if (!this.mouthActivity) return;
    const startedAt = performance.now();
    this.stopActivity();
    this.activityTimer = window.setInterval(() => {
      const elapsed = (performance.now() - startedAt) / 1000;
      const intensity = 0.22 + 0.12 * Math.sin(elapsed * 8) + (Math.random() - 0.5) * 0.03;
      this.mouthActivity?.(Math.max(0, Math.min(1, intensity)), this.currentViseme);
    }, 50);
  }

  private stopActivity(): void {
    if (this.activityTimer !== null) {
      window.clearInterval(this.activityTimer);
      this.activityTimer = null;
    }
    this.mouthActivity?.(0, this.currentViseme);
  }

  private visemeForText(text: string): MouthViseme {
    const first = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')[0] ?? 'a';
    if (/[e]/.test(first)) return 'ee';
    if (/[iy]/.test(first)) return 'ih';
    if (/[o]/.test(first)) return 'oh';
    if (/[u]/.test(first)) return 'ou';
    return 'aa';
  }

  private cancelCurrent(): void {
    this.currentReject?.(this.abortError());
    this.currentReject = null;
    window.speechSynthesis?.cancel();
    this.stopActivity();
  }

  private abortError(): DOMException {
    return new DOMException('Speech interrompue', 'AbortError');
  }
}
