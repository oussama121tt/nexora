// SYNC.4 — lecture de session partagée : un seul GET /api/auth/get-session par chargement de page.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { accountApi, oublierSession } from './accountApi.js';

const user = { id: 'u1', name: 'Étudiant', email: 'e@x.test', role: 'student', banned: false };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('accountApi.me : cache de session partagé', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    oublierSession();
    fetchMock = vi.fn(async (path: string) => (path === '/api/auth/get-session' ? json({ user }) : json({})));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const sessionCalls = () => fetchMock.mock.calls.filter(([p]) => p === '/api/auth/get-session').length;

  it('garde, menu et page : trois appels simultanés, une seule requête', async () => {
    const [a, b, c] = await Promise.all([accountApi.me(), accountApi.me(), accountApi.me()]);
    expect(a).toEqual({ id: 'u1', name: 'Étudiant', email: 'e@x.test', role: 'student' });
    expect(b).toBe(a);
    expect(c).toBe(a);
    await accountApi.me();
    expect(sessionCalls()).toBe(1);
  });

  it('fresh : relecture forcée (après connexion)', async () => {
    await accountApi.me();
    await accountApi.me({ fresh: true });
    expect(sessionCalls()).toBe(2);
  });

  it('déconnexion : la session suivante est relue', async () => {
    await accountApi.me();
    await accountApi.signOut();
    await accountApi.me();
    expect(sessionCalls()).toBe(2);
  });

  it('échec (429) : non gardé, l’appel suivant relit', async () => {
    fetchMock.mockImplementationOnce(async () => json({ code: 'TOO_MANY' }, 429));
    await expect(accountApi.me()).rejects.toThrow();
    await expect(accountApi.me()).resolves.toMatchObject({ id: 'u1' });
    expect(sessionCalls()).toBe(2);
  });
});
