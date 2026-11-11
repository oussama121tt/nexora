// UI.1b — nettoyage final de la suite e2e : supprime les comptes et réponses « test-auth1- » / « test-db1- ».
// Lancé une fois après tous les tests, même en cas d'échec. Le script lit server/.env lui-même : aucune valeur n'est lue ici.
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export default async function globalTeardown(): Promise<void> {
  const clientDir = dirname(fileURLToPath(import.meta.url));
  const serverDir = resolve(clientDir, '..', '..', 'server');
  const res = spawnSync('node', ['--import', 'tsx', 'src/db/cleanupTestData.ts'], {
    cwd: serverDir,
    env: { ...process.env, NEXORA_TEST_SERVER: '1' },
    stdio: 'inherit',
  });
  if (res.status !== 0) console.warn('Nettoyage des données de test non terminé (voir le message ci-dessus).');
}
