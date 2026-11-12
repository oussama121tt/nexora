// DB.1 — intégration Postgres (Neon dev). Ignorée si DATABASE_URL est absente.
// Ne touche qu'aux pseudonymes préfixés « test-db1- », supprimés à la fin.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { openDb, closeDb, type Sql } from './pool.js';
import { migrate } from './migrate.js';
import { PostgresHistoryStore } from '../kt/pgHistoryStore.js';
import { SubmissionConflictError } from '../kt/historyStore.js';
import { PostgresInteractionsRepo, InvalidReferenceError } from '../routes/interactions.js';
import type { HistoryItem } from '../kt/profile.js';

const URL = process.env.DATABASE_URL_TEST; // base de test uniquement (jamais la base de développement)
const PREFIX = 'test-db1-';
const newSid = () => `${PREFIX}${randomUUID()}`;

const describeDb = URL ? describe : describe.skip;

describeDb('Postgres : historique KT et interactions (préfixe test-db1-)', () => {
  let sql: Sql;
  let store: PostgresHistoryStore;
  let repo: PostgresInteractionsRepo;
  let skillA: string;
  let skillB: string;
  let questionId: string;

  beforeAll(async () => {
    sql = openDb(URL!);
    await migrate(sql);
    // KT.4b : compétences du catalogue actif (gi-v1) ; le moteur les connaît sous model_id.
    const skills = await sql<{ id: string }[]>`
      select coalesce(model_id, id) as id from skills where catalog_version = 'gi-v1' order by id limit 2`;
    if (skills.length < 2) throw new Error('données de référence absentes : lancer npm run db:seed');
    [skillA, skillB] = skills.map((s) => s.id);
    const [q] = await sql<{ id: string }[]>`select id from questions order by id limit 1`;
    questionId = q.id;
    store = new PostgresHistoryStore(sql);
    repo = new PostgresInteractionsRepo(sql);
  });

  afterAll(async () => {
    if (sql) {
      await sql`delete from students where pseudonym like ${PREFIX + '%'}`;
      await closeDb(sql);
    }
  });

  const answer = (skill: string, correct: 0 | 1): HistoryItem => ({ question: '', kcs: [skill], correct });

  it('écrit trois réponses KT et relit l’historique dans l’ordre', async () => {
    const sid = newSid();
    await store.withAnswer(sid, answer(skillA, 1), randomUUID());
    await store.withAnswer(sid, answer(skillB, 0), randomUUID());
    const { history } = await store.withAnswer(sid, answer(skillA, 1), randomUUID());
    expect(history.map((h) => h.correct)).toEqual([1, 0, 1]);
    expect(history.map((h) => h.kcs[0])).toEqual([skillA, skillB, skillA]);
    expect(await store.history(sid)).toHaveLength(3);
  });

  it('reset ne supprime que les réponses démo (kt-panel, example), pas les quiz', async () => {
    const sid = newSid();
    await store.withAnswer(sid, answer(skillA, 1), randomUUID());
    await repo.record(sid, { submission_id: randomUUID(), skill_ids: [skillB], correct: true, hints: 0, source: 'quiz' });
    await store.reset(sid);
    const left = await store.history(sid);
    expect(left).toHaveLength(1);
    expect(left[0].kcs).toEqual([skillB]);
  });

  it('loadExample remplace les réponses démo et lie les questions connues', async () => {
    const sid = newSid();
    await store.withAnswer(sid, answer(skillA, 0), randomUUID());
    const items: HistoryItem[] = [
      { question: questionId, kcs: [skillA], correct: 1 },
      { question: 'question-inconnue-test-db1', kcs: [skillB], correct: 0 },
    ];
    const history = await store.loadExample(sid, items);
    expect(history).toHaveLength(2);
    const [linked] = await sql<{ question_id: string | null }[]>`
      select i.question_id from interactions i join students s on s.id = i.student_id
      where s.pseudonym = ${sid} and i.source = 'example' order by i.id limit 1`;
    expect(linked.question_id).toBe(questionId);
  });

  it('idempotence : un même submission_id ne crée pas de doublon', async () => {
    const sid = newSid();
    const submission = randomUUID();
    const input = { submission_id: submission, skill_ids: [skillA], correct: true, hints: 0, source: 'exercice' as const };
    const first = await repo.record(sid, input);
    const second = await repo.record(sid, input);
    expect('created' in first && first.created).toBe(true);
    expect('created' in second && second.created).toBe(false);
    if ('row' in first && 'row' in second) expect(second.row.id).toBe(first.row.id);
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from interactions where submission_id = ${submission}`;
    expect(n).toBe(1);
  });

  it('conflit : un submission_id déjà utilisé par un autre étudiant ne révèle rien', async () => {
    const submission = randomUUID();
    const base = { submission_id: submission, skill_ids: [skillA], correct: false, hints: 0, source: 'quiz' as const };
    await repo.record(newSid(), base);
    const other = await repo.record(newSid(), base);
    expect('conflict' in other).toBe(true);
  });

  it('refuse une compétence ou une question inconnue, sans rien écrire', async () => {
    const sid = newSid();
    await expect(
      repo.record(sid, { submission_id: randomUUID(), skill_ids: ['competence-inconnue-test-db1'], correct: true, hints: 0, source: 'quiz' }),
    ).rejects.toBeInstanceOf(InvalidReferenceError);
    await expect(
      repo.record(sid, { submission_id: randomUUID(), question_id: 'question-inconnue-test-db1', skill_ids: [skillA], correct: true, hints: 0, source: 'quiz' }),
    ).rejects.toBeInstanceOf(InvalidReferenceError);
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from students where pseudonym = ${sid}`;
    expect(n).toBe(0);
  });

  it('nouvel essai KT : même submission_id, pas de doublon ; autre étudiant : conflit', async () => {
    const sid = newSid();
    const submission = randomUUID();
    const first = await store.withAnswer(sid, answer(skillA, 1), submission);
    const retry = await store.withAnswer(sid, answer(skillA, 1), submission);
    expect(first.created).toBe(true);
    expect(retry.created).toBe(false);
    expect(retry.history).toHaveLength(1);
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from interactions where submission_id = ${submission}`;
    expect(n).toBe(1);
    await expect(store.withAnswer(newSid(), answer(skillA, 0), submission)).rejects.toBeInstanceOf(SubmissionConflictError);
  });

  it('une simple lecture ne crée pas d’étudiant', async () => {
    const sid = newSid();
    expect(await store.history(sid)).toEqual([]);
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from students where pseudonym = ${sid}`;
    expect(n).toBe(0);
  });

  it('cascade : supprimer un étudiant supprime ses réponses', async () => {
    const sid = newSid();
    await store.withAnswer(sid, answer(skillA, 1), randomUUID());
    const [student] = await sql<{ id: string }[]>`select id from students where pseudonym = ${sid}`;
    await sql`delete from students where id = ${student.id}`;
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from interactions where student_id = ${student.id}`;
    expect(n).toBe(0);
  });
});
