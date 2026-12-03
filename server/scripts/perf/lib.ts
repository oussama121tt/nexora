// PERF.2 — outils communs des mesures reproductibles (npm run perf:chat, npm run perf:exercices).
// Lance le serveur API sur un port de test, se connecte une fois (cookie réutilisé), mesure, arrête le serveur.
// N'affiche jamais de secret : ni mot de passe, ni cookie, ni adresse de base.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { freemem, totalmem, cpus } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SERVER_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** Origine de confiance du client de test (Better Auth refuse une connexion sans origine connue). */
export const ORIGIN = 'http://localhost:5175';

export function opt(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}
export const flag = (name: string) => process.argv.includes(`--${name}`);

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface ServerHandle { proc: ChildProcess; base: string; logs: string[] }

/**
 * Démarre `src/index.ts` (tsx) avec ces variables. `testDb` : base de test (NEXORA_TEST_SERVER=1) ;
 * sinon base de développement. Attend /health.
 */
export async function startServer(opts: { port: number; testDb: boolean; env?: Record<string, string> }): Promise<ServerHandle> {
  const env: NodeJS.ProcessEnv = { ...process.env, PORT: String(opts.port), NEXORA_TEST_SERVER: opts.testDb ? '1' : '', ...opts.env };
  const proc = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], { cwd: SERVER_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const logs: string[] = [];
  const keep = (b: Buffer) => { for (const l of b.toString().split('\n')) if (l.trim()) logs.push(l); if (logs.length > 4000) logs.splice(0, 1000); };
  proc.stdout!.on('data', keep);
  proc.stderr!.on('data', keep);
  const base = `http://localhost:${opts.port}`;
  const t0 = Date.now();
  while (Date.now() - t0 < 120_000) {
    if (proc.exitCode !== null) throw new Error(`le serveur s'est arrêté au démarrage (code ${proc.exitCode})\n${logs.slice(-20).join('\n')}`);
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) return { proc, base, logs };
    } catch { /* pas encore prêt */ }
    await sleep(200);
  }
  stopServer({ proc, base, logs });
  throw new Error('serveur non prêt après 120 s');
}

export function stopServer(h: ServerHandle): void {
  if (h.proc.exitCode !== null || !h.proc.pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(h.proc.pid), '/T', '/F'], { stdio: 'ignore' });
  else h.proc.kill('SIGTERM');
}

/** Vérifie que le serveur répond encore (une panne silencieuse fausserait la série). */
export async function alive(h: ServerHandle): Promise<boolean> {
  if (h.proc.exitCode !== null) return false;
  try { return (await fetch(`${h.base}/health`)).ok; } catch { return false; }
}

/** Connexion (une seule fois par série : la connexion est limitée à quelques essais par 10 s). */
export async function signIn(base: string, email: string, password: string): Promise<string> {
  const r = await fetch(`${base}/api/auth/sign-in/email`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN }, body: JSON.stringify({ email, password }),
  });
  if (!r.ok) throw new Error(`connexion refusée (${r.status}) pour ${email}`);
  return cookieOf(r);
}

export async function signUp(base: string, email: string, password: string, name: string): Promise<string> {
  const r = await fetch(`${base}/api/auth/sign-up/email`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN }, body: JSON.stringify({ email, password, name }),
  });
  if (!r.ok) throw new Error(`inscription refusée (${r.status}) pour ${email}`);
  return cookieOf(r);
}

function cookieOf(r: Response): string {
  const set = r.headers.getSetCookie();
  if (!set.length) throw new Error('aucun cookie de session reçu');
  return set.map((c) => c.split(';')[0]).join('; ');
}

export async function api<T>(base: string, cookie: string, path: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; body: T; serverTiming: string | null; ms: number }> {
  const t = performance.now();
  const r = await fetch(`${base}/api${path}`, {
    method: init.method ?? 'GET',
    headers: { Cookie: cookie, Origin: ORIGIN, ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const body = (await r.json().catch(() => null)) as T;
  return { status: r.status, body, serverTiming: r.headers.get('server-timing'), ms: performance.now() - t };
}

/** Server-Timing → { étape: ms }. */
export function parseServerTiming(h: string | null): Record<string, number> {
  const out: Record<string, number> = {};
  for (const part of (h ?? '').split(',')) {
    const m = part.trim().match(/^([\w-]+);dur=([\d.]+)/);
    if (m) out[m[1]] = Number(m[2]);
  }
  return out;
}

// ---------- Statistiques ----------

/** Médiane et p95 (rang le plus proche) ; avec moins de 20 valeurs, p95 = maximum : le dire dans le rapport. */
export function stats(values: Array<number | null | undefined>): { n: number; median: number | null; p95: number | null; min: number | null; max: number | null } {
  const v = values.filter((x): x is number => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return { n: 0, median: null, p95: null, min: null, max: null };
  const q = (p: number) => v[Math.min(v.length - 1, Math.max(0, Math.ceil(p * v.length) - 1))];
  const median = v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
  return { n: v.length, median: Math.round(median), p95: Math.round(q(0.95)), min: Math.round(v[0]), max: Math.round(v[v.length - 1]) };
}

// ---------- Machine et Ollama ----------

const OLLAMA = process.env.RAG_EMBED_URL || 'http://localhost:11434';

export async function ollamaPs(): Promise<Array<{ name: string; size_vram: number; size: number; expires_at: string; context_length?: number }>> {
  try {
    const r = await fetch(`${OLLAMA}/api/ps`);
    const b = (await r.json()) as { models?: Array<{ name: string; size_vram: number; size: number; expires_at: string }> };
    return (b.models ?? []).map((m) => ({ name: m.name, size: m.size, size_vram: m.size_vram, expires_at: m.expires_at }));
  } catch {
    return [];
  }
}

/** Décharge les modèles (démarrage « à froid »). */
export async function ollamaUnloadAll(): Promise<void> {
  for (const m of await ollamaPs()) spawnSync('ollama', ['stop', m.name], { stdio: 'ignore' });
  for (let i = 0; i < 50 && (await ollamaPs()).length; i += 1) await sleep(200);
}

export function machine() {
  const c = cpus();
  return { cpu: c[0]?.model.trim(), threads: c.length, // Go = 2^30 octets (comme le Gestionnaire des tâches) ; « libre » = mémoire disponible (cache de veille compris).
    ramGb: Math.round((totalmem() / 2 ** 30) * 10) / 10, freeRamGb: Math.round((freemem() / 2 ** 30) * 10) / 10, node: process.version };
}
