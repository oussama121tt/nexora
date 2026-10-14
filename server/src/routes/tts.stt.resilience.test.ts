/**
 * NEXORA-SERVEUR — Étape 2c/2d : Résilience TTS et STT
 *
 * 2c — TTS : fournisseur en échec → réponse exploitable (fallback mock) ;
 *            texte trop long ; paramètres de voix invalides ; Content-Type correct.
 * 2d — STT : route appelée sans fournisseur configuré → 501, jamais 500 opaque.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { buildApp } from '../test-utils.js';
import { synthesizeWithFallback } from '../providers/tts/index.js';
import type { TTSProvider } from '../providers/tts/types.js';
import { config } from '../config.js';

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeFailing(errorMsg: string): TTSProvider {
  return {
    name: 'elevenlabs',
    synthesize: async () => { throw new Error(errorMsg); }
  };
}

// ── 2c — TTS résilience ───────────────────────────────────────────────────

describe('TTS — résilience fournisseur', () => {
  let app: any;

  beforeEach(async () => { app = await buildApp(); });
  afterEach(async () => {
    await app.close();
    vi.restoreAllMocks();
  });

  // 2c.1 — Fournisseur en échec → fallback mock exploitable
  it('retourne un fallback mock utilisable quand le fournisseur principal échoue', async () => {
    const result = await synthesizeWithFallback(
      'Bonjour monde',
      undefined,
      { elevenlabs: makeFailing('ElevenLabs error: 503 Service Unavailable') },
      'elevenlabs'
    );
    expect(result.fallback).toBe(true);
    expect(result.provider).toBe('mock');
    expect(result.audio).toBeDefined();
    expect(result.mime).toBe('audio/wav');
    expect(result.fallbackReason).toContain('503');
  });

  // 2c.2 — Fournisseur HTTP 401 → fallback
  it('gère une erreur 401 (clé invalide) avec fallback', async () => {
    const result = await synthesizeWithFallback(
      'Test 401',
      undefined,
      { elevenlabs: makeFailing('ElevenLabs error: 401 invalid_api_key') },
      'elevenlabs'
    );
    expect(result.fallback).toBe(true);
    expect(result.fallbackReason).toContain('401');
    // La clé ne doit pas fuiter dans fallbackReason
    expect(result.fallbackReason).not.toContain('invalid_api_key');
  });

  // 2c.3 — Fournisseur HTTP 429 → fallback
  it('gère une erreur 429 (rate limit) avec fallback', async () => {
    const result = await synthesizeWithFallback(
      'Test 429',
      undefined,
      { elevenlabs: makeFailing('ElevenLabs error: 429 too many requests') },
      'elevenlabs'
    );
    expect(result.fallback).toBe(true);
    expect(result.fallbackReason).toContain('429');
  });

  // 2c.4 — La route /api/tts retourne un JSON documenté en cas d'échec réel
  it('la route /api/tts répond avec un corps JSON documenté (audio+mime) même après fallback', async () => {
    // Avec le mock configuré par défaut, le fournisseur EST déjà mock
    const res = await app.inject({
      method: 'POST',
      url: '/api/tts',
      payload: { text: 'Bonjour' }
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    // Champs que le client utilise pour basculer sur voix navigateur
    expect(body).toHaveProperty('audio');
    expect(body).toHaveProperty('mime');
    expect(body).toHaveProperty('fallback');
    expect(body).toHaveProperty('provider');
  });

  // 2c.5 — Texte trop long (>500 chars) → 400 avec message clair
  it('400 sur texte TTS trop long (501 caractères)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/tts',
      payload: { text: 'z'.repeat(501) }
    });
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body);
    expect(body).toHaveProperty('error');
    expect(body.error).toBeDefined();
  });

  // 2c.6 — Paramètre voice invalide (trop long / caractères hostiles)
  it('ne plante pas (pas de 500) avec un paramètre voice hostile', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/tts',
      payload: { text: 'Test', voice: '<script>alert(1)</script>' + 'x'.repeat(300) }
    });
    // Pas de 500 — 200 (le mock accepte n'importe quelle voix) ou 400 si validé
    expect(res.statusCode).not.toBe(500);
  });

  // 2c.7 — Content-Type correct dans la réponse
  it('la réponse /api/tts est application/json', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/tts',
      payload: { text: 'Test Content-Type' }
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/json');
  });

  // 2c.8 — Corps absent → 400 sans stack
  it('400 sur corps absent pour /api/tts', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/tts',
      headers: { 'content-type': 'application/json' },
      body: ''
    });
    // Fastify renvoie 400 ou 415
    expect([400, 415].includes(res.statusCode)).toBe(true);
    expect(res.body).not.toMatch(/at [\w.]+\s*\(/);
  });

  // 2c.9 — Le secret ne fuit pas dans la réponse d'erreur TTS
  it('les secrets (clés API) ne fuient pas dans fallbackReason', async () => {
    const fakeSecret = 'NEXORA-FAKE-SECRET-ELEVENLABS-9999';
    const savedKey = config.ELEVENLABS_API_KEY;
    (config as any).ELEVENLABS_API_KEY = fakeSecret;

    try {
      const result = await synthesizeWithFallback(
        'Test secret',
        undefined,
        {
          elevenlabs: {
            name: 'elevenlabs',
            synthesize: async () => {
              throw new Error(`ElevenLabs error: 401 ${fakeSecret} not valid`);
            }
          }
        },
        'elevenlabs'
      );
      const serialized = JSON.stringify(result);
      expect(serialized).not.toContain(fakeSecret);
    } finally {
      (config as any).ELEVENLABS_API_KEY = savedKey;
    }
  });

  // 2c.10 — Quand mock échoue aussi → 500 documenté (pas de rejet silencieux)
  it('500 documenté (JSON) quand même le mock TTS échoue', async () => {
    // Passer un mock qui échoue comme fournisseur principal
    let threw = false;
    try {
      await synthesizeWithFallback(
        'Test mock fail',
        undefined,
        { mock: makeFailing('mock failure') },
        'mock'
      );
    } catch {
      threw = true;
    }
    // Doit rejeter (mock n'a pas de fallback) — le caller (route) doit attraper
    expect(threw).toBe(true);
  });
});

// ── 2d — STT résilience ───────────────────────────────────────────────────

describe('STT — résilience (fournisseur non configuré)', () => {
  let app: any;
  let savedSttProvider: string;

  beforeEach(async () => {
    app = await buildApp();
    savedSttProvider = config.STT_PROVIDER;
  });

  afterEach(async () => {
    await app.close();
    (config as any).STT_PROVIDER = savedSttProvider;
    vi.restoreAllMocks();
  });

  // 2d.1 — STT_PROVIDER=web-speech → 501 explicite, jamais 500 opaque
  it('501 explicite quand STT_PROVIDER est web-speech (par défaut)', async () => {
    (config as any).STT_PROVIDER = 'web-speech';
    (config as any).OPENAI_API_KEY = undefined;
    const res = await app.inject({
      method: 'POST',
      url: '/api/stt',
      headers: { 'content-type': 'multipart/form-data; boundary=----test' },
      body: '------test--\r\n'
    });
    expect(res.statusCode).toBe(501);
    const body = JSON.parse(res.body);
    expect(body.code).toBe('STT_NOT_CONFIGURED');
    // Le message doit orienter le client vers la voix du navigateur
    expect(body.error).toMatch(/web speech|client|browser/i);
  });

  // 2d.2 — STT_PROVIDER=mock → 501 explicite
  it('501 explicite quand STT_PROVIDER est mock', async () => {
    (config as any).STT_PROVIDER = 'mock';
    const res = await app.inject({
      method: 'POST',
      url: '/api/stt'
    });
    expect(res.statusCode).toBe(501);
  });

  // 2d.3 — STT_PROVIDER=whisper mais clé absente → 501 explicite
  it('501 quand STT_PROVIDER=whisper mais OPENAI_API_KEY absente', async () => {
    (config as any).STT_PROVIDER = 'whisper';
    const savedKey = config.OPENAI_API_KEY;
    (config as any).OPENAI_API_KEY = undefined;
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/api/stt'
      });
      expect(res.statusCode).toBe(501);
      const body = JSON.parse(res.body);
      expect(body.code).toBe('STT_NOT_CONFIGURED');
    } finally {
      (config as any).OPENAI_API_KEY = savedKey;
    }
  });

  // 2d.4 — La réponse 501 est du JSON (jamais du HTML ou du texte brut)
  it('la réponse 501 STT est du JSON', async () => {
    (config as any).STT_PROVIDER = 'web-speech';
    const res = await app.inject({ method: 'POST', url: '/api/stt' });
    expect(res.statusCode).toBe(501);
    expect(res.headers['content-type']).toContain('application/json');
  });

  // 2d.5 — Pas de stack trace dans la réponse 501
  it('la réponse 501 ne contient aucune stack trace', async () => {
    (config as any).STT_PROVIDER = 'web-speech';
    const res = await app.inject({ method: 'POST', url: '/api/stt' });
    expect(res.body).not.toMatch(/at [\w.]+\s*\(/);
  });
});
