export interface SpeechSegment {
  audioBuffer: AudioBuffer;
  text: string;
  tags: Array<{ kind: 'emotion' | 'gesture'; value: string; charIndex: number }>;
  visemes: Array<{ time: number; viseme: string; weight: number }>;
  emotionEvents: Array<{ time: number; value: string }>;
  gestureEvents: Array<{ time: number; value: string }>;
}

export class SpeechPlayer {
  private audioContext: AudioContext;
  private analyser: AnalyserNode;
  private source: AudioBufferSourceNode | null = null;
  private segmentStartTime = 0;
  private currentSegment: SpeechSegment | null = null;
  private onEndCallback: (() => void) | null = null;
  private onTimeUpdateCallback: ((time: number) => void) | null = null;
  private animationFrame: number | null = null;

  constructor(audioContext: AudioContext) {
    this.audioContext = audioContext;
    this.analyser = audioContext.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.3;
    this.analyser.connect(audioContext.destination);
  }

  async playSegment(segment: SpeechSegment): Promise<void> {
    this.stopCurrent();
    
    this.currentSegment = segment;
    this.segmentStartTime = this.audioContext.currentTime;
    
    this.source = this.audioContext.createBufferSource();
    this.source.buffer = segment.audioBuffer;
    this.source.connect(this.analyser);
    this.source.onended = () => {
      this.onSegmentEnd();
    };
    
    this.source.start(0);
    this.scheduleTimeUpdates();
  }

  private scheduleTimeUpdates(): void {
    const update = () => {
      if (this.source && !this.source.buffer) {
        // Already ended
        return;
      }
      
      const currentTime = this.getPlaybackTime();
      this.onTimeUpdateCallback?.(currentTime);
      
      if (this.source && this.source.buffer) {
        this.animationFrame = requestAnimationFrame(update);
      }
    };
    update();
  }

  private onSegmentEnd(): void {
    if (this.animationFrame) {
      cancelAnimationFrame(this.animationFrame);
      this.animationFrame = null;
    }
    this.currentSegment = null;
    this.onEndCallback?.();
  }

  stopCurrent(): void {
    if (this.source) {
      this.source.onended = null;
      this.source.stop();
      this.source.disconnect();
      this.source = null;
    }
    if (this.animationFrame) {
      cancelAnimationFrame(this.animationFrame);
      this.animationFrame = null;
    }
    this.currentSegment = null;
  }

  getPlaybackTime(): number {
    if (!this.currentSegment) return 0;
    return this.audioContext.currentTime - this.segmentStartTime;
  }

  getAnalyser(): AnalyserNode {
    return this.analyser;
  }

  getCurrentSegment(): SpeechSegment | null {
    return this.currentSegment;
  }

  onEnd(callback: () => void): void {
    this.onEndCallback = callback;
  }

  onTimeUpdate(callback: (time: number) => void): void {
    this.onTimeUpdateCallback = callback;
  }

  isPlaying(): boolean {
    return this.source !== null && this.source.buffer !== null;
  }

  disconnect(): void {
    this.stopCurrent();
    this.analyser.disconnect();
  }
}