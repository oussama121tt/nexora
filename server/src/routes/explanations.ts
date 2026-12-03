// AGENTS — agent d'évaluation, côté étudiant (docs/AGENTS.md) :
//   POST /api/attempts/:submissionId/explanation   explication d'UNE réponse incorrecte de l'étudiant
// Exercices et défis seulement (pas les questions de quiz : les règles de correction du quiz s'appliquent).
// Le LLM ne reçoit que ce que l'étudiant voit ; sa réponse passe par une garde ; sinon, explication par règles.
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireUser, type SessionDeps } from '../auth/session.js';
import { studentKeyFor } from '../auth/identity.js';
import type { Sql } from '../db/pool.js';
import { mapDbErrors } from './dbErrors.js';
import { competenciesOf, getGradable, QUIZ_HOLD, quizHoldingExercise, studentIdFor, type Viewer } from '../learning/repo.js';
import { grade, type Feedback, type StudentAnswer } from '../learning/grading.js';
import type { ExerciseAnswer } from '../learning/exerciseSchema.js';
import type { JsonLlm } from '../challenges/llmJson.js';
import { diagnose, explanationPrompt, guardExplanation, parseExplanation, rulesExplanation, type DiagnosisInput } from '../agents/evaluation.js';

const uuid = z.string().uuid();

/** Réponses qu'une explication ne doit jamais contenir (bonne réponse d'un QCM, réponses acceptées). */
function secretsOf(answer: ExerciseAnswer, choices: string[] | undefined): string[] {
  if ('correct_index' in answer) return choices?.[answer.correct_index] !== undefined ? [choices[answer.correct_index]] : [];
  if ('accepted' in answer) return answer.accepted;
  return [];
}

export function explanationRoutes(deps: { session: SessionDeps; sql: Sql; llm: JsonLlm | null; llmReason: string | null }): FastifyPluginAsync {
  const { session, sql } = deps;
  return async (fastify) => {
    mapDbErrors(fastify);

    fastify.post('/attempts/:submissionId/explanation', async (request, reply) => {
      const user = await requireUser(session, request, reply, ['student']);
      if (!user) return reply;
      const sub = uuid.safeParse((request.params as { submissionId: string }).submissionId);
      if (!sub.success) return reply.status(400).send({ error: 'identifiant invalide', code: 'VALIDATION_ERROR' });
      const v: Viewer = { userId: user.id, role: 'student', key: studentKeyFor(user.id) };
      const studentId = await studentIdFor(sql, v.key);
      const [a] = studentId ? await sql<Array<{ id: string; exercise_id: string; answer: Record<string, unknown>; correct: boolean; assessment_submission_id: string | null; is_challenge: boolean }>>`
        select a.id, a.exercise_id, a.answer, a.correct, a.assessment_submission_id, e.is_challenge
        from exercise_attempts a join exercises e on e.id = a.exercise_id
        where a.submission_id = ${sub.data} and a.student_id = ${studentId}` : [];
      // Tentative d'un autre étudiant : introuvable (rien n'est révélé).
      if (!a) return reply.status(404).send({ error: 'tentative introuvable', code: 'NOT_FOUND' });
      if (a.correct) return reply.status(409).send({ error: 'cette réponse est juste : rien à expliquer', code: 'ALREADY_CORRECT' });
      if (a.assessment_submission_id) return reply.status(409).send({ error: 'les réponses de quiz suivent les règles de correction du quiz', code: 'QUIZ_ATTEMPT' });
      const x = await getGradable(sql, v, a.exercise_id, { challenge: a.is_challenge });
      if (!x) return reply.status(404).send({ error: 'exercice introuvable', code: 'NOT_FOUND' });
      // DROITS : question d'un quiz en cours → pas d'explication d'erreur en entraînement.
      const heldBy = await quizHoldingExercise(sql, v, x.id);
      if (heldBy) return reply.status(409).send(QUIZ_HOLD(heldBy));

      // Retour du correcteur, tel que l'étudiant l'a vu (code : enregistré ; autres types : recalculé, sans effet).
      let feedback: Feedback;
      let answerText: string;
      if (x.type === 'code') {
        feedback = (a.answer.feedback as Feedback) ?? { kind: 'code', passed: 0, total: 0, error: null, timedOut: false, firstFailure: null, output: '' };
        answerText = String(a.answer.text ?? '');
      } else if (x.type === 'qcm') {
        answerText = String(a.answer.label ?? '');
        feedback = { kind: 'qcm' };
      } else {
        answerText = String(a.answer.text ?? '');
        const g = grade(x.type, x.answer, { text: answerText } as StudentAnswer, {});
        feedback = g.ok ? g.feedback : { kind: x.type } as Feedback;
      }
      const comps = ((await competenciesOf(sql, [x.id])).get(x.id) ?? []).map((c) => c.name);
      const input: DiagnosisInput = { type: x.type, statement: x.statement, code: x.content.code ?? null, competencies: comps, hints: x.hints, answer: answerText, feedback };
      const d = diagnose(input);
      const base = { diagnosis: { category: d.category, competencies: d.competencies } };

      const [cached] = await sql<Array<{ text: string; model: string | null }>>`select text, model from attempt_explanations where attempt_id = ${a.id} and source = 'ia'`;
      if (cached) return { ...base, source: 'ia', model: cached.model, text: cached.text, cached: true };

      const journal = async (status: 'done' | 'error', detail: Record<string, unknown>, error?: string) => {
        await sql`insert into agent_runs (agent, event_key, status, detail, error, finished_at)
                  values ('evaluation', ${'explication:' + sub.data}, ${status}, ${sql.json(detail as never)}, ${error ?? null}, now())
                  on conflict (agent, event_key) do update set status = excluded.status, detail = excluded.detail, error = excluded.error, finished_at = now()`;
      };
      const rules = rulesExplanation(d);
      if (!deps.llm) {
        await journal('done', { source: 'regles', reason: 'pas de LLM' });
        return { ...base, source: 'regles', model: null, text: rules, notice: deps.llmReason };
      }
      try {
        const raw = await deps.llm.complete(explanationPrompt(input, d), { maxTokens: 350 });
        const parsed = parseExplanation(raw);
        const fn = 'function' in x.answer ? x.answer.function : null;
        const safe = parsed ? guardExplanation(parsed, secretsOf(x.answer, x.content.choices), fn) : null;
        if (!safe) {
          await journal('done', { source: 'regles', reason: parsed ? 'refusée par la garde' : 'réponse illisible' });
          return { ...base, source: 'regles', model: null, text: rules, notice: 'L’explication rédigée par l’IA a été écartée (elle donnait trop d’éléments de la réponse, ou était illisible).' };
        }
        await sql`insert into attempt_explanations (attempt_id, source, model, text) values (${a.id}, 'ia', ${deps.llm.model}, ${safe}) on conflict (attempt_id) do nothing`;
        await journal('done', { source: 'ia', model: deps.llm.model });
        return { ...base, source: 'ia', model: deps.llm.model, text: safe, cached: false };
      } catch (err) {
        await journal('error', { source: 'regles' }, (err as Error).message.slice(0, 300));
        return { ...base, source: 'regles', model: null, text: rules, notice: 'L’IA ne répond pas pour le moment : explication fondée sur des règles.' };
      }
    });
  };
}
