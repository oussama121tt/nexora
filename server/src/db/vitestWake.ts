// SAVE.2b — réveil de la base avant les suites d'intégration (Vitest globalSetup). Sans base : rien à faire.
// SYNC.2 : seulement la base de test (DATABASE_URL_TEST), jamais celle de développement.
import { config } from '../config.js';
import { wakeDatabase, wakeTarget } from './wake.js';

export default async function setup(): Promise<void> {
  const target = wakeTarget(['--test'], config);
  if ('error' in target) return;
  await wakeDatabase(target.url);
}
