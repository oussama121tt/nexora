// NEXORA-KT — client HTTP du service simpleKT (ml/nexora-kt-simplekt, port 8765).
// Chaque appel est borné à 2 s ; tout échec (refus, délai, réponse non OK) lève KtUnavailableError.
import type { HistoryItem, KtSkill } from './profile.js';

export class KtUnavailableError extends Error {
  constructor(message = 'service KT indisponible') {
    super(message);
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
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(`${this.baseUrl}${path}`, { ...init, signal: controller.signal });
      if (!res.ok) throw new KtUnavailableError();
      return (await res.json()) as T;
    } catch {
      throw new KtUnavailableError();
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
    const body: Record<string, unknown> = { history };
    if (candidateKc) body.candidate = { question: '', kcs: [candidateKc] };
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
