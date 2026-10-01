import { AudioClock } from '../audio/AudioClock.js';

export class TTSError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
    this.name = 'TTSError';
  }
}

export class TTSClient {
  private baseUrl: string;
  private audioClock: AudioClock;

  constructor(baseUrl: string = '/api', audioClock: AudioClock) {
    this.baseUrl = baseUrl;
    this.audioClock = audioClock;
  }

  async synthesize(text: string, voice: string | undefined, signal: AbortSignal): Promise<{ buffer: AudioBuffer; timing: { type: 'chars' | 'none'; characters?: string[]; startTimes?: number[]; endTimes?: number[] }; durationMs: number }> {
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
        timing: { type: 'chars' | 'none'; characters?: string[]; startTimes?: number[]; endTimes?: number[] };
      };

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