import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

// Chemins calculés depuis l'emplacement de ce fichier (client/) : aucun chemin utilisateur en dur.
const clientDir = dirname(fileURLToPath(import.meta.url));
const serverDir = resolve(clientDir, '..', 'server');

// Ports de test dédiés (jamais 5173 ni 3000, réservés au développement) : réglables par variables.
const CLIENT_PORT = process.env.E2E_CLIENT_PORT || '5175';
const API_PORT = process.env.E2E_API_PORT || '3100';
const clientUrl = `http://localhost:${CLIENT_PORT}`;
const apiUrl = `http://localhost:${API_PORT}`;

// Rendu GPU par défaut (ANGLE D3D11 sous Windows, mesuré à ~58 fps). E2E_SWIFTSHADER=1 : rendu logiciel
// (SwiftShader, 0,4–0,5 image/s, à ne garder que pour reproduire un environnement sans GPU).
const swiftshader = process.env.E2E_SWIFTSHADER === '1';
const chromiumArgs = [
  '--autoplay-policy=no-user-gesture-required',
  '--mute-audio',
  // VOIX.1 : micro factice et autorisation automatique (dictée des e2e).
  '--use-fake-device-for-media-stream',
  '--use-fake-ui-for-media-stream',
  '--ignore-gpu-blocklist',
  ...(swiftshader
    ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
    : (process.platform === 'win32' ? ['--use-angle=d3d11'] : []))
];

const webServers = [
  {
    // Client Vite de test : pointe vers l'API de test, pas vers le port 3000 du développement.
    command: `npm run dev -- --port ${CLIENT_PORT} --strictPort`,
    url: clientUrl,
    reuseExistingServer: !process.env.CI,
    timeout: 60000,
    cwd: clientDir,
    env: { ...process.env, NEXORA_API_TARGET: apiUrl } as Record<string, string>,
  },
  {
    // API de test : PORT réglé ici (dotenv ne remplace pas une variable déjà définie),
    // LLM et TTS mock pour que les tests ne dépendent ni du réseau ni des clés de server/.env.
    // KT_STORE=memory : l'historique KT ne dépend pas de Neon (DB.1, docs/DB.md).
    command: 'node --import tsx src/index.ts',
    url: `${apiUrl}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 60000,
    cwd: serverDir,
    // ALLOW_ANONYMOUS_DEMO=1 : la suite sans compte (démo) reste inchangée (AUTH.1, docs/AUTH.md).
    // KT_SELF_REPORT=all : les scénarios du panneau KT avec un compte restent jouables (SEC.1, docs/EXERCICES.md).
    env: { ...process.env, PORT: API_PORT, TTS_PROVIDER: 'mock', LLM_PROVIDER: 'mock', STT_PROVIDER: process.env.E2E_LIVE === '1' ? 'openai-compatible' : 'mock', KT_STORE: 'memory', KT_SELF_REPORT: 'all', ALLOW_ANONYMOUS_DEMO: '1', AUTH_RATE_LIMIT_MAX: '1000', NEXORA_TEST_SERVER: '1' } as Record<string, string>,
  },
];

// Suite B (vidéo + captures WebGL logiciel, lente) : exclue du lancement par défaut.
// Activée seulement avec E2E_LIVE=1 — voir docs/E2E.md.
const liveEnabled = process.env.E2E_LIVE === '1';

export default defineConfig({
  testDir: './e2e',
  // Nettoyage des comptes et réponses créés par les tests (préfixes test-auth1- / test-db1-), même après un échec.
  globalSetup: './e2e/global-setup.ts',
  globalTeardown: './e2e/global-teardown.ts',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: 'line',
  timeout: 120000,
  use: {
    baseURL: clientUrl,
    trace: 'on-first-retry',
  },
  projects: [
    // Suite A: tests déterministes (avatar-rest, chat, browser-voice) — lancement par défaut.
    {
      name: 'suite-a',
      testMatch: ['**/avatar-rest.spec.ts', '**/chat.spec.ts', '**/browser-voice.spec.ts', '**/avatar-switch.spec.ts', '**/auth.spec.ts', '**/auth-pages.spec.ts', '**/ui3.spec.ts', '**/admin-filters.spec.ts', '**/voix-tableau.spec.ts', '**/voix-live.spec.ts', '**/voix-video.spec.ts', '**/kt-parcours.spec.ts', '**/exercices.spec.ts', '**/evaluations.spec.ts'],
      use: {
        ...devices['Desktop Chrome'],
        video: 'off',
        launchOptions: { args: chromiumArgs }
      },
    },
    // Suite B: tests live/vidéo, lancés à la main uniquement (E2E_LIVE=1 --project=suite-b).
    ...(liveEnabled ? [{
      name: 'suite-b',
      testMatch: ['**/avatar-live.spec.ts'],
      use: {
        ...devices['Desktop Chrome'],
        video: 'on' as const,
        launchOptions: { args: chromiumArgs }
      },
    }] : []),
  ],
  webServer: webServers,
});
