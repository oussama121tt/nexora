// DEFI.1 — défis côté enseignant : l'IA PROPOSE (par compétence et niveau), l'enseignant relit et PUBLIE.
// Rien n'est visible des étudiants avant la publication. Voir docs/DEFIS.md.
// Un enseignant ne gère que les matières actives où il est inscrit ; hors périmètre : 404.
//   GET   /api/teacher/challenges/config                       génération disponible ? (modèle, ou raison)
//   GET   /api/teacher/challenges?subject=&status=             propositions et défis d'une matière
//   GET   /api/teacher/challenges/:id                          défi complet (tests, solution de référence)
//   PATCH /api/teacher/challenges/:id                          {title?, statement?, hints?, explanation?, xp?} (non publié)
//   POST  /api/teacher/challenges/generate                     {subject_id, competency_id, level, count} → 202
//   GET   /api/teacher/challenges/jobs?subject=                avancement des générations
//   POST  /api/teacher/challenges/:id/publish | /reject | /archive
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireUser, type SessionDeps } from '../auth/session.js';
import { TEACHER_PLUS } from '../auth/roles.js';
import type { Sql } from '../db/pool.js';
import type { CodeExecutor } from '../learning/codeRunner.js';
import { mapDbErrors } from './dbErrors.js';
import { managesSubject } from './teacherExercises.js';
import { insertProposal, listForTeacher } from '../challenges/repo.js';
import { ChallengeJobs } from '../challenges/jobs.js';
import { LEVEL_LABELS } from '../challenges/generate.js';
import type { JsonLlm } from '../challenges/llmJson.js';
import { xpForLevel } from '../challenges/rewards.js';

const uuid = z.string().uuid();
const level = z.union([z.literal(1), z.literal(2), z.literal(3)]);
const generateBody = z.object({ subject_id: uuid, competency_id: uuid, level, count: z.number().int().min(1).max(3).default(1) }).strict();
const listQuery = z.object({ subject: uuid, status: z.enum(['proposed', 'published', 'rejected', 'archived']).optional() });
const patchBody = z.object({
  title: z.string().trim().min(3).max(120).optional(),
  statement: z.string().trim().min(20).max(3000).optional(),
  hints: z.array(z.string().trim().min(1).max(400)).min(1).max(6).optional(),
  explanation: z.string().trim().min(1).max(3000).optional(),
  xp: z.number().int().min(1).max(1000).optional(),
}).strict().refine((v) => Object.keys(v).length > 0, 'aucun champ à modifier');

const notFound = { error: 'défi introuvable', code: 'NOT_FOUND' };
const invalid = (error: string) => ({ error, code: 'VALIDATION_ERROR' });

interface FullChallenge {
  id: string; subject_id: string; competency_id: string; competency_name: string; level: number; exercise_id: string;
  title: string; reference_solution: string; xp: number; status: string; generator: Record<string, unknown>;
  verification: Record<string, unknown>; reviewed_at: Date | null; published_at: Date | null; created_at: Date;
  statement: string; content: { code?: string }; answer: { function: string; tests: Array<{ inputs: unknown[]; output: unknown }> };
  hints: string[]; explanation: string; solves: number; attempts: number;
}

/** File de génération qui enregistre chaque proposition vérifiée comme défi « proposé ». */
export function challengeJobsFor(sql: Sql, llm: JsonLlm, runner: CodeExecutor): ChallengeJobs {
  return new ChallengeJobs({
    llm, runner,
    save: async (req, p, generator) => {
      const [s] = await sql<{ code: string }[]>`select code from subjects where id = ${req.subjectId}`;
      return insertProposal(sql, { subjectId: req.subjectId, subjectCode: s?.code ?? 'matiere', competencyId: req.competencyId, level: req.level, xp: xpForLevel(req.level), proposal: p, generator, createdBy: req.ownerId });
    },
  });
}

