import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { buildApp } from '../test-utils.js';
import { config } from '../config.js';

describe('LLM Status & Health Routes', () => {
  let app: any;

  beforeEach(async () => {
    app = await buildApp();
  });

  afterEach(async () => {
    await app.close();
  });

  it('returns provider, model, and mock status on /api/health', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/health'
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.status).toBe('ok');
    expect(body.provider).toBeDefined();
    expect(body.model).toBeDefined();
    expect(typeof body.mock).toBe('boolean');
  });

  it('returns provider, model, and mock status on /api/llm/status', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/llm/status'
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.provider).toBeDefined();
    expect(body.model).toBeDefined();
    expect(typeof body.mock).toBe('boolean');
  });

  it('returns 200 ready:false (never 500) when the provider is misconfigured', async () => {
    const savedProvider = config.LLM_PROVIDER;
    const savedKey = config.OPENAI_API_KEY;
    (config as { LLM_PROVIDER: string }).LLM_PROVIDER = 'openai-compatible';
    (config as { OPENAI_API_KEY?: string }).OPENAI_API_KEY = undefined;
    try {
      const response = await app.inject({
        method: 'GET',
        url: '/api/llm/status'
      });
      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.body);
      expect(body.provider).toBe('openai-compatible');
      expect(body.ready).toBe(false);
      expect(body.reason).toBe('missing OPENAI_API_KEY');
    } finally {
      (config as { LLM_PROVIDER: string }).LLM_PROVIDER = savedProvider;
      (config as { OPENAI_API_KEY?: string }).OPENAI_API_KEY = savedKey;
    }
  });
});
