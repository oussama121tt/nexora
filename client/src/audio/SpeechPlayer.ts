import { AudioClock } from './AudioClock.js';
import { TimelineCursor } from './TimelineCursor.js';
import { Segment } from '../app/types.js';

export class SpeechPlayer {
  private audioClock: AudioClock;
  private analyser: AnalyserNode;
  private currentSegment: Segment | null = null;
  private currentSource: AudioBufferSourceNode | null = null;
  private segmentStartTime = 0;
  private cursor: TimelineCursor;

  constructor(audioClock: AudioClock) {
    this.audioClock = audioClock;
    this.cursor = new TimelineCursor();
    
    const ctx = audioClock.getContext();
    if (!ctx) {
      throw new Error('AudioContext not available');
    }
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.3;
    this.analyser.connect(ctx.destination);
  }

  setOnSegmentEnd(callback: () => void): void {
    this.onSegmentEndCallback = callback;
  }

  private onSegmentEndCallback: (() => void) | null = null;

  async schedule(segment: { text: string; tags: any[]; result: any; id: number }): Promise<void> {
    const ctx = this.audioClock.getContext();
    if (!ctx) {
      throw new Error('AudioContext not available');
    }
    
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const source = ctx.createBufferSource();
    source.buffer = segment.result.buffer;
    source.connect(this.analyser);
    
    const now = this.audioClock.now();
    const when = Math.max(now + 0.05, this.segmentStartTime);
    
    this.currentSegment = segment as any;
    this.currentSource = source;
    this.segmentStartTime = when;
    
    source.start(when);
    source.onended = () => {
      this.cleanup();
      this.onSegmentEndCallback?.();
    };
  }

  private cleanup(): void {
    if (this.currentSource) {
      this.currentSource.disconnect();
      this.currentSource.onended = null;
      this.currentSource = null;
    }
    this.currentSegment = null;
    this.cursor.reset();
  }

  stopAll(): void {
    if (this.currentSource) {
      this.currentSource.onended = null;
      this.currentSource.stop();
      this.currentSource.disconnect();
      this.currentSource = null;
    }
    this.currentSegment = null;
    this.cursor.reset();
  }

  getPlaybackTime(segment: any): number {
    const elapsed = this.audioClock.now() - segment.startTime;
    return Math.max(0, elapsed);
  }

  getActiveSegment(): Segment | null {
    if (this.currentSegment && this.segmentStartTime > 0) {
      const elapsed = this.audioClock.now() - this.segmentStartTime;
      if (elapsed >= 0 && elapsed < (this.currentSegment.result?.buffer.duration || 0)) {
        return this.currentSegment;
      }
    }
    return null;
  }

  getRMS(): number {
    const data = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(data);
    
    let sum = 0;
    for (let i = 0; i < data.length; i++) {
      const val = data[i] / 255;
      sum += val * val;
    }
    return Math.sqrt(sum / data.length);
  }

  getAnalyser(): AnalyserNode {
    return this.analyser;
  }

  disconnect(): void {
    this.stopAll();
    this.analyser.disconnect();
  }
}