// EX.1 — une soumission d'exercice : correction → tentative (+ interaction pour simpleKT) → profil → événement.
// Garanties (docs/EXERCICES.md) :
//   - correction par le serveur uniquement ; le client n'envoie jamais « juste » ou « faux » ;
//   - une même soumission (submission_id) n'est enregistrée qu'une fois, même en cas de double clic ou de
//     requêtes simultanées ; renvoyée à l'identique si elle revient ;
//   - seule la PREMIÈRE réponse évaluée d'un étudiant à un exercice alimente simpleKT (verrou + index unique) ;
//   - si le service KT est arrêté, la tentative et l'interaction sont quand même enregistrées : la maîtrise sera
//     recalculée à la prochaine lecture, rien n'est inventé.
import type { Exec, Sql } from '../db/pool.js';
import { TEXT_ARRAY_OID } from '../db/pool.js';
import { ensureStudent } from '../kt/pgHistoryStore.js';
import type { KtHistoryStore } from '../kt/historyStore.js';
import { KtUnavailableError, type KtClient } from '../kt/ktClient.js';
import { profileFor } from '../kt/profileFor.js';
import { analyse, type KtProfile } from '../kt/profile.js';
import { analyseOptions, applyCatalogue, type CatalogueSource } from '../kt/catalogue.js';
import { grade, gradeCodeResult, type Feedback, type GradeContext, type GradeOutcome, type StudentAnswer } from './grading.js';
import type { CodeExecutor } from './codeRunner.js';
import type { ExerciseAnswer, ExerciseType } from './exerciseSchema.js';
import { attemptBySubmission, competenciesOf, getGradable, type AttemptRow, type CompetencyRef, type Viewer } from './repo.js';
import type { LearningEvents } from './events.js';
import { StageTimer } from '../perf/timing.js';

export interface SubmitInput {
  exerciseId: string;
  submissionId: string;
  answer: StudentAnswer;
  hintsUsed: number;
  durationMs: number | null;
}

export type KtStatus = 'updated' | 'not_counted' | 'not_tracked' | 'unavailable';

export interface CompetencyMastery {
  id: string;
  name: string;
  /** Probabilité de maîtrise estimée par simpleKT (null : jamais évaluée, ou service indisponible). */
  before: number | null;
  after: number | null;
}

export interface SubmitResult {
  created: boolean;
  correct: boolean;
  attemptNo: number;
  countedForKt: boolean;
  feedback: Feedback;
  /** Donnée seulement si la réponse est juste (sinon : « Voir la solution » après au moins une tentative). */
  explanation: string | null;
  kt: { status: KtStatus; competencies: CompetencyMastery[] };
}

export type SubmitOutcome =
  | { ok: true; result: SubmitResult }
  | { ok: false; status: 400 | 404 | 409 | 503; code: string; error: string };

/** Correction impossible pour une raison technique (exécuteur Python en panne) : rien n'est enregistré. */
export type GradeAnswerOutcome = GradeOutcome | { ok: false; reason: 'runner_unavailable' };

export class SubmissionConflict extends Error {}

export interface RecordedAttempt { attemptNo: number; counted: boolean; interactionId: string | null }

/**
 * Enregistre UNE tentative déjà corrigée, dans la transaction fournie (exercice libre ou question de quiz).
 * Verrou transactionnel par (étudiant, exercice) : numéro de tentative et règle « première réponse seule au KT »
 * restent exacts même avec des requêtes simultanées. Écrit l'interaction lue par simpleKT si la tentative compte.
 */
