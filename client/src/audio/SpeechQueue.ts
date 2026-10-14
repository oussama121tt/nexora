import { TTSClient } from '../tts/TTSClient.js';
import { SpeechPlayer } from './SpeechPlayer.js';
import { AudioClock } from './AudioClock.js';
import { Segment } from '../app/types.js';
import { BrowserSpeech } from '../tts/BrowserSpeech.js';
import { config } from '../config.js';

export interface SpeechQueueEvents {
  segmentStart: (segment: Segment) => void;
  segmentEnd: (segment: Segment) => void;
  queueEmpty: () => void;
  error: (segment: Segment, error: Error) => void;
}

type SpeechQueueEventMap = {
  segmentStart: (segment: Segment) => void;
  segmentEnd: (segment: Segment) => void;
  queueEmpty: () => void;
  error: (segment: Segment, error: Error) => void;
};
type StoredCallback = (...args: never[]) => void;

class SimpleEventEmitter {
  private events: Map<string, StoredCallback[]> = new Map();

  on(event: 'segmentStart', callback: SpeechQueueEventMap['segmentStart']): void;
  on(event: 'segmentEnd', callback: SpeechQueueEventMap['segmentEnd']): void;
  on(event: 'queueEmpty', callback: SpeechQueueEventMap['queueEmpty']): void;
  on(event: 'error', callback: SpeechQueueEventMap['error']): void;
  on(event: string, callback: StoredCallback): void {
    const callbacks = this.events.get(event) ?? [];
    callbacks.push(callback as unknown as StoredCallback);
    this.events.set(event, callbacks);
  }

  emit(event: string, ...args: unknown[]): void {
    const callbacks = this.events.get(event);
    if (callbacks) {
      for (const cb of callbacks) {
        try {
          cb(...args as never[]);
        } catch (e) {
          console.error('Event callback error:', e);
        }
      }
    }
  }

}

export class SpeechQueue extends SimpleEventEmitter {
  private queue: Segment[] = [];
  private synthesizing = 0;
  private readonly maxParallel = 2;
  private isProcessing = false;
  private ttsClient: TTSClient;
  private speechPlayer: SpeechPlayer;
  private browserSpeech: BrowserSpeech | null;
  private mode: 'auto' | 'server' | 'browser';
  private browserMode: boolean | null = null;
  private inputComplete = true;
  private queueEmptyEmitted = false;
  /** NEXORA-FIX2 §3.1 — génération : clear() invalide les lectures en cours. */
  private epoch = 0;
  private pendingBrowserAbort: AbortController | null = null;

  constructor(
    ttsClient: TTSClient,
    speechPlayer: SpeechPlayer,
    _audioClock: AudioClock,
    browserSpeech: BrowserSpeech | null = null,
    mode: 'auto' | 'server' | 'browser' = config.ttsMode
  ) {
    super();
    this.ttsClient = ttsClient;
    this.speechPlayer = speechPlayer;
    this.browserSpeech = browserSpeech;
    this.mode = new URLSearchParams(window.location.search).get('tts') === 'mock' ? 'server' : mode;
    this.speechPlayer.setOnSegmentEnd(() => this.onSpeechSegmentEnd());
  }

  enqueue(segment: Segment): void {
    if (!segment.text.trim()) return;
    this.queueEmptyEmitted = false;
    this.queue.push({ ...segment, state: 'pending', id: Date.now() + Math.random() });
    this.process();
  }

  beginConversation(): void {
    this.inputComplete = false;
    this.queueEmptyEmitted = false;
  }

  completeConversation(): void {
    this.inputComplete = true;
    void this.process();
  }

