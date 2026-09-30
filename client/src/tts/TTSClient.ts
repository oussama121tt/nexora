import { TTSResult, TTSResultTiming } from '../app/types.js';

export class TTSError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
    this.name = 'TTSError';
  }
}

interface TTSResponse {
  audio: string; // base64
  mime: string;
  durationMs: number;
  timing: TTSResultTiming;
  fallback?: boolean;
  cached?: boolean;
}

export class TTSClient {
  private baseUrl: string;
  private audioContext: AudioContext;

  constructor(baseUrl: string = '/api', audioContext: AudioContext) {
    this.baseUrl = baseUrl;
    this.audioContext = audioContext;
  }

  async synthesize(text: string, voice: string | undefined, signal: AbortSignal): Promise<{ buffer: AudioBuffer; timing: TTSResultTiming; durationMs: number }> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    // Combine signals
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
        throw new TTSError(`TTS request failed: ${response.status} ${errorText}`, response.status);
      }

      const data = await response.json() as {
        audio: string;
        mime: string;
        durationMs: number;
        timing: TTSResultTiming;
      };

      // Convert base64 to ArrayBuffer
      const binary = atob(data.audio);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }

      // Create a copy because decodeAudioData detaches the buffer
      const arrayBuffer = bytes.buffer.slice(0);

      const audioBuffer = await this.audioContext.decodeAudioData(arrayBuffer);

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