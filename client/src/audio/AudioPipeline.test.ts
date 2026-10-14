// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
import { ConversationController } from '../app/ConversationController.js';
import { SpeechPlayer } from './SpeechPlayer.js';

interface FakeSource {
  buffer: AudioBuffer | null;
  onended: (() => void) | null;
  connect(node: unknown): void;
  disconnect(): void;
  start(when: number): void;
  stop(): void;
}

function createFakeAudio() {
  const starts: number[] = [];
  let currentTime = 10;
  const source: FakeSource = {
    buffer: null,
    onended: null,
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: (when: number) => starts.push(when),
    stop: vi.fn()
  };
  const analyser = {
    fftSize: 0,
    smoothingTimeConstant: 0,
    frequencyBinCount: 4,
    connect: vi.fn(),
    disconnect: vi.fn(),
    getByteFrequencyData: (data: Uint8Array) => data.fill(128)
  } as unknown as AnalyserNode;
  const context = {
    state: 'running',
    currentTime,
    destination: {},
    createAnalyser: () => analyser,
    createBufferSource: () => source
  } as unknown as AudioContext;
  const clock = {
    ctx: context,
    resume: vi.fn().mockResolvedValue(true),
    now: vi.fn(() => currentTime),
    onStateChange: vi.fn(),
    isContextRunning: vi.fn(() => true)
  };
  Object.defineProperty(clock, 'ctx', { value: context, writable: true });
  Object.defineProperty(context, 'currentTime', {
    get: () => currentTime
  });
  currentTime = 10;
  return { context, source, starts, clock };
}

describe('audio pipeline', () => {
  it('construit SpeechPlayer sans créer de contexte', () => {
    const onStateChange = vi.fn();
    const clock = {
      ctx: null,
      resume: vi.fn(),
      now: vi.fn(() => 0),
      onStateChange,
      isContextRunning: vi.fn(() => false)
    };

    expect(() => new SpeechPlayer(clock as never)).not.toThrow();
    expect(onStateChange).toHaveBeenCalledOnce();
  });

  it('send appelle resume avant le streaming', async () => {
    const clock = {
      resume: vi.fn().mockResolvedValue(true)
    };
    const queue = {
      on: vi.fn(),
      getLength: vi.fn(() => 0),
      getState: vi.fn(() => []),
      beginConversation: vi.fn(),
      completeConversation: vi.fn(),
      clear: vi.fn(),
    };
    const chatClient = {
      async *streamChat() {
        yield 'Bonjour.';
      }
    };
    const controller = new ConversationController(
      queue as never,
      { setOnSegmentEnd: vi.fn(), stopAll: vi.fn() } as never,
      clock as never,
      {} as never,
      chatClient as never
    );

    await controller.send('Bonjour');

    expect(clock.resume).toHaveBeenCalledOnce();
  });

  it('planifie le segment suivant à la fin du précédent', async () => {
    const fake = createFakeAudio();
    const player = new SpeechPlayer(fake.clock as never);
    const buffer = { duration: 1 } as AudioBuffer;

    await player.schedule({ text: 'un', tags: [], result: { buffer }, id: 1 });
    expect(fake.starts).toEqual([10.05]);

    fake.source.onended?.();
    await player.schedule({ text: 'deux', tags: [], result: { buffer }, id: 2 });

    expect(fake.starts).toEqual([10.05, 11.05]);
    expect(fake.clock.resume).toHaveBeenCalledTimes(2);
  });
});
