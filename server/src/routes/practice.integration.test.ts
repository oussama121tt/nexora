// ENTRAÎNEMENT — cours privés de l'étudiant et tests d'entraînement, sur Postgres réel, avec un LLM FACTICE (réponses
// JSON écrites par le test, pour contrôler les cas : question appuyée sur le passage, citation inventée…).
// La qualité des questions du vrai modèle n'est PAS mesurée ici. Ignoré sans DATABASE_URL. Lignes « test-entr- ».
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Auth } from '../auth/config.js';
import { openDb, closeDb, type Sql } from '../db/pool.js';
import { migrate } from '../db/migrate.js';
import { makeAccountLinker } from '../auth/link.js';
import { EmbedQueue } from '../rag/uploads.js';
import { RagSearch } from '../rag/search.js';
import { practiceRoutes } from './practice.js';
import { teacherCourseRoutes } from './teacherCourses.js';
import { PracticeJobs } from '../practice/jobs.js';
import { practiceChatContext, practiceInstructions } from '../practice/tutor.js';
import type { JsonLlm } from '../challenges/llmJson.js';
import type { LLMMessage } from '../providers/llm/types.js';
import { makePdf } from '../rag/testFixtures.js';
import { ingestOneFile } from '../rag/ingest.js';
import { writeFileSync } from 'node:fs';

