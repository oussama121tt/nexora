// CAT.2 — appels /api/exercises/* (session dans l'en-tête x-nexora-session).
import { getSessionId, SESSION_HEADER } from '../kt/session.js';
import type { OfferedExercise, Reponse, Verdict } from './types.js';

/** Erreur d'API avec le code du serveur (ex. AUCUN_EXERCICE, KT_UNAVAILABLE). */
export class ExerciseApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
    this.name = 'ExerciseApiError';
  }
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { [SESSION_HEADER]: getSessionId() };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`/api/exercises${path}`, {
    method: 'POST',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  if (!res.ok) throw new ExerciseApiError(res.status, json.code ?? 'ERREUR', json.error ?? `erreur ${res.status}`);
  return json as T;
}

export const exerciseApi = {
  /** Exercice suivant ; null s'il n'y en a aucun dans le parcours. */
  async next(previous: string | null): Promise<OfferedExercise | null> {
    try {
      return await call<OfferedExercise>('/next', { previous });
    } catch (err) {
      if (err instanceof ExerciseApiError && err.code === 'AUCUN_EXERCICE') return null;
      throw err;
    }
  },
  hint: (id: string, rang: number) => call<{ texte: string; rang: number; total: number }>('/hint', { id, rang }),
  submit: (id: string, submissionId: string, reponse: Reponse) =>
    call<Verdict>('/submit', { id, submission_id: submissionId, reponse }),
};
