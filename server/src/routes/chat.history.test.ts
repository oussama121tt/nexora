import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { openaiCompatibleProvider } from '../providers/llm/openai-compatible.js';
import { config } from '../config.js';
import type { LLMMessage } from '../providers/llm/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

describe('OpenAI-compatible LLM Provider Request Verification', () => {
  let originalFetch: typeof globalThis.fetch;
  let originalBaseUrl: string;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    originalBaseUrl = config.OPENAI_BASE_URL;
    if (!config.OPENAI_API_KEY) {
      (config as any).OPENAI_API_KEY = 'test-dummy-key';
    }
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    (config as any).OPENAI_BASE_URL = originalBaseUrl;
    vi.restoreAllMocks();
  });

  it('sends system prompt, full conversation history, and stream:true', async () => {
    // Base non-Groq : pas de reasoning_effort (stricte compatibilité OpenAI).
    (config as any).OPENAI_BASE_URL = 'https://api.openai.com/v1';
    // Read the expected system prompt from server/prompts/system.fr.md
    const promptPath = join(__dirname, '../../prompts/system.fr.md');
    const systemPromptContent = readFileSync(promptPath, 'utf-8');

    let capturedUrl = '';
    let capturedBody: any = null;

    // Mock global fetch to capture the OpenAI client request
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(url);
      if (init?.body) {
        capturedBody = JSON.parse(init.body as string);
      }

      // Return a minimal valid SSE stream
      const sseChunks = [
        'data: {"id":"1","object":"chat.completion.chunk","choices":[{"delta":{"content":"[emotion:happy] "}}]}\n\n',
        'data: {"id":"1","object":"chat.completion.chunk","choices":[{"delta":{"content":"Bonjour !"}}]}\n\n',
        'data: [DONE]\n\n'
      ];

      const stream = new ReadableStream({
        start(controller) {
          const encoder = new TextEncoder();
          for (const chunk of sseChunks) {
            controller.enqueue(encoder.encode(chunk));
          }
          controller.close();
        }
      });

      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' }
      });
    }) as any;

    const conversationHistory: LLMMessage[] = [
      { role: 'system', content: systemPromptContent },
      { role: 'user', content: 'Bonjour, qui es-tu ?' },
      { role: 'assistant', content: 'Je suis ton tuteur 3D.' },
      { role: 'user', content: 'Donne-moi un plan pour apprendre le ML.' }
    ];

    const receivedChunks: string[] = [];
    for await (const chunk of openaiCompatibleProvider.streamChat(conversationHistory)) {
      if (chunk.type === 'text' && chunk.content) {
        receivedChunks.push(chunk.content);
      }
    }

    // Verify outgoing request URL
    expect(capturedUrl).toContain('/chat/completions');

    // (a) Verify system prompt is sent as first message with content from system.fr.md
    expect(capturedBody).not.toBeNull();
    expect(capturedBody.messages[0].role).toBe('system');
    expect(capturedBody.messages[0].content).toBe(systemPromptContent);

    // (b) Verify full conversation history is preserved and sent
    expect(capturedBody.messages.length).toBe(4);
    expect(capturedBody.messages[1]).toEqual({ role: 'user', content: 'Bonjour, qui es-tu ?' });
    expect(capturedBody.messages[2]).toEqual({ role: 'assistant', content: 'Je suis ton tuteur 3D.' });
    expect(capturedBody.messages[3]).toEqual({ role: 'user', content: 'Donne-moi un plan pour apprendre le ML.' });

    // (c) Verify stream: true
    expect(capturedBody.stream).toBe(true);

    // (d) C5 LOT 2C — latence : max_tokens 220, pas de reasoning hors Groq
    expect(capturedBody.max_tokens).toBe(220);
    expect('reasoning_effort' in capturedBody).toBe(false);

    // Verify chunks were received
    expect(receivedChunks.join('')).toBe('[emotion:happy] Bonjour !');
  });

  it('désactive le thinking qwen3 sur Groq (reasoning_effort none)', async () => {
    (config as any).OPENAI_BASE_URL = 'https://api.groq.com/openai/v1';
    try {
      let capturedBody: any = null;
      globalThis.fetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        if (init?.body) capturedBody = JSON.parse(init.body as string);
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('data: {"id":"1","object":"chat.completion.chunk","choices":[{"delta":{"content":"Bonjour"}}]}\n\n'));
            controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
            controller.close();
          }
        });
        return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
      }) as any;

      for await (const chunk of openaiCompatibleProvider.streamChat([
        { role: 'user', content: 'Bonjour' },
      ])) {
        expect(chunk.type).not.toBe('error');
      }

      expect(capturedBody.reasoning_effort).toBe('none');
      expect(capturedBody.max_tokens).toBe(220);
    } finally {
      (config as any).OPENAI_BASE_URL = 'https://api.openai.com/v1';
    }
  });
});
