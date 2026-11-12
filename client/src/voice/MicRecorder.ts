// VOIX.1 (A2) — enregistrement d'un message vocal : MediaRecorder, niveau sonore, VAD existant, durée maximale.
import { VAD } from '../stt/VAD.js';
import { DICTATION_MAX_MS, DICTATION_SILENCE_MS, levelFromSamples, pickRecorderMimeType } from './dictation.js';

export class DictationError extends Error {
  constructor(readonly reason: string) {
    super(reason);
    this.name = 'DictationError';
  }
}

export interface RecorderCallbacks {
  onLevel(level: number): void;
  onAutoStop(reason: 'timeout' | 'silence'): void;
}

export class MicRecorder {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private mimeType = '';
  private ctx: AudioContext | null = null;
  private vad: VAD | null = null;
  private analyser: AnalyserNode | null = null;
  private levelTimer: number | null = null;
  private maxTimer: number | null = null;
  private startedAt = 0;

  get recording(): boolean {
    return this.recorder !== null && this.recorder.state === 'recording';
  }

  elapsedMs(): number {
    return this.recording ? Date.now() - this.startedAt : 0;
  }

  /** Demande le micro et démarre. Lève DictationError (raison : nom d'erreur DOM, ou « unsupported »). */
  async start(cb: RecorderCallbacks): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      throw new DictationError('unsupported');
    }
    this.mimeType = pickRecorderMimeType((t) => MediaRecorder.isTypeSupported(t));
    if (!this.mimeType) throw new DictationError('unsupported');

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (err) {
      throw new DictationError((err as Error).name || 'unknown');
    }

    this.chunks = [];
    this.recorder = new MediaRecorder(this.stream, { mimeType: this.mimeType });
    this.recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };

    // Niveau sonore et arrêt après un silence prolongé (VAD existant).
    this.ctx = new AudioContext();
    const source = this.ctx.createMediaStreamSource(this.stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 256;
    source.connect(this.analyser);
    this.vad = new VAD(this.ctx, source);
    this.vad.setSilenceDuration(DICTATION_SILENCE_MS);
    this.vad.onVoiceEnd(() => cb.onAutoStop('silence'));
    this.vad.start();

    const samples = new Uint8Array(this.analyser.fftSize);
    this.levelTimer = window.setInterval(() => {
      if (!this.analyser) return;
      this.analyser.getByteTimeDomainData(samples);
      cb.onLevel(levelFromSamples(samples));
    }, 100);

    this.recorder.start(250);
    this.startedAt = Date.now();
    this.maxTimer = window.setTimeout(() => cb.onAutoStop('timeout'), DICTATION_MAX_MS);
  }

  /** Arrête et rend l'audio enregistré. Libère le micro. */
  stop(): Promise<Blob> {
    const recorder = this.recorder;
    if (!recorder || recorder.state === 'inactive') {
      const blob = new Blob(this.chunks, { type: this.mimeType || 'audio/webm' });
      this.cleanup();
      return Promise.resolve(blob);
    }
    return new Promise((resolve) => {
      recorder.onstop = () => {
        const blob = new Blob(this.chunks, { type: this.mimeType || 'audio/webm' });
        this.cleanup();
        resolve(blob);
      };
      recorder.stop();
    });
  }

  private cleanup(): void {
    if (this.levelTimer !== null) window.clearInterval(this.levelTimer);
    if (this.maxTimer !== null) window.clearTimeout(this.maxTimer);
    this.levelTimer = null;
    this.maxTimer = null;
    this.vad?.disconnect();
    this.vad = null;
    this.analyser = null;
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.recorder = null;
    this.chunks = [];
  }
}
