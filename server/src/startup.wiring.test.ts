/**
 * NEXORA-SERVEUR — Tests de câblage au démarrage et validation de la configuration
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { buildApp } from './test-utils.js';
import { envSchema } from './config.js';

describe('Câblage au démarrage et configuration du serveur', () => {
  let app: any;

  beforeEach(async () => {
    app = await buildApp();
  });

  afterEach(async () => {
    await app.close();
  });

  // ── 4a. Routes de santé et d'état ──────────────────────────────────────────

  it('GET /health répond 200 avec status: ok', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body).toEqual({ status: 'ok' });
  });

  it('GET /api/llm/status répond 200 avec diagnostic infaillible', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/llm/status' });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.status).toBe('ok');
    expect(body).toHaveProperty('provider');
    expect(body).toHaveProperty('model');
  });

  // ── 4b. Enregistrement des routes ──────────────────────────────────────────

  it('POST /api/chat est correctement enregistrée (répond avec validation sur body vide)', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/chat', payload: {} });
    // Une route non enregistrée renverrait 404. 400 prouve qu'elle est câblée.
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body);
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  it('POST /api/tts est correctement enregistrée (répond avec validation sur body vide)', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/tts', payload: {} });
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body);
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  it('GET /api/tts/status est correctement enregistrée et répond 200', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/tts/status' });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body).toHaveProperty('configured');
  });

  // ── 4c. Validation de configuration ───────────────────────────────────────

  it('LLM_FIRST_TOKEN_TIMEOUT_MS et LLM_IDLE_TIMEOUT_MS acceptent leurs valeurs par défaut', () => {
    const parsed = envSchema.parse({});
    expect(parsed.LLM_FIRST_TOKEN_TIMEOUT_MS).toBe(20000);
    expect(parsed.LLM_IDLE_TIMEOUT_MS).toBe(12000);
  });

  it('des valeurs personnalisées valides pour les timeouts sont acceptées', () => {
    const parsed = envSchema.parse({
      LLM_FIRST_TOKEN_TIMEOUT_MS: '35000',
      LLM_IDLE_TIMEOUT_MS: '15000'
    });
    expect(parsed.LLM_FIRST_TOKEN_TIMEOUT_MS).toBe(35000);
    expect(parsed.LLM_IDLE_TIMEOUT_MS).toBe(15000);
  });

  it('une valeur non numérique donne une erreur de validation lisible qui n\'imprime aucun secret', () => {
    const secretKey = 'sk-MY-SUPER-SECRET-NEVER-LEAK-KEY-123';
    let caughtError: any = null;

    try {
      envSchema.parse({
        OPENAI_API_KEY: secretKey,
        LLM_FIRST_TOKEN_TIMEOUT_MS: 'not-a-number'
      });
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).not.toBeNull();
    const serialized = JSON.stringify(caughtError);
    // Erreur lisible de validation Zod
    expect(serialized).toContain('Expected number');
    // Le secret ne doit jamais apparaître dans l'erreur
    expect(serialized).not.toContain(secretKey);
  });
});
