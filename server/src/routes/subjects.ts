// PH2.2 — matières, niveaux d'étude et inscriptions.
//   Administration (rôle admin) : /api/admin/levels, /api/admin/subjects, /api/admin/subjects/:id/enrollments, /api/admin/kt-courses
//   Compte connecté : GET /api/me/subjects (ses matières actives)
//   Enseignant : GET /api/teacher/subjects (ses matières ; l'administrateur voit toutes les matières actives)
// Voir docs/MATIERES.md.
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireUser, type SessionDeps } from '../auth/session.js';
import { ADMIN_ONLY, ROLES, TEACHER_PLUS } from '../auth/roles.js';
import type { Sql } from '../db/pool.js';
import { mapDbErrors } from './dbErrors.js';
import { audit } from '../auth/audit.js';
import { chooseLevel, levelOf, levelOptions, syncSubjectSelfEnrollments } from '../subjects/selfEnroll.js';
import {
  createLevel, createSubject, deleteLevel, enroll, getSubject, isCheckViolation, isForeignKeyViolation,
  isUniqueViolation, ktCourseExists, listEnrollments, listKtCourses, listLevels, listSubjects, publicSubject,
  subjectsOfUser, unenroll, updateLevel, updateSubject,
} from '../subjects/repo.js';

const uuid = z.string().uuid();
const userIdParam = z.string().min(1).max(128);
const trimmed = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.union([z.string().trim().max(max), z.null()]).transform((v) => (v ? v : null));

const levelCreate = z.object({
  code: z.string().trim().regex(/^[A-Za-z0-9_-]{1,32}$/, 'code : lettres, chiffres, - ou _ (32 au plus)'),
  name: trimmed(120),
  sort_order: z.number().int().min(-1000).max(1000).default(0),
}).strict();
const levelPatch = z.object({
  name: trimmed(120).optional(),
  sort_order: z.number().int().min(-1000).max(1000).optional(),
}).strict().refine((v) => Object.keys(v).length > 0, 'aucun champ à modifier');

const subjectCode = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, 'code : minuscules, chiffres et tirets (64 au plus)');
const subjectCreate = z.object({
  code: subjectCode,
  name: trimmed(160),
  level_id: z.union([uuid, z.null()]).default(null),
  description: optionalText(2000).default(null),
  kt_course_slug: z.union([trimmed(64), z.null()]).default(null),
}).strict();
const subjectPatch = z.object({
  name: trimmed(160).optional(),
  level_id: z.union([uuid, z.null()]).optional(),
  description: optionalText(2000).optional(),
  kt_course_slug: z.union([trimmed(64), z.null()]).optional(),
  archived: z.boolean().optional(),
}).strict().refine((v) => Object.keys(v).length > 0, 'aucun champ à modifier');
const enrollBody = z.object({ user_id: userIdParam }).strict();
const listQuery = z.object({ include_archived: z.enum(['0', '1', 'true', 'false']).optional() });

const invalid = (message = 'requête invalide') => ({ error: message, code: 'VALIDATION_ERROR' });
const firstIssue = (err: z.ZodError) => err.issues[0]?.message ?? 'requête invalide';

