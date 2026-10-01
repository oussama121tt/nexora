export class ConversationController {
  private speechQueue: any;
  private speechPlayer: any;
  private audioClock: any;
  
  private currentAvatar: any = null;
  private sendTime = 0;
  private firstSoundTime: number | null = null;
  private eventCallbacks: Map<string, EventCallback[]> = new Map();

  constructor(
    speechQueue: any,
    speechPlayer: any,
    audioClock: any
  ) {
    this.speechQueue = speechQueue;
    this.speechPlayer = speechPlayer;
    this.audioClock = audioClock;
    
    this.speechQueue.on('segmentStart', (segment: any) => this.onSegmentStart(segment));
    this.speechQueue.on('segmentEnd', (segment: any) => this.onSegmentEnd(segment));
    this.speechQueue.on('queueEmpty', () => this.onQueueEmpty());
    this.speechQueue.on('error', (segment: any, error: Error) => this.onError(segment, error));
    
    this.speechPlayer.setOnSegmentEnd(() => this.onSpeechSegmentEnd());
  }

  setAvatar(avatar: any): void {
    this.currentAvatar = avatar;
  }

  async send(text: string): Promise<void> {
    await this.audioClock.resume();
    
    this.sendTime = performance.now();
    this.firstSoundTime = null;
    
    this.emit('userMessage', text);
    
    if (this.currentAvatar) {
      this.currentAvatar.setState('thinking');
    }
    
    try {
      for await (const chunk of this.streamChat()) {
        this.emit('assistantText', chunk);
      }
      
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        this.emit('interrupted');
      } else {
        this.emit('error', error);
      }
    }
  }

  private async *streamChat(): AsyncGenerator<string> {
    yield '[emotion:happy][gesture:wave] Bonjour ! Comment puis-je t\'aider ?';
  }

  private onSegmentStart(segment: any): void {
    if (this.firstSoundTime === null) {
      this.firstSoundTime = performance.now();
      this.emit('firstSound', { latencyMs: this.firstSoundTime! - this.sendTime });
    }
    
    if (this.currentAvatar) {
      this.currentAvatar.setState('speaking');
    }
    this.emit('segmentStart', segment);
  }

  private onSegmentEnd(segment: any): void {
    this.emit('segmentEnd', segment);
  }

  private onQueueEmpty(): void {
    if (this.currentAvatar) {
      this.currentAvatar.setState('idle');
    }
    this.emit('queueEmpty');
  }

  private onError(segment: any, error: Error): void {
    console.error('Speech synthesis error:', error);
    this.emit('error', { segment, error });
  }

  private onSpeechSegmentEnd(): void {
  }

  interrupt(): void {
    this.emit('interrupted');
  }

  getMetrics() {
    return {
      firstSoundLatencyMs: 0,
      isStreaming: false,
      queueLength: 0,
      queueState: []
    };
  }

  on(event: string, callback: EventCallback): void {
    if (!this.eventCallbacks.has(event)) {
      this.eventCallbacks.set(event, []);
    }
    this.eventCallbacks.get(event)!.push(callback);
  }

  private emit(event: string, data?: any): void {
    const callbacks = this.eventCallbacks.get(event);
    if (callbacks) {
      for (const cb of callbacks) {
        try { cb(data); } catch (e) { console.error('Event callback error:', e); }
      }
    }
  }
}

type EventCallback = (data?: any) => void;