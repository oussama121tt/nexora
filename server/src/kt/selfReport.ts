// SEC.1 — réponses auto-déclarées : le client affirme lui-même « juste » ou « faux » (panneau KT ?kt=1,
// POST /api/interactions). Avec la politique « demo » (défaut du serveur), elles sont réservées aux sessions
// de démonstration anonymes : un COMPTE ne peut pas modifier sa maîtrise sans passer par un exercice corrigé
// par le serveur. « all » rétablit le comportement d'avant (tests e2e, mise au point).
import type { IdentityDecision } from '../auth/identity.js';

export type SelfReportPolicy = 'demo' | 'all';

/** true si cette identité peut enregistrer une réponse auto-déclarée. */
export function selfReportAllowed(policy: SelfReportPolicy, decision: Extract<IdentityDecision, { ok: true }>): boolean {
  return policy === 'all' || decision.userId === null;
}

export const SELF_REPORT_DENIED = {
  error: 'Pour un compte, la maîtrise ne change qu’avec des exercices corrigés par le serveur.',
  code: 'SELF_REPORT_DISABLED',
} as const;
