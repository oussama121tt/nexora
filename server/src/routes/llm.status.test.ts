import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { buildApp } from '../test-utils.js';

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
});
