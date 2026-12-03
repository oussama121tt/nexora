// NEXORA-KT — instances partagées par les routes et le chat.
// DB.1 : historique en Postgres (KT_STORE=auto|postgres) ou en mémoire (KT_STORE=memory).
import { config } from '../config.js';
import { openDb, type Sql } from '../db/pool.js';
import { KtClient } from './ktClient.js';
import { DbCatalogueSource } from './catalogue.js';
import { KtStore } from './store.js';
import { MemoryHistoryStore, chooseKtStore, type KtHistoryStore, type KtStoreKind } from './historyStore.js';
import { PostgresHistoryStore } from './pgHistoryStore.js';
import { authRateLimitOverride, buildAuth, createAuthPool, type Auth } from '../auth/config.js';
import { allowAnonymousByDefault } from '../auth/identity.js';
import { makeAccountLinker } from '../auth/link.js';
import type { SessionDeps } from '../auth/session.js';

/** Connexion Postgres (paresseuse) ; null si DATABASE_URL n'est pas définie. */
export const db: Sql | null = config.DATABASE_URL ? openDb(config.DATABASE_URL) : null;

export const ktStoreKind: KtStoreKind = chooseKtStore(config.KT_STORE, Boolean(config.DATABASE_URL));

export const ktHistoryStore: KtHistoryStore =
  ktStoreKind === 'postgres' && db
    // SEC.1 : avec KT_SELF_REPORT=demo, un compte n'est évalué que sur ses réponses corrigées par le serveur.
    ? new PostgresHistoryStore(db, config.KT_CATALOG, config.KT_SELF_REPORT === 'demo')
    : new MemoryHistoryStore(new KtStore());

export const ktClient = new KtClient(config.KT_URL, config.KT_TIMEOUT_MS);

// KT.4b/KT.5 — catalogue actif (noms français, cours, parcours) ; null hors base.
export const ktCatalogue = new DbCatalogueSource(db, config.KT_CATALOG);

// AUTH.1 — authentification : Better Auth sur le même Postgres (pool dédié, 3 connexions au plus).
export const authPool = config.DATABASE_URL ? createAuthPool(config.DATABASE_URL) : null;
const rateLimitOverride = authRateLimitOverride(config);
if (rateLimitOverride.ignored) console.warn('AUTH_RATE_LIMIT_MAX ignorée en production : limite de connexion par défaut.');
export const auth: Auth | null =
  authPool && config.BETTER_AUTH_SECRET
    ? buildAuth(authPool, { secret: config.BETTER_AUTH_SECRET, production: config.NODE_ENV === 'production', baseURL: config.BETTER_AUTH_URL, rateLimitMax: rateLimitOverride.max })
    : null;
export const allowAnonymous = allowAnonymousByDefault({ NODE_ENV: config.NODE_ENV, ALLOW_ANONYMOUS_DEMO: config.ALLOW_ANONYMOUS_DEMO });
export const sessionDeps: SessionDeps = { auth, allowAnonymous, linkAccount: db ? makeAccountLinker(db) : undefined };
