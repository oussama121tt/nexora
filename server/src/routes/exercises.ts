// EX.1 — exercices côté étudiant (livraison 1). Voir docs/EXERCICES.md.
//   GET  /api/exercises?subject=&competency=   exercices publiés de ses matières, avec son statut (jamais la solution)
//   GET  /api/exercises/:id                    énoncé, contenu, indices (choix d'un QCM dans l'ordre propre à l'étudiant)
//   POST /api/exercises/:id/attempts           correction par le serveur → tentative → simpleKT (étudiant seulement)
//   POST /api/exercises/:id/solution           solution et explication, après au moins une tentative (étudiant)
//   GET  /api/me/attempts                      ses dernières tentatives
// Enseignant et administrateur : lecture (aperçu) des exercices de leurs matières ; jamais de tentative.
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireUser, type SessionDeps } from '../auth/session.js';
import { ROLES } from '../auth/roles.js';
import { studentKeyFor } from '../auth/identity.js';
import type { Sql } from '../db/pool.js';
import { isDbConnectionError } from '../db/pool.js';
import type { KtHistoryStore } from '../kt/historyStore.js';
import type { KtClient } from '../kt/ktClient.js';
import type { CatalogueSource } from '../kt/catalogue.js';
import { mapDbErrors } from './dbErrors.js';
import { qcmView, solutionFor, studentAnswerSchema } from '../learning/grading.js';
import type { CodeExecutor } from '../learning/codeRunner.js';
import { exerciseOverview } from '../learning/overview.js';
import { AttemptService, orderSeed } from '../learning/attemptService.js';
import type { LearningEvents } from '../learning/events.js';
import { StageTimer } from '../perf/timing.js';
import {
  attemptsOf, competenciesOf, getGradable, QUIZ_HOLD, quizHoldingExercise, recentAttempts,
  studentIdFor, type ExerciseRow, type Viewer,
} from '../learning/repo.js';

const uuid = z.string().uuid();
const listQuery = z.object({ subject: uuid.optional(), competency: uuid.optional() });
const attemptBody = z.object({
  submission_id: uuid,
  answer: studentAnswerSchema,
  hints_used: z.number().int().min(0).max(100).default(0),
  duration_ms: z.number().int().min(0).max(86_400_000).nullish(),
}).strict();

/** Contenu montré : pour un QCM, les choix dans l'ordre propre à l'étudiant (jamais l'ordre d'origine). */
function visibleContent(x: ExerciseRow, userId: string) {
  // VERIF.1 — choix { id, label } : l'étudiant répond par identifiant stable, jamais par position.
  if (x.type !== 'qcm' || !x.content.choices) return { code: x.content.code ?? null, choices: null };
  return { code: x.content.code ?? null, choices: qcmView(x.content, orderSeed(userId, x.id), x.id) };
}

