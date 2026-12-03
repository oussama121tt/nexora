// DEFI.1 — défis côté étudiant : résoudre un problème publié, gagner des points (une fois par défi) et des badges,
// voir le classement de la matière. Voir docs/DEFIS.md.
//   GET  /api/challenges?subject=              défis publiés de ses matières, ses points et badges
//   GET  /api/challenges/:id                   énoncé, code de départ, indices ; solution de référence après réussite
//   POST /api/challenges/:id/attempts          correction par le serveur (exécuteur isolé) → points et badges
//   GET  /api/challenges/leaderboard?subject=  classement d'une matière (étudiants inscrits)
// Les points sont dérivés des tentatives enregistrées : une coupure réseau ou un double envoi ne donne rien deux fois.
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
import { studentAnswerSchema } from '../learning/grading.js';
import type { CodeExecutor } from '../learning/codeRunner.js';
import { AttemptService } from '../learning/attemptService.js';
import type { LearningEvents } from '../learning/events.js';
import { attemptsOf, getGradable, studentIdFor, type Viewer } from '../learning/repo.js';
import { getPublished, leaderboard, listPublished, recordSolve, rewardsOf } from '../challenges/repo.js';
import { LEVEL_LABELS } from '../challenges/generate.js';
import { badgeByCode } from '../challenges/rewards.js';

const uuid = z.string().uuid();
const attemptBody = z.object({
  submission_id: uuid,
  answer: studentAnswerSchema,
  hints_used: z.number().int().min(0).max(100).default(0),
  duration_ms: z.number().int().min(0).max(86_400_000).nullish(),
}).strict();

const levelLabel = (n: number) => LEVEL_LABELS[(n >= 1 && n <= 3 ? n : 1) as 1 | 2 | 3];

