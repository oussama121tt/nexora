// NEXORA-KT — lance le service simpleKT (Python, NumPy) sur 127.0.0.1:8765, sans navigateur.
// Emplacement du service : KT_SERVICE_DIR (prioritaire), sinon ml/nexora-kt-simplekt.
// Python : KT_PYTHON, sinon .venv du service, sinon `py -3` (Windows), `python`, `python3`.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const serviceDir = resolve(process.env.KT_SERVICE_DIR || join(here, '..', 'ml', 'nexora-kt-simplekt'));
const port = process.env.KT_PORT || '8765';
const isWin = process.platform === 'win32';

if (!existsSync(join(serviceDir, 'app.py'))) {
  console.error(`Service KT introuvable : ${serviceDir} (définir KT_SERVICE_DIR).`);
  process.exit(1);
}

function candidates() {
  const list = [];
  if (process.env.KT_PYTHON) list.push([process.env.KT_PYTHON]);
  const venv = isWin ? join(serviceDir, '.venv', 'Scripts', 'python.exe') : join(serviceDir, '.venv', 'bin', 'python');
  if (existsSync(venv)) list.push([venv]);
  if (isWin) list.push(['py', '-3']);
  list.push(['python'], ['python3']);
  return list;
}

function works([cmd, ...pre]) {
  const r = spawnSync(cmd, [...pre, '-c', 'import numpy'], { stdio: 'ignore' });
  return r.status === 0;
}

const found = candidates().find(works);
if (!found) {
  console.error('Python avec NumPy introuvable. Installer numpy ou définir KT_PYTHON.');
  process.exit(1);
}

const [cmd, ...pre] = found;
// Un seul thread BLAS : sur machine chargée (rendu 3D), les threads en attente ralentissent les petits calculs.
// Une variable déjà définie par l'utilisateur reste prioritaire.
const threadDefaults = { OPENBLAS_NUM_THREADS: '1', OMP_NUM_THREADS: '1', MKL_NUM_THREADS: '1' };
const child = spawn(cmd, [...pre, 'app.py', '--no-browser', '--port', port], {
  cwd: serviceDir,
  stdio: 'inherit',
  env: { ...threadDefaults, ...process.env },
});
const stop = (sig) => () => child.kill(sig);
process.on('SIGINT', stop('SIGINT'));
process.on('SIGTERM', stop('SIGTERM'));
child.on('exit', (code) => process.exit(code ?? 0));
