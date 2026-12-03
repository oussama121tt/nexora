// AGENTS — agent d'évaluation sur Postgres réel, LLM factice : explication d'une réponse fausse (IA acceptée puis
// gardée), garde contre la fuite de la bonne réponse, panne du LLM, absence de LLM, accès. Lignes « test-expl- ».
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Auth } from '../auth/config.js';
import { openDb, closeDb, type Sql } from '../db/pool.js';
import { migrate } from '../db/migrate.js';
import { PostgresHistoryStore } from '../kt/pgHistoryStore.js';
import { KtClient } from '../kt/ktClient.js';
import { makeAccountLinker } from '../auth/link.js';
import { exerciseRoutes } from '../routes/exercises.js';
import { teacherExerciseRoutes } from '../routes/teacherExercises.js';
import { explanationRoutes } from '../routes/explanations.js';
import type { JsonLlm } from '../challenges/llmJson.js';

const URL = process.env.DATABASE_URL;
const P = 'test-expl-';
const describeDb = URL ? describe : describe.skip;
const USERS = {
  prof: { id: `${P}prof`, role: 'teacher' },
  eleve: { id: `${P}eleve`, role: 'student' },
  autre: { id: `${P}autre`, role: 'student' },
} as const;
type Who = keyof typeof USERS;
function fakeAuth(): Auth {
  return { api: { getSession: async ({ headers }: { headers: Headers }) => {
    const who = headers.get('x-test-user') as Who | null;
    if (!who || !USERS[who]) return null;
    const u = USERS[who];
    return { user: { id: u.id, name: `Nom ${who}`, email: `${u.id}@example.test`, role: u.role, banned: false }, session: { id: who } };
  } } } as unknown as Auth;
}

