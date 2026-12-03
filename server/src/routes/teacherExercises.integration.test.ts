// EX.2 — banque d'exercices de l'enseignant sur Postgres réel : périmètre, création, publication, versions,
// statistiques, et effet côté étudiant. Ignoré sans DATABASE_URL. Lignes « test-ex2- », supprimées à la fin.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Auth } from '../auth/config.js';
import { openDb, closeDb, type Sql } from '../db/pool.js';
import { migrate } from '../db/migrate.js';
import { PostgresHistoryStore } from '../kt/pgHistoryStore.js';
import { KtClient } from '../kt/ktClient.js';
import { makeAccountLinker } from '../auth/link.js';
import { teacherExerciseRoutes } from './teacherExercises.js';
import { exerciseRoutes } from './exercises.js';

const URL = process.env.DATABASE_URL;
const P = 'test-ex2-';
const describeDb = URL ? describe : describe.skip;
const USERS = {
  profA: { id: `${P}prof-a`, role: 'teacher' },
  profB: { id: `${P}prof-b`, role: 'teacher' },
  eleve: { id: `${P}eleve`, role: 'student' },
  admin: { id: `${P}admin`, role: 'admin' },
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
const fakeKt = () => new KtClient('http://kt.invalid', 2000, async () => { throw new TypeError('fetch failed'); });

describeDb('EX.2 : banque d’exercices enseignant (Postgres réel)', () => {
  let sql: Sql;
  let app: FastifyInstance;
  let subjectA = '';
  let subjectB = '';
  let compA = '';
  let exerciseId = '';
  const call = (method: 'GET' | 'POST' | 'PATCH', url: string, who: Who | null, payload?: unknown) =>
    app.inject({ method, url, headers: who ? { 'x-test-user': who } : {}, payload: payload as Record<string, unknown> | undefined });

  const cleanup = async () => {
    await sql`delete from exercise_attempts where exercise_id in (select id from exercises where subject_id in (select id from subjects where code like ${P + '%'}))`;
    await sql`delete from interactions where student_id in (select id from students where pseudonym like ${'acct-' + P + '%'})`;
    await sql`delete from exercises where subject_id in (select id from subjects where code like ${P + '%'})`;
    await sql`delete from subjects where code like ${P + '%'}`;
    await sql`delete from students where pseudonym like ${'acct-' + P + '%'}`;
    await sql`delete from "user" where id like ${P + '%'}`;
  };

  beforeAll(async () => {
    sql = openDb(URL!);
    await migrate(sql);
    await cleanup();
    for (const u of Object.values(USERS)) {
      await sql`insert into "user" (id, name, email, "emailVerified", role) values (${u.id}, ${u.id}, ${u.id + '@example.test'}, true, ${u.role})`;
    }
    [{ id: subjectA }] = await sql<{ id: string }[]>`insert into subjects (code, name) values (${P + 'a'}, 'Bases de données test') returning id`;
    [{ id: subjectB }] = await sql<{ id: string }[]>`insert into subjects (code, name) values (${P + 'b'}, 'Réseaux test') returning id`;
    await sql`insert into enrollments (user_id, subject_id) values (${USERS.profA.id}, ${subjectA}), (${USERS.profB.id}, ${subjectB}), (${USERS.eleve.id}, ${subjectA})`;
    const session = { auth: fakeAuth(), allowAnonymous: false, linkAccount: makeAccountLinker(sql) };
    app = Fastify();
    await app.register(teacherExerciseRoutes({ session, sql }), { prefix: '/api' });
    await app.register(exerciseRoutes({ session, sql, store: new PostgresHistoryStore(sql, 'gi-v1', true), client: fakeKt(), catalog: 'gi-v1' }), { prefix: '/api' });
    await app.ready();
  });
  afterAll(async () => {
    if (!sql) return;
    try { await cleanup(); } finally { await app?.close(); await closeDb(sql); }
  });

  it('gardes : étudiant 403, autre enseignant 404 (rien n’est révélé)', async () => {
    expect((await call('GET', `/api/teacher/exercises?subject=${subjectA}`, 'eleve')).statusCode).toBe(403);
    expect((await call('GET', `/api/teacher/exercises?subject=${subjectA}`, 'profB')).statusCode).toBe(404);
    expect((await call('POST', '/api/teacher/competencies', 'profB', { subject_id: subjectA, name: 'x' })).statusCode).toBe(404);
  });

  it('compétences : création (code unique), liste', async () => {
    const a = await call('POST', '/api/teacher/competencies', 'profA', { subject_id: subjectA, name: 'Requêtes SQL', group_name: 'SQL' });
    const b = await call('POST', '/api/teacher/competencies', 'profA', { subject_id: subjectA, name: 'Requêtes SQL' });
    expect(a.statusCode).toBe(201);
    expect(b.json().code).toBe('requetes-sql-2');
    compA = a.json().id;
    const list = (await call('GET', `/api/teacher/competencies?subject=${subjectA}`, 'profA')).json();
    expect(list.map((c: { name: string; kt: boolean }) => [c.name, c.kt])).toEqual([['Requêtes SQL', false], ['Requêtes SQL', false]]);
  });

  it('création : validation par type, compétence d’une autre matière refusée, brouillon invisible des étudiants', async () => {
    const bad = await call('POST', '/api/teacher/exercises', 'profA', { subject_id: subjectA, type: 'completer', difficulty: 1, statement: 'S', code: 'sans trou', accepted: ['x'], explanation: 'E', competency_ids: [compA] });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error).toContain('trou');
    const [{ id: compB }] = await sql<{ id: string }[]>`insert into competencies (subject_id, code, name) values (${subjectB}, 'ailleurs', 'Ailleurs') returning id`;
    expect((await call('POST', '/api/teacher/exercises', 'profA', { subject_id: subjectA, type: 'qcm', difficulty: 1, statement: 'S', choices: ['a', 'b'], correct_index: 0, explanation: 'E', competency_ids: [compB] })).statusCode).toBe(400);

    const ok = await call('POST', '/api/teacher/exercises', 'profA', {
      subject_id: subjectA, type: 'qcm', difficulty: 2, statement: 'Quelle clause filtre les lignes ?',
      choices: ['WHERE', 'ORDER BY', 'GROUP BY'], correct_index: 0, hints: ['Elle suit FROM.'], explanation: 'WHERE filtre les lignes.', competency_ids: [compA],
    });
    expect(ok.statusCode).toBe(201);
    expect(ok.json()).toMatchObject({ status: 'draft', version: 1 });
    exerciseId = ok.json().id;
    expect((await call('GET', '/api/exercises', 'eleve')).json().exercises).toEqual([]);
  });

  it('publication : l’étudiant inscrit le voit et y répond ; statistiques et réponses fausses fréquentes', async () => {
    expect((await call('POST', `/api/teacher/exercises/${exerciseId}/publish`, 'profA')).json().status).toBe('published');
    const list = (await call('GET', '/api/exercises', 'eleve')).json();
    expect(list.exercises.map((e: { statement: string }) => e.statement)).toEqual(['Quelle clause filtre les lignes ?']);
    const choices = (await call('GET', `/api/exercises/${exerciseId}`, 'eleve')).json().content.choices as Array<{ id: string; label: string }>;
    const res = await call('POST', `/api/exercises/${exerciseId}/attempts`, 'eleve', { submission_id: randomUUID(), answer: { choice_id: choices.find((c) => c.label === 'ORDER BY')!.id } });
    expect(res.json()).toMatchObject({ correct: false, kt: { status: 'not_tracked' } });
    const stats = (await call('GET', `/api/teacher/exercises/${exerciseId}/stats`, 'profA')).json();
    expect(stats).toMatchObject({ attempts: 1, students: 1, firstAnswers: 1, firstCorrect: 0, firstSuccessRate: 0, frequentWrongAnswers: [{ answer: 'ORDER BY', count: 1 }] });
    const bank = (await call('GET', `/api/teacher/exercises?subject=${subjectA}`, 'profA')).json();
    expect(bank[0]).toMatchObject({ status: 'published', attempts: 1, firstAnswers: 1, firstCorrect: 0 });
  });

  it('modification après tentatives : nouvelle version ; type verrouillé ; détail avec solution pour l’enseignant', async () => {
    const detail = (await call('GET', `/api/teacher/exercises/${exerciseId}`, 'profA')).json();
    expect(detail).toMatchObject({ correct_index: 0, choices: ['WHERE', 'ORDER BY', 'GROUP BY'], version: 1 });
    const body = { type: 'qcm', difficulty: 2, statement: 'Quelle clause filtre les lignes avant le regroupement ?', choices: ['WHERE', 'ORDER BY', 'HAVING'], correct_index: 0, hints: [], explanation: 'WHERE.', competency_ids: [compA] };
    const res = await call('PATCH', `/api/teacher/exercises/${exerciseId}`, 'profA', body);
    expect(res.json()).toMatchObject({ version: 2, attempts: 1 });
    expect((await call('PATCH', `/api/teacher/exercises/${exerciseId}`, 'profA', { ...body, type: 'completer', code: 'x = ___', accepted: ['1'] })).statusCode).toBe(409);
    const [att] = await sql<{ exercise_version: number }[]>`select exercise_version from exercise_attempts where exercise_id = ${exerciseId}`;
    expect(att.exercise_version).toBe(1);
  });

  it('archivage : disparaît pour l’étudiant ; type code non publiable avant la livraison 4', async () => {
    await call('POST', `/api/teacher/exercises/${exerciseId}/archive`, 'profA');
    expect((await call('GET', '/api/exercises', 'eleve')).json().exercises).toEqual([]);
    const code = await call('POST', '/api/teacher/exercises', 'profA', { subject_id: subjectA, type: 'code', difficulty: 1, statement: 'Double', code: 'def double(n):\n    pass', function_name: 'double', tests: [{ inputs: [1], output: 2 }, { inputs: [2], output: 4 }], explanation: 'n * 2', competency_ids: [compA] });
    expect(code.statusCode).toBe(201);
    expect((await call('POST', `/api/teacher/exercises/${code.json().id}/publish`, 'profA')).statusCode).toBe(409);
  });

  it('administrateur : accès à toutes les matières', async () => {
    expect((await call('GET', `/api/teacher/exercises?subject=${subjectB}`, 'admin')).statusCode).toBe(200);
  });
});