export function subjectRoutes(deps: { session: SessionDeps; sql: Sql; ktCatalog: string }): FastifyPluginAsync {
  const { session, sql, ktCatalog } = deps;
  return async (fastify) => {
    mapDbErrors(fastify);
    const admin = (req: Parameters<typeof requireUser>[1], rep: Parameters<typeof requireUser>[2]) =>
      requireUser(session, req, rep, ADMIN_ONLY);

    // ---------- Niveaux ----------
    fastify.get('/admin/levels', async (request, reply) => {
      if (!(await admin(request, reply))) return reply;
      return listLevels(sql);
    });

    fastify.post('/admin/levels', async (request, reply) => {
      const actor = await admin(request, reply);
      if (!actor) return reply;
      const body = levelCreate.safeParse(request.body);
      if (!body.success) return reply.status(400).send(invalid(firstIssue(body.error)));
      try {
        const row = await createLevel(sql, body.data);
        await audit(sql, actor, { action: 'level.create', targetType: 'level', targetId: row.id, details: { code: row.code, name: row.name } }, request.log);
        return reply.status(201).send(row);
      } catch (err) {
        if (isUniqueViolation(err)) return reply.status(409).send({ error: 'ce code de niveau existe déjà', code: 'DUPLICATE' });
        throw err;
      }
    });

    fastify.patch('/admin/levels/:id', async (request, reply) => {
      const actor = await admin(request, reply);
      if (!actor) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      const body = levelPatch.safeParse(request.body);
      if (!id.success) return reply.status(400).send(invalid('identifiant invalide'));
      if (!body.success) return reply.status(400).send(invalid(firstIssue(body.error)));
      const row = await updateLevel(sql, id.data, body.data);
      if (!row) return reply.status(404).send({ error: 'niveau introuvable', code: 'NOT_FOUND' });
      await audit(sql, actor, { action: 'level.update', targetType: 'level', targetId: id.data, details: body.data }, request.log);
      return row;
    });

    fastify.delete('/admin/levels/:id', async (request, reply) => {
      const actor = await admin(request, reply);
      if (!actor) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      if (!id.success) return reply.status(400).send(invalid('identifiant invalide'));
      const result = await deleteLevel(sql, id.data);
      if (result === 'not_found') return reply.status(404).send({ error: 'niveau introuvable', code: 'NOT_FOUND' });
      if (result === 'in_use') return reply.status(409).send({ error: 'niveau utilisé par au moins une matière', code: 'IN_USE' });
      await audit(sql, actor, { action: 'level.delete', targetType: 'level', targetId: id.data }, request.log);
      return { id: id.data, deleted: true };
    });

    // ---------- Matières ----------
    fastify.get('/admin/kt-courses', async (request, reply) => {
      if (!(await admin(request, reply))) return reply;
      return { catalog: ktCatalog, courses: await listKtCourses(sql, ktCatalog) };
    });

    fastify.get('/admin/subjects', async (request, reply) => {
      if (!(await admin(request, reply))) return reply;
      const q = listQuery.safeParse(request.query);
      if (!q.success) return reply.status(400).send(invalid());
      const includeArchived = q.data.include_archived === '1' || q.data.include_archived === 'true';
      return (await listSubjects(sql, { includeArchived })).map(publicSubject);
    });

    const checkKtCourse = async (slug: string | null | undefined) =>
      slug == null || (await ktCourseExists(sql, ktCatalog, slug));

    fastify.post('/admin/subjects', async (request, reply) => {
      const actor = await admin(request, reply);
      if (!actor) return reply;
      const body = subjectCreate.safeParse(request.body);
      if (!body.success) return reply.status(400).send(invalid(firstIssue(body.error)));
      if (!(await checkKtCourse(body.data.kt_course_slug))) {
        return reply.status(400).send(invalid('cours KT inconnu dans le catalogue actif'));
      }
      try {
        const row = await createSubject(sql, body.data);
        // NIVEAU : étudiants ayant choisi ce niveau inscrits automatiquement.
        const synced = await syncSubjectSelfEnrollments(sql, row.id);
        if (synced.added) request.log.info({ subject: row.id, ...synced }, 'inscriptions par niveau');
        await audit(sql, actor, { action: 'subject.create', targetType: 'subject', targetId: row.id, details: { code: row.code, name: row.name } }, request.log);
        return reply.status(201).send(publicSubject(row));
      } catch (err) {
        if (isUniqueViolation(err)) return reply.status(409).send({ error: 'ce code de matière existe déjà', code: 'DUPLICATE' });
        if (isForeignKeyViolation(err)) return reply.status(400).send(invalid('niveau inconnu'));
        if (isCheckViolation(err)) return reply.status(400).send(invalid());
        throw err;
      }
    });

    fastify.patch('/admin/subjects/:id', async (request, reply) => {
      const actor = await admin(request, reply);
      if (!actor) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      const body = subjectPatch.safeParse(request.body);
      if (!id.success) return reply.status(400).send(invalid('identifiant invalide'));
      if (!body.success) return reply.status(400).send(invalid(firstIssue(body.error)));
      if (!(await checkKtCourse(body.data.kt_course_slug))) {
        return reply.status(400).send(invalid('cours KT inconnu dans le catalogue actif'));
      }
      try {
        const row = await updateSubject(sql, id.data, body.data);
        if (!row) return reply.status(404).send({ error: 'matière introuvable', code: 'NOT_FOUND' });
        // NIVEAU : niveau changé ou matière archivée/réactivée → inscriptions « self » remises en accord.
        const synced = await syncSubjectSelfEnrollments(sql, id.data);
        if (synced.added || synced.removed) request.log.info({ subject: id.data, ...synced }, 'inscriptions par niveau');
        await audit(sql, actor, { action: 'subject.update', targetType: 'subject', targetId: id.data, details: body.data }, request.log);
        return publicSubject(row);
      } catch (err) {
        if (isForeignKeyViolation(err)) return reply.status(400).send(invalid('niveau inconnu'));
        if (isCheckViolation(err)) return reply.status(400).send(invalid());
        throw err;
      }
    });

    // ---------- Inscriptions ----------
    fastify.get('/admin/subjects/:id/enrollments', async (request, reply) => {
      if (!(await admin(request, reply))) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      if (!id.success) return reply.status(400).send(invalid('identifiant invalide'));
      const subject = await getSubject(sql, id.data);
      if (!subject) return reply.status(404).send({ error: 'matière introuvable', code: 'NOT_FOUND' });
      const rows = await listEnrollments(sql, id.data);
      return {
        subject: publicSubject(subject),
        enrollments: rows.map((r) => ({
          userId: r.user_id, name: r.name, email: r.email, role: r.role ?? 'student', banned: Boolean(r.banned), createdAt: r.created_at,
        })),
      };
    });

    fastify.post('/admin/subjects/:id/enrollments', async (request, reply) => {
      const actor = await admin(request, reply);
      if (!actor) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      const body = enrollBody.safeParse(request.body);
      if (!id.success || !body.success) return reply.status(400).send(invalid());
      const result = await enroll(sql, id.data, body.data.user_id, actor.id);
      if (!result.ok) {
        switch (result.reason) {
          case 'subject_not_found': return reply.status(404).send({ error: 'matière introuvable', code: 'NOT_FOUND' });
          case 'user_not_found': return reply.status(404).send({ error: 'compte introuvable', code: 'NOT_FOUND' });
          case 'subject_archived': return reply.status(409).send({ error: 'matière archivée', code: 'ARCHIVED' });
          case 'admin_not_enrollable': return reply.status(400).send(invalid('un administrateur ne s’inscrit pas à une matière'));
        }
      }
      if (result.created) await audit(sql, actor, { action: 'enrollment.add', targetType: 'enrollment', targetId: `${id.data}:${body.data.user_id}`, details: { subjectId: id.data, userId: body.data.user_id } }, request.log);
      return reply.status(result.created ? 201 : 200).send({ subjectId: id.data, userId: body.data.user_id, created: result.created });
    });

    fastify.delete('/admin/subjects/:id/enrollments/:userId', async (request, reply) => {
      const actor = await admin(request, reply);
      if (!actor) return reply;
      const params = request.params as { id: string; userId: string };
      const id = uuid.safeParse(params.id);
      const userId = userIdParam.safeParse(params.userId);
      if (!id.success || !userId.success) return reply.status(400).send(invalid());
      const removed = await unenroll(sql, id.data, userId.data);
      if (!removed) return reply.status(404).send({ error: 'inscription introuvable', code: 'NOT_FOUND' });
      await audit(sql, actor, { action: 'enrollment.remove', targetType: 'enrollment', targetId: `${id.data}:${userId.data}`, details: { subjectId: id.data, userId: userId.data } }, request.log);
      return { subjectId: id.data, userId: userId.data, removed: true };
    });

    // ---------- NIVEAU : choix du niveau par l'étudiant ----------
    fastify.get('/me/level', async (request, reply) => {
      const user = await requireUser(session, request, reply, ['student']);
      if (!user) return reply;
      const [current, options] = await Promise.all([levelOf(sql, user.id), levelOptions(sql)]);
      return { current, options };
    });

    fastify.post('/me/level', async (request, reply) => {
      const user = await requireUser(session, request, reply, ['student']);
      if (!user) return reply;
      const body = z.object({ level_id: uuid }).strict().safeParse(request.body);
      if (!body.success) return reply.status(400).send(invalid('level_id requis'));
      await session.linkAccount?.(user.id);
      const r = await chooseLevel(sql, user.id, body.data.level_id);
      if (!r.ok) return reply.status(404).send({ error: 'niveau introuvable', code: 'NOT_FOUND' });
      await audit(sql, user, { action: 'level.choose', targetType: 'level', targetId: r.level.id, details: { level: r.level.name, added: r.added, removed: r.removed } }, request.log);
      return { level: r.level, added: r.added, removed: r.removed, kept: r.kept, subjects: (await subjectsOfUser(sql, user.id)).map(publicSubject) };
    });

    // ---------- Vues compte et enseignant ----------
    fastify.get('/me/subjects', async (request, reply) => {
      const user = await requireUser(session, request, reply, ROLES);
      if (!user) return reply;
      return (await subjectsOfUser(sql, user.id)).map(publicSubject);
    });

    fastify.get('/teacher/subjects', async (request, reply) => {
      const user = await requireUser(session, request, reply, TEACHER_PLUS);
      if (!user) return reply;
      const rows = user.role === 'admin' ? await listSubjects(sql, { includeArchived: false }) : await subjectsOfUser(sql, user.id);
      return rows.map(publicSubject);
    });
  };
}
