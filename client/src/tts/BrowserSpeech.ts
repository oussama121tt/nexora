import type { TagKind } from '../app/types.js';

export interface BrowserSpeechSegment {
  text: string;
  tags: { kind: TagKind; value: string; offset: number }[];
}

export interface BrowserSpeechDebugInfo {
  engine: string;
  lipSyncLevel: 'B-speech';
  boundaryEvents: number;
  boundarySupported: boolean;
  estimatedDurationMs: number;
}

export type MouthViseme = 'aa' | 'ee' | 'ih' | 'oh' | 'ou';
export type MouthActivityCallback = (intensity: number, viseme: MouthViseme) => void;

const VOICE_STORAGE_KEY = 'vrm-chat-browser-voice';

export class BrowserSpeech {
  private boundaryWarned = false;
  private currentReject: ((reason?: unknown) => void) | null = null;
  private currentAbortCleanup: (() => void) | null = null;
  private activityTimer: number | null = null;
  private selectedVoice: SpeechSynthesisVoice | null = null;
  private boundaryEvents = 0;
  private boundarySupported = true;
  private estimatedDurationMs = 0;
  private readonly mouthActivity?: MouthActivityCallback;
  private currentViseme: MouthViseme = 'aa';

  constructor(mouthActivity?: MouthActivityCallback) {
    this.mouthActivity = mouthActivity;
    this.selectedVoice = this.readStoredVoice();
  }

  async speak(segment: BrowserSpeechSegment, signal: AbortSignal): Promise<void> {
    const text = segment.text.trim();
    if (!text) return;
    if (signal.aborted) throw this.abortError();

    const synthesis = window.speechSynthesis;
    if (!synthesis) throw new Error('speechSynthesis indisponible');

    const voices = await this.waitForVoices();
    const voice = this.selectedVoice ?? this.selectVoice(voices);
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'fr-FR';
    utterance.rate = 1.0;
    utterance.pitch = 1.05;
    utterance.voice = voice;
    this.boundaryEvents = 0;
    this.estimatedDurationMs = this.estimateDuration(text);

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = (callback: () => void) => {
        if (settled) return;
        settled = true;
        this.stopActivity();
        this.currentReject = null;
        this.currentAbortCleanup?.();
        this.currentAbortCleanup = null;
        callback();
      };

      utterance.onstart = () => {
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
        finish(() => reject(new Error(`speechSynthesis: ${event.error}`)));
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
      localStorage.removeItem(VOICE_STORAGE_KEY);
      return;
    }
    const voice = this.getVoices().find((candidate) => candidate.name === voiceName) ?? null;
    this.selectedVoice = voice;
    if (voice) localStorage.setItem(VOICE_STORAGE_KEY, voice.name);
  }

  getSelectedVoice(): SpeechSynthesisVoice | null {
    return this.selectedVoice;
  }

  getDebugInfo(): BrowserSpeechDebugInfo {
    return {
      engine: `browser:${this.selectedVoice?.name ?? 'default'}`,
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

  private selectVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
    const french = voices.filter((voice) => voice.lang.toLowerCase().startsWith('fr'));
    const preferred = french.find((voice) => /fr-fr/i.test(voice.lang) && /natural|neural|denise|hortense|henri|vivienne|eloise/i.test(voice.name))
      ?? french.find((voice) => /fr-fr/i.test(voice.lang) && /google français/i.test(voice.name))
      ?? french.find((voice) => /fr-fr/i.test(voice.lang))
      ?? french[0]
      ?? voices[0]
      ?? null;
    if (!preferred || !preferred.lang.toLowerCase().startsWith('fr')) {
      console.warn('[lipsync] aucune voix française, voix par défaut utilisée');
    }
    this.selectedVoice = preferred;
    if (preferred) localStorage.setItem(VOICE_STORAGE_KEY, preferred.name);
    return preferred;
  }

  private readStoredVoice(): SpeechSynthesisVoice | null {
    const name = localStorage.getItem(VOICE_STORAGE_KEY);
    if (!name) return null;
    return this.getVoices().find((voice) => voice.name === name) ?? null;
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
