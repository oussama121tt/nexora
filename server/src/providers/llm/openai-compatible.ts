import OpenAI from 'openai';
import type { LLMProvider, LLMMessage, LLMStreamChunk } from './types.js';
import { config } from '../../config.js';
import { keepAliveField } from './keepAlive.js';
import {
  createThinkFilter,
  sanitizeLlmError,
  emptyResponseError,
  withIdleTimeout,
  redactSecrets
} from './resilience.js';

export const openaiCompatibleProvider: LLMProvider = {
  name: 'openai-compatible',
  async *streamChat(messages: LLMMessage[], opts: { temperature?: number } = {}): AsyncGenerator<LLMStreamChunk, void, unknown> {
    if (!config.OPENAI_API_KEY) {
      const sanitized = sanitizeLlmError(new Error('api key not configured'));
      yield { type: 'error', code: sanitized.code, error: sanitized.error };
      return;
    }

    const abortController = new AbortController();

    async function* rawStream(): AsyncGenerator<LLMStreamChunk, void, unknown> {
      const client = new OpenAI({
        apiKey: config.OPENAI_API_KEY,
        baseURL: config.OPENAI_BASE_URL,
        timeout: config.LLM_FIRST_TOKEN_TIMEOUT_MS,
        maxRetries: 1,
        fetch: (url: any, init: any) => globalThis.fetch(url, init)
      });

      const thinkFilter = createThinkFilter();

      try {
        const isGroq = (config.OPENAI_BASE_URL ?? '').includes('groq');
        const body = {
          model: config.OPENAI_MODEL,
          messages: messages.map(m => ({ role: m.role, content: m.content })),
          stream: true as const,
          temperature: opts.temperature ?? 0.7,
          max_tokens: 220,
          ...keepAliveField(config.OPENAI_BASE_URL, config.LLM_KEEP_ALIVE),
        };

        const stream = isGroq
          ? await client.chat.completions.create({
              ...body,
              reasoning_effort: 'none',
            } as unknown as typeof body, { signal: abortController.signal })
          : await client.chat.completions.create(body, { signal: abortController.signal });

        for await (const chunk of stream) {
          const content = chunk.choices[0]?.delta?.content;
          if (content) {
            const filtered = thinkFilter.process(content);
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
          console.error('[OpenAI error]', redactSecrets(rawMsg));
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