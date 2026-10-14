/**
 * NEXORA-SERVEUR — Tests unitaires du module de résilience (providers/llm/resilience.ts)
 */

import { describe, it, expect } from 'vitest';
import OpenAI from 'openai';
import {
  createThinkFilter,
  sanitizeLlmError,
  emptyResponseError,
  redactSecrets,
  withIdleTimeout
} from './resilience.js';
import type { LLMStreamChunk } from './types.js';

describe('providers/llm/resilience — tests unitaires', () => {
  // ── 1. Filtre think ────────────────────────────────────────────────────────

  describe('createThinkFilter', () => {
    it('laisse passer le texte sans balises think intact', () => {
      const filter = createThinkFilter();
      const out1 = filter.process('Bonjour ! ');
      const out2 = filter.process('Comment vas-tu ?');
      const out3 = filter.flush();
      expect(out1 + out2 + out3).toBe('Bonjour ! Comment vas-tu ?');
      expect(filter.hasVisibleText()).toBe(true);
    });

    it('supprime un bloc think complet dans un seul chunk', () => {
      const filter = createThinkFilter();
      const out = filter.process('<think>Raisonnement interne</think>Bonjour');
      const flush = filter.flush();
      expect(out + flush).toBe('Bonjour');
      expect(filter.hasVisibleText()).toBe(true);
    });

    it('supprime un bloc think découpé sur plusieurs chunks (<thi + nk>abc</th + ink>Bonjour)', () => {
      const filter = createThinkFilter();
      const p1 = filter.process('<thi');
      const p2 = filter.process('nk>abc</th');
      const p3 = filter.process('ink>Bonjour');
      const flush = filter.flush();
      expect(p1 + p2 + p3 + flush).toBe('Bonjour');
      expect(filter.hasVisibleText()).toBe(true);
    });

    it('supprime plusieurs blocs think successifs', () => {
      const filter = createThinkFilter();
      const out = filter.process('<think>p1</think>Un <think>p2</think>Deux');
      const flush = filter.flush();
      expect(out + flush).toBe('Un Deux');
    });

    it('supprime tout le reste si un think n\'est jamais refermé', () => {
      const filter = createThinkFilter();
      const out1 = filter.process('Début <think>Raisonnement infini');
      const out2 = filter.process(' suite...');
      const flush = filter.flush();
      expect(out1 + out2 + flush).toBe('Début ');
    });

    it('signale hasVisibleText() à false si tout le contenu était dans un think', () => {
      const filter = createThinkFilter();
      filter.process('<think>Seulement du raisonnement</think>');
      filter.flush();
      expect(filter.hasVisibleText()).toBe(false);
    });

    it('préserve un début qui ressemble à <think mais n\'en est pas un', () => {
      const filter = createThinkFilter();
      const p1 = filter.process('Si a < b');
      const flush = filter.flush();
      expect(p1 + flush).toBe('Si a < b');
      expect(filter.hasVisibleText()).toBe(true);
    });
  });

  // ── 2. sanitizeLlmError ────────────────────────────────────────────────────

  describe('sanitizeLlmError', () => {
    it('mappe 401 vers LLM_AUTH avec message en français', () => {
      const res = sanitizeLlmError({ status: 401, message: 'Unauthorized: invalid api key sk-12345' });
      expect(res.code).toBe('LLM_AUTH');
      expect(res.error).toBe("Le tuteur n'est pas correctement configuré.");
      expect(res.error).not.toContain('sk-12345');
    });

    it('mappe 403 vers LLM_AUTH', () => {
      const res = sanitizeLlmError({ status: 403, message: 'Forbidden' });
      expect(res.code).toBe('LLM_AUTH');
      expect(res.error).toBe("Le tuteur n'est pas correctement configuré.");
    });

    it('mappe 429 vers LLM_RATE_LIMITED', () => {
      const res = sanitizeLlmError({ status: 429, message: 'Too many requests' });
      expect(res.code).toBe('LLM_RATE_LIMITED');
      expect(res.error).toBe('Trop de demandes, réessaie dans quelques secondes.');
    });

    it('mappe 500 et 503 vers LLM_UNAVAILABLE', () => {
      const res1 = sanitizeLlmError({ status: 500, message: 'Internal Server Error' });
      const res2 = sanitizeLlmError({ status: 503, message: 'Service Unavailable' });
      expect(res1.code).toBe('LLM_UNAVAILABLE');
      expect(res2.code).toBe('LLM_UNAVAILABLE');
      expect(res1.error).toBe('Le tuteur est momentanément indisponible.');
    });

    it('mappe AbortError et timeout vers LLM_TIMEOUT', () => {
      const res1 = sanitizeLlmError(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }));
      const res2 = sanitizeLlmError(new Error('request timeout ETIMEDOUT'));
      expect(res1.code).toBe('LLM_TIMEOUT');
      expect(res2.code).toBe('LLM_TIMEOUT');
      expect(res1.error).toContain('trop de temps');
    });

    it('mappe ECONNREFUSED et ENOTFOUND vers LLM_UNAVAILABLE', () => {
      const res = sanitizeLlmError(new Error('connect ECONNREFUSED 127.0.0.1:11434'));
      expect(res.code).toBe('LLM_UNAVAILABLE');
      expect(res.error).toBe('Le tuteur est momentanément indisponible.');
    });

    it('cas d\'erreur générique vers LLM_STREAM_ERROR', () => {
      const res = sanitizeLlmError(new Error('Unknown weird error'));
      expect(res.code).toBe('LLM_STREAM_ERROR');
      expect(res.error).toBe('Une erreur est survenue pendant la génération.');
    });

    // ── Tests de faux positifs (2b) ──────────────────────────────────────────
    it('faux positif évité : "max_tokens 5000 exceeded" avec statut 400 donne LLM_STREAM_ERROR (pas LLM_UNAVAILABLE)', () => {
      const res = sanitizeLlmError({ status: 400, message: 'max_tokens 5000 exceeded' });
      expect(res.code).toBe('LLM_STREAM_ERROR');
      expect(res.code).not.toBe('LLM_UNAVAILABLE');
    });

    it('faux positif évité : "context length 4010 tokens" sans statut donne LLM_STREAM_ERROR (pas LLM_AUTH)', () => {
      const res = sanitizeLlmError(new Error('context length 4010 tokens'));
      expect(res.code).toBe('LLM_STREAM_ERROR');
      expect(res.code).not.toBe('LLM_AUTH');
    });

    it('erreur réseau avec cause ECONNREFUSED et message "Connection error." donne LLM_UNAVAILABLE', () => {
      const err = new Error('Connection error.');
      (err as any).cause = { code: 'ECONNREFUSED' };
      const res = sanitizeLlmError(err);
      expect(res.code).toBe('LLM_UNAVAILABLE');
      expect(res.error).toBe('Le tuteur est momentanément indisponible.');
    });

    // ── Tests avec les vrais objets du SDK OpenAI et causes imbriquées (Étape 5) ──
    it('vrai objet OpenAI.APIConnectionError avec double imbrication (TypeError fetch failed -> ECONNREFUSED) donne LLM_UNAVAILABLE', () => {
      const err = new OpenAI.APIConnectionError({
        cause: new TypeError('fetch failed', {
          cause: Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:1234'), { code: 'ECONNREFUSED' })
        })
      });
      const res = sanitizeLlmError(err);
      expect(res.code).toBe('LLM_UNAVAILABLE');
      expect(res.error).toBe('Le tuteur est momentanément indisponible.');
    });

    it('vrai objet OpenAI.APIConnectionTimeoutError donne LLM_TIMEOUT', () => {
      const err = new OpenAI.APIConnectionTimeoutError();
      const res = sanitizeLlmError(err);
      expect(res.code).toBe('LLM_TIMEOUT');
      expect(res.error).toContain('trop de temps');
    });

    it('vrai objet OpenAI.APIUserAbortError donne LLM_TIMEOUT', () => {
      const err = new OpenAI.APIUserAbortError();
      const res = sanitizeLlmError(err);
      expect(res.code).toBe('LLM_TIMEOUT');
      expect(res.error).toContain('trop de temps');
    });

    it('OpenAI.APIError.generate(401, ...) donne LLM_AUTH et masque la clé', () => {
      const err = OpenAI.APIError.generate(
        401,
        { message: 'bad key sk-TEST-0123456789' },
        undefined,
        new Headers() as any
      );
      const res = sanitizeLlmError(err);
      expect(res.code).toBe('LLM_AUTH');
      expect(res.error).toBe("Le tuteur n'est pas correctement configuré.");
      expect(res.error).not.toContain('sk-TEST-0123456789');
    });

    it('OpenAI.APIError.generate(429, ...) donne LLM_RATE_LIMITED', () => {
      const err = OpenAI.APIError.generate(429, { message: 'rate limit' }, undefined, new Headers() as any);
      const res = sanitizeLlmError(err);
      expect(res.code).toBe('LLM_RATE_LIMITED');
      expect(res.error).toBe('Trop de demandes, réessaie dans quelques secondes.');
    });

    it('OpenAI.APIError.generate(503, ...) donne LLM_UNAVAILABLE', () => {
      const err = OpenAI.APIError.generate(503, { message: 'overloaded' }, undefined, new Headers() as any);
      const res = sanitizeLlmError(err);
      expect(res.code).toBe('LLM_UNAVAILABLE');
      expect(res.error).toBe('Le tuteur est momentanément indisponible.');
    });

    it('OpenAI.APIError.generate(400, ...) donne LLM_STREAM_ERROR', () => {
      const err = OpenAI.APIError.generate(400, { message: 'bad request' }, undefined, new Headers() as any);
      const res = sanitizeLlmError(err);
      expect(res.code).toBe('LLM_STREAM_ERROR');
      expect(res.error).toBe('Une erreur est survenue pendant la génération.');
    });

    it('AggregateError dont errors[0] porte ECONNREFUSED donne LLM_UNAVAILABLE', () => {
      const inner = Object.assign(new Error('connection refused'), { code: 'ECONNREFUSED' });
      const agg = new AggregateError([inner], 'Multiple errors');
      const res = sanitizeLlmError(agg);
      expect(res.code).toBe('LLM_UNAVAILABLE');
      expect(res.error).toBe('Le tuteur est momentanément indisponible.');
    });

    it('emptyResponseError() renvoie le format et message attendus', () => {
      const res = emptyResponseError();
      expect(res.code).toBe('LLM_EMPTY_RESPONSE');
      expect(res.error).toBe("Je n'ai pas réussi à formuler de réponse, peux-tu reformuler ?");
    });
  });

  // ── 3. redactSecrets ───────────────────────────────────────────────────────

  describe('redactSecrets', () => {
    it('masque les clés ressemblant à sk-... et Bearer ...', () => {
      const raw = 'Error at url with token Bearer abc123456789 and key sk-998877665544332211';
      const clean = redactSecrets(raw);
      expect(clean).not.toContain('sk-998877665544332211');
      expect(clean).not.toContain('abc123456789');
      expect(clean).toContain('[redacted]');
    });
  });

  // ── 4. withIdleTimeout ─────────────────────────────────────────────────────

  describe('withIdleTimeout', () => {
    it('interrompt et émet LLM_TIMEOUT si le premier token tarde trop', async () => {
      const abortController = new AbortController();

      async function* slowGenerator(): AsyncGenerator<LLMStreamChunk, void, unknown> {
        await new Promise((resolve) => setTimeout(resolve, 300));
        yield { type: 'text', content: 'Trop tard' };
      }

      const chunks: LLMStreamChunk[] = [];
      for await (const chunk of withIdleTimeout(slowGenerator(), {
        firstTokenTimeoutMs: 50,
        idleTimeoutMs: 50,
        abortController
      })) {
        chunks.push(chunk);
      }

      expect(abortController.signal.aborted).toBe(true);
      expect(chunks.length).toBe(1);
      expect(chunks[0].type).toBe('error');
      expect(chunks[0].code).toBe('LLM_TIMEOUT');
    });

    it('interrompt et émet LLM_TIMEOUT si le flux devient inactif (idle timeout)', async () => {
      const abortController = new AbortController();

      async function* idleGenerator(): AsyncGenerator<LLMStreamChunk, void, unknown> {
        yield { type: 'text', content: 'Premier chunk immédiat' };
        await new Promise((resolve) => setTimeout(resolve, 300));
        yield { type: 'text', content: 'Deuxième chunk trop tard' };
      }

      const chunks: LLMStreamChunk[] = [];
      for await (const chunk of withIdleTimeout(idleGenerator(), {
        firstTokenTimeoutMs: 200,
        idleTimeoutMs: 50,
        abortController
      })) {
        chunks.push(chunk);
      }

      expect(abortController.signal.aborted).toBe(true);
      expect(chunks.length).toBe(2);
      expect(chunks[0].type).toBe('text');
      expect(chunks[1].type).toBe('error');
      expect(chunks[1].code).toBe('LLM_TIMEOUT');
    });

    it('laisse passer un flux normal sans timeout', async () => {
      async function* normalGenerator(): AsyncGenerator<LLMStreamChunk, void, unknown> {
        yield { type: 'text', content: 'A' };
        yield { type: 'text', content: 'B' };
        yield { type: 'done' };
      }

      const chunks: LLMStreamChunk[] = [];
      for await (const chunk of withIdleTimeout(normalGenerator(), {
        firstTokenTimeoutMs: 1000,
        idleTimeoutMs: 1000
      })) {
        chunks.push(chunk);
      }

      expect(chunks.map(c => c.type)).toEqual(['text', 'text', 'done']);
    });
  });
});
