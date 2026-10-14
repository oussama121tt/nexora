import { describe, it, expect, vi } from 'vitest';
import { ConversationController } from './app/ConversationController.js';
import type { ChatClient } from './llm/ChatClient.js';

describe('ConversationController History Preservation', () => {
  it('preserves full conversation history across multiple turns', async () => {
    const clock = {
      currentTime: 0,
      resume: vi.fn(async () => {})
    };
    const queue = {
      on: vi.fn(),
      getLength: vi.fn(() => 0),
      getState: vi.fn(() => []),
      beginConversation: vi.fn(),
      completeConversation: vi.fn(),
      enqueue: vi.fn(),
      clear: vi.fn(),
    };

    const capturedCalls: Array<Array<{ role: string; content: string }>> = [];

    const mockChatClient = {
      async *streamChat(messages: Array<{ role: string; content: string }>) {
        capturedCalls.push([...messages]);
        if (messages[messages.length - 1].content.includes('premier')) {
          yield '[emotion:happy] Réponse 1.';
        } else {
          yield '[emotion:neutral] Réponse 2.';
        }
      }
    } as unknown as ChatClient;

    const controller = new ConversationController(
      queue as never,
      { setOnSegmentEnd: vi.fn(), stopAll: vi.fn() } as never,
      clock as never,
      {} as never,
      mockChatClient
    );

    // Turn 1
    await controller.send('Mon premier message');

    expect(capturedCalls.length).toBe(1);
    expect(capturedCalls[0]).toEqual([
      { role: 'user', content: 'Mon premier message' }
    ]);
    expect(controller.getHistory()).toEqual([
      { role: 'user', content: 'Mon premier message' },
      { role: 'assistant', content: 'Réponse 1.' }
    ]);

    // Turn 2
    await controller.send('Mon deuxième message');

    expect(capturedCalls.length).toBe(2);
    expect(capturedCalls[1]).toEqual([
      { role: 'user', content: 'Mon premier message' },
      { role: 'assistant', content: 'Réponse 1.' },
      { role: 'user', content: 'Mon deuxième message' }
    ]);
    expect(controller.getHistory()).toEqual([
      { role: 'user', content: 'Mon premier message' },
      { role: 'assistant', content: 'Réponse 1.' },
      { role: 'user', content: 'Mon deuxième message' },
      { role: 'assistant', content: 'Réponse 2.' }
    ]);
  });
});
