import { EventEmitter } from 'events';
import { TTSClient } from '../tts/TTSClient.js';
import { SpeechPlayer } from './SpeechPlayer.js';
import { Segment } from '../app/types.js';

export interface SpeechQueueEvents {
  segmentStart: (segment: Segment) => void;
  segmentEnd: (segment: Segment) => void;
  queueEmpty: () => void;
  error: (segment: Segment, error: Error) => void;
}

export class SpeechQueue extends EventEmitter {
  private queue: any[] = [];
  private synthesizing = 0;
  private readonly maxParallel = 2;
  private isProcessing = false;
  private ttsClient: TTSClient;
  private speechPlayer: SpeechPlayer;

  constructor(ttsClient: TTSClient, speechPlayer: SpeechPlayer) {
    super();
    this.ttsClient = ttsClient;
    this.speechPlayer = speechPlayer;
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