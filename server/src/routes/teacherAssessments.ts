// EX.3 — quiz côté enseignant : création depuis la banque, publication, clôture, résultats.
// Périmètre : matières actives où l'enseignant est inscrit (admin : toutes). Hors périmètre : 404.
//   GET   /api/teacher/assessments?subject=
//   POST  /api/teacher/assessments                  {subject_id, title, instructions?, opens_at?, closes_at?, max_attempts?, show_solutions?, items:[{exercise_id, points}]}
//   GET   /api/teacher/assessments/:id
//   PATCH /api/teacher/assessments/:id              mêmes champs ; questions figées dès la première copie
//   POST  /api/teacher/assessments/:id/publish | /close
//   GET   /api/teacher/assessments/:id/results      par étudiant inscrit, par question, par compétence
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireUser, type SessionDeps } from '../auth/session.js';
import { TEACHER_PLUS } from '../auth/roles.js';
import type { Sql } from '../db/pool.js';
import { mapDbErrors } from './dbErrors.js';
import { managesSubject } from './teacherExercises.js';
import { quizState } from '../assessment/service.js';
import type { ExerciseContent } from '../learning/exerciseSchema.js';

const uuid = z.string().uuid();
const isoDate = z.union([z.string().datetime({ offset: true }), z.null()]);
const fields = {
  title: z.string().trim().min(1).max(200),
  instructions: z.union([z.string().trim().max(4000), z.null()]).optional(),
  opens_at: isoDate.optional(),
  closes_at: isoDate.optional(),
  max_attempts: z.number().int().min(1).max(10).optional(),
  show_solutions: z.boolean().optional(),
  // AGENTS — aide de la tutrice pendant le quiz (voir migration 016).
  tutor_help: z.enum(['explications', 'aucune', 'libre']).optional(),
  items: z.array(z.object({ exercise_id: uuid, points: z.number().positive().max(100).default(1) }).strict()).max(100),
};
const createBody = z.object({ subject_id: uuid, ...fields }).strict();
const patchBody = z.object(fields).strict();

interface QuizRow { id: string; subject_id: string; title: string; instructions: string | null; status: 'draft' | 'published' | 'closed'; opens_at: Date | null; closes_at: Date | null; max_attempts: number; show_solutions: boolean; tutor_help: string }

