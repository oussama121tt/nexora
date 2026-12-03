// EX.4 — exercices de programmation sur Postgres réel avec le VRAI exécuteur Pyodide : création par l'enseignant,
// publication, correction par tests, idempotence sans réexécution, exécuteur en panne (503, rien d'enregistré).
// Ignoré sans DATABASE_URL. Lignes « test-ex4- », supprimées à la fin.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Auth } from '../auth/config.js';
import { openDb, closeDb, type Sql } from '../db/pool.js';
import { migrate } from '../db/migrate.js';
import { PostgresHistoryStore } from '../kt/pgHistoryStore.js';
import { KtClient } from '../kt/ktClient.js';
import { makeAccountLinker } from '../auth/link.js';
import { exerciseRoutes } from './exercises.js';
import { teacherExerciseRoutes } from './teacherExercises.js';
import { CodeRunner, type CodeExecutor } from '../learning/codeRunner.js';

const URL = process.env.DATABASE_URL;
const P = 'test-ex4-';
const KC = `${P}kc`;
const describeDb = URL ? describe : describe.skip;
const USERS = {
  prof: { id: `${P}prof`, role: 'teacher' },
  autreProf: { id: `${P}prof2`, role: 'teacher' },
  eleve: { id: `${P}eleve`, role: 'student' },
  eleve2: { id: `${P}eleve2`, role: 'student' },
  dehors: { id: `${P}dehors`, role: 'student' },
} as const;
type Who = keyof typeof USERS;

function fakeAuth(): Auth {
  return {
    api: {
      getSession: async ({ headers }: { headers: Headers }) => {
        const who = headers.get('x-test-user') as Who | null;
        if (!who || !USERS[who]) return null;
        const u = USERS[who];
        return { user: { id: u.id, name: `Nom ${who}`, email: `${u.id}@example.test`, role: u.role, banned: false }, session: { id: who } };
      },
    },
  } as unknown as Auth;
}
const fakeKt = () =>
  new KtClient('http://kt.invalid', 2000, async (url: string, init?: RequestInit) => {
    if (url.endsWith('/api/meta')) return new Response(JSON.stringify({ card: {}, skills: [{ id: KC, name: 'KC' }], examples: [] }), { status: 200 });
    const h = (JSON.parse(String(init?.body ?? '{}')) as { history?: Array<{ correct: number }> }).history ?? [];
    const p = h.length ? h.filter((x) => x.correct).length / h.length : 0.5;
    return new Response(JSON.stringify({ trace: [], mastery: { [KC]: Math.max(0.01, Math.min(0.99, p)) }, candidate: 0.5 }), { status: 200 });
  });

