// EX.2 — banque d'exercices de l'enseignant (livraison 2). Voir docs/EXERCICES.md, section « Banque enseignant ».
// Un enseignant ne voit et ne modifie que les matières ACTIVES où il est inscrit ; l'administrateur voit tout.
// Hors périmètre : 404 (rien n'est révélé). Les solutions sont visibles ici : routes réservées enseignant et admin.
//   GET    /api/teacher/competencies?subject=        compétences d'une matière
//   POST   /api/teacher/competencies                 {subject_id, name, group_name?, description?}
//   PATCH  /api/teacher/competencies/:id             {name?, group_name?, description?, archived?}
//   GET    /api/teacher/exercises?subject=&status=   banque avec statistiques
//   GET    /api/teacher/exercises/:id                exercice complet (avec solution)
//   POST   /api/teacher/exercises                    {subject_id, ...} → brouillon
//   PATCH  /api/teacher/exercises/:id                modification ; nouvelle version si des tentatives existent
//   POST   /api/teacher/exercises/:id/publish | /archive | /draft
//   GET    /api/teacher/exercises/:id/stats          tentatives, réussite, réponses fausses fréquentes
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireUser, type CurrentUser, type SessionDeps } from '../auth/session.js';
import { TEACHER_PLUS } from '../auth/roles.js';
import type { Exec, Sql } from '../db/pool.js';
import { mapDbErrors } from './dbErrors.js';
import { authoringSchema, buildExercise, competencyCodeFromName, newExerciseCode, toAuthoring } from '../learning/authoring.js';
import type { ExerciseAnswer, ExerciseContent, ExerciseType } from '../learning/exerciseSchema.js';

const uuid = z.string().uuid();
const subjectQuery = z.object({ subject: uuid, status: z.enum(['draft', 'published', 'archived']).optional() });
const competencyCreate = z.object({
  subject_id: uuid,
  name: z.string().trim().min(1).max(160),
  group_name: z.union([z.string().trim().max(160), z.null()]).optional(),
  description: z.union([z.string().trim().max(2000), z.null()]).optional(),
}).strict();
const competencyPatch = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  group_name: z.union([z.string().trim().max(160), z.null()]).optional(),
  description: z.union([z.string().trim().max(2000), z.null()]).optional(),
  archived: z.boolean().optional(),
}).strict().refine((v) => Object.keys(v).length > 0, 'aucun champ à modifier');
const exerciseCreate = authoringSchema.extend({ subject_id: uuid });

const notFound = (what: string) => ({ error: `${what} introuvable`, code: 'NOT_FOUND' });
const invalid = (error: string, details?: string[]) => ({ error, code: 'VALIDATION_ERROR', ...(details ? { details } : {}) });

/** true si le compte gère cette matière (admin : toute matière ; enseignant : inscrit, matière active). */
export async function managesSubject(sql: Sql | Exec, user: CurrentUser, subjectId: string): Promise<boolean> {
  const [row] = user.role === 'admin'
    ? await sql`select 1 from subjects where id = ${subjectId}`
    : await sql`
        select 1 from enrollments e join subjects s on s.id = e.subject_id and s.archived_at is null
        where e.user_id = ${user.id} and e.subject_id = ${subjectId}`;
  return Boolean(row);
}

interface FullExercise {
  id: string; code: string; subject_id: string; type: ExerciseType; difficulty: number; statement: string;
  content: ExerciseContent; answer: ExerciseAnswer; hints: string[]; explanation: string; status: string;
  origin: string; version: number; author_name: string | null; updated_at: Date; published_at: Date | null;
  reference_solution: string | null; generation: Record<string, unknown> | null;
}

async function exerciseFor(sql: Sql, user: CurrentUser, id: string): Promise<FullExercise | null> {
  const [x] = await sql<FullExercise[]>`
    select id, code, subject_id, type, difficulty, statement, content, answer, hints, explanation, status, origin, version,
           author_name, updated_at, published_at, reference_solution, generation
    from exercises where id = ${id} and not is_challenge`;
  if (!x || !(await managesSubject(sql, user, x.subject_id))) return null;
  return x;
}

async function competencyIdsOf(sql: Sql, exerciseId: string): Promise<string[]> {
  const rows = await sql<{ competency_id: string }[]>`select competency_id from exercise_competencies where exercise_id = ${exerciseId}`;
  return rows.map((r) => r.competency_id);
}

/** Les compétences existent, sont actives et appartiennent à la matière de l'exercice. */
async function competenciesBelong(sql: Sql | Exec, subjectId: string, ids: string[]): Promise<boolean> {
  const [{ n }] = await sql<{ n: number }[]>`
    select count(*)::int as n from competencies
    where id = any(${sql.array(ids)}::uuid[]) and subject_id = ${subjectId} and archived_at is null`;
  return n === ids.length;
}

