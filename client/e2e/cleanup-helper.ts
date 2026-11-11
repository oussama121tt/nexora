// UI.3 — nettoyage des données de test (comptes test-auth1-, étudiants test-db1-) via le script serveur.
// Le script lit server/.env lui-même : aucune valeur de connexion n'est lue ni affichée ici.
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function cleanupTestData(): boolean {
  const clientDir = dirname(fileURLToPath(import.meta.url));
  const serverDir = resolve(clientDir, '..', '..', 'server');
  const res = spawnSync('node', ['--import', 'tsx', 'src/db/cleanupTestData.ts'], {
    cwd: serverDir,
    env: { ...process.env, NEXORA_TEST_SERVER: '1' },
    stdio: 'inherit',
  });
  if (res.status !== 0) console.warn('Nettoyage des données de test non terminé (voir le message ci-dessus).');
  return res.status === 0;
}
