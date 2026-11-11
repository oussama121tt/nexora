// UI.3 — nettoyage final de la suite e2e (une fois, même en cas d'échec). Voir e2e/cleanup-helper.ts.
import { cleanupTestData } from './cleanup-helper.js';

export default async function globalTeardown(): Promise<void> {
  cleanupTestData();
}