export function teacherAssessmentRoutes(deps: { session: SessionDeps; sql: Sql; codeGrading?: boolean }): FastifyPluginAsync {
  const { session, sql } = deps;
  return async (fastify) => {
    mapDbErrors(fastify);
    const staff = (req: Parameters<typeof requireUser>[1], rep: Parameters<typeof requireUser>[2]) => requireUser(session, req, rep, TEACHER_PLUS);

    const quizFor = async (user: NonNullable<Awaited<ReturnType<typeof staff>>>, id: string): Promise<QuizRow | null> => {
      const [q] = await sql<QuizRow[]>`
        select id, subject_id, title, instructions, status, opens_at, closes_at, max_attempts, show_solutions, tutor_help from assessments where id = ${id}`;
      if (!q || !(await managesSubject(sql, user, q.subject_id))) return null;
      return q;
    };

    /** Les questions : exercices de la même matière, non archivés, corrigeables automatiquement. */
    const checkItems = async (subjectId: string, items: Array<{ exercise_id: string }>): Promise<string | null> => {
      if (new Set(items.map((i) => i.exercise_id)).size !== items.length) return 'question en double';
      if (!items.length) return null;
      const rows = await sql<Array<{ id: string; type: string; status: string; subject_id: string }>>`
        select id, type, status, subject_id from exercises where id = any(${sql.array(items.map((i) => i.exercise_id))}::uuid[]) and not is_challenge`;
      if (rows.length !== items.length || rows.some((r) => r.subject_id !== subjectId)) return 'exercice inconnu dans cette matière';
      if (rows.some((r) => r.status === 'archived')) return 'un exercice archivé ne peut pas être une question';
      if (!deps.codeGrading && rows.some((r) => r.type === 'code')) return 'les exercices de programmation ne sont pas encore corrigés automatiquement';
      return null;
    };
    const datesOk = (o?: string | null, c?: string | null) => !(o && c && new Date(c) <= new Date(o));

    fastify.get('/teacher/assessments', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const q = z.object({ subject: uuid }).safeParse(request.query);
      if (!q.success) return reply.status(400).send({ error: 'paramètre subject requis', code: 'VALIDATION_ERROR' });
      if (!(await managesSubject(sql, user, q.data.subject))) return reply.status(404).send({ error: 'matière introuvable', code: 'NOT_FOUND' });
      const rows = await sql<Array<QuizRow & { item_count: number; total_points: string; submissions: number; students: number; avg_score: string | null }>>`
        select a.id, a.subject_id, a.title, a.instructions, a.status, a.opens_at, a.closes_at, a.max_attempts, a.show_solutions,
               (select count(*)::int from assessment_items i where i.assessment_id = a.id) as item_count,
               (select coalesce(sum(points), 0)::text from assessment_items i where i.assessment_id = a.id) as total_points,
               (select count(*)::int from assessment_submissions s where s.assessment_id = a.id) as submissions,
               (select count(distinct student_id)::int from assessment_submissions s where s.assessment_id = a.id) as students,
               (select avg(score / max_score)::text from assessment_submissions s where s.assessment_id = a.id) as avg_score
        from assessments a where a.subject_id = ${q.data.subject}
        order by a.created_at desc`;
      return rows.map((r) => ({
        id: r.id, title: r.title, status: r.status, state: r.status === 'draft' ? 'draft' : quizState(r), opensAt: r.opens_at, closesAt: r.closes_at,
        maxAttempts: r.max_attempts, itemCount: r.item_count, totalPoints: Number(r.total_points), submissions: r.submissions,
        students: r.students, averageRatio: r.avg_score === null ? null : Number(r.avg_score),
      }));
    });

    fastify.post('/teacher/assessments', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const b = createBody.safeParse(request.body);
      if (!b.success) return reply.status(400).send({ error: b.error.issues[0] ? `${b.error.issues[0].path.join('.')} : ${b.error.issues[0].message}` : 'requête invalide', code: 'VALIDATION_ERROR' });
      if (!(await managesSubject(sql, user, b.data.subject_id))) return reply.status(404).send({ error: 'matière introuvable', code: 'NOT_FOUND' });
      if (!datesOk(b.data.opens_at, b.data.closes_at)) return reply.status(400).send({ error: 'la clôture doit suivre l’ouverture', code: 'VALIDATION_ERROR' });
      const problem = await checkItems(b.data.subject_id, b.data.items);
      if (problem) return reply.status(400).send({ error: problem, code: 'VALIDATION_ERROR' });
      const id = await sql.begin(async (tx) => {
        const [row] = await tx<{ id: string }[]>`
          insert into assessments (subject_id, title, instructions, opens_at, closes_at, max_attempts, show_solutions, tutor_help, created_by)
          values (${b.data.subject_id}, ${b.data.title}, ${b.data.instructions ?? null}, ${b.data.opens_at ?? null}, ${b.data.closes_at ?? null},
                  ${b.data.max_attempts ?? 1}, ${b.data.show_solutions ?? true}, ${b.data.tutor_help ?? 'explications'}, ${user.id})
          returning id`;
        let pos = 0;
        for (const it of b.data.items) {
          pos += 1;
          await tx`insert into assessment_items (assessment_id, exercise_id, position, points) values (${row.id}, ${it.exercise_id}, ${pos}, ${it.points})`;
        }
        return row.id;
      });
      return reply.status(201).send({ id, status: 'draft' });
    });

    fastify.get('/teacher/assessments/:id', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      if (!id.success) return reply.status(400).send({ error: 'identifiant invalide', code: 'VALIDATION_ERROR' });
      const q = await quizFor(user, id.data);
      if (!q) return reply.status(404).send({ error: 'quiz introuvable', code: 'NOT_FOUND' });
      const items = await sql<Array<{ exercise_id: string; position: number; points: string; statement: string; type: string; status: string }>>`
        select i.exercise_id, i.position, i.points::text as points, e.statement, e.type, e.status
        from assessment_items i join exercises e on e.id = i.exercise_id where i.assessment_id = ${q.id} order by i.position`;
      const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from assessment_submissions where assessment_id = ${q.id}`;
      return {
        id: q.id, subject_id: q.subject_id, title: q.title, instructions: q.instructions, status: q.status,
        opens_at: q.opens_at, closes_at: q.closes_at, max_attempts: q.max_attempts, show_solutions: q.show_solutions,
        tutor_help: q.tutor_help, submissions: n, itemsLocked: n > 0,
        items: items.map((i) => ({ exercise_id: i.exercise_id, position: i.position, points: Number(i.points), statement: i.statement, type: i.type, status: i.status })),
      };
    });

    fastify.patch('/teacher/assessments/:id', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      const b = patchBody.safeParse(request.body);
      if (!id.success) return reply.status(400).send({ error: 'identifiant invalide', code: 'VALIDATION_ERROR' });
      if (!b.success) return reply.status(400).send({ error: b.error.issues[0] ? `${b.error.issues[0].path.join('.')} : ${b.error.issues[0].message}` : 'requête invalide', code: 'VALIDATION_ERROR' });
      const q = await quizFor(user, id.data);
      if (!q) return reply.status(404).send({ error: 'quiz introuvable', code: 'NOT_FOUND' });
      if (!datesOk(b.data.opens_at, b.data.closes_at)) return reply.status(400).send({ error: 'la clôture doit suivre l’ouverture', code: 'VALIDATION_ERROR' });
      const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from assessment_submissions where assessment_id = ${q.id}`;
      const current = await sql<Array<{ exercise_id: string; points: string }>>`select exercise_id, points::text as points from assessment_items where assessment_id = ${q.id} order by position`;
      const sameItems = current.length === b.data.items.length && current.every((c, k) => c.exercise_id === b.data.items[k].exercise_id && Number(c.points) === b.data.items[k].points);
      // Une copie rendue fige les questions et le barème : les notes déjà données ne changent jamais.
      if (n > 0 && !sameItems) return reply.status(409).send({ error: 'des copies ont été rendues : les questions et le barème ne changent plus', code: 'ITEMS_LOCKED' });
      const problem = await checkItems(q.subject_id, b.data.items);
      if (problem) return reply.status(400).send({ error: problem, code: 'VALIDATION_ERROR' });
      await sql.begin(async (tx) => {
        await tx`
          update assessments set title = ${b.data.title}, instructions = ${b.data.instructions ?? null}, opens_at = ${b.data.opens_at ?? null},
            closes_at = ${b.data.closes_at ?? null}, max_attempts = ${b.data.max_attempts ?? q.max_attempts},
            show_solutions = ${b.data.show_solutions ?? q.show_solutions}, tutor_help = ${b.data.tutor_help ?? q.tutor_help}, updated_at = now()
          where id = ${q.id}`;
        if (!sameItems) {
          await tx`delete from assessment_items where assessment_id = ${q.id}`;
          let pos = 0;
          for (const it of b.data.items) {
            pos += 1;
            await tx`insert into assessment_items (assessment_id, exercise_id, position, points) values (${q.id}, ${it.exercise_id}, ${pos}, ${it.points})`;
          }
        }
      });
      return { id: q.id, updated: true };
    });

    fastify.post('/teacher/assessments/:id/publish', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      if (!id.success) return reply.status(400).send({ error: 'identifiant invalide', code: 'VALIDATION_ERROR' });
      const q = await quizFor(user, id.data);
      if (!q) return reply.status(404).send({ error: 'quiz introuvable', code: 'NOT_FOUND' });
      const items = await sql<Array<{ exercise_id: string }>>`select exercise_id from assessment_items where assessment_id = ${q.id}`;
      if (!items.length) return reply.status(400).send({ error: 'ajoutez au moins une question', code: 'VALIDATION_ERROR' });
      const problem = await checkItems(q.subject_id, items);
      if (problem) return reply.status(400).send({ error: problem, code: 'VALIDATION_ERROR' });
      await sql`update assessments set status = 'published', published_at = coalesce(published_at, now()), updated_at = now() where id = ${q.id}`;
      return { id: q.id, status: 'published' };
    });

    fastify.post('/teacher/assessments/:id/close', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      if (!id.success) return reply.status(400).send({ error: 'identifiant invalide', code: 'VALIDATION_ERROR' });
      const q = await quizFor(user, id.data);
      if (!q) return reply.status(404).send({ error: 'quiz introuvable', code: 'NOT_FOUND' });
      await sql`update assessments set status = 'closed', updated_at = now() where id = ${q.id}`;
      return { id: q.id, status: 'closed' };
    });

    fastify.get('/teacher/assessments/:id/results', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      if (!id.success) return reply.status(400).send({ error: 'identifiant invalide', code: 'VALIDATION_ERROR' });
      const q = await quizFor(user, id.data);
      if (!q) return reply.status(404).send({ error: 'quiz introuvable', code: 'NOT_FOUND' });
      // Étudiants inscrits à la matière (même sans copie) et leur meilleure / dernière note.
      const students = await sql<Array<{ name: string; attempts: number; best: string | null; last: string | null; max_score: string | null; last_at: Date | null }>>`
        select u.name,
               count(sub.id)::int as attempts,
               max(sub.score)::text as best,
               (array_agg(sub.score order by sub.attempt_no desc))[1]::text as last,
               max(sub.max_score)::text as max_score,
               max(sub.submitted_at) as last_at
        from enrollments e
        join "user" u on u.id = e.user_id and (u.role is null or u.role = 'student')
        left join students st on st.user_id = u.id
        left join assessment_submissions sub on sub.student_id = st.id and sub.assessment_id = ${q.id}
        where e.subject_id = ${q.subject_id}
        group by u.id, u.name
        order by u.name`;
      const items = await sql<Array<{ exercise_id: string; position: number; points: string; statement: string; type: string; content: ExerciseContent; answered: number; correct: number }>>`
        select i.exercise_id, i.position, i.points::text as points, e.statement, e.type, e.content,
               count(a.id)::int as answered, count(a.id) filter (where a.correct)::int as correct
        from assessment_items i join exercises e on e.id = i.exercise_id
        left join exercise_attempts a on a.exercise_id = i.exercise_id
          and a.assessment_submission_id in (select id from assessment_submissions where assessment_id = ${q.id})
        where i.assessment_id = ${q.id}
        group by i.exercise_id, i.position, i.points, e.statement, e.type, e.content
        order by i.position`;
      const wrong = await sql<Array<{ exercise_id: string; value: string; n: number }>>`
        select a.exercise_id, coalesce(a.answer->>'label', v.content->'choices'->>((a.answer->>'original')::int), btrim(a.answer->>'text')) as value, count(*)::int as n
        from exercise_attempts a
        left join exercise_versions v on v.exercise_id = a.exercise_id and v.version = a.exercise_version
        where a.assessment_submission_id in (select id from assessment_submissions where assessment_id = ${q.id}) and not a.correct
        group by 1, 2 order by n desc`;
      const competencies = await sql<Array<{ name: string; answered: number; correct: number }>>`
        select c.name, count(a.id)::int as answered, count(a.id) filter (where a.correct)::int as correct
        from exercise_attempts a
        join exercise_competencies ec on ec.exercise_id = a.exercise_id
        join competencies c on c.id = ec.competency_id
        where a.assessment_submission_id in (select id from assessment_submissions where assessment_id = ${q.id})
        group by c.id, c.name order by (count(a.id) filter (where a.correct))::float / nullif(count(a.id), 0), c.name`;
      return {
        quiz: { id: q.id, title: q.title, status: q.status, state: q.status === 'draft' ? 'draft' : quizState(q) },
        students: students.map((s) => ({
          name: s.name, attempts: s.attempts, best: s.best === null ? null : Number(s.best), last: s.last === null ? null : Number(s.last),
          maxScore: s.max_score === null ? null : Number(s.max_score), lastAt: s.last_at,
        })),
        items: items.map((i) => ({
          exerciseId: i.exercise_id, position: i.position, points: Number(i.points), statement: i.statement, type: i.type,
          answered: i.answered, correct: i.correct, successRate: i.answered ? i.correct / i.answered : null,
          frequentWrongAnswers: wrong.filter((w) => w.exercise_id === i.exercise_id).slice(0, 3).map((w) => ({
            answer: w.value,
            count: w.n,
          })),
        })),
        competencies: competencies.map((c) => ({ name: c.name, answered: c.answered, correct: c.correct, successRate: c.answered ? c.correct / c.answered : null })),
      };
    });
  };
}
