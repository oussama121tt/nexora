// EX.3 — quiz : lecture côté étudiant et dépôt d'une copie. Une copie est enregistrée en UNE transaction :
// la ligne assessment_submissions et une tentative par question répondue (règle « première réponse seule au KT »
// commune avec les exercices libres). Voir docs/EXERCICES.md, section Quiz.
import type { Exec, Sql } from '../db/pool.js';
import { ensureStudent } from '../kt/pgHistoryStore.js';
import { grade, solutionFor, type Feedback, type StudentAnswer } from '../learning/grading.js';
import { AttemptService, recordAttemptInTx, type CompetencyMastery, type KtStatus } from '../learning/attemptService.js';
import { competenciesOf, studentIdFor, type CompetencyRef, type Viewer } from '../learning/repo.js';
import type { ExerciseAnswer, ExerciseContent, ExerciseType } from '../learning/exerciseSchema.js';
import type { LearningEvents } from '../learning/events.js';
import type { KtProfile } from '../kt/profile.js';

export type QuizState = 'upcoming' | 'open' | 'closed';

export interface AssessmentRow {
  id: string;
  subject_id: string;
  subject_name: string;
  title: string;
  instructions: string | null;
  status: 'draft' | 'published' | 'closed';
  opens_at: Date | null;
  closes_at: Date | null;
  max_attempts: number;
  show_solutions: boolean;
  tutor_help: 'explications' | 'aucune' | 'libre';
}

export interface ItemRow {
  exercise_id: string;
  position: number;
  points: string;
  type: ExerciseType;
  statement: string;
  content: ExerciseContent;
  answer: ExerciseAnswer;
  explanation: string;
  version: number;
}

export function quizState(a: Pick<AssessmentRow, 'status' | 'opens_at' | 'closes_at'>, now = new Date()): QuizState {
  if (a.status === 'closed') return 'closed';
  if (a.opens_at && now < a.opens_at) return 'upcoming';
  if (a.closes_at && now >= a.closes_at) return 'closed';
  return 'open';
}

const visibleQuiz = (sql: Sql | Exec, v: Viewer) => sql`
  a.status in ('published', 'closed') and s.archived_at is null
  and (${v.role === 'admin'} or exists (select 1 from enrollments en where en.subject_id = a.subject_id and en.user_id = ${v.userId}))`;

export async function listQuizzes(sql: Sql, v: Viewer): Promise<Array<AssessmentRow & { item_count: number; total_points: string }>> {
  return sql<Array<AssessmentRow & { item_count: number; total_points: string }>>`
    select a.id, a.subject_id, s.name as subject_name, a.title, a.instructions, a.status, a.opens_at, a.closes_at,
           a.max_attempts, a.show_solutions, a.tutor_help,
           (select count(*)::int from assessment_items i where i.assessment_id = a.id) as item_count,
           (select coalesce(sum(points), 0)::text from assessment_items i where i.assessment_id = a.id) as total_points
    from assessments a join subjects s on s.id = a.subject_id
    where ${visibleQuiz(sql, v)}
    order by coalesce(a.closes_at, a.published_at) desc nulls last, a.title`;
}

export async function getQuiz(sql: Sql | Exec, v: Viewer, id: string): Promise<AssessmentRow | null> {
  const [row] = await sql<AssessmentRow[]>`
    select a.id, a.subject_id, s.name as subject_name, a.title, a.instructions, a.status, a.opens_at, a.closes_at,
           a.max_attempts, a.show_solutions, a.tutor_help
    from assessments a join subjects s on s.id = a.subject_id
    where a.id = ${id} and ${visibleQuiz(sql, v)}`;
  return row ?? null;
}

/** Questions du quiz AVEC le secret (correction côté serveur seulement). */
export async function itemsOf(sql: Sql | Exec, assessmentId: string): Promise<ItemRow[]> {
  return sql<ItemRow[]>`
    select i.exercise_id, i.position, i.points::text as points, e.type, e.statement, e.content, e.answer, e.explanation, e.version
    from assessment_items i join exercises e on e.id = i.exercise_id
    where i.assessment_id = ${assessmentId}
    order by i.position`;
}

/**
 * Questions d'un quiz avec l'énoncé, le contenu et la correction d'une version donnée par question
 * ({ exercise_id: version }), ou de la version actuelle à défaut (VERIF.1).
 */
