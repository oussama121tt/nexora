// AUTH.1 — une erreur de connexion à la base, dans les routes de comptes, répond 503 (reason « db »), sans détail.
import type { FastifyInstance } from 'fastify';
import { isDbConnectionError } from '../db/pool.js';

export function mapDbErrors(fastify: FastifyInstance): void {
  fastify.setErrorHandler((error, _request, reply) => {
    if (isDbConnectionError(error)) {
      return reply.status(503).send({ error: 'base indisponible', code: 'DB_UNAVAILABLE', reason: 'db' });
    }
    throw error;
  });
}
