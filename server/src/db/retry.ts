// SAVE.2b — nouvel essai unique sur erreur de connexion à Neon (base gratuite mise en veille).
// Jamais sur une erreur SQL (code SQLSTATE) : seulement sur une connexion qui a échoué ou été coupée.
// Ne l'utiliser que pour des lectures et des écritures idempotentes (ex. interactions avec submission_id).
const RETRYABLE_CODES = new Set([
  'ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'ENETUNREACH', 'EPIPE', 'CONNECT_TIMEOUT',
  'CONNECTION_CLOSED', 'CONNECTION_ENDED',
]);

export function isRetryableConnectionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; name?: unknown; errors?: unknown };
  if (typeof e.code === 'string') return RETRYABLE_CODES.has(e.code);
  if (e.name === 'AggregateError' && Array.isArray(e.errors)) return e.errors.some(isRetryableConnectionError);
  return false;
}

export const RETRY_DELAY_MS = 1000;

/** Exécute l'opération ; en cas d'erreur de connexion uniquement, la rejoue une seule fois. */
export async function withOneRetry<T>(op: () => Promise<T>, delayMs: number = RETRY_DELAY_MS): Promise<T> {
  try {
    return await op();
  } catch (err) {
    if (!isRetryableConnectionError(err)) throw err;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    return op();
  }
}