export async function itemsAtVersions(sql: Sql | Exec, assessmentId: string, versions: Record<string, number> | null): Promise<ItemRow[]> {
  return sql<ItemRow[]>`
    select i.exercise_id, i.position, i.points::text as points, v.type, v.statement, v.content, v.answer, v.explanation, v.version
    from assessment_items i
    join exercises e on e.id = i.exercise_id
    join exercise_versions v on v.exercise_id = e.id
      and v.version = coalesce((${sql.json((versions ?? {}) as never)}::jsonb ->> e.id::text)::int, e.version)
    where i.assessment_id = ${assessmentId}
    order by i.position`;
}

export async function submissionsOf(sql: Sql, studentId: string | null, assessmentId: string) {
  if (!studentId) return [];
  return sql<Array<{ id: string; attempt_no: number; score: string; max_score: string; correct_count: number; item_count: number; submitted_at: Date }>>`
    select id, attempt_no, score::text as score, max_score::text as max_score, correct_count, item_count, submitted_at
    from assessment_submissions where student_id = ${studentId} and assessment_id = ${assessmentId}
    order by attempt_no`;
}

export interface ItemResult {
  exerciseId: string;
  position: number;
  points: number;
  answered: boolean;
  correct: boolean;
  earned: number;
  feedback: Feedback | null;
  /** Données seulement si le quiz montre les corrections. */
  solution: { choice?: number; accepted?: string[] } | null;
  explanation: string | null;
}

export interface QuizResult {
  created: boolean;
  submission: { id: string; attemptNo: number; score: number; maxScore: number; correctCount: number; itemCount: number; submittedAt: Date };
  items: ItemResult[];
  kt: { status: KtStatus; competencies: CompetencyMastery[] };
}

export type SubmitQuizOutcome =
  | { ok: true; result: QuizResult }
  | { ok: false; status: 400 | 404 | 409 | 503; code: string; error: string };

/** Sous-identifiant déterministe d'une question dans une copie (idempotence : même copie → mêmes identifiants). */
export function itemSubmissionId(submissionId: string, position: number): string {
  // UUID dérivé : on remplace les 4 derniers caractères hexadécimaux par la position (≤ 65535 questions).
  return `${submissionId.slice(0, 32)}${position.toString(16).padStart(4, '0')}`;
}

const masteryOf = (p: KtProfile | null, kc: string) => p?.worked.find((w) => w.kc === kc)?.p ?? null;

export class QuizService {
  constructor(private readonly deps: { sql: Sql; attempts: AttemptService; catalog: string; events?: LearningEvents }) {}

