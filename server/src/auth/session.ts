// AUTH.1 — résolution de l'identité d'une requête (session Better Auth, sinon démo, sinon 401).
import type { FastifyReply, FastifyRequest } from 'fastify';
import { hasAnyRole, type Role } from './roles.js';
import { fromNodeHeaders } from 'better-auth/node';
import type { Auth } from './config.js';
import { decideIdentity, type IdentityDecision } from './identity.js';
import { SESSION_HEADER } from '../kt/store.js';

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  role: string | null;
  banned: boolean | null;
}

export interface SessionDeps {
  auth: Auth | null;
  allowAnonymous: boolean;
  /** Crée la ligne students du compte à sa première requête (sans lever d'erreur). */
  linkAccount?: (userId: string) => Promise<void>;
}

/** Utilisateur connecté de la requête, ou null (pas de session, session illisible, Better Auth absent). */
export async function currentUser(auth: Auth | null, request: FastifyRequest): Promise<CurrentUser | null> {
  if (!auth) return null;
  try {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
    if (!session?.user) return null;
    const u = session.user as { id: string; name: string; email: string; role?: string | null; banned?: boolean | null };
    return { id: u.id, name: u.name, email: u.email, role: u.role ?? null, banned: u.banned ?? null };
  } catch {
    return null;
  }
}

/** Identité de la requête selon la règle AUTH.1 (connecté → démo → 401). */
export async function identityOf(deps: SessionDeps, request: FastifyRequest): Promise<IdentityDecision> {
  const user = await currentUser(deps.auth, request);
  const decision = decideIdentity({
    user: user ? { id: user.id, role: user.role, banned: user.banned } : null,
    sessionHeader: request.headers[SESSION_HEADER],
    allowAnonymous: deps.allowAnonymous,
  });
  if (decision.ok && decision.userId && deps.linkAccount) await deps.linkAccount(decision.userId);
  return decision;
}

/**
 * Garde de rôle : 401 sans connexion (ou compte bloqué), 403 si le rôle n'est pas autorisé.
 * Renvoie l'utilisateur, ou null après avoir répondu.
 */
export async function requireUser(
  deps: SessionDeps,
  request: FastifyRequest,
  reply: FastifyReply,
  allowed: readonly Role[],
): Promise<CurrentUser | null> {
  const user = await currentUser(deps.auth, request);
  if (!user || user.banned) {
    void reply.status(401).send({ error: 'connexion requise', code: 'UNAUTHENTICATED' });
    return null;
  }
  if (!hasAnyRole(user.role, allowed)) {
    void reply.status(403).send({ error: 'accès réservé à un autre rôle', code: 'FORBIDDEN' });
    return null;
  }
  return user;
}
