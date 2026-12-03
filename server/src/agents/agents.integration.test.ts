// AGENTS — coordination et agent de suivi sur Postgres réel, avec les vraies routes d'exercices :
// un traitement par tentative (journal), signaux R1/R2/R3 sans répétition, fermeture automatique, accès enseignant,
// synthèse étudiant. Ignoré sans DATABASE_URL. Lignes « test-agent- », supprimées à la fin.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Auth } from '../auth/config.js';
import { openDb, closeDb, type Sql } from '../db/pool.js';
import { migrate } from '../db/migrate.js';
import { PostgresHistoryStore } from '../kt/pgHistoryStore.js';
import { KtClient } from '../kt/ktClient.js';
import { makeAccountLinker } from '../auth/link.js';
import { studentKeyFor } from '../auth/identity.js';
import { exerciseRoutes } from '../routes/exercises.js';
import { teacherExerciseRoutes } from '../routes/teacherExercises.js';
import { agentRoutes } from '../routes/agents.js';
import { LearningEvents } from '../learning/events.js';
import { AgentCoordinator } from './coordinator.js';
import { suiviAgent } from './suivi.js';

const URL = process.env.DATABASE_URL;
const P = 'test-agent-';
const describeDb = URL ? describe : describe.skip;
const USERS = {
  prof: { id: `${P}prof`, role: 'teacher', name: 'Prof Suivi' },
  autreProf: { id: `${P}prof2`, role: 'teacher', name: 'Autre' },
  eleve: { id: `${P}eleve`, role: 'student', name: 'Lina Haddad' },
} as const;
type Who = keyof typeof USERS;

function fakeAuth(): Auth {
  return {
    api: {
      getSession: async ({ headers }: { headers: Headers }) => {
        const who = headers.get('x-test-user') as Who | null;
        if (!who || !USERS[who]) return null;
        const u = USERS[who];
        return { user: { id: u.id, name: u.name, email: `${u.id}@example.test`, role: u.role, banned: false }, session: { id: who } };
      },
    },
  } as unknown as Auth;
}
const noKt = () => new KtClient('http://kt.invalid', 500, async () => { throw new Error('KT arrêté'); });

