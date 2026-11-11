import { defineConfig } from 'vitest/config';

// §2C.25 — les tests serveur ne doivent jamais appeler un fournisseur réel : le .env du
// développeur (lu par dotenv) ne remplace pas ces valeurs, déjà définies dans l'environnement de test.
export default defineConfig({
  test: {
    // SAVE.2b : réveil de la base avant les suites d'intégration (sans effet sans DATABASE_URL).
    globalSetup: ['./src/db/vitestWake.ts'],
    // NET.1 : chaque worker de test applique l'ordre IPv4 d'abord (les workers ne partagent pas ces réglages).
    setupFiles: ['./src/net/ipFamily.ts'],
    env: {
      TTS_PROVIDER: 'mock',
      ELEVENLABS_API_KEY: '',
      OPENAI_API_KEY: '',
    },
  },
});
