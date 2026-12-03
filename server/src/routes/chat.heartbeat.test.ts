// VERIF.2 — LLM local lent : le serveur envoie un signe de vie (commentaire SSE) toutes les 5 s pendant l'attente,
// pour que le navigateur (délai d'inactivité 15 s) ne coupe pas une réponse qui arrive.
import { describe, it, expect, vi } from 'vitest';
import { buildApp } from '../test-utils.js';
import { config } from '../config.js';

describe('chat : signe de vie pendant une génération lente', () => {
  it('commentaire « : attente » avant le premier mot quand le LLM met plus de 5 s', async () => {
    (config as any).LLM_PROVIDER = 'openai-compatible';
    if (!config.OPENAI_API_KEY) (config as any).OPENAI_API_KEY = 'test-dummy-key';
    const app = await buildApp();
    const orig = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => {
      const stream = new ReadableStream({
        async start(c) {
          await new Promise((r) => setTimeout(r, 6000));
          c.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"[emotion:neutral] Bonjour."}}]}\n\n'));
          c.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
          c.close();
        },
      });
      return new Response(stream, { status: 200 });
    }) as any;
    try {
      const res = await app.inject({ method: 'POST', url: '/api/chat', payload: { messages: [{ role: 'user', content: 'Bonjour' }] } });
      const body = res.body;
      expect(body).toContain(': attente');
      expect(body.indexOf(': attente')).toBeLessThan(body.indexOf('Bonjour.'));
    } finally {
      globalThis.fetch = orig;
      await app.close();
      (config as any).LLM_PROVIDER = 'mock';
    }
  }, 20000);
});
