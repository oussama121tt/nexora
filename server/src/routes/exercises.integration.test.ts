// EX.1 — exercices étudiant sur Postgres réel : visibilité, absence de solution, correction par le serveur,
// règle « première réponse seule au KT », idempotence (y compris en concurrence), KT indisponible.
// Ignoré sans DATABASE_URL. Lignes préfixées « test-ex1- », supprimées à la fin. Session simulée (x-test-user).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Auth } from '../auth/config.js';
import { openDb, closeDb, type Sql } from '../db/pool.js';
import { migrate } from '../db/migrate.js';
import { PostgresHistoryStore } from '../kt/pgHistoryStore.js';
import { KtClient } from '../kt/ktClient.js';
import { makeAccountLinker } from '../auth/link.js';
import { LearningEvents, type AttemptRecordedEvent } from '../learning/events.js';
import { exerciseRoutes } from './exercises.js';

const URL = process.env.DATABASE_URL;
const P = 'test-ex1-';
const KC = `${P}kc1`;
const describeDb = URL ? describe : describe.skip;

const USERS = {
  eleve: { id: `${P}eleve`, role: 'student' },
  autre: { id: `${P}autre`, role: 'student' },
  horsMatiere: { id: `${P}hors`, role: 'student' },
  prof: { id: `${P}prof`, role: 'teacher' },
} as const;
type Who = keyof typeof USERS;

function fakeAuth(): Auth {
  return {
    api: {
      getSession: async ({ headers }: { headers: Headers }) => {
        const who = headers.get('x-test-user') as Who | null;
        if (!who || !USERS[who]) return null;
        const u = USERS[who];
        return { user: { id: u.id, name: who, email: `${u.id}@example.test`, role: u.role, banned: false }, session: { id: who } };
      },
    },
  } as unknown as Auth;
}

let ktDown = false;
const ktCalls: Array<{ n: number }> = [];
/** Faux service KT : maîtrise = part des réponses justes de l'historique reçu (pour vérifier ce qui lui est envoyé). */
const fakeKt = () =>
  new KtClient('http://kt.invalid', 2000, async (url: string, init?: RequestInit) => {
    if (ktDown) throw new TypeError('fetch failed');
    if (url.endsWith('/api/meta')) {
      return new Response(JSON.stringify({ card: {}, skills: [{ id: KC, name: 'Compétence test', answers: 0, questions: 0, success: 0 }], examples: [] }), { status: 200 });
    }
    const body = JSON.parse(String(init?.body ?? '{}')) as { history?: Array<{ correct: number }> };
    const h = body.history ?? [];
    ktCalls.push({ n: h.length });
    const p = h.length ? h.filter((x) => x.correct === 1).length / h.length : 0.5;
    return new Response(JSON.stringify({ trace: [], mastery: { [KC]: Math.min(0.99, Math.max(0.01, p)) }, candidate: 0.5 }), { status: 200 });
  });

