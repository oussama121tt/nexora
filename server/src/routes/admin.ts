// AUTH.1 — administration : comptes (rôle, blocage), codes d'invitation professeur. Réservé au rôle admin.
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireUser, type SessionDeps } from '../auth/session.js';
import { ADMIN_ONLY } from '../auth/roles.js';
import { checkBan, checkRoleChange } from '../auth/adminRules.js';
import { createInvite, listInvites, revokeInvite } from '../auth/invitesRepo.js';
import type { Sql } from '../db/pool.js';
import { mapDbErrors } from './dbErrors.js';
import { audit, recentAudit } from '../auth/audit.js';

const idParam = z.string().min(1).max(128);
const roleBody = z.object({ role: z.string() });
const banBody = z.object({ reason: z.string().trim().max(200).optional() });
const inviteBody = z.object({
  expires_in_days: z.number().int().min(1).max(365),
  max_uses: z.number().int().min(1).max(100),
});

export function adminRoutes(deps: { session: SessionDeps; sql: Sql }): FastifyPluginAsync {
  const { session, sql } = deps;
  return async (fastify) => {
    mapDbErrors(fastify);
    const guard = async (request: Parameters<typeof requireUser>[1], reply: Parameters<typeof requireUser>[2]) =>
      requireUser(session, request, reply, ADMIN_ONLY);

    fastify.get('/admin/users', async (request, reply) => {
      if (!(await guard(request, reply))) return reply;
      const rows = await sql`
        select id, name, email, role, banned, "banReason", "createdAt"
        from "user" order by "createdAt" desc limit 500`;
      return rows;
    });

    fastify.patch('/admin/users/:id/role', async (request, reply) => {
      const actor = await guard(request, reply);
      if (!actor) return reply;
      const id = idParam.safeParse((request.params as { id: string }).id);
      const body = roleBody.safeParse(request.body);
      if (!id.success || !body.success) return reply.status(400).send({ error: 'requête invalide', code: 'VALIDATION_ERROR' });
      const check = checkRoleChange(actor.id, id.data, body.data.role);
      if (!check.ok) return reply.status(400).send({ error: check.error, code: 'FORBIDDEN_CHANGE' });
      const [before] = await sql<{ role: string | null }[]>`select role from "user" where id = ${id.data}`;
      const [row] = await sql`update "user" set role = ${check.role} where id = ${id.data} returning id, role`;
      if (!row) return reply.status(404).send({ error: 'compte introuvable', code: 'NOT_FOUND' });
      await audit(sql, actor, { action: 'user.role', targetType: 'user', targetId: id.data, details: { from: before?.role ?? 'student', to: check.role } }, request.log);
      return row;
    });

    fastify.post('/admin/users/:id/ban', async (request, reply) => {
      const actor = await guard(request, reply);
      if (!actor) return reply;
      const id = idParam.safeParse((request.params as { id: string }).id);
      const body = banBody.safeParse(request.body ?? {});
      if (!id.success || !body.success) return reply.status(400).send({ error: 'requête invalide', code: 'VALIDATION_ERROR' });
      const check = checkBan(actor.id, id.data);
      if (!check.ok) return reply.status(400).send({ error: check.error, code: 'FORBIDDEN_CHANGE' });
      const [row] = await sql`
        update "user" set banned = true, "banReason" = ${body.data.reason ?? null}
        where id = ${id.data} returning id, banned`;
      if (!row) return reply.status(404).send({ error: 'compte introuvable', code: 'NOT_FOUND' });
      // Sessions fermées tout de suite : le compte ne reste pas connecté.
      await sql`delete from session where "userId" = ${id.data}`;
      await audit(sql, actor, { action: 'user.ban', targetType: 'user', targetId: id.data, details: { reason: body.data.reason ?? null } }, request.log);
      return row;
    });

    fastify.post('/admin/users/:id/unban', async (request, reply) => {
      const actor = await guard(request, reply);
      if (!actor) return reply;
      const id = idParam.safeParse((request.params as { id: string }).id);
      if (!id.success) return reply.status(400).send({ error: 'requête invalide', code: 'VALIDATION_ERROR' });
      const [row] = await sql`
        update "user" set banned = false, "banReason" = null where id = ${id.data} returning id, banned`;
      if (!row) return reply.status(404).send({ error: 'compte introuvable', code: 'NOT_FOUND' });
      await audit(sql, actor, { action: 'user.unban', targetType: 'user', targetId: id.data }, request.log);
      return row;
    });

    fastify.post('/admin/teacher-invites', async (request, reply) => {
      const actor = await guard(request, reply);
      if (!actor) return reply;
      const body = inviteBody.safeParse(request.body);
      if (!body.success) return reply.status(400).send({ error: 'expires_in_days (1 à 365) et max_uses (1 à 100) requis', code: 'VALIDATION_ERROR' });
      // Le code en clair n'est renvoyé qu'ici, une seule fois.
      const created = await createInvite(sql, actor.id, body.data.expires_in_days, body.data.max_uses);
      // Jamais le code en clair dans le journal.
      await audit(sql, actor, { action: 'invite.create', targetType: 'invite', targetId: String(created.id), details: { expires_in_days: body.data.expires_in_days, max_uses: body.data.max_uses } }, request.log);
      return reply.status(201).send({ id: created.id, code: created.code, expires_at: created.expires_at, max_uses: created.max_uses });
    });

    fastify.get('/admin/teacher-invites', async (request, reply) => {
      if (!(await guard(request, reply))) return reply;
      return listInvites(sql); // sans code_hash, sans code en clair
    });

    fastify.post('/admin/teacher-invites/:id/revoke', async (request, reply) => {
      const actor = await guard(request, reply);
      if (!actor) return reply;
      const id = idParam.safeParse((request.params as { id: string }).id);
      if (!id.success) return reply.status(400).send({ error: 'requête invalide', code: 'VALIDATION_ERROR' });
      const ok = await revokeInvite(sql, id.data);
      if (!ok) return reply.status(404).send({ error: 'code introuvable ou déjà révoqué', code: 'NOT_FOUND' });
      await audit(sql, actor, { action: 'invite.revoke', targetType: 'invite', targetId: id.data }, request.log);
      return { id: id.data, revoked: true };
    });

    // DROITS — journal des actions sensibles (lecture seule, administrateur).
    fastify.get('/admin/audit', async (request, reply) => {
      if (!(await guard(request, reply))) return reply;
      const rows = await recentAudit(sql, 200);
      return rows.map((r) => ({ id: r.id, actorId: r.actor_id, actor: r.actor_name, action: r.action, targetType: r.target_type, targetId: r.target_id, details: r.details, at: r.created_at }));
    });

  };
}
