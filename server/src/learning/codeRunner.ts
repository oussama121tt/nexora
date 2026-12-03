// EX.4 — exécution isolée du code Python des étudiants (prototype). UN processus Node par soumission
// (server/runner/py-runner.mjs) : interpréteur neuf à chaque fois, donc aucune trace d'un étudiant à l'autre.
// Un processus « de réserve » est préchargé (Pyodide met 1 à 2 s à démarrer) pour que la correction soit rapide.
// Restrictions : --permission (lecture seule de Pyodide et du dossier runner), environnement vide, mémoire JS
// limitée, délai imposé (processus tué). Voir docs/EXERCICES.md, section « Exercices de programmation ».
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export interface CodeTest { inputs: unknown[]; output: unknown }
export interface CodeTestResult { ok: boolean; got?: string; error?: string }
export interface CodeRunResult {
  defined: boolean;
  error: string | null;
  tests: CodeTestResult[];
  output: string;
  timedOut: boolean;
  /** Panne de l'exécuteur (pas la faute du code de l'étudiant) : la réponse n'est pas enregistrée. */
  unavailable?: boolean;
}

/** Ce dont la correction a besoin (permet un exécuteur factice dans les tests). */
export interface CodeExecutor {
  run(job: { source: string; functionName: string; tests: CodeTest[] }): Promise<CodeRunResult>;
}

export interface CodeRunnerOptions {
  /** Délai d'exécution du code de l'étudiant (ms), chargement non compris. */
  timeoutMs?: number;
  /** Délai maximal de démarrage d'un interpréteur (ms). */
  loadTimeoutMs?: number;
  /** Processus en parallèle au plus. */
  maxConcurrent?: number;
  /** Mémoire maximale du code Python (WebAssembly), en Mo. */
  maxMemoryMb?: number;
  /** Soumissions en attente au plus ; au-delà : refus immédiat (« occupé »), pas de file sans fin. */
  maxQueue?: number;
}

interface Ready { child: ChildProcessWithoutNullStreams; stdout: { buf: string } }

/**
 * Option du modèle de permissions selon la version de Node : « --permission » (22.13+), « --experimental-permission »
 * (20 à 22.12). Sans modèle de permissions (Node < 20), l'exécuteur refuse de démarrer.
 */
export function permissionFlag(version = process.versions.node): string | null {
  const [major, minor] = version.split('.').map(Number);
  if (major > 22 || (major === 22 && minor >= 13)) return '--permission';
  if (major >= 20) return '--experimental-permission';
  return null;
}

const RUNNER = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'runner', 'py-runner.mjs');

export class CodeRunner implements CodeExecutor {
  private readonly pyodideDir: string;
  private readonly timeoutMs: number;
  private readonly loadTimeoutMs: number;
  private readonly maxConcurrent: number;
  private readonly maxMemoryMb: number;
  private readonly maxQueue: number;
  private spare: Promise<Ready> | null = null;
  private running = 0;
  private readonly waiters: Array<() => void> = [];
  private closed = false;

  constructor(opts: CodeRunnerOptions = {}) {
    const require = createRequire(import.meta.url);
    this.pyodideDir = dirname(require.resolve('pyodide/package.json'));
    this.timeoutMs = opts.timeoutMs ?? 4000;
    this.loadTimeoutMs = opts.loadTimeoutMs ?? 20000;
    this.maxConcurrent = opts.maxConcurrent ?? 3;
    this.maxMemoryMb = opts.maxMemoryMb ?? 512;
    this.maxQueue = opts.maxQueue ?? 20;
  }

