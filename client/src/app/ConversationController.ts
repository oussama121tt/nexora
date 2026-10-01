import { TagParser } from '../llm/TagParser.js';
import { SentenceSplitter } from '../llm/SentenceSplitter.js';
import { SegmentBuilder } from './SegmentBuilder.js';
import { SpeechQueue } from '../audio/SpeechQueue.js';
import { SpeechPlayer } from '../audio/SpeechPlayer.js';
import { AudioClock } from '../audio/AudioClock.js';
import { ChatClient } from '../llm/ChatClient.js';
import { TTSClient } from '../tts/TTSClient.js';
import { Segment } from './types.js';
import { AvatarInterface } from '../ui/ChatUI.js';
import { config } from '../config.js';

type ConversationError = Error | { segment: Segment; error: Error };
type EventCallback = (data?: unknown) => void;

interface ConversationEvents {
  userMessage: string;
  assistantText: string;
  segmentStart: Segment;
  segmentEnd: Segment;
  firstSound: { latencyMs: number };
  queueEmpty: undefined;
  error: ConversationError;
  interrupted: undefined;
}

export class ConversationController {
  private speechQueue: SpeechQueue;
  private speechPlayer: SpeechPlayer;
  private audioClock: AudioClock;
  private chatClient: ChatClient;
  private tagParser: TagParser;
  private sentenceSplitter: SentenceSplitter;
  private segmentBuilder: SegmentBuilder;
  private currentAvatar: AvatarInterface | null = null;
  private sendTime = 0;
  private firstSoundTime: number | null = null;
  private eventCallbacks: Map<keyof ConversationEvents, EventCallback[]> = new Map();
  private abortController: AbortController | null = null;
  private history: Array<{ role: 'user' | 'assistant'; content: string }> = [];

  getHistory(): Array<{ role: 'user' | 'assistant'; content: string }> {
    return [...this.history];
  }

  clearHistory(): void {
    this.history = [];
  }

  constructor(
    speechQueue: SpeechQueue,
    speechPlayer: SpeechPlayer,
    audioClock: AudioClock,
    _ttsClient: TTSClient,
    chatClient: ChatClient
  ) {
    this.speechQueue = speechQueue;
    this.speechPlayer = speechPlayer;
    this.audioClock = audioClock;
    this.chatClient = chatClient;

    this.tagParser = new TagParser();
    this.sentenceSplitter = new SentenceSplitter();
    this.segmentBuilder = new SegmentBuilder();

    this.speechQueue.on('segmentStart', (segment) => this.onSegmentStart(segment));
    this.speechQueue.on('segmentEnd', (segment) => this.onSegmentEnd(segment));
    this.speechQueue.on('queueEmpty', () => this.onQueueEmpty());
    this.speechQueue.on('error', (segment, error) => this.onError(segment, error));

  }

  setAvatar(avatar: AvatarInterface): void {
    this.currentAvatar = avatar;
  }

  async send(text: string): Promise<void> {
    await this.audioClock.resume();

    this.sendTime = performance.now();
    this.firstSoundTime = null;

    this.history.push({ role: 'user', content: text });
    if (this.history.length > config.maxHistoryMessages) {
      this.history = this.history.slice(-config.maxHistoryMessages);
    }

    this.emit('userMessage', text);

    if (this.currentAvatar) {
      this.currentAvatar.setState('thinking');
    }

    this.abortController = new AbortController();
    this.speechQueue.beginConversation();

    let assistantText = '';
    try {
      for await (const chunk of this.chatClient.streamChat(this.history, this.abortController.signal)) {
        if (this.abortController.signal.aborted) break;

        for (const event of this.tagParser.write(chunk)) {
          if (event.type === 'text') {
            assistantText += event.value;
            this.emit('assistantText', event.value);
            const sentences = this.sentenceSplitter.write(event.value);
            for (const sentence of sentences) {
              const segment = this.segmentBuilder.build(sentence);
              this.enqueueSegment(segment);
            }
          } else if (event.type === 'tag') {
            this.segmentBuilder.addTag(event);
          }
        }
      }

      this.flushRemaining();
      this.speechQueue.completeConversation();

      if (assistantText.trim()) {
        this.history.push({ role: 'assistant', content: assistantText.trim() });
        if (this.history.length > config.maxHistoryMessages) {
          this.history = this.history.slice(-config.maxHistoryMessages);
        }
      }

    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        this.emit('interrupted');
      } else {
        this.emit('error', error instanceof Error ? error : new Error(String(error)));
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
          this.enqueueSegment(segment);
        }
      }
    }

    const remainingSentence = this.sentenceSplitter.flush();
    if (remainingSentence) {
      const segment = this.segmentBuilder.build(remainingSentence);
      this.enqueueSegment(segment);
    }

    const remainingSegments = this.segmentBuilder.flush();
    for (const segment of remainingSegments) {
      this.enqueueSegment(segment);
    }
  }

  private enqueueSegment(segment: Pick<Segment, 'text' | 'tags'>): void {
    if (!segment.text.trim()) return;
    this.speechQueue.enqueue({
      id: Date.now() + Math.random(),
      text: segment.text,
      tags: segment.tags,
      state: 'pending'
    });
  }

  private onSegmentStart(segment: Segment): void {
    if (this.firstSoundTime === null) {
      this.firstSoundTime = performance.now();
      this.emit('firstSound', { latencyMs: this.firstSoundTime! - this.sendTime });
    }

    if (this.currentAvatar) {
      this.currentAvatar.setState('speaking');
    }
    this.emit('segmentStart', segment);
  }

  private onSegmentEnd(segment: Segment): void {
    this.emit('segmentEnd', segment);
  }

  private onQueueEmpty(): void {
    if (this.currentAvatar) {
      this.currentAvatar.setState('idle');
    }
    this.emit('queueEmpty');
  }

  private onError(segment: Segment, error: Error): void {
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

  on<K extends keyof ConversationEvents>(event: K, callback: (data: ConversationEvents[K]) => void): void {
    const callbacks = this.eventCallbacks.get(event) ?? [];
    callbacks.push(callback as EventCallback);
    this.eventCallbacks.set(event, callbacks);
  }

  private emit<K extends keyof ConversationEvents>(event: K, data?: ConversationEvents[K]): void {
    const callbacks = this.eventCallbacks.get(event);
    if (callbacks) {
      for (const cb of callbacks) {
        try { cb(data); } catch (e) { console.error('Event callback error:', e); }
      }
    }
  }
}