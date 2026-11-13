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
  // --test : réveille la base de test (DATABASE_URL_TEST) au lieu de la base de développement.
  const useTest = process.argv.includes('--test');
  const url = useTest ? config.DATABASE_URL_TEST : config.DATABASE_URL;
  if (!url) {
    console.error(useTest ? 'Base de test absente : définir DATABASE_URL_TEST dans server/.env.' : 'Aucune base configurée.');
    process.exitCode = 1;
  } else {
    void wakeDatabase(url).then((ok) => {
      console.log(ok ? 'Base réveillée.' : 'Base non réveillée (voir ci-dessus).');
      process.exitCode = ok ? 0 : 1;
    });
  }
}
