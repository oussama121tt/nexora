// SAVE.2b — réveil de la base avant les suites d'intégration (Vitest globalSetup). Sans base : rien à faire.
import { config } from '../config.js';
import { wakeDatabase } from './wake.js';

export default async function setup(): Promise<void> {
  if (!config.DATABASE_URL) return;
  await wakeDatabase(config.DATABASE_URL);
}