  async submit(v: Viewer, assessmentId: string, input: { submissionId: string; answers: Array<{ exercise_id: string; answer: StudentAnswer }>; durationMs: number | null }): Promise<SubmitQuizOutcome> {
    const { sql } = this.deps;
    const quiz = await getQuiz(sql, v, assessmentId);
    if (!quiz) return { ok: false, status: 404, code: 'NOT_FOUND', error: 'quiz introuvable' };

    // Copie déjà reçue (double clic, nouvel essai réseau) : même résultat.
    const [existing] = await sql<Array<{ id: string; assessment_id: string; student_id: string }>>`
      select id, assessment_id, student_id from assessment_submissions where submission_id = ${input.submissionId}`;
    if (existing) {
      const sid = await studentIdFor(sql, v.key);
      if (existing.student_id !== sid || existing.assessment_id !== assessmentId) return { ok: false, status: 409, code: 'SUBMISSION_CONFLICT', error: 'submission_id déjà utilisé' };
      return { ok: true, result: await this.resultOf(v, quiz, existing.id, false) };
    }

    if (quizState(quiz) !== 'open') return { ok: false, status: 409, code: 'QUIZ_CLOSED', error: 'ce quiz n’est pas ouvert' };
    const items = await itemsOf(sql, quiz.id);
    if (!items.length) return { ok: false, status: 409, code: 'QUIZ_EMPTY', error: 'ce quiz ne contient aucune question' };

    // Correction de chaque réponse (hors transaction : fonctions pures). Une réponse à une question absente : 400.
    const byExercise = new Map(input.answers.map((a) => [a.exercise_id, a.answer]));
    if (byExercise.size !== input.answers.length) return { ok: false, status: 400, code: 'VALIDATION_ERROR', error: 'question en double' };
    for (const id of byExercise.keys()) if (!items.some((i) => i.exercise_id === id)) return { ok: false, status: 400, code: 'VALIDATION_ERROR', error: 'question hors du quiz' };
    const comps = await competenciesOf(sql, items.map((i) => i.exercise_id));
    const graded: Array<{ item: ItemRow; given: StudentAnswer | null; outcome: Extract<ReturnType<typeof grade>, { ok: true }> | null }> = [];
    for (const item of items) {
      const given = byExercise.get(item.exercise_id);
      if (!given) { graded.push({ item, given: null, outcome: null }); continue; }
      const outcome = await this.deps.attempts.gradeAnswer(item.type, item.answer, given, { choices: item.content.choices, choice_ids: item.content.choice_ids, exerciseId: item.exercise_id });
      if (!outcome.ok && outcome.reason === 'stale') return { ok: false, status: 409, code: 'EXERCISE_CHANGED', error: `question ${item.position} : modifiée depuis l’affichage, rechargez le quiz` };
      if (!outcome.ok && outcome.reason === 'runner_unavailable') return { ok: false, status: 503, code: 'RUNNER_UNAVAILABLE', error: 'correction du code momentanément indisponible : réessayez' };
      if (!outcome.ok && outcome.reason !== 'empty') return { ok: false, status: 400, code: 'VALIDATION_ERROR', error: `question ${item.position} : réponse de forme inattendue` };
      graded.push({ item, given, outcome: outcome.ok ? outcome : null });
    }
    const maxScore = items.reduce((s, i) => s + Number(i.points), 0);
    const score = graded.reduce((s, g) => s + (g.outcome?.correct ? Number(g.item.points) : 0), 0);
    const correctCount = graded.filter((g) => g.outcome?.correct).length;

    let submissionRowId: string;
    const recorded: Array<{ exerciseId: string; counted: boolean; correct: boolean; ktSkills: string[]; submissionId: string; attemptNo: number; competencies: CompetencyRef[] }> = [];
    try {
      submissionRowId = await sql.begin(async (tx) => {
        const studentId = await ensureStudent(tx, v.key);
        await tx`select pg_advisory_xact_lock(hashtextextended(${studentId + ':quiz:' + quiz.id}, 0))`;
        const [{ n }] = await tx<{ n: number }[]>`
          select count(*)::int as n from assessment_submissions where student_id = ${studentId} and assessment_id = ${quiz.id}`;
        if (n >= quiz.max_attempts) throw new QuizLimitError();
        const [sub] = await tx<{ id: string }[]>`
          insert into assessment_submissions (submission_id, assessment_id, student_id, attempt_no, score, max_score, correct_count, item_count, duration_ms, item_versions)
          values (${input.submissionId}, ${quiz.id}, ${studentId}, ${n + 1}, ${score}, ${maxScore}, ${correctCount}, ${items.length}, ${input.durationMs},
                  ${tx.json(Object.fromEntries(items.map((i) => [i.exercise_id, i.version])) as never)})
          returning id`;
        // 1. Verrous (étudiant, exercice) pris d'abord, dans un ordre stable (identifiant d'exercice) : pas
        //    d'interblocage entre deux copies. Ils sont réentrants dans la transaction.
        for (const g of [...graded].filter((x) => x.outcome).sort((a, b) => a.item.exercise_id.localeCompare(b.item.exercise_id))) {
          await tx`select pg_advisory_xact_lock(hashtextextended(${studentId + ':' + g.item.exercise_id}, 0))`;
        }
        // 2. Enregistrement dans l'ORDRE DES QUESTIONS : c'est l'ordre dans lequel simpleKT relira ces réponses.
        for (const g of [...graded].sort((a, b) => a.item.position - b.item.position)) {
          if (!g.outcome) continue;
          const list = comps.get(g.item.exercise_id) ?? [];
          const ktSkills = [...new Set(list.flatMap((c) => (c.ktSkillId ? [c.ktSkillId] : [])))].slice(0, 4);
          const subId = itemSubmissionId(input.submissionId, g.item.position);
          const r = await recordAttemptInTx(tx, {
            studentId, exerciseId: g.item.exercise_id, exerciseVersion: g.item.version, submissionId: subId,
            stored: g.outcome.stored, correct: g.outcome.correct, score: g.outcome.score, hintsUsed: 0, durationMs: null,
            ktSkills, catalog: this.deps.catalog, source: 'quiz', assessmentSubmissionId: sub.id,
          });
          recorded.push({ exerciseId: g.item.exercise_id, counted: r.counted, correct: g.outcome.correct, ktSkills, submissionId: subId, attemptNo: r.attemptNo, competencies: list });
        }
        return sub.id;
      });
    } catch (err) {
      if (err instanceof QuizLimitError) return { ok: false, status: 409, code: 'NO_ATTEMPTS_LEFT', error: 'nombre de tentatives atteint pour ce quiz' };
      if ((err as { code?: string }).code === '23505') {
        const [again] = await sql<{ id: string }[]>`select id from assessment_submissions where submission_id = ${input.submissionId}`;
        if (again) return { ok: true, result: await this.resultOf(v, quiz, again.id, false) };
      }
      throw err;
    }

    for (const r of recorded) {
      this.deps.events?.emitAttemptRecorded({
        submissionId: r.submissionId, studentKey: v.key, exerciseId: r.exerciseId, subjectId: quiz.subject_id, competencyIds: r.competencies.map((c) => c.id),
        correct: r.correct, countedForKt: r.counted, attemptNo: r.attemptNo, at: new Date(),
      });
    }
    const ktItems = recorded.filter((r) => r.counted && r.ktSkills.length > 0);
    const ktCompetencies = new Map<string, CompetencyRef>();
    for (const r of recorded) for (const c of r.competencies) if (c.ktSkillId) ktCompetencies.set(c.id, c);
    let status: KtStatus = ktCompetencies.size === 0 ? 'not_tracked' : ktItems.length === 0 ? 'not_counted' : 'unavailable';
    let before: KtProfile | null = null;
    let after: KtProfile | null = null;
    if (ktItems.length) {
      // « Avant » = profil en cache (le recalcul complet se fait une seule fois, après la copie).
      before = null;
      after = await this.deps.attempts.updateProfile(v.key, ktItems.map((r) => ({ ktSkills: r.ktSkills, correct: r.correct, submissionId: r.submissionId })));
      status = after ? 'updated' : 'unavailable';
    }
    const result = await this.resultOf(v, quiz, submissionRowId, true);
    result.kt = {
      status,
      competencies: [...ktCompetencies.values()].map((c) => ({ id: c.id, name: c.name, before: masteryOf(before, c.ktSkillId!), after: masteryOf(after, c.ktSkillId!) })),
    };
    return { ok: true, result };
  }