const URL = process.env.DATABASE_URL;
const P = 'test-entr-';
const describeDb = URL ? describe : describe.skip;
const USERS = {
  eleve: { id: `${P}eleve`, role: 'student', name: 'Élève Un' },
  autre: { id: `${P}autre`, role: 'student', name: 'Élève Deux' },
  prof: { id: `${P}prof`, role: 'teacher', name: 'Prof' },
} as const;
type Who = keyof typeof USERS;
function fakeAuth(): Auth {
  return { api: { getSession: async ({ headers }: { headers: Headers }) => {
    const who = headers.get('x-test-user') as Who | null;
    if (!who || !USERS[who]) return null;
    const u = USERS[who];
    return { user: { id: u.id, name: u.name, email: `${u.id}@example.test`, role: u.role, banned: false }, session: { id: who } };
  } } } as unknown as Auth;
}
function multipart(filename: string, data: Buffer) {
  const b = '----nexora' + Math.random().toString(16).slice(2);
  const head = Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`);
  return { payload: Buffer.concat([head, data, Buffer.from(`\r\n--${b}--\r\n`)]), headers: { 'content-type': `multipart/form-data; boundary=${b}` } };
}

const PAGE1 = ['La troisieme forme normale exige que la relation soit en deuxieme forme normale.', 'Aucun attribut non cle ne depend d un autre attribut non cle.', 'On elimine ainsi les dependances transitives entre attributs.'];
const PAGE2 = ['La jointure combine deux relations selon une condition de rapprochement.', 'Le resultat contient les tuples concatenes qui verifient la condition.', 'La jointure naturelle utilise les attributs de meme nom.'];

/** LLM factice : lit le passage du prompt et rend une question appuyée dessus (ou une citation inventée si demandé). */
class FakeLlm implements JsonLlm {
  provider = 'test'; model = 'fake-7b'; calls = 0; invent = false;
  /** Génération retenue tant que hold n'est pas résolu (pour tester l'état « en préparation » sans course). */
  hold: Promise<void> = Promise.resolve();
  async complete(messages: LLMMessage[]): Promise<string> {
    await this.hold;
    this.calls += 1;
    const user = messages[messages.length - 1].content;
    const qcm = messages[0].content.includes('"choix"');
    const jointure = user.includes('jointure');
    const citation = this.invent ? 'une phrase qui ne figure nulle part dans le cours' : (jointure ? 'combine deux relations selon une condition de rapprochement' : 'elimine ainsi les dependances transitives');
    if (qcm) return JSON.stringify({ enonce: jointure ? 'Que fait une jointure ?' : 'Que permet la troisième forme normale ?', choix: jointure ? ['Elle combine deux relations', 'Elle trie une relation', 'Elle supprime des colonnes', 'Elle crée un index'] : ['Éliminer les dépendances transitives', 'Créer des clés étrangères', 'Trier les tuples', 'Ajouter des index'], bonne: 0, explication: 'Le passage du cours le dit explicitement, les autres choix ne sont pas mentionnés.', citation });
    if (this.invent) return JSON.stringify({ phrase: 'Une phrase ___ qui ne figure pas dans le cours.', reponses: ['inventée'], explication: 'Le passage du cours ne le dit pas du tout.' });
    return JSON.stringify({ phrase: jointure ? 'La ___ combine deux relations selon une condition de rapprochement.' : 'On elimine ainsi les dependances ___ entre attributs.', reponses: jointure ? ['jointure'] : ['transitives'], explication: 'Le passage du cours le dit explicitement : voir la phrase.' });
  }
}

describeDb('ENTRAÎNEMENT : cours privés et tests d’entraînement (Postgres réel, LLM factice)', () => {
  let sql: Sql;
  let app: FastifyInstance;
  let subject = '';
  let docId = '';
  let testId = '';
  const llm = new FakeLlm();
  let jobs: PracticeJobs;
  const dir = mkdtempSync(join(tmpdir(), 'nexora-entr-'));
  const call = (method: 'GET' | 'POST' | 'DELETE', url: string, who: Who, payload?: unknown) =>
    app.inject({ method, url, headers: { 'x-test-user': who }, payload: payload as Record<string, unknown> | undefined });
  const upload = (who: Who, filename: string, data: Buffer, subj = subject) => {
    const m = multipart(filename, data);
    return app.inject({ method: 'POST', url: `/api/practice/documents?subject=${subj}`, headers: { ...m.headers, 'x-test-user': who }, payload: m.payload });
  };
  const cleanup = async () => {
    await sql`delete from practice_tests where user_id like ${P + '%'}`;
    await sql`delete from rag_documents where subject_id in (select id from subjects where code like ${P + '%'})`;
    await sql`delete from subjects where code like ${P + '%'}`;
    await sql`delete from students where pseudonym like ${'acct-' + P + '%'}`;
    await sql`delete from "user" where id like ${P + '%'}`;
  };

  beforeAll(async () => {
    sql = openDb(URL!);
    await migrate(sql);
    await cleanup();
    for (const u of Object.values(USERS)) await sql`insert into "user" (id, name, email, "emailVerified", role) values (${u.id}, ${u.name}, ${u.id + '@example.test'}, true, ${u.role})`;
    [{ id: subject }] = await sql<{ id: string }[]>`insert into subjects (code, name) values (${P + 'bd'}, 'BD (test)') returning id`;
    await sql`insert into enrollments (user_id, subject_id) values (${USERS.eleve.id}, ${subject}), (${USERS.autre.id}, ${subject}), (${USERS.prof.id}, ${subject})`;
    const session = { auth: fakeAuth(), allowAnonymous: false, linkAccount: makeAccountLinker(sql) };
    const embeds = new EmbedQueue(sql, null);
    jobs = new PracticeJobs({ sql, llm, runner: null });
    app = Fastify();
    await app.register(practiceRoutes({ session, sql, uploadDir: dir, maxMb: 5, embeds, jobs, jobsReason: null, runner: null }), { prefix: '/api' });
    await app.register(teacherCourseRoutes({ session, sql, uploadDir: dir, maxMb: 5, embeds }), { prefix: '/api' });
    await app.ready();
  });
  afterAll(async () => {
    rmSync(dir, { recursive: true, force: true });
    if (!sql) return;
    try { await cleanup(); } finally { await app?.close(); await closeDb(sql); }
  });

  it('dépôt privé : indexé, visible de son propriétaire seulement (liste, recherche de la tutrice, page enseignant)', async () => {
    const r = await upload('eleve', 'Mes notes BD.pdf', makePdf([PAGE1, PAGE2]));
    expect(r.statusCode).toBe(201);
    expect(r.json().report).toMatchObject({ status: 'indexed', units: 2 });
    const mine = (await call('GET', '/api/practice/documents', 'eleve')).json();
    expect(mine).toHaveLength(1);
    docId = mine[0].id;
    expect((await call('GET', '/api/practice/documents', 'autre')).json()).toEqual([]);
    expect((await call('GET', `/api/teacher/courses?subject=${subject}`, 'prof')).json().documents).toEqual([]);
    const search = new RagSearch(sql, null, { dense: 0.1, lexical: 0.01, calibrated: false });
    expect((await search.search('jointure condition rapprochement', [subject], 4, 30, { viewerId: USERS.eleve.id })).hits.length).toBeGreaterThan(0);
    expect((await search.search('jointure condition rapprochement', [subject], 4, 30, { viewerId: USERS.autre.id })).hits).toEqual([]);
    expect((await search.search('jointure condition rapprochement', [subject], 4)).hits).toEqual([]);
  });

  it('accès : matière non suivie 404, enseignant 403, document d’un autre 404', async () => {
    const [{ id: other }] = await sql<{ id: string }[]>`insert into subjects (code, name) values (${P + 'autre'}, 'Autre') returning id`;
    expect((await upload('eleve', 'x.pdf', makePdf([PAGE1]), other)).statusCode).toBe(404);
    expect((await upload('prof', 'x.pdf', makePdf([PAGE1]))).statusCode).toBe(403);
    expect((await call('DELETE', `/api/practice/documents/${docId}`, 'autre')).statusCode).toBe(404);
    expect((await call('POST', '/api/practice/tests', 'autre', { document_id: docId, kind: 'qcm', count: 2, difficulty: 1 })).statusCode).toBe(404);
  });

  it('test QCM : généré en arrière-plan, contrôlé, puis montré SANS bonne réponse ni explication', async () => {
    let release!: () => void;
    llm.hold = new Promise<void>((res) => { release = res; });
    const r = await call('POST', '/api/practice/tests', 'eleve', { document_id: docId, kind: 'qcm', count: 2, difficulty: 1 });
    expect(r.statusCode).toBe(202);
    expect(r.json()).toMatchObject({ status: 'generating', questionType: 'qcm', python: false });
    testId = r.json().id;
    expect((await call('GET', `/api/practice/tests/${testId}`, 'eleve')).json()).toMatchObject({ status: 'generating', questions: [] });
    expect((await call('POST', '/api/practice/tests', 'eleve', { document_id: docId, kind: 'qcm', count: 2, difficulty: 1 })).statusCode).toBe(409);
    release();
    await jobs.idle();
    const t = await call('GET', `/api/practice/tests/${testId}`, 'eleve');
    expect(t.json()).toMatchObject({ status: 'ready', generation: { accepted: 2, asked: 2, model: 'fake-7b' } });
    expect(t.json().questions).toHaveLength(2);
    expect(t.body).not.toContain('explicitement');
    expect(t.body).not.toContain('"expected"');
    expect((await call('GET', `/api/practice/tests/${testId}`, 'autre')).statusCode).toBe(404);
  });

  it('copie : corrigée par le serveur ; réponse fausse expliquée avec la bonne réponse et le passage du cours ; une seule copie', async () => {
    const t = (await call('GET', `/api/practice/tests/${testId}`, 'eleve')).json() as { questions: Array<{ id: string; choices: Array<{ id: string; label: string }> }> };
    const [q1, q2] = t.questions;
    const right = q1.choices.find((c) => /éliminer|combine/i.test(c.label))!;
    const wrong = q2.choices.find((c) => !/éliminer|combine/i.test(c.label))!;
    const s = await call('POST', `/api/practice/tests/${testId}/submit`, 'eleve', { answers: [{ question_id: q1.id, answer: { choice_id: right.id } }, { question_id: q2.id, answer: { choice_id: wrong.id } }] });
    expect(s.json()).toMatchObject({ score: 1, total: 2 });
    const res = (await call('GET', `/api/practice/tests/${testId}`, 'eleve')).json();
    expect(res.status).toBe('submitted');
    expect(res.questions[0]).toMatchObject({ correct: true });
    expect(res.questions[1]).toMatchObject({ correct: false, given: wrong.label, sourceRef: expect.stringMatching(/^p\. [12]$/) });
    expect(res.questions[1].expected).toMatch(/Éliminer|combine/);
    expect(res.questions[1].explanation.length).toBeGreaterThan(10);
    expect(res.suggestion).toMatchObject({ difficulty: 1, focus: 1 });
    expect((await call('POST', `/api/practice/tests/${testId}/submit`, 'eleve', { answers: [] })).statusCode).toBe(409);
    // Aucun effet sur le suivi officiel : ni tentative d'exercice ni interaction KT.
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from exercise_attempts a join students s on s.id = a.student_id where s.pseudonym = ${'acct-' + USERS.eleve.id}`;
    expect(n).toBe(0);
  });

  it('tutrice : contexte de la question corrigée pour son propriétaire seulement, données neutralisées', async () => {
    const res = (await call('GET', `/api/practice/tests/${testId}`, 'eleve')).json();
    const wrongQ = res.questions[1].id;
    const ctx = await practiceChatContext(sql, USERS.eleve.id, wrongQ);
    expect(ctx).toMatchObject({ correct: false, position: 2 });
    expect(practiceInstructions(ctx!)).toContain('BONNE RÉPONSE');
    expect(await practiceChatContext(sql, USERS.autre.id, wrongQ)).toBeNull();
  });

  it('nouveau test : reprend d’abord le passage de la question ratée (personnalisation) ; réponse courte hors Python', async () => {
    const res = (await call('GET', `/api/practice/tests/${testId}`, 'eleve')).json();
    const missedRef = res.questions[1].sourceRef;
    const r = await call('POST', '/api/practice/tests', 'eleve', { document_id: docId, kind: 'exercices', count: 1, difficulty: 1, previous_test_id: testId });
    expect(r.json()).toMatchObject({ questionType: 'completer', focus: 1 });
    await jobs.idle();
    const t2 = (await call('GET', `/api/practice/tests/${r.json().id}`, 'eleve')).json();
    expect(t2.status).toBe('ready');
    expect(t2.questions[0].sourceRef).toBe(missedRef);
    const answer = missedRef === 'p. 2' ? 'Jointure' : 'transitives';
    const s = await call('POST', `/api/practice/tests/${t2.id}/submit`, 'eleve', { answers: [{ question_id: t2.questions[0].id, answer: { text: answer } }] });
    expect(s.json()).toMatchObject({ score: 1, total: 1 });
  });

  it('contrôle : une citation qui ne vient pas du cours fait écarter la question ; rien d’inventé n’est gardé', async () => {
    llm.invent = true;
    try {
      const r = await call('POST', '/api/practice/tests', 'eleve', { document_id: docId, kind: 'qcm', count: 1, difficulty: 2 });
      await jobs.idle();
      const t = (await call('GET', `/api/practice/tests/${r.json().id}`, 'eleve')).json();
      expect(t.status).toBe('failed');
      expect(t.error).toMatch(/aucune question n’a passé les contrôles/);
      const [{ g }] = await sql<{ g: { rejected: Array<{ reasons: string[] }> } }[]>`select generation as g from practice_tests where id = ${r.json().id}`;
      expect(g.rejected[0].reasons.join(' ')).toMatch(/citation ne vient pas du passage/);
    } finally { llm.invent = false; }
  });

  it('cours de la matière : listé et utilisable pour un test ; cours d’une matière non suivie : ni listé ni utilisable', async () => {
    const m = multipart('Cours prof jointures.pdf', makePdf([PAGE2, PAGE1]));
    const up = await app.inject({ method: 'POST', url: `/api/teacher/courses?subject=${subject}`, headers: { ...m.headers, 'x-test-user': 'prof' }, payload: m.payload });
    expect(up.statusCode).toBe(201);
    const [{ id: other }] = await sql<{ id: string }[]>`select id from subjects where code = ${P + 'autre'}`;
    const f = join(dir, 'hors.pdf');
    writeFileSync(f, makePdf([PAGE1]));
    const hors = await ingestOneFile(sql, { subjectId: other, rel: 'depot/hors.pdf', file: f, from: { origin: 'upload', uploadedBy: null, storedPath: null } });
    const list = (await call('GET', '/api/practice/course-documents', 'eleve')).json() as Array<{ id: string; title: string }>;
    expect(list.map((d) => d.title)).toEqual(['Cours prof jointures']);
    expect((await call('GET', '/api/practice/course-documents', 'prof')).statusCode).toBe(403);
    expect((await call('POST', '/api/practice/tests', 'eleve', { document_id: hors.documentId, kind: 'qcm', count: 1, difficulty: 1 })).statusCode).toBe(404);
    const r = await call('POST', '/api/practice/tests', 'eleve', { document_id: list[0].id, kind: 'qcm', count: 1, difficulty: 1 });
    expect(r.statusCode).toBe(202);
    await jobs.idle();
    expect((await call('GET', `/api/practice/tests/${r.json().id}`, 'eleve')).json()).toMatchObject({ status: 'ready', documentTitle: 'Cours prof jointures' });
    // Le cours de la matière ne se supprime pas depuis l'entraînement.
    expect((await call('DELETE', `/api/practice/documents/${list[0].id}`, 'eleve')).statusCode).toBe(404);
  });

  it('suppression du document : les tests passés restent consultables', async () => {
    expect((await call('DELETE', `/api/practice/documents/${docId}`, 'eleve')).statusCode).toBe(200);
    const t = await call('GET', `/api/practice/tests/${testId}`, 'eleve');
    expect(t.json()).toMatchObject({ status: 'submitted', documentTitle: 'Mes notes BD', documentId: null });
  });
});
