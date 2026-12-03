// EX.4 — exécuteur Python isolé (prototype). Lancé par server/src/learning/codeRunner.ts, UN processus par
// soumission, avec : modèle de permissions de Node (lecture seule de Pyodide et de ce dossier ; pas d'écriture,
// pas de sous-processus, pas de worker, pas de module natif), environnement vide, mémoire JS limitée, délai
// imposé par le parent (le processus est tué). Python tourne dans Pyodide (WebAssembly) avec un système de
// fichiers en mémoire ; le pont vers JavaScript (modules js, pyodide) est retiré avant le code de l'étudiant.
// Protocole : « READY » sur stdout, puis UNE ligne JSON sur stdin {source, function, tests[]} ; réponse JSON.
// Limite connue : Node 22 ne permet pas d'interdire le réseau au niveau du processus (docs/EXERCICES.md).
const [pyodideModule, pyodideDir] = process.argv.slice(2);

// Le modèle de permissions interdit process.binding ; Pyodide n'en lit que les constantes de fichiers.
const fsConstants = (await import('node:fs')).constants;
Object.defineProperty(process, 'binding', { value: (name) => { if (name === 'constants') return { fs: fsConstants }; throw new Error('bloqué'); } });

// Limite de mémoire du code Python : la mémoire de WebAssembly n'est PAS bornée par --max-old-space-size. Pyodide
// l'agrandit depuis JavaScript (Memory.prototype.grow) : au-delà de la limite, l'agrandissement échoue et Python
// lève MemoryError, au lieu de laisser le processus monter vers 4 Go.
const MAX_WASM_BYTES = Number(process.env.NEXORA_PY_MAX_MB || 512) * 1024 * 1024;
const originalGrow = WebAssembly.Memory.prototype.grow;
Object.defineProperty(WebAssembly.Memory.prototype, 'grow', {
  value(pages) {
    if (this.buffer.byteLength + pages * 65536 > MAX_WASM_BYTES) throw new RangeError('limite mémoire atteinte');
    return originalGrow.call(this, pages);
  },
});

const { loadPyodide } = await import(pyodideModule);
let printed = 0;
const output = [];
const MAX_OUTPUT = 2000;
const py = await loadPyodide({
  indexURL: pyodideDir,
  stdout: () => {},
  stderr: () => {},
});
py.setStdout({ batched: (s) => { if (printed < MAX_OUTPUT) { output.push(s.slice(0, MAX_OUTPUT - printed)); printed += s.length; } } });
py.setStderr({ batched: () => {} });

// Après le chargement : plus de réseau ni de signaux depuis ce processus (défense en profondeur).
for (const name of ['fetch', 'WebSocket', 'XMLHttpRequest', 'EventSource']) {
  try { Object.defineProperty(globalThis, name, { value: undefined, configurable: false, writable: false }); } catch { /* déjà absent */ }
}
process.kill = () => { throw new Error('bloqué'); };
process.dlopen = () => { throw new Error('bloqué'); };

// Côté Python : retrait du pont JavaScript et blocage de sa réimportation.
py.runPython(`
import sys
_BLOCKED = ('js', 'pyodide', 'pyodide_js', '_pyodide', 'micropip', 'pyodide_http')
for _m in list(sys.modules):
    if _m.split('.')[0] in _BLOCKED:
        del sys.modules[_m]
class _Blocker:
    def find_spec(self, name, path=None, target=None):
        if name.split('.')[0] in _BLOCKED:
            raise ImportError("module interdit dans les exercices : " + name)
        return None
sys.meta_path[:] = [f for f in sys.meta_path if 'pyodide' not in type(f).__module__ and 'Js' not in type(f).__name__]
sys.meta_path.insert(0, _Blocker())
del _m
`);

const HARNESS = `
import json, sys
_job = json.loads(__job_json)
def _norm(v):
    return json.loads(json.dumps(v, default=lambda o: list(o) if isinstance(o, (tuple, set)) else repr(o)))
_res = {"defined": False, "error": None, "tests": []}
_ns = {"__name__": "__etudiant__"}
try:
    exec(compile(_job["source"], "<votre code>", "exec"), _ns)
    _fn = _ns.get(_job["function"])
    if not callable(_fn):
        _res["error"] = "La fonction " + _job["function"] + " n'est pas définie."
    else:
        _res["defined"] = True
        for _t in _job["tests"]:
            try:
                _got = _fn(*_t["inputs"])
                try:
                    _g = _norm(_got)
                except Exception:
                    _g = repr(_got)
                _res["tests"].append({"ok": _g == _t["output"], "got": repr(_got)[:200]})
            except BaseException as _e:
                _res["tests"].append({"ok": False, "error": type(_e).__name__ + ": " + str(_e)[:200]})
except BaseException as _e:
    _res["error"] = type(_e).__name__ + ": " + str(_e)[:300]
json.dumps(_res)
`;

process.stdout.write('READY\n');
let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  const nl = buffer.indexOf('\n');
  if (nl < 0) return;
  const line = buffer.slice(0, nl);
  process.stdin.pause();
  let result;
  try {
    py.globals.set('__job_json', line);
    result = JSON.parse(py.runPython(HARNESS));
  } catch (e) {
    result = { defined: false, error: 'Exécution impossible : ' + String(e && e.message || e).slice(0, 200), tests: [] };
  }
  result.output = output.join('').slice(0, MAX_OUTPUT);
  process.stdout.write(JSON.stringify(result) + '\n', () => process.exit(0));
});
