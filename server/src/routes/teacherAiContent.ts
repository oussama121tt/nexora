// AGENTS — agent d'évaluation, côté enseignant : exercices (QCM, programmation) et quiz proposés par l'IA, en
// BROUILLON dans la banque ; l'enseignant les relit dans l'éditeur et les publie (docs/AGENTS.md).
//   GET  /api/teacher/ai-content/config
//   POST /api/teacher/ai-content/generate   {subject_id, competency_id, level, kind: qcm|code, count 1..5, quiz}
//   GET  /api/teacher/ai-content/jobs?subject=
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireUser, type SessionDeps } from '../auth/session.js';
import { TEACHER_PLUS } from '../auth/roles.js';
import type { Sql } from '../db/pool.js';
import { mapDbErrors } from './dbErrors.js';
import { managesSubject } from './teacherExercises.js';
import type { ContentJobs } from '../agents/contentGen.js';

const uuid = z.string().uuid();
const body = z.object({
  subject_id: uuid, competency_id: uuid, level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  kind: z.enum(['qcm', 'code']), count: z.number().int().min(1).max(5).default(1), quiz: z.boolean().default(false),
}).strict();

export function teacherAiContentRoutes(deps: { session: SessionDeps; sql: Sql; jobs: ContentJobs | null; reason: string | null; codeGrading: boolean }): FastifyPluginAsync {
  const { session, sql } = deps;
  return async (fastify) => {
    mapDbErrors(fastify);
    const staff = (req: Parameters<typeof requireUser>[1], rep: Parameters<typeof requireUser>[2]) => requireUser(session, req, rep, TEACHER_PLUS);

    fastify.get('/teacher/ai-content/config', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      return { available: Boolean(deps.jobs), model: deps.jobs?.model ?? null, reason: deps.jobs ? null : deps.reason, codeVerification: deps.codeGrading };
    });

    fastify.post('/teacher/ai-content/generate', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const b = body.safeParse(request.body);
      if (!b.success) return reply.status(400).send({ error: b.error.issues[0]?.message ?? 'requête invalide', code: 'VALIDATION_ERROR' });
      const x = b.data;
      if (!(await managesSubject(sql, user, x.subject_id))) return reply.status(404).send({ error: 'matière introuvable', code: 'NOT_FOUND' });
      const [c] = await sql<Array<{ name: string; group_name: string | null; subject_name: string; subject_code: string }>>`
        select k.name, k.group_name, s.name as subject_name, s.code as subject_code from competencies k join subjects s on s.id = k.subject_id
        where k.id = ${x.competency_id} and k.subject_id = ${x.subject_id} and k.archived_at is null`;
      if (!c) return reply.status(400).send({ error: 'compétence inconnue dans cette matière', code: 'VALIDATION_ERROR' });
      if (!deps.jobs) return reply.status(503).send({ error: deps.reason ?? 'génération indisponible', code: 'GENERATION_UNAVAILABLE' });
      if (x.kind === 'code' && !deps.codeGrading) return reply.status(503).send({ error: 'exécuteur Python désactivé : un exercice de programmation ne peut pas être vérifié', code: 'GENERATION_UNAVAILABLE' });
      const avoid = await sql<{ statement: string }[]>`
        select e.statement from exercises e join exercise_competencies ec on ec.exercise_id = e.id
        where ec.competency_id = ${x.competency_id} and e.status <> 'archived' order by e.created_at desc limit 15`;
      const job = deps.jobs.start({
        ownerId: user.id, ownerName: user.name, subjectId: x.subject_id, subjectCode: c.subject_code, competencyId: x.competency_id,
        kind: x.kind, count: x.count, quiz: x.quiz,
        spec: { subjectName: c.subject_name, competencyName: c.name, competencyGroup: c.group_name, level: x.level, avoidTitles: avoid.map((a) => a.statement.slice(0, 120)) },
      });
      const { ownerId: _o, ...view } = job;
      return reply.status(202).send(view);
    });

    fastify.get('/teacher/ai-content/jobs', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const q = z.object({ subject: uuid }).safeParse(request.query);
      if (!q.success) return reply.status(400).send({ error: 'paramètre subject requis', code: 'VALIDATION_ERROR' });
      if (!(await managesSubject(sql, user, q.data.subject))) return reply.status(404).send({ error: 'matière introuvable', code: 'NOT_FOUND' });
      return deps.jobs ? deps.jobs.forSubject(q.data.subject).map(({ ownerId: _o, ...j }) => j) : [];
    });
  };
}
