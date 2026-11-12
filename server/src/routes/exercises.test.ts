// CAT.2 — routes /api/exercises/* et /api/kt/answer (1 ou 2 compétences), avec un KT simulé.
import { describe, it, expect, beforeEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { KtClient } from '../kt/ktClient.js';
import { KtStore, SESSION_HEADER } from '../kt/store.js';
import { MemoryHistoryStore } from '../kt/historyStore.js';
import { ktRoutes } from './kt.js';
import { exercisesRoutes } from './exercises.js';
import { loadBank, type Bank } from '../exercises/bank.js';

const SID = 'test-cat2-session';
const headers = { [SESSION_HEADER]: SID };
const bank: Bank = loadBank();
const SKILLS = bank.order.map((id) => ({ id, name: `Compétence ${id}`, answers: 0, questions: 0, success: 0 }));

/** KT simulé : maîtrise fixée par compétence, prédiction constante ; panne possible. */
const kt = { mastery: {} as Record<string, number>, down: false };

function fakeFetch(url: string): Response {
  if (kt.down) throw new TypeError('connexion refusée');
  if (url.endsWith('/api/meta')) return new Response(JSON.stringify({ card: {}, skills: SKILLS, examples: [] }), { status: 200 });
  return new Response(JSON.stringify({ trace: [], mastery: kt.mastery, candidate: 0.5 }), { status: 200 });
}

async function buildApp(): Promise<{ app: FastifyInstance; store: MemoryHistoryStore }> {
  const store = new MemoryHistoryStore(new KtStore());
  const client = new KtClient('http://kt.invalid', 2000, async (url: string) => fakeFetch(url));
  const app = Fastify();
  await app.register(ktRoutes({ client, store, debug: false }), { prefix: '/api' });
  await app.register(exercisesRoutes({ bank, client, store }), { prefix: '/api' });
  return { app, store };
}

/** Toutes les clés d'un objet JSON, récursivement. */
function clesDe(v: unknown, acc: string[] = []): string[] {
  if (Array.isArray(v)) v.forEach((x) => clesDe(x, acc));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { acc.push(k); clesDe(x, acc); }
  return acc;
}

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

let app: FastifyInstance;
beforeEach(async () => {
  kt.mastery = {};
  kt.down = false;
  ({ app } = await buildApp());
});

async function suivant(previous: string | null = null) {
  return app.inject({ method: 'POST', url: '/api/exercises/next', headers, payload: { previous } });
}

describe('POST /api/exercises/next', () => {
  it('propose un exercice du parcours, sans aucune clé de réponse ni explication', async () => {
    const res = await suivant();
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(bank.byId.has(body.exercise.id)).toBe(true);
    const cles = clesDe(body);
    for (const interdit of ['bonne', 'reponses', 'explication', 'solution', 'sortie']) expect(cles).not.toContain(interdit);
    expect(body.exercise.competences[0].name).toMatch(/^Compétence /);
  });

  it('code : seules les entrées et les empreintes des sorties attendues partent (pas les valeurs)', async () => {
    const code = [...bank.byId.values()].find((e) => e.type === 'code')!;
    const res = await app.inject({ method: 'POST', url: '/api/exercises/next', headers, payload: { previous: null } });
    const exercice = res.json().exercise;
    if (exercice.type === 'code') {
      for (const t of exercice.tests) {
        expect(Object.keys(t).sort()).toEqual(['attendu_sha256', 'entrees']);
        expect(t.attendu_sha256).toMatch(/^[0-9a-f]{64}$/);
      }
    }
    expect(code).toBeDefined();
  });

  it('jamais deux fois le même exercice d’affilée', async () => {
    const premier = (await suivant()).json().exercise.id;
    const second = (await suivant(premier)).json().exercise.id;
    expect(second).not.toBe(premier);
  });

  it('deux erreurs sur une compétence la font passer en lacune : l’exercice suivant la cible', async () => {
    const premier = (await suivant()).json().exercise;
    const skill = premier.competences[0].id;
    kt.mastery = { [skill]: 0.3 };
    for (const n of [1, 2]) {
      const ex = bank.byId.get(premier.id)!;
      const reponse =
        ex.type === 'qcm' ? { choix: ((ex.bonne ?? 0) + 1) % (ex.choix?.length ?? 2) }
        : ex.type === 'code' ? { reussies: 0, total: ex.tests!.length }
        : { texte: 'faux-volontaire' };
      const r = await app.inject({ method: 'POST', url: '/api/exercises/submit', headers, payload: { id: premier.id, submission_id: uuid(n), reponse } });
      expect(r.statusCode).toBe(200);
      expect(r.json().juste).toBe(false);
    }
    const profil = (await app.inject({ method: 'GET', url: '/api/kt/profile', headers })).json();
    expect(profil.gaps.map((g: { kc: string }) => g.kc)).toContain(skill);
    const next = (await suivant(premier.id)).json();
    expect(next.motif).toBe('lacune');
    expect(next.skill.id).toBe(skill);
  });

  it('KT indisponible : un exercice est tout de même proposé, sans prédiction', async () => {
    kt.down = true;
    const res = await suivant();
    expect(res.statusCode).toBe(200);
    expect(res.json().p).toBeNull();
  });

  it('une réponse est refusée sans identité de session', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/exercises/next', payload: {} });
    expect(res.statusCode).toBe(400);
  });
});