export async function recordAttemptInTx(tx: Exec, a: {
  studentId: string; exerciseId: string; exerciseVersion: number; submissionId: string; stored: unknown;
  correct: boolean; score: number; hintsUsed: number; durationMs: number | null; ktSkills: string[]; catalog: string;
  source: 'exercice' | 'quiz' | 'challenge'; assessmentSubmissionId: string | null;
}): Promise<RecordedAttempt> {
  await tx`select pg_advisory_xact_lock(hashtextextended(${a.studentId + ':' + a.exerciseId}, 0))`;
  const [{ n }] = await tx<{ n: number }[]>`
    select coalesce(max(attempt_no), 0)::int as n from exercise_attempts
    where student_id = ${a.studentId} and exercise_id = ${a.exerciseId}`;
  const attemptNo = n + 1;
  const counted = attemptNo === 1;
  let interactionId: string | null = null;
  if (counted && a.ktSkills.length > 0) {
    const [it] = await tx<{ id: string }[]>`
      insert into interactions (submission_id, student_id, question_id, skill_ids, correct, attempts,
                                response_time_ms, hints, source, catalog_version)
      values (${a.submissionId}, ${a.studentId}, null, ${tx.array(a.ktSkills, TEXT_ARRAY_OID)}, ${a.correct},
              1, ${a.durationMs}, ${a.hintsUsed}, ${a.source}, ${a.catalog})
      returning id::text as id`;
    interactionId = it.id;
  }
  await tx`
    insert into exercise_attempts (submission_id, exercise_id, exercise_version, student_id, answer, correct, score,
                                   hints_used, duration_ms, attempt_no, counted_for_kt, interaction_id, assessment_submission_id)
    values (${a.submissionId}, ${a.exerciseId}, ${a.exerciseVersion}, ${a.studentId}, ${tx.json(a.stored as never)},
            ${a.correct}, ${a.score}, ${a.hintsUsed}, ${a.durationMs}, ${attemptNo}, ${counted},
            ${interactionId}, ${a.assessmentSubmissionId})`;
  return { attemptNo, counted, interactionId };
}

/** Graine de l'ordre des choix d'un QCM : propre à l'étudiant et à l'exercice, stable. */
export const orderSeed = (userId: string, exerciseId: string) => `${userId}:${exerciseId}`;

const masteryOf = (profile: KtProfile | null, ktSkillId: string): number | null =>
  profile?.worked.find((w) => w.kc === ktSkillId)?.p ?? null;

export class AttemptService {
  constructor(
    private readonly deps: {
      sql: Sql;
      store: KtHistoryStore;
      client: KtClient;
      catalogue?: CatalogueSource;
      catalog: string;
      events?: LearningEvents;
      /** Exécuteur Python isolé ; absent : les exercices « code » ne sont pas corrigés (UNSUPPORTED_TYPE). */
      codeRunner?: CodeExecutor;
    },
  ) {}

  /** Les exercices de programmation sont-ils corrigés sur ce serveur ? */
  get codeGrading(): boolean {
    return Boolean(this.deps.codeRunner);
  }

  /** Correction d'une réponse, tous types. Le code est exécuté dans un processus isolé (codeRunner.ts). */
  async gradeAnswer(type: ExerciseType, answer: ExerciseAnswer, given: StudentAnswer, ctx: GradeContext = {}): Promise<GradeAnswerOutcome> {
    if (type !== 'code') return grade(type, answer, given, ctx);
    if (!this.deps.codeRunner) return { ok: false, reason: 'unsupported_type' };
    if (!('text' in given) || !('function' in answer)) return { ok: false, reason: 'wrong_shape' };
    if (given.text.trim() === '') return { ok: false, reason: 'empty' };
    const run = await this.deps.codeRunner.run({ source: given.text, functionName: answer.function, tests: answer.tests });
    if (run.unavailable) return { ok: false, reason: 'runner_unavailable' };
    return gradeCodeResult(answer, given, run);
  }

  /** Profil KT courant, ou null si le service est indisponible (jamais d'exception vers l'étudiant). */
  private async profileOrNull(key: string): Promise<KtProfile | null> {
    try {
      return await profileFor(key, this.deps.store, this.deps.client, this.deps.catalogue);
    } catch {
      return null;
    }
  }

