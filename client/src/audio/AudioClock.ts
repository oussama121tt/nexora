type StateChangeCallback = (state: AudioContextState) => void;

export class AudioClock {
  private audioContext: AudioContext | null = null;
  private startTime = 0;
  private pausedTime = 0;
  private isPlaying = false;
  private stateChangeCallbacks: StateChangeCallback[] = [];

  get ctx(): AudioContext | null {
    return this.audioContext;
  }

  getOrCreateContext(): AudioContext | null {
    if (!this.audioContext) {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (!AC) {
        return null;
      }
      try {
        this.audioContext = new AC();
      } catch (error) {
        console.warn('[audio] AudioContext unavailable:', error);
        return null;
      }
      this.audioContext.onstatechange = () => {
        this.emitStateChange(this.audioContext!.state);
      };
    }
    return this.audioContext;
  }

  getContext(): AudioContext | null {
    return this.audioContext;
  }

  getState(): AudioContextState | 'uninitialized' {
    if (!this.audioContext) return 'uninitialized';
    return this.audioContext.state;
  }

  async resume(): Promise<boolean> {
    const ctx = this.getOrCreateContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    return ctx.state === 'running';
  }

  now(): number {
    const ctx = this.getOrCreateContext();
    if (!ctx) return 0;
    return ctx.currentTime;
  }

  start(): number {
    this.resume();
    const ctx = this.getOrCreateContext();
    if (!ctx) return 0;
    this.startTime = ctx.currentTime - this.pausedTime;
    this.isPlaying = true;
    return this.startTime;
  }

  pause(): void {
    if (this.isPlaying) {
      const ctx = this.getOrCreateContext();
      if (!ctx) return;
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

  isContextRunning(): boolean {
    return this.audioContext?.state === 'running';
  }

  onStateChange(callback: StateChangeCallback): void {
    this.stateChangeCallbacks.push(callback);
  }

  private emitStateChange(state: AudioContextState): void {
    for (const cb of this.stateChangeCallbacks) {
      try { cb(state); } catch { /* ignore */ }
    }
  }
}