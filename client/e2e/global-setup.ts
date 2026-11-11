// SAVE.2b — réveil de la base de test avant la suite e2e (Neon en veille). Même essai unique que le serveur.
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export default async function globalSetup(): Promise<void> {
  const clientDir = dirname(fileURLToPath(import.meta.url));
  const serverDir = resolve(clientDir, '..', '..', 'server');
  const res = spawnSync('node', ['--import', 'tsx', 'src/db/wake.ts'], {
    cwd: serverDir,
    env: { ...process.env, NEXORA_TEST_SERVER: '1' },
    stdio: 'inherit',
  });
  if (res.status !== 0) console.warn('Réveil de la base non confirmé : les tests de base peuvent échouer.');
}
