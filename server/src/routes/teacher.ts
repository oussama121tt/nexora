// AUTH.1 — tableau de bord professeur (lecture seule) : liste des étudiants, lacunes, détail d'un profil.
// PH2.3 — cloisonnement : un enseignant ne voit que les étudiants inscrits à ses matières ; l'administrateur voit tout.
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireUser, type SessionDeps } from '../auth/session.js';
import { TEACHER_PLUS } from '../auth/roles.js';
import type { Sql } from '../db/pool.js';
import { DbUnavailableError } from '../db/pool.js';
import type { KtHistoryStore } from '../kt/historyStore.js';
import type { KtClient } from '../kt/ktClient.js';
import { KtUnavailableError } from '../kt/ktClient.js';
import { profileFor } from '../kt/profileFor.js';
import type { CatalogueSource } from '../kt/catalogue.js';
import { mapDbErrors } from './dbErrors.js';
import { config } from '../config.js';
import { PARCOURS_SLUG } from '../kt/catalogue.js';

const ANONYMOUS_NAME = 'Étudiant anonyme';
const idParam = z.string().uuid();
const catalogueQuery = z.object({ course: z.string().min(1).max(64).optional() });
const studentsQuery = z.object({ subject: z.string().uuid().optional() });

interface CatalogueRow {
  id: string;
  name: string;
  course_slug: string | null;
  parent_model_id: string | null;
}

export interface StudentRow {
  id: string;
  pseudonym: string;
  user_name: string | null;
  answers: number;
  last_activity: Date | null;
}

/** PH2.3 — ligne du tableau enseignant : étudiant inscrit (id null tant qu'il n'a aucune activité). */
export interface ScopedStudentRow {
  id: string | null;
  pseudonym: string | null;
  user_name: string | null;
  answers: number;
  last_activity: Date | null;
  subjects: string[];
  kt_tracked: boolean;
}

const displayName = (row: { user_name: string | null }) => row.user_name ?? ANONYMOUS_NAME;

/**
 * SEC.1 : réponses prises en compte dans les compteurs, comme simpleKT. Avec gradedOnly, celles d'un compte ne
 * comptent que si elles viennent d'un exercice corrigé par le serveur ; celles d'une session anonyme comptent toutes.
 */
function trusted(sql: Sql, gradedOnly: boolean, studentAlias: 's' | 'st') {
  if (!gradedOnly) return sql`true`;
  const alias = sql(studentAlias);
  return sql`(${alias}.user_id is null or exists (select 1 from exercise_attempts a where a.interaction_id = i.id))`;
}

/**
 * CAT.1 : seuls les étudiants apparaissent (comptes de rôle student, ou étudiants anonymes sans compte).
 * Les comptes professeur et administrateur liés à une session ne sont jamais listés comme étudiants.
 * PH2.3 : vue ADMINISTRATEUR sans filtre (tous les étudiants, y compris anonymes). Un enseignant passe par studentScopeRows.
 */
export async function studentListRows(sql: Sql, gradedOnly = false): Promise<StudentRow[]> {
  return sql<StudentRow[]>`
    select s.id, s.pseudonym, u.name as user_name,
           (select count(*)::int from interactions i where i.student_id = s.id and ${trusted(sql, gradedOnly, 's')}) as answers,
           (select max(i.created_at) from interactions i where i.student_id = s.id and ${trusted(sql, gradedOnly, 's')}) as last_activity
    from students s
    left join "user" u on u.id = s.user_id
    where u.id is null or u.role is null or u.role = 'student'
    order by last_activity desc nulls last
    limit 200`;
}

/** Matières actives d'un étudiant (noms), pour la vue administrateur. */
async function subjectNamesByUser(sql: Sql, userIds: string[]): Promise<Map<string, string[]>> {
  if (!userIds.length) return new Map();
  const rows = await sql<Array<{ user_id: string; names: string[] }>>`
    select e.user_id, array_agg(sub.name order by sub.name) as names
    from enrollments e join subjects sub on sub.id = e.subject_id and sub.archived_at is null
    where e.user_id = any(${sql.array(userIds)})
    group by e.user_id`;
  return new Map(rows.map((r) => [r.user_id, r.names]));
}

/**
 * PH2.3 — étudiants visibles selon le périmètre :
 * - teacherId défini : étudiants inscrits à au moins une matière active où cet enseignant est inscrit ;
 * - subjectId défini : restreint à cette matière (l'appelant a vérifié que l'enseignant y est inscrit).
 * Les étudiants inscrits sans activité apparaissent (id null, 0 réponse). Les comptes anonymes n'ont pas
 * d'inscription : ils ne sont jamais visibles d'un enseignant.
 */
export async function studentScopeRows(sql: Sql, scope: { teacherId: string | null; subjectId: string | null }, gradedOnly = false): Promise<ScopedStudentRow[]> {
  return sql<ScopedStudentRow[]>`
    select st.id, st.pseudonym, u.name as user_name,
           coalesce((select count(*)::int from interactions i where i.student_id = st.id and ${trusted(sql, gradedOnly, 'st')}), 0) as answers,
           (select max(i.created_at) from interactions i where i.student_id = st.id and ${trusted(sql, gradedOnly, 'st')}) as last_activity,
           array_agg(distinct sub.name order by sub.name) as subjects,
           coalesce(bool_or(sub.kt_course_slug = ${PARCOURS_SLUG}), false) as kt_tracked
    from enrollments es
    join "user" u on u.id = es.user_id and (u.role is null or u.role = 'student')
    join subjects sub on sub.id = es.subject_id and sub.archived_at is null
    left join students st on st.user_id = u.id
    where (${scope.teacherId}::text is null or exists (
             select 1 from enrollments et where et.subject_id = es.subject_id and et.user_id = ${scope.teacherId}::text))
      and (${scope.subjectId}::uuid is null or es.subject_id = ${scope.subjectId}::uuid)
    group by st.id, st.pseudonym, u.id, u.name
    order by last_activity desc nulls last, u.name
    limit 500`;
}

/** true si l'enseignant est inscrit à cette matière active. */
async function teacherHasSubject(sql: Sql, teacherId: string, subjectId: string): Promise<boolean> {
  const [row] = await sql`
    select 1 from enrollments e join subjects s on s.id = e.subject_id and s.archived_at is null
    where e.user_id = ${teacherId} and e.subject_id = ${subjectId}`;
  return Boolean(row);
}

/**
 * PH2.3 — étudiant (par identifiant students.id) dans le périmètre de l'enseignant, ou null.
 * kt_tracked : une matière partagée est suivie par le moteur KT (parcours actif).
 */
export async function studentInTeacherScope(sql: Sql, teacherId: string, studentId: string): Promise<{ id: string; pseudonym: string; user_name: string | null; kt_tracked: boolean } | null> {
  const [row] = await sql<Array<{ id: string; pseudonym: string; user_name: string | null; kt_tracked: boolean }>>`
    select st.id, st.pseudonym, u.name as user_name, bool_or(sub.kt_course_slug = ${PARCOURS_SLUG}) as kt_tracked
    from students st
    join "user" u on u.id = st.user_id and (u.role is null or u.role = 'student')
    join enrollments es on es.user_id = u.id
    join subjects sub on sub.id = es.subject_id and sub.archived_at is null
    join enrollments et on et.subject_id = es.subject_id and et.user_id = ${teacherId}
    where st.id = ${studentId}
    group by st.id, st.pseudonym, u.name`;
  return row ?? null;
}

export function teacherRoutes(deps: { session: SessionDeps; sql: Sql; store: KtHistoryStore; client: KtClient; catalogue?: CatalogueSource; gradedOnly?: boolean }): FastifyPluginAsync {
  const { session, sql, store, client, catalogue } = deps;
  const gradedOnly = deps.gradedOnly ?? false;
  return async (fastify) => {
    mapDbErrors(fastify);
    fastify.get('/teacher/students', async (request, reply) => {
      const user = await requireUser(session, request, reply, TEACHER_PLUS);
      if (!user) return reply;
      const q = studentsQuery.safeParse(request.query);
      if (!q.success) return reply.status(400).send({ error: 'paramètre subject invalide', code: 'VALIDATION_ERROR' });
      const subjectId = q.data.subject ?? null;
      const isAdmin = user.role === 'admin';
      try {
        // Une matière demandée par un enseignant doit être la sienne : sinon 404, sans révéler si elle existe.
        if (subjectId && !isAdmin && !(await teacherHasSubject(sql, user.id, subjectId))) {
          return reply.status(404).send({ error: 'matière introuvable', code: 'NOT_FOUND' });
        }
        let rows: ScopedStudentRow[];
        if (isAdmin && !subjectId) {
          const all = await studentListRows(sql, gradedOnly);
          const ids = await sql<Array<{ id: string; user_id: string | null }>>`
            select id, user_id from students where id = any(${sql.array(all.map((r) => r.id))}::uuid[])`;
          const userOf = new Map(ids.map((r) => [r.id, r.user_id]));
          const names = await subjectNamesByUser(sql, ids.flatMap((r) => (r.user_id ? [r.user_id] : [])));
          // Vue administrateur : comportement d'avant la phase 2 (profil KT calculé pour tous).
          rows = all.map((r) => ({ ...r, subjects: names.get(userOf.get(r.id) ?? '') ?? [], kt_tracked: true }));
        } else {
          rows = await studentScopeRows(sql, { teacherId: isAdmin ? null : user.id, subjectId }, gradedOnly);
        }
        const out = [];
        for (const row of rows) {
          let gaps: Array<{ name: string; p: number }> | null = null;
          if (row.pseudonym && row.kt_tracked) {
            try {
              gaps = (await profileFor(row.pseudonym, store, client, catalogue)).gaps.slice(0, 3).map((g) => ({ name: g.name, p: g.p }));
            } catch {
              gaps = null; // service KT indisponible : la liste reste utilisable
            }
          }
          // KT.4c : nombre de réponses du store actif (mémoire : pas de lignes interactions en base).
          const answers = row.pseudonym && store.kind === 'memory' ? (await store.history(row.pseudonym)).length : row.answers;
          out.push({
            id: row.id,
            name: displayName(row),
            answers,
            gaps,
            lastActivity: row.last_activity,
            subjects: row.subjects,
            kt: row.kt_tracked,
          });
        }
        return out;
      } catch (err) {
        if (err instanceof DbUnavailableError) return reply.status(503).send({ error: 'base indisponible', code: 'DB_UNAVAILABLE', reason: 'db' });
        throw err;
      }
    });

    // KT.4b : catalogue du moteur actif (compétences, noms français, cours). Lecture seule, professeur ou admin.
    fastify.get('/kt/catalogue', async (request, reply) => {
      if (!(await requireUser(session, request, reply, TEACHER_PLUS))) return reply;
      const parsed = catalogueQuery.safeParse(request.query);
      if (!parsed.success) return reply.status(400).send({ error: 'paramètre course invalide', code: 'VALIDATION_ERROR' });
      const course = parsed.data.course ?? null;
      try {
        const rows = course
          ? await sql<CatalogueRow[]>`
              select coalesce(model_id, id) as id, name, course_slug, parent_model_id
              from skills where catalog_version = ${config.KT_CATALOG} and course_slug = ${course}
              order by name`
          : await sql<CatalogueRow[]>`
              select coalesce(model_id, id) as id, name, course_slug, parent_model_id
              from skills where catalog_version = ${config.KT_CATALOG}
              order by name`;
        return {
          catalog: config.KT_CATALOG,
          course,
          skills: rows.map((r) => ({ id: r.id, name: r.name, course: r.course_slug, parent: r.parent_model_id })),
        };
      } catch (err) {
        if (err instanceof DbUnavailableError) return reply.status(503).send({ error: 'base indisponible', code: 'DB_UNAVAILABLE', reason: 'db' });
        throw err;
      }
    });

    fastify.get('/teacher/students/:id/profile', async (request, reply) => {
      const user = await requireUser(session, request, reply, TEACHER_PLUS);
      if (!user) return reply;
      const parsed = idParam.safeParse((request.params as { id: string }).id);
      if (!parsed.success) return reply.status(400).send({ error: 'identifiant invalide', code: 'VALIDATION_ERROR' });
      try {
        let row: { id: string; pseudonym: string; user_name: string | null; kt_tracked: boolean } | null;
        if (user.role === 'admin') {
          const [r] = await sql<Array<{ id: string; pseudonym: string; user_name: string | null }>>`
            select s.id, s.pseudonym, u.name as user_name
            from students s left join "user" u on u.id = s.user_id
            where s.id = ${parsed.data}`;
          row = r ? { ...r, kt_tracked: true } : null;
        } else {
          // PH2.3 : hors de ses matières, l'étudiant est « introuvable » pour l'enseignant (404, rien n'est révélé).
          row = await studentInTeacherScope(sql, user.id, parsed.data);
        }
        if (!row) return reply.status(404).send({ error: 'étudiant introuvable', code: 'NOT_FOUND' });
        const student = { id: row.id, name: displayName(row) };
        // Aucune matière partagée suivie par le moteur KT : pas de profil de maîtrise à montrer.
        if (!row.kt_tracked) return { student, profile: null, kt: false };
        const profile = await profileFor(row.pseudonym, store, client, catalogue);
        return { student, profile, kt: true };
      } catch (err) {
        if (err instanceof KtUnavailableError) return reply.status(503).send({ error: 'service KT indisponible', code: 'KT_UNAVAILABLE', reason: err.reason });
        if (err instanceof DbUnavailableError) return reply.status(503).send({ error: 'base indisponible', code: 'DB_UNAVAILABLE', reason: 'db' });
        throw err;
      }
    });
  };
}
