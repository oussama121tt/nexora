// VERIF.1 — la synthèse vocale demande un compte (ou une session de démonstration si le mode démo est autorisé).
import { describe, it, expect, vi } from 'vitest';
import Fastify from 'fastify';

vi.mock('../kt/runtime.js', () => ({ allowAnonymous: false, sessionDeps: { auth: null, allowAnonymous: false } }));

describe('POST /api/tts sans compte, mode démo fermé', () => {
  it('401, rien n’est synthétisé', async () => {
    const { ttsRoutes } = await import('./tts.js');
    const app = Fastify();
    await app.register(ttsRoutes, { prefix: '/api' });
    const r = await app.inject({ method: 'POST', url: '/api/tts', payload: { text: 'Bonjour' } });
    expect(r.statusCode).toBe(401);
    expect(r.json().code).toBe('UNAUTHENTICATED');
    await app.close();
  });
});