export function teacherExerciseRoutes(deps: { session: SessionDeps; sql: Sql; codeGrading?: boolean }): FastifyPluginAsync {
  const { session, sql } = deps;
  const codeGrading = deps.codeGrading ?? false;
  return async (fastify) => {
    mapDbErrors(fastify);
    const staff = (req: Parameters<typeof requireUser>[1], rep: Parameters<typeof requireUser>[2]) => requireUser(session, req, rep, TEACHER_PLUS);

    // ---------- Compétences ----------
    fastify.get('/teacher/competencies', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const q = z.object({ subject: uuid }).safeParse(request.query);
      if (!q.success) return reply.status(400).send(invalid('paramètre subject requis'));
      if (!(await managesSubject(sql, user, q.data.subject))) return reply.status(404).send(notFound('matière'));
      const rows = await sql<Array<{ id: string; code: string; name: string; group_name: string | null; description: string | null; kt_skill_id: string | null; archived: boolean; exercises: number }>>`
        select c.id, c.code, c.name, c.group_name, c.description, c.kt_skill_id, (c.archived_at is not null) as archived,
               (select count(*)::int from exercise_competencies ec where ec.competency_id = c.id) as exercises
        from competencies c where c.subject_id = ${q.data.subject}
        order by c.archived_at nulls first, c.sort_order, c.name`;
      return rows.map((r) => ({ id: r.id, code: r.code, name: r.name, group: r.group_name, description: r.description, kt: Boolean(r.kt_skill_id), archived: r.archived, exercises: r.exercises }));
    });

    fastify.post('/teacher/competencies', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const body = competencyCreate.safeParse(request.body);
      if (!body.success) return reply.status(400).send(invalid(body.error.issues[0]?.message ?? 'requête invalide'));
      if (!(await managesSubject(sql, user, body.data.subject_id))) return reply.status(404).send(notFound('matière'));
      const base = competencyCodeFromName(body.data.name);
      // Code unique dans la matière : suffixe -2, -3… si le nom existe déjà.
      for (let i = 1; i <= 50; i++) {
        const code = i === 1 ? base : `${base}-${i}`;
        const [row] = await sql<{ id: string }[]>`
          insert into competencies (subject_id, code, name, group_name, description, sort_order, created_by)
          values (${body.data.subject_id}, ${code}, ${body.data.name}, ${body.data.group_name ?? null}, ${body.data.description ?? null},
                  (select coalesce(max(sort_order), 0) + 1 from competencies where subject_id = ${body.data.subject_id}), ${user.id})
          on conflict (subject_id, code) do nothing returning id`;
        if (row) return reply.status(201).send({ id: row.id, code, name: body.data.name, group: body.data.group_name ?? null, kt: false, archived: false, exercises: 0 });
      }
      return reply.status(409).send({ error: 'trop de compétences portent ce nom', code: 'DUPLICATE' });
    });

    fastify.patch('/teacher/competencies/:id', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      const body = competencyPatch.safeParse(request.body);
      if (!id.success) return reply.status(400).send(invalid('identifiant invalide'));
      if (!body.success) return reply.status(400).send(invalid(body.error.issues[0]?.message ?? 'requête invalide'));
      const [c] = await sql<{ subject_id: string }[]>`select subject_id from competencies where id = ${id.data}`;
      if (!c || !(await managesSubject(sql, user, c.subject_id))) return reply.status(404).send(notFound('compétence'));
      const has = (k: string) => Object.prototype.hasOwnProperty.call(body.data, k);
      const p = body.data;
      await sql`
        update competencies set
          name = case when ${has('name')} then ${p.name ?? null} else name end,
          group_name = case when ${has('group_name')} then ${p.group_name ?? null} else group_name end,
          description = case when ${has('description')} then ${p.description ?? null} else description end,
          archived_at = case when ${has('archived')} then (case when ${p.archived ?? false} then coalesce(archived_at, now()) else null end) else archived_at end,
          updated_at = now()
        where id = ${id.data}`;
      return { id: id.data, updated: true };
    });

    // ---------- Exercices ----------
    fastify.get('/teacher/exercises', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const q = subjectQuery.safeParse(request.query);
      if (!q.success) return reply.status(400).send(invalid('paramètre subject requis'));
      if (!(await managesSubject(sql, user, q.data.subject))) return reply.status(404).send(notFound('matière'));
      const rows = await sql<Array<{ id: string; code: string; type: ExerciseType; difficulty: number; statement: string; status: string; origin: string; version: number; updated_at: Date; competencies: Array<{ id: string; name: string }> | null; attempts: number; first: number; first_correct: number }>>`
        select e.id, e.code, e.type, e.difficulty, e.statement, e.status, e.origin, e.version, e.updated_at,
               (select json_agg(json_build_object('id', c.id, 'name', c.name) order by c.sort_order)
                  from exercise_competencies ec join competencies c on c.id = ec.competency_id where ec.exercise_id = e.id) as competencies,
               (select count(*)::int from exercise_attempts a where a.exercise_id = e.id) as attempts,
               (select count(*)::int from exercise_attempts a where a.exercise_id = e.id and a.attempt_no = 1) as first,
               (select count(*)::int from exercise_attempts a where a.exercise_id = e.id and a.attempt_no = 1 and a.correct) as first_correct
        from exercises e
        where e.subject_id = ${q.data.subject} and not e.is_challenge and (${q.data.status ?? null}::text is null or e.status = ${q.data.status ?? null})
        order by case e.status when 'draft' then 0 when 'published' then 1 else 2 end, e.updated_at desc`;
      return rows.map((r) => ({
        id: r.id, code: r.code, type: r.type, difficulty: r.difficulty, statement: r.statement, status: r.status,
        origin: r.origin, version: r.version, updatedAt: r.updated_at, competencies: r.competencies ?? [],
        attempts: r.attempts, firstAnswers: r.first, firstCorrect: r.first_correct,
      }));
    });

    fastify.get('/teacher/exercises/:id', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      if (!id.success) return reply.status(400).send(invalid('identifiant invalide'));
      const x = await exerciseFor(sql, user, id.data);
      if (!x) return reply.status(404).send(notFound('exercice'));
      return {
        id: x.id, code: x.code, subject_id: x.subject_id, type: x.type, difficulty: x.difficulty, statement: x.statement,
        hints: x.hints, explanation: x.explanation, status: x.status, origin: x.origin, version: x.version,
        author: x.author_name, updatedAt: x.updated_at, publishedAt: x.published_at,
        // AGENTS — exercice proposé par l'IA : solution de référence (code) et provenance, pour la relecture.
        referenceSolution: x.reference_solution, generation: x.generation,
        competency_ids: await competencyIdsOf(sql, x.id),
        ...toAuthoring(x),
      };
    });

    fastify.post('/teacher/exercises', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const parsed = exerciseCreate.safeParse(request.body);
      if (!parsed.success) return reply.status(400).send(invalid(parsed.error.issues[0] ? `${parsed.error.issues[0].path.join('.')} : ${parsed.error.issues[0].message}` : 'requête invalide'));
      const { subject_id, ...authoring } = parsed.data;
      const [subject] = await sql<{ code: string }[]>`select code from subjects where id = ${subject_id}`;
      if (!subject || !(await managesSubject(sql, user, subject_id))) return reply.status(404).send(notFound('matière'));
      const built = buildExercise(authoring);
      if (!built.ok) return reply.status(400).send(invalid(built.errors[0], built.errors));
      if (!(await competenciesBelong(sql, subject_id, built.value.competencyIds))) return reply.status(400).send(invalid('compétence inconnue dans cette matière'));
      const v = built.value;
      const id = await sql.begin(async (tx) => {
        const [row] = await tx<{ id: string }[]>`
          insert into exercises (subject_id, code, type, difficulty, statement, content, answer, hints, explanation, status, origin, author_id, author_name)
          values (${subject_id}, ${newExerciseCode(subject.code)}, ${v.type}, ${v.difficulty}, ${v.statement},
                  ${tx.json(v.content as never)}, ${tx.json(v.answer as never)}, ${tx.json(v.hints)}, ${v.explanation},
                  'draft', 'teacher', ${user.id}, ${user.name})
          returning id`;
        for (const c of v.competencyIds) await tx`insert into exercise_competencies (exercise_id, competency_id) values (${row.id}, ${c})`;
        return row.id;
      });
      return reply.status(201).send({ id, status: 'draft', version: 1 });
    });

    fastify.patch('/teacher/exercises/:id', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      if (!id.success) return reply.status(400).send(invalid('identifiant invalide'));
      const parsed = authoringSchema.safeParse(request.body);
      if (!parsed.success) return reply.status(400).send(invalid(parsed.error.issues[0] ? `${parsed.error.issues[0].path.join('.')} : ${parsed.error.issues[0].message}` : 'requête invalide'));
      const x = await exerciseFor(sql, user, id.data);
      if (!x) return reply.status(404).send(notFound('exercice'));
      if (x.status === 'archived') return reply.status(409).send({ error: 'exercice archivé : remettez-le en brouillon pour le modifier', code: 'ARCHIVED' });
      const built = buildExercise(parsed.data, x.content);
      if (!built.ok) return reply.status(400).send(invalid(built.errors[0], built.errors));
      if (!(await competenciesBelong(sql, x.subject_id, built.value.competencyIds))) return reply.status(400).send(invalid('compétence inconnue dans cette matière'));
      const v = built.value;
      const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from exercise_attempts where exercise_id = ${x.id}`;
      // Déjà tenté : le type ne change plus, et toute modification crée une nouvelle version (les résultats passés
      // gardent la version qu'ils ont corrigée).
      if (n > 0 && v.type !== x.type) return reply.status(409).send({ error: 'exercice déjà tenté : son type ne peut plus changer', code: 'TYPE_LOCKED' });
      const version = n > 0 ? x.version + 1 : x.version;
      await sql.begin(async (tx) => {
        await tx`
          update exercises set type = ${v.type}, difficulty = ${v.difficulty}, statement = ${v.statement},
            content = ${tx.json(v.content as never)}, answer = ${tx.json(v.answer as never)}, hints = ${tx.json(v.hints)},
            explanation = ${v.explanation}, version = ${version}, updated_at = now()
          where id = ${x.id}`;
        await tx`delete from exercise_competencies where exercise_id = ${x.id}`;
        for (const c of v.competencyIds) await tx`insert into exercise_competencies (exercise_id, competency_id) values (${x.id}, ${c})`;
      });
      return { id: x.id, version, attempts: n };
    });

    const setStatus = (target: 'published' | 'archived' | 'draft') => async (request: Parameters<typeof requireUser>[1], reply: Parameters<typeof requireUser>[2]) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      if (!id.success) return reply.status(400).send(invalid('identifiant invalide'));
      const x = await exerciseFor(sql, user, id.data);
      if (!x) return reply.status(404).send(notFound('exercice'));
      if (target === 'published') {
        if (x.type === 'code' && !codeGrading) return reply.status(409).send({ error: 'les exercices de programmation ne sont pas encore corrigés automatiquement', code: 'UNSUPPORTED_TYPE' });
        // Revalidation complète avant publication (exercice importé ou modifié directement en base).
        const check = buildExercise({ ...(toAuthoring(x) as object), type: x.type, difficulty: x.difficulty as 1 | 2 | 3, statement: x.statement, hints: x.hints, explanation: x.explanation, competency_ids: await competencyIdsOf(sql, x.id) } as never, x.content);
        if (!check.ok) return reply.status(400).send(invalid(check.errors[0], check.errors));
      }
      await sql`
        update exercises set status = ${target}, updated_at = now(),
          published_at = case when ${target} = 'published' then coalesce(published_at, now()) else published_at end
        where id = ${x.id}`;
      return { id: x.id, status: target };
    };
    fastify.post('/teacher/exercises/:id/publish', setStatus('published'));
    fastify.post('/teacher/exercises/:id/archive', setStatus('archived'));
    fastify.post('/teacher/exercises/:id/draft', setStatus('draft'));

    fastify.get('/teacher/exercises/:id/stats', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      if (!id.success) return reply.status(400).send(invalid('identifiant invalide'));
      const x = await exerciseFor(sql, user, id.data);
      if (!x) return reply.status(404).send(notFound('exercice'));
      const [s] = await sql<Array<{ attempts: number; students: number; first: number; first_correct: number; solved: number; avg_hints: number | null; median_ms: number | null }>>`
        select count(*)::int as attempts, count(distinct student_id)::int as students,
               count(*) filter (where attempt_no = 1)::int as first,
               count(*) filter (where attempt_no = 1 and correct)::int as first_correct,
               count(distinct student_id) filter (where correct)::int as solved,
               avg(hints_used) filter (where attempt_no = 1)::float as avg_hints,
               percentile_cont(0.5) within group (order by duration_ms) filter (where attempt_no = 1)::float as median_ms
        from exercise_attempts where exercise_id = ${x.id}`;
      // Réponses fausses les plus fréquentes (premières réponses seulement), normalisées pour être regroupées.
      const wrong = await sql<Array<{ value: string; n: number }>>`
        -- VERIF.1 — libellé du choix tel qu'il était dans la version répondue (pas la version actuelle).
        select coalesce(a.answer->>'label', v.content->'choices'->>((a.answer->>'original')::int), btrim(a.answer->>'text')) as value, count(*)::int as n
        from exercise_attempts a
        left join exercise_versions v on v.exercise_id = a.exercise_id and v.version = a.exercise_version
        where a.exercise_id = ${x.id} and a.attempt_no = 1 and not a.correct
        group by 1 order by n desc, value limit 5`;
      return {
        attempts: s.attempts, students: s.students, firstAnswers: s.first, firstCorrect: s.first_correct,
        firstSuccessRate: s.first ? s.first_correct / s.first : null, solvedBy: s.solved,
        averageHints: s.avg_hints, medianDurationMs: s.median_ms,
        frequentWrongAnswers: wrong.map((w) => ({
          answer: w.value,
          count: w.n,
        })),
      };
    });
  };
}
