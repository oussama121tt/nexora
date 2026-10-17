import { defineConfig } from 'vitest/config';

// §2C.25 — les tests serveur ne doivent jamais appeler un fournisseur réel : le .env du
// développeur (lu par dotenv) ne remplace pas ces valeurs, déjà définies dans l'environnement de test.
export default defineConfig({
  test: {
    env: {
      TTS_PROVIDER: 'mock',
      ELEVENLABS_API_KEY: '',
      OPENAI_API_KEY: '',
    },
  },
});
