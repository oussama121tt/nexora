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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!config.DATABASE_URL) {
    console.error('Aucune base configurée.');
    process.exitCode = 1;
  } else {
    void wakeDatabase(config.DATABASE_URL).then((ok) => {
      console.log(ok ? 'Base réveillée.' : 'Base non réveillée (voir ci-dessus).');
      process.exitCode = ok ? 0 : 1;
    });
  }
}
