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

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    if (!config.OPENAI_API_KEY) {
      (config as any).OPENAI_API_KEY = 'test-dummy-key';
    }
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('sends system prompt, full conversation history, and stream:true', async () => {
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

    // Verify chunks were received
    expect(receivedChunks.join('')).toBe('[emotion:happy] Bonjour !');
  });
});