export function teacherChallengeRoutes(deps: {
  session: SessionDeps; sql: Sql;
  /** Générateur LLM ; null avec la raison si la génération est impossible (mode mock, pas de clé…). */
  llm: JsonLlm | null; llmReason: string | null;
  codeRunner?: CodeExecutor;
  /** Injecté par les tests (sinon créé ici). */
  jobs?: ChallengeJobs;
}): FastifyPluginAsync {
  const { session, sql } = deps;
  const runner = deps.codeRunner;
  const jobs = deps.jobs ?? (deps.llm && runner ? challengeJobsFor(sql, deps.llm, runner) : null);
  const unavailable = () => deps.llmReason ?? (!runner ? 'L’exécuteur Python est désactivé (CODE_RUNNER=off) : les propositions ne peuvent pas être vérifiées.' : 'Génération indisponible.');

  return async (fastify) => {
    mapDbErrors(fastify);
    const staff = (req: Parameters<typeof requireUser>[1], rep: Parameters<typeof requireUser>[2]) => requireUser(session, req, rep, TEACHER_PLUS);

    const load = async (id: string): Promise<FullChallenge | null> => {
      const [c] = await sql<FullChallenge[]>`
        select c.id, c.subject_id, c.competency_id, k.name as competency_name, c.level, c.exercise_id, c.title, c.reference_solution,
               c.xp, c.status, c.generator, c.verification, c.reviewed_at, c.published_at, c.created_at,
               e.statement, e.content, e.answer, e.hints, e.explanation,
               (select count(*)::int from challenge_solves cs where cs.challenge_id = c.id) as solves,
               (select count(*)::int from exercise_attempts a where a.exercise_id = c.exercise_id) as attempts
        from challenges c join exercises e on e.id = c.exercise_id join competencies k on k.id = c.competency_id
        where c.id = ${id}`;
      return c ?? null;
    };

    fastify.get('/teacher/challenges/config', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      return jobs
        ? { available: true, model: jobs.model, reason: null, levels: LEVEL_LABELS }
        : { available: false, model: null, reason: unavailable(), levels: LEVEL_LABELS };
    });

    fastify.get('/teacher/challenges', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const q = listQuery.safeParse(request.query);
      if (!q.success) return reply.status(400).send(invalid('paramètre subject requis'));
      if (!(await managesSubject(sql, user, q.data.subject))) return reply.status(404).send({ error: 'matière introuvable', code: 'NOT_FOUND' });
      const rows = await listForTeacher(sql, q.data.subject, q.data.status);
      return rows.map((r) => ({
        id: r.id, title: r.title, status: r.status, level: r.level, xp: r.xp,
        competency: { id: r.competency_id, name: r.competency_name, group: r.competency_group },
        model: r.generator.model ?? null, verification: r.verification, solves: r.solves,
        createdAt: r.created_at, publishedAt: r.published_at, reviewedAt: r.reviewed_at, reviewer: r.reviewer_name,
      }));
    });

    fastify.get('/teacher/challenges/jobs', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const q = z.object({ subject: uuid }).safeParse(request.query);
      if (!q.success) return reply.status(400).send(invalid('paramètre subject requis'));
      if (!(await managesSubject(sql, user, q.data.subject))) return reply.status(404).send({ error: 'matière introuvable', code: 'NOT_FOUND' });
      return jobs ? jobs.forSubject(q.data.subject).map(({ ownerId: _o, ...j }) => j) : [];
    });

    fastify.post('/teacher/challenges/generate', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const body = generateBody.safeParse(request.body);
      if (!body.success) return reply.status(400).send(invalid(body.error.issues[0]?.message ?? 'requête invalide'));
      const b = body.data;
      if (!(await managesSubject(sql, user, b.subject_id))) return reply.status(404).send({ error: 'matière introuvable', code: 'NOT_FOUND' });
      const [comp] = await sql<Array<{ name: string; group_name: string | null; subject_name: string }>>`
        select k.name, k.group_name, s.name as subject_name from competencies k join subjects s on s.id = k.subject_id
        where k.id = ${b.competency_id} and k.subject_id = ${b.subject_id} and k.archived_at is null`;
      if (!comp) return reply.status(400).send(invalid('compétence inconnue dans cette matière'));
      if (!jobs) return reply.status(503).send({ error: unavailable(), code: 'GENERATION_UNAVAILABLE' });
      const avoid = await sql<{ title: string }[]>`select title from challenges where competency_id = ${b.competency_id} and status <> 'rejected' order by created_at desc limit 15`;
      const state = jobs.start({
        ownerId: user.id, subjectId: b.subject_id, competencyId: b.competency_id, level: b.level, count: b.count,
        spec: { subjectName: comp.subject_name, competencyName: comp.name, competencyGroup: comp.group_name, level: b.level, avoidTitles: avoid.map((r) => r.title) },
      });
      const { ownerId: _o, ...view } = state;
      return reply.status(202).send(view);
    });

    fastify.get('/teacher/challenges/:id', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      if (!id.success) return reply.status(400).send(invalid('identifiant invalide'));
      const c = await load(id.data);
      if (!c || !(await managesSubject(sql, user, c.subject_id))) return reply.status(404).send(notFound);
      return {
        id: c.id, title: c.title, status: c.status, level: c.level, levelLabel: LEVEL_LABELS[c.level as 1 | 2 | 3], xp: c.xp,
        competency: { id: c.competency_id, name: c.competency_name },
        statement: c.statement, starter: c.content.code ?? '', functionName: c.answer.function, tests: c.answer.tests,
        referenceSolution: c.reference_solution, hints: c.hints, explanation: c.explanation,
        generator: c.generator, verification: c.verification, solves: c.solves, attempts: c.attempts,
        createdAt: c.created_at, publishedAt: c.published_at, reviewedAt: c.reviewed_at,
      };
    });

    fastify.patch('/teacher/challenges/:id', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      const body = patchBody.safeParse(request.body);
      if (!id.success) return reply.status(400).send(invalid('identifiant invalide'));
      if (!body.success) return reply.status(400).send(invalid(body.error.issues[0]?.message ?? 'requête invalide'));
      const c = await load(id.data);
      if (!c || !(await managesSubject(sql, user, c.subject_id))) return reply.status(404).send(notFound);
      // Publié ou déjà tenté : l'énoncé et les points sont figés (les réussites passées gardent leur sens).
      if (c.status === 'published' || c.attempts > 0) return reply.status(409).send({ error: 'défi publié ou déjà tenté : archivez-le et générez-en un autre', code: 'LOCKED' });
      const p = body.data;
      await sql.begin(async (tx) => {
        await tx`update challenges set title = ${p.title ?? c.title}, xp = ${p.xp ?? c.xp} where id = ${c.id}`;
        await tx`
          update exercises set statement = ${p.statement ?? c.statement}, hints = ${tx.json(p.hints ?? c.hints)},
            explanation = ${p.explanation ?? c.explanation}, updated_at = now()
          where id = ${c.exercise_id}`;
      });
      return { id: c.id, updated: true };
    });

    const transition = (target: 'published' | 'rejected' | 'archived') => async (request: Parameters<typeof requireUser>[1], reply: Parameters<typeof requireUser>[2]) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      if (!id.success) return reply.status(400).send(invalid('identifiant invalide'));
      const c = await load(id.data);
      if (!c || !(await managesSubject(sql, user, c.subject_id))) return reply.status(404).send(notFound);
      const allowed: Record<typeof target, string[]> = { published: ['proposed', 'archived'], rejected: ['proposed'], archived: ['published'] };
      if (!allowed[target].includes(c.status)) return reply.status(409).send({ error: `transition impossible depuis « ${c.status} »`, code: 'BAD_STATUS' });
      if (target === 'published') {
        if (!runner) return reply.status(409).send({ error: 'correction du code désactivée sur ce serveur : publication impossible', code: 'UNSUPPORTED_TYPE' });
        // Revérification au moment de publier : la solution de référence réussit toujours tous les tests.
        const run = await runner.run({ source: c.reference_solution, functionName: c.answer.function, tests: c.answer.tests });
        if (run.unavailable) return reply.status(503).send({ error: 'exécuteur Python indisponible : réessayez', code: 'RUNNER_UNAVAILABLE' });
        if (!run.defined || run.tests.length !== c.answer.tests.length || run.tests.some((t) => !t.ok)) {
          return reply.status(409).send({ error: 'la solution de référence n’a pas réussi tous les tests : défi non publié', code: 'VERIFICATION_FAILED' });
        }
      }
      const exerciseStatus = target === 'published' ? 'published' : target === 'archived' ? 'archived' : 'draft';
      await sql.begin(async (tx) => {
        await tx`
          update challenges set status = ${target}, reviewed_by = ${user.id}, reviewed_at = now(),
            published_at = case when ${target} = 'published' then coalesce(published_at, now()) else published_at end
          where id = ${c.id}`;
        await tx`
          update exercises set status = ${exerciseStatus}, updated_at = now(),
            published_at = case when ${exerciseStatus} = 'published' then coalesce(published_at, now()) else published_at end
          where id = ${c.exercise_id}`;
      });
      return { id: c.id, status: target };
    };
    fastify.post('/teacher/challenges/:id/publish', transition('published'));
    fastify.post('/teacher/challenges/:id/reject', transition('rejected'));
    fastify.post('/teacher/challenges/:id/archive', transition('archived'));
  };
}
