// EX.1 — accès aux exercices, compétences et tentatives (Postgres). Les règles d'accès sont ici, en SQL :
// un exercice n'est visible que publié, dans une matière active, et pour un compte inscrit à cette matière
// (l'administrateur voit tout). Le champ secret « answer » ne quitte jamais ce module vers un étudiant :
// seules les fonctions de correction le lisent.
import type { Exec, Sql } from '../db/pool.js';
import type { ExerciseAnswer, ExerciseContent, ExerciseType } from './exerciseSchema.js';

export interface Viewer {
  userId: string;
  role: 'student' | 'teacher' | 'admin';
  /** Clé d'étudiant (acct-<id>) pour retrouver ses tentatives. */
  key: string;
}

export interface CompetencyRef {
  id: string;
  name: string;
  group: string | null;
  ktSkillId: string | null;
  /** Position dans le parcours de la matière (sort_order). */
  order?: number;
}

export interface ExerciseRow {
  id: string;
  code: string;
  subject_id: string;
  subject_name: string;
  type: ExerciseType;
  difficulty: number;
  statement: string;
  content: ExerciseContent;
  hints: string[];
  explanation: string;
  version: number;
}

/** Ligne complète pour la correction (avec le secret). Ne jamais renvoyer telle quelle. */
export interface GradableExercise extends ExerciseRow {
  answer: ExerciseAnswer;
}

const visibleTo = (sql: Sql | Exec, v: Viewer) => sql`
  e.status = 'published' and s.archived_at is null
  and (${v.role === 'admin'} or exists (
    select 1 from enrollments en where en.subject_id = e.subject_id and en.user_id = ${v.userId}))`;

export async function studentIdFor(sql: Sql | Exec, key: string): Promise<string | null> {
  const [row] = await sql<{ id: string }[]>`select id from students where pseudonym = ${key}`;
  return row?.id ?? null;
}

export async function competenciesOf(sql: Sql | Exec, exerciseIds: string[]): Promise<Map<string, CompetencyRef[]>> {
  const out = new Map<string, CompetencyRef[]>();
  if (!exerciseIds.length) return out;
  const rows = await sql<Array<{ exercise_id: string; id: string; name: string; group_name: string | null; kt_skill_id: string | null; sort_order: number }>>`
    select ec.exercise_id, c.id, c.name, c.group_name, c.kt_skill_id, c.sort_order
    from exercise_competencies ec join competencies c on c.id = ec.competency_id
    where ec.exercise_id = any(${sql.array(exerciseIds)}::uuid[])
    order by c.sort_order, c.name`;
  for (const r of rows) {
    const list = out.get(r.exercise_id) ?? [];
    list.push({ id: r.id, name: r.name, group: r.group_name, ktSkillId: r.kt_skill_id, order: r.sort_order });
    out.set(r.exercise_id, list);
  }
  return out;
}

export interface ListFilters {
  subjectId?: string;
  competencyId?: string;
}

/** Exercices visibles, triés par matière, groupe, compétence, difficulté. Sans le secret. */
export async function listVisible(sql: Sql, v: Viewer, f: ListFilters): Promise<ExerciseRow[]> {
  return sql<ExerciseRow[]>`
    select e.id, e.code, e.subject_id, s.name as subject_name, e.type, e.difficulty, e.statement, e.content,
           e.hints, e.explanation, e.version
    from exercises e join subjects s on s.id = e.subject_id
    where ${visibleTo(sql, v)} and not e.is_challenge
      and (${f.subjectId ?? null}::uuid is null or e.subject_id = ${f.subjectId ?? null}::uuid)
      and (${f.competencyId ?? null}::uuid is null or exists (
            select 1 from exercise_competencies ec where ec.exercise_id = e.id and ec.competency_id = ${f.competencyId ?? null}::uuid))
    order by s.name,
      (select min(c.sort_order) from exercise_competencies ec join competencies c on c.id = ec.competency_id where ec.exercise_id = e.id),
      e.difficulty, e.code
    limit 1000`;
}

/**
 * Un exercice visible, AVEC le secret (pour corriger ou montrer la solution). null = introuvable pour ce compte.
 * DEFI.1 — un exercice de défi n'est accessible que par les routes des défis (challenge: true), et réciproquement.
 */
export async function getGradable(sql: Sql | Exec, v: Viewer, exerciseId: string, opts: { challenge?: boolean } = {}): Promise<GradableExercise | null> {
  const [row] = await sql<GradableExercise[]>`
    select e.id, e.code, e.subject_id, s.name as subject_name, e.type, e.difficulty, e.statement, e.content,
           e.hints, e.explanation, e.version, e.answer
    from exercises e join subjects s on s.id = e.subject_id
    where e.id = ${exerciseId} and ${visibleTo(sql, v)} and e.is_challenge = ${opts.challenge ?? false}`;
  return row ?? null;
}

export interface AttemptSummary {
  exercise_id: string;
  attempts: number;
  solved: boolean;
  first_correct: boolean | null;
}

