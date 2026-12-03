// PH2.1 — chiffrement de la connexion Postgres : Neon (SSL obligatoire, défaut) ou base locale de démonstration.
// Règle, dans l'ordre :
//   1. DB_SSL=require | disable : valeur explicite, prioritaire ;
//   2. sinon, sslmode=disable dans l'URL : pas de SSL (convention PostgreSQL standard) ;
//   3. sinon : SSL requis, comme avant (Neon).
// Aucune URL n'est journalisée : seul le nom d'hôte sert à décider de l'avertissement.

export type DbSslMode = 'require' | 'disable';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export class DbSslConfigError extends Error {
  constructor(value: string) {
    super(`DB_SSL invalide (« ${value} ») : valeurs acceptées require ou disable.`);
    this.name = 'DbSslConfigError';
  }
}

/** Mode SSL pour une URL de connexion. Lève DbSslConfigError si DB_SSL a une valeur inconnue. */
export function resolveDbSsl(url: string, envValue: string | undefined = process.env.DB_SSL): DbSslMode {
  const explicit = envValue?.trim().toLowerCase();
  if (explicit) {
    if (explicit === 'require' || explicit === 'disable') return explicit;
    throw new DbSslConfigError(envValue!);
  }
  try {
    if (new URL(url).searchParams.get('sslmode') === 'disable') return 'disable';
  } catch {
    // URL illisible : on garde le défaut sûr (SSL requis) ; le pilote signalera l'erreur de connexion.
  }
  return 'require';
}

/** true si l'URL vise la machine locale (pas d'avertissement pour une base de démonstration locale). */
export function isLocalHost(url: string): boolean {
  try {
    return LOCAL_HOSTS.has(new URL(url).hostname);
  } catch {
    return false;
  }
}

let warned = false;
/** Avertit une seule fois (sans URL) quand le SSL est désactivé vers une machine distante. */
export function warnIfInsecure(url: string, mode: DbSslMode): void {
  if (mode !== 'disable' || warned || isLocalHost(url)) return;
  warned = true;
  console.warn('Base de données : SSL désactivé vers un hôte distant (DB_SSL=disable). À réserver à un réseau de confiance.');
}

/** URL sans le paramètre sslmode : le mode est porté par l'option ssl du pilote (évite un double réglage). */
export function withoutSslMode(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.searchParams.delete('sslmode');
    return parsed.toString();
  } catch {
    return url;
  }
}
