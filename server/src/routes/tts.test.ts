import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildApp } from '../test-utils.js';

describe('TTS Routes', () => {
  let app: any;

  beforeEach(async () => {
    const { buildApp } = await import('../test-utils.js');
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
});