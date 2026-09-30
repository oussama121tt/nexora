export class AudioClock {
  private audioContext: AudioContext | null = null;
  private startTime = 0;
  private pausedTime = 0;
  private isPlaying = false;
  private AudioContextConstructor: typeof AudioContext | null = null;

  constructor(AudioContextConstructor?: typeof AudioContext) {
    this.AudioContextConstructor = AudioContextConstructor || null;
  }

  getOrCreateContext(): AudioContext {
    if (!this.audioContext) {
      const Ctor = this.AudioContextConstructor || (typeof window !== 'undefined' ? (window.AudioContext || (window as any).webkitAudioContext) : null);
      if (!Ctor) {
        throw new Error('AudioContext not available');
      }
      this.audioContext = new Ctor();
    }
    return this.audioContext;
  }

  async resume(): Promise<void> {
    const ctx = this.getOrCreateContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
  }

  start(): number {
    this.resume();
    const ctx = this.getOrCreateContext();
    this.startTime = ctx.currentTime - this.pausedTime;
    this.isPlaying = true;
    return this.startTime;
  }

  pause(): void {
    if (this.isPlaying) {
      const ctx = this.getOrCreateContext();
      this.pausedTime = ctx.currentTime - this.startTime;
      this.isPlaying = false;
    }
  }

  stop(): void {
    this.startTime = 0;
    this.pausedTime = 0;
    this.isPlaying = false;
  }

  getPlaybackTime(): number {
    if (!this.isPlaying || !this.audioContext) return 0;
    return this.audioContext.currentTime - this.startTime;
  }

  getContext(): AudioContext | null {
    return this.audioContext;
  }

  isContextRunning(): boolean {
    return this.audioContext?.state === 'running';
  }
}