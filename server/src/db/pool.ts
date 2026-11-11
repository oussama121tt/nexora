// DB.1 — connexion Postgres (Neon). Lecture paresseuse : aucune connexion avant la première requête,
// donc le démarrage du serveur ne dépend pas de la base. Aucune adresse n'est journalisée.
import postgres from 'postgres';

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

export function openDb(url: string): Sql {
  return postgres(url, {
    max: 5, // pool de 5 au plus
    connect_timeout: 5, // secondes : Neon peut sortir de veille
    ssl: 'require',
    prepare: false, // compatible avec le pooler de Neon (mode transaction)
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
