// SAVE.2b — requête de réveil de la base (Neon se met en veille après ~5 min), avec le même nouvel essai unique.
// Usage : npm run db:wake. Aucune adresse n'est affichée.
import "../net/ipFamily.js"; // NET.1 : réglages réseau avant toute connexion
import { pathToFileURL } from 'node:url';
import { config } from '../config.js';
import { openDb, closeDb } from './pool.js';
import { withOneRetry } from './retry.js';

export async function wakeDatabase(url: string): Promise<boolean> {
  const sql = openDb(url);
  try {
    await withOneRetry(() => sql`select 1`);
    return true;
  } catch (err) {
    console.warn(`Réveil de la base impossible (code ${(err as { code?: string }).code ?? 'inconnu'}).`);
    return false;
  } finally {
    await closeDb(sql);
  }
}

export type WakeTarget = { url: string } | { error: string };

/**
 * Base à réveiller (998ad80, repris en SYNC.2). --test : la base de test (DATABASE_URL_TEST) et SEULEMENT elle ;
 * absente, c'est une erreur, jamais un repli sur la base de développement. Sans --test : la base de développement.
 */
export function wakeTarget(argv: readonly string[], env: { DATABASE_URL?: string; DATABASE_URL_TEST?: string }): WakeTarget {
  if (argv.includes('--test')) {
    return env.DATABASE_URL_TEST ? { url: env.DATABASE_URL_TEST } : { error: 'Base de test absente : définir DATABASE_URL_TEST dans server/.env.' };
  }
  return env.DATABASE_URL ? { url: env.DATABASE_URL } : { error: 'Aucune base configurée.' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const target = wakeTarget(process.argv, config);
  if ('error' in target) {
    console.error(target.error);
    process.exitCode = 1;
  } else {
    void wakeDatabase(target.url).then((ok) => {
      console.log(ok ? 'Base réveillée.' : 'Base non réveillée (voir ci-dessus).');
      process.exitCode = ok ? 0 : 1;
    });
  }
}
