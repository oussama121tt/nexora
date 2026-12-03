// AGENTS — exercices et quiz proposés par l'IA (agent d'évaluation) et ressource du cours (agent de personnalisation),
// sur Postgres réel ; LLM factice, exécuteur Pyodide réel. Lignes « test-ia- ».
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Auth } from '../auth/config.js';
import { openDb, closeDb, type Sql } from '../db/pool.js';
import { migrate } from '../db/migrate.js';
import { teacherExerciseRoutes } from '../routes/teacherExercises.js';
import { teacherAiContentRoutes } from '../routes/teacherAiContent.js';
import { ContentJobs, qcmProblems } from './contentGen.js';
import { CodeRunner } from '../learning/codeRunner.js';
import type { JsonLlm } from '../challenges/llmJson.js';
import { resourceFor } from '../learning/resources.js';

const URL = process.env.DATABASE_URL;
const P = 'test-ia-';
const describeDb = URL ? describe : describe.skip;
function fakeAuth(): Auth {
  return { api: { getSession: async ({ headers }: { headers: Headers }) => {
    const who = headers.get('x-test-user');
    if (who !== 'prof' && who !== 'autre') return null;
    return { user: { id: `${P}${who}`, name: `Prof ${who}`, email: `${P}${who}@example.test`, role: 'teacher', banned: false }, session: { id: who } };
  } } } as unknown as Auth;
}
const QCM = { enonce: 'Que renvoie une fonction Python sans instruction return ?', choix: ['None', '0', 'Une chaîne vide', 'Une erreur'], bonne: 0, indices: ['Essayez print(f()).'], explication: 'Une fonction sans return renvoie implicitement None ; 0, la chaîne vide et l’erreur sont des confusions fréquentes.' };
const CODE = {
  titre: 'Double', enonce: 'Écrivez double(n) qui renvoie le double de n. Exemple : double(3) renvoie 6.', fonction: 'double', parametres: ['n'],
  tests: [{ entrees: [3], sortie: 6 }, { entrees: [0], sortie: 0 }, { entrees: [-2], sortie: -4 }],
  solution: 'def double(n):\n    return 2 * n\n', indices: ['Multipliez par 2.'], explication: 'On multiplie l’argument par deux et on renvoie le résultat.',
};

