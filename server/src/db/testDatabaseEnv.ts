// SYNC.2 — tests d'intégration sur la base de test uniquement. Avant tout import d'un test d'intégration,
// DATABASE_URL et DATABASE_URL_DIRECT sont remplacées par DATABASE_URL_TEST. Aucune adresse n'est affichée.
// - aucune base configurée (CI) : rien ne change, les tests d'intégration s'ignorent eux-mêmes ;
// - une base de développement configurée mais DATABASE_URL_TEST absente : refus ;
// - DATABASE_URL_TEST désigne la même base que le développement : refus.

export type TestDatabaseEnv = { DATABASE_URL?: string; DATABASE_URL_DIRECT?: string; DATABASE_URL_TEST?: string };

export type TestDatabaseChoice =
  | { kind: 'test' } // variables remplacées par DATABASE_URL_TEST
  | { kind: 'none' } // aucune base : tests d'intégration ignorés
  | { kind: 'refused'; reason: string };

/** Identité d'une base : utilisateur, hôte (sans le suffixe « -pooler » de Neon), port, nom de base. */
function databaseIdentity(url: string): string {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase().replace(/^([^.]+)-pooler\./, '$1.');
    return [decodeURIComponent(u.username), host, u.port || '5432', u.pathname.replace(/^\/+/, '') || 'postgres'].join('|');
  } catch {
    return url.trim();
  }
}

/** true si les deux adresses désignent la même base (même utilisateur, hôte, port et nom), paramètres ignorés. */
export function sameDatabase(a: string, b: string): boolean {
  return databaseIdentity(a) === databaseIdentity(b);
}

const empty = (v: string | undefined): v is undefined => v === undefined || v.trim() === '';

/** Choisit la base des tests d'intégration et, si c'est la base de test, réécrit env en place. */
export function applyTestDatabase(env: TestDatabaseEnv): TestDatabaseChoice {
  const test = env.DATABASE_URL_TEST;
  const devUrls = [env.DATABASE_URL, env.DATABASE_URL_DIRECT].filter((v): v is string => !empty(v));
  if (empty(test)) {
    if (devUrls.length === 0) return { kind: 'none' };
    return {
      kind: 'refused',
      reason: 'Tests d’intégration refusés : DATABASE_URL_TEST est absente (server/.env). Ils ne tournent jamais sur la base de développement.',
    };
  }
  if (devUrls.some((dev) => sameDatabase(dev, test))) {
    return {
      kind: 'refused',
      reason: 'Tests d’intégration refusés : DATABASE_URL_TEST désigne la même base que DATABASE_URL ou DATABASE_URL_DIRECT (base de développement).',
    };
  }
  env.DATABASE_URL = test;
  env.DATABASE_URL_DIRECT = test;
  return { kind: 'test' };
}