describeDb('AGENTS : coordination et agent de suivi (Postgres réel)', () => {
  let sql: Sql;
  let app: FastifyInstance;
  let subject = '';
  let compA = '';
  let compB = '';
  const exA: string[] = [];
  const exB: string[] = [];
  const events = new LearningEvents();
  let coord: AgentCoordinator;
  let clock = new Date();
  const call = (method: 'GET' | 'POST', url: string, who: Who, payload?: unknown) =>
    app.inject({ method, url, headers: { 'x-test-user': who }, payload: payload as Record<string, unknown> | undefined });

  /** Première réponse à un QCM : juste ou fausse. */
  const answer = async (exerciseId: string, correct: boolean) => {
    const [x] = await sql<Array<{ answer: { correct_id: string }; content: { choice_ids: string[] } }>>`select answer, content from exercises where id = ${exerciseId}`;
    const choice = correct ? x.answer.correct_id : x.content.choice_ids.find((c) => c !== x.answer.correct_id)!;
    const r = await call('POST', `/api/exercises/${exerciseId}/attempts`, 'eleve', { submission_id: randomUUID(), answer: { choice_id: choice } });
    expect(r.statusCode).toBe(201);
    await coord.idle();
  };
  const alerts = async (status = 'active') => (await call('GET', `/api/teacher/alerts?subject=${subject}&status=${status}`, 'prof')).json().alerts as Array<{ id: string; rule: string; competency: string | null; reason: string; status: string; resolution: string | null }>;

  const cleanup = async () => {
    const subj = sql`select id from subjects where code like ${P + '%'}`;
    await sql`delete from student_alerts where subject_id in (${subj})`;
    await sql`delete from agent_runs where event_key in (select submission_id::text from exercise_attempts where exercise_id in (select id from exercises where subject_id in (${subj})))`;
    await sql`delete from agent_runs where event_key like ${P + '%'}`;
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
    for (const u of Object.values(USERS)) await sql`insert into "user" (id, name, email, "emailVerified", role) values (${u.id}, ${u.name}, ${u.id + '@example.test'}, true, ${u.role})`;
    [{ id: subject }] = await sql<{ id: string }[]>`insert into subjects (code, name) values (${P + 's'}, 'Algorithmique (test)') returning id`;
    await sql`insert into enrollments (user_id, subject_id) values (${USERS.prof.id}, ${subject}), (${USERS.eleve.id}, ${subject})`;
    const session = { auth: fakeAuth(), allowAnonymous: false, linkAccount: makeAccountLinker(sql) };
    coord = new AgentCoordinator(sql, [suiviAgent], () => clock, `${P}verification`);
    coord.attach(events);
    app = Fastify();
    await app.register(exerciseRoutes({ session, sql, store: new PostgresHistoryStore(sql, 'gi-v1', true), client: noKt(), catalog: 'gi-v1', events }), { prefix: '/api' });
    await app.register(teacherExerciseRoutes({ session, sql }), { prefix: '/api' });
    await app.register(agentRoutes({ session, sql }), { prefix: '/api' });
    await app.ready();
    compA = (await call('POST', '/api/teacher/competencies', 'prof', { subject_id: subject, name: 'Boucles' })).json().id;
    compB = (await call('POST', '/api/teacher/competencies', 'prof', { subject_id: subject, name: 'Conditions' })).json().id;
    const mk = async (comp: string, i: number) => {
      const r = await call('POST', '/api/teacher/exercises', 'prof', { subject_id: subject, type: 'qcm', difficulty: 1, statement: `Question ${comp === compA ? 'A' : 'B'}${i}`, choices: ['oui', 'non'], correct_index: 0, hints: [], explanation: 'x', competency_ids: [comp] });
      await call('POST', `/api/teacher/exercises/${r.json().id}/publish`, 'prof');
      return r.json().id as string;
    };
    for (let i = 0; i < 6; i++) exA.push(await mk(compA, i));
    for (let i = 0; i < 6; i++) exB.push(await mk(compB, i));
  }, 60000);
  afterAll(async () => {
    if (!sql) return;
    try { await cleanup(); } finally { await app?.close(); await closeDb(sql); }
  });

  it('R1 : 3 premières réponses fausses de suite sur « Boucles » → un signal, raison lisible ; pas de répétition', async () => {
    await answer(exA[0], false);
    await answer(exA[1], false);
    expect(await alerts()).toHaveLength(0); // 2 réponses : pas assez de données
    await answer(exA[2], false);
    let a = await alerts();
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ rule: 'echecs-repetes', competency: 'Boucles', status: 'open' });
    expect(a[0].reason).toMatch(/^3 premières réponses incorrectes de suite en « Boucles »/);
    await answer(exA[3], false); // 4e échec : toujours un seul signal actif
    a = await alerts();
    expect(a.filter((x) => x.rule === 'echecs-repetes')).toHaveLength(1);
  });

  it('une tentative n’est traitée qu’une fois par agent (journal), même si l’événement est réémis', async () => {
    const [last] = await sql<{ submission_id: string }[]>`select submission_id from exercise_attempts where exercise_id = ${exA[3]}`;
    const again = await coord.handle({ submissionId: last.submission_id, studentKey: studentKeyFor(USERS.eleve.id), exerciseId: exA[3], subjectId: subject, competencyIds: [compA], correct: false, countedForKt: true, attemptNo: 1, at: new Date() });
    expect(again).toEqual({ suivi: 'already' });
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from agent_runs where agent = 'suivi' and event_key = ${last.submission_id} and status = 'done'`;
    expect(n).toBe(1);
  });

  it('R1 : une première réponse juste ferme le signal, avec la raison', async () => {
    await answer(exA[4], true);
    expect((await alerts()).filter((x) => x.rule === 'echecs-repetes')).toHaveLength(0);
    const closed = await alerts('resolved');
    expect(closed[0]).toMatchObject({ rule: 'echecs-repetes', status: 'resolved' });
    expect(closed[0].resolution).toMatch(/^première réponse juste le /);
  });

  it('R2 : réussite des 5 dernières premières réponses en baisse d’au moins 40 points → signal sur la matière', async () => {
    // Jusqu'ici dans la matière : F F F F V (1/5). On ajoute 5 justes (5/5), puis 5 réponses à 1/5.
    await answer(exB[0], true); await answer(exB[1], true); await answer(exB[2], true); await answer(exB[3], true); await answer(exB[4], true);
    expect((await alerts()).filter((x) => x.rule === 'baisse-resultats')).toHaveLength(0);
    await answer(exB[5], false); await answer(exA[5], true);
    // Exercices supplémentaires pour cinq nouvelles premières réponses.
    const more: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await call('POST', '/api/teacher/exercises', 'prof', { subject_id: subject, type: 'qcm', difficulty: 1, statement: `Question C${i}`, choices: ['oui', 'non'], correct_index: 0, hints: [], explanation: 'x', competency_ids: [compB] });
      await call('POST', `/api/teacher/exercises/${r.json().id}/publish`, 'prof');
      more.push(r.json().id);
    }
    for (const id of more) await answer(id, false);
    const a = (await alerts()).filter((x) => x.rule === 'baisse-resultats');
    expect(a).toHaveLength(1);
    // La règle se déclenche dès la 4e de ces réponses (2/5 contre 5/5) ; la 5e ne crée pas de second signal.
    expect(a[0].reason).toBe('Réussite des premières réponses en baisse dans « Algorithmique (test) » : 2/5 sur les 5 dernières, contre 5/5 sur les 5 précédentes.');
  }, 60000);

  it('R3 : inactivité détectée par la vérification périodique (une fois par heure), fermée par une nouvelle réponse', async () => {
    await sql`update exercise_attempts set created_at = created_at - interval '20 days' where exercise_id in (select id from exercises where subject_id = ${subject})`;
    clock = new Date();
    const s1 = await coord.sweep();
    expect(s1).toEqual({ suivi: 'done' });
    expect(await coord.sweep()).toEqual({ suivi: 'already' });
    const a = (await alerts()).filter((x) => x.rule === 'inactivite');
    expect(a).toHaveLength(1);
    expect(a[0].reason).toMatch(/^Aucune réponse dans « Algorithmique \(test\) » depuis 20 jours/);
    // Nouvelle heure : nouvelle vérification, mais pas de second signal actif.
    clock = new Date(clock.getTime() + 3_600_000);
    expect(await coord.sweep()).toEqual({ suivi: 'done' });
    expect((await alerts()).filter((x) => x.rule === 'inactivite')).toHaveLength(1);
    const [x] = await sql<{ id: string }[]>`select id from exercises where subject_id = ${subject} and statement = 'Question C2'`;
    // Nouvelle réponse (deuxième tentative de cet exercice) : l'activité reprend.
    const [e] = await sql<Array<{ answer: { correct_id: string } }>>`select answer from exercises where id = ${x.id}`;
    await call('POST', `/api/exercises/${x.id}/attempts`, 'eleve', { submission_id: randomUUID(), answer: { choice_id: e.answer.correct_id } });
    await coord.idle();
    expect((await alerts()).filter((x2) => x2.rule === 'inactivite')).toHaveLength(0);
  }, 30000);

  it('enseignant : vu, fermé avec note ; autre enseignant et étudiant refusés', async () => {
    const [a] = await alerts();
    expect((await call('POST', `/api/teacher/alerts/${a.id}/seen`, 'prof')).statusCode).toBe(200);
    expect((await call('POST', `/api/teacher/alerts/${a.id}/seen`, 'autreProf')).statusCode).toBe(404);
    expect((await call('GET', `/api/teacher/alerts?subject=${subject}`, 'autreProf')).statusCode).toBe(404);
    expect((await call('GET', `/api/teacher/alerts?subject=${subject}`, 'eleve')).statusCode).toBe(403);
    const r = await call('POST', `/api/teacher/alerts/${a.id}/resolve`, 'prof', { note: 'entretien fait' });
    expect(r.statusCode).toBe(200);
    const closed = (await alerts('resolved')).find((x) => x.id === a.id)!;
    expect(closed.resolution).toBe('fermé par Prof Suivi : entretien fait');
    expect((await call('POST', `/api/teacher/alerts/${a.id}/resolve`, 'prof')).statusCode).toBe(409);
  });

  it('journal des agents et synthèse de l’étudiant', async () => {
    const runs = (await call('GET', '/api/teacher/agents', 'prof')).json();
    expect(runs.find((r: { agent: string }) => r.agent === 'suivi').done).toBeGreaterThan(10);
    const syn = (await call('GET', '/api/me/synthesis', 'eleve')).json();
    expect(syn).toMatchObject({ days: 7, answers: 1 });
    expect(Array.isArray(syn.toReview)).toBe(true);
  });
});
