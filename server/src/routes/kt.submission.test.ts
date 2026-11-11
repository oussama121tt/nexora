// Idempotence de /api/kt/answer par submission_id : un nouvel essai ne crée jamais de doublon.
import { describe, it, expect } from 'vitest';
import Fastify from 'fastify';
import { KtClient } from '../kt/ktClient.js';
import { KtStore, SESSION_HEADER } from '../kt/store.js';
import { MemoryHistoryStore } from '../kt/historyStore.js';
import { ktRoutes } from './kt.js';

const SID = 'test-db1-submission';
const SUB = '7f9c2d1e-4b8a-4c3e-9f2a-1d2e3f4a5b6c';
const OTHER = '0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e';

function fakeFetch(url: string) {
  if (url.endsWith('/api/meta')) {
    return new Response(JSON.stringify({ card: {}, skills: [{ id: '1', name: 'Algèbre' }], examples: [] }), { status: 200 });
  }
  return new Response(JSON.stringify({ trace: [], mastery: { '1': 0.4 }, candidate: 0.5 }), { status: 200 });
}

async function buildApp() {
  const store = new MemoryHistoryStore(new KtStore());
  const client = new KtClient('http://kt.invalid', 2000, async (url: string) => fakeFetch(url));
  const app = Fastify();
  await app.register(ktRoutes({ client, store, debug: false }), { prefix: '/api' });
  return { app, store };
}

const headers = { [SESSION_HEADER]: SID };

describe('POST /api/kt/answer : submission_id', () => {
  it('un nouvel essai avec le même submission_id ne crée pas de doublon', async () => {
    const { app, store } = await buildApp();
    const first = await app.inject({ method: 'POST', url: '/api/kt/answer', headers, payload: { kc: '1', correct: true, submission_id: SUB } });
    const retry = await app.inject({ method: 'POST', url: '/api/kt/answer', headers, payload: { kc: '1', correct: true, submission_id: SUB } });
    expect(first.statusCode).toBe(200);
    expect(first.json().created).toBe(true);
    expect(retry.statusCode).toBe(200);
    expect(retry.json().created).toBe(false);
    expect(await store.history(SID)).toHaveLength(1);
  });

  it('deux clics distincts (deux submission_id) comptent deux fois', async () => {
    const { app, store } = await buildApp();
    await app.inject({ method: 'POST', url: '/api/kt/answer', headers, payload: { kc: '1', correct: true, submission_id: SUB } });
    await app.inject({ method: 'POST', url: '/api/kt/answer', headers, payload: { kc: '1', correct: false, submission_id: OTHER } });
    expect(await store.history(SID)).toHaveLength(2);
  });

  it('sans submission_id, le serveur en génère un : chaque appel compte', async () => {
    const { app, store } = await buildApp();
    const a = await app.inject({ method: 'POST', url: '/api/kt/answer', headers, payload: { kc: '1', correct: true } });
    const b = await app.inject({ method: 'POST', url: '/api/kt/answer', headers, payload: { kc: '1', correct: true } });
    expect(a.json().created).toBe(true);
    expect(b.json().created).toBe(true);
    expect(await store.history(SID)).toHaveLength(2);
  });

  it('refuse un submission_id qui n’est pas un UUID', async () => {
    const { app } = await buildApp();
    const res = await app.inject({ method: 'POST', url: '/api/kt/answer', headers, payload: { kc: '1', correct: true, submission_id: 'abc' } });
    expect(res.statusCode).toBe(400);
  });
});
