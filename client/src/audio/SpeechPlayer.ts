import { AudioClock } from './AudioClock.js';
import { TimelineCursor } from './TimelineCursor.js';
import { Segment } from '../app/types.js';
import { PreciseVisemeScheduler } from '../tts/PreciseVisemeScheduler.js';

interface AudioStats {
  ctxState?: AudioContextState;
  segmentsPlayed?: number;
  maxRMS?: number;
  lastStartAt?: number;
  testTone?: boolean;
}

declare global {
  interface Window {
    __audioStats: AudioStats | undefined;
  }
}

export class SpeechPlayer {
  private audioClock: AudioClock;
  private analyser: AnalyserNode | null = null;
  private currentSegment: Segment | null = null;
  private currentSource: AudioBufferSourceNode | null = null;
  private segmentStartTime = 0;
  private currentStartTime = 0;
  private rmsFrame: number | null = null;
  private cursor: TimelineCursor;
  private maxRMS = 0;
  private segmentsPlayed = 0;
  private debugMode = false;
  private mouthSignalCallback: ((signal: number, viseme: 'aa' | 'ee' | 'ih' | 'oh' | 'ou' | 'close') => void) | null = null;
  private preciseVisemeScheduler: PreciseVisemeScheduler;

  constructor(audioClock: AudioClock) {
    this.audioClock = audioClock;
    this.cursor = new TimelineCursor();
    this.debugMode = new URLSearchParams(window.location.search).get('debug') === '1';
    this.preciseVisemeScheduler = new PreciseVisemeScheduler(audioClock);
    this.preciseVisemeScheduler.setCallback((viseme, intensity) => {
      // Map 'sil' to 'aa' with 0 intensity for resting mouth
      const mappedViseme = viseme === 'sil' ? 'aa' : viseme;
      this.mouthSignalCallback?.(intensity, mappedViseme as 'aa' | 'ee' | 'ih' | 'oh' | 'ou' | 'close');
    });
    this.preciseVisemeScheduler.setDebugMode(this.debugMode);
    
    // Listen for AudioContext state changes to create analyser when ready
    this.audioClock.onStateChange((state) => {
      if (state === 'running' && !this.analyser) {
        this.createAnalyser();
      }
      if (state === 'running' && this.debugMode) {
        const ctx = this.audioClock.ctx;
        if (ctx) this.updateGlobalStats(ctx.state);
      }
    });
    
  }

  getPreciseVisemeScheduler(): PreciseVisemeScheduler {
    return this.preciseVisemeScheduler;
  }

  private createAnalyser(): void {
    const ctx = this.audioClock.ctx;
    if (!ctx) return;
    
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.3;
    this.analyser.connect(ctx.destination);
  }

  private ensureAnalyser(): void {
    if (!this.analyser && this.audioClock.isContextRunning()) {
      this.createAnalyser();
    }
  }

  setOnSegmentEnd(callback: () => void): void {
    this.onSegmentEndCallback = callback;
  }

  setMouthSignalCallback(callback: (signal: number, viseme: 'aa' | 'ee' | 'ih' | 'oh' | 'ou' | 'close') => void): void {
    this.mouthSignalCallback = callback;
  }

  private onSegmentEndCallback: (() => void) | null = null;

  async schedule(segment: { text: string; tags: any[]; result: any; id: number }): Promise<void> {
    const resumed = await this.audioClock.resume();
    const ctx = this.audioClock.ctx;
    if (!ctx || !resumed || ctx.state !== 'running') {
      console.warn(`[audio] schedule refusé: état=${ctx?.state ?? 'unavailable'}`);
      throw new Error(`AudioContext non disponible: ${ctx?.state ?? 'unavailable'}`);
    }

    // Ensure analyser exists
    this.ensureAnalyser();
    if (!this.analyser) {
      if (this.debugMode) {
        console.warn('[audio] schedule: analyser not ready, état=', ctx.state);
      }
      throw new Error('Analyser not available - AudioContext not running');
    }

    const source = ctx.createBufferSource();
    source.buffer = segment.result.buffer;
    source.connect(this.analyser);
    
    const now = this.audioClock.now();
    const when = Math.max(now + 0.05, this.segmentStartTime);
    
    this.currentSegment = segment as any;
    this.currentSource = source;
    this.currentStartTime = when;
    this.segmentStartTime = when + segment.result.buffer.duration;
    this.segmentsPlayed++;
    
    // Update stats
    if (this.debugMode) {
      console.info(`[audio] seg=${segment.id} duration=${segment.result.buffer.duration.toFixed(3)}s startAt=${when.toFixed(3)} state=${ctx.state}`);
    }
    
    // Expose stats globally in debug mode
    if (this.debugMode) {
      this.updateGlobalStats(ctx.state);
    }

    source.start(when);
    this.preciseVisemeScheduler.stop();
    
    const timing = segment.result.timing;
    if (timing && timing.type === 'chars') {
      this.preciseVisemeScheduler.start(timing, when);
      if (this.debugMode) console.info('[audio] Using precise ElevenLabs viseme timestamps');
    } else {
      this.sampleRMS();
      if (this.debugMode) console.info('[audio] Using RMS fallback for viseme');
    }
    
    source.onended = () => {
      this.cleanup();
      this.onSegmentEndCallback?.();
    };
  }