  /** opts.challenge : exercice d'un défi publié (DEFI.1) ; l'interaction simpleKT porte alors la source « challenge ». */
  async submit(viewer: Viewer, input: SubmitInput, opts: { challenge?: boolean; timer?: StageTimer } = {}): Promise<SubmitOutcome> {
    const { sql } = this.deps;
    // PERF.2 — durée des étapes (Server-Timing) ; sans chronomètre fourni, mesure sans effet.
    const timer = opts.timer ?? new StageTimer();
    const exercise = await timer.time('load', () => getGradable(sql, viewer, input.exerciseId, { challenge: opts.challenge ?? false }));
    if (!exercise) return { ok: false, status: 404, code: 'NOT_FOUND', error: 'exercice introuvable' };

    const ctx: GradeContext = { choices: exercise.content.choices, choice_ids: exercise.content.choice_ids, exerciseId: exercise.id };
    // Soumission de code déjà reçue : pas de nouvelle exécution, le résultat enregistré fait foi.
    if (exercise.type === 'code') {
      const prev = await attemptBySubmission(sql, input.submissionId);
      if (prev) {
        const competencies = (await competenciesOf(sql, [exercise.id])).get(exercise.id) ?? [];
        const ktSkills = [...new Set(competencies.flatMap((c) => (c.ktSkillId ? [c.ktSkillId] : [])))].slice(0, 4);
        const fb = (prev.answer as { feedback?: Feedback }).feedback ?? { kind: 'completer' };
        return this.replay(viewer, prev, exercise.id, exercise.explanation, fb, competencies, ktSkills);
      }
    }
    const graded = await timer.time('grade', () => this.gradeAnswer(exercise.type, exercise.answer, input.answer, ctx));
    if (!graded.ok) {
      if (graded.reason === 'stale') return { ok: false, status: 409, code: 'EXERCISE_CHANGED', error: 'cet exercice a été modifié depuis son affichage : rechargez-le' };
      if (graded.reason === 'runner_unavailable') return { ok: false, status: 503, code: 'RUNNER_UNAVAILABLE', error: 'correction du code momentanément indisponible : réessayez' };
      if (graded.reason === 'unsupported_type') return { ok: false, status: 400, code: 'UNSUPPORTED_TYPE', error: 'ce type d’exercice n’est pas encore corrigé automatiquement' };
      if (graded.reason === 'empty') return { ok: false, status: 400, code: 'EMPTY_ANSWER', error: 'réponse vide' };
      return { ok: false, status: 400, code: 'VALIDATION_ERROR', error: 'réponse de forme inattendue pour ce type d’exercice' };
    }

    const competencies = (await timer.time('competencies', () => competenciesOf(sql, [exercise.id]))).get(exercise.id) ?? [];
    const ktSkills = [...new Set(competencies.flatMap((c) => (c.ktSkillId ? [c.ktSkillId] : [])))].slice(0, 4);

    // Soumission déjà reçue (double clic, nouvel essai réseau) : même résultat, rien de nouveau.
    const previous = await timer.time('previous', () => attemptBySubmission(sql, input.submissionId));
    if (previous) return this.replay(viewer, previous, exercise.id, exercise.explanation, graded.feedback, competencies, ktSkills);

    // Maîtrise avant : seulement si cette réponse peut compter (aucune tentative encore) et concerne le modèle.
    const mayCount = ktSkills.length > 0 && !(await timer.time('has_attempt', () => this.hasAttempt(viewer.key, exercise.id)));
    const before = mayCount ? await timer.time('kt_before', () => this.profileOrNull(viewer.key)) : null;

    let row: RecordedAttempt;
    try {
      row = await timer.time('write', () => sql.begin(async (tx) => {
        const studentId = await ensureStudent(tx, viewer.key);
        return recordAttemptInTx(tx, {
          studentId, exerciseId: exercise.id, exerciseVersion: exercise.version, submissionId: input.submissionId,
          stored: graded.stored, correct: graded.correct, score: graded.score, hintsUsed: input.hintsUsed,
          durationMs: input.durationMs, ktSkills, catalog: this.deps.catalog, source: opts.challenge ? 'challenge' : 'exercice', assessmentSubmissionId: null,
        });
      }));
    } catch (err) {
      // Deux requêtes simultanées avec le même submission_id : la seconde relit la première.
      if ((err as { code?: string }).code === '23505') {
        const again = await attemptBySubmission(sql, input.submissionId);
        if (again) return this.replay(viewer, again, exercise.id, exercise.explanation, graded.feedback, competencies, ktSkills);
      }
      throw err;
    }

    this.deps.events?.emitAttemptRecorded({
      submissionId: input.submissionId,
      studentKey: viewer.key,
      exerciseId: exercise.id,
      subjectId: exercise.subject_id,
      competencyIds: competencies.map((c) => c.id),
      correct: graded.correct,
      countedForKt: row.counted,
      attemptNo: row.attemptNo,
      at: new Date(),
    });

    let status: KtStatus;
    let after: KtProfile | null = null;
    if (ktSkills.length === 0) status = 'not_tracked';
    else if (!row.counted) status = 'not_counted';
    else {
      after = await timer.time('kt_after', () => this.updateProfile(viewer.key, [{ ktSkills, correct: graded.correct, submissionId: input.submissionId }]));
      status = after ? 'updated' : 'unavailable';
    }

    return {
      ok: true,
      result: {
        created: true,
        correct: graded.correct,
        attemptNo: row.attemptNo,
        countedForKt: row.counted,
        feedback: graded.feedback,
        explanation: graded.correct ? exercise.explanation : null,
        kt: {
          status,
          competencies: competencies.filter((c) => c.ktSkillId).map((c) => ({
            id: c.id,
            name: c.name,
            before: status === 'updated' ? masteryOf(before, c.ktSkillId!) : null,
            after: masteryOf(after, c.ktSkillId!),
          })),
        },
      },
    };
  }

