import { defineConfig, configDefaults } from 'vitest/config';

// §2C.25 — les tests serveur ne doivent jamais appeler un fournisseur réel : le .env du
// développeur (lu par dotenv) ne remplace pas ces valeurs, déjà définies dans l'environnement de test.
//
// NET.1b — deux catégories dans une même commande (npm test) :
// - unit : tests unitaires, délai par défaut (5 s) ;
// - integration : *.integration.test.ts sur base distante (Neon), délai de 30 s pour les tests et les hooks.
const shared = {
  // SAVE.2b : réveil de la base avant les suites d'intégration (sans effet sans DATABASE_URL).
  globalSetup: ['./src/db/vitestWake.ts'],
  env: {
    TTS_PROVIDER: 'mock',
    ELEVENLABS_API_KEY: '',
    OPENAI_API_KEY: '',
  },
};

export default defineConfig({
  test: {
    ...shared,
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          // NET.1 : chaque worker de test applique l'ordre IPv4 d'abord (les workers ne partagent pas ces réglages).
          setupFiles: ['./src/net/ipFamily.ts'],
          exclude: [...configDefaults.exclude, '**/*.integration.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          setupFiles: ['./src/net/ipFamily.ts'],
          include: ['**/*.integration.test.ts'],
          exclude: [...configDefaults.exclude],
          testTimeout: 30000,
          hookTimeout: 30000,
        },
      },
    ],
  },
});
