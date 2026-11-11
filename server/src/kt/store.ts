// NEXORA-KT — historique KT en mémoire, par session (aucune persistance).
// Limites : 500 réponses par session, 200 sessions, expiration 2 h après la dernière activité.
import { buildPromptBlock, type HistoryItem, type KtProfile } from './profile.js';

export const SESSION_HEADER = 'x-nexora-session';
const SESSION_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

export function isValidSessionId(id: unknown): id is string {
  return typeof id === 'string' && SESSION_ID_RE.test(id);
}

export interface KtStoreLimits {
  maxAnswers: number;
  maxSessions: number;
  ttlMs: number;
}

export const DEFAULT_KT_LIMITS: KtStoreLimits = {
  maxAnswers: 500,
  maxSessions: 200,
  ttlMs: 2 * 60 * 60 * 1000,
};

interface Session {
  history: HistoryItem[];
  /** profil calculé à la dernière réponse (sert au prompt : aucun appel réseau au chat) */
  profile: KtProfile | null;
  lastSeen: number;
}

export class KtStore {
  private sessions = new Map<string, Session>();

  constructor(
    private readonly now: () => number = () => Date.now(),
    private readonly limits: KtStoreLimits = DEFAULT_KT_LIMITS,
  ) {}

  get size(): number {
    return this.sessions.size;
  }

  private sweep(): void {
    const cutoff = this.now() - this.limits.ttlMs;
    for (const [id, s] of this.sessions) {
      if (s.lastSeen < cutoff) this.sessions.delete(id);
    }
  }

  /** Session existante (ou null), rafraîchie. */
  private touch(id: string): Session | undefined {
    this.sweep();
    const s = this.sessions.get(id);
    if (s) s.lastSeen = this.now();
    return s;
  }

  private ensure(id: string): Session {
    const existing = this.touch(id);
    if (existing) return existing;
    if (this.sessions.size >= this.limits.maxSessions) {
      let oldestId: string | null = null;
      let oldest = Infinity;
      for (const [sid, s] of this.sessions) {
        if (s.lastSeen < oldest) {
          oldest = s.lastSeen;
          oldestId = sid;
        }
      }
      if (oldestId !== null) this.sessions.delete(oldestId);
    }
    const created: Session = { history: [], profile: null, lastSeen: this.now() };
    this.sessions.set(id, created);
    return created;
  }

  history(id: string): HistoryItem[] {
    return [...(this.touch(id)?.history ?? [])];
  }

  profile(id: string): KtProfile | null {
    return this.touch(id)?.profile ?? null;
  }

  /** Enregistre un historique et son profil calculés avec succès. Garde les dernières réponses. */
  commit(id: string, history: HistoryItem[], profile: KtProfile): void {
    const s = this.ensure(id);
    s.history = history.slice(-this.limits.maxAnswers);
    s.profile = profile;
  }

  reset(id: string): void {
    this.sessions.delete(id);
  }
}

/** Ajoute le bloc de profil au prompt système seulement si la session a des réponses KT. */
export function withKtProfile(base: string, sessionId: unknown, store: { profile(sid: string): KtProfile | null }): string {
  if (!isValidSessionId(sessionId)) return base;
  try {
    const block = buildPromptBlock(store.profile(sessionId));
    return block ? `${base}\n\n${block}` : base;
  } catch {
    return base;
  }
}
