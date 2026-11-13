// CAT.2 (B3) — worker isolé qui exécute le code de l'étudiant avec Pyodide.
// Pas d'accès au DOM ; réseau et pont JavaScript (js, pyodide.http) bloqués avant l'exécution.
// Le worker ne renvoie que les sorties normalisées (forme canonique JSON) : la comparaison avec les
// empreintes attendues se fait dans le thread principal (grader.ts). Arrêté par le thread principal au délai.

/** Modules interdits à l'exécution de l'étudiant (import refusé). */
const MODULES_BLOQUES = ['js', 'pyodide', 'pyodide_js', 'pyodide.http', 'micropip', 'socket', 'ssl', 'urllib', 'http', 'subprocess', 'ctypes', 'multiprocessing'];

const PRELUDE = `
import sys, json as _nx_json
for _nx_m in ${JSON.stringify(MODULES_BLOQUES)}:
    sys.modules[_nx_m] = None
def _nx_run(code_src, fonction, tests_json):
    ns = {"__name__": "__exercice__"}
    exec(compile(code_src, "<exercice>", "exec"), ns)
    f = ns[fonction]
    sorties = []
    erreurs = []
    for args in _nx_json.loads(tests_json):
        try:
            v = f(*args)
            sorties.append(_nx_json.dumps(v, separators=(",", ":"), sort_keys=True, ensure_ascii=False))
            erreurs.append(None)
        except Exception as e:
            sorties.append(None)
            erreurs.append(type(e).__name__)
    return _nx_json.dumps({"sorties": sorties, "erreurs": erreurs}, ensure_ascii=False)
`;

interface RunMessage {
  type: 'run';
  id: number;
  code: string;
  fonction: string;
  entrees: unknown[][];
}

type PyodideLike = {
  runPython(code: string): unknown;
  globals: { get(name: string): (...args: unknown[]) => unknown };
};

let pyodidePromise: Promise<PyodideLike> | null = null;

function charger(): Promise<PyodideLike> {
  if (!pyodidePromise) {
    pyodidePromise = (async () => {
      // Fichiers servis par le projet (scripts/copy-pyodide.mjs), sans CDN.
      const chemin = '/pyodide/pyodide.mjs';
      const mod = (await import(/* @vite-ignore */ chemin)) as {
        loadPyodide: (opts: { indexURL: string }) => Promise<PyodideLike>;
      };
      const py = await mod.loadPyodide({ indexURL: '/pyodide/' });
      py.runPython(PRELUDE);
      return py;
    })();
  }
  return pyodidePromise;
}

// Signal « prêt » dès que Pyodide est chargé : le délai de 5 s du thread principal ne commence qu'à ce moment,
// pour que le chargement (plusieurs secondes à froid) ne compte pas comme une exécution trop longue.
void charger().then(
  () => (self as unknown as { postMessage(m: unknown): void }).postMessage({ type: 'pret' }),
  () => (self as unknown as { postMessage(m: unknown): void }).postMessage({ type: 'pret-echec' }),
);

self.onmessage = async (event: MessageEvent<RunMessage>) => {
  const msg = event.data;
  if (msg?.type !== 'run') return;
  try {
    const py = await charger();
    const run = py.globals.get('_nx_run');
    const brut = run(msg.code, msg.fonction, JSON.stringify(msg.entrees)) as string;
    const resultat = JSON.parse(String(brut)) as { sorties: Array<string | null>; erreurs: Array<string | null> };
    self.postMessage({ type: 'result', id: msg.id, sorties: resultat.sorties, erreurs: resultat.erreurs });
  } catch (err) {
    // Erreur de compilation ou de chargement : signalée sans détail de l'environnement.
    const message = err instanceof Error ? err.message.split('\n').slice(-1)[0].slice(0, 300) : 'erreur';
    self.postMessage({ type: 'result', id: msg.id, sorties: null, erreurs: [], erreurGlobale: message });
  }
};