export function exerciseRoutes(deps: {
  session: SessionDeps;
  sql: Sql;
  store: KtHistoryStore;
  client: KtClient;
  catalogue?: CatalogueSource;
  catalog: string;
  events?: LearningEvents;
  /** EX.4 — exécuteur Python isolé ; absent : exercices « code » non corrigés. */
  codeRunner?: CodeExecutor;
}): FastifyPluginAsync {
  const { session, sql } = deps;
  const service = new AttemptService({ sql, store: deps.store, client: deps.client, catalogue: deps.catalogue, catalog: deps.catalog, events: deps.events, codeRunner: deps.codeRunner });

  const viewerOf = async (request: FastifyRequest, reply: FastifyReply): Promise<Viewer | null> => {
    const user = await requireUser(session, request, reply, ROLES);
    if (!user) return null;
    // Ligne students reliée au compte (pseudonyme acct-<id>, user_id) : nécessaire au tableau enseignant.
    await session.linkAccount?.(user.id);
    return { userId: user.id, role: user.role as Viewer['role'], key: studentKeyFor(user.id) };
  };
  const studentOnly = (v: Viewer, reply: FastifyReply) => {
    if (v.role === 'student') return true;
    void reply.status(403).send({ error: 'seuls les étudiants répondent aux exercices', code: 'FORBIDDEN' });
    return false;
  };

  return async (fastify) => {
    mapDbErrors(fastify);

    fastify.get('/exercises', async (request, reply) => {
      const v = await viewerOf(request, reply);
      if (!v) return reply;
      const q = listQuery.safeParse(request.query);
      if (!q.success) return reply.status(400).send({ error: 'paramètre invalide', code: 'VALIDATION_ERROR' });
      // Mêmes chiffres que le tableau de bord (learning/overview.ts).
      return exerciseOverview({ sql, store: deps.store, client: deps.client, catalogue: deps.catalogue }, v, { subjectId: q.data.subject, competencyId: q.data.competency });
    });

    fastify.get('/exercises/:id', async (request, reply) => {
      const v = await viewerOf(request, reply);
      if (!v) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      if (!id.success) return reply.status(400).send({ error: 'identifiant invalide', code: 'VALIDATION_ERROR' });
      const x = await getGradable(sql, v, id.data);
      if (!x) return reply.status(404).send({ error: 'exercice introuvable', code: 'NOT_FOUND' });
      const studentId = await studentIdFor(sql, v.key);
      const attempts = await attemptsOf(sql, studentId, x.id);
      const solved = attempts.some((a) => a.correct);
      const comps = (await competenciesOf(sql, [x.id])).get(x.id) ?? [];
      // DROITS : question d'un quiz en cours → pas d'indice ni de solution en entraînement (règles du quiz).
      const heldBy = await quizHoldingExercise(sql, v, x.id);
      // Le secret (x.answer) n'est jamais recopié ici.
      return {
        id: x.id,
        code: x.code,
        subject: { id: x.subject_id, name: x.subject_name },
        type: x.type,
        difficulty: x.difficulty,
        statement: x.statement,
        content: visibleContent(x, v.userId),
        hints: heldBy ? [] : x.hints,
        heldForQuiz: heldBy,
        competencies: comps.map((c) => ({ id: c.id, name: c.name, group: c.group, kt: Boolean(c.ktSkillId) })),
        attempts: attempts.map((a) => ({ attemptNo: a.attempt_no, correct: a.correct, countedForKt: a.counted_for_kt, createdAt: a.created_at })),
        solved,
        explanation: solved ? x.explanation : null,
        autoGraded: x.type !== 'code' || service.codeGrading,
      };
    });

    fastify.post('/exercises/:id/attempts', async (request, reply) => {
      // PERF.2 — durée des étapes : en-tête Server-Timing et journal.
      const timer = new StageTimer();
      const v = await timer.time('identity', () => viewerOf(request, reply));
      if (!v) return reply;
      if (!studentOnly(v, reply)) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      const body = attemptBody.safeParse(request.body);
      if (!id.success || !body.success) return reply.status(400).send({ error: 'réponse invalide', code: 'VALIDATION_ERROR' });
      try {
        const outcome = await service.submit(v, {
          exerciseId: id.data,
          submissionId: body.data.submission_id,
          answer: body.data.answer,
          hintsUsed: body.data.hints_used,
          durationMs: body.data.duration_ms ?? null,
        }, { timer });
        timer.at('total');
        reply.header('Server-Timing', timer.header());
        request.log.info({ timing: timer.toJSON(), ok: outcome.ok }, 'exercise attempt');
        if (!outcome.ok) return reply.status(outcome.status).send({ error: outcome.error, code: outcome.code });
        return reply.status(outcome.result.created ? 201 : 200).send(outcome.result);
      } catch (err) {
        if (isDbConnectionError(err)) return reply.status(503).send({ error: 'base indisponible', code: 'DB_UNAVAILABLE', reason: 'db' });
        throw err;
      }
    });

    fastify.post('/exercises/:id/solution', async (request, reply) => {
      const v = await viewerOf(request, reply);
      if (!v) return reply;
      if (!studentOnly(v, reply)) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      if (!id.success) return reply.status(400).send({ error: 'identifiant invalide', code: 'VALIDATION_ERROR' });
      const x = await getGradable(sql, v, id.data);
      if (!x) return reply.status(404).send({ error: 'exercice introuvable', code: 'NOT_FOUND' });
      // La solution suit une première réponse : elle ne peut donc jamais fausser la réponse comptée pour le KT.
      const attempts = await attemptsOf(sql, await studentIdFor(sql, v.key), x.id);
      if (attempts.length === 0) return reply.status(409).send({ error: 'répondez une première fois avant de voir la solution', code: 'ANSWER_FIRST' });
      const heldBy = await quizHoldingExercise(sql, v, x.id);
      if (heldBy) return reply.status(409).send(QUIZ_HOLD(heldBy));
      return { solution: solutionFor(x.type, x.answer, { ...x.content, exerciseId: x.id }), explanation: x.explanation };
    });

    fastify.get('/me/attempts', async (request, reply) => {
      const v = await viewerOf(request, reply);
      if (!v) return reply;
      const rows = await recentAttempts(sql, await studentIdFor(sql, v.key));
      return rows.map((r) => ({
        exerciseId: r.exercise_id, code: r.code, statement: r.statement, subject: r.subject_name,
        attemptNo: r.attempt_no, correct: r.correct, countedForKt: r.counted_for_kt, createdAt: r.created_at,
      }));
    });
  };
}
