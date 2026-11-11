// NEXORA-KT — appels /api/kt/* (session dans l'en-tête x-nexora-session).
import { getSessionId, SESSION_HEADER } from './session.js';

export interface KtSkill {
  id: string;
  name: string;
  answers: number;
  questions: number;
  success: number;
}
export interface KtExample {
  id: string;
  label: string;
  n: number;
}
export interface SkillView {
  kc: string;
  name: string;
  p: number;
  n: number;
  ok: number;
}
export interface GapView {
  kc: string;
  name: string;
  p: number;
}
export interface KtProfile {
  worked: SkillView[];
  gaps: GapView[];
  strengths: GapView[];
}
export interface AnswerResult {
  worked: SkillView[];
  gaps: GapView[];
  candidate: { kc: string; name: string; p: number | null };
}
export interface SkillsResult {
  skills: KtSkill[];
  examples: KtExample[];
}

/** Service KT indisponible (503). reason : 'timeout' (trop lent) ou 'unreachable' (arrêté). */
export class KtUnavailableError extends Error {
  constructor(readonly reason: 'timeout' | 'unreachable' = 'unreachable') {
    super('service KT indisponible');
    this.name = 'KtUnavailableError';
  }
}

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { [SESSION_HEADER]: getSessionId() };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`/api/kt${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: string; reason?: string };
  if (res.status === 503) {
    throw new KtUnavailableError(json.reason === 'timeout' ? 'timeout' : 'unreachable');
  }
  if (!res.ok) throw new Error(json.error || `erreur ${res.status}`);
  return json as T;
}

export const ktApi = {
  skills: () => call<SkillsResult>('GET', '/skills'),
  profile: () => call<KtProfile>('GET', '/profile'),
  answer: (kc: string, correct: boolean, submissionId?: string) =>
    call<AnswerResult>('POST', '/answer', submissionId ? { kc, correct, submission_id: submissionId } : { kc, correct }),
  predict: (kc: string) => call<{ kc: string; name: string; p: number | null }>('POST', '/predict', { kc }),
  loadExample: (id: string) => call<KtProfile>('POST', '/load-example', { id }),
  reset: () => call<KtProfile>('POST', '/reset'),
};
