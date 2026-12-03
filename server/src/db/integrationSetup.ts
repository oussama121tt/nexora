// SYNC.2 — premier fichier de mise en place des tests d'intégration (vitest.config.ts, projet « integration »).
// Il s'exécute dans chaque worker AVANT l'import du fichier de test : config.ts, pool.ts et les tests lisent
// ensuite DATABASE_URL, déjà remplacée par DATABASE_URL_TEST (dotenv ne remplace pas une variable déjà définie).
import 'dotenv/config';
import { applyTestDatabase } from './testDatabaseEnv.js';

const choice = applyTestDatabase(process.env);
if (choice.kind === 'refused') {
  throw new Error(choice.reason);
}
