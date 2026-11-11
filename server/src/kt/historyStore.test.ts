// DB.1 — choix du stockage KT (KT_STORE), adaptateur mémoire inchangé, 503 "db" sur les routes KT.
import { describe, it, expect } from 'vitest';
import Fastify from 'fastify';
import { chooseKtStore, MemoryHistoryStore, type KtHistoryStore } from './historyStore.js';
import { KtStore, SESSION_HEADER } from './store.js';
import { KtClient } from './ktClient.js';
import { DbUnavailableError } from '../db/pool.js';
import { ktRoutes } from '../routes/kt.js';
import type { HistoryItem, KtProfile } from './profile.js';

const SID = 'test-db1-memoire';
const SUB = '0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e';
const item: HistoryItem = { question: '', kcs: ['1'], correct: 1 };
const profile = { worked: [], gaps: [] } as unknown as KtProfile;

describe('choix du stockage (KT_STORE)', () => {
  it('auto : postgres si DATABASE_URL est définie, sinon memory', () => {
    expect(chooseKtStore('auto', true)).toBe('postgres');
    expect(chooseKtStore('auto', false)).toBe('memory');
  });

  it('memory : toujours en mémoire, même si DATABASE_URL est définie', () => {
    expect(chooseKtStore('memory', true)).toBe('memory');
    expect(chooseKtStore('memory', false)).toBe('memory');
  });

  it('postgres : exige DATABASE_URL (erreur explicite sinon)', () => {
    expect(chooseKtStore('postgres', true)).toBe('postgres');
    expect(() => chooseKtStore('postgres', false)).toThrow(/DATABASE_URL/);
  });
});

describe('MemoryHistoryStore (comportement inchangé)', () => {
  it('withAnswer ne mémorise rien avant commit', async () => {
    const store = new MemoryHistoryStore(new KtStore());
    const { history: withAnswer, created } = await store.withAnswer(SID, item, SUB);
    expect(created).toBe(true);
    expect(withAnswer).toHaveLength(1);
    expect(await store.history(SID)).toHaveLength(0);
    store.commit(SID, withAnswer, profile, SUB);
    expect(await store.history(SID)).toHaveLength(1);
    expect(store.profile(SID)).toBe(profile);
  });

  it('loadExample renvoie l’exemple sans l’enregistrer ; reset efface la session', async () => {
    const store = new MemoryHistoryStore(new KtStore());
    const items = await store.loadExample(SID, [item, item]);
    expect(items).toHaveLength(2);
    expect(await store.history(SID)).toHaveLength(0);
    store.commit(SID, items, profile);
    await store.reset(SID);
    expect(store.profile(SID)).toBeNull();
    expect(await store.history(SID)).toHaveLength(0);
  });
});

describe('routes KT : base indisponible → 503 reason "db"', () => {
  const failingStore: KtHistoryStore = {
    kind: 'postgres',
    withAnswer: async () => {
      throw new DbUnavailableError();
    },
    history: async () => {
      throw new DbUnavailableError();
    },
    loadExample: async () => {
      throw new DbUnavailableError();
    },
    reset: async () => {
      throw new DbUnavailableError();
    },
    profile: () => null,
    commit: () => undefined,
  };

  it('answer, profile et reset répondent 503 sans planter le serveur', async () => {
    const app = Fastify();
    // Faux service KT : seules les métadonnées sont fournies ; la base échoue ensuite.
    const fakeFetch = async () =>
      new Response(JSON.stringify({ card: {}, skills: [{ id: '1', name: 'Algèbre' }], examples: [] }), { status: 200 });
    const client = new KtClient('http://kt.invalid', 200, fakeFetch);
    await app.register(ktRoutes({ client, store: failingStore, debug: false }), { prefix: '/api' });
    const headers = { [SESSION_HEADER]: SID };
    const answer = await app.inject({ method: 'POST', url: '/api/kt/answer', headers, payload: { kc: '1', correct: 1 } });
    expect(answer.statusCode).toBe(503);
    expect(answer.json()).toMatchObject({ code: 'DB_UNAVAILABLE', reason: 'db' });
    const reset = await app.inject({ method: 'POST', url: '/api/kt/reset', headers });
    expect(reset.statusCode).toBe(503);
    const profileRes = await app.inject({ method: 'GET', url: '/api/kt/profile', headers });
    expect(profileRes.statusCode).toBe(503);
  });
});