/** Résumé des tentatives d'un étudiant par exercice. */
export async function attemptSummaries(sql: Sql, studentId: string | null, exerciseIds: string[]): Promise<Map<string, AttemptSummary>> {
  const out = new Map<string, AttemptSummary>();
  if (!studentId || !exerciseIds.length) return out;
  const rows = await sql<AttemptSummary[]>`
    select exercise_id, count(*)::int as attempts, bool_or(correct) as solved,
           bool_or(correct) filter (where attempt_no = 1) as first_correct
    from exercise_attempts
    where student_id = ${studentId} and exercise_id = any(${sql.array(exerciseIds)}::uuid[])
    group by exercise_id`;
  for (const r of rows) out.set(r.exercise_id, r);
  return out;
}

/** Statistiques de réussite par compétence (matières sans suivi KT) : premières réponses seulement. */
export async function competencyStats(sql: Sql, studentId: string | null): Promise<Array<{ competency_id: string; answered: number; correct: number }>> {
  if (!studentId) return [];
  return sql<Array<{ competency_id: string; answered: number; correct: number }>>`
    select ec.competency_id, count(*)::int as answered, count(*) filter (where a.correct)::int as correct
    from exercise_attempts a join exercise_competencies ec on ec.exercise_id = a.exercise_id
    where a.student_id = ${studentId} and a.attempt_no = 1
    group by ec.competency_id`;
}

export interface AttemptRow {
  id: string;
  submission_id: string;
  exercise_id: string;
  student_id: string;
  answer: unknown;
  correct: boolean;
  score: string;
  attempt_no: number;
  counted_for_kt: boolean;
  interaction_id: string | null;
  created_at: Date;
}

export async function attemptBySubmission(sql: Sql | Exec, submissionId: string): Promise<AttemptRow | null> {
  const [row] = await sql<AttemptRow[]>`
    select id, submission_id, exercise_id, student_id, answer, correct, score::text as score, attempt_no,
           counted_for_kt, interaction_id::text as interaction_id, created_at
    from exercise_attempts where submission_id = ${submissionId}`;
  return row ?? null;
}

export async function attemptsOf(sql: Sql, studentId: string | null, exerciseId: string): Promise<Array<{ attempt_no: number; correct: boolean; created_at: Date; counted_for_kt: boolean }>> {
  if (!studentId) return [];
  return sql<Array<{ attempt_no: number; correct: boolean; created_at: Date; counted_for_kt: boolean }>>`
    select attempt_no, correct, created_at, counted_for_kt from exercise_attempts
    where student_id = ${studentId} and exercise_id = ${exerciseId} order by attempt_no`;
}

/** Historique récent d'un étudiant, toutes matières. */
export async function recentAttempts(sql: Sql, studentId: string | null, limit = 50) {
  if (!studentId) return [];
  return sql<Array<{ exercise_id: string; code: string; statement: string; subject_name: string; attempt_no: number; correct: boolean; counted_for_kt: boolean; created_at: Date }>>`
    select a.exercise_id, e.code, e.statement, s.name as subject_name, a.attempt_no, a.correct, a.counted_for_kt, a.created_at
    from exercise_attempts a join exercises e on e.id = a.exercise_id join subjects s on s.id = e.subject_id
    where a.student_id = ${studentId}
    order by a.created_at desc limit ${limit}`;
}

/**
 * DROITS — quiz en cours qui contient cet exercice pour ce compte (titre), ou null.
 * Un exercice publié de la banque peut aussi être une question d'un quiz : tant que le quiz est publié et pas clos
 * (et que l'étudiant n'a pas déjà rendu toutes ses copies avec corrections montrées), la solution, les indices et
 * l'explication d'erreur de l'entraînement sont retenus — sinon l'entraînement contournerait les règles du quiz.
 */
export async function quizHoldingExercise(sql: Sql | Exec, v: Viewer, exerciseId: string, now: Date = new Date()): Promise<string | null> {
  if (v.role !== 'student') return null;
  const [row] = await sql<{ title: string }[]>`
    select a.title
    from assessment_items i
    join assessments a on a.id = i.assessment_id and a.status = 'published'
    join subjects s on s.id = a.subject_id and s.archived_at is null
    join enrollments en on en.subject_id = a.subject_id and en.user_id = ${v.userId}
    where i.exercise_id = ${exerciseId}
      and (a.closes_at is null or a.closes_at > ${now})
      and not (a.show_solutions and (
        select count(*) from assessment_submissions x
        join students st on st.id = x.student_id and st.pseudonym = ${v.key}
        where x.assessment_id = a.id) >= a.max_attempts)
    order by a.created_at
    limit 1`;
  return row?.title ?? null;
}

export const QUIZ_HOLD = (title: string) => ({
  error: `Disponible après le quiz « ${title} » : cette question en fait partie.`,
  code: 'QUIZ_IN_PROGRESS',
}) as const;