describeDb('AGENTS : agent d’évaluation (Postgres réel, LLM factice)', () => {
  let sql: Sql;
  let app: FastifyInstance;
  let offline: FastifyInstance;
  let subject = '';
  let qcm = '';
  let calls = 0;
  const replies: Array<string | Error> = [];
  const llm: JsonLlm = { provider: 'test', model: 'modele-test', complete: async () => { calls += 1; const r = replies.shift() ?? '{}'; if (r instanceof Error) throw r; return r; } };
  const call = (target: FastifyInstance, method: 'GET' | 'POST', url: string, who: Who, payload?: unknown) =>
    target.inject({ method, url, headers: { 'x-test-user': who }, payload: payload as Record<string, unknown> | undefined });
  const wrongAnswer = async (who: Who) => {
    const [x] = await sql<Array<{ answer: { correct_id: string }; content: { choice_ids: string[] } }>>`select answer, content from exercises where id = ${qcm}`;
    const sub = randomUUID();
    const r = await call(app, 'POST', `/api/exercises/${qcm}/attempts`, who, { submission_id: sub, answer: { choice_id: x.content.choice_ids.find((c) => c !== x.answer.correct_id) } });
    expect(r.json().correct).toBe(false);
    return sub;
  };

  const cleanup = async () => {
    const subj = sql`select id from subjects where code like ${P + '%'}`;
    await sql`delete from agent_runs where event_key in (select 'explication:' || submission_id::text from exercise_attempts where exercise_id in (select id from exercises where subject_id in (${subj})))`;
    await sql`delete from exercise_attempts where exercise_id in (select id from exercises where subject_id in (${subj}))`;
    await sql`delete from interactions where student_id in (select id from students where pseudonym like ${'acct-' + P + '%'})`;
    await sql`delete from exercise_competencies where exercise_id in (select id from exercises where subject_id in (${subj}))`;
    await sql`delete from exercises where subject_id in (${subj})`;
    await sql`delete from competencies where subject_id in (${subj})`;
    await sql`delete from subjects where code like ${P + '%'}`;
    await sql`delete from students where pseudonym like ${'acct-' + P + '%'}`;
    await sql`delete from "user" where id like ${P + '%'}`;
  };

  beforeAll(async () => {
    sql = openDb(URL!);
    await migrate(sql);
    await cleanup();
    for (const u of Object.values(USERS)) await sql`insert into "user" (id, name, email, "emailVerified", role) values (${u.id}, ${u.id}, ${u.id + '@example.test'}, true, ${u.role})`;
    [{ id: subject }] = await sql<{ id: string }[]>`insert into subjects (code, name) values (${P + 's'}, 'Python (test)') returning id`;
    await sql`insert into enrollments (user_id, subject_id) values (${USERS.prof.id}, ${subject}), (${USERS.eleve.id}, ${subject}), (${USERS.autre.id}, ${subject})`;
    const session = { auth: fakeAuth(), allowAnonymous: false, linkAccount: makeAccountLinker(sql) };
    const kt = new KtClient('http://kt.invalid', 300, async () => { throw new Error('arrêté'); });
    app = Fastify();
    await app.register(exerciseRoutes({ session, sql, store: new PostgresHistoryStore(sql, 'gi-v1', true), client: kt, catalog: 'gi-v1' }), { prefix: '/api' });
    await app.register(teacherExerciseRoutes({ session, sql }), { prefix: '/api' });
    await app.register(explanationRoutes({ session, sql, llm, llmReason: null }), { prefix: '/api' });
    await app.ready();
    offline = Fastify();
    await offline.register(explanationRoutes({ session, sql, llm: null, llmReason: 'Aucun LLM réel n’est configuré (LLM_PROVIDER=mock)' }), { prefix: '/api' });
    await offline.ready();
    const comp = (await call(app, 'POST', '/api/teacher/competencies', 'prof', { subject_id: subject, name: 'Branchements multiples' })).json().id;
    qcm = (await call(app, 'POST', '/api/teacher/exercises', 'prof', { subject_id: subject, type: 'qcm', difficulty: 1, statement: 'Combien de blocs peuvent s’exécuter dans if / elif / else ?', choices: ['Un seul', 'Deux', 'Tous'], correct_index: 0, hints: ['Une seule branche est choisie.'], explanation: 'x', competency_ids: [comp] })).json().id;
    await call(app, 'POST', `/api/teacher/exercises/${qcm}/publish`, 'prof');
  });
  afterAll(async () => {
    if (!sql) return;
    try { await cleanup(); } finally { await app?.close(); await offline?.close(); await closeDb(sql); }
  });

  it('explication de l’IA acceptée par la garde, reliée à la compétence ; gardée (pas de second appel)', async () => {
    const sub = await wrongAnswer('eleve');
    replies.push('{"explication": "Vous avez pensé que plusieurs branches pouvaient s’exécuter. Relisez comment Python choisit une branche dans une suite de conditions."}');
    const r = await call(app, 'POST', `/api/attempts/${sub}/explanation`, 'eleve');
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ source: 'ia', model: 'modele-test', cached: false, diagnosis: { category: 'choix incorrect', competencies: ['Branchements multiples'] } });
    const again = await call(app, 'POST', `/api/attempts/${sub}/explanation`, 'eleve');
    expect(again.json()).toMatchObject({ source: 'ia', cached: true });
    expect(calls).toBe(1);
    const [run] = await sql<{ status: string }[]>`select status from agent_runs where agent = 'evaluation' and event_key = ${'explication:' + sub}`;
    expect(run.status).toBe('done');
  });

  it('explication qui donne la bonne réponse : écartée, explication par règles (sans la bonne réponse)', async () => {
    const sub = await wrongAnswer('eleve');
    replies.push('{"explication": "La bonne réponse est Un seul : Python s’arrête à la première condition vraie."}');
    const r = (await call(app, 'POST', `/api/attempts/${sub}/explanation`, 'eleve')).json();
    expect(r.source).toBe('regles');
    expect(r.notice).toMatch(/écartée/);
    expect(r.text).not.toContain('Un seul');
    expect(r.text).toMatch(/Compétence travaillée : Branchements multiples\. Indice : Une seule branche est choisie\./);
  });

  it('LLM en panne ou absent : explication par règles, motif affiché', async () => {
    const sub = await wrongAnswer('eleve');
    replies.push(new Error('connexion refusée'));
    const r = (await call(app, 'POST', `/api/attempts/${sub}/explanation`, 'eleve')).json();
    expect(r).toMatchObject({ source: 'regles' });
    expect(r.notice).toMatch(/ne répond pas/);
    const off = (await call(offline, 'POST', `/api/attempts/${sub}/explanation`, 'eleve')).json();
    expect(off).toMatchObject({ source: 'regles', notice: expect.stringContaining('mock') });
  });

  it('accès : tentative d’un autre étudiant 404, réponse juste 409, enseignant 403', async () => {
    const sub = await wrongAnswer('eleve');
    expect((await call(app, 'POST', `/api/attempts/${sub}/explanation`, 'autre')).statusCode).toBe(404);
    expect((await call(app, 'POST', `/api/attempts/${sub}/explanation`, 'prof')).statusCode).toBe(403);
    const [x] = await sql<Array<{ answer: { correct_id: string } }>>`select answer from exercises where id = ${qcm}`;
    const ok = randomUUID();
    await call(app, 'POST', `/api/exercises/${qcm}/attempts`, 'eleve', { submission_id: ok, answer: { choice_id: x.answer.correct_id } });
    expect((await call(app, 'POST', `/api/attempts/${ok}/explanation`, 'eleve')).statusCode).toBe(409);
  });
});