  private async process(): Promise<void> {
    if (this.isProcessing || this.synthesizing >= this.maxParallel) return;
    
    const pending = this.queue.find(s => s.state === 'pending');
    if (!pending) {
      if (this.inputComplete && (this.queue.length === 0 || this.queue.every(s => s.state === 'done' || s.state === 'error')) && !this.queueEmptyEmitted) {
        this.queueEmptyEmitted = true;
        this.emit('queueEmpty');
      }
      return;
    }

    this.isProcessing = true;
    
    for (;;) {
      const pending = this.queue.find(s => s.state === 'pending');
      if (!pending || this.synthesizing >= this.maxParallel) break;
      
      pending.state = 'synthesizing';
      this.synthesizing++;
      
      try {
        const abort = new AbortController();
        pending.abort = abort;
        
        if (await this.isBrowserMode()) {
          pending.state = 'ready';
        } else {
          const result = await this.ttsClient.synthesize(pending.text, undefined, abort.signal);
          pending.result = result;
        }
        pending.state = 'ready';
        
        this.synthesizing--;
        
        this.playReady();
        
      } catch (error) {
        const currentSegment = this.queue.find(s => s.state === 'synthesizing');
        if (currentSegment) {
          currentSegment.state = 'error';
          currentSegment.error = error as Error;
          this.emit('error', currentSegment, error as Error);
        }
        this.synthesizing--;
        
        this.process();
        return;
      }
    }
    
    this.isProcessing = false;
  }

  private async playReady(): Promise<void> {
    const ready = this.queue.find(s => s.state === 'ready');
    if (!ready) return;
    
    const playing = this.queue.find(s => s.state === 'playing');
    if (playing) return;
    
    ready.state = 'playing';
    this.emit('segmentStart', ready);

    if (this.browserMode && this.browserSpeech) {
      // §3.1 — signal dédié, avorté par clear() : voix coupée < 250 ms.
      const epoch = this.epoch;
      const abort = new AbortController();
      this.pendingBrowserAbort = abort;
      try {
        await this.browserSpeech.speak(ready, abort.signal);
        this.pendingBrowserAbort = null;
        if (epoch !== this.epoch) return; // interrompu entre-temps : silence.
        this.onSpeechSegmentEnd();
      } catch (error) {
        this.pendingBrowserAbort = null;
        if (epoch !== this.epoch) return; // interruption volontaire : pas d'erreur.
        ready.state = 'error';
        this.emit('error', ready, error as Error);
        void this.playReady();
        void this.process();
      }
      return;
    }

    if (!ready.result) {
      ready.state = 'error';
      this.emit('error', ready, new Error('Segment audio sans résultat'));
      void this.playReady();
      void this.process();
      return;
    }
    
    try {
      await this.speechPlayer.schedule(ready as Segment & { result: NonNullable<Segment['result']> });
    } catch (error) {
      ready.state = 'error';
      this.emit('error', ready, error as Error);
      void this.playReady();
      void this.process();
    }
  }

  private onSpeechSegmentEnd(): void {
    const playing = this.queue.find(s => s.state === 'playing');
    if (!playing) return;
    playing.state = 'done';
    this.emit('segmentEnd', playing);
    void this.playReady();
    void this.process();
  }

  clear(): void {
    // §3.1 — invalide la lecture navigateur en cours (cancel immédiat).
    this.epoch++;
    this.pendingBrowserAbort?.abort();
    this.pendingBrowserAbort = null;
    for (const segment of this.queue) {
      if (segment.state === 'synthesizing' && segment.abort) {
        segment.abort.abort();
      }
    }
    this.queue = [];
    this.synthesizing = 0;
    this.isProcessing = false;
    this.browserSpeech?.clear();
  }

  getDebugInfo(): Record<string, unknown> {
    if (this.browserMode && this.browserSpeech) return { ...this.browserSpeech.getDebugInfo() };
    return { engine: 'server', lipSyncLevel: 'A-RMS' };
  }

  setMode(mode: 'auto' | 'server' | 'browser'): void {
    this.mode = mode;
    this.browserMode = null;
  }

  private async isBrowserMode(): Promise<boolean> {
    if (this.browserMode !== null) return this.browserMode;
    if (!this.browserSpeech || this.mode === 'server') {
      this.browserMode = false;
      return false;
    }
    if (this.mode === 'browser') {
      this.browserMode = true;
      return true;
    }
    try {
      const response = await fetch('/api/tts/status');
      const status = await response.json() as { configured?: string; hasKey?: boolean };
      this.browserMode = status.configured === 'mock' || status.hasKey !== true;
    } catch {
      this.browserMode = true;
    }
    return this.browserMode;
  }

  getLength(): number {
    return this.queue.length;
  }

  getState(): Segment[] {
    return [...this.queue];
  }
}