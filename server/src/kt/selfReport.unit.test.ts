// SEC.1 — un étudiant ne peut pas falsifier sa maîtrise : ni en se faisant passer pour un compte (en-tête
// « acct-… »), ni en déclarant lui-même « juste » (panneau KT, /api/interactions) quand la politique est « demo ».
import { describe, it, expect } from 'vitest';
import Fastify from 'fastify';
import { decideIdentity, type IdentityDecision } from '../auth/identity.js';
import { KtClient } from './ktClient.js';
import { KtStore, SESSION_HEADER } from './store.js';
import { MemoryHistoryStore } from './historyStore.js';
import { selfReportAllowed } from './selfReport.js';
import { ktRoutes } from '../routes/kt.js';
import { interactionsRoutes, type InteractionsRepo } from '../routes/interactions.js';

const fakeClient = () =>
  new KtClient('http://kt.invalid', 2000, async (url: string) =>
    url.endsWith('/api/meta')
      ? new Response(JSON.stringify({ card: {}, skills: [{ id: '1', name: 'Algèbre' }], examples: [{ id: 'e1' }] }), { status: 200 })
      : new Response(JSON.stringify({ trace: [], mastery: { '1': 0.4 }, candidate: 0.5, history: [] }), { status: 200 }),
  );

const account: IdentityDecision = { ok: true, key: 'acct-u1', userId: 'u1', role: 'student' };
const anonymous: IdentityDecision = { ok: true, key: 'demo-session-1', userId: null, role: null };

describe('usurpation par l’en-tête de session', () => {
  it('un visiteur anonyme ne peut pas utiliser une clé de compte « acct-… »', () => {
    for (const header of ['acct-beJtI3qjg7didNPkILPHghDhKUQ7izzD', 'ACCT-u1-xxxxx', 'Acct-abcdefgh']) {
      const d = decideIdentity({ user: null, sessionHeader: header, allowAnonymous: true });
      expect(d).toMatchObject({ ok: false, status: 400, code: 'SESSION_INVALID' });
    }
  });
  it('un pseudonyme de démonstration ordinaire reste accepté', () => {
    expect(decideIdentity({ user: null, sessionHeader: '8f14e45f-ceea-467a-9a3c-0b1c2d3e4f5a', allowAnonymous: true })).toMatchObject({ ok: true, userId: null });
  });
  it('un compte connecté garde sa clé acct-<id>', () => {
    expect(decideIdentity({ user: { id: 'u1', role: 'student', banned: false }, sessionHeader: undefined, allowAnonymous: true })).toMatchObject({ ok: true, key: 'acct-u1' });
  });
});

describe('politique des réponses auto-déclarées', () => {
  it('demo : refusé pour un compte, accepté pour une session anonyme ; all : accepté', () => {
    expect(selfReportAllowed('demo', account as Extract<IdentityDecision, { ok: true }>)).toBe(false);
    expect(selfReportAllowed('demo', anonymous as Extract<IdentityDecision, { ok: true }>)).toBe(true);
    expect(selfReportAllowed('all', account as Extract<IdentityDecision, { ok: true }>)).toBe(true);
  });

  async function ktApp(who: IdentityDecision, selfReport?: 'demo' | 'all') {
    const store = new MemoryHistoryStore(new KtStore());
    const app = Fastify();
    await app.register(ktRoutes({ client: fakeClient(), store, debug: false, identity: async () => who, selfReport }), { prefix: '/api' });
    return { app, store };
  }

  it.each([
    ['/api/kt/answer', { kc: '1', correct: true }],
    ['/api/kt/load-example', { id: 'e1' }],
    ['/api/kt/reset', {}],
  ])('compte, politique demo : %s → 403, rien n’est enregistré', async (url, payload) => {
    const { app, store } = await ktApp(account, 'demo');
    const res = await app.inject({ method: 'POST', url, payload });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('SELF_REPORT_DISABLED');
    expect(await store.history('acct-u1')).toHaveLength(0);
  });

  it('session anonyme, politique demo : le panneau KT de démonstration fonctionne', async () => {
    const { app } = await ktApp(anonymous, 'demo');
    const res = await app.inject({ method: 'POST', url: '/api/kt/answer', payload: { kc: '1', correct: true } });
    expect(res.statusCode).toBe(200);
  });

  it('lecture du profil toujours permise à un compte', async () => {
    const { app } = await ktApp(account, 'demo');
    expect((await app.inject({ method: 'GET', url: '/api/kt/profile' })).statusCode).toBe(200);
  });

  it('/api/interactions, compte, politique demo : 403 sans appel au dépôt', async () => {
    const repo: InteractionsRepo = { record: async () => { throw new Error('ne doit pas être appelé'); } };
    const app = Fastify();
    await app.register(interactionsRoutes({ repo, identity: async () => account, selfReport: 'demo' }), { prefix: '/api' });
    const res = await app.inject({
      method: 'POST', url: '/api/interactions',
      payload: { submission_id: '7f9c2d1e-4b8a-4c3e-9f2a-1d2e3f4a5b6c', skill_ids: ['1'], correct: true, source: 'exercice' },
    });
    expect(res.statusCode).toBe(403);
  });

  it('l’en-tête acct-… est refusé par la vraie règle d’identité des routes KT', async () => {
    const store = new MemoryHistoryStore(new KtStore());
    const app = Fastify();
    await app.register(ktRoutes({ client: fakeClient(), store, debug: false }), { prefix: '/api' });
    const res = await app.inject({ method: 'POST', url: '/api/kt/answer', headers: { [SESSION_HEADER]: 'acct-victime-123' }, payload: { kc: '1', correct: true } });
    expect(res.statusCode).toBe(400);
    expect(await store.history('acct-victime-123')).toHaveLength(0);
  });
});
