export class VAD {
  private analyser: AnalyserNode;
  private dataArray: Uint8Array<ArrayBuffer>;
  private threshold = 0.02;
  private silenceDuration = 1000; // ms
  private lastVoiceTime = 0;
  private isSpeaking = false;
  private checkInterval: number | null = null;
  private onVoiceStartCallback: (() => void) | null = null;
  private onVoiceEndCallback: (() => void) | null = null;

  constructor(_audioContext: AudioContext, source: MediaStreamAudioSourceNode) {
    this.analyser = _audioContext.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.8;
    source.connect(this.analyser);
    
    this.dataArray = new Uint8Array(this.analyser.frequencyBinCount);
  }

  start(): void {
    this.lastVoiceTime = Date.now();
    this.checkInterval = window.setInterval(() => this.check(), 50);
  }

  stop(): void {
    if (this.checkInterval) {
      clearInterval(this.checkInterval);
      this.checkInterval = null;
    }
  }

  private check(): void {
    this.analyser.getByteFrequencyData(this.dataArray);
    
    let sum = 0;
    for (let i = 0; i < this.dataArray.length; i++) {
      sum += this.dataArray[i];
    }
    const average = sum / this.dataArray.length / 255;
    
    const now = Date.now();
    
    if (average > this.threshold) {
      this.lastVoiceTime = now;
      if (!this.isSpeaking) {
        this.isSpeaking = true;
        this.onVoiceStartCallback?.();
      }
    } else if (this.isSpeaking && now - this.lastVoiceTime > this.silenceDuration) {
      this.isSpeaking = false;
      this.onVoiceEndCallback?.();
    }
  }

  setThreshold(threshold: number): void {
    this.threshold = threshold;
  }

  setSilenceDuration(ms: number): void {
    this.silenceDuration = ms;
  }

  onVoiceStart(callback: () => void): void {
    this.onVoiceStartCallback = callback;
  }

  onVoiceEnd(callback: () => void): void {
    this.onVoiceEndCallback = callback;
  }

  isVoiceDetected(): boolean {
    return this.isSpeaking;
  }

  disconnect(): void {
    this.stop();
    this.analyser.disconnect();
  }
}