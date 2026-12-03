// PERF.2 — npm run perf:navigateur [-- --label avant] [--loads 3] [--question "Qu'est-ce qu'un VLAN ?"]
// Page du tuteur dans Edge (Playwright, fenêtre visible, 1920×1080) : client Vite 5175 → API 3100 (base de
// développement, lecture seule : l'index des cours n'existe que là).
//   - chargement : page utilisable (champ de message actif) et avatar affiché (écran de chargement retiré) ;
//   - images par seconde au repos (10 s) et pendant une réponse de la tutrice (de l'envoi à la fin de la parole) ;
//   - tâches de plus de 50 ms pendant la réponse ; latences du client (__latency) : premier texte, première phrase, premier son.
// Résultat : server/rapport-perf-navigateur-<label>.json (+ .md).
import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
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
    if (p.usableMs === null) { const m = performance.getEntriesByName('nexora:chat-pret')[0]; if (m) p.usableMs = m.startTime; }
    if (p.avatarMs === null) { const l = document.getElementById('nx-loader'); if (document.readyState !== 'loading' && (!l || l.classList.contains('done'))) p.avatarMs = performance.now(); }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  // Réponse (sans mode debug) : envoi, premier texte de la tutrice affiché, passage à « speaking » (premier son),
  // retour à « idle » après la parole. Mêmes événements que ceux de l'interface.
  p.answer = { sentAt: null, firstTextAt: null, speakingAt: null, idleAt: null };
  const watch = () => {
    const st = document.getElementById('avatar-state');
    const chat = document.getElementById('chat-container');
    if (!st || !chat) return setTimeout(watch, 100);
    new MutationObserver(() => {
      const a = p.answer; if (a.sentAt === null) return;
      const s = st.textContent || '';
      if (s.includes('speaking')) a.speakingAt ??= performance.now();
      else if (s.includes('idle') && a.speakingAt !== null) a.idleAt ??= performance.now();
    }).observe(st, { childList: true, characterData: true, subtree: true });
    new MutationObserver(() => {
      const a = p.answer; if (a.sentAt === null || a.firstTextAt !== null) return;
      const m = chat.querySelectorAll('.message-assistant'); const last = m[m.length - 1];
      if (m.length > a.n0 && last && (last.textContent || '').trim()) a.firstTextAt = performance.now();
    }).observe(chat, { childList: true, characterData: true, subtree: true });
  };
  document.addEventListener('DOMContentLoaded', watch);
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
  const questions = ["Qu'est-ce qu'un VLAN ?", 'À quoi sert le bloc finally en Java ?'];
  const api: ServerHandle = await startServer({ port: 3100, testDb: false, env: { KT_URL: opt('kt-url', 'http://127.0.0.1:8766')! } });
  const viteBin = [join(CLIENT_DIR, 'node_modules', 'vite', 'bin', 'vite.js'), join(SERVER_DIR, '..', 'node_modules', 'vite', 'bin', 'vite.js')].find((p) => existsSync(p));
  if (!viteBin) { stopServer(api); throw new Error('vite introuvable'); }
  const vite = spawn(process.execPath, [viteBin, '--port', '5175', '--strictPort'], { cwd: CLIENT_DIR, env: { ...process.env, NEXORA_API_TARGET: 'http://localhost:3100' }, stdio: 'ignore' });
  const client = 'http://localhost:5175';
  let ready = false;
  for (let i = 0; i < 200 && !ready; i += 1) { try { ready = (await fetch(client)).ok; } catch { /* démarrage */ } if (!ready) await sleep(300); }
  if (!ready) { vite.kill(); stopServer(api); throw new Error('client Vite non prêt sur 5175'); }
  // --gpu-nvidia : Edge sur la carte graphique dédiée (par défaut, Windows lui donne la puce intégrée).
  const browser = await chromium.launch({ channel: 'msedge', headless: false, args: ['--window-size=1920,1080', ...(process.argv.includes('--gpu-nvidia') ? ['--force_high_performance_gpu'] : [])] });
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
      // --params "quality=medium" : paramètres d'adresse de la page (réglage de rendu à comparer).
      await page.goto(`${client}/${opt('params') ? `?${opt('params')}` : ''}`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => (window as any).__perfProbe?.avatarMs !== null && (window as any).__perfProbe?.usableMs !== null, null, { timeout: 60_000 });
      const load = await page.evaluate(() => ({ usableMs: Math.round((window as any).__perfProbe.usableMs), avatarMs: Math.round((window as any).__perfProbe.avatarMs) }));
      gpu ??= await page.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl'); const e = gl?.getExtension('WEBGL_debug_renderer_info'); return e ? String(gl!.getParameter(e.UNMASKED_RENDERER_WEBGL)) : 'masqué'; });
      if (!voices.length) voices = await page.evaluate(() => speechSynthesis.getVoices().filter((v) => v.lang.startsWith('fr')).map((v) => v.name));
      // Repos : 5 s de stabilisation puis 10 s de mesure.
      await sleep(5000);
      const idleA = await page.evaluate(() => performance.now());
      await sleep(10_000);
      const idleB = await page.evaluate(() => performance.now());
      // Réponses : de l'envoi à la fin de la parole (ou 120 s), plusieurs questions par page (la 1re est à part).
      const answers: any[] = [];
      for (const [qi, q] of questions.entries()) {
        const logStart = api.logs.length;
        await page.fill('#chat-input', q);
        const sendAt = await page.evaluate(() => { const a = (window as any).__perfProbe.answer; a.n0 = document.querySelectorAll('#chat-container .message-assistant').length; a.firstTextAt = a.speakingAt = a.idleAt = null; a.sentAt = performance.now(); return a.sentAt as number; });
        await page.click('#send-btn');
        const finished = await page.waitForFunction(() => (window as any).__perfProbe.answer.idleAt !== null, null, { timeout: 120_000, polling: 250 }).then(() => true, () => false);
        const endAt = await page.evaluate(() => performance.now());
        const probe = await page.evaluate(() => ({ frames: (window as any).__perfProbe.frames as number[], longTasks: (window as any).__perfProbe.longTasks as Array<{ t: number; ms: number }>, a: { ...(window as any).__perfProbe.answer }, engine: document.getElementById('tts-engine-label')?.textContent ?? null }));
        const rel = (t: number | null) => (t === null ? null : Math.round(t - sendAt));
        const during = probe.longTasks.filter((t) => t.t >= sendAt && t.t <= endAt);
        // Étapes du serveur pour cette question (journal « chat sse » du serveur API).
        const srvLine = api.logs.slice(logStart).reverse().find((l) => l.includes('"chat sse"') && l.includes('"timing"'));
        let server: Record<string, number> | null = null;
        try { server = srvLine ? JSON.parse(srvLine).timing : null; } catch { server = null; }
        answers.push({
          question: qi + 1, finished, firstText: rel(probe.a.firstTextAt), firstSound: rel(probe.a.speakingAt), endOfSpeech: rel(probe.a.idleAt), engine: probe.engine,
          answerFps: fpsBetween(probe.frames, sendAt, endAt),
          speakingFps: probe.a.speakingAt !== null && probe.a.idleAt !== null ? fpsBetween(probe.frames, probe.a.speakingAt, probe.a.idleAt) : null,
          longTasksOver50: during.length, longestTaskMs: during.length ? Math.round(Math.max(...during.map((t) => t.ms))) : 0, over200: during.filter((t) => t.ms > 200).length,
          server,
        });
      }
      results.push({
        load: n + 1, ...load, dpr: await page.evaluate(() => window.devicePixelRatio),
        idle: fpsBetween((await page.evaluate(() => (window as any).__perfProbe.frames)) as number[], idleA, idleB),
        answers,
        loadLongTasks: ((await page.evaluate(() => (window as any).__perfProbe.longTasks)) as Array<{ t: number; ms: number }>).filter((t) => t.t < load.avatarMs).map((t) => Math.round(t.ms)).sort((a, b) => b - a).slice(0, 5),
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
  const all = results.flatMap((r) => r.answers);
  const sa = (pick: (a: any) => boolean, f: (a: any) => number | null) => stats(all.filter(pick).map(f));
  const first = (a: any) => a.question === 1;
  const later = (a: any) => a.question > 1;
  const summary = {
    usable: s((r) => r.usableMs), avatar: s((r) => r.avatarMs), idleFps: s((r) => r.idle.fps),
    speakingFps: sa(() => true, (a) => a.speakingFps?.fps ?? null), speakingP95FrameMs: sa(() => true, (a) => a.speakingFps?.p95FrameMs ?? null),
    longestTaskDuringAnswer: sa(() => true, (a) => a.longestTaskMs), tasksOver200: sa(() => true, (a) => a.over200),
    firstText_q1: sa(first, (a) => a.firstText), firstSound_q1: sa(first, (a) => a.firstSound),
    firstText_suivantes: sa(later, (a) => a.firstText), firstSound_suivantes: sa(later, (a) => a.firstSound),
    serverFirstText_q1: sa(first, (a) => a.server?.first_text ?? null), serverFirstText_suivantes: sa(later, (a) => a.server?.first_text ?? null),
    endOfSpeech: sa(() => true, (a) => a.endOfSpeech),
  };
  const info = { label, date: new Date().toISOString(), machine: machine(), gpu, voicesFr: voices, engines: [...new Set(all.map((a) => a.engine))], viewport: '1920x1080', questions, loads };
  const out = join(SERVER_DIR, `rapport-perf-navigateur-${label}`);
  writeFileSync(`${out}.json`, JSON.stringify({ info, summary, results }, null, 2));
  const f = (x: any) => (x.n ? `${x.median} / ${x.max}` : '—');
  const md = [`# perf:navigateur — ${label}`, '', '```', JSON.stringify(info, null, 1), '```', '', 'Médiane / maximum sur les chargements.', '', '| mesure | valeur |', '|---|---|',
    ...Object.entries(summary).map(([k, v]) => `| ${k} | ${f(v)} |`)].join('\n') + '\n';
  writeFileSync(`${out}.md`, md);
  console.log(md);
}

main().catch((e) => { console.error(e); process.exit(1); });