describeDb('AGENTS : contenus proposés par l’IA et ressources (Postgres réel)', () => {
  let sql: Sql;
  let app: FastifyInstance;
  let subject = '';
  let comp = '';
  const runner = new CodeRunner({ timeoutMs: 4000 });
  const answers: string[] = [];
  const llm: JsonLlm = { provider: 'test', model: 'modele-test', complete: async () => answers.shift() ?? 'rien' };
  let jobs: ContentJobs;
  const call = (method: 'GET' | 'POST', url: string, who: string, payload?: unknown) =>
    app.inject({ method, url, headers: { 'x-test-user': who }, payload: payload as Record<string, unknown> | undefined });

  const cleanup = async () => {
    const subj = sql`select id from subjects where code like ${P + '%'}`;
    await sql`delete from assessments where subject_id in (${subj})`;
    await sql`delete from exercise_competencies where exercise_id in (select id from exercises where subject_id in (${subj}))`;
    await sql`delete from exercises where subject_id in (${subj})`;
    await sql`delete from rag_documents where subject_id in (${subj})`;
    await sql`delete from competencies where subject_id in (${subj})`;
    await sql`delete from subjects where code like ${P + '%'}`;
    await sql`delete from "user" where id like ${P + '%'}`;
  };
  beforeAll(async () => {
    sql = openDb(URL!);
    await migrate(sql);
    await cleanup();
    for (const w of ['prof', 'autre']) await sql`insert into "user" (id, name, email, "emailVerified", role) values (${P + w}, ${'Prof ' + w}, ${P + w + '@example.test'}, true, 'teacher')`;
    [{ id: subject }] = await sql<{ id: string }[]>`insert into subjects (code, name) values (${P + 's'}, 'Python (test)') returning id`;
    await sql`insert into enrollments (user_id, subject_id) values (${P + 'prof'}, ${subject})`;
    [{ id: comp }] = await sql<{ id: string }[]>`insert into competencies (subject_id, code, name, sort_order) values (${subject}, ${P + 'fonctions'}, 'Définition et appel de fonctions', 1) returning id`;
    const session = { auth: fakeAuth(), allowAnonymous: false };
    runner.warmUp();
    jobs = new ContentJobs({ sql, llm, runner });
    app = Fastify();
    await app.register(teacherExerciseRoutes({ session, sql, codeGrading: true }), { prefix: '/api' });
    await app.register(teacherAiContentRoutes({ session, sql, jobs, reason: null, codeGrading: true }), { prefix: '/api' });
    await app.ready();
  }, 60000);
  afterAll(async () => {
    await runner.close();
    if (!sql) return;
    try { await cleanup(); } finally { await app?.close(); await closeDb(sql); }
  });

  it('forme d’un QCM : bonne réponse existante, choix distincts', () => {
    expect(qcmProblems(QCM)).toEqual([]);
    expect(qcmProblems({ ...QCM, bonne: 4 })).toContain('la bonne réponse désignée n’existe pas');
    expect(qcmProblems({ ...QCM, choix: ['A', 'a', 'B'] })).toContain('deux choix identiques');
  });

  it('QCM proposés + quiz brouillon : tout en brouillon, provenance et « non vérifiable » enregistrés', async () => {
    answers.push(JSON.stringify(QCM), 'pas du json', JSON.stringify({ ...QCM, choix: ['x', 'x', 'y'] }), JSON.stringify({ ...QCM, enonce: 'Quel mot-clé renvoie une valeur depuis une fonction ?', choix: ['return', 'yield', 'print', 'pass'] }));
    const r = await call('POST', '/api/teacher/ai-content/generate', 'prof', { subject_id: subject, competency_id: comp, level: 1, kind: 'qcm', count: 2, quiz: true });
    expect(r.statusCode).toBe(202);
    await jobs.idle();
    const [job] = (await call('GET', `/api/teacher/ai-content/jobs?subject=${subject}`, 'prof')).json();
    expect(job).toMatchObject({ status: 'done', processed: 2 });
    expect(job.accepted).toHaveLength(2);
    expect(job.rejected).toHaveLength(0);
    const bank = (await call('GET', `/api/teacher/exercises?subject=${subject}`, 'prof')).json();
    expect(bank.every((x: { status: string; origin: string }) => x.status === 'draft' && x.origin === 'ai')).toBe(true);
    const d = (await call('GET', `/api/teacher/exercises/${job.accepted[0]}`, 'prof')).json();
    expect(d).toMatchObject({ type: 'qcm', choices: QCM.choix, correct_index: 0, generation: { model: 'modele-test', promptVersion: 'qcm-v1', verification: { executed: false } } });
    expect(d.author).toBe('Proposition IA (modele-test) — à valider');
    const [quiz] = await sql<Array<{ status: string; title: string; n: number }>>`
      select a.status, a.title, (select count(*)::int from assessment_items i where i.assessment_id = a.id) as n from assessments a where a.id = ${job.quizId}`;
    expect(quiz).toMatchObject({ status: 'draft', n: 2 });
    expect(quiz.title).toMatch(/^Quiz proposé par l’IA — Définition et appel de fonctions/);
  }, 30000);

  it('exercice de programmation proposé : solution vérifiée par exécution, gardée pour l’enseignant ; proposition fausse refusée', async () => {
    answers.push(JSON.stringify(CODE), JSON.stringify({ ...CODE, tests: [...CODE.tests.slice(0, 2), { entrees: [-2], sortie: 4 }] }), 'non', 'non');
    await call('POST', '/api/teacher/ai-content/generate', 'prof', { subject_id: subject, competency_id: comp, level: 1, kind: 'code', count: 2, quiz: false });
    await jobs.idle();
    const job = (await call('GET', `/api/teacher/ai-content/jobs?subject=${subject}`, 'prof')).json()[0];
    expect(job.accepted).toHaveLength(1);
    expect(job.rejected[0].reasons.join(' ')).toMatch(/échoue au test 3/);
    const d = (await call('GET', `/api/teacher/exercises/${job.accepted[0]}`, 'prof')).json();
    expect(d).toMatchObject({ type: 'code', function_name: 'double', referenceSolution: CODE.solution, generation: { verification: { testsPassed: 3, total: 3, starterFails: true } } });
    // Publication par l'enseignant (flux habituel de la banque).
    expect((await call('POST', `/api/teacher/exercises/${job.accepted[0]}/publish`, 'prof')).statusCode).toBe(200);
  }, 60000);

  it('accès : enseignant d’une autre matière 404 ; sans LLM 503', async () => {
    expect((await call('POST', '/api/teacher/ai-content/generate', 'autre', { subject_id: subject, competency_id: comp, level: 1, kind: 'qcm' })).statusCode).toBe(404);
    const off = Fastify();
    await off.register(teacherAiContentRoutes({ session: { auth: fakeAuth(), allowAnonymous: false }, sql, jobs: null, reason: 'Aucun LLM réel', codeGrading: true }), { prefix: '/api' });
    await off.ready();
    const r = await off.inject({ method: 'POST', url: '/api/teacher/ai-content/generate', headers: { 'x-test-user': 'prof' }, payload: { subject_id: subject, competency_id: comp, level: 1, kind: 'qcm' } });
    expect(r.statusCode).toBe(503);
    await off.close();
  });

  it('ressource du cours pour une compétence : passage trouvé par mots dans la matière, sinon rien', async () => {
    const [doc] = await sql<{ id: string }[]>`
      insert into rag_documents (subject_id, source_path, title, kind, sha256, size_bytes, status, chunker_version)
      values (${subject}, 'cours/fonctions.pdf', 'Chapitre 3 Fonctions', 'pdf', ${'a'.repeat(64)}, 10, 'indexed', 'test') returning id`;
    await sql`insert into rag_chunks (document_id, subject_id, ordinal, ref_kind, ref_index, ref_label, heading, content)
              values (${doc.id}, ${subject}, 1, 'page', 12, 'p. 12', 'Définir une fonction', 'La définition d’une fonction commence par def ; l’appel de la fonction exécute son corps.')`;
    expect(await resourceFor(sql, subject, 'Définition et appel de fonctions')).toEqual({ document: 'Chapitre 3 Fonctions', ref: 'p. 12', heading: 'Définir une fonction', subject: 'Python (test)' });
    expect(await resourceFor(sql, subject, 'Dictionnaires')).toBeNull();
  });
});
