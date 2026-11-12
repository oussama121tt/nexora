// FIX.2b (point 5) — vocabulaire de programmation envoyé au fournisseur ; repli si le paramètre est refusé.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { buildApp } from '../test-utils.js';
import { config } from '../config.js';

const AUDIO = Buffer.from('OggS-fake-audio-bytes-for-tests');

vi.mock('../auth/session.js', async (orig) => ({
  ...(await orig<typeof import('../auth/session.js')>()),
  identityOf: async () => ({ ok: true, key: 'vocab-session' }),
}));

describe('dictée : vocabulaire de programmation', () => {
  let app: any;
  const saved = { provider: config.STT_PROVIDER, key: config.OPENAI_API_KEY };
  beforeEach(async () => { app = await buildApp(); });
  afterEach(async () => {
    await app.close();
    (config as any).STT_PROVIDER = saved.provider;
    (config as any).OPENAI_API_KEY = saved.key;
    vi.unstubAllGlobals();
  });

  it('le paramètre prompt contient le vocabulaire (for, while, boucle, indice…)', async () => {
    (config as any).STT_PROVIDER = 'openai-compatible';
    (config as any).OPENAI_API_KEY = 'cle-de-test';
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ text: 'ok' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await app.inject({ method: 'POST', url: '/api/stt', headers: { 'content-type': 'audio/webm' }, body: AUDIO });
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    const form = init.body as FormData;
    const prompt = String(form.get('prompt'));
    for (const word of ['for', 'while', 'boucle', 'indice', 'Python']) expect(prompt).toContain(word);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('fournisseur qui refuse le paramètre prompt (400) : nouvel essai sans prompt', async () => {
    (config as any).STT_PROVIDER = 'openai-compatible';
    (config as any).OPENAI_API_KEY = 'cle-de-test';
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('unknown field prompt', { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ text: 'Bonjour' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await app.inject({ method: 'POST', url: '/api/stt', headers: { 'content-type': 'audio/webm' }, body: AUDIO });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ text: 'Bonjour' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const second = (fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1];
    expect((second.body as FormData).get('prompt')).toBeNull();
  });
});
