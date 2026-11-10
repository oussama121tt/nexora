import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

// Chemins calculés depuis l'emplacement de ce fichier (client/) : aucun chemin utilisateur en dur.
const clientDir = dirname(fileURLToPath(import.meta.url));
const serverDir = resolve(clientDir, '..', 'server');

const chromiumArgs = [
  '--autoplay-policy=no-user-gesture-required',
  '--mute-audio',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--ignore-gpu-blocklist'
];

const webServers = [
  {
    command: 'npm run dev',
    url: 'http://localhost:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 60000,
    cwd: clientDir,
  },
  {
    command: 'node --import tsx src/index.ts',
    url: 'http://localhost:3000/api/health',
    reuseExistingServer: !process.env.CI,
    timeout: 60000,
    cwd: serverDir,
  },
];

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: 'line',
  timeout: 120000,
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'on-first-retry',
  },
  projects: [
    // Suite A: Deterministic, commit-blocking tests (avatar-rest, chat, browser-voice)
    {
      name: 'suite-a',
      testMatch: ['**/avatar-rest.spec.ts', '**/chat.spec.ts', '**/browser-voice.spec.ts', '**/avatar-switch.spec.ts'],
      use: {
        ...devices['Desktop Chrome'],
        video: 'off',
        launchOptions: { args: chromiumArgs }
      },
    },
    // Suite B: Live/video tests, run manually with --project=suite-b. Never blocks CI.
    {
      name: 'suite-b',
      testMatch: ['**/avatar-live.spec.ts'],
      use: {
        ...devices['Desktop Chrome'],
        video: 'on',
        launchOptions: { args: chromiumArgs }
      },
    },
  ],
  webServer: webServers,
});