// EX.3 — quiz côté étudiant (et aperçu enseignant/admin en lecture).
//   GET  /api/assessments                      quiz de ses matières (à venir, ouverts, clos) et ses notes
//   GET  /api/assessments/:id                  consignes, questions (sans solution ni indice) si le quiz est ouvert et qu'il reste une tentative
//   POST /api/assessments/:id/submissions      {submission_id, answers:[{exercise_id, answer}], duration_ms} → note et corrections
//   GET  /api/assessments/:id/result           résultat de sa dernière copie
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireUser, type SessionDeps } from '../auth/session.js';
import { ROLES } from '../auth/roles.js';
import { studentKeyFor } from '../auth/identity.js';
import type { Sql } from '../db/pool.js';
import { isDbConnectionError } from '../db/pool.js';
import { mapDbErrors } from './dbErrors.js';
import { qcmView, studentAnswerSchema } from '../learning/grading.js';
import { orderSeed, type AttemptService } from '../learning/attemptService.js';
import { studentIdFor, type Viewer } from '../learning/repo.js';
import type { LearningEvents } from '../learning/events.js';
import { QuizService, getQuiz, itemsOf, listQuizzes, quizState, submissionsOf } from '../assessment/service.js';

const uuid = z.string().uuid();
const submitBody = z.object({
  submission_id: uuid,
  answers: z.array(z.object({ exercise_id: uuid, answer: studentAnswerSchema }).strict()).max(200),
  duration_ms: z.number().int().min(0).max(86_400_000).nullish(),
}).strict();

export function assessmentRoutes(deps: { session: SessionDeps; sql: Sql; attempts: AttemptService; catalog: string; events?: LearningEvents }): FastifyPluginAsync {
  const { session, sql } = deps;
  const service = new QuizService({ sql, attempts: deps.attempts, catalog: deps.catalog, events: deps.events });
  const viewerOf = async (request: FastifyRequest, reply: FastifyReply): Promise<Viewer | null> => {
    const user = await requireUser(session, request, reply, ROLES);
    if (!user) return null;
    await session.linkAccount?.(user.id);
    return { userId: user.id, role: user.role as Viewer['role'], key: studentKeyFor(user.id) };
  };

  return async (fastify) => {
    mapDbErrors(fastify);

    fastify.get('/assessments', async (request, reply) => {
      const v = await viewerOf(request, reply);
      if (!v) return reply;
      const rows = await listQuizzes(sql, v);
      const studentId = await studentIdFor(sql, v.key);
      const out = [];
      for (const a of rows) {
        const subs = await submissionsOf(sql, studentId, a.id);
        out.push({
          id: a.id, title: a.title, subject: { id: a.subject_id, name: a.subject_name }, instructions: a.instructions,
          state: quizState(a), opensAt: a.opens_at, closesAt: a.closes_at, maxAttempts: a.max_attempts,
          itemCount: a.item_count, totalPoints: Number(a.total_points),
          submissions: subs.map((s) => ({ attemptNo: s.attempt_no, score: Number(s.score), maxScore: Number(s.max_score), submittedAt: s.submitted_at })),
        });
      }
      return out;
    });

    fastify.get('/assessments/:id', async (request, reply) => {
      const v = await viewerOf(request, reply);
      if (!v) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      if (!id.success) return reply.status(400).send({ error: 'identifiant invalide', code: 'VALIDATION_ERROR' });
      const quiz = await getQuiz(sql, v, id.data);
      if (!quiz) return reply.status(404).send({ error: 'quiz introuvable', code: 'NOT_FOUND' });
      const subs = await submissionsOf(sql, await studentIdFor(sql, v.key), quiz.id);
      const state = quizState(quiz);
      // Les questions ne sont envoyées que si l'étudiant peut encore composer (pas de fuite après la clôture).
      const canAnswer = v.role === 'student' && state === 'open' && subs.length < quiz.max_attempts;
      const preview = v.role !== 'student';
      const items = canAnswer || preview ? await itemsOf(sql, quiz.id) : [];
      return {
        id: quiz.id, title: quiz.title, subject: { id: quiz.subject_id, name: quiz.subject_name }, instructions: quiz.instructions,
        state, opensAt: quiz.opens_at, closesAt: quiz.closes_at, maxAttempts: quiz.max_attempts, attemptsUsed: subs.length,
        canAnswer, showSolutions: quiz.show_solutions, tutorHelp: quiz.tutor_help,
        items: items.map((i) => {

          return {
            exerciseId: i.exercise_id, position: i.position, points: Number(i.points), type: i.type, statement: i.statement,
            content: { code: i.content.code ?? null, choices: i.type === 'qcm' && i.content.choices ? qcmView(i.content, orderSeed(v.userId, i.exercise_id), i.exercise_id) : null },
          };
        }),
      };
    });

    fastify.post('/assessments/:id/submissions', async (request, reply) => {
      const v = await viewerOf(request, reply);
      if (!v) return reply;
      if (v.role !== 'student') return reply.status(403).send({ error: 'seuls les étudiants rendent une copie', code: 'FORBIDDEN' });
      const id = uuid.safeParse((request.params as { id: string }).id);
      const body = submitBody.safeParse(request.body);
      if (!id.success || !body.success) return reply.status(400).send({ error: 'copie invalide', code: 'VALIDATION_ERROR' });
      try {
        const outcome = await service.submit(v, id.data, { submissionId: body.data.submission_id, answers: body.data.answers, durationMs: body.data.duration_ms ?? null });
        if (!outcome.ok) return reply.status(outcome.status).send({ error: outcome.error, code: outcome.code });
        return reply.status(outcome.result.created ? 201 : 200).send(outcome.result);
      } catch (err) {
        if (isDbConnectionError(err)) return reply.status(503).send({ error: 'base indisponible', code: 'DB_UNAVAILABLE', reason: 'db' });
        throw err;
      }
    });

    fastify.get('/assessments/:id/result', async (request, reply) => {
      const v = await viewerOf(request, reply);
      if (!v) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      if (!id.success) return reply.status(400).send({ error: 'identifiant invalide', code: 'VALIDATION_ERROR' });
      const quiz = await getQuiz(sql, v, id.data);
      if (!quiz) return reply.status(404).send({ error: 'quiz introuvable', code: 'NOT_FOUND' });
      const subs = await submissionsOf(sql, await studentIdFor(sql, v.key), quiz.id);
      if (!subs.length) return reply.status(404).send({ error: 'aucune copie rendue', code: 'NOT_FOUND' });
      return service.resultOf(v, quiz, subs[subs.length - 1].id, false);
    });
  };
}
