// AUTH.1 — montage de Better Auth (/api/auth/*) et inscription avec code professeur (/api/register).
import type { FastifyPluginAsync } from 'fastify';
import { toNodeHandler } from 'better-auth/node';
import { z } from 'zod';
import type { Auth } from '../auth/config.js';
import type { Sql } from '../db/pool.js';
import { claimInvite, releaseInvite } from '../auth/invitesRepo.js';
import { INVITE_MESSAGES } from '../auth/invites.js';
import { isDbConnectionError } from '../db/pool.js';
import { mapDbErrors } from './dbErrors.js';

/** Better Auth lit le corps brut : cette portée ne parse pas le JSON (les autres routes sont inchangées). */
export function authMountPlugin(auth: Auth): FastifyPluginAsync {
  return async (fastify) => {
    fastify.removeAllContentTypeParsers();
    fastify.addContentTypeParser('*', (_request, _payload, done) => done(null));
    const handler = toNodeHandler(auth);
    fastify.all('/auth/*', async (request, reply) => {
      reply.hijack();
      await handler(request.raw, reply.raw);
    });
  };
}

const registerBody = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(128),
  teacherCode: z.string().trim().max(200).optional(),
});

export function registerPlugin(deps: { auth: Auth; sql: Sql }): FastifyPluginAsync {
  const { auth, sql } = deps;
  return async (fastify) => {
    mapDbErrors(fastify);
    fastify.post('/register', async (request, reply) => {
      const parsed = registerBody.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'champs invalides (nom, e-mail, mot de passe de 8 caractères minimum)', code: 'VALIDATION_ERROR' });
      }
      const { name, email, password, teacherCode } = parsed.data;

      // Code professeur : réservé d'abord (atomique). Code invalide → refus, aucun compte créé.
      let claimedId: string | null = null;
      if (teacherCode) {
        const claim = await claimInvite(sql, teacherCode);
        if (!claim.ok) {
          const message = claim.status === 'invalid' ? 'Code professeur invalide.' : INVITE_MESSAGES[claim.status];
          return reply.status(400).send({ error: message, code: 'INVITE_INVALID' });
        }
        claimedId = claim.id;
      }

      let userId: string | null = null;
      try {
        const res = await auth.api.signUpEmail({ body: { email, password, name }, asResponse: true });
        if (!res.ok) {
          if (claimedId) await releaseInvite(sql, claimedId);
          if (res.status === 409 || res.status === 422) {
            return reply.status(409).send({ error: 'Un compte existe déjà avec cet e-mail.', code: 'EMAIL_TAKEN' });
          }
          return reply.status(400).send({ error: 'Inscription refusée : vérifiez les champs.', code: 'REGISTER_FAILED' });
        }
        const body = (await res.json()) as { user: { id: string; name: string; email: string } };
        userId = body.user.id;
        if (claimedId) await sql`update "user" set role = 'teacher' where id = ${userId}`;
        const cookies = res.headers.getSetCookie();
        if (cookies.length > 0) reply.header('set-cookie', cookies);
        return reply.status(201).send({
          user: { id: body.user.id, name: body.user.name, email: body.user.email, role: claimedId ? 'teacher' : 'student' },
        });
      } catch (err) {
        // Compensation : ni compte à moitié créé, ni code consommé. Détail non journalisé.
        if (claimedId) await releaseInvite(sql, claimedId).catch(() => undefined);
        if (userId) await sql`delete from "user" where id = ${userId}`.catch(() => undefined);
        if (isDbConnectionError(err)) return reply.status(503).send({ error: 'base indisponible', code: 'DB_UNAVAILABLE', reason: 'db' });
        return reply.status(500).send({ error: 'inscription impossible, réessayez', code: 'REGISTER_FAILED' });
      }
    });
  };
}
