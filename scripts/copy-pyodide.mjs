// CAT.2 — copie les fichiers d'exécution de Pyodide (version exacte du paquet npm) dans client/public/pyodide.
// Servi par le projet, sans CDN. Le dossier client/public/pyodide est généré et ignoré par git.
import { copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const racine = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(racine, 'node_modules', 'pyodide');
const cible = join(racine, 'client', 'public', 'pyodide');
const FICHIERS = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'pyodide-lock.json', 'python_stdlib.zip'];

if (!existsSync(source)) {
  console.error('Pyodide absent de node_modules : lancez npm ci à la racine.');
  process.exit(1);
}
mkdirSync(cible, { recursive: true });
for (const f of FICHIERS) copyFileSync(join(source, f), join(cible, f));
console.log(`Pyodide copié dans client/public/pyodide (${FICHIERS.length} fichiers).`);
