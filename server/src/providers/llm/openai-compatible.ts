import OpenAI from 'openai';
import type { LLMProvider, LLMMessage } from './types.js';
import { config } from '../../config.js';

export const openaiCompatibleProvider: LLMProvider = {
  name: 'openai-compatible',
  async *streamChat(messages: LLMMessage[]) {
    if (!config.OPENAI_API_KEY) {
      yield { type: 'error', error: 'OpenAI API key not configured' };
      return;
    }

    const client = new OpenAI({
      apiKey: config.OPENAI_API_KEY,
      baseURL: config.OPENAI_BASE_URL,
      fetch: (url: any, init: any) => globalThis.fetch(url, init)
    });

    try {
      const stream = await client.chat.completions.create({
        model: config.OPENAI_MODEL,
        messages: messages.map(m => ({ role: m.role, content: m.content })),
        stream: true,
        temperature: 0.7,
        max_tokens: 1000
      });

      for await (const chunk of stream) {
        const content = chunk.choices[0]?.delta?.content;
        if (content) {
          yield { type: 'text', content };
        }
      }
      yield { type: 'done' };
    } catch (error) {
      yield { type: 'error', error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }
};