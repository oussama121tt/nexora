import { TTSClient } from '../tts/TTSClient.js';
import { SpeechPlayer } from './SpeechPlayer.js';
import { AudioClock } from './AudioClock.js';
import { Segment } from '../app/types.js';

export interface SpeechQueueEvents {
  segmentStart: (segment: Segment) => void;
  segmentEnd: (segment: Segment) => void;
  queueEmpty: () => void;
  error: (segment: Segment, error: Error) => void;
}

type EventCallback = (...args: any[]) => void;

class SimpleEventEmitter {
  private events: Map<string, EventCallback[]> = new Map();

  on(event: string, callback: EventCallback): void {
    if (!this.events.has(event)) {
      this.events.set(event, []);
    }
    this.events.get(event)!.push(callback);
  }

  off(event: string, callback: EventCallback): void {
    const callbacks = this.events.get(event);
    if (callbacks) {
      const index = callbacks.indexOf(callback);
      if (index !== -1) {
        callbacks.splice(index, 1);
      }
    }
  }

  emit(event: string, ...args: any[]): void {
    const callbacks = this.events.get(event);
    if (callbacks) {
      for (const cb of callbacks) {
        try {
          cb(...args);
        } catch (e) {
          console.error('Event callback error:', e);
        }
      }
    }
  }

  once(event: string, callback: EventCallback): void {
    const wrapper = (...args: any[]) => {
      this.off(event, wrapper);
      callback(...args);
    };
    this.on(event, wrapper);
  }
}

export class SpeechQueue extends SimpleEventEmitter {
  private queue: any[] = [];
  private synthesizing = 0;
  private readonly maxParallel = 2;
  private isProcessing = false;
  private ttsClient: TTSClient;
  private speechPlayer: SpeechPlayer;

  constructor(ttsClient: TTSClient, speechPlayer: SpeechPlayer, _audioClock: AudioClock) {
    super();
    this.ttsClient = ttsClient;
    this.speechPlayer = speechPlayer;
    this.speechPlayer.setOnSegmentEnd(() => this.onSpeechSegmentEnd());
  }

  enqueue(segment: any): void {
    this.queue.push({ ...segment, state: 'pending', id: Date.now() + Math.random() });
    this.process();
  }

  private async process(): Promise<void> {
    if (this.isProcessing || this.synthesizing >= this.maxParallel) return;
    
    const pending = this.queue.find(s => s.state === 'pending');
    if (!pending) {
      if (this.queue.length === 0 || this.queue.every(s => s.state === 'done' || s.state === 'error')) {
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
        
        const result = await this.ttsClient.synthesize(pending.text, pending.voice, abort.signal);
        pending.result = result;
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
    
    try {
      await this.speechPlayer.schedule(ready);
    } catch (error) {
      ready.state = 'error';
      this.emit('error', ready, error as Error);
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
    for (const segment of this.queue) {
      if (segment.state === 'synthesizing' && segment.abort) {
        segment.abort.abort();
      }
    }
    this.queue = [];
    this.synthesizing = 0;
    this.isProcessing = false;
  }

  getLength(): number {
    return this.queue.length;
  }

  getState(): any[] {
    return [...this.queue];
  }
}