export function challengeRoutes(deps: {
  session: SessionDeps; sql: Sql; store: KtHistoryStore; client: KtClient; catalogue?: CatalogueSource; catalog: string;
  events?: LearningEvents; codeRunner?: CodeExecutor;
}): FastifyPluginAsync {
  const { session, sql } = deps;
  const service = new AttemptService({ sql, store: deps.store, client: deps.client, catalogue: deps.catalogue, catalog: deps.catalog, events: deps.events, codeRunner: deps.codeRunner });

  const viewerOf = async (request: FastifyRequest, reply: FastifyReply): Promise<Viewer | null> => {
    const user = await requireUser(session, request, reply, ROLES);
    if (!user) return null;
    await session.linkAccount?.(user.id);
    return { userId: user.id, role: user.role as Viewer['role'], key: studentKeyFor(user.id) };
  };

  return async (fastify) => {
    mapDbErrors(fastify);

    fastify.get('/challenges', async (request, reply) => {
      const v = await viewerOf(request, reply);
      if (!v) return reply;
      const q = z.object({ subject: uuid.optional() }).safeParse(request.query);
      if (!q.success) return reply.status(400).send({ error: 'paramètre invalide', code: 'VALIDATION_ERROR' });
      const rows = await listPublished(sql, v, q.data.subject);
      const studentId = await studentIdFor(sql, v.key);
      const solves = new Map<string, { xp: number; attempt_no: number }>();
      const tried = new Map<string, number>();
      if (studentId && rows.length) {
        for (const s of await sql<Array<{ challenge_id: string; xp: number; attempt_no: number }>>`
          select challenge_id, xp, attempt_no from challenge_solves where student_id = ${studentId}
            and challenge_id = any(${sql.array(rows.map((r) => r.id))}::uuid[])`) solves.set(s.challenge_id, s);
        for (const a of await sql<Array<{ exercise_id: string; n: number }>>`
          select exercise_id, count(*)::int as n from exercise_attempts where student_id = ${studentId}
            and exercise_id = any(${sql.array(rows.map((r) => r.exercise_id))}::uuid[]) group by exercise_id`) tried.set(a.exercise_id, a.n);
      }
      return {
        rewards: v.role === 'student' ? await rewardsOf(sql, studentId) : null,
        challenges: rows.map((r) => ({
          id: r.id, title: r.title, level: r.level, levelLabel: levelLabel(r.level), xp: r.xp,
          subject: { id: r.subject_id, name: r.subject_name },
          competency: { id: r.competency_id, name: r.competency_name, group: r.competency_group },
          solved: solves.has(r.id), attempts: tried.get(r.exercise_id) ?? 0, publishedAt: r.published_at,
        })),
      };
    });

    fastify.get('/challenges/leaderboard', async (request, reply) => {
      const v = await viewerOf(request, reply);
      if (!v) return reply;
      const q = z.object({ subject: uuid }).safeParse(request.query);
      if (!q.success) return reply.status(400).send({ error: 'paramètre subject requis', code: 'VALIDATION_ERROR' });
      // Classement visible des seuls inscrits à la matière (et de l'administrateur).
      if (v.role !== 'admin') {
        const [ok] = await sql`select 1 from enrollments en join subjects s on s.id = en.subject_id and s.archived_at is null
          where en.user_id = ${v.userId} and en.subject_id = ${q.data.subject}`;
        if (!ok) return reply.status(404).send({ error: 'matière introuvable', code: 'NOT_FOUND' });
      }
      return leaderboard(sql, q.data.subject, await studentIdFor(sql, v.key));
    });

    fastify.get('/challenges/:id', async (request, reply) => {
      const v = await viewerOf(request, reply);
      if (!v) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      if (!id.success) return reply.status(400).send({ error: 'identifiant invalide', code: 'VALIDATION_ERROR' });
      const c = await getPublished(sql, v, id.data);
      const x = c ? await getGradable(sql, v, c.exercise_id, { challenge: true }) : null;
      if (!c || !x) return reply.status(404).send({ error: 'défi introuvable', code: 'NOT_FOUND' });
      const studentId = await studentIdFor(sql, v.key);
      const attempts = await attemptsOf(sql, studentId, x.id);
      const solvedAttempt = attempts.some((a) => a.correct);
      // Réussite enregistrée sans ses points (coupure juste après la correction) : rattrapée ici, sans doublon.
      let solve = studentId && solvedAttempt
        ? (await sql<Array<{ xp: number; attempt_no: number }>>`select xp, attempt_no from challenge_solves where challenge_id = ${c.id} and student_id = ${studentId}`)[0] ?? null
        : null;
      if (studentId && solvedAttempt && !solve && v.role === 'student') {
        const r = await recordSolve(sql, studentId, c.id);
        solve = r.solved ? { xp: r.xp, attempt_no: r.attemptNo ?? 1 } : null;
      }
      const solved = Boolean(solve);
      return {
        id: c.id, title: c.title, level: c.level, levelLabel: levelLabel(c.level), xp: c.xp,
        subject: { id: c.subject_id, name: c.subject_name },
        competency: { id: c.competency_id, name: c.competency_name, group: c.competency_group },
        statement: x.statement, starter: x.content.code ?? '', hints: x.hints,
        attempts: attempts.map((a) => ({ attemptNo: a.attempt_no, correct: a.correct, createdAt: a.created_at })),
        solved,
        solve: solve ? { xp: solve.xp, attemptNo: solve.attempt_no } : null,
        // Solution de référence et explication : seulement après la réussite.
        referenceSolution: solved ? c.reference_solution : null,
        explanation: solved ? x.explanation : null,
        autoGraded: service.codeGrading,
        canAnswer: v.role === 'student',
      };
    });

    fastify.post('/challenges/:id/attempts', async (request, reply) => {
      const v = await viewerOf(request, reply);
      if (!v) return reply;
      if (v.role !== 'student') return reply.status(403).send({ error: 'seuls les étudiants répondent aux défis', code: 'FORBIDDEN' });
      const id = uuid.safeParse((request.params as { id: string }).id);
      const body = attemptBody.safeParse(request.body);
      if (!id.success || !body.success) return reply.status(400).send({ error: 'réponse invalide', code: 'VALIDATION_ERROR' });
      const c = await getPublished(sql, v, id.data);
      if (!c) return reply.status(404).send({ error: 'défi introuvable', code: 'NOT_FOUND' });
      try {
        const outcome = await service.submit(v, {
          exerciseId: c.exercise_id, submissionId: body.data.submission_id, answer: body.data.answer,
          hintsUsed: body.data.hints_used, durationMs: body.data.duration_ms ?? null,
        }, { challenge: true });
        if (!outcome.ok) return reply.status(outcome.status).send({ error: outcome.error, code: outcome.code });
        let reward = null;
        if (outcome.result.correct) {
          const studentId = await studentIdFor(sql, v.key);
          const r = studentId ? await recordSolve(sql, studentId, c.id) : null;
          if (r?.solved) {
            const totals = await rewardsOf(sql, studentId);
            reward = {
              awarded: r.awarded, xp: r.xp, totalXp: totals.xp,
              newBadges: r.newBadges.map((code) => ({ code, label: badgeByCode.get(code)?.label ?? code })),
            };
          }
        }
        return reply.status(outcome.result.created ? 201 : 200).send({
          ...outcome.result, reward,
          referenceSolution: reward ? c.reference_solution : null,
        });
      } catch (err) {
        if (isDbConnectionError(err)) return reply.status(503).send({ error: 'base indisponible', code: 'DB_UNAVAILABLE', reason: 'db' });
        throw err;
      }
    });
  };
}
