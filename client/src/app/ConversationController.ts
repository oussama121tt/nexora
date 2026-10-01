import { TagParser } from '../llm/TagParser.js';
import { SentenceSplitter } from '../llm/SentenceSplitter.js';
import { SegmentBuilder } from './SegmentBuilder.js';

export class ConversationController {
  private speechQueue: any;
  private speechPlayer: any;
  private audioClock: any;
  private chatClient: any;
  private tagParser: any;
  private sentenceSplitter: any;
  private segmentBuilder: any;
  private currentAvatar: any = null;
  private sendTime = 0;
  private firstSoundTime: number | null = null;
  private eventCallbacks: Map<string, EventCallback[]> = new Map();
  private abortController: AbortController | null = null;

  constructor(
    speechQueue: any,
    speechPlayer: any,
    audioClock: any,
    _ttsClient: any,
    chatClient: any
  ) {
    this.speechQueue = speechQueue;
    this.speechPlayer = speechPlayer;
    this.audioClock = audioClock;
    this.chatClient = chatClient;

    this.tagParser = new TagParser();
    this.sentenceSplitter = new SentenceSplitter();
    this.segmentBuilder = new SegmentBuilder();

    this.speechQueue.on('segmentStart', (segment: any) => this.onSegmentStart(segment));
    this.speechQueue.on('segmentEnd', (segment: any) => this.onSegmentEnd(segment));
    this.speechQueue.on('queueEmpty', () => this.onQueueEmpty());
    this.speechQueue.on('error', (segment: any, error: Error) => this.onError(segment, error));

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

    this.abortController = new AbortController();

    try {
      for await (const chunk of this.chatClient.streamChat(this.abortController.signal)) {
        if (this.abortController.signal.aborted) break;

        for (const event of this.tagParser.write(chunk)) {
          if (event.type === 'text') {
            this.emit('assistantText', event.value);
            const sentences = this.sentenceSplitter.write(event.value);
            for (const sentence of sentences) {
              const segment = this.segmentBuilder.build(sentence);
              this.speechQueue.enqueue({
                id: Date.now() + Math.random(),
                text: segment.text,
                tags: segment.tags,
                state: 'pending'
              });
            }
          } else if (event.type === 'tag') {
            this.segmentBuilder.addTag(event);
          }
        }
      }

      this.flushRemaining();

      if (this.speechQueue.getLength() === 0) {
        this.onQueueEmpty();
      }

    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        this.emit('interrupted');
      } else {
        this.emit('error', error);
      }
    } finally {
      this.abortController = null;
    }
  }

  private flushRemaining(): void {
    const remainingTags = this.tagParser.flush();
    for (const event of remainingTags) {
      if (event.type === 'text') {
        const sentences = this.sentenceSplitter.write(event.value);
        for (const sentence of sentences) {
          const segment = this.segmentBuilder.build(sentence);
          this.speechQueue.enqueue({
            id: Date.now() + Math.random(),
            text: segment.text,
            tags: segment.tags,
            state: 'pending'
          });
        }
      }
    }

    const remainingSentence = this.sentenceSplitter.flush();
    if (remainingSentence) {
      const segment = this.segmentBuilder.build(remainingSentence);
      this.speechQueue.enqueue({
        id: Date.now() + Math.random(),
        text: segment.text,
        tags: segment.tags,
        state: 'pending'
      });
    }

    const remainingSegments = this.segmentBuilder.flush();
    for (const segment of remainingSegments) {
      this.speechQueue.enqueue({
        id: Date.now() + Math.random(),
        text: segment.text,
        tags: segment.tags,
        state: 'pending'
      });
    }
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

  interrupt(): void {
    if (this.abortController) {
      this.abortController.abort();
    }
    this.speechQueue.clear();
    this.speechPlayer.stopAll();
    this.emit('interrupted');
  }

  getMetrics() {
    return {
      firstSoundLatencyMs: this.firstSoundTime ? this.firstSoundTime - this.sendTime : null,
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