describe('POST /api/exercises/submit', () => {
  it('qcm : juste ou faux, bonne réponse et explication seulement après soumission', async () => {
    const ex = [...bank.byId.values()].find((e) => e.type === 'qcm')!;
    const juste = await app.inject({ method: 'POST', url: '/api/exercises/submit', headers, payload: { id: ex.id, submission_id: uuid(10), reponse: { choix: ex.bonne } } });
    expect(juste.json().juste).toBe(true);
    expect(juste.json().bonne).toBe(ex.choix?.[ex.bonne!]);
    expect(juste.json().explication).toBe(ex.explication);
  });

  it('sortie : une réponse fausse est refusée, la bonne acceptée', async () => {
    const ex = [...bank.byId.values()].find((e) => e.type === 'sortie')!;
    const attendu = ex.reponses![0];
    const faux = await app.inject({ method: 'POST', url: '/api/exercises/submit', headers, payload: { id: ex.id, submission_id: uuid(20), reponse: { texte: `${attendu}x` } } });
    const bon = await app.inject({ method: 'POST', url: '/api/exercises/submit', headers, payload: { id: ex.id, submission_id: uuid(21), reponse: { texte: `${attendu}\n` } } });
    expect(faux.json().juste).toBe(false);
    expect(bon.json().juste).toBe(true);
  });

  it('code : le navigateur envoie le compte de réussites, la solution est montrée après', async () => {
    const ex = [...bank.byId.values()].find((e) => e.type === 'code')!;
    const total = ex.tests!.length;
    const ok = await app.inject({ method: 'POST', url: '/api/exercises/submit', headers, payload: { id: ex.id, submission_id: uuid(30), reponse: { reussies: total, total } } });
    const ko = await app.inject({ method: 'POST', url: '/api/exercises/submit', headers, payload: { id: ex.id, submission_id: uuid(31), reponse: { reussies: total - 1, total } } });
    expect(ok.json().juste).toBe(true);
    expect(ko.json().juste).toBe(false);
    expect(typeof ok.json().bonne).toBe('string');
    const sans = await app.inject({ method: 'POST', url: '/api/exercises/submit', headers, payload: { id: ex.id, submission_id: uuid(32), reponse: { texte: 'x' } } });
    expect(sans.statusCode).toBe(400);
  });

  it('identifiant de soumission réutilisé : pas de doublon dans l’historique', async () => {
    const ex = [...bank.byId.values()].find((e) => e.type === 'qcm')!;
    const payload = { id: ex.id, submission_id: uuid(40), reponse: { choix: ex.bonne } };
    const premier = await app.inject({ method: 'POST', url: '/api/exercises/submit', headers, payload });
    const bis = await app.inject({ method: 'POST', url: '/api/exercises/submit', headers, payload });
    expect(premier.json().created).toBe(true);
    expect(bis.json().created).toBe(false);
  });

  it('KT indisponible à la soumission : 503, rien n’est compté comme réussi', async () => {
    const ex = [...bank.byId.values()].find((e) => e.type === 'qcm')!;
    kt.down = true;
    const res = await app.inject({ method: 'POST', url: '/api/exercises/submit', headers, payload: { id: ex.id, submission_id: uuid(50), reponse: { choix: ex.bonne } } });
    expect(res.statusCode).toBe(503);
    expect(res.json().code).toBe('KT_UNAVAILABLE');
  });

  it('exercice inconnu : 404 ; réponse mal formée : 400', async () => {
    const inconnu = await app.inject({ method: 'POST', url: '/api/exercises/submit', headers, payload: { id: 'python.inconnu.999', submission_id: uuid(60), reponse: { choix: 0 } } });
    expect(inconnu.statusCode).toBe(404);
    const ex = [...bank.byId.values()].find((e) => e.type === 'qcm')!;
    const mal = await app.inject({ method: 'POST', url: '/api/exercises/submit', headers, payload: { id: ex.id, submission_id: uuid(61), reponse: {} } });
    expect(mal.statusCode).toBe(400);
  });
});

describe('POST /api/exercises/hint', () => {
  it('donne l’indice demandé ; hors de la liste : 404', async () => {
    const ex = [...bank.byId.values()].find((e) => e.indices.length > 0)!;
    const ok = await app.inject({ method: 'POST', url: '/api/exercises/hint', headers, payload: { id: ex.id, rang: 0 } });
    expect(ok.json().texte).toBe(ex.indices[0]);
    const loin = await app.inject({ method: 'POST', url: '/api/exercises/hint', headers, payload: { id: ex.id, rang: 9 } });
    expect(loin.statusCode).toBe(404);
  });
});

describe('POST /api/kt/answer : une ou deux compétences', () => {
  it('kcs à deux compétences : les deux sont comptées dans l’historique', async () => {
    const [a, b] = bank.order;
    const res = await app.inject({ method: 'POST', url: '/api/kt/answer', headers, payload: { kcs: [a, b], correct: false, submission_id: uuid(70), exercise_id: 'python.test.001' } });
    expect(res.statusCode).toBe(200);
    const profil = (await app.inject({ method: 'GET', url: '/api/kt/profile', headers })).json();
    expect(profil.worked.map((w: { kc: string }) => w.kc).sort()).toEqual([a, b].sort());
  });

  it('kc et kcs à la fois, ou aucun : 400', async () => {
    const both = await app.inject({ method: 'POST', url: '/api/kt/answer', headers, payload: { kc: bank.order[0], kcs: [bank.order[1]], correct: true } });
    const none = await app.inject({ method: 'POST', url: '/api/kt/answer', headers, payload: { correct: true } });
    expect(both.statusCode).toBe(400);
    expect(none.statusCode).toBe(400);
  });

  it('une compétence hors du parcours est refusée', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/kt/answer', headers, payload: { kcs: ['pas-une-competence'], correct: true } });
    expect(res.statusCode).toBe(400);
  });
});
