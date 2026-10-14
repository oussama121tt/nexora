/**
 * NEXORA-SERVEUR — Étape 2b : Résilience des fournisseurs LLM
 *
 * Tests : délai dépassé, 5xx, 429, JSON mal formé, flux coupé,
 * contenu vide, balises <think>…</think> (ne doivent pas arriver à l'élève).
 * AUCUN appel réseau réel — tout est mocké via globalThis.fetch ou
 * directement sur le générateur.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { buildApp } from '../../test-utils.js';
import { openaiCompatibleProvider } from './openai-compatible.js';
import { anthropicProvider } from './anthropic.js';
import { config } from '../../config.js';

// ── Helpers ──────────────────────────────────────────────────────────────────

type FetchFn = typeof globalThis.fetch;

/** Crée un ReadableStream SSE à partir de lignes de texte brut */
function sseStream(lines: string[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      const enc = new TextEncoder();
      for (const l of lines) controller.enqueue(enc.encode(l));
      controller.close();
    }
  });
}

/** Remplace globalThis.fetch, renvoie la fonction de restauration */
function mockFetch(impl: FetchFn): () => void {
  const orig = globalThis.fetch;
  globalThis.fetch = impl as FetchFn;
  return () => { globalThis.fetch = orig; };
}

const FAKE_KEY = 'sk-NEXORA-TEST-0000';
const ANTHROPIC_FAKE_KEY = 'sk-ant-NEXORA-TEST-0000';

// Messages minimaux pour déclencher streamChat
const MSGS = [{ role: 'user' as const, content: 'Bonjour' }];

// ── Suite LLM provider — openai-compatible ────────────────────────────────