  /** Démarre un interpréteur et attend « READY ». */
  private start(): Promise<Ready> {
    const flag = permissionFlag();
    if (!flag) return Promise.reject(new Error('Node 20 ou plus requis pour isoler le code des étudiants'));
    const args = [
      flag,
      `--allow-fs-read=${this.pyodideDir}${process.platform === 'win32' ? '\\' : '/'}*`,
      `--allow-fs-read=${RUNNER}`,
      '--max-old-space-size=256',
      RUNNER,
      pathToFileURL(join(this.pyodideDir, 'pyodide.mjs')).href,
      this.pyodideDir + (process.platform === 'win32' ? '\\' : '/'),
    ];
    // Environnement vide : aucune variable du serveur (clés, adresse de base) n'est visible du code étudiant.
    const env: NodeJS.ProcessEnv = { NEXORA_PY_MAX_MB: String(this.maxMemoryMb), ...(process.platform === 'win32' ? { SYSTEMROOT: process.env.SYSTEMROOT } : {}) };
    const child = spawn(process.execPath, args, { env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const stdout = { buf: '' };
    return new Promise<Ready>((resolve, reject) => {
      const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('démarrage trop long')); }, this.loadTimeoutMs);
      const onData = (d: Buffer) => {
        stdout.buf += d.toString('utf8');
        if (stdout.buf.includes('READY\n')) {
          clearTimeout(timer);
          stdout.buf = stdout.buf.slice(stdout.buf.indexOf('READY\n') + 6);
          child.stdout.off('data', onData);
          resolve({ child, stdout });
        }
      };
      child.stdout.on('data', onData);
      child.stderr.on('data', () => undefined);
      child.on('error', (e) => { clearTimeout(timer); reject(e); });
      child.on('exit', () => { clearTimeout(timer); reject(new Error('interpréteur arrêté')); });
    });
  }

  private take(): Promise<Ready> {
    const ready = this.spare ?? this.start();
    this.spare = null;
    // Prépare le suivant tout de suite (erreurs ignorées : un nouveau sera démarré à la demande).
    if (!this.closed) {
      this.spare = this.start();
      this.spare.catch(() => { this.spare = null; });
    }
    return ready;
  }

  private async slot(): Promise<(() => void) | null> {
    if (this.running >= this.maxConcurrent) {
      if (this.waiters.length >= this.maxQueue) return null;
      await new Promise<void>((r) => this.waiters.push(r));
    }
    this.running += 1;
    return () => { this.running -= 1; this.waiters.shift()?.(); };
  }

  /** Exécute une fonction Python contre des tests. Ne lève pas : un problème devient un résultat en erreur. */
  async run(job: { source: string; functionName: string; tests: CodeTest[] }): Promise<CodeRunResult> {
    const release = await this.slot();
    if (!release) return { defined: false, error: 'Trop de corrections en cours : réessayez dans un instant.', tests: [], output: '', timedOut: false, unavailable: true };
    try {
      let ready: Ready;
      try {
        ready = await this.take();
      } catch {
        return { defined: false, error: 'Interpréteur Python indisponible pour le moment.', tests: [], output: '', timedOut: false, unavailable: true };
      }
      const { child, stdout } = ready;
      return await new Promise<CodeRunResult>((resolve) => {
        let done = false;
        const finish = (r: CodeRunResult) => { if (!done) { done = true; clearTimeout(timer); child.kill('SIGKILL'); resolve(r); } };
        const timer = setTimeout(() => finish({ defined: false, error: `Temps dépassé (${this.timeoutMs / 1000} s) : boucle infinie ?`, tests: [], output: '', timedOut: true }), this.timeoutMs);
        child.stdout.on('data', (d: Buffer) => {
          stdout.buf += d.toString('utf8');
          const nl = stdout.buf.indexOf('\n');
          if (nl < 0) return;
          try {
            const r = JSON.parse(stdout.buf.slice(0, nl)) as Omit<CodeRunResult, 'timedOut'>;
            finish({ ...r, timedOut: false });
          } catch {
            finish({ defined: false, error: 'Réponse illisible de l’interpréteur.', tests: [], output: '', timedOut: false, unavailable: true });
          }
        });
        child.on('exit', () => finish({ defined: false, error: 'Le programme a arrêté l’interpréteur.', tests: [], output: '', timedOut: false }));
        child.stdin.write(JSON.stringify({ source: job.source, function: job.functionName, tests: job.tests }) + '\n');
      });
    } finally {
      release();
    }
  }

  /** Préchauffe un interpréteur (appelé au démarrage du serveur). */
  warmUp(): void {
    if (!this.spare && !this.closed) {
      this.spare = this.start();
      this.spare.catch(() => { this.spare = null; });
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    const s = this.spare;
    this.spare = null;
    if (s) await s.then((r) => r.child.kill('SIGKILL')).catch(() => undefined);
  }
}
