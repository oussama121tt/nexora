// DB.1 — interface de stockage de l'historique KT, avec deux implémentations :
//   - MemoryHistoryStore : l'ancien stockage en mémoire (KtStore), inchangé ;
//   - PostgresHistoryStore (pgHistoryStore.ts) : interactions persistantes dans Neon.
// Les routes /api/kt/* ne connaissent que cette interface. Voir docs/DB.md.
import type { HistoryItem, KtProfile } from './profile.js';
import { DEFAULT_KT_LIMITS, type KtStore } from './store.js';

/** Nombre d'interactions envoyées au service KT en mode Postgres (la réponse courante en fait 200). */
export const DB_HISTORY_WINDOW = 199;

export type KtStoreKind = 'memory' | 'postgres';

/** Même submission_id déjà enregistré par un autre étudiant : 409, sans révéler les données. */
export class SubmissionConflictError extends Error {
  constructor() {
    super('submission_id déjà utilisé');
    this.name = 'SubmissionConflictError';
  }
}

export interface AnswerOutcome {
  /** Historique à analyser (la réponse est incluse si `created`). */
  history: HistoryItem[];
  /** false : ce submission_id avait déjà été enregistré (nouvel essai) : rien n'est ajouté. */
  created: boolean;
}

export interface KtHistoryStore {
  readonly kind: KtStoreKind;
  /**
   * Historique à analyser après une nouvelle réponse (la réponse est incluse si `created`).
   * Postgres : la réponse est enregistrée tout de suite (une seule fois par submissionId).
   * Mémoire : rien n'est enregistré avant `commit`, qui retient le submissionId.
   */
  withAnswer(sid: string, answer: HistoryItem, submissionId: string): Promise<AnswerOutcome>;
  /** Historique à analyser pour une lecture (profil, prédiction). Lecture seule. */
  history(sid: string): Promise<HistoryItem[]>;
  /**
   * Remplace l'exemple chargé : supprime les réponses démo (kt-panel, example) puis enregistre `items`
   * (Postgres) ; renvoie l'historique à analyser. Mémoire : renvoie `items` sans rien enregistrer.
   */
  loadExample(sid: string, items: HistoryItem[]): Promise<HistoryItem[]>;
  /** Supprime les réponses démo de l'étudiant (Postgres) ou la session (mémoire). */
  reset(sid: string): Promise<void>;
  /** Profil calculé à la dernière analyse (sert au prompt du tuteur). Synchrone, sans appel réseau. */
  profile(sid: string): KtProfile | null;
  /**
   * Mémorise le profil calculé avec succès ; en mémoire, enregistre aussi l'historique et,
   * si fourni, le submissionId de la réponse (pour l'idempotence des nouveaux essais).
   */
  commit(sid: string, history: HistoryItem[], profile: KtProfile, submissionId?: string): void;
}

const SEEN_SUBMISSIONS_MAX = 500;

/** Adaptateur : le stockage en mémoire existant, derrière l'interface commune. */
export class MemoryHistoryStore implements KtHistoryStore {
  readonly kind = 'memory' as const;
  /** submission_id déjà commités, par session (bornés). */
  private readonly seen = new Map<string, Set<string>>();

  constructor(private readonly inner: KtStore) {}

  async withAnswer(sid: string, answer: HistoryItem, submissionId: string): Promise<AnswerOutcome> {
    if (this.seen.get(sid)?.has(submissionId)) {
      return { history: this.inner.history(sid), created: false };
    }
    return {
      history: [...this.inner.history(sid), answer].slice(-DEFAULT_KT_LIMITS.maxAnswers),
      created: true,
    };
  }

  async history(sid: string): Promise<HistoryItem[]> {
    return this.inner.history(sid);
  }

  async loadExample(_sid: string, items: HistoryItem[]): Promise<HistoryItem[]> {
    return items.slice(-DEFAULT_KT_LIMITS.maxAnswers);
  }

  async reset(sid: string): Promise<void> {
    this.inner.reset(sid);
    this.seen.delete(sid);
  }

  profile(sid: string): KtProfile | null {
    return this.inner.profile(sid);
  }

  commit(sid: string, history: HistoryItem[], profile: KtProfile, submissionId?: string): void {
    this.inner.commit(sid, history, profile);
    if (submissionId) {
      const set = this.seen.get(sid) ?? new Set<string>();
      set.add(submissionId);
      if (set.size > SEEN_SUBMISSIONS_MAX) set.delete(set.values().next().value as string);
      this.seen.set(sid, set);
    }
  }
}

/**
 * Choix du stockage (variable KT_STORE) :
 *   auto (défaut) : postgres si DATABASE_URL est définie, sinon memory ;
 *   memory : toujours en mémoire ;
 *   postgres : exige DATABASE_URL (erreur explicite au démarrage sinon).
 */
export function chooseKtStore(setting: 'auto' | 'memory' | 'postgres', hasDatabaseUrl: boolean): KtStoreKind {
  if (setting === 'memory') return 'memory';
  if (setting === 'postgres') {
    if (!hasDatabaseUrl) throw new Error('KT_STORE=postgres exige DATABASE_URL (server/.env).');
    return 'postgres';
  }
  return hasDatabaseUrl ? 'postgres' : 'memory';
}
