// EX.4 — exécuteur Python isolé : correction, délais, et tentatives d'évasion (fichiers, environnement,
// pont JavaScript, sous-processus, réseau). Lance de vrais processus Pyodide.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { CodeRunner, type CodeTest } from './codeRunner.js';

const runner = new CodeRunner({ timeoutMs: 4000 });
const run = (source: string, tests: CodeTest[] = [{ inputs: [2], output: 4 }], fn = 'f') => runner.run({ source, functionName: fn, tests });

describe('EX.4 : exécuteur Python isolé', () => {
  beforeAll(() => { process.env.NEXORA_SECRET_TEST = 'ne-doit-pas-fuir'; runner.warmUp(); });
  afterAll(() => runner.close());

  it('corrige une fonction juste et une fausse', async () => {
    const ok = await run('def f(x):\n    return x * 2', [{ inputs: [2], output: 4 }, { inputs: [5], output: 10 }]);
    expect(ok).toMatchObject({ defined: true, error: null, timedOut: false });
    expect(ok.tests.map((t) => t.ok)).toEqual([true, true]);
    const ko = await run('def f(x):\n    return x + 2', [{ inputs: [3], output: 6 }]);
    expect(ko.tests[0]).toMatchObject({ ok: false, got: '5' });
  }, 30000);

  it('listes, tuples, None et print', async () => {
    const r = await run('def f(n):\n    print("calcul")\n    return (n, [n], None)', [{ inputs: [1], output: [1, [1], null] }]);
    expect(r.tests[0].ok).toBe(true);
    expect(r.output).toContain('calcul');
  }, 30000);

  it('fonction absente, erreur de syntaxe, exception dans un test', async () => {
    expect((await run('def g(x): return x')).error).toMatch(/n'est pas définie/);
    expect((await run('def f(x) return x')).error).toMatch(/SyntaxError/);
    const r = await run('def f(x):\n    return 1 / 0');
    expect(r.tests[0]).toMatchObject({ ok: false, error: expect.stringMatching(/ZeroDivisionError/) });
  }, 30000);

  it('boucle infinie : processus tué après le délai', async () => {
    const t0 = Date.now();
    const r = await run('def f(x):\n    while True:\n        pass');
    expect(r.timedOut).toBe(true);
    expect(Date.now() - t0).toBeLessThan(8000);
  }, 30000);

  it('pas de pont JavaScript, ni de fichiers du serveur, ni de variables d’environnement', async () => {
    for (const m of ['js', 'pyodide', 'pyodide_js', '_pyodide']) {
      const r = await run(`def f(x):\n    import ${m}\n    return 4`);
      expect(r.tests[0], m).toMatchObject({ ok: false, error: expect.stringMatching(/ImportError|ModuleNotFoundError/) });
    }
    const files = await run('def f(x):\n    return open("/etc/passwd").read()', [{ inputs: [0], output: '' }]);
    expect(files.tests[0].error).toMatch(/FileNotFoundError|PermissionError|OSError/);
    const env = await run('import os\ndef f(x):\n    return repr(dict(os.environ))', [{ inputs: [0], output: '' }]);
    expect(env.tests[0].got ?? '').not.toContain('ne-doit-pas-fuir');
    expect(env.tests[0].got ?? '').not.toContain('DATABASE_URL');
  }, 60000);

  it('pas de sous-processus ni de réseau', async () => {
    const sp = await run('import subprocess\ndef f(x):\n    subprocess.run(["ls"])\n    return 4');
    expect(sp.tests[0]?.ok ?? false).toBe(false);
    const net = await run('import socket\ndef f(x):\n    s = socket.create_connection(("example.com", 80), timeout=1)\n    return 4');
    expect(net.tests[0]?.ok ?? false).toBe(false);
    const sysmods = await run('import sys\ndef f(x):\n    import importlib\n    importlib.import_module("js")\n    return 4');
    expect(sysmods.tests[0].ok).toBe(false);
  }, 60000);

  it('aucune trace d’une soumission à l’autre', async () => {
    await run('import builtins\nbuiltins.TRACE = 1\ndef f(x):\n    return 4');
    const r = await run('import builtins\ndef f(x):\n    return 4 if not hasattr(builtins, "TRACE") else 0');
    expect(r.tests[0].ok).toBe(true);
  }, 30000);

  it('mémoire : une boucle qui alloue sans fin s’arrête en MemoryError (plafond WebAssembly), sans délai dépassé', async () => {
    const r = await run('def f(x):\n    a = []\n    while True:\n        a.append("x" * 10_000_000)');
    expect(r.timedOut).toBe(false);
    expect(r.tests[0]).toMatchObject({ ok: false, error: expect.stringMatching(/MemoryError/) });
    // L'interpréteur suivant fonctionne normalement.
    expect((await run('def f(x):\n    return x * 2')).tests[0].ok).toBe(true);
  }, 60000);

  it('soumissions simultanées : 8 en même temps, chacune corrigée avec SON code', async () => {
    const jobs = Array.from({ length: 8 }, (_, i) => run(`def f(x):\n    return x + ${i}`, [{ inputs: [10], output: 10 + i }]));
    const results = await Promise.all(jobs);
    expect(results.map((r) => r.tests[0]?.ok)).toEqual(Array(8).fill(true));
  }, 120000);

  it('file d’attente pleine : refus immédiat signalé comme indisponible (pas d’attente sans fin)', async () => {
    const small = new CodeRunner({ timeoutMs: 4000, maxConcurrent: 1, maxQueue: 1 });
    try {
      const jobs = Array.from({ length: 4 }, () => small.run({ source: 'def f(x):\n    return x', functionName: 'f', tests: [{ inputs: [1], output: 1 }] }));
      const results = await Promise.all(jobs);
      expect(results.filter((r) => r.unavailable).length).toBeGreaterThanOrEqual(1);
      expect(results.filter((r) => r.tests[0]?.ok).length).toBeGreaterThanOrEqual(2);
    } finally {
      await small.close();
    }
  }, 120000);
});
