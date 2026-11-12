import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyse, buildPromptBlock, GAP_THRESHOLD, type KtSkill } from './profile.js';
import { KtClient } from './ktClient.js';
import { KtStore, SESSION_HEADER, withKtProfile } from './store.js';
import { MemoryHistoryStore } from './historyStore.js';
import { ktRoutes } from '../routes/kt.js';

const here = dirname(fileURLToPath(import.meta.url));
const SYSTEM_PROMPT = readFileSync(join(here, '../../prompts/system.fr.md'), 'utf-8');
const SID_A = 'sessionAAAA-1';
const SID_B = 'sessionBBBB-2';

const SKILLS: KtSkill[] = [
  { id: 'Ratio', name: 'Ratio', answers: 10, questions: 3, success: 0.5 },
  { id: 'Algebra', name: 'Algebra', answers: 10, questions: 3, success: 0.5 },
  { id: 'Geometry', name: 'Geometry', answers: 10, questions: 3, success: 0.5 },
];

/** Faux moteur : maîtrise = 0,5 + 0,1 × (justes − fausses) sur les réponses reçues, borné [0,01 ; 0,99]. */
function fakeEngine(): Server {
  return createServer((req, res) => {
    const send = (code: number, body: unknown) => {
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (req.url?.startsWith('/api/meta')) {
      return send(200, { card: {}, skills: SKILLS, examples: [{ id: '78504', label: 'Test', n: 2 }] });
    }
    if (req.url?.startsWith('/api/example')) {
      return send(200, {
        id: '78504',
        label: 'Test',
        history: [
          { question: 'q1', kcs: ['Geometry'], correct: 1 },
          { question: 'q2', kcs: ['Geometry'], correct: 1 },
        ],
      });
    }
    if (req.url === '/api/state' && req.method === 'POST') {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const body = JSON.parse(raw || '{}') as { history: Array<{ kcs: string[]; correct: number }>; candidate?: { kcs: string[] } };
        const mastery: Record<string, number> = {};
        for (const s of SKILLS) {
          let delta = 0;
          for (const it of body.history) if (it.kcs.includes(s.id)) delta += it.correct ? 0.1 : -0.1;
          mastery[s.id] = Math.min(0.99, Math.max(0.01, 0.5 + delta));
        }
        const cand = body.candidate?.kcs?.[0];
        send(200, { trace: [], mastery, candidate: cand ? mastery[cand] : undefined, ms: 1 });
      });
      return;
    }
    send(404, { error: 'introuvable' });
  });
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as { port: number }).port)));
}

async function buildApp(baseUrl: string, timeoutMs = 2000, store = new KtStore()): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  await app.register(ktRoutes({ client: new KtClient(baseUrl, timeoutMs), store: new MemoryHistoryStore(store), debug: true }), { prefix: '/api' });
  await app.ready();
  return app;
}

const headers = (sid: string) => ({ [SESSION_HEADER]: sid });

