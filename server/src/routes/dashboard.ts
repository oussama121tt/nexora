// DASH.1 — tableau de bord de l'étudiant : GET /api/me/dashboard (étudiant seulement).
// Uniquement des données réelles de la base et de simpleKT : matières suivies, compétences (maîtrise estimée par
// simpleKT pour les compétences reliées au modèle, réussite observée ailleurs), recommandations déterministes,
// quiz ouverts ou à venir avec échéance, dernières activités. Aucune valeur inventée : sans donnée, null ou liste vide.
import type { FastifyPluginAsync } from 'fastify';
import { requireUser, type SessionDeps } from '../auth/session.js';
import { studentKeyFor } from '../auth/identity.js';
import type { Sql } from '../db/pool.js';
import type { KtHistoryStore } from '../kt/historyStore.js';
import type { KtClient } from '../kt/ktClient.js';
import type { CatalogueSource } from '../kt/catalogue.js';
import { mapDbErrors } from './dbErrors.js';
import { exerciseOverview } from '../learning/overview.js';
import { studentIdFor, type Viewer } from '../learning/repo.js';
import { subjectsOfUser } from '../subjects/repo.js';
import { listQuizzes, quizState } from '../assessment/service.js';
import { resourceFor } from '../learning/resources.js';

/** AGENTS — agent de personnalisation : passage du cours à relire pour la compétence de chaque recommandation. */
async function addResources(sql: Sql, overview: Awaited<ReturnType<typeof exerciseOverview>>) {
  const subjectOf = new Map(overview.competencies.map((c) => [c.id, c.subjectId]));
  return Promise.all(overview.recommendations.map(async (r) => {
    const subjectId = r.competencyId ? subjectOf.get(r.competencyId) : null;
    const resource = subjectId ? await resourceFor(sql, subjectId, r.competency).catch(() => null) : null;
    return { ...r, resource };
  }));
}

export function dashboardRoutes(deps: { session: SessionDeps; sql: Sql; store: KtHistoryStore; client: KtClient; catalogue?: CatalogueSource }): FastifyPluginAsync {
  const { session, sql } = deps;
  return async (fastify) => {
    mapDbErrors(fastify);

    fastify.get('/me/dashboard', async (request, reply) => {
      const user = await requireUser(session, request, reply, ['student']);
      if (!user) return reply;
      await session.linkAccount?.(user.id);
      const v: Viewer = { userId: user.id, role: 'student', key: studentKeyFor(user.id) };
      const withResources = (o: Awaited<ReturnType<typeof exerciseOverview>>) => addResources(sql, o);
      const studentId = await studentIdFor(sql, v.key);

      const [subjects, overview, quizzes] = await Promise.all([
        subjectsOfUser(sql, user.id),
        exerciseOverview({ sql, store: deps.store, client: deps.client, catalogue: deps.catalogue }, v),
        listQuizzes(sql, v),
      ]);

      // Copies de l'étudiant (toutes ses copies, pour les tentatives restantes et la dernière note).
      const subs = studentId
        ? await sql<Array<{ assessment_id: string; attempt_no: number; score: string; max_score: string; submitted_at: Date }>>`
            select assessment_id, attempt_no, score::text, max_score::text, submitted_at
            from assessment_submissions where student_id = ${studentId} order by submitted_at desc`
        : [];
      const subsOf = (id: string) => subs.filter((s) => s.assessment_id === id);

      const now = new Date();
      const quizList = quizzes
        .map((q) => {
          const mine = subsOf(q.id);
          const last = mine[0];
          return {
            id: q.id, title: q.title, subject: q.subject_name, state: quizState(q, now),
            opensAt: q.opens_at, closesAt: q.closes_at, itemCount: q.item_count, totalPoints: Number(q.total_points),
            attemptsUsed: mine.length, maxAttempts: q.max_attempts,
            lastScore: last ? { score: Number(last.score), maxScore: Number(last.max_score), at: last.submitted_at } : null,
          };
        })
        // À faire d'abord (ouverts avec tentatives restantes), puis à venir ; échéance la plus proche en tête.
        .filter((q) => (q.state === 'open' && q.attemptsUsed < q.maxAttempts) || q.state === 'upcoming')
        .sort((a, b) => (a.state === b.state ? 0 : a.state === 'open' ? -1 : 1)
          || (a.closesAt ? new Date(a.closesAt).getTime() : Infinity) - (b.closesAt ? new Date(b.closesAt).getTime() : Infinity));

      const recent = studentId
        ? await sql<Array<{ exercise_id: string; statement: string; subject_name: string; correct: boolean; attempt_no: number; counted_for_kt: boolean; created_at: Date; quiz_title: string | null }>>`
            select a.exercise_id, e.statement, s.name as subject_name, a.correct, a.attempt_no, a.counted_for_kt, a.created_at,
                   q.title as quiz_title
            from exercise_attempts a
            join exercises e on e.id = a.exercise_id
            join subjects s on s.id = e.subject_id
            left join assessment_submissions sub on sub.id = a.assessment_submission_id
            left join assessments q on q.id = sub.assessment_id
            where a.student_id = ${studentId}
            order by a.created_at desc limit 8`
        : [];
      const quizResults = subs.slice(0, 5).map((s) => {
        const q = quizzes.find((x) => x.id === s.assessment_id);
        return { quizId: s.assessment_id, title: q?.title ?? 'Quiz', attemptNo: s.attempt_no, score: Number(s.score), maxScore: Number(s.max_score), at: s.submitted_at };
      });

      // Réponses par matière, comptées sur les tentatives (une réponse = une tentative, exercice ou quiz).
      const answers = studentId
        ? await sql<Array<{ subject_id: string; answered: number; correct: number }>>`
            select e.subject_id, count(*)::int as answered, count(*) filter (where a.correct)::int as correct
            from exercise_attempts a join exercises e on e.id = a.exercise_id
            where a.student_id = ${studentId} group by e.subject_id`
        : [];
      const perSubject = subjects.map((s) => {
        const ex = overview.exercises.filter((x) => x.subject.id === s.id);
        const comps = overview.competencies.filter((c) => c.subjectId === s.id);
        const a = answers.find((r) => r.subject_id === s.id);
        return {
          id: s.id, code: s.code, name: s.name, level: s.level_name,
          /** Au moins une compétence de la matière est reliée au modèle simpleKT entraîné. */
          ktTracked: comps.some((c) => c.kt),
          exercises: ex.length,
          solved: ex.filter((x) => x.status === 'success').length,
          answered: a?.answered ?? 0,
          correct: a?.correct ?? 0,
        };
      });

      return {
        kt: overview.kt,
        subjects: perSubject,
        competencies: overview.competencies,
        recommendations: await withResources(overview),
        quizzes: quizList,
        recent: recent.map((r) => ({
          exerciseId: r.exercise_id, statement: r.statement, subject: r.subject_name, correct: r.correct,
          attemptNo: r.attempt_no, countedForKt: r.counted_for_kt, at: r.created_at, quiz: r.quiz_title,
        })),
        quizResults,
      };
    });
  };
}
