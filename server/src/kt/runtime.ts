// NEXORA-KT — instances partagées par les routes et le chat.
// DB.1 : historique en Postgres (KT_STORE=auto|postgres) ou en mémoire (KT_STORE=memory).
import { config } from '../config.js';
import { openDb, type Sql } from '../db/pool.js';
import { KtClient } from './ktClient.js';
import { KtStore } from './store.js';
import { MemoryHistoryStore, chooseKtStore, type KtHistoryStore, type KtStoreKind } from './historyStore.js';
import { PostgresHistoryStore } from './pgHistoryStore.js';

/** Connexion Postgres (paresseuse) ; null si DATABASE_URL n'est pas définie. */
export const db: Sql | null = config.DATABASE_URL ? openDb(config.DATABASE_URL) : null;

export const ktStoreKind: KtStoreKind = chooseKtStore(config.KT_STORE, Boolean(config.DATABASE_URL));

export const ktHistoryStore: KtHistoryStore =
  ktStoreKind === 'postgres' && db ? new PostgresHistoryStore(db) : new MemoryHistoryStore(new KtStore());

export const ktClient = new KtClient(config.KT_URL, config.KT_TIMEOUT_MS);