describe('profil KT : lacunes, points forts, prompt', () => {
  it('classe les compétences travaillées (lacune < 0,60 ; point fort ≥ 0,80)', () => {
    const history = [
      { question: '', kcs: ['Ratio'], correct: 0 as const },
      { question: '', kcs: ['Ratio'], correct: 0 as const },
      { question: '', kcs: ['Algebra'], correct: 1 as const },
      { question: '', kcs: ['Algebra'], correct: 1 as const },
      { question: '', kcs: ['Algebra'], correct: 1 as const },
      { question: '', kcs: ['Algebra'], correct: 1 as const },
    ];
    const p = analyse(history, { mastery: { Ratio: 0.42, Algebra: 0.86, Geometry: 0.5 } }, SKILLS);
    expect(p.worked.map((s) => s.kc)).toEqual(['Ratio', 'Algebra']);
    expect(p.gaps).toEqual([{ kc: 'Ratio', name: 'Ratio', p: 0.42, n: 2 }]);
    expect(p.gaps.every((g) => g.p < GAP_THRESHOLD)).toBe(true);
    expect(p.strengths.map((s) => s.kc)).toEqual(['Algebra']);
    const ratio = p.worked.find((s) => s.kc === 'Ratio')!;
    expect({ n: ratio.n, ok: ratio.ok }).toEqual({ n: 2, ok: 0 });
  });

  it('bloc de prompt : 5 lignes au plus, pourcentages seulement dans les lacunes et points forts', () => {
    const history = [
      { question: '', kcs: ['Ratio'], correct: 0 as const },
      { question: '', kcs: ['Ratio'], correct: 0 as const },
    ];
    const p = analyse(history, { mastery: { Ratio: 0.4 } }, SKILLS);
    const block = buildPromptBlock(p)!;
    const lines = block.split('\n');
    expect(lines.length).toBeLessThanOrEqual(6);
    expect(lines[1]).toBe('Lacunes : Ratio (40 %), 2 réponses.');
    expect(lines[2]).toBe('Points forts : aucun pour l\'instant.');
    expect(block).toContain('Ne cite les pourcentages que si l\'étudiant demande son niveau.');
  });

  it('aucun bloc sans réponse KT', () => {
    expect(buildPromptBlock(null)).toBeNull();
    expect(buildPromptBlock(analyse([], { mastery: {} }, SKILLS))).toBeNull();
  });
});

describe('prompt du tuteur inchangé sans réponse KT', () => {
  it('sans en-tête, session inconnue ou sans réponse : prompt strictement identique', () => {
    const store = new KtStore();
    expect(withKtProfile(SYSTEM_PROMPT, undefined, store)).toBe(SYSTEM_PROMPT);
    expect(withKtProfile(SYSTEM_PROMPT, 'sessionInconnue1', store)).toBe(SYSTEM_PROMPT);
    expect(withKtProfile(SYSTEM_PROMPT, 'x', store)).toBe(SYSTEM_PROMPT);
  });

  it('avec une réponse KT : le bloc est ajouté après le prompt de base, rien d’autre ne change', () => {
    const store = new KtStore();
    const history = [
      { question: '', kcs: ['Ratio'], correct: 0 as const },
      { question: '', kcs: ['Ratio'], correct: 0 as const },
    ];
    store.commit(SID_A, history, analyse(history, { mastery: { Ratio: 0.4 } }, SKILLS));
    const out = withKtProfile(SYSTEM_PROMPT, SID_A, store);
    expect(out.startsWith(SYSTEM_PROMPT + '\n\nProfil de l\'étudiant')).toBe(true);
    expect(out).toContain('Lacunes : Ratio (40 %), 2 réponses.');
    expect(withKtProfile(SYSTEM_PROMPT, SID_B, store)).toBe(SYSTEM_PROMPT);
  });
});

describe('stockage des sessions', () => {
  it('isole deux sessions', () => {
    const store = new KtStore();
    store.commit(SID_A, [{ question: '', kcs: ['Ratio'], correct: 0 }], { worked: [], gaps: [], strengths: [], unassessed: [] });
    expect(store.history(SID_A)).toHaveLength(1);
    expect(store.history(SID_B)).toHaveLength(0);
  });

  it('plafonne à 500 réponses par session (les plus anciennes sont retirées)', () => {
    const store = new KtStore();
    const many = Array.from({ length: 520 }, (_, i) => ({ question: String(i), kcs: ['Ratio'], correct: 1 as const }));
    store.commit(SID_A, many, { worked: [], gaps: [], strengths: [], unassessed: [] });
    const h = store.history(SID_A);
    expect(h).toHaveLength(500);
    expect(h[0].question).toBe('20');
  });

  it('plafonne à 200 sessions (la moins récente part) et expire après 2 h', () => {
    let now = 0;
    const store = new KtStore(() => now);
    for (let i = 0; i < 201; i++) {
      now = i;
      store.commit(`session-${String(i).padStart(4, '0')}`, [], { worked: [], gaps: [], strengths: [], unassessed: [] });
    }
    expect(store.size).toBe(200);
    expect(store.history('session-0000')).toHaveLength(0);
    now = 201 + 2 * 60 * 60 * 1000 + 1000;
    expect(store.size).toBe(200);
    store.history('session-0100');
    expect(store.size).toBe(0);
  });
});