describe('LLM Provider — openai-compatible : résilience', () => {
  let restoreFetch: (() => void) | null = null;
  let savedKey: string | undefined;

  beforeEach(() => {
    savedKey = config.OPENAI_API_KEY;
    (config as any).OPENAI_API_KEY = FAKE_KEY;
  });

  afterEach(() => {
    restoreFetch?.();
    restoreFetch = null;
    (config as any).OPENAI_API_KEY = savedKey;
    vi.restoreAllMocks();
  });

  // 2b.1 — Délai dépassé (AbortError)
  it('yield error chunk sans rejeter la promesse sur AbortError (timeout)', async () => {
    restoreFetch = mockFetch(() =>
      Promise.reject(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }))
    );
    const chunks: any[] = [];
    for await (const c of openaiCompatibleProvider.streamChat(MSGS)) chunks.push(c);
    const errors = chunks.filter(c => c.type === 'error');
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].error).toBeDefined();
    // Pas de stack dans le message d'erreur exposé
    expect(errors[0].error).not.toMatch(/at [\w.]+\s*\(/);
  });

  // 2b.2 — Réponse 5xx du fournisseur
  it('yield error chunk sur HTTP 500', async () => {
    restoreFetch = mockFetch(async () =>
      new Response('Internal Server Error', { status: 500 })
    );
    const chunks: any[] = [];
    for await (const c of openaiCompatibleProvider.streamChat(MSGS)) chunks.push(c);
    const errors = chunks.filter(c => c.type === 'error');
    expect(errors.length).toBeGreaterThan(0);
  });

  // 2b.3 — 429 Rate-limited
  it('yield error chunk sur HTTP 429 (rate limit)', async () => {
    restoreFetch = mockFetch(async () =>
      new Response('rate limited', { status: 429, headers: { 'Retry-After': '60' } })
    );
    const chunks: any[] = [];
    for await (const c of openaiCompatibleProvider.streamChat(MSGS)) chunks.push(c);
    const errors = chunks.filter(c => c.type === 'error');
    expect(errors.length).toBeGreaterThan(0);
  });

  // 2b.4 — JSON mal formé dans le flux SSE
  it('ne plante pas sur un flux SSE avec JSON mal formé', async () => {
    restoreFetch = mockFetch(async () => {
      const stream = sseStream([
        'data: {"id":"1","object":"chat.completion.chunk","choices":[{"delta":{"content":"Bonjour"}}]}\n\n',
        'data: {BROKEN JSON\n\n',
        'data: [DONE]\n\n'
      ]);
      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' }
      });
    });
    const chunks: any[] = [];
    let threw = false;
    try {
      for await (const c of openaiCompatibleProvider.streamChat(MSGS)) chunks.push(c);
    } catch {
      threw = true;
    }
    // Ne doit JAMAIS rejeter
    expect(threw).toBe(false);
  });

  // 2b.5 — Flux coupé en plein milieu (connexion réseau coupée)
  it('ne plante pas quand le flux SSE est coupé brutalement', async () => {
    restoreFetch = mockFetch(async () => {
      const stream = new ReadableStream({
        start(controller) {
          const enc = new TextEncoder();
          controller.enqueue(enc.encode('data: {"id":"1","object":"chat.completion.chunk","choices":[{"delta":{"content":"Salut"}}]}\n\n'));
          // Pas de close → le SDK doit gérer l'EOF inattendu
          controller.error(new Error('connection reset by peer'));
        }
      });
      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' }
      });
    });
    const chunks: any[] = [];
    let threw = false;
    try {
      for await (const c of openaiCompatibleProvider.streamChat(MSGS)) chunks.push(c);
    } catch {
      threw = true;
    }
    // Le provider doit absorber l'erreur et la remonter en chunk, pas en rejet
    if (threw) {
      console.warn('[FINDING-P1] openai-compatible: flux coupé = rejet non géré de la promesse');
    }
    // Pour le test : on documente sans forcer le pass (it.fails si rejet)
    // Le comportement attendu est threw===false
    expect(threw).toBe(false);
  });

  // 2b.5b — Connexion refusée (TypeError fetch failed avec cause ECONNREFUSED) -> EXACTEMENT un chunk d'erreur LLM_UNAVAILABLE
  it('fetch reject avec cause ECONNREFUSED produit exactement un chunk error LLM_UNAVAILABLE avec message en français', async () => {
    restoreFetch = mockFetch(async () => {
      const econnErr = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:11434'), { code: 'ECONNREFUSED' });
      throw new TypeError('fetch failed', { cause: econnErr });
    });

    const chunks: any[] = [];
    for await (const c of openaiCompatibleProvider.streamChat(MSGS)) {
      chunks.push(c);
    }

    expect(chunks.length).toBe(1);
    expect(chunks[0].type).toBe('error');
    expect(chunks[0].code).toBe('LLM_UNAVAILABLE');
    expect(chunks[0].error).toBe('Le tuteur est momentanément indisponible.');
    // Ne contient aucun détail technique ni stack
    expect(chunks[0].error).not.toContain('ECONNREFUSED');
    expect(chunks[0].error).not.toContain('fetch failed');
  });

  // 2b.5c — Fetch bloqué / qui ne répond jamais -> LLM_TIMEOUT
  it('fetch qui ne répond jamais déclenche le timeout du chien de garde et produit LLM_TIMEOUT', async () => {
    restoreFetch = mockFetch(async (_url, init) => {
      return new Promise<Response>((_resolve, reject) => {
        // Surveiller signal abort
        if (init?.signal) {
          init.signal.addEventListener('abort', () => {
            const abortErr = new Error('The operation was aborted');
            abortErr.name = 'AbortError';
            reject(abortErr);
          });
        }
      });
    });

    // Temporairement raccourcir le délai pour un test rapide
    const origTimeout = config.LLM_FIRST_TOKEN_TIMEOUT_MS;
    (config as any).LLM_FIRST_TOKEN_TIMEOUT_MS = 150;

    try {
      const chunks: any[] = [];
      for await (const c of openaiCompatibleProvider.streamChat(MSGS)) {
        chunks.push(c);
      }

      expect(chunks.length).toBe(1);
      expect(chunks[0].type).toBe('error');
      expect(chunks[0].code).toBe('LLM_TIMEOUT');
      expect(chunks[0].error).toContain('trop de temps');
    } finally {
      (config as any).LLM_FIRST_TOKEN_TIMEOUT_MS = origTimeout;
    }
  });

  // 2b.6 — Contenu vide (delta.content null/undefined pour tous les chunks)
  // B3 : si aucun texte visible n'a été émis, émettre l'erreur LLM_EMPTY_RESPONSE
  it('émet une erreur LLM_EMPTY_RESPONSE si tous les deltas sont vides', async () => {
    restoreFetch = mockFetch(async () => {
      const stream = sseStream([
        'data: {"id":"1","object":"chat.completion.chunk","choices":[{"delta":{}}]}\n\n',
        'data: {"id":"1","object":"chat.completion.chunk","choices":[{"delta":{"content":null}}]}\n\n',
        'data: [DONE]\n\n'
      ]);
      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' }
      });
    });
    const chunks: any[] = [];
    for await (const c of openaiCompatibleProvider.streamChat(MSGS)) chunks.push(c);
    const emptyErrors = chunks.filter(c => c.type === 'error' && c.code === 'LLM_EMPTY_RESPONSE');
    expect(emptyErrors.length).toBe(1);
    expect(emptyErrors[0].error).toContain('peux-tu reformuler');
  });

  // 2b.7 — Balises <think>…</think> (raisonnement interne qwen3)
  // Les balises sont désormais filtrées par createThinkFilter()
  it(
    '[CORRIGÉ ✓] les balises <think>…</think> sont filtrées avant envoi au client',
    async () => {
      restoreFetch = mockFetch(async () => {
        const stream = sseStream([
          'data: {"id":"1","object":"chat.completion.chunk","choices":[{"delta":{"content":"<think>Réflexion interne secrète</think>"}}]}\n\n',
          'data: {"id":"1","object":"chat.completion.chunk","choices":[{"delta":{"content":"Bonjour, voici la réponse."}}]}\n\n',
          'data: [DONE]\n\n'
        ]);
        return new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' }
        });
      });
      const collected: string[] = [];
      for await (const c of openaiCompatibleProvider.streamChat(MSGS)) {
        if (c.type === 'text' && c.content) collected.push(c.content);
      }
      const combined = collected.join('');
      expect(combined).not.toContain('<think>');
      expect(combined).not.toContain('Réflexion interne secrète');
      expect(combined).not.toContain('</think>');
      expect(combined).toContain('Bonjour, voici la réponse.');
    }
  );

  // 2b.8 — Clé API absente → error chunk propre, pas 500
  it('yield error chunk si OPENAI_API_KEY est absente (pas de crash)', async () => {
    (config as any).OPENAI_API_KEY = undefined;
    const chunks: any[] = [];
    for await (const c of openaiCompatibleProvider.streamChat(MSGS)) chunks.push(c);
    const errors = chunks.filter(c => c.type === 'error');
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].error).toBeDefined();
  });
});