  /** Résultat d'une copie (relu en base) : note, détail par question, corrections si le quiz les montre. */
  async resultOf(v: Viewer, quiz: AssessmentRow, submissionRowId: string, created: boolean): Promise<QuizResult> {
    const { sql } = this.deps;
    const [sub] = await sql<Array<{ id: string; attempt_no: number; score: string; max_score: string; correct_count: number; item_count: number; submitted_at: Date; item_versions: Record<string, number> | null }>>`
      select id, attempt_no, score::text as score, max_score::text as max_score, correct_count, item_count, submitted_at, item_versions
      from assessment_submissions where id = ${submissionRowId}`;
    // VERIF.1 — énoncés et corrections de la version en vigueur au moment de la copie.
    const items = await itemsAtVersions(sql, quiz.id, sub.item_versions);
    const attempts = await sql<Array<{ exercise_id: string; correct: boolean; answer: { text?: string; original?: number } }>>`
      select exercise_id, correct, answer from exercise_attempts where assessment_submission_id = ${submissionRowId}`;
    const byEx = new Map(attempts.map((a) => [a.exercise_id, a]));
    return {
      created,
      submission: {
        id: sub.id, attemptNo: sub.attempt_no, score: Number(sub.score), maxScore: Number(sub.max_score),
        correctCount: sub.correct_count, itemCount: sub.item_count, submittedAt: sub.submitted_at,
      },
      items: items.map((i) => {
        const a = byEx.get(i.exercise_id);
        let feedback: Feedback | null = null;
        if (a && i.type === 'sortie' && typeof a.answer.text === 'string') {
          const g = grade('sortie', i.answer, { text: a.answer.text });
          feedback = g.ok ? g.feedback : null;
        } else if (a && i.type === 'code') {
          feedback = (a.answer as { feedback?: Feedback }).feedback ?? null;
        } else if (a) feedback = { kind: i.type === 'qcm' ? 'qcm' : 'completer' } as Feedback;
        return {
          exerciseId: i.exercise_id,
          position: i.position,
          points: Number(i.points),
          answered: Boolean(a),
          correct: Boolean(a?.correct),
          earned: a?.correct ? Number(i.points) : 0,
          feedback,
          solution: quiz.show_solutions ? solutionFor(i.type, i.answer, { ...i.content, exerciseId: i.exercise_id }) : null,
          explanation: quiz.show_solutions ? i.explanation : null,
        };
      }),
      kt: { status: 'not_counted', competencies: [] },
    };
  }
}

export class QuizLimitError extends Error {}
