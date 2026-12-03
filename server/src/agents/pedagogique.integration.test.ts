// AGENTS — agent pédagogique : quiz « en cours » pour un étudiant, sur Postgres réel (période, inscription,
// tentatives restantes, corrections masquées, règle « libre »). Lignes « test-peda- ».
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { openDb, closeDb, type Sql } from '../db/pool.js';
import { migrate } from '../db/migrate.js';
import { activeQuizzes } from './pedagogique.js';

const URL = process.env.DATABASE_URL;
const P = 'test-peda-';
const describeDb = URL ? describe : describe.skip;

describeDb('AGENTS : quiz en cours (Postgres réel)', () => {
  let sql: Sql;
  let subject = '';
  let student = '';
  const quiz = async (title: string, o: { tutor?: string; opens?: string; closes?: string; status?: string; max?: number; show?: boolean } = {}) => {
    const [q] = await sql<{ id: string }[]>`
      insert into assessments (subject_id, title, status, opens_at, closes_at, max_attempts, show_solutions, tutor_help)
      values (${subject}, ${title}, ${o.status ?? 'published'}, ${o.opens ?? null}, ${o.closes ?? null}, ${o.max ?? 1}, ${o.show ?? true}, ${o.tutor ?? 'explications'})
      returning id`;
    const [e] = await sql<{ id: string }[]>`select id from exercises where subject_id = ${subject} limit 1`;
    await sql`insert into assessment_items (assessment_id, exercise_id, position) values (${q.id}, ${e.id}, 1)`;
    return q.id;
  };
  const cleanup = async () => {
    const subj = sql`select id from subjects where code like ${P + '%'}`;
    await sql`delete from assessment_submissions where assessment_id in (select id from assessments where subject_id in (${subj}))`;
    await sql`delete from assessments where subject_id in (${subj})`;
    await sql`delete from exercises where subject_id in (${subj})`;
    await sql`delete from subjects where code like ${P + '%'}`;
    await sql`delete from students where pseudonym like ${P + '%'}`;
    await sql`delete from "user" where id like ${P + '%'}`;
  };
  beforeAll(async () => {
    sql = openDb(URL!);
    await migrate(sql);
    await cleanup();
    await sql`insert into "user" (id, name, email, "emailVerified", role) values (${P + 'eleve'}, 'Élève', ${P + 'e@example.test'}, true, 'student')`;
    [{ id: student }] = await sql<{ id: string }[]>`insert into students (pseudonym, user_id) values (${P + 'eleve'}, ${P + 'eleve'}) returning id`;
    [{ id: subject }] = await sql<{ id: string }[]>`insert into subjects (code, name) values (${P + 's'}, 'Python (test)') returning id`;
    await sql`insert into enrollments (user_id, subject_id) values (${P + 'eleve'}, ${subject})`;
    await sql`insert into exercises (subject_id, code, type, difficulty, statement, content, answer, explanation, status, origin)
              values (${subject}, ${P + 'x'}, 'sortie', 1, 'Que vaut 2 ** 3 ** 2 ?', ${sql.json({ code: 'print(2 ** 3 ** 2)' })}, ${sql.json({ accepted: ['512'] })}, 'x', 'draft', 'teacher')`;
  });
  afterAll(async () => {
    if (!sql) return;
    try { await cleanup(); } finally { await closeDb(sql); }
  });

  it('ouvert, inscrit, tentative restante : en cours, avec ses questions', async () => {
    const id = await quiz('Ouvert', { closes: '2099-01-01T00:00:00Z' });
    const a = await activeQuizzes(sql, P + 'eleve', student);
    expect(a.map((q) => [q.title, q.policy])).toEqual([['Ouvert', 'explications']]);
    expect(a[0].questions).toEqual(['Que vaut 2 ** 3 ** 2 ?']);
    // Copie rendue, plus de tentative, corrections montrées : plus en cours.
    await sql`insert into assessment_submissions (submission_id, assessment_id, student_id, attempt_no, score, max_score, correct_count, item_count)
              values (gen_random_uuid(), ${id}, ${student}, 1, 0, 1, 0, 1)`;
    expect(await activeQuizzes(sql, P + 'eleve', student)).toHaveLength(0);
    // Corrections masquées : reste « en cours » pour la tutrice jusqu'à la clôture.
    await sql`update assessments set show_solutions = false where id = ${id}`;
    expect((await activeQuizzes(sql, P + 'eleve', student)).map((q) => q.title)).toEqual(['Ouvert']);
  });

  it('pas encore ouvert, clos, brouillon, « libre », non inscrit : pas en cours', async () => {
    await sql`delete from assessment_submissions where student_id = ${student}`;
    await sql`delete from assessments where subject_id = ${subject}`;
    await quiz('Futur', { opens: '2099-01-01T00:00:00Z' });
    await quiz('Clos', { closes: '2000-01-01T00:00:00Z' });
    await quiz('Brouillon', { status: 'draft' });
    await quiz('Libre', { tutor: 'libre' });
    expect(await activeQuizzes(sql, P + 'eleve', student)).toHaveLength(0);
    await quiz('Aucune aide', { tutor: 'aucune' });
    expect((await activeQuizzes(sql, P + 'eleve', student)).map((q) => q.policy)).toEqual(['aucune']);
    await sql`delete from enrollments where user_id = ${P + 'eleve'}`;
    expect(await activeQuizzes(sql, P + 'eleve', student)).toHaveLength(0);
  });
});
