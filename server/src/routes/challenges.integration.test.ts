// DEFI.1 — défis sur Postgres réel avec le VRAI exécuteur Pyodide, LLM factice (réponses fixées par le test) :
// proposition vérifiée par exécution, refus d'une proposition fausse, validation par l'enseignant, invisibilité avant
// publication, points donnés une seule fois, badges, classement, accès refusé hors matière, contexte du tuteur.
// Ignoré sans DATABASE_URL. Lignes « test-defi- », supprimées à la fin.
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
import { exerciseRoutes } from './exercises.js';
import { teacherExerciseRoutes } from './teacherExercises.js';
import { challengeRoutes } from './challenges.js';
import { challengeJobsFor, teacherChallengeRoutes } from './teacherChallenges.js';
import { CodeRunner } from '../learning/codeRunner.js';
import type { JsonLlm } from '../challenges/llmJson.js';
import { challengeChatContext } from '../challenges/tutor.js';

const URL = process.env.DATABASE_URL;
const P = 'test-defi-';
const KC = `${P}kc`;
const describeDb = URL ? describe : describe.skip;
const USERS = {
  prof: { id: `${P}prof`, role: 'teacher', name: 'Prof Test' },
  autreProf: { id: `${P}prof2`, role: 'teacher', name: 'Autre Prof' },
  eleve: { id: `${P}eleve`, role: 'student', name: 'Amira Ben Salah' },
  eleve2: { id: `${P}eleve2`, role: 'student', name: 'Youssef Trabelsi' },
  dehors: { id: `${P}dehors`, role: 'student', name: 'Hors Matière' },
} as const;
type Who = keyof typeof USERS;

const GOOD = {
  titre: 'Somme des pairs',
  enonce: 'Écrivez somme_pairs(nombres) qui renvoie la somme des nombres pairs de la liste. Exemple : somme_pairs([1, 2, 4]) renvoie 6.',
  fonction: 'somme_pairs', parametres: ['nombres'],
  tests: [{ entrees: [[1, 2, 4]], sortie: 6 }, { entrees: [[]], sortie: 0 }, { entrees: [[3, 5]], sortie: 0 }, { entrees: [[-2, 8]], sortie: 6 }],
  solution: 'def somme_pairs(nombres):\n    return sum(n for n in nombres if n % 2 == 0)\n',
  indices: ['Parcourez la liste.', 'Un nombre pair a un reste nul modulo 2.'],
  explication: 'On additionne seulement les éléments dont le reste de la division par 2 est nul.',
};
// Sortie annoncée fausse (7 au lieu de 6) : la solution échoue → proposition refusée, jamais enregistrée.
const WRONG = { ...GOOD, titre: 'Proposition fausse', tests: [...GOOD.tests.slice(0, 3), { entrees: [[-2, 8]], sortie: 7 }] };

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
const fakeKt = () =>
  new KtClient('http://kt.invalid', 2000, async (url: string, init?: RequestInit) => {
    if (url.endsWith('/api/meta')) return new Response(JSON.stringify({ card: {}, skills: [{ id: KC, name: 'KC' }], examples: [] }), { status: 200 });
    const h = (JSON.parse(String(init?.body ?? '{}')) as { history?: Array<{ correct: number }> }).history ?? [];
    const p = h.length ? h.filter((x) => x.correct).length / h.length : 0.5;
    return new Response(JSON.stringify({ trace: [], mastery: { [KC]: Math.max(0.01, Math.min(0.99, p)) }, candidate: 0.5 }), { status: 200 });
  });

