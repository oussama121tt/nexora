// EX.3 — quiz sur Postgres réel : création, publication, copie corrigée en une transaction, barème, tentatives,
// fenêtre d'ouverture, résultats enseignant, règle « première réponse seule au KT » partagée avec les exercices.
// Ignoré sans DATABASE_URL. Lignes « test-ex3- », supprimées à la fin.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Auth } from '../auth/config.js';
import { openDb, closeDb, type Sql } from '../db/pool.js';
import { migrate } from '../db/migrate.js';
import { PostgresHistoryStore } from '../kt/pgHistoryStore.js';
import { KtClient } from '../kt/ktClient.js';
import { makeAccountLinker } from '../auth/link.js';
import { AttemptService } from '../learning/attemptService.js';
import { exerciseRoutes } from './exercises.js';
import { assessmentRoutes } from './assessments.js';
import { teacherAssessmentRoutes } from './teacherAssessments.js';
import { teacherExerciseRoutes } from './teacherExercises.js';

const URL = process.env.DATABASE_URL;
const P = 'test-ex3-';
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

describeDb('EX.3 : quiz (Postgres réel)', () => {
  let sql: Sql;
  let app: FastifyInstance;
  let subject = '';
  const ex: Record<string, string> = {};
  let quizId = '';
  const call = (method: 'GET' | 'POST' | 'PATCH', url: string, who: Who | null, payload?: unknown) =>
    app.inject({ method, url, headers: who ? { 'x-test-user': who } : {}, payload: payload as Record<string, unknown> | undefined });

  const cleanup = async () => {
    const subj = sql`select id from subjects where code like ${P + '%'}`;
    await sql`delete from exercise_attempts where exercise_id in (select id from exercises where subject_id in (${subj}))`;
    await sql`delete from assessment_submissions where assessment_id in (select id from assessments where subject_id in (${subj}))`;
    await sql`delete from assessments where subject_id in (${subj})`;
    await sql`delete from interactions where student_id in (select id from students where pseudonym like ${'acct-' + P + '%'})`;
    await sql`delete from exercises where subject_id in (${subj})`;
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
    [{ id: subject }] = await sql<{ id: string }[]>`insert into subjects (code, name) values (${P + 's'}, 'Matière quiz') returning id`;
    await sql`insert into enrollments (user_id, subject_id) values (${USERS.prof.id}, ${subject}), (${USERS.eleve.id}, ${subject}), (${USERS.eleve2.id}, ${subject})`;
    const [ckt] = await sql<{ id: string }[]>`insert into competencies (subject_id, code, name, kt_skill_id) values (${subject}, 'c-kt', 'Compétence KT', ${KC}) returning id`;
    const [clibre] = await sql<{ id: string }[]>`insert into competencies (subject_id, code, name) values (${subject}, 'c-libre', 'Compétence libre') returning id`;
    const mk = async (k: string, comp: string, type: string, content: object, answer: object, status: string) => {
      const [r] = await sql<{ id: string }[]>`insert into exercises (subject_id, code, type, difficulty, statement, content, answer, hints, explanation, status, origin)
        values (${subject}, ${P + k}, ${type}, 1, ${'Question ' + k}, ${sql.json(content as never)}, ${sql.json(answer as never)}, ${sql.json(['indice secret'])}, ${'Explication ' + k}, ${status}, 'teacher') returning id`;
      await sql`insert into exercise_competencies (exercise_id, competency_id) values (${r.id}, ${comp})`;
      ex[k] = r.id;
    };
    await mk('q1', ckt.id, 'qcm', { choices: ['oui', 'non'] }, { correct_index: 0 }, 'draft');
    await mk('q2', clibre.id, 'completer', { code: 'x = ___' }, { accepted: ['SECRET-42'] }, 'draft');
    await mk('libre', ckt.id, 'completer', { code: 'y = ___' }, { accepted: ['1'] }, 'published');
    await mk('arch', ckt.id, 'completer', { code: 'z = ___' }, { accepted: ['1'] }, 'archived');

    const store = new PostgresHistoryStore(sql, 'gi-v1', true);
    const client = fakeKt();
    const attempts = new AttemptService({ sql, store, client, catalog: 'gi-v1' });
    const session = { auth: fakeAuth(), allowAnonymous: false, linkAccount: makeAccountLinker(sql) };
    app = Fastify();
    await app.register(exerciseRoutes({ session, sql, store, client, catalog: 'gi-v1' }), { prefix: '/api' });
    await app.register(assessmentRoutes({ session, sql, attempts, catalog: 'gi-v1' }), { prefix: '/api' });
    await app.register(teacherAssessmentRoutes({ session, sql }), { prefix: '/api' });
    await app.register(teacherExerciseRoutes({ session, sql }), { prefix: '/api' });
    await app.ready();
  });
  afterAll(async () => {
    if (!sql) return;
    try { await cleanup(); } finally { await app?.close(); await closeDb(sql); }
  });

  it('création : questions de la matière, archivées refusées ; autre enseignant 404', async () => {
    expect((await call('POST', '/api/teacher/assessments', 'prof', { subject_id: subject, title: 'Q', items: [{ exercise_id: ex.arch }] })).statusCode).toBe(400);
    expect((await call('POST', '/api/teacher/assessments', 'autreProf', { subject_id: subject, title: 'Q', items: [] })).statusCode).toBe(404);
    const r = await call('POST', '/api/teacher/assessments', 'prof', {
      subject_id: subject, title: 'Quiz chapitre 1', instructions: 'Sans document.', max_attempts: 1,
      items: [{ exercise_id: ex.q1, points: 2 }, { exercise_id: ex.q2, points: 3 }],
    });
    expect(r.statusCode).toBe(201);
    quizId = r.json().id;
    expect((await call('GET', '/api/assessments', 'eleve')).json()).toEqual([]); // brouillon invisible
  });

  it('publication : l’étudiant voit les questions sans solution ni indice ; hors matière 404', async () => {
    expect((await call('POST', `/api/teacher/assessments/${quizId}/publish`, 'prof')).json().status).toBe('published');
    const list = (await call('GET', '/api/assessments', 'eleve')).json();
    expect(list[0]).toMatchObject({ title: 'Quiz chapitre 1', state: 'open', itemCount: 2, totalPoints: 5, submissions: [] });
    const quiz = await call('GET', `/api/assessments/${quizId}`, 'eleve');
    expect(quiz.json()).toMatchObject({ canAnswer: true, attemptsUsed: 0 });
    expect(quiz.body).not.toContain('SECRET-42');
    expect(quiz.body).not.toContain('indice secret');
    expect(quiz.body).not.toContain('Explication');
    expect((await call('GET', `/api/assessments/${quizId}`, 'dehors')).statusCode).toBe(404);
    expect((await call('POST', `/api/assessments/${quizId}/submissions`, 'prof', { submission_id: randomUUID(), answers: [] })).statusCode).toBe(403);
  });

  it('copie : note sur le barème, corrections, première réponse au KT ; double envoi idempotent ; tentative unique', async () => {
    const choices = (await call('GET', `/api/assessments/${quizId}`, 'eleve')).json().items[0].content.choices as Array<{ id: string; label: string }>;
    const oui = choices.find((c) => c.label === 'oui')!.id;
    const sub = randomUUID();
    const body = { submission_id: sub, answers: [{ exercise_id: ex.q1, answer: { choice_id: oui } }, { exercise_id: ex.q2, answer: { text: 'faux' } }], duration_ms: 60000 };
    const r = await call('POST', `/api/assessments/${quizId}/submissions`, 'eleve', body);
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({
      submission: { attemptNo: 1, score: 2, maxScore: 5, correctCount: 1, itemCount: 2 },
      items: [
        { position: 1, correct: true, earned: 2, solution: { choice_id: oui, label: 'oui' }, explanation: 'Explication q1' },
        { position: 2, correct: false, earned: 0, solution: { accepted: ['SECRET-42'] } },
      ],
      kt: { status: 'updated' },
    });
    const again = await call('POST', `/api/assessments/${quizId}/submissions`, 'eleve', body);
    expect(again.statusCode).toBe(200);
    expect(again.json().submission.attemptNo).toBe(1);
    expect((await call('POST', `/api/assessments/${quizId}/submissions`, 'eleve', { ...body, submission_id: randomUUID() })).json().code).toBe('NO_ATTEMPTS_LEFT');
    const rows = await sql<{ source: string }[]>`select i.source from interactions i join students s on s.id = i.student_id where s.pseudonym = ${'acct-' + USERS.eleve.id}`;

    expect(rows).toEqual([{ source: 'quiz' }]); // q2 (compétence libre) : tentative sans interaction
    const after = (await call('GET', `/api/assessments/${quizId}`, 'eleve')).json();
    expect(after).toMatchObject({ canAnswer: false, attemptsUsed: 1, items: [] });
    expect((await call('GET', `/api/assessments/${quizId}/result`, 'eleve')).json().submission.score).toBe(2);
  });

  it('question sans réponse : 0 point, aucune tentative ; exercice déjà fait en libre : non compté pour le KT', async () => {
    await call('PATCH', `/api/teacher/assessments/${quizId}`, 'prof', { title: 'Quiz chapitre 1', items: [{ exercise_id: ex.q1, points: 2 }, { exercise_id: ex.q2, points: 3 }], max_attempts: 2 });
    // eleve2 fait d'abord l'exercice « libre » en entraînement, puis un 2e quiz le contient.
    await call('POST', `/api/exercises/${ex.libre}/attempts`, 'eleve2', { submission_id: randomUUID(), answer: { text: '0' } });
    const q2 = (await call('POST', '/api/teacher/assessments', 'prof', { subject_id: subject, title: 'Quiz 2', items: [{ exercise_id: ex.libre }, { exercise_id: ex.q2 }] })).json().id;
    await call('POST', `/api/teacher/assessments/${q2}/publish`, 'prof');
    const r = await call('POST', `/api/assessments/${q2}/submissions`, 'eleve2', { submission_id: randomUUID(), answers: [{ exercise_id: ex.libre, answer: { text: '1' } }] });
    expect(r.json()).toMatchObject({ submission: { score: 1, maxScore: 2, correctCount: 1 }, items: [{ answered: true, correct: true }, { answered: false, earned: 0 }], kt: { status: 'not_counted' } });
    const counted = await sql<{ attempt_no: number; counted_for_kt: boolean }[]>`
      select a.attempt_no, a.counted_for_kt from exercise_attempts a join students s on s.id = a.student_id
      where s.pseudonym = ${'acct-' + USERS.eleve2.id} and a.exercise_id = ${ex.libre} order by attempt_no`;
    expect(counted).toEqual([{ attempt_no: 1, counted_for_kt: true }, { attempt_no: 2, counted_for_kt: false }]);
  });

  it('questions figées après une copie ; fenêtre : à venir puis clos', async () => {
    const locked = await call('PATCH', `/api/teacher/assessments/${quizId}`, 'prof', { title: 'X', items: [{ exercise_id: ex.q1, points: 5 }] });
    expect(locked.json().code).toBe('ITEMS_LOCKED');
    const future = (await call('POST', '/api/teacher/assessments', 'prof', { subject_id: subject, title: 'Futur', opens_at: new Date(Date.now() + 86_400_000).toISOString(), items: [{ exercise_id: ex.q1 }] })).json().id;
    await call('POST', `/api/teacher/assessments/${future}/publish`, 'prof');
    const view = (await call('GET', `/api/assessments/${future}`, 'eleve')).json();
    expect(view).toMatchObject({ state: 'upcoming', canAnswer: false, items: [] });
    expect((await call('POST', `/api/assessments/${future}/submissions`, 'eleve', { submission_id: randomUUID(), answers: [] })).json().code).toBe('QUIZ_CLOSED');
    await call('POST', `/api/teacher/assessments/${future}/close`, 'prof');
    expect((await call('GET', `/api/assessments/${future}`, 'eleve')).json().state).toBe('closed');
  });

  it('résultats enseignant : étudiants inscrits (même sans copie), réussite par question et par compétence', async () => {
    const r = (await call('GET', `/api/teacher/assessments/${quizId}/results`, 'prof')).json();
    expect(r.students.map((s: { name: string; best: number | null }) => [s.name, s.best])).toEqual([[`Nom ${USERS.eleve.id}`, 2], [`Nom ${USERS.eleve2.id}`, null]]);
    expect(r.items).toMatchObject([
      { position: 1, answered: 1, correct: 1, successRate: 1 },
      { position: 2, answered: 1, correct: 0, successRate: 0, frequentWrongAnswers: [{ answer: 'faux', count: 1 }] },
    ]);
    expect(r.competencies.map((c: { name: string; successRate: number }) => [c.name, c.successRate])).toEqual([['Compétence libre', 0], ['Compétence KT', 1]]);
    expect((await call('GET', `/api/teacher/assessments/${quizId}/results`, 'autreProf')).statusCode).toBe(404);
  });

  it('KT : les réponses d’une copie sont relues par simpleKT dans l’ordre des questions (pas celui des identifiants)', async () => {
    const [comp] = await sql<{ id: string }[]>`select id from competencies where subject_id = ${subject} and code = 'c-kt'`;
    const mk = async (k: string) => {
      const [r] = await sql<{ id: string }[]>`insert into exercises (subject_id, code, type, difficulty, statement, content, answer, hints, explanation, status, origin)
        values (${subject}, ${P + k}, 'completer', 1, ${'Question ' + k}, ${sql.json({ code: 'x = ___' })}, ${sql.json({ accepted: ['1'] })}, ${sql.json([])}, 'E', 'draft', 'teacher') returning id::text`;
      await sql`insert into exercise_competencies (exercise_id, competency_id) values (${r.id}, ${comp.id})`;
      return r.id;
    };
    const a = await mk('ord-a');
    const b = await mk('ord-b');
    // Position 1 = l'identifiant le plus GRAND : l'ordre des questions diffère de l'ordre des identifiants.
    const [first, second] = a > b ? [a, b] : [b, a];
    const quiz = (await call('POST', '/api/teacher/assessments', 'prof', { subject_id: subject, title: 'Ordre', items: [{ exercise_id: first }, { exercise_id: second }] })).json().id;
    await call('POST', `/api/teacher/assessments/${quiz}/publish`, 'prof');
    const r = await call('POST', `/api/assessments/${quiz}/submissions`, 'eleve', { submission_id: randomUUID(), answers: [{ exercise_id: second, answer: { text: '0' } }, { exercise_id: first, answer: { text: '1' } }] });
    expect(r.statusCode).toBe(201);
    const rows = await sql<{ exercise_id: string }[]>`
      select a.exercise_id::text from exercise_attempts a join interactions i on i.id = a.interaction_id
      where a.exercise_id in (${first}, ${second}) order by i.created_at, i.id`;
    expect(rows.map((x) => x.exercise_id)).toEqual([first, second]);
  });

  it('VERIF.1 : copie relue avec la version répondue, même après modification de l’exercice', async () => {
    // Copie déjà rendue par « eleve » sur le quiz principal (q1 : « oui » juste). Le professeur change q1.
    const before = (await call('GET', `/api/assessments/${quizId}/result`, 'eleve')).json();
    const r = await call('PATCH', `/api/teacher/exercises/${ex.q1}`, 'prof', {
      type: 'qcm', difficulty: 1, statement: 'Question q1 (v2)', choices: ['non', 'peut-être'], correct_index: 0,
      hints: [], explanation: 'Explication v2', competency_ids: [(await sql<{ id: string }[]>`select id from competencies where subject_id = ${subject} and code = 'c-kt'`)[0].id],
    });
    expect(r.statusCode).toBe(200);
    expect((await sql<{ version: number }[]>`select version from exercises where id = ${ex.q1}`)[0].version).toBe(2);
    const after = (await call('GET', `/api/assessments/${quizId}/result`, 'eleve')).json();
    expect(after.items[0]).toEqual(before.items[0]);
    expect(after.items[0]).toMatchObject({ solution: { label: 'oui' }, explanation: 'Explication q1' });
    // Les deux versions sont conservées.
    const versions = await sql<{ version: number; statement: string }[]>`select version, statement from exercise_versions where exercise_id = ${ex.q1} order by version`;
    expect(versions.map((v) => v.statement)).toEqual(['Question q1', 'Question q1 (v2)']);
    // Statistiques enseignant : le libellé répondu à l'époque, pas celui de la version actuelle.
    const stats = (await call('GET', `/api/teacher/assessments/${quizId}/results`, 'prof')).json();
    expect(JSON.stringify(stats)).not.toContain('peut-être');
  });
});
