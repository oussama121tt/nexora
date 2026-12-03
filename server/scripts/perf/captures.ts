// PERF.2 (étape 8) — npm run perf:captures : 5 captures 1920×1080 du tuteur dans Edge (carte graphique dédiée),
// client Vite 5175 → API 3100 (base de développement, compte etudiant@nexora.test), dans docs/captures/rapport-final/ :
//   01 page du tuteur (avatar chargé) ; 02 « Je cherche dans tes cours… » juste après l'envoi ; 03 réponse citée avec
//   ses passages ; 04 abstention (question hors des cours) ; 05 page des exercices.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright';
import { DEV_PASSWORD } from '../../../client/e2e/test-credentials.js';
import { SERVER_DIR, opt, sleep, startServer, stopServer } from './lib.js';

const CLIENT_DIR = join(SERVER_DIR, '..', 'client');
const OUT = join(SERVER_DIR, '..', 'docs', 'captures', 'rapport-final');

async function ask(page: Page, q: string): Promise<void> {
  const n0 = await page.locator('#chat-container .message-assistant').count();
  await page.fill('#chat-input', q);
  await page.click('#send-btn');
  // Réponse affichée puis voix terminée (retour à « idle »), 90 s au plus.
  await page.waitForFunction((n) => document.querySelectorAll('#chat-container .message-assistant').length > n, n0, { timeout: 90_000 });
  await page.waitForFunction(() => (document.getElementById('avatar-state')?.textContent ?? '').includes('idle'), null, { timeout: 90_000 }).catch(() => undefined);
  await sleep(800);
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const api = await startServer({ port: 3100, testDb: false, env: { KT_URL: opt('kt-url', 'http://127.0.0.1:8766')! } });
  const viteBin = [join(CLIENT_DIR, 'node_modules', 'vite', 'bin', 'vite.js'), join(SERVER_DIR, '..', 'node_modules', 'vite', 'bin', 'vite.js')].find((p) => existsSync(p));
  if (!viteBin) { stopServer(api); throw new Error('vite introuvable'); }
  const vite = spawn(process.execPath, [viteBin, '--port', '5175', '--strictPort'], { cwd: CLIENT_DIR, env: { ...process.env, NEXORA_API_TARGET: 'http://localhost:3100' }, stdio: 'ignore' });
  const client = 'http://localhost:5175';
  let ready = false;
  for (let i = 0; i < 200 && !ready; i += 1) { try { ready = (await fetch(client)).ok; } catch { /* démarrage */ } if (!ready) await sleep(300); }
  const browser = await chromium.launch({ channel: 'msedge', headless: false, args: ['--window-size=1920,1080', '--force_high_performance_gpu'] });
  try {
    if (!ready) throw new Error('client Vite non prêt sur 5175');
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    const login = await ctx.request.post(`${client}/api/auth/sign-in/email`, { data: { email: 'etudiant@nexora.test', password: DEV_PASSWORD }, headers: { Origin: client } });
    if (!login.ok()) throw new Error(`connexion refusée (${login.status()})`);
    const page = await ctx.newPage();
    await page.goto(`${client}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => { const l = document.getElementById('nx-loader'); return !l || l.classList.contains('done'); }, null, { timeout: 60_000 });
    await page.waitForSelector('#chat-input:not([disabled])', { timeout: 60_000 });
    await sleep(4000);
    await page.screenshot({ path: join(OUT, '01-tuteur-accueil.png') });

    // 02 : état pendant la recherche (capturé dès qu'il apparaît).
    const n0 = await page.locator('#chat-container .message-assistant').count();
    await page.fill('#chat-input', "Qu'est-ce qu'un VLAN ?");
    await page.click('#send-btn');
    await page.waitForSelector('#chat-container .message-status', { timeout: 30_000 });
    await page.screenshot({ path: join(OUT, '02-je-cherche-dans-tes-cours.png') });
    // 03 : réponse citée, passages affichés.
    await page.waitForFunction((n) => document.querySelectorAll('#chat-container .message-assistant').length > n, n0, { timeout: 90_000 });
    await page.waitForFunction(() => (document.getElementById('avatar-state')?.textContent ?? '').includes('idle'), null, { timeout: 90_000 }).catch(() => undefined);
    await sleep(800);
    await page.screenshot({ path: join(OUT, '03-reponse-citee.png') });
    // 04 : question hors des cours → abstention.
    await ask(page, 'Quelle est la capitale de l’Australie ?');
    await page.screenshot({ path: join(OUT, '04-abstention-hors-cours.png') });
    // 05 : exercices.
    await page.goto(`${client}/exercices`, { waitUntil: 'domcontentloaded' });
    await sleep(4000);
    await page.screenshot({ path: join(OUT, '05-exercices.png') });
    console.log(`5 captures écrites dans ${OUT}`);
  } finally {
    await browser.close().catch(() => undefined);
    vite.kill();
    stopServer(api);
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
