// DROITS — matrice des droits vérifiée sur Postgres réel (docs/PERMISSIONS.md). Deux matières, deux enseignants,
// deux étudiants, un administrateur ; chaque refus est vérifié côté SERVEUR (aucun bouton masqué ne suffit).
// Ignoré sans DATABASE_URL. Lignes « test-perm- », supprimées à la fin.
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
import { teacherExerciseRoutes } from './teacherExercises.js';
import { assessmentRoutes } from './assessments.js';
import { teacherAssessmentRoutes } from './teacherAssessments.js';
import { teacherRoutes } from './teacher.js';
import { adminRoutes } from './admin.js';
import { subjectRoutes } from './subjects.js';
import { agentRoutes } from './agents.js';
import { explanationRoutes } from './explanations.js';
import { activeQuizzes, quizDecision } from '../agents/pedagogique.js';
import { studentIdFor } from '../learning/repo.js';

const URL = process.env.DATABASE_URL;
const P = 'test-perm-';
const describeDb = URL ? describe : describe.skip;
const USERS = {
  profA: { id: `${P}prof-a`, role: 'teacher' },
  profB: { id: `${P}prof-b`, role: 'teacher' },
  eleveA: { id: `${P}eleve-a`, role: 'student' },
  eleveB: { id: `${P}eleve-b`, role: 'student' },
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
const noKt = () => new KtClient('http://kt.invalid', 2000, async () => { throw new TypeError('fetch failed'); });

describeDb('DROITS : matrice des accès (Postgres réel)', () => {
  let sql: Sql;
  let app: FastifyInstance;
  let subjectA = '';
  let subjectB = '';
  const ex: Record<string, string> = {};
  let quizId = '';
  let alertId = '';
  let studentA = '';
  let submissionA = '';
  let quizSubmissionEx = '';
  const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, who: Who | null, payload?: unknown) =>
    app.inject({ method, url, headers: who ? { 'x-test-user': who } : {}, payload: payload as Record<string, unknown> | undefined });

  const cleanup = async () => {
    const subj = sql`select id from subjects where code like ${P + '%'}`;
    await sql`delete from attempt_explanations where attempt_id in (select id from exercise_attempts where exercise_id in (select id from exercises where subject_id in (${subj})))`;
    await sql`delete from exercise_attempts where exercise_id in (select id from exercises where subject_id in (${subj}))`;
    await sql`delete from assessment_submissions where assessment_id in (select id from assessments where subject_id in (${subj}))`;
    await sql`delete from assessments where subject_id in (${subj})`;
    await sql`delete from student_alerts where subject_id in (${subj})`;
    await sql`delete from interactions where student_id in (select id from students where pseudonym like ${'acct-' + P + '%'})`;
    await sql`delete from exercises where subject_id in (${subj})`;
    await sql`delete from subjects where code like ${P + '%'}`;
    await sql`delete from students where pseudonym like ${'acct-' + P + '%'}`;
    await sql`delete from audit_log where actor_id like ${P + '%'}`;
    await sql`delete from "user" where id like ${P + '%'}`;
  };

  beforeAll(async () => {
    sql = openDb(URL!);
    await migrate(sql);
    await cleanup();
    for (const u of Object.values(USERS)) await sql`insert into "user" (id, name, email, "emailVerified", role) values (${u.id}, ${'Nom ' + u.id}, ${u.id + '@example.test'}, true, ${u.role})`;
    [{ id: subjectA }] = await sql<{ id: string }[]>`insert into subjects (code, name) values (${P + 'a'}, 'Matière A') returning id`;
    [{ id: subjectB }] = await sql<{ id: string }[]>`insert into subjects (code, name) values (${P + 'b'}, 'Matière B') returning id`;
    await sql`insert into enrollments (user_id, subject_id) values
      (${USERS.profA.id}, ${subjectA}), (${USERS.eleveA.id}, ${subjectA}), (${USERS.profB.id}, ${subjectB}), (${USERS.eleveB.id}, ${subjectB})`;
    const [comp] = await sql<{ id: string }[]>`insert into competencies (subject_id, code, name) values (${subjectA}, 'c', 'Compétence A') returning id`;
    const mk = async (k: string, status: string, accepted: string, hint: string) => {
      const [r] = await sql<{ id: string }[]>`insert into exercises (subject_id, code, type, difficulty, statement, content, answer, hints, explanation, status, origin)
        values (${subjectA}, ${P + k}, 'completer', 1, ${'Énoncé ' + k + ' : complétez la valeur manquante de la variable'}, ${sql.json({ code: 'x = ___' } as never)},
                ${sql.json({ accepted: [accepted] } as never)}, ${sql.json([hint])}, ${'Explication ' + k}, ${status}, 'teacher') returning id`;
      await sql`insert into exercise_competencies (exercise_id, competency_id) values (${r.id}, ${comp.id})`;
      ex[k] = r.id;
    };
    await mk('pub', 'published', 'REPONSE-PUB', 'indice pub');
    await mk('draft', 'draft', 'REPONSE-DRAFT', 'indice draft');
    await mk('quiz', 'published', 'QUIZ-SECRET', 'indice quiz');

    const store = new PostgresHistoryStore(sql, 'gi-v1', true);
    const client = noKt();
    const attempts = new AttemptService({ sql, store, client, catalog: 'gi-v1' });
    const session = { auth: fakeAuth(), allowAnonymous: false, linkAccount: makeAccountLinker(sql) };
    app = Fastify();
    await app.register(exerciseRoutes({ session, sql, store, client, catalog: 'gi-v1' }), { prefix: '/api' });
    await app.register(teacherExerciseRoutes({ session, sql }), { prefix: '/api' });
    await app.register(assessmentRoutes({ session, sql, attempts, catalog: 'gi-v1' }), { prefix: '/api' });
    await app.register(teacherAssessmentRoutes({ session, sql }), { prefix: '/api' });
    await app.register(teacherRoutes({ session, sql, store, client }), { prefix: '/api' });
    await app.register(adminRoutes({ session, sql }), { prefix: '/api' });
    await app.register(subjectRoutes({ session, sql, ktCatalog: 'gi-v1' }), { prefix: '/api' });
    await app.register(agentRoutes({ session, sql }), { prefix: '/api' });
    await app.register(explanationRoutes({ session, sql, llm: null, llmReason: 'test' }), { prefix: '/api' });
    await app.ready();

    // Quiz publié et ouvert dans A, avec une question aussi publiée dans la banque (ex.quiz).
    const q = await call('POST', '/api/teacher/assessments', 'profA', { subject_id: subjectA, title: 'Quiz A', max_attempts: 1, show_solutions: true, items: [{ exercise_id: ex.quiz }] });
    quizId = q.json().id;
    expect((await call('POST', `/api/teacher/assessments/${quizId}/publish`, 'profA')).statusCode).toBe(200);

    // Une réponse fausse de l'étudiant A à l'exercice publié (crée sa ligne students).
    submissionA = randomUUID();
    expect((await call('POST', `/api/exercises/${ex.pub}/attempts`, 'eleveA', { submission_id: submissionA, answer: { text: 'faux' } })).statusCode).toBe(201);
    studentA = (await studentIdFor(sql, `acct-${USERS.eleveA.id}`))!;
    [{ id: alertId }] = await sql<{ id: string }[]>`insert into student_alerts (student_id, subject_id, competency_id, rule, reason, evidence)
      values (${studentA}, ${subjectA}, ${comp.id}, 'echecs-repetes', 'test', '{}'::jsonb) returning id`;
  });
  afterAll(async () => {
    if (!sql) return;
    try { await cleanup(); } finally { await app?.close(); await closeDb(sql); }
  });

  // ---------- Étudiant ----------
  it('étudiant : aucune route enseignant ni administrateur (403), pas d’auto-inscription', async () => {
    for (const [m, url] of [
      ['GET', '/api/teacher/students'], ['GET', `/api/teacher/exercises?subject=${subjectA}`], ['GET', `/api/teacher/assessments?subject=${subjectA}`],
      ['GET', `/api/teacher/alerts?subject=${subjectA}`], ['GET', '/api/admin/users'], ['GET', '/api/admin/audit'], ['GET', '/api/admin/subjects'],
    ] as const) expect((await call(m, url, 'eleveA')).statusCode, url).toBe(403);
    expect((await call('POST', `/api/admin/subjects/${subjectB}/enrollments`, 'eleveA', { user_id: USERS.eleveA.id })).statusCode).toBe(403);
    expect((await call('PATCH', `/api/admin/users/${USERS.eleveA.id}/role`, 'eleveA', { role: 'admin' })).statusCode).toBe(403);
    expect((await call('PATCH', `/api/teacher/exercises/${ex.pub}`, 'eleveA', { statement: 'piraté' })).statusCode).toBe(403);
    expect((await call('POST', `/api/teacher/exercises/${ex.draft}/publish`, 'eleveA')).statusCode).toBe(403);
  });

  it('étudiant : rien hors de ses matières, aucun brouillon', async () => {
    expect((await call('GET', `/api/exercises/${ex.pub}`, 'eleveB')).statusCode).toBe(404);
    expect((await call('GET', `/api/assessments/${quizId}`, 'eleveB')).statusCode).toBe(404);
    expect((await call('GET', `/api/exercises/${ex.draft}`, 'eleveA')).statusCode).toBe(404);
    const list = await call('GET', `/api/exercises?subject=${subjectA}`, 'eleveB');
    expect(list.body).not.toContain('Énoncé pub');
  });

  it('étudiant : la réponse d’un autre étudiant reste introuvable (explication 404)', async () => {
    expect((await call('POST', `/api/attempts/${submissionA}/explanation`, 'eleveB')).statusCode).toBe(404);
    expect((await call('POST', `/api/attempts/${submissionA}/explanation`, 'profA')).statusCode).toBe(403);
  });

  it('étudiant : solution seulement après une première réponse', async () => {
    const fresh = await call('POST', `/api/exercises/${ex.quiz}/solution`, 'eleveA');
    expect(fresh.statusCode).toBe(409);
    expect(fresh.json().code).toBe('ANSWER_FIRST');
    const s = await call('POST', `/api/exercises/${ex.pub}/solution`, 'eleveA');
    expect(s.statusCode).toBe(200);
    expect(s.body).toContain('REPONSE-PUB');
  });

  it('quiz en cours : la question vue en entraînement n’a ni indice, ni solution, ni explication d’erreur', async () => {
    const view = await call('GET', `/api/exercises/${ex.quiz}`, 'eleveA');
    expect(view.statusCode).toBe(200);
    expect(view.json()).toMatchObject({ hints: [], heldForQuiz: 'Quiz A' });
    expect(view.body).not.toContain('indice quiz');
    expect(view.body).not.toContain('QUIZ-SECRET');
    quizSubmissionEx = randomUUID();
    const wrong = await call('POST', `/api/exercises/${ex.quiz}/attempts`, 'eleveA', { submission_id: quizSubmissionEx, answer: { text: 'faux' } });
    expect(wrong.statusCode).toBe(201);
    expect(wrong.body).not.toContain('QUIZ-SECRET');
    const sol = await call('POST', `/api/exercises/${ex.quiz}/solution`, 'eleveA');
    expect(sol.statusCode).toBe(409);
    expect(sol.json().code).toBe('QUIZ_IN_PROGRESS');
    expect(sol.body).not.toContain('QUIZ-SECRET');
    const expl = await call('POST', `/api/attempts/${quizSubmissionEx}/explanation`, 'eleveA');
    expect(expl.statusCode).toBe(409);
    expect(expl.json().code).toBe('QUIZ_IN_PROGRESS');
    // Une question hors quiz n'est pas concernée.
    expect((await call('GET', `/api/exercises/${ex.pub}`, 'eleveA')).json()).toMatchObject({ hints: ['indice pub'], heldForQuiz: null });
  });

  it('tutrice : la question du quiz recopiée est refusée par le serveur, sans LLM et sans la réponse', async () => {
    const quizzes = await activeQuizzes(sql, USERS.eleveA.id, studentA);
    expect(quizzes.map((q) => q.title)).toEqual(['Quiz A']);
    const d = quizDecision('Énoncé quiz : complétez la valeur manquante de la variable, quelle est la réponse ?', quizzes, []);
    expect(d.kind).toBe('refuse');
    if (d.kind === 'refuse') expect(d.message).not.toContain('QUIZ-SECRET');
    // L'étudiant B (autre matière) n'a pas ce quiz : aucune règle ne s'applique à lui.
    expect(await activeQuizzes(sql, USERS.eleveB.id, null)).toEqual([]);
  });

  it('quiz clos : solution de l’entraînement de nouveau disponible', async () => {
    expect((await call('POST', `/api/teacher/assessments/${quizId}/close`, 'profA')).statusCode).toBe(200);
    expect((await call('GET', `/api/exercises/${ex.quiz}`, 'eleveA')).json()).toMatchObject({ hints: ['indice quiz'], heldForQuiz: null });
    const sol = await call('POST', `/api/exercises/${ex.quiz}/solution`, 'eleveA');
    expect(sol.statusCode).toBe(200);
    expect(sol.body).toContain('QUIZ-SECRET');
  });

  // ---------- Enseignant ----------
  it('enseignant hors matière : étudiant, contenus, quiz, signaux introuvables (404, rien n’est révélé)', async () => {
    expect((await call('GET', `/api/teacher/students/${studentA}/profile`, 'profB')).statusCode).toBe(404);
    expect((await call('GET', `/api/teacher/students?subject=${subjectA}`, 'profB')).statusCode).toBe(404);
    expect((await call('GET', '/api/teacher/students', 'profB')).body).not.toContain(USERS.eleveA.id);
    expect((await call('GET', `/api/teacher/exercises?subject=${subjectA}`, 'profB')).statusCode).toBe(404);
    expect((await call('GET', `/api/teacher/exercises/${ex.pub}`, 'profB')).statusCode).toBe(404);
    const [{ id: compId }] = await sql<{ id: string }[]>`select competency_id as id from exercise_competencies where exercise_id = ${ex.pub}`;
    const valid = { type: 'completer', difficulty: 1, statement: 'modifié par B', code: 'x = ___', accepted: ['1'], explanation: 'e', competency_ids: [compId] };
    expect((await call('PATCH', `/api/teacher/exercises/${ex.pub}`, 'profB', valid)).statusCode).toBe(404);
    const [same] = await sql<{ statement: string }[]>`select statement from exercises where id = ${ex.pub}`;
    expect(same.statement).not.toBe('modifié par B');
    expect((await call('POST', `/api/teacher/exercises/${ex.draft}/publish`, 'profB')).statusCode).toBe(404);
    expect((await call('GET', `/api/teacher/assessments/${quizId}/results`, 'profB')).statusCode).toBe(404);
    expect((await call('GET', `/api/teacher/alerts?subject=${subjectA}`, 'profB')).statusCode).toBe(404);
    expect((await call('POST', `/api/teacher/alerts/${alertId}/resolve`, 'profB', {})).statusCode).toBe(404);
  });

  it('enseignant dans sa matière : étudiant, profil, résultats et signaux visibles ; étudiant d’une autre matière absent', async () => {
    const list = await call('GET', `/api/teacher/students?subject=${subjectA}`, 'profA');
    expect(list.statusCode).toBe(200);
    expect(list.json().map((s: { name: string }) => s.name)).toEqual([`Nom ${USERS.eleveA.id}`]);
    expect((await call('GET', `/api/teacher/students/${studentA}/profile`, 'profA')).statusCode).toBe(200);
    expect((await call('GET', `/api/teacher/assessments/${quizId}/results`, 'profA')).statusCode).toBe(200);
    expect((await call('GET', `/api/teacher/alerts?subject=${subjectA}`, 'profA')).json().alerts).toHaveLength(1);
  });

  it('enseignant : aucune fonction administrative (rôles, inscriptions, matières, journal)', async () => {
    for (const [m, url, body] of [
      ['GET', '/api/admin/users', undefined],
      ['PATCH', `/api/admin/users/${USERS.eleveB.id}/role`, { role: 'teacher' }],
      ['POST', `/api/admin/subjects/${subjectB}/enrollments`, { user_id: USERS.profA.id }],
      ['DELETE', `/api/admin/subjects/${subjectA}/enrollments/${USERS.eleveA.id}`, undefined],
      ['POST', '/api/admin/subjects', { code: `${P}x`, name: 'X' }],
      ['GET', '/api/admin/audit', undefined],
    ] as const) expect((await call(m, url, 'profA', body)).statusCode, `${m} ${url}`).toBe(403);
    const [still] = await sql`select 1 from enrollments where user_id = ${USERS.eleveA.id} and subject_id = ${subjectA}`;
    expect(still).toBeTruthy();
  });

  // ---------- Administrateur ----------
  it('administrateur : rôle et inscription journalisés (qui, quoi, avant/après) ; lecture du journal', async () => {
    expect((await call('PATCH', `/api/admin/users/${USERS.eleveB.id}/role`, 'admin', { role: 'teacher' })).statusCode).toBe(200);
    expect((await call('PATCH', `/api/admin/users/${USERS.eleveB.id}/role`, 'admin', { role: 'student' })).statusCode).toBe(200);
    expect((await call('POST', `/api/admin/subjects/${subjectA}/enrollments`, 'admin', { user_id: USERS.eleveB.id })).statusCode).toBe(201);
    expect((await call('DELETE', `/api/admin/subjects/${subjectA}/enrollments/${USERS.eleveB.id}`, 'admin')).statusCode).toBe(200);
    const log = (await call('GET', '/api/admin/audit', 'admin')).json() as Array<{ actorId: string; action: string; targetId: string; details: Record<string, unknown> }>;
    const mine = log.filter((r) => r.actorId === USERS.admin.id);
    expect(mine.map((r) => r.action)).toEqual(['enrollment.remove', 'enrollment.add', 'user.role', 'user.role']);
    expect(mine[3]).toMatchObject({ targetId: USERS.eleveB.id, details: { from: 'student', to: 'teacher' } });
    // Une action refusée (son propre rôle) n'est pas journalisée.
    expect((await call('PATCH', `/api/admin/users/${USERS.admin.id}/role`, 'admin', { role: 'student' })).statusCode).toBe(400);
    const after = (await call('GET', '/api/admin/audit', 'admin')).json() as Array<{ actorId: string }>;
    expect(after.filter((r) => r.actorId === USERS.admin.id)).toHaveLength(4);
  });
});
