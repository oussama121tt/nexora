import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { buildApp } from '../test-utils.js';
import { synthesizeWithFallback } from '../providers/tts/index.js';
import type { TTSProvider } from '../providers/tts/types.js';

describe('TTS Routes', () => {
  let app: any;

  beforeEach(async () => {
    app = await buildApp();
  });

  afterEach(async () => {
    await app.close();
  });

  it('returns audio for valid text', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/tts',
      payload: { text: 'Bonjour' }
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.audio).toBeDefined();
    expect(body.mime).toBe('audio/wav');
    expect(body.durationMs).toBeGreaterThan(0);
    expect(body.timing).toBeDefined();
    expect(body.timing.type).toBe('none');
    expect(body.provider).toBe('mock');
    expect(body.fallback).toBe(true);
    expect(body.fallbackReason).toContain('mock');
  });

  it('returns 400 for empty text', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/tts',
      payload: { text: '' }
    });

    expect(response.statusCode).toBe(400);
  });

  it('returns 400 for text too long', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/tts',
      payload: { text: 'x'.repeat(501) }
    });

    expect(response.statusCode).toBe(400);
  });

  it('cache hit returns same audio', async () => {
    // First call
    const response1 = await app.inject({
      method: 'POST',
      url: '/api/tts',
      payload: { text: 'Test cache' }
    });

    // Second call with same text
    const response2 = await app.inject({
      method: 'POST',
      url: '/api/tts',
      payload: { text: 'Test cache' }
    });

    const body1 = JSON.parse(response1.body);
    const body2 = JSON.parse(response2.body);

    expect(body2.cached).toBe(true);
    expect(body1.audio).toBe(body2.audio);
  });

  it('different voice creates different cache entry', async () => {
    const response1 = await app.inject({
      method: 'POST',
      url: '/api/tts',
      payload: { text: 'Test voice', voice: 'voice1' }
    });

    const response2 = await app.inject({
      method: 'POST',
      url: '/api/tts',
      payload: { text: 'Test voice', voice: 'voice2' }
    });

    const body1 = JSON.parse(response1.body);
    const body2 = JSON.parse(response2.body);

    expect(body1.cached).toBe(false);
    expect(body2.cached).toBe(false);
  });

  it('returns explicit fallback metadata when a provider fails', async () => {
    const failingProvider: TTSProvider = {
      name: 'elevenlabs',
      synthesize: async () => {
        throw new Error('ElevenLabs error: 401 invalid key');
      }
    };

    const result = await synthesizeWithFallback(
      'Bonjour',
      undefined,
      { elevenlabs: failingProvider },
      'elevenlabs'
    );

    expect(result.provider).toBe('mock');
    expect(result.fallback).toBe(true);
    expect(result.fallbackReason).toContain('401');
    expect(JSON.stringify(result)).not.toContain('invalid key');
  });

  it('reports effective provider status without exposing a key', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/tts/status' });
    const body = JSON.parse(response.body);

    expect(response.statusCode).toBe(200);
    expect(body.configured).toBe('mock');
    expect(body.hasKey).toBe(false);
    expect(body).not.toHaveProperty('apiKey');
    expect(JSON.stringify(body)).not.toMatch(/sk-|xi-api-key|secret/i);
  });

  it('§2C.24 — statut : ready false sans fournisseur, booléens Piper seulement, aucune valeur sensible', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/tts/status' });
    const body = JSON.parse(response.body);

    expect(body.provider).toBe('mock');
    expect(body.ready).toBe(false);
    expect(body.voice).toBeNull();
    expect(body.piper).toEqual({ pathSet: false, voiceSet: false, ready: false });
    expect(JSON.stringify(body)).not.toMatch(/sk-|xi-api-key|secret/i);
  });
});