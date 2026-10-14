import { describe, it, expect, vi } from 'vitest';
import { ConversationController } from './ConversationController.js';
import { ChatClient } from '../llm/ChatClient.js';
import { SpeechQueue } from '../audio/SpeechQueue.js';
import { SpeechPlayer } from '../audio/SpeechPlayer.js';
import { AudioClock } from '../audio/AudioClock.js';
import { TTSClient } from '../tts/TTSClient.js';
import type { Segment } from './types.js';

/**
 * NEXORA 2C.9d — après « Stop » en pleine parole, l'avatar repasse à idle
 * (gestionnaire 'interrupted' de main.ts), puis un nouveau send() repasse
 * bien par thinking puis speaking.
 */
describe('ConversationController - état avatar après interruption (2C.9d)', () => {
  function setup() {
    const queueHandlers = new Map<string, (...args: unknown[]) => void>();
    const speechQueue = {
      enqueue: vi.fn(),
      completeConversation: vi.fn(),
      beginConversation: vi.fn(),
      clear: vi.fn(),
      on: vi.fn((event: string, cb: (...args: unknown[]) => void) => queueHandlers.set(event, cb)),
    };
    const speechPlayer = { stopAll: vi.fn(), setOnSegmentEnd: vi.fn() };
    const audioClock = { resume: vi.fn().mockResolvedValue(undefined) };
    let reply = 'Bonjour.';
    const chatClient = {
      streamChat: vi.fn().mockImplementation(async function* () {
        yield reply;
      }),
    };

    let state = 'idle';
    const transitions: string[] = [];
    const avatar = {
      setState: vi.fn((s: 'idle' | 'listening' | 'thinking' | 'speaking') => {
        state = s;
        transitions.push(s);
      }),
      setEmotion: vi.fn(),
      getState: () => state,
    };

    const controller = new ConversationController(
      speechQueue as unknown as SpeechQueue,
      speechPlayer as unknown as SpeechPlayer,
      audioClock as unknown as AudioClock,
      {} as unknown as TTSClient,
      chatClient as unknown as ChatClient
    );
    controller.setAvatar(avatar);
    // Même câblage que main.ts (gestionnaire 'interrupted').
    controller.on('interrupted', () => {
      avatar.setState?.('idle');
    });

    const startSegment = (text: string): void => {
      const segment: Segment = { id: 1, text, tags: [], state: 'playing' } as unknown as Segment;
      queueHandlers.get('segmentStart')!(segment);
    };
    return { controller, avatar, transitions, startSegment, setReply: (r: string) => (reply = r) };
  }

  it('Stop pendant la parole : avatar idle ; nouveau send() : thinking puis speaking', async () => {
    const { controller, avatar, transitions, startSegment, setReply } = setup();

    await controller.send('Premier message');
    startSegment('Bonjour.');
    expect(avatar.getState()).toBe('speaking');

    controller.interrupt();
    expect(avatar.getState()).toBe('idle');

    transitions.length = 0;
    setReply('Encore une phrase.');
    await controller.send('Deuxième message');
    expect(avatar.getState()).toBe('thinking');
    startSegment('Encore une phrase.');
    expect(avatar.getState()).toBe('speaking');

    // send() commence par interrupt() (idle), puis thinking, puis speaking.
    expect(transitions).toEqual(['idle', 'thinking', 'speaking']);
  });
});