describe('routes /api/kt (serveur de test local)', () => {
  let engine: Server;
  let base: string;

  beforeAll(async () => {
    engine = fakeEngine();
    base = `http://127.0.0.1:${await listen(engine)}`;
  });

  afterAll(() => {
    engine.close();
  });

  it('répond 400 sans en-tête de session valide', async () => {
    const app = await buildApp(base);
    const res = await app.inject({ method: 'GET', url: '/api/kt/skills' });
    expect(res.statusCode).toBe(200); // les compétences ne dépendent pas de la session
    const bad = await app.inject({ method: 'POST', url: '/api/kt/answer', headers: headers('x'), payload: { kc: 'Ratio', correct: 0 } });
    expect(bad.statusCode).toBe(400);
    await app.close();
  });

  it('deux « Raté » sur une compétence la font passer en lacune, et le prompt la cite', async () => {
    const store = new KtStore();
    const app = await buildApp(base, 2000, store);
    let last: any;
    for (let i = 0; i < 2; i++) {
      const res = await app.inject({ method: 'POST', url: '/api/kt/answer', headers: headers(SID_A), payload: { kc: 'Ratio', correct: false } });
      expect(res.statusCode).toBe(200);
      last = res.json();
    }
    expect(last.gaps.map((g: any) => g.kc)).toEqual(['Ratio']);
    expect(last.worked[0]).toMatchObject({ kc: 'Ratio', n: 2, ok: 0 });
    expect(last.candidate.kc).toBe('Ratio');
    expect(withKtProfile(SYSTEM_PROMPT, SID_A, store)).toContain('Lacunes : Ratio (30 %), 2 réponses.');
    await app.close();
  });

  it('les sessions sont isolées entre elles', async () => {
    const app = await buildApp(base);
    await app.inject({ method: 'POST', url: '/api/kt/answer', headers: headers(SID_A), payload: { kc: 'Algebra', correct: 0 } });
    const b = await app.inject({ method: 'GET', url: '/api/kt/profile', headers: headers(SID_B) });
    // Sans réponse : rien de travaillé, et toutes les compétences du catalogue sont « À découvrir ».
    expect(b.json()).toMatchObject({ worked: [], gaps: [], strengths: [] });
    expect(b.json().unassessed.map((u: { kc: string }) => u.kc)).toEqual(['Algebra', 'Geometry', 'Ratio']);
    await app.close();
  });

  it('rejette une compétence inconnue et une réponse mal formée', async () => {
    const app = await buildApp(base);
    const unknown = await app.inject({ method: 'POST', url: '/api/kt/answer', headers: headers(SID_A), payload: { kc: 'Inconnue', correct: 1 } });
    expect(unknown.statusCode).toBe(400);
    const malformed = await app.inject({ method: 'POST', url: '/api/kt/answer', headers: headers(SID_A), payload: { kc: 'Ratio' } });
    expect(malformed.statusCode).toBe(400);
    await app.close();
  });

  it('chargement d’un exemple puis réinitialisation', async () => {
    const app = await buildApp(base);
    const loaded = await app.inject({ method: 'POST', url: '/api/kt/load-example', headers: headers(SID_B), payload: { id: '78504' } });
    expect(loaded.json().worked[0]).toMatchObject({ kc: 'Geometry', n: 2, ok: 2 });
    const reset = await app.inject({ method: 'POST', url: '/api/kt/reset', headers: headers(SID_B) });
    expect(reset.json()).toEqual({ worked: [], gaps: [], strengths: [], unassessed: [] });
    await app.close();
  });

  it('service arrêté -> 503 {error:"service KT indisponible"} et historique non modifié', async () => {
    const store = new KtStore();
    const app = await buildApp('http://127.0.0.1:9', 2000, store); // port fermé
    const res = await app.inject({ method: 'POST', url: '/api/kt/answer', headers: headers(SID_A), payload: { kc: 'Ratio', correct: 0 } });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ error: 'service KT indisponible', reason: 'unreachable' });
    expect(store.history(SID_A)).toHaveLength(0);
    await app.close();
  });

  it('service lent (délai dépassé) -> 503 reason "timeout" sans attendre la réponse du service', async () => {
    // Le faux service répond après 3 s ; le client abandonne à 200 ms.
    const slow = createServer((_req, res) => setTimeout(() => res.end('{}'), 3000));
    const slowBase = `http://127.0.0.1:${await listen(slow)}`;
    const store = new KtStore();
    store.commit(SID_A, [{ question: '', kcs: ['Ratio'], correct: 1 }], { worked: [], gaps: [], strengths: [], unassessed: [] });
    const app = await buildApp(slowBase, 200, store);
    const t0 = Date.now();
    const res = await app.inject({ method: 'GET', url: '/api/kt/profile', headers: headers(SID_A) });
    const elapsed = Date.now() - t0;
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ error: 'service KT indisponible', reason: 'timeout' });
    expect(elapsed).toBeLessThan(2000);
    await app.close();
    slow.closeAllConnections();
    slow.close();
  });

  it('réponse en erreur du service -> 503 reason "unreachable"', async () => {
    const broken = createServer((_req, res) => {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end('{"error":"boom"}');
    });
    const brokenBase = `http://127.0.0.1:${await listen(broken)}`;
    const app = await buildApp(brokenBase, 2000);
    const res = await app.inject({ method: 'POST', url: '/api/kt/reset', headers: headers(SID_A) });
    expect(res.statusCode).toBe(200); // reset est local : ne dépend pas du service
    const load = await app.inject({ method: 'POST', url: '/api/kt/load-example', headers: headers(SID_A), payload: { id: '78504' } });
    expect(load.statusCode).toBe(503);
    expect(load.json()).toMatchObject({ reason: 'unreachable' });
    await app.close();
    broken.close();
  });

  it('le moteur reçoit trace:false (pas de prédiction de chaque réponse)', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const spy = createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        if (req.url === '/api/state') bodies.push(JSON.parse(raw || '{}'));
        const isMeta = req.url?.startsWith('/api/meta');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(isMeta ? { card: {}, skills: SKILLS, examples: [] } : { trace: [], mastery: {}, ms: 1 }));
      });
    });
    const spyBase = `http://127.0.0.1:${await listen(spy)}`;
    const app = await buildApp(spyBase, 2000);
    await app.inject({ method: 'POST', url: '/api/kt/answer', headers: headers(SID_A), payload: { kc: 'Ratio', correct: 1 } });
    expect(bodies.length).toBeGreaterThan(0);
    expect(bodies.every((b) => b.trace === false)).toBe(true);
    await app.close();
    spy.close();
  });

  it('debug-prompt : bloc renvoyé ; désactivé en production', async () => {
    const store = new KtStore();
    const app = await buildApp(base, 2000, store);
    await app.inject({ method: 'POST', url: '/api/kt/answer', headers: headers(SID_A), payload: { kc: 'Ratio', correct: 0 } });
    const dbg = await app.inject({ method: 'GET', url: '/api/kt/debug-prompt', headers: headers(SID_A) });
    expect(dbg.json().block).toContain('Lacunes');
    await app.close();

    const prod = Fastify({ logger: false });
    await prod.register(ktRoutes({ client: new KtClient(base), store: new MemoryHistoryStore(new KtStore()), debug: false }), { prefix: '/api' });
    const none = await prod.inject({ method: 'GET', url: '/api/kt/debug-prompt', headers: headers(SID_A) });
    expect(none.statusCode).toBe(404);
    await prod.close();
  });
});