  private async hasAttempt(key: string, exerciseId: string): Promise<boolean> {
    const [row] = await this.deps.sql`
      select 1 from exercise_attempts a join students s on s.id = a.student_id
      where s.pseudonym = ${key} and a.exercise_id = ${exerciseId} limit 1`;
    return Boolean(row);
  }

  /**
   * Profil après des réponses comptées. Postgres : les interactions sont déjà en base, profileFor les lit.
   * Mémoire (tests e2e, KT_STORE=memory) : les réponses sont ajoutées à l'historique en mémoire puis analysées.
   */
  async updateProfile(key: string, items: Array<{ ktSkills: string[]; correct: boolean; submissionId: string }>): Promise<KtProfile | null> {
    const { store, client, catalogue } = this.deps;
    if (store.kind !== 'memory') return this.profileOrNull(key);
    try {
      let profile: KtProfile | null = null;
      for (const it of items) {
        const outcome = await store.withAnswer(key, { question: '', kcs: it.ktSkills, correct: it.correct ? 1 : 0 }, it.submissionId);
        const index = (await catalogue?.index()) ?? null;
        const skills = applyCatalogue([...(await client.meta()).skills], index);
        profile = analyse(outcome.history, await client.state(outcome.history), skills, analyseOptions(index));
        store.commit(key, outcome.history, profile, it.submissionId);
      }
      return profile ?? (await this.profileOrNull(key));
    } catch (err) {
      if (err instanceof KtUnavailableError) return null;
      return null;
    }
  }

  /** Profil courant, public pour le service de quiz (null si le service KT est indisponible). */
  currentProfile(key: string): Promise<KtProfile | null> {
    return this.profileOrNull(key);
  }

  /** Réponse à une soumission déjà enregistrée : même résultat, sans nouvelle écriture. */
  private async replay(
    viewer: Viewer, previous: AttemptRow, exerciseId: string, explanation: string, feedback: Feedback,
    competencies: CompetencyRef[], ktSkills: string[],
  ): Promise<SubmitOutcome> {
    // Le même identifiant venant d'un autre étudiant ou pour un autre exercice : conflit, sans rien révéler.
    const studentId = await this.deps.sql<{ id: string }[]>`select id from students where pseudonym = ${viewer.key}`;
    if (!studentId[0] || studentId[0].id !== previous.student_id || previous.exercise_id !== exerciseId) {
      return { ok: false, status: 409, code: 'SUBMISSION_CONFLICT', error: 'submission_id déjà utilisé' };
    }
    const profile = ktSkills.length && previous.counted_for_kt ? this.deps.store.profile(viewer.key) : null;
    return {
      ok: true,
      result: {
        created: false,
        correct: previous.correct,
        attemptNo: previous.attempt_no,
        countedForKt: previous.counted_for_kt,
        feedback,
        explanation: previous.correct ? explanation : null,
        kt: {
          status: ktSkills.length === 0 ? 'not_tracked' : previous.counted_for_kt ? (profile ? 'updated' : 'unavailable') : 'not_counted',
          competencies: competencies.filter((c) => c.ktSkillId).map((c) => ({ id: c.id, name: c.name, before: null, after: masteryOf(profile, c.ktSkillId!) })),
        },
      },
    };
  }
}
