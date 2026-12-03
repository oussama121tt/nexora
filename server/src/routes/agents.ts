// AGENTS — signaux de l'agent de suivi et synthèses (docs/AGENTS.md).
//   GET  /api/teacher/alerts?subject=&status=active|resolved   signaux d'une matière (enseignant de la matière, admin)
//   POST /api/teacher/alerts/:id/seen                          « vu » (reste actif)
//   POST /api/teacher/alerts/:id/resolve   {note?}             fermé par l'enseignant
//   GET  /api/teacher/agents                                   journal des agents (24 h) : traitements, erreurs
//   GET  /api/me/synthesis                                     synthèse de la semaine pour l'étudiant
// Les signaux reposent sur des règles explicites : ce ne sont pas des prédictions d'échec.
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireUser, type SessionDeps } from '../auth/session.js';
import { TEACHER_PLUS } from '../auth/roles.js';
import { studentKeyFor } from '../auth/identity.js';
import type { Sql } from '../db/pool.js';
import { mapDbErrors } from './dbErrors.js';
import { managesSubject } from './teacherExercises.js';
import { studentIdFor } from '../learning/repo.js';
import { RULE_LABELS, SUIVI_RULES, type AlertRule } from '../agents/suivi.js';

const uuid = z.string().uuid();

export function agentRoutes(deps: { session: SessionDeps; sql: Sql }): FastifyPluginAsync {
  const { session, sql } = deps;
  return async (fastify) => {
    mapDbErrors(fastify);
    const staff = (req: Parameters<typeof requireUser>[1], rep: Parameters<typeof requireUser>[2]) => requireUser(session, req, rep, TEACHER_PLUS);

    fastify.get('/teacher/alerts', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const q = z.object({ subject: uuid, status: z.enum(['active', 'resolved']).default('active') }).safeParse(request.query);
      if (!q.success) return reply.status(400).send({ error: 'paramètre subject requis', code: 'VALIDATION_ERROR' });
      if (!(await managesSubject(sql, user, q.data.subject))) return reply.status(404).send({ error: 'matière introuvable', code: 'NOT_FOUND' });
      const rows = await sql<Array<{ id: string; rule: AlertRule; reason: string; evidence: Record<string, unknown>; status: string; resolution: string | null; created_at: Date; seen_at: Date | null; resolved_at: Date | null; student_name: string | null; student_user: string | null; competency: string | null }>>`
        select a.id, a.rule, a.reason, a.evidence, a.status, a.resolution, a.created_at, a.seen_at, a.resolved_at,
               u.name as student_name, u.id as student_user, c.name as competency
        from student_alerts a
        join students st on st.id = a.student_id
        left join "user" u on u.id = st.user_id
        left join competencies c on c.id = a.competency_id
        where a.subject_id = ${q.data.subject}
          and (case when ${q.data.status} = 'active' then a.status <> 'resolved' else a.status = 'resolved' end)
        order by a.status = 'seen', a.created_at desc
        limit 300`;
      return {
        rules: { labels: RULE_LABELS, parameters: SUIVI_RULES },
        alerts: rows.map((r) => ({
          id: r.id, rule: r.rule, ruleLabel: RULE_LABELS[r.rule], reason: r.reason, evidence: r.evidence, status: r.status,
          resolution: r.resolution, createdAt: r.created_at, seenAt: r.seen_at, resolvedAt: r.resolved_at,
          student: r.student_name ?? 'Étudiant', studentUserId: r.student_user, competency: r.competency,
        })),
      };
    });

    const transition = (target: 'seen' | 'resolved') => async (request: Parameters<typeof requireUser>[1], reply: Parameters<typeof requireUser>[2]) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      const body = z.object({ note: z.string().trim().max(500).optional() }).strict().safeParse(request.body ?? {});
      if (!id.success || !body.success) return reply.status(400).send({ error: 'requête invalide', code: 'VALIDATION_ERROR' });
      const [a] = await sql<{ subject_id: string; status: string }[]>`select subject_id, status from student_alerts where id = ${id.data}`;
      if (!a || !(await managesSubject(sql, user, a.subject_id))) return reply.status(404).send({ error: 'signal introuvable', code: 'NOT_FOUND' });
      if (a.status === 'resolved') return reply.status(409).send({ error: 'signal déjà fermé', code: 'ALREADY_RESOLVED' });
      if (target === 'seen') {
        await sql`update student_alerts set status = 'seen', seen_at = now(), seen_by = ${user.id}, updated_at = now() where id = ${id.data}`;
      } else {
        const note = body.data.note ? `fermé par ${user.name} : ${body.data.note}` : `fermé par ${user.name}`;
        await sql`update student_alerts set status = 'resolved', resolution = ${note}, resolved_at = now(), updated_at = now(),
                    seen_at = coalesce(seen_at, now()), seen_by = coalesce(seen_by, ${user.id}) where id = ${id.data}`;
      }
      return { id: id.data, status: target };
    };
    fastify.post('/teacher/alerts/:id/seen', transition('seen'));
    fastify.post('/teacher/alerts/:id/resolve', transition('resolved'));

    fastify.get('/teacher/agents', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const rows = await sql<Array<{ agent: string; done: number; errors: number; last: Date | null; last_error: string | null }>>`
        select agent, count(*) filter (where status = 'done')::int as done, count(*) filter (where status = 'error')::int as errors,
               max(created_at) as last,
               (select r2.error from agent_runs r2 where r2.agent = r.agent and r2.status = 'error' order by r2.created_at desc limit 1) as last_error
        from agent_runs r where created_at > now() - interval '24 hours' group by agent order by agent`;
      return rows.map((r) => ({ agent: r.agent, done: r.done, errors: r.errors, lastRun: r.last, lastError: r.last_error }));
    });

    fastify.get('/me/synthesis', async (request, reply) => {
      const user = await requireUser(session, request, reply, ['student']);
      if (!user) return reply;
      await session.linkAccount?.(user.id);
      const studentId = await studentIdFor(sql, studentKeyFor(user.id));
      const empty = { days: 7, answers: 0, firstAnswers: 0, firstCorrect: 0, activeDays: 0, toReview: [] as Array<{ competency: string; subject: string; reason: string }>, inactiveSubjects: [] as string[] };
      if (!studentId) return empty;
      const [w] = await sql<Array<{ answers: number; first: number; first_correct: number; days: number }>>`
        select count(*)::int as answers, count(*) filter (where attempt_no = 1)::int as first,
               count(*) filter (where attempt_no = 1 and correct)::int as first_correct,
               count(distinct (created_at at time zone 'Europe/Paris')::date)::int as days
        from exercise_attempts where student_id = ${studentId} and created_at > now() - interval '7 days'`;
      const active = await sql<Array<{ rule: AlertRule; competency: string | null; subject: string; reason: string }>>`
        select a.rule, c.name as competency, s.name as subject, a.reason from student_alerts a
        join subjects s on s.id = a.subject_id left join competencies c on c.id = a.competency_id
        join enrollments en on en.subject_id = a.subject_id and en.user_id = ${user.id}
        where a.student_id = ${studentId} and a.status <> 'resolved' order by a.created_at desc`;
      return {
        ...empty,
        answers: w.answers, firstAnswers: w.first, firstCorrect: w.first_correct, activeDays: w.days,
        toReview: active.filter((a) => a.rule === 'echecs-repetes' && a.competency).map((a) => ({ competency: a.competency!, subject: a.subject, reason: a.reason })),
        inactiveSubjects: active.filter((a) => a.rule === 'inactivite').map((a) => a.subject),
      };
    });
  };
}
