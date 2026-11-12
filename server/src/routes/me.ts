// AUTH.1 — GET /api/me (rôle, nom, e-mail) et GET /api/me/profile (son profil de maîtrise, lecture seule).
import type { FastifyPluginAsync } from 'fastify';
import { requireUser, type SessionDeps } from '../auth/session.js';
import { ROLES } from '../auth/roles.js';
import { studentKeyFor } from '../auth/identity.js';
import type { KtHistoryStore } from '../kt/historyStore.js';
import type { KtClient } from '../kt/ktClient.js';
import { KtUnavailableError } from '../kt/ktClient.js';
import { profileFor } from '../kt/profileFor.js';
import type { CatalogueSource } from '../kt/catalogue.js';
import { isDbConnectionError } from '../db/pool.js';
import { mapDbErrors } from './dbErrors.js';

export function meRoutes(deps: { session: SessionDeps; store: KtHistoryStore; client: KtClient; catalogue?: CatalogueSource }): FastifyPluginAsync {
  return async (fastify) => {
    mapDbErrors(fastify);
    fastify.get('/me', async (request, reply) => {
      const user = await requireUser(deps.session, request, reply, ROLES);
      if (!user) return reply;
      return { id: user.id, name: user.name, email: user.email, role: user.role };
    });

    fastify.get('/me/profile', async (request, reply) => {
      const user = await requireUser(deps.session, request, reply, ROLES);
      if (!user) return reply;
      try {
        return await profileFor(studentKeyFor(user.id), deps.store, deps.client, deps.catalogue);
      } catch (err) {
        if (err instanceof KtUnavailableError) return reply.status(503).send({ error: 'service KT indisponible', code: 'KT_UNAVAILABLE', reason: err.reason });
        if (isDbConnectionError(err)) return reply.status(503).send({ error: 'base indisponible', code: 'DB_UNAVAILABLE', reason: 'db' });
        throw err;
      }
    });
  };
}
