// PERF.2 — npm run perf:navigateur [-- --label avant] [--loads 3] [--question "Qu'est-ce qu'un VLAN ?"]
// Page du tuteur dans Edge (Playwright, fenêtre visible, 1920×1080) : client Vite 5175 → API 3100 (base de
// développement, lecture seule : l'index des cours n'existe que là).
//   - chargement : page utilisable (champ de message actif) et avatar affiché (écran de chargement retiré) ;
//   - images par seconde au repos (10 s) et pendant une réponse de la tutrice (de l'envoi à la fin de la parole) ;
//   - tâches de plus de 50 ms pendant la réponse ; latences du client (__latency) : premier texte, première phrase, premier son.
// Résultat : server/rapport-perf-navigateur-<label>.json (+ .md).
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { DEV_PASSWORD } from '../../../client/e2e/test-credentials.js';
import { SERVER_DIR, machine, opt, sleep, startServer, stats, stopServer, type ServerHandle } from './lib.js';

const CLIENT_DIR = join(SERVER_DIR, '..', 'client');

/** Installé avant le code de la page : instants depuis la navigation, images, tâches longues. */
const PROBE = `
(() => {
  const p = window.__perfProbe = { usableMs: null, avatarMs: null, frames: [], longTasks: [] };
  new PerformanceObserver((l) => { for (const e of l.getEntries()) p.longTasks.push({ t: e.startTime, ms: e.duration }); }).observe({ type: 'longtask', buffered: true });
  const tick = (t) => {
    p.frames.push(t);
    if (p.frames.length > 20000) p.frames.splice(0, 5000);
    if (p.usableMs === null) { const i = document.getElementById('chat-input'); if (i && !i.disabled && i.offsetParent !== null) p.usableMs = performance.now(); }
    if (p.avatarMs === null) { const l = document.getElementById('nx-loader'); if (document.readyState !== 'loading' && (!l || l.classList.contains('done'))) p.avatarMs = performance.now(); }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})();`;

function fpsBetween(frames: number[], a: number, b: number) {
  const f = frames.filter((t) => t >= a && t <= b);
  if (f.length < 2) return { fps: null as number | null, p95FrameMs: null as number | null, maxFrameMs: null as number | null };
  const gaps = f.slice(1).map((t, i) => t - f[i]).sort((x, y) => x - y);
  return { fps: Math.round(((f.length - 1) / (f[f.length - 1] - f[0])) * 1000 * 10) / 10, p95FrameMs: Math.round(gaps[Math.ceil(gaps.length * 0.95) - 1] * 10) / 10, maxFrameMs: Math.round(gaps[gaps.length - 1] * 10) / 10 };
}