  private updateGlobalStats(ctxState: AudioContextState): void {
    if (typeof window !== 'undefined' && this.debugMode) {
      window.__audioStats = {
        ctxState,
        segmentsPlayed: this.segmentsPlayed,
        maxRMS: this.maxRMS,
        lastStartAt: this.audioClock.now()
      };
    }
  }

  private cleanup(): void {
    if (this.rmsFrame !== null) {
      cancelAnimationFrame(this.rmsFrame);
      this.rmsFrame = null;
    }
    this.preciseVisemeScheduler.stop();
    if (this.currentSource) {
      this.currentSource.disconnect();
      this.currentSource.onended = null;
      this.currentSource = null;
    }
    this.currentSegment = null;
    this.currentStartTime = 0;
    this.cursor.reset();
  }

  private sampleRMS(): void {
    if ((!this.debugMode && !this.mouthSignalCallback) || !this.currentSource) return;
    this.getRMS();
    this.rmsFrame = requestAnimationFrame(() => this.sampleRMS());
  }

  stopAll(): void {
    if (this.currentSource) {
      this.currentSource.onended = null;
      this.currentSource.stop();
      this.currentSource.disconnect();
      this.currentSource = null;
    }
    this.currentSegment = null;
    this.currentStartTime = 0;
    if (this.rmsFrame !== null) {
      cancelAnimationFrame(this.rmsFrame);
      this.rmsFrame = null;
    }
    this.preciseVisemeScheduler.stop();
    this.cursor.reset();
  }

  getPlaybackTime(segment: any): number {
    const elapsed = this.audioClock.now() - segment.startTime;
    return Math.max(0, elapsed);
  }

  getActiveSegment(): Segment | null {
    if (this.currentSegment && this.segmentStartTime > 0) {
      const elapsed = this.audioClock.now() - this.currentStartTime;
      if (elapsed >= 0 && elapsed < (this.currentSegment.result?.buffer.duration || 0)) {
        return this.currentSegment;
      }
    }
    return null;
  }

  getRMS(): number {
    if (!this.analyser) return 0;
    
    const data = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(data);
    
    let sum = 0;
    for (let i = 0; i < data.length; i++) {
      const val = data[i] / 255;
      sum += val * val;
    }
    const rms = Math.sqrt(sum / data.length);
    const midpoint = Math.max(1, Math.floor(data.length / 2));
    const low = data.slice(0, Math.floor(midpoint * 0.35)).reduce((total, value) => total + value, 0);
    const high = data.slice(Math.floor(midpoint * 0.65)).reduce((total, value) => total + value, 0);
    const viseme = low > high * 1.15 ? 'oh' : high > low * 1.15 ? 'ee' : 'aa';
    this.mouthSignalCallback?.(Math.min(0.75, rms * 1.6), viseme);
    this.maxRMS = Math.max(this.maxRMS, rms);
    
    // Update global stats in debug mode
    if (this.debugMode && typeof window !== 'undefined') {
      window.__audioStats = {
        ...window.__audioStats,
        maxRMS: this.maxRMS
      };
    }
    
    return rms;
  }

  getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  disconnect(): void {
    this.stopAll();
    if (this.analyser) {
      this.analyser.disconnect();
    }
  }

  getSegmentsPlayed(): number {
    return this.segmentsPlayed;
  }

  getMaxRMS(): number {
    return this.maxRMS;
  }
}