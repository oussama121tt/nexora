// AUTH.1 — tableau de bord professeur (lecture seule) : liste des étudiants, lacunes, détail d'un profil.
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

const ANONYMOUS_NAME = 'Étudiant anonyme';
const idParam = z.string().uuid();
const catalogueQuery = z.object({ course: z.string().min(1).max(64).optional() });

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

const displayName = (row: { user_name: string | null }) => row.user_name ?? ANONYMOUS_NAME;

/**
 * CAT.1 : seuls les étudiants apparaissent (comptes de rôle student, ou étudiants anonymes sans compte).
 * Les comptes professeur et administrateur liés à une session ne sont jamais listés comme étudiants.
 */
export async function studentListRows(sql: Sql): Promise<StudentRow[]> {
  return sql<StudentRow[]>`
    select s.id, s.pseudonym, u.name as user_name,
           (select count(*)::int from interactions i where i.student_id = s.id) as answers,
           (select max(i.created_at) from interactions i where i.student_id = s.id) as last_activity
    from students s
    left join "user" u on u.id = s.user_id
    where u.id is null or u.role is null or u.role = 'student'
    order by last_activity desc nulls last
    limit 200`;
}

export function teacherRoutes(deps: { session: SessionDeps; sql: Sql; store: KtHistoryStore; client: KtClient; catalogue?: CatalogueSource }): FastifyPluginAsync {
  const { session, sql, store, client, catalogue } = deps;
  return async (fastify) => {
    mapDbErrors(fastify);
    fastify.get('/teacher/students', async (request, reply) => {
      if (!(await requireUser(session, request, reply, TEACHER_PLUS))) return reply;
      try {
        const rows = await studentListRows(sql);
        const out = [];
        for (const row of rows) {
          let gaps: Array<{ name: string; p: number }> | null = null;
          try {
            gaps = (await profileFor(row.pseudonym, store, client, catalogue)).gaps.slice(0, 3).map((g) => ({ name: g.name, p: g.p }));
          } catch {
            gaps = null; // service KT indisponible : la liste reste utilisable
          }
          // KT.4c : nombre de réponses du store actif (mémoire : pas de lignes interactions en base).
          const answers = store.kind === 'memory' ? (await store.history(row.pseudonym)).length : row.answers;
          out.push({ id: row.id, name: displayName(row), answers, gaps, lastActivity: row.last_activity });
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
      if (!(await requireUser(session, request, reply, TEACHER_PLUS))) return reply;
      const parsed = idParam.safeParse((request.params as { id: string }).id);
      if (!parsed.success) return reply.status(400).send({ error: 'identifiant invalide', code: 'VALIDATION_ERROR' });
      try {
        const [row] = await sql<Array<{ id: string; pseudonym: string; user_name: string | null }>>`
          select s.id, s.pseudonym, u.name as user_name
          from students s left join "user" u on u.id = s.user_id
          where s.id = ${parsed.data}`;
        if (!row) return reply.status(404).send({ error: 'étudiant introuvable', code: 'NOT_FOUND' });
        const profile = await profileFor(row.pseudonym, store, client, catalogue);
        return { student: { id: row.id, name: displayName(row) }, profile };
      } catch (err) {
        if (err instanceof KtUnavailableError) return reply.status(503).send({ error: 'service KT indisponible', code: 'KT_UNAVAILABLE', reason: err.reason });
        if (err instanceof DbUnavailableError) return reply.status(503).send({ error: 'base indisponible', code: 'DB_UNAVAILABLE', reason: 'db' });
        throw err;
      }
    });
  };
}
