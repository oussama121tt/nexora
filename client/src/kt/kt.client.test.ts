import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { getSessionId, resetSessionIdForTests, SESSION_KEY } from './session.js';
import { ktApi, KtUnavailableError } from './ktApi.js';

describe('identifiant de session KT', () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetSessionIdForTests();
  });

  it('crée un identifiant, le garde dans localStorage et le réutilise', () => {
    const first = getSessionId();
    expect(first).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(window.localStorage.getItem(SESSION_KEY)).toBe(first);
    resetSessionIdForTests();
    expect(getSessionId()).toBe(first);
  });

  it('fonctionne sans localStorage (stockage bloqué)', () => {
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const setSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    try {
      const id = getSessionId();
      expect(id).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
      expect(getSessionId()).toBe(id);
    } finally {
      spy.mockRestore();
      setSpy.mockRestore();
    }
  });
});

describe('client API KT', () => {
  let original: typeof fetch;
  beforeEach(() => {
    original = globalThis.fetch;
    window.localStorage.clear();
    resetSessionIdForTests();
  });
  afterEach(() => {
    globalThis.fetch = original;
    vi.restoreAllMocks();
  });

  it('envoie l’en-tête de session et renvoie le JSON', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ worked: [], gaps: [], strengths: [] }), { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const profile = await ktApi.profile();
    expect(profile).toEqual({ worked: [], gaps: [], strengths: [] });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/kt/profile');
    expect((init.headers as Record<string, string>)['x-nexora-session']).toBe(getSessionId());
  });

  it('503 du serveur -> KtUnavailableError (message « service KT arrêté » côté panneau)', async () => {
    globalThis.fetch = vi.fn(async () => new Response('{"error":"service KT indisponible"}', { status: 503 })) as unknown as typeof fetch;
    await expect(ktApi.answer('Ratio', false)).rejects.toBeInstanceOf(KtUnavailableError);
  });

  it('503 reason "timeout" -> KtUnavailableError.reason = timeout (panneau : service lent)', async () => {
    globalThis.fetch = vi.fn(async () => new Response('{"error":"service KT indisponible","reason":"timeout"}', { status: 503 })) as unknown as typeof fetch;
    const err = await ktApi.answer('Ratio', false).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(KtUnavailableError);
    expect((err as KtUnavailableError).reason).toBe('timeout');
  });

  it('503 reason "unreachable" -> KtUnavailableError.reason = unreachable (panneau : service arrêté)', async () => {
    globalThis.fetch = vi.fn(async () => new Response('{"error":"service KT indisponible","reason":"unreachable"}', { status: 503 })) as unknown as typeof fetch;
    const err = await ktApi.answer('Ratio', false).catch((e: unknown) => e);
    expect((err as KtUnavailableError).reason).toBe('unreachable');
  });

  it('autre erreur -> message du serveur', async () => {
    globalThis.fetch = vi.fn(async () => new Response('{"error":"compétence inconnue"}', { status: 400 })) as unknown as typeof fetch;
    await expect(ktApi.predict('X')).rejects.toThrow('compétence inconnue');
  });
});