describeDb('DEFI.1 : défis, points, badges, classement (Postgres réel, Pyodide réel)', () => {
  let sql: Sql;
  let app: FastifyInstance;
  let subject = '';
  let otherSubject = '';
  let comp = '';
  let challengeId = '';
  const runner = new CodeRunner({ timeoutMs: 4000 });
  const answers: string[] = [];
  const llm: JsonLlm = { provider: 'test', model: 'modele-test', complete: async () => answers.shift() ?? 'rien' };
  let jobs: ReturnType<typeof challengeJobsFor>;
  const call = (method: 'GET' | 'POST' | 'PATCH', url: string, who: Who | null, payload?: unknown) =>
    app.inject({ method, url, headers: who ? { 'x-test-user': who } : {}, payload: payload as Record<string, unknown> | undefined });

  const cleanup = async () => {
    const subj = sql`select id from subjects where code like ${P + '%'}`;
    await sql`delete from student_badges where student_id in (select id from students where pseudonym like ${'acct-' + P + '%'})`;
    await sql`delete from challenge_solves where challenge_id in (select id from challenges where subject_id in (${subj}))`;
    await sql`delete from exercise_attempts where exercise_id in (select id from exercises where subject_id in (${subj}))`;
    await sql`delete from interactions where student_id in (select id from students where pseudonym like ${'acct-' + P + '%'})`;
    await sql`delete from challenges where subject_id in (${subj})`;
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
    for (const u of Object.values(USERS)) await sql`insert into "user" (id, name, email, "emailVerified", role) values (${u.id}, ${u.name}, ${u.id + '@example.test'}, true, ${u.role})`;
    await sql`insert into skills (id, name, course, catalog_version, model_id, course_slug) values (${P + 'skill'}, 'KC', 'test', 'gi-v1', ${KC}, ${P + 'c'})`;
    [{ id: subject }] = await sql<{ id: string }[]>`insert into subjects (code, name) values (${P + 's'}, 'Python défis') returning id`;
    [{ id: otherSubject }] = await sql<{ id: string }[]>`insert into subjects (code, name) values (${P + 's2'}, 'Autre matière') returning id`;
    await sql`insert into enrollments (user_id, subject_id) values (${USERS.prof.id}, ${subject}), (${USERS.eleve.id}, ${subject}), (${USERS.eleve2.id}, ${subject}),
                (${USERS.autreProf.id}, ${otherSubject}), (${USERS.dehors.id}, ${otherSubject})`;
    [{ id: comp }] = await sql<{ id: string }[]>`insert into competencies (subject_id, code, name, kt_skill_id, sort_order) values (${subject}, ${P + 'boucles'}, 'Boucles', ${KC}, 1) returning id`;
    const store = new PostgresHistoryStore(sql, 'gi-v1', true);
    const client = fakeKt();
    const session = { auth: fakeAuth(), allowAnonymous: false, linkAccount: makeAccountLinker(sql) };
    runner.warmUp();
    jobs = challengeJobsFor(sql, llm, runner);
    app = Fastify();
    await app.register(exerciseRoutes({ session, sql, store, client, catalog: 'gi-v1', codeRunner: runner }), { prefix: '/api' });
    await app.register(teacherExerciseRoutes({ session, sql, codeGrading: true }), { prefix: '/api' });
    await app.register(challengeRoutes({ session, sql, store, client, catalog: 'gi-v1', codeRunner: runner }), { prefix: '/api' });
    await app.register(teacherChallengeRoutes({ session, sql, llm, llmReason: null, codeRunner: runner, jobs }), { prefix: '/api' });
    await app.ready();
  }, 60000);
  afterAll(async () => {
    await runner.close();
    if (!sql) return;
    try { await cleanup(); } finally { await app?.close(); await closeDb(sql); }
  });

  it('génération : une proposition vérifiée enregistrée, une proposition fausse refusée avec sa raison', async () => {
    answers.push(JSON.stringify(GOOD), JSON.stringify(WRONG), 'pas du json', JSON.stringify(WRONG));
    const r = await call('POST', '/api/teacher/challenges/generate', 'prof', { subject_id: subject, competency_id: comp, level: 1, count: 2 });
    expect(r.statusCode).toBe(202);
    await jobs.idle();
    const job = (await call('GET', `/api/teacher/challenges/jobs?subject=${subject}`, 'prof')).json()[0];
    expect(job).toMatchObject({ status: 'done', processed: 2, model: 'modele-test' });
    expect(job.accepted).toHaveLength(1);
    expect(job.rejected[0].reasons.join(' ')).toMatch(/échoue au test 4/);
    challengeId = job.accepted[0];
    const list = (await call('GET', `/api/teacher/challenges?subject=${subject}`, 'prof')).json();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ status: 'proposed', title: 'Somme des pairs', xp: 50, verification: { testsPassed: 4, total: 4, starterFails: true } });
    const detail = (await call('GET', `/api/teacher/challenges/${challengeId}`, 'prof')).json();
    expect(detail.referenceSolution).toContain('def somme_pairs');
    expect(detail.generator).toMatchObject({ provider: 'test', model: 'modele-test', promptVersion: 'defi-v1' });
  }, 120000);

  it('avant publication : invisible des étudiants, absent de la banque et de la liste d’exercices', async () => {
    expect((await call('GET', `/api/challenges/${challengeId}`, 'eleve')).statusCode).toBe(404);
    expect((await call('GET', '/api/challenges', 'eleve')).json().challenges).toHaveLength(0);
    expect((await call('GET', `/api/teacher/exercises?subject=${subject}`, 'prof')).json()).toHaveLength(0);
    const [{ exercise_id }] = await sql<{ exercise_id: string }[]>`select exercise_id from challenges where id = ${challengeId}`;
    expect((await call('GET', `/api/teacher/exercises/${exercise_id}`, 'prof')).statusCode).toBe(404);
  });

  it('accès : un enseignant d’une autre matière ne voit ni ne publie rien', async () => {
    expect((await call('GET', `/api/teacher/challenges/${challengeId}`, 'autreProf')).statusCode).toBe(404);
    expect((await call('POST', `/api/teacher/challenges/${challengeId}/publish`, 'autreProf')).statusCode).toBe(404);
    expect((await call('POST', `/api/teacher/challenges/${challengeId}/publish`, 'eleve')).statusCode).toBe(403);
  });

  it('l’enseignant modifie puis publie ; l’étudiant voit le défi sans la solution', async () => {
    expect((await call('PATCH', `/api/teacher/challenges/${challengeId}`, 'prof', { xp: 80, title: 'Somme des nombres pairs' })).statusCode).toBe(200);
    const pub = await call('POST', `/api/teacher/challenges/${challengeId}/publish`, 'prof');
    expect(pub.statusCode).toBe(200);
    expect((await call('PATCH', `/api/teacher/challenges/${challengeId}`, 'prof', { xp: 500 })).statusCode).toBe(409);
    const list = (await call('GET', '/api/challenges', 'eleve')).json();
    expect(list.challenges).toHaveLength(1);
    expect(list.challenges[0]).toMatchObject({ title: 'Somme des nombres pairs', xp: 80, solved: false, levelLabel: 'débutant' });
    expect(list.rewards).toMatchObject({ xp: 0, solved: 0 });
    const d = await call('GET', `/api/challenges/${challengeId}`, 'eleve');
    expect(d.json()).toMatchObject({ solved: false, referenceSolution: null, explanation: null, starter: 'def somme_pairs(nombres):\n    # votre code ici\n    pass\n' });
    expect(d.body).not.toContain('sum(n for n');
    expect(d.body).not.toContain('"output"');
    expect((await call('GET', `/api/challenges/${challengeId}`, 'dehors')).statusCode).toBe(404);
    // Pas accessible par la route des exercices ordinaires.
    const [{ exercise_id }] = await sql<{ exercise_id: string }[]>`select exercise_id from challenges where id = ${challengeId}`;
    expect((await call('GET', `/api/exercises/${exercise_id}`, 'eleve')).statusCode).toBe(404);
    expect((await call('POST', `/api/exercises/${exercise_id}/attempts`, 'eleve', { submission_id: randomUUID(), answer: { text: GOOD.solution } })).statusCode).toBe(404);
  });

  it('tentative fausse : aucun point ; tentative juste : points une seule fois, badges, solution montrée', async () => {
    const wrong = await call('POST', `/api/challenges/${challengeId}/attempts`, 'eleve', { submission_id: randomUUID(), answer: { text: 'def somme_pairs(nombres):\n    return sum(nombres)' } });
    expect(wrong.statusCode).toBe(201);
    expect(wrong.json()).toMatchObject({ correct: false, reward: null, referenceSolution: null });
    const sub = randomUUID();
    const right = await call('POST', `/api/challenges/${challengeId}/attempts`, 'eleve', { submission_id: sub, answer: { text: 'def somme_pairs(nombres):\n    t = 0\n    for n in nombres:\n        if n % 2 == 0:\n            t += n\n    return t' } });
    expect(right.json()).toMatchObject({ correct: true, attemptNo: 2, reward: { awarded: true, xp: 80, totalXp: 80, newBadges: [{ code: 'premier-defi', label: 'Premier défi' }] } });
    expect(right.json().referenceSolution).toContain('def somme_pairs');
    // Même envoi rejoué (coupure réseau) : rien de plus.
    const again = await call('POST', `/api/challenges/${challengeId}/attempts`, 'eleve', { submission_id: sub, answer: { text: 'x' } });
    expect(again.statusCode).toBe(200);
    expect(again.json().reward).toMatchObject({ awarded: false, xp: 80, totalXp: 80, newBadges: [] });
    // Nouvelle réussite : toujours 80 au total.
    const third = await call('POST', `/api/challenges/${challengeId}/attempts`, 'eleve', { submission_id: randomUUID(), answer: { text: GOOD.solution } });
    expect(third.json().reward).toMatchObject({ awarded: false, totalXp: 80 });
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from challenge_solves where challenge_id = ${challengeId}`;
    expect(n).toBe(1);
    // L'interaction lue par simpleKT porte la source « challenge » (première réponse seulement).
    const src = await sql<{ source: string }[]>`select i.source from interactions i join students s on s.id = i.student_id where s.pseudonym = ${studentKeyFor(USERS.eleve.id)}`;
    expect(src.map((r) => r.source)).toEqual(['challenge']);
    const d = (await call('GET', `/api/challenges/${challengeId}`, 'eleve')).json();
    expect(d).toMatchObject({ solved: true, solve: { xp: 80, attemptNo: 2 } });
    expect(d.referenceSolution).toContain('def somme_pairs');
  }, 60000);

  it('du premier coup : badge en plus ; classement de la matière, nom abrégé', async () => {
    const r = await call('POST', `/api/challenges/${challengeId}/attempts`, 'eleve2', { submission_id: randomUUID(), answer: { text: GOOD.solution } });
    expect(r.json().reward.newBadges.map((b: { code: string }) => b.code)).toEqual(['premier-defi', 'du-premier-coup']);
    const lb = (await call('GET', `/api/challenges/leaderboard?subject=${subject}`, 'eleve')).json();
    expect(lb.participants).toBe(2);
    expect(lb.top.map((e: { name: string; rank: number; xp: number }) => [e.name, e.rank, e.xp])).toEqual([['Amira S.', 1, 80], ['Youssef T.', 1, 80]]);
    expect(lb.me).toMatchObject({ name: 'Amira S.', me: true });
    expect(JSON.stringify(lb)).not.toContain('example.test');
    expect((await call('GET', `/api/challenges/leaderboard?subject=${subject}`, 'dehors')).statusCode).toBe(404);
    const rewards = (await call('GET', '/api/challenges', 'eleve2')).json().rewards;
    expect(rewards.badges.filter((b: { awardedAt: string | null }) => b.awardedAt).map((b: { code: string }) => b.code).sort()).toEqual(['du-premier-coup', 'premier-defi']);
  }, 30000);

  it('réussite enregistrée sans ses points (coupure) : rattrapée à la lecture, sans doublon', async () => {
    const [st] = await sql<{ id: string }[]>`select id from students where pseudonym = ${studentKeyFor(USERS.eleve2.id)}`;
    await sql`delete from challenge_solves where challenge_id = ${challengeId} and student_id = ${st.id}`;
    const d = (await call('GET', `/api/challenges/${challengeId}`, 'eleve2')).json();
    expect(d).toMatchObject({ solved: true, solve: { xp: 80, attemptNo: 1 } });
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from challenge_solves where challenge_id = ${challengeId}`;
    expect(n).toBe(2);
  });

  it('contexte du tuteur : solution de référence seulement après la réussite, rien hors matière', async () => {
    const solver = await challengeChatContext(sql, { userId: USERS.eleve.id, role: 'student', key: studentKeyFor(USERS.eleve.id) }, challengeId);
    expect(solver).toMatchObject({ solved: true, lastCorrect: true });
    expect(solver?.referenceSolution).toContain('def somme_pairs');
    await sql`insert into enrollments (user_id, subject_id) values (${USERS.dehors.id}, ${subject})`;
    const newcomer = await challengeChatContext(sql, { userId: USERS.dehors.id, role: 'student', key: studentKeyFor(USERS.dehors.id) }, challengeId);
    expect(newcomer).toMatchObject({ solved: false, referenceSolution: null, lastCode: null });
    await sql`delete from enrollments where user_id = ${USERS.dehors.id} and subject_id = ${subject}`;
    expect(await challengeChatContext(sql, { userId: USERS.dehors.id, role: 'student', key: studentKeyFor(USERS.dehors.id) }, challengeId)).toBeNull();
  });

  it('archivage : le défi disparaît pour les étudiants, les points acquis restent', async () => {
    expect((await call('POST', `/api/teacher/challenges/${challengeId}/archive`, 'prof')).statusCode).toBe(200);
    expect((await call('GET', `/api/challenges/${challengeId}`, 'eleve')).statusCode).toBe(404);
    expect((await call('POST', `/api/challenges/${challengeId}/attempts`, 'eleve', { submission_id: randomUUID(), answer: { text: GOOD.solution } })).statusCode).toBe(404);
    expect((await call('GET', '/api/challenges', 'eleve')).json().rewards.xp).toBe(80);
  });

  it('génération impossible sans LLM réel : 503 avec la raison, rien de simulé', async () => {
    const off = Fastify();
    const session = { auth: fakeAuth(), allowAnonymous: false, linkAccount: makeAccountLinker(sql) };
    await off.register(teacherChallengeRoutes({ session, sql, llm: null, llmReason: 'Aucun LLM réel n’est configuré (LLM_PROVIDER=mock)', codeRunner: runner }), { prefix: '/api' });
    await off.ready();
    const cfg = await off.inject({ method: 'GET', url: '/api/teacher/challenges/config', headers: { 'x-test-user': 'prof' } });
    expect(cfg.json()).toMatchObject({ available: false, reason: expect.stringContaining('mock') });
    const r = await off.inject({ method: 'POST', url: '/api/teacher/challenges/generate', headers: { 'x-test-user': 'prof' }, payload: { subject_id: subject, competency_id: comp, level: 2 } });
    expect(r.statusCode).toBe(503);
    expect(r.json().code).toBe('GENERATION_UNAVAILABLE');
    await off.close();
  });
});
