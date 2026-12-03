// DB.1 — connexion Postgres (Neon). Lecture paresseuse : aucune connexion avant la première requête,
// donc le démarrage du serveur ne dépend pas de la base. Aucune adresse n'est journalisée.
import postgres from 'postgres';
import { resolveDbSsl, warnIfInsecure, withoutSslMode } from './ssl.js';

export type Sql = postgres.Sql;
export type Exec = postgres.Sql | postgres.TransactionSql;

/** Erreur unique exposée aux routes : la base est injoignable ou une requête a échoué. Pas de détail. */
export class DbUnavailableError extends Error {
  constructor() {
    super('base indisponible');
    this.name = 'DbUnavailableError';
  }
}

/** OID de text[] (pour passer des tableaux de compétences sans ambiguïté de type). */
export const TEXT_ARRAY_OID = 1009;
/** RAG.1 — tableau de real (float4[]) : vecteurs d'embedding. */
export const REAL_ARRAY_OID = 1021;

/**
 * PERF.2 — instructions préparées (DB_PREPARE, défaut : activées). Sans elles, postgres.js décrit chaque requête avec
 * paramètres avant de l'exécuter : deux allers-retours vers Neon au lieu d'un (mesuré par perf:rtt : 109 ms contre
 * 60 ms). Le pooler de Neon les prend en charge en mode transaction. DB_PREPARE=0 revient à l'ancien réglage.
 */
export function resolveDbPrepare(envValue: string | undefined = process.env.DB_PREPARE): boolean {
  const v = envValue?.trim().toLowerCase();
  if (!v || v === '1' || v === 'true' || v === 'on') return true;
  if (v === '0' || v === 'false' || v === 'off') return false;
  throw new Error(`DB_PREPARE invalide (« ${envValue} ») : valeurs acceptées 1 ou 0.`);
}

export function openDb(url: string): Sql {
  // PH2.1 : SSL requis par défaut (Neon) ; désactivable pour une base locale (DB_SSL=disable ou sslmode=disable).
  const sslMode = resolveDbSsl(url);
  warnIfInsecure(url, sslMode);
  return postgres(withoutSslMode(url), {
    max: 5, // pool de 5 au plus
    connect_timeout: 15, // secondes : Neon peut sortir de veille (SAVE.2b : 15 s, un nouvel essai, voir retry.ts)
    ssl: sslMode === 'require' ? 'require' : false,
    prepare: resolveDbPrepare(), // PERF.2 : un aller-retour par requête au lieu de deux (DB_PREPARE=0 pour revenir)
    idle_timeout: 30,
    onnotice: () => undefined, // notices « already exists » des migrations : sans bruit
  });
}

/** Ferme proprement le pool (arrêt du serveur). Ne lève jamais. */
export async function closeDb(sql: Sql | null): Promise<void> {
  if (!sql) return;
  try {
    await sql.end({ timeout: 5 });
  } catch {
    // fermeture best-effort
  }
}

const CONNECTION_ERROR_CODES = new Set(['ETIMEDOUT', 'ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'CONNECT_TIMEOUT']);

/** Erreur de connexion à la base (délai, refus, réseau) : à répondre en 503, sans détail. */
export function isDbConnectionError(err: unknown): boolean {
  if (err instanceof DbUnavailableError) return true;
  const e = err as { code?: string; name?: string } | null;
  if (!e) return false;
  return e.name === 'AggregateError' || (typeof e.code === 'string' && CONNECTION_ERROR_CODES.has(e.code));
}