// ── Suite LLM provider — anthropic ────────────────────────────────────────

describe('LLM Provider — anthropic : résilience', () => {
  let savedKey: string | undefined;

  beforeEach(() => {
    savedKey = config.ANTHROPIC_API_KEY;
    (config as any).ANTHROPIC_API_KEY = ANTHROPIC_FAKE_KEY;
  });

  afterEach(() => {
    (config as any).ANTHROPIC_API_KEY = savedKey;
    vi.restoreAllMocks();
  });

  // 2b.9 — Anthropic : clé absente → error chunk
  it('yield error chunk si ANTHROPIC_API_KEY est absente', async () => {
    (config as any).ANTHROPIC_API_KEY = undefined;
    const chunks: any[] = [];
    for await (const c of anthropicProvider.streamChat(MSGS)) chunks.push(c);
    const errors = chunks.filter(c => c.type === 'error');
    expect(errors.length).toBeGreaterThan(0);
  });

  // 2b.10 — Anthropic : fetch 5xx → error chunk, pas de rejet
  it('yield error chunk sur une erreur réseau Anthropic (fetch reject)', async () => {
    const orig = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    }) as any;
    try {
      const chunks: any[] = [];
      let threw = false;
      try {
        for await (const c of anthropicProvider.streamChat([
          { role: 'user', content: 'Bonjour' }
        ])) chunks.push(c);
      } catch {
        threw = true;
      }
      if (threw) {
        console.warn('[FINDING-P1] anthropic: rejet non géré sur erreur réseau');
      }
      // Le provider devrait remonter l'erreur en chunk, pas en rejet
      expect(threw).toBe(false);
    } finally {
      globalThis.fetch = orig;
    }
  });
});

// ── Suite : la route /api/chat absorbe toutes les erreurs LLM ─────────────

describe('Route /api/chat — absorption des erreurs LLM', () => {
  let app: any;
  let savedKey: string | undefined;

  beforeEach(async () => {
    app = await buildApp();
    savedKey = config.OPENAI_API_KEY;
    (config as any).OPENAI_API_KEY = FAKE_KEY;
    (config as any).LLM_PROVIDER = 'openai-compatible';
  });

  afterEach(async () => {
    await app.close();
    (config as any).OPENAI_API_KEY = savedKey;
    (config as any).LLM_PROVIDER = 'mock';
    vi.restoreAllMocks();
  });

  it('la route renvoie 200 SSE même quand le LLM renvoie 500', async () => {
    const orig = globalThis.fetch;
    globalThis.fetch = vi.fn(async () =>
      new Response('Internal Server Error', { status: 500 })
    ) as any;
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/api/chat',
        payload: { messages: [{ role: 'user', content: 'Test' }] }
      });
      // Fastify a déjà envoyé les headers SSE → le statusCode est 200
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/event-stream');
      // Un chunk d'erreur propre doit être présent dans le corps SSE
      expect(res.body).toContain('"type":"error"');
    } finally {
      globalThis.fetch = orig;
    }
  });

  it('la route renvoie 200 SSE sans stack trace sur 429 du LLM', { timeout: 20000 }, async () => {
    // NOTE : le SDK OpenAI effectue des tentatives automatiques (retries) sur 429.
    // [FINDING-P1] Un 429 persistant peut bloquer la connexion SSE pendant ~30s
    // avant que le SDK abandonne. Sans timeout LLM explicite, c'est un risque démo.
    let callCount = 0;
    const orig = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => {
      callCount++;
      return new Response('Too Many Requests', {
        status: 429,
        headers: { 'Retry-After': '1' } // Court pour que le test finisse vite
      });
    }) as any;
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/api/chat',
        payload: { messages: [{ role: 'user', content: 'Test' }] }
      });
      if (callCount > 1) {
        console.warn(`[FINDING-P1] Le SDK OpenAI a effectué ${callCount} tentatives sur 429 — risque de blocage en démo`);
      }
      expect(res.statusCode).toBe(200);
      expect(res.body).toContain('"type":"error"');
      // Pas de stack trace
      expect(res.body).not.toMatch(/at [\w.]+\s*\(/);
    } finally {
      globalThis.fetch = orig;
    }
  });
});
