// AUTH.1 — règle d'identité des routes /api/kt/*, /api/interactions et du chat (fonction pure).
//   1) utilisateur connecté (non bloqué) → son étudiant (clé « acct-<id> ») ;
//   2) sinon, si ALLOW_ANONYMOUS_DEMO est vrai → pseudonyme x-nexora-session, comme avant ;
//   3) sinon → 401.
import { isValidSessionId } from '../kt/store.js';
import type { Role } from './roles.js';

export interface AuthUser {
  id: string;
  role: string | null;
  banned: boolean | null;
}

export type IdentityDecision =
  | { ok: true; key: string; userId: string | null; role: Role | null }
  | { ok: false; status: 400 | 401; code: 'SESSION_INVALID' | 'UNAUTHENTICATED'; error: string };

/** Clé d'étudiant pour un compte : jamais de nom ni d'e-mail, seulement l'identifiant du compte. */
export function studentKeyFor(userId: string): string {
  return `acct-${userId}`;
}

export function decideIdentity(input: {
  user: AuthUser | null;
  sessionHeader: unknown;
  allowAnonymous: boolean;
}): IdentityDecision {
  const { user, sessionHeader, allowAnonymous } = input;
  if (user) {
    // Compte bloqué : pas de repli sur le mode démo (sinon le blocage serait contournable).
    if (user.banned) return { ok: false, status: 401, code: 'UNAUTHENTICATED', error: 'compte bloqué' };
    return {
      ok: true,
      key: studentKeyFor(user.id),
      userId: user.id,
      role: (user.role as Role) ?? null,
    };
  }
  if (allowAnonymous) {
    if (isValidSessionId(sessionHeader)) return { ok: true, key: sessionHeader, userId: null, role: null };
    return { ok: false, status: 400, code: 'SESSION_INVALID', error: 'en-tête x-nexora-session invalide' };
  }
  return { ok: false, status: 401, code: 'UNAUTHENTICATED', error: 'connexion requise' };
}

/** Démo autorisée par défaut hors production ; ALLOW_ANONYMOUS_DEMO force la valeur. */
export function allowAnonymousByDefault(env: { NODE_ENV?: string; ALLOW_ANONYMOUS_DEMO?: string }): boolean {
  if (env.ALLOW_ANONYMOUS_DEMO === '1' || env.ALLOW_ANONYMOUS_DEMO === 'true') return true;
  if (env.ALLOW_ANONYMOUS_DEMO === '0' || env.ALLOW_ANONYMOUS_DEMO === 'false') return false;
  return env.NODE_ENV !== 'production';
}