async function main() {
  const label = opt('label', 'mesure')!;
  const loads = Number(opt('loads', '3'));
  const question = opt('question', "Qu'est-ce qu'un VLAN ?")!;
  const api: ServerHandle = await startServer({ port: 3100, testDb: false, env: { KT_URL: opt('kt-url', 'http://127.0.0.1:8766')! } });
  const vite = spawn(process.execPath, [join(CLIENT_DIR, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', '5175', '--strictPort'], { cwd: CLIENT_DIR, env: { ...process.env, NEXORA_API_TARGET: 'http://localhost:3100' }, stdio: 'ignore' });
  const client = 'http://localhost:5175';
  for (let i = 0; i < 100; i += 1) { try { if ((await fetch(client)).ok) break; } catch { /* démarrage */ } await sleep(300); }
  const browser = await chromium.launch({ channel: 'msedge', headless: false, args: ['--window-size=1920,1080'] });
  const results: any[] = [];
  let gpu: string | null = null;
  let voices: string[] = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    await ctx.addInitScript(PROBE);
    const login = await ctx.request.post(`${client}/api/auth/sign-in/email`, { data: { email: 'etudiant@nexora.test', password: DEV_PASSWORD }, headers: { Origin: client } });
    if (!login.ok()) throw new Error(`connexion refusée (${login.status()})`);
    for (let n = 0; n < loads; n += 1) {
      const page = await ctx.newPage();
      await page.goto(`${client}/`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => (window as any).__perfProbe?.avatarMs !== null && (window as any).__perfProbe?.usableMs !== null, null, { timeout: 60_000 });
      const load = await page.evaluate(() => ({ usableMs: Math.round((window as any).__perfProbe.usableMs), avatarMs: Math.round((window as any).__perfProbe.avatarMs) }));
      gpu ??= await page.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl'); const e = gl?.getExtension('WEBGL_debug_renderer_info'); return e ? String(gl!.getParameter(e.UNMASKED_RENDERER_WEBGL)) : 'masqué'; });
      if (!voices.length) voices = await page.evaluate(() => speechSynthesis.getVoices().filter((v) => v.lang.startsWith('fr')).map((v) => v.name));
      // Repos : 5 s de stabilisation puis 10 s de mesure.
      await sleep(5000);
      const idleA = await page.evaluate(() => performance.now());
      await sleep(10_000);
      const idleB = await page.evaluate(() => performance.now());
      // Réponse : de l'envoi à la fin de la parole (ou 120 s).
      const sendAt = await page.evaluate(() => performance.now());
      await page.fill('#chat-input', question);
      await page.click('#send-btn');
      await page.waitForFunction(() => { const m = (window as any).__latency?.(); return m && (m.totalLatencyMs !== null || (m.firstTokenLatencyMs !== null && !m.isStreaming && m.queueLength === 0)); }, null, { timeout: 120_000, polling: 250 }).catch(() => undefined);
      const endAt = await page.evaluate(() => performance.now());
      const probe = await page.evaluate(() => ({ frames: (window as any).__perfProbe.frames as number[], longTasks: (window as any).__perfProbe.longTasks as Array<{ t: number; ms: number }>, latency: (window as any).__latency?.() }));
      const during = probe.longTasks.filter((t) => t.t >= sendAt && t.t <= endAt);
      results.push({
        load: n + 1, ...load,
        idle: fpsBetween(probe.frames, idleA, idleB),
        answer: { ...fpsBetween(probe.frames, sendAt, endAt), durationMs: Math.round(endAt - sendAt), longTasksOver50: during.length, longestTaskMs: during.length ? Math.round(Math.max(...during.map((t) => t.ms))) : 0, over200: during.filter((t) => t.ms > 200).length },
        latency: probe.latency && { firstToken: probe.latency.firstTokenLatencyMs, firstSentence: probe.latency.firstSentenceLatencyMs, firstSound: probe.latency.firstSoundLatencyMs, total: probe.latency.totalLatencyMs },
        loadLongTasks: probe.longTasks.filter((t) => t.t < load.avatarMs).map((t) => Math.round(t.ms)).sort((a, b) => b - a).slice(0, 5),
      });
      console.log(JSON.stringify(results[results.length - 1]));
      await page.close();
    }
  } finally {
    await browser.close().catch(() => undefined);
    vite.kill();
    stopServer(api);
  }
  const s = (f: (r: any) => number | null) => stats(results.map(f));
  const summary = {
    usable: s((r) => r.usableMs), avatar: s((r) => r.avatarMs), idleFps: s((r) => r.idle.fps), answerFps: s((r) => r.answer.fps),
    answerP95FrameMs: s((r) => r.answer.p95FrameMs), longestTaskDuringAnswer: s((r) => r.answer.longestTaskMs), tasksOver200: s((r) => r.answer.over200),
    firstToken: s((r) => r.latency?.firstToken ?? null), firstSentence: s((r) => r.latency?.firstSentence ?? null), firstSound: s((r) => r.latency?.firstSound ?? null),
  };
  const info = { label, date: new Date().toISOString(), machine: machine(), gpu, voicesFr: voices, viewport: '1920x1080', question, loads };
  const out = join(SERVER_DIR, `rapport-perf-navigateur-${label}`);
  writeFileSync(`${out}.json`, JSON.stringify({ info, summary, results }, null, 2));
  const f = (x: any) => (x.n ? `${x.median} / ${x.max}` : '—');
  const md = [`# perf:navigateur — ${label}`, '', '```', JSON.stringify(info, null, 1), '```', '', 'Médiane / maximum sur les chargements.', '', '| mesure | valeur |', '|---|---|',
    ...Object.entries(summary).map(([k, v]) => `| ${k} | ${f(v)} |`)].join('\n') + '\n';
  writeFileSync(`${out}.md`, md);
  console.log(md);
}

main().catch((e) => { console.error(e); process.exit(1); });