describeDb('EX.4 : exercices de programmation (Postgres réel, Pyodide réel)', () => {
  let sql: Sql;
  let app: FastifyInstance;
  let broken: FastifyInstance;
  let subject = '';
  let exId = '';
  const runner = new CodeRunner({ timeoutMs: 4000 });
  let runs = 0;
  const counting: CodeExecutor = { run: (j) => { runs += 1; return runner.run(j); } };
  const down: CodeExecutor = { run: async () => ({ defined: false, error: 'x', tests: [], output: '', timedOut: false, unavailable: true }) };
  const call = (method: 'GET' | 'POST' | 'PATCH', url: string, who: Who | null, payload?: unknown, target?: FastifyInstance) =>
    (target ?? app).inject({ method, url, headers: who ? { 'x-test-user': who } : {}, payload: payload as Record<string, unknown> | undefined });

  const cleanup = async () => {
    const subj = sql`select id from subjects where code like ${P + '%'}`;
    await sql`delete from exercise_attempts where exercise_id in (select id from exercises where subject_id in (${subj}))`;
    await sql`delete from interactions where student_id in (select id from students where pseudonym like ${'acct-' + P + '%'})`;
    await sql`delete from exercise_competencies where exercise_id in (select id from exercises where subject_id in (${subj}))`;
    await sql`delete from exercises where subject_id in (${subj})`;
    await sql`delete from competencies where subject_id in (${subj})`;
    await sql`delete from subjects where code like ${P + '%'}`;
    await sql`delete from students where pseudonym like ${'acct-' + P + '%'}`;
    await sql`delete from "user" where id like ${P + '%'}`;
    await sql`delete from skills where id like ${P + '%'}`;
  };

  beforeAll(async () => {
    sql = openDb(URL!);
    await migrate(sql);
    await cleanup();
    for (const u of Object.values(USERS)) await sql`insert into "user" (id, name, email, "emailVerified", role) values (${u.id}, ${'Nom ' + u.id}, ${u.id + '@example.test'}, true, ${u.role})`;
    await sql`insert into skills (id, name, course, catalog_version, model_id, course_slug) values (${P + 'skill'}, 'KC', 'test', 'gi-v1', ${KC}, ${P + 'c'})`;
    [{ id: subject }] = await sql<{ id: string }[]>`insert into subjects (code, name) values (${P + 's'}, 'Matière code') returning id`;
    await sql`insert into enrollments (user_id, subject_id) values (${USERS.prof.id}, ${subject}), (${USERS.eleve.id}, ${subject})`;
    const store = new PostgresHistoryStore(sql, 'gi-v1', true);
    const client = fakeKt();
    const session = { auth: fakeAuth(), allowAnonymous: false, linkAccount: makeAccountLinker(sql) };
    runner.warmUp();
    app = Fastify();
    await app.register(exerciseRoutes({ session, sql, store, client, catalog: 'gi-v1', codeRunner: counting }), { prefix: '/api' });
    await app.register(teacherExerciseRoutes({ session, sql, codeGrading: true }), { prefix: '/api' });
    await app.ready();
    broken = Fastify();
    await broken.register(exerciseRoutes({ session, sql, store, client, catalog: 'gi-v1', codeRunner: down }), { prefix: '/api' });
    await broken.ready();
  });
  afterAll(async () => {
    await runner.close();
    if (!sql) return;
    try { await cleanup(); } finally { await app?.close(); await broken?.close(); await closeDb(sql); }
  });

  it('l’enseignant crée et publie un exercice de programmation ; tests cachés à l’étudiant', async () => {
    const comp = await call('POST', '/api/teacher/competencies', 'prof', { subject_id: subject, name: 'Fonctions' });
    expect(comp.statusCode).toBe(201);
    await sql`update competencies set kt_skill_id = ${KC} where id = ${comp.json().id}`;
    const r = await call('POST', '/api/teacher/exercises', 'prof', {
      subject_id: subject, type: 'code', difficulty: 1, statement: 'Écrire carre(n) qui renvoie n au carré.',
      code: 'def carre(n):\n    ...', function_name: 'carre', tests: [{ inputs: [3], output: 9 }, { inputs: [-2], output: 4 }, { inputs: [0], output: 0 }],
      hints: [], explanation: 'n * n', competency_ids: [comp.json().id],
    });
    expect(r.statusCode).toBe(201);
    exId = r.json().id;
    expect((await call('POST', `/api/teacher/exercises/${exId}/publish`, 'prof')).statusCode).toBe(200);
    const view = await call('GET', `/api/exercises/${exId}`, 'eleve');
    expect(view.json()).toMatchObject({ type: 'code', autoGraded: true });
    expect(view.body).not.toContain('"output"');
  });

  it('code faux : premier test échoué montré, compté pour le KT ; code juste ensuite : non compté', async () => {
    const wrong = await call('POST', `/api/exercises/${exId}/attempts`, 'eleve', { submission_id: randomUUID(), answer: { text: 'def carre(n):\n    return n * 2' } });
    expect(wrong.statusCode).toBe(201);
    expect(wrong.json()).toMatchObject({
      correct: false, countedForKt: true, kt: { status: 'updated' },
      feedback: { kind: 'code', passed: 1, total: 3, firstFailure: { call: 'carre(3)', expected: '9', got: '6' } },
    });
    const sub = randomUUID();
    const right = await call('POST', `/api/exercises/${exId}/attempts`, 'eleve', { submission_id: sub, answer: { text: 'def carre(n):\n    return n ** 2' } });
    expect(right.json()).toMatchObject({ correct: true, attemptNo: 2, countedForKt: false, feedback: { passed: 3, total: 3 } });
    const before = runs;
    const again = await call('POST', `/api/exercises/${exId}/attempts`, 'eleve', { submission_id: sub, answer: { text: 'def carre(n):\n    return n ** 2' } });
    expect(again.statusCode).toBe(200);
    expect(again.json()).toMatchObject({ correct: true, attemptNo: 2, feedback: { passed: 3 } });
    expect(runs).toBe(before); // pas de réexécution pour un renvoi
  }, 60000);

  it('boucle infinie : faux, délai signalé', async () => {
    const r = await call('POST', `/api/exercises/${exId}/attempts`, 'eleve', { submission_id: randomUUID(), answer: { text: 'def carre(n):\n    while True: pass' } });
    expect(r.json()).toMatchObject({ correct: false, feedback: { timedOut: true } });
  }, 30000);

  it('exécuteur en panne : 503 et aucune tentative enregistrée', async () => {
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from exercise_attempts where exercise_id = ${exId}`;
    const r = await call('POST', `/api/exercises/${exId}/attempts`, 'eleve', { submission_id: randomUUID(), answer: { text: 'def carre(n): return n*n' } }, broken);
    expect(r.statusCode).toBe(503);
    expect(r.json().code).toBe('RUNNER_UNAVAILABLE');
    const [{ n: after }] = await sql<{ n: number }[]>`select count(*)::int as n from exercise_attempts where exercise_id = ${exId}`;
    expect(after).toBe(n);
  });
});
