// DASH.1 — tableau de bord étudiant sur Postgres réel : matières, compétences (maîtrise simpleKT seulement pour les
// compétences reliées au modèle, réussite observée ailleurs), recommandations, quiz et échéances, activités récentes,
// cloisonnement entre étudiants et refus aux autres rôles. Ignoré sans DATABASE_URL. Lignes « test-dash- ».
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
import { dashboardRoutes } from './dashboard.js';

const URL = process.env.DATABASE_URL;
const P = 'test-dash-';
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

describeDb('DASH.1 : tableau de bord étudiant (Postgres réel)', () => {
  let sql: Sql;
  let app: FastifyInstance;
  let ktSubject = '';
  let freeSubject = '';
  let otherSubject = '';
  const ex: Record<string, string> = {};
  const call = (method: 'GET' | 'POST', url: string, who: Who | null, payload?: unknown) =>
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
    [{ id: ktSubject }] = await sql<{ id: string }[]>`insert into subjects (code, name) values (${P + 'kt'}, 'Matière KT') returning id`;
    [{ id: freeSubject }] = await sql<{ id: string }[]>`insert into subjects (code, name) values (${P + 'libre'}, 'Matière sans KT') returning id`;
    [{ id: otherSubject }] = await sql<{ id: string }[]>`insert into subjects (code, name) values (${P + 'autre'}, 'Matière non suivie') returning id`;
    await sql`insert into enrollments (user_id, subject_id) values (${USERS.eleve.id}, ${ktSubject}), (${USERS.eleve.id}, ${freeSubject}), (${USERS.eleve2.id}, ${ktSubject})`;
    const [ckt] = await sql<{ id: string }[]>`insert into competencies (subject_id, code, name, kt_skill_id) values (${ktSubject}, 'c-kt', 'Compétence KT', ${KC}) returning id`;
    const [clibre] = await sql<{ id: string }[]>`insert into competencies (subject_id, code, name) values (${freeSubject}, 'c-libre', 'Compétence libre') returning id`;
    const [cautre] = await sql<{ id: string }[]>`insert into competencies (subject_id, code, name) values (${otherSubject}, 'c-autre', 'Compétence autre') returning id`;
    const mk = async (k: string, subject: string, comp: string) => {
      const [r] = await sql<{ id: string }[]>`insert into exercises (subject_id, code, type, difficulty, statement, content, answer, hints, explanation, status, origin)
        values (${subject}, ${P + k}, 'completer', 1, ${'Question ' + k}, ${sql.json({ code: 'x = ___' })}, ${sql.json({ accepted: ['1'] })}, ${sql.json([])}, 'Explication', 'published', 'teacher') returning id`;
      await sql`insert into exercise_competencies (exercise_id, competency_id) values (${r.id}, ${comp})`;
      ex[k] = r.id;
    };
    await mk('kt1', ktSubject, ckt.id);
    await mk('kt2', ktSubject, ckt.id);
    await mk('libre1', freeSubject, clibre.id);
    await mk('autre1', otherSubject, cautre.id);
    const soon = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const later = new Date(Date.now() + 9 * 86_400_000).toISOString();
    const future = new Date(Date.now() + 86_400_000).toISOString();
    for (const [title, subject, opens, closes] of [['Quiz bientôt', ktSubject, null, soon], ['Quiz plus tard', ktSubject, null, later], ['Quiz à venir', freeSubject, future, null], ['Quiz autre matière', otherSubject, null, null]] as const) {
      const [a] = await sql<{ id: string }[]>`insert into assessments (subject_id, title, status, opens_at, closes_at, published_at) values (${subject}, ${title}, 'published', ${opens}, ${closes}, now()) returning id`;
      await sql`insert into assessment_items (assessment_id, exercise_id, position, points) values (${a.id}, ${subject === otherSubject ? ex.autre1 : subject === ktSubject ? ex.kt1 : ex.libre1}, 1, 1)`;
    }
    const store = new PostgresHistoryStore(sql, 'gi-v1', true);
    const session = { auth: fakeAuth(), allowAnonymous: false, linkAccount: makeAccountLinker(sql) };
    app = Fastify();
    await app.register(exerciseRoutes({ session, sql, store, client: fakeKt(), catalog: 'gi-v1' }), { prefix: '/api' });
    await app.register(dashboardRoutes({ session, sql, store, client: fakeKt() }), { prefix: '/api' });
    await app.ready();
  });
  afterAll(async () => {
    if (!sql) return;
    try { await cleanup(); } finally { await app?.close(); await closeDb(sql); }
  });

  it('réservé aux étudiants connectés', async () => {
    expect((await call('GET', '/api/me/dashboard', null)).statusCode).toBe(401);
    expect((await call('GET', '/api/me/dashboard', 'prof')).statusCode).toBe(403);
  });

  it('nouvel étudiant : matières suivies, rien d’inventé (aucune maîtrise, aucune activité)', async () => {
    const d = (await call('GET', '/api/me/dashboard', 'eleve')).json();
    expect(d.subjects.map((s: { name: string; ktTracked: boolean; answered: number }) => [s.name, s.ktTracked, s.answered]))
      .toEqual([['Matière KT', true, 0], ['Matière sans KT', false, 0]]);
    expect(d.competencies.every((c: { mastery: number | null }) => c.mastery === null)).toBe(true);
    expect(d.recent).toEqual([]);
    expect(d.quizResults).toEqual([]);
    expect(d.quizzes.map((q: { title: string; state: string }) => [q.title, q.state]))
      .toEqual([['Quiz bientôt', 'open'], ['Quiz plus tard', 'open'], ['Quiz à venir', 'upcoming']]);
  });

  it('après des réponses : maîtrise simpleKT pour la compétence KT, réussite observée ailleurs, activités récentes', async () => {
    await call('POST', `/api/exercises/${ex.kt1}/attempts`, 'eleve', { submission_id: randomUUID(), answer: { text: '1' } });
    await call('POST', `/api/exercises/${ex.libre1}/attempts`, 'eleve', { submission_id: randomUUID(), answer: { text: '0' } });
    await call('POST', `/api/exercises/${ex.kt2}/attempts`, 'eleve2', { submission_id: randomUUID(), answer: { text: '0' } });
    const d = (await call('GET', '/api/me/dashboard', 'eleve')).json();
    const kt = d.competencies.find((c: { name: string }) => c.name === 'Compétence KT');
    const libre = d.competencies.find((c: { name: string }) => c.name === 'Compétence libre');
    expect(kt).toMatchObject({ kt: true, answered: 1, correct: 1 });
    expect(typeof kt.mastery).toBe('number');
    expect(libre).toMatchObject({ kt: false, mastery: null, answered: 1, correct: 0 });
    expect(d.subjects.find((s: { name: string }) => s.name === 'Matière KT')).toMatchObject({ exercises: 2, solved: 1, answered: 1, correct: 1 });
    // Activités : les siennes seulement (pas celle d'eleve2), la plus récente d'abord.
    expect(d.recent.map((r: { statement: string; correct: boolean }) => [r.statement, r.correct])).toEqual([['Question libre1', false], ['Question kt1', true]]);
    // Recommandations : déterministes, avec raison ; l'exercice réussi n'y figure pas.
    expect(d.recommendations.length).toBeGreaterThan(0);
    expect(d.recommendations.every((r: { exerciseId: string; reason: string }) => r.exerciseId !== ex.kt1 && r.reason.length > 0)).toBe(true);
  });
});
