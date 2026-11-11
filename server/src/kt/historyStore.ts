// DB.1 — interface de stockage de l'historique KT, avec deux implémentations :
//   - MemoryHistoryStore : l'ancien stockage en mémoire (KtStore), inchangé ;
//   - PostgresHistoryStore (pgHistoryStore.ts) : interactions persistantes dans Neon.
// Les routes /api/kt/* ne connaissent que cette interface. Voir docs/DB.md.
import type { HistoryItem, KtProfile } from './profile.js';
import { DEFAULT_KT_LIMITS, type KtStore } from './store.js';

/** Nombre d'interactions envoyées au service KT en mode Postgres (la réponse courante en fait 200). */
export const DB_HISTORY_WINDOW = 199;

export type KtStoreKind = 'memory' | 'postgres';

export interface KtHistoryStore {
  readonly kind: KtStoreKind;
  /**
   * Historique à analyser après une nouvelle réponse (la réponse est incluse).
   * Postgres : la réponse est enregistrée tout de suite. Mémoire : rien n'est enregistré avant `commit`.
   */
  withAnswer(sid: string, answer: HistoryItem): Promise<HistoryItem[]>;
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
  /** Mémorise le profil calculé avec succès ; en mémoire, enregistre aussi l'historique. */
  commit(sid: string, history: HistoryItem[], profile: KtProfile): void;
}

/** Adaptateur : le stockage en mémoire existant, derrière l'interface commune. */
export class MemoryHistoryStore implements KtHistoryStore {
  readonly kind = 'memory' as const;

  constructor(private readonly inner: KtStore) {}

  async withAnswer(sid: string, answer: HistoryItem): Promise<HistoryItem[]> {
    return [...this.inner.history(sid), answer].slice(-DEFAULT_KT_LIMITS.maxAnswers);
  }

  async history(sid: string): Promise<HistoryItem[]> {
    return this.inner.history(sid);
  }

  async loadExample(_sid: string, items: HistoryItem[]): Promise<HistoryItem[]> {
    return items.slice(-DEFAULT_KT_LIMITS.maxAnswers);
  }

  async reset(sid: string): Promise<void> {
    this.inner.reset(sid);
  }

  profile(sid: string): KtProfile | null {
    return this.inner.profile(sid);
  }

  commit(sid: string, history: HistoryItem[], profile: KtProfile): void {
    this.inner.commit(sid, history, profile);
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
