import { AudioClock } from '../audio/AudioClock.js';
import { TTSResult, TTSResultTiming } from '../app/types.js';

export interface TTSFallbackInfo {
  provider: string;
  fallback: boolean;
  fallbackReason?: string;
}

export class TTSError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
    this.name = 'TTSError';
  }
}

export class TTSClient {
  private baseUrl: string;
  private audioClock: AudioClock;
  private fallbackCallback: ((info: TTSFallbackInfo) => void) | null = null;

  constructor(baseUrl: string = '/api', audioClock: AudioClock) {
    this.baseUrl = baseUrl;
    this.audioClock = audioClock;
  }

  onFallback(callback: (info: TTSFallbackInfo) => void): void {
    this.fallbackCallback = callback;
  }

  /**
   * §2C.24 — `failOnFallback` : si le serveur a basculé sur le mock après une erreur
   * fournisseur, la requête échoue (la chaîne passe au niveau suivant, sans bips).
   */
  async synthesize(text: string, voice: string | undefined, signal: AbortSignal, options: { failOnFallback?: boolean } = {}): Promise<TTSResult> {
    if (!text.trim()) {
      throw new TTSError('Texte TTS vide');
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    const combinedSignal = AbortSignal.any ? AbortSignal.any([signal, controller.signal]) : signal;

    try {
      const response = await fetch(`${this.baseUrl}/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice }),
        signal: combinedSignal
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`TTS request failed: ${response.status} ${errorText}`);
      }

      const data = await response.json() as {
        audio: string;
        mime: string;
        durationMs: number;
        timing: TTSResultTiming;
        provider?: string;
        fallback?: boolean;
        fallbackReason?: string;
      };

      if (data.fallback) {
        this.fallbackCallback?.({
          provider: data.provider ?? 'mock',
          fallback: true,
          fallbackReason: data.fallbackReason
        });
        if (options.failOnFallback) {
          throw new TTSError(`fournisseur serveur en erreur : ${data.fallbackReason ?? 'indisponible'}`);
        }
      }

      const binary = atob(data.audio);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }

      const arrayBuffer = bytes.buffer.slice(0);
      const audioContext = this.audioClock.ctx ?? this.audioClock.getOrCreateContext();
      if (!audioContext) {
        throw new TTSError('AudioContext indisponible pour décoder le TTS');
      }
      let audioBuffer: AudioBuffer;
      try {
        audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
      } catch (error) {
        throw new TTSError(`Décodage audio impossible: ${(error as Error).message}`);
      }

      return {
        buffer: audioBuffer,
        timing: data.timing,
        durationMs: data.durationMs
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }
}