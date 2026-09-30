import Anthropic from '@anthropic-ai/sdk';
import type { LLMProvider, LLMMessage } from './types.js';
import { config } from '../../config.js';

export const anthropicProvider: LLMProvider = {
  name: 'anthropic',
  async *streamChat(messages: LLMMessage[]) {
    if (!config.ANTHROPIC_API_KEY) {
      yield { type: 'error', error: 'Anthropic API key not configured' };
      return;
    }

    const client = new Anthropic({ apiKey: config.ANTHROPIC_API_KEY });

    const systemMessage = messages.find(m => m.role === 'system');
    const chatMessages = messages.filter(m => m.role !== 'system') as { role: 'user' | 'assistant', content: string }[];

    try {
      const stream = await client.messages.create({
        model: config.ANTHROPIC_MODEL,
        max_tokens: 1000,
        temperature: 0.7,
        system: systemMessage?.content,
        messages: chatMessages.map(m => ({ role: m.role, content: m.content })),
        stream: true
      });

      for await (const chunk of stream) {
        if (chunk.type === 'content_block_delta' && chunk.delta.type === 'text_delta') {
          yield { type: 'text', content: chunk.delta.text };
        }
      }
      yield { type: 'done' };
    } catch (error) {
      yield { type: 'error', error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }
};