// NEXORA-KT — client HTTP du service simpleKT (ml/nexora-kt-simplekt, port 8765).
// Chaque appel est borné par KT_TIMEOUT_MS (défaut 2 s). Tout échec lève KtUnavailableError avec une raison :
//   'timeout'     : le service a répondu trop tard (délai dépassé) ;
//   'unreachable' : aucune réponse (refus de connexion, service arrêté) ou réponse en erreur.
import type { HistoryItem, KtSkill } from './profile.js';

export type KtFailure = 'timeout' | 'unreachable';

export class KtUnavailableError extends Error {
  constructor(readonly reason: KtFailure = 'unreachable') {
    super('service KT indisponible');
    this.name = 'KtUnavailableError';
  }
}

export interface KtMeta {
  card: unknown;
  skills: KtSkill[];
  examples: Array<{ id: string; label: string; n: number }>;
}

export interface KtExample {
  id: string;
  label: string;
  history: Array<{ question: string; kcs: string[]; correct: number }>;
}

export interface KtStateResult {
  trace: number[];
  mastery: Record<string, number>;
  candidate?: number;
  ms?: number;
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export class KtClient {
  private metaCache: KtMeta | null = null;

  constructor(
    private readonly baseUrl: string,
    private readonly timeoutMs = 2000,
    private readonly fetchImpl: FetchLike = (url, init) => fetch(url, init),
  ) {}

  private async call<T>(path: string, init?: RequestInit): Promise<T> {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);
    try {
      const res = await this.fetchImpl(`${this.baseUrl}${path}`, { ...init, signal: controller.signal });
      if (!res.ok) throw new KtUnavailableError('unreachable');
      return (await res.json()) as T;
    } catch (err) {
      if (err instanceof KtUnavailableError) throw err;
      throw new KtUnavailableError(timedOut ? 'timeout' : 'unreachable');
    } finally {
      clearTimeout(timer);
    }
  }

  async meta(): Promise<KtMeta> {
    if (this.metaCache) return this.metaCache;
    const meta = await this.call<KtMeta>('/api/meta');
    this.metaCache = meta;
    return meta;
  }

  state(history: HistoryItem[], candidateKc?: string): Promise<KtStateResult> {
    return this.stateFor(history, candidateKc ? [candidateKc] : undefined, '');
  }

  /**
   * CAT.2 — maîtrise et prédiction de réussite pour une question portant 1 ou 2 compétences.
   * `question` : identifiant de la question (un identifiant inconnu du modèle reçoit la question neutre).
   */
  stateFor(history: HistoryItem[], candidateKcs?: string[], question = ''): Promise<KtStateResult> {
    // trace:false : seule la maîtrise (et le candidat) est calculée, sans prédiction de chaque réponse.
    const body: Record<string, unknown> = { history, trace: false };
    if (candidateKcs && candidateKcs.length > 0) body.candidate = { question, kcs: candidateKcs };
    return this.call<KtStateResult>('/api/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  example(id: string): Promise<KtExample> {
    return this.call<KtExample>(`/api/example?id=${encodeURIComponent(id)}`);
  }
}