describeDb('EX.1 : exercices étudiant (Postgres réel)', () => {
  let sql: Sql;
  let app: FastifyInstance;
  let store: PostgresHistoryStore;
  const events: AttemptRecordedEvent[] = [];
  const ex: Record<string, string> = {};

  const as = (who: Who | null) => (who ? { 'x-test-user': who } : {});
  const get = (url: string, who: Who | null) => app.inject({ method: 'GET', url, headers: as(who) });
  const submit = (id: string, who: Who, answer: unknown, submission = randomUUID()) =>
    app.inject({ method: 'POST', url: `/api/exercises/${id}/attempts`, headers: as(who), payload: { submission_id: submission, answer } });

  const cleanup = async () => {
    await sql`delete from exercise_attempts where exercise_id in (select id from exercises where code like ${P + '%'})`;
    await sql`delete from interactions where student_id in (select id from students where pseudonym like ${'acct-' + P + '%'})`;
    await sql`delete from exercises where code like ${P + '%'}`;
    await sql`delete from subjects where code like ${P + '%'}`;
    await sql`delete from students where pseudonym like ${'acct-' + P + '%'}`;
    await sql`delete from "user" where id like ${P + '%'}`;
    await sql`delete from skills where id like ${P + '%'}`;
  };

  beforeAll(async () => {
    sql = openDb(URL!);
    await migrate(sql);
    await cleanup();
    for (const u of Object.values(USERS)) {
      await sql`insert into "user" (id, name, email, "emailVerified", role) values (${u.id}, ${u.id}, ${u.id + '@example.test'}, true, ${u.role})`;
    }
    await sql`insert into skills (id, name, course, catalog_version, model_id, course_slug) values (${P + 'skill'}, 'Compétence test', 'test', 'gi-v1', ${KC}, ${P + 'cours'})`;
    const [x] = await sql<{ id: string }[]>`insert into subjects (code, name) values (${P + 'x'}, 'Matière X') returning id`;
    const [y] = await sql<{ id: string }[]>`insert into subjects (code, name) values (${P + 'y'}, 'Matière Y') returning id`;
    const [cx] = await sql<{ id: string }[]>`insert into competencies (subject_id, code, name, kt_skill_id) values (${x.id}, 'c-kt', 'Compétence KT', ${KC}) returning id`;
    const [cy] = await sql<{ id: string }[]>`insert into competencies (subject_id, code, name) values (${y.id}, 'c-libre', 'Compétence sans KT') returning id`;
    await sql`insert into enrollments (user_id, subject_id) values
      (${USERS.eleve.id}, ${x.id}), (${USERS.autre.id}, ${x.id}), (${USERS.prof.id}, ${x.id}), (${USERS.eleve.id}, ${y.id})`;

    const mk = async (code: string, subject: string, comp: string, type: string, content: object, answer: object, status = 'published') => {
      const [r] = await sql<{ id: string }[]>`
        insert into exercises (subject_id, code, type, difficulty, statement, content, answer, hints, explanation, status, origin)
        values (${subject}, ${P + code}, ${type}, 1, ${'Énoncé ' + code}, ${sql.json(content as never)}, ${sql.json(answer as never)},
                ${sql.json(['un indice'])}, ${'Explication ' + code}, ${status}, 'teacher') returning id`;
      await sql`insert into exercise_competencies (exercise_id, competency_id) values (${r.id}, ${comp})`;
      ex[code] = r.id;
    };
    await mk('qcm', x.id, cx.id, 'qcm', { choices: ['bon', 'faux1', 'faux2', 'faux3'] }, { correct_index: 0 });
    await mk('sortie', x.id, cx.id, 'sortie', { code: 'print(1)' }, { accepted: ['SECRET-1'] });
    await mk('conc', x.id, cx.id, 'completer', { code: 'x = ___' }, { accepted: ['5'] });
    await mk('panne', x.id, cx.id, 'completer', { code: 'y = ___' }, { accepted: ['7'] });
    await mk('brouillon', x.id, cx.id, 'completer', { code: 'z = ___' }, { accepted: ['1'] }, 'draft');
    await mk('code', x.id, cx.id, 'code', { code: 'def f(): pass' }, { function: 'f', tests: [] });
    await mk('libre', y.id, cy.id, 'completer', { code: 'a = ___' }, { accepted: ['2'] });

    const events$ = new LearningEvents();
    events$.onAttemptRecorded((e) => { events.push(e); });
    store = new PostgresHistoryStore(sql, 'gi-v1', true);
    app = Fastify();
    await app.register(exerciseRoutes({
      session: { auth: fakeAuth(), allowAnonymous: true, linkAccount: makeAccountLinker(sql) },
      sql, store, client: fakeKt(), catalog: 'gi-v1', events: events$,
    }), { prefix: '/api' });
    await app.ready();
  });

  afterAll(async () => {
    if (!sql) return;
    try { await cleanup(); } finally { await app?.close(); await closeDb(sql); }
  });

  it('accès : anonyme 401 ; liste = exercices publiés de ses matières (ni brouillon, ni autre matière)', async () => {
    expect((await get('/api/exercises', null)).statusCode).toBe(401);
    const list = (await get('/api/exercises', 'eleve')).json();
    const codes = list.exercises.map((e: { code: string }) => e.code).sort();
    expect(codes).toEqual([P + 'code', P + 'conc', P + 'libre', P + 'panne', P + 'qcm', P + 'sortie'].sort());
    const autre = (await get('/api/exercises', 'autre')).json();
    expect(autre.exercises.map((e: { code: string }) => e.code)).not.toContain(P + 'libre');
    expect((await get('/api/exercises', 'horsMatiere')).json().exercises).toEqual([]);
    expect((await get(`/api/exercises/${ex.brouillon}`, 'eleve')).statusCode).toBe(404);
    expect((await get(`/api/exercises/${ex.libre}`, 'autre')).statusCode).toBe(404);
  });

  it('aucune réponse d’API étudiant ne contient la solution', async () => {
    const list = (await get('/api/exercises', 'eleve')).body;
    const detail = (await get(`/api/exercises/${ex.sortie}`, 'eleve')).body;
    const qcm = (await get(`/api/exercises/${ex.qcm}`, 'eleve')).json();
    for (const body of [list, detail, JSON.stringify(qcm)]) {
      expect(body).not.toContain('SECRET-1');
      expect(body).not.toContain('correct_index');
      expect(body).not.toContain('"accepted"');
      expect(body).not.toContain('"answer"');
    }
    expect(JSON.parse(detail).explanation).toBeNull();
    expect(qcm.content.choices.map((c: { label: string }) => c.label).sort()).toEqual(['bon', 'faux1', 'faux2', 'faux3']);
  });

  it('enseignant et compte hors matière ne peuvent pas répondre', async () => {
    expect((await submit(ex.sortie, 'prof', { text: 'SECRET-1' })).statusCode).toBe(403);
    expect((await submit(ex.sortie, 'horsMatiere', { text: 'SECRET-1' })).statusCode).toBe(404);
  });

  it('réponse vide ou type non corrigé : 400, rien d’enregistré', async () => {
    expect((await submit(ex.sortie, 'eleve', { text: '   ' })).statusCode).toBe(400);
    expect((await submit(ex.code, 'eleve', { text: 'def f(): return 1' })).statusCode).toBe(400);
    expect((await submit(ex.sortie, 'eleve', { choice: 1 })).statusCode).toBe(400);
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from exercise_attempts where exercise_id in (${ex.sortie}, ${ex.code})`;
    expect(n).toBe(0);
  });

  it('1re réponse fausse → comptée pour le KT ; 2e juste → enregistrée mais non comptée ; solution après une tentative', async () => {
    expect((await app.inject({ method: 'POST', url: `/api/exercises/${ex.sortie}/solution`, headers: as('eleve'), payload: {} })).statusCode).toBe(409);
    const first = await submit(ex.sortie, 'eleve', { text: 'faux' });
    expect(first.statusCode).toBe(201);
    expect(first.json()).toMatchObject({ correct: false, attemptNo: 1, countedForKt: true, explanation: null, kt: { status: 'updated' } });
    expect(first.json().kt.competencies[0].after).toBeCloseTo(0.01, 2);
    const second = await submit(ex.sortie, 'eleve', { text: 'SECRET-1\n' });
    expect(second.json()).toMatchObject({ correct: true, attemptNo: 2, countedForKt: false, kt: { status: 'not_counted' }, explanation: 'Explication sortie' });
    const rows = await sql<{ source: string; correct: boolean }[]>`
      select i.source, i.correct from interactions i join students s on s.id = i.student_id
      where s.pseudonym = ${'acct-' + USERS.eleve.id}`;
    expect(rows).toEqual([{ source: 'exercice', correct: false }]);
    const sol = await app.inject({ method: 'POST', url: `/api/exercises/${ex.sortie}/solution`, headers: as('eleve'), payload: {} });
    expect(sol.json()).toMatchObject({ solution: { accepted: ['SECRET-1'] }, explanation: 'Explication sortie' });
    expect(events.filter((e) => e.exerciseId === ex.sortie).map((e) => e.countedForKt)).toEqual([true, false]);
  });

  it('QCM : la position affichée est corrigée selon l’ordre propre à l’étudiant', async () => {
    const choices = (await get(`/api/exercises/${ex.qcm}`, 'eleve')).json().content.choices as Array<{ id: string; label: string }>;
    // VERIF.1 : l'ancienne forme (position affichée) est refusée ; un identifiant inconnu = exercice modifié (409).
    expect((await submit(ex.qcm, 'eleve', { choice: 0 })).statusCode).toBe(400);
    expect((await submit(ex.qcm, 'eleve', { choice_id: 'inconnu' })).json().code).toBe('EXERCISE_CHANGED');
    const res = await submit(ex.qcm, 'eleve', { choice_id: choices.find((c) => c.label === 'bon')!.id });
    expect(res.json()).toMatchObject({ correct: true, countedForKt: true });
  });

  it('idempotence : même submission_id → 200 et même résultat ; autre étudiant ou autre exercice → 409', async () => {
    const sub = randomUUID();
    const a = await submit(ex.conc, 'eleve', { text: '4' }, sub);
    const b = await submit(ex.conc, 'eleve', { text: '4' }, sub);
    expect(a.statusCode).toBe(201);
    expect(b.statusCode).toBe(200);
    expect(b.json()).toMatchObject({ created: false, correct: false, attemptNo: 1 });
    expect((await submit(ex.conc, 'autre', { text: '5' }, sub)).statusCode).toBe(409);
    expect((await submit(ex.panne, 'eleve', { text: '7' }, sub)).statusCode).toBe(409);
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from exercise_attempts where submission_id = ${sub}`;
    expect(n).toBe(1);
  });

  it('concurrence : 6 soumissions simultanées (dont 2 identiques) → 5 tentatives, une seule comptée pour le KT', async () => {
    const dup = randomUUID();
    const results = await Promise.all([
      submit(ex.conc, 'autre', { text: '5' }, dup),
      submit(ex.conc, 'autre', { text: '5' }, dup),
      submit(ex.conc, 'autre', { text: '1' }),
      submit(ex.conc, 'autre', { text: '2' }),
      submit(ex.conc, 'autre', { text: '3' }),
      submit(ex.conc, 'autre', { text: '5' }),
    ]);
    for (const r of results) expect([200, 201]).toContain(r.statusCode);
    const rows = await sql<{ attempt_no: number; counted_for_kt: boolean }[]>`
      select a.attempt_no, a.counted_for_kt from exercise_attempts a join students s on s.id = a.student_id
      where s.pseudonym = ${'acct-' + USERS.autre.id} and a.exercise_id = ${ex.conc} order by attempt_no`;
    expect(rows.map((r) => r.attempt_no)).toEqual([1, 2, 3, 4, 5]);
    expect(rows.filter((r) => r.counted_for_kt)).toHaveLength(1);
    const [{ n }] = await sql<{ n: number }[]>`
      select count(*)::int as n from interactions i join students s on s.id = i.student_id
      where s.pseudonym = ${'acct-' + USERS.autre.id}`;
    expect(n).toBe(1);
  });

  it('service KT arrêté : la réponse est enregistrée (statut unavailable), puis prise en compte au retour du service', async () => {
    ktDown = true;
    const res = await submit(ex.panne, 'eleve', { text: '7' });
    ktDown = false;
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ correct: true, countedForKt: true, kt: { status: 'unavailable' } });
    const history = await store.history('acct-' + USERS.eleve.id);
    expect(history.map((h) => h.correct)).toContain(1);
    const list = (await get('/api/exercises', 'eleve')).json();
    expect(list.kt).toBe('ok');
  });

  it('matière sans suivi KT : tentative enregistrée, aucune interaction, statistiques de réussite', async () => {
    const res = await submit(ex.libre, 'eleve', { text: '2' });
    expect(res.json()).toMatchObject({ correct: true, countedForKt: true, kt: { status: 'not_tracked', competencies: [] } });
    const [att] = await sql<{ interaction_id: string | null }[]>`select interaction_id from exercise_attempts where exercise_id = ${ex.libre}`;
    expect(att.interaction_id).toBeNull();
    const comp = (await get('/api/exercises', 'eleve')).json().competencies.find((c: { name: string }) => c.name === 'Compétence sans KT');
    expect(comp).toMatchObject({ kt: false, mastery: null, answered: 1, correct: 1 });
  });

  it('SEC.1 : une réponse auto-déclarée d’un compte (panneau KT) est ignorée par simpleKT', async () => {
    const before = await store.history('acct-' + USERS.eleve.id);
    await sql`insert into interactions (submission_id, student_id, skill_ids, correct, source, catalog_version)
      values (${randomUUID()}, (select id from students where pseudonym = ${'acct-' + USERS.eleve.id}), ${sql.array([KC])}, true, 'kt-panel', 'gi-v1')`;
    const after = await store.history('acct-' + USERS.eleve.id);
    expect(after).toHaveLength(before.length);
  });
});
