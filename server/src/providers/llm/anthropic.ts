import Anthropic from '@anthropic-ai/sdk';
import type { LLMProvider, LLMMessage, LLMStreamChunk } from './types.js';
import { config } from '../../config.js';
import {
  createThinkFilter,
  sanitizeLlmError,
  emptyResponseError,
  withIdleTimeout,
  redactSecrets
} from './resilience.js';

export const anthropicProvider: LLMProvider = {
  name: 'anthropic',
  async *streamChat(messages: LLMMessage[], opts: { temperature?: number } = {}): AsyncGenerator<LLMStreamChunk, void, unknown> {
    if (!config.ANTHROPIC_API_KEY) {
      const sanitized = sanitizeLlmError(new Error('api key not configured'));
      yield { type: 'error', code: sanitized.code, error: sanitized.error };
      return;
    }

    const abortController = new AbortController();

    async function* rawStream(): AsyncGenerator<LLMStreamChunk, void, unknown> {
      const client = new Anthropic({
        apiKey: config.ANTHROPIC_API_KEY,
        timeout: config.LLM_FIRST_TOKEN_TIMEOUT_MS,
        maxRetries: 1
      });

      const thinkFilter = createThinkFilter();
      const systemMessage = messages.find(m => m.role === 'system');
      const chatMessages = messages.filter(m => m.role !== 'system') as { role: 'user' | 'assistant', content: string }[];

      try {
        const stream = await client.messages.create({
          model: config.ANTHROPIC_MODEL,
          max_tokens: 1000,
          temperature: opts.temperature ?? 0.7,
          system: systemMessage?.content,
          messages: chatMessages.map(m => ({ role: m.role, content: m.content })),
          stream: true
        }, { signal: abortController.signal });

        for await (const chunk of stream) {
          if (chunk.type === 'content_block_delta' && chunk.delta.type === 'text_delta') {
            const filtered = thinkFilter.process(chunk.delta.text);
            if (filtered) {
              yield { type: 'text', content: filtered };
            }
          }
        }

        const flushRemaining = thinkFilter.flush();
        if (flushRemaining) {
          yield { type: 'text', content: flushRemaining };
        }

        if (!thinkFilter.hasVisibleText()) {
          const emptyErr = emptyResponseError();
          yield {
            type: 'error',
            code: emptyErr.code,
            error: emptyErr.error
          };
          return;
        }

        yield { type: 'done' };
      } catch (error) {
        if (typeof console !== 'undefined' && console.error) {
          const rawMsg = error instanceof Error ? error.message : String(error);
          console.error('[Anthropic error]', redactSecrets(rawMsg));
        }
        const sanitized = sanitizeLlmError(error);
        yield { type: 'error', code: sanitized.code, error: sanitized.error };
      }
    }

    yield* withIdleTimeout(rawStream(), {
      firstTokenTimeoutMs: config.LLM_FIRST_TOKEN_TIMEOUT_MS,
      idleTimeoutMs: config.LLM_IDLE_TIMEOUT_MS,
      abortController
    });
  }
};