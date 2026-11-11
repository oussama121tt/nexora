// Un identifiant par clic « Réussi » / « Raté » : le nouvel essai automatique réutilise le même.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { newSubmissionId, resetSessionIdForTests } from './session.js';
import { ktApi } from './ktApi.js';
import { once } from './KtPanel.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('submission_id des réponses KT', () => {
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

  it('un identifiant nouveau à chaque clic, au format UUID', () => {
    const a = newSubmissionId();
    const b = newSubmissionId();
    expect(a).toMatch(UUID_RE);
    expect(b).toMatch(UUID_RE);
    expect(a).not.toBe(b);
  });

  it('answer envoie le submission_id dans le corps', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ worked: [], gaps: [], candidate: { kc: '1', name: 'x', p: null } }), { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const id = newSubmissionId();
    await ktApi.answer('1', true, id);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({ kc: '1', correct: true, submission_id: id });
  });

  it('nouvel essai après délai dépassé : même submission_id, donc pas de doublon côté serveur', async () => {
    const timeout = () => new Response('{"error":"service KT indisponible","reason":"timeout"}', { status: 503 });
    const ok = () => new Response(JSON.stringify({ worked: [], gaps: [], candidate: { kc: '1', name: 'x', p: null } }), { status: 200 });
    const fetchMock = vi.fn()
      .mockImplementationOnce(async () => timeout())
      .mockImplementationOnce(async () => ok());
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    // Même structure que le panneau : l'identifiant est créé avant l'appel relancé par once().
    const submissionId = newSubmissionId();
    const onRetry = vi.fn();
    await once(() => ktApi.answer('1', false, submissionId).then(() => undefined), onRetry);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(onRetry).toHaveBeenCalledTimes(1);
    const bodies = fetchMock.mock.calls.map((c) => JSON.parse((c as unknown as [string, RequestInit])[1].body as string));
    expect(bodies[0].submission_id).toBe(submissionId);
    expect(bodies[1].submission_id).toBe(submissionId);
  });
});
