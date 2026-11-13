// CAT.2 — tests unitaires du moteur d'exercices côté client : intention, notation (worker simulé),
// carte (réponses cachées avant soumission, Tab), déroulement (verdict, panne KT, tutrice).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { isExerciseRequest } from './intent.js';
import { CodeGrader, empreinte, type WorkerLike } from './grader.js';
import { ExerciseCard, inserer } from './ExerciseCard.js';
import { ExerciseFlow, blocTableau, type FlowApi } from './ExerciseFlow.js';
import { ExerciseApiError } from './api.js';
import type { OfferedExercise, PublicExercise, TutorExerciseContext, Verdict } from './types.js';

// ---------- intention ----------
describe('isExerciseRequest', () => {
  it('reconnaît les demandes d’exercice', () => {
    expect(isExerciseRequest('donne-moi un exercice')).toBe(true);
    expect(isExerciseRequest('Un autre exercice, s’il te plaît')).toBe(true);
    expect(isExerciseRequest('je veux un exercice sur les boucles')).toBe(true);
  });
  it('ne prend pas une simple mention du mot exercice', () => {
    expect(isExerciseRequest("J'ai fait un exercice, il est juste ?")).toBe(false);
    expect(isExerciseRequest('Explique-moi les boucles')).toBe(false);
  });
});

// ---------- notation du code (worker simulé) ----------
function fauxWorker(reponse: (msg: { id: number; entrees: unknown[][] }) => unknown) {
  const w: WorkerLike & { envoyes: unknown[]; termine: boolean } = {
    envoyes: [],
    termine: false,
    onmessage: null,
    onerror: null,
    postMessage(message: unknown) {
      this.envoyes.push(message);
      const m = message as { id: number; entrees: unknown[][] };
      queueMicrotask(() => {
        const r = reponse(m);
        if (r !== undefined) this.onmessage?.({ data: r } as MessageEvent);
      });
    },
    terminate() {
      this.termine = true;
    },
  };
  // Le vrai worker signale « prêt » une fois Pyodide chargé.
  queueMicrotask(() => w.onmessage?.({ data: { type: 'pret' } } as MessageEvent));
  return w;
}

const exCode = (sortiesAttendues: unknown[]): PublicExercise => ({
  id: 'python.test.code',
  type: 'code',
  difficulte: 2,
  enonce: 'Doubler',
  code: 'def double(n):\n    pass',
  choix: null,
  fonction: 'double',
  tests: await_tests(sortiesAttendues),
  indices: 0,
  competences: [{ id: '1', name: 'Entiers' }],
});
function await_tests(attendues: unknown[]) {
  // Empreintes précalculées par le test (même formule que le serveur).
  return attendues.map((v, i) => ({ entrees: [i], attendu_sha256: `EMPREINTE_${i}_${JSON.stringify(v)}` }));
}

describe('CodeGrader (worker simulé)', () => {
  afterEach(() => vi.useRealTimers());

  it('succès : chaque sortie égale à son empreinte est comptée', async () => {
    const canon = ['4', '0'];
    const ex = exCode([4, 0]);
    ex.tests = await Promise.all(canon.map(async (c, i) => ({ entrees: [i], attendu_sha256: await empreinte(ex.id, c) })));
    const w = fauxWorker(() => ({ type: 'result', id: 1, sorties: canon, erreurs: [null, null] }));
    const g = new CodeGrader(() => w, 5000);
    const run = await g.executer(ex, 'def double(n): return n*2');
    expect(run).toEqual({ reussies: 2, total: 2 });
    expect((w.envoyes[0] as { type: string }).type).toBe('run');
  });

  it('échec : une sortie différente n’est pas comptée ; une erreur d’exécution non plus', async () => {
    const ex = exCode([]);
    ex.tests = [
      { entrees: [2], attendu_sha256: await empreinte(ex.id, '4') },
      { entrees: [0], attendu_sha256: await empreinte(ex.id, '0') },
    ];
    const w = fauxWorker(() => ({ type: 'result', id: 1, sorties: ['5', null], erreurs: [null, 'ZeroDivisionError'] }));
    const run = await new CodeGrader(() => w).executer(ex, 'x');
    expect(run).toEqual({ reussies: 0, total: 2 });
  });

  it('délai dépassé : le worker est arrêté et l’exécution compte comme échouée', async () => {
    vi.useFakeTimers();
    const ex = exCode([]);
    ex.tests = [{ entrees: [], attendu_sha256: 'x' }];
    const w = fauxWorker(() => undefined); // jamais de réponse : boucle infinie simulée
    const promesse = new CodeGrader(() => w, 5000).executer(ex, 'while True: pass');
    await vi.advanceTimersByTimeAsync(5000);
    const run = await promesse;
    expect(w.termine).toBe(true);
    expect(run.reussies).toBe(0);
    expect(run.erreur).toContain('délai dépassé');
  });

  it('erreur globale du worker (compilation, chargement) : signalée sans rejet', async () => {
    const ex = exCode([]);
    ex.tests = [{ entrees: [], attendu_sha256: 'x' }];
    const w = fauxWorker(() => ({ type: 'result', id: 1, sorties: null, erreurs: [], erreurGlobale: 'SyntaxError: invalid syntax' }));
    const run = await new CodeGrader(() => w).executer(ex, 'def (');
    expect(run.reussies).toBe(0);
    expect(run.erreur).toContain('SyntaxError');
  });

  it('le chargement de Pyodide (6 s) ne compte pas dans les 5 s de l’exécution', async () => {
    vi.useFakeTimers();
    const ex = exCode([]);
    ex.tests = [{ entrees: [], attendu_sha256: await empreinte(ex.id, '"ok"') }];
    let w: WorkerLike & { onmessage: ((e: MessageEvent) => void) | null };
    const g = new CodeGrader(() => {
      w = {
        onmessage: null,
        onerror: null,
        postMessage(m: unknown) {
          const id = (m as { id: number }).id;
          queueMicrotask(() => w.onmessage?.({ data: { type: 'result', id, sorties: ['"ok"'], erreurs: [null] } } as MessageEvent));
        },
        terminate() {},
      };
      return w;
    }, 5000);
    const promesse = g.executer(ex, 'x');
    await vi.advanceTimersByTimeAsync(6000);
    w!.onmessage?.({ data: { type: 'pret' } } as MessageEvent);
    expect(await promesse).toEqual({ reussies: 1, total: 1 });
  });

  it('précharger démarre le worker une seule fois', () => {
    const fabrique = vi.fn(() => fauxWorker(() => undefined));
    const g = new CodeGrader(fabrique);
    g.precharger();
    g.precharger();
    expect(fabrique).toHaveBeenCalledTimes(1);
  });
});

// ---------- carte ----------
function exQcm(): PublicExercise {
  return {
    id: 'python.test.qcm', type: 'qcm', difficulte: 1, enonce: 'Quel est le type de 3 ?', code: null,
    choix: ['int', 'str', 'float'], fonction: null, tests: null, indices: 1, competences: [{ id: '1', name: 'Entiers' }],
  };
}

describe('ExerciseCard', () => {
  const handlers = () => ({
    indice: vi.fn(async () => ({ texte: 'Regarde le nombre.', total: 1 })),
    valider: vi.fn(async () => {}),
    suivant: vi.fn(),
  });

  it('la bonne réponse n’apparaît jamais dans la carte avant soumission', () => {
    const carte = new ExerciseCard(exQcm(), 'Entiers', 'autre', handlers());
    expect(carte.el.textContent).not.toContain('Bonne réponse');
    expect(carte.el.querySelectorAll('input[type="radio"]').length).toBe(3);
  });

  it('verdict faux : bonne réponse et explication ; juste : pas de bonne réponse', () => {
    const carte = new ExerciseCard(exQcm(), 'Entiers', 'autre', handlers());
    const v: Verdict = { juste: false, bonne: 'int', explication: 'Un nombre entier est un int.', competences: [], lacunes: [{ kc: '1', name: 'Entiers', p: 0.3 }], created: true };
    carte.afficherVerdict(v);
    expect(carte.el.textContent).toContain('Pas tout à fait');
    expect(carte.el.textContent).toContain('Bonne réponse');
    expect(carte.el.textContent).toContain('int');
    expect(carte.el.textContent).toContain('Compétences à renforcer : Entiers');
  });

  it('verdict juste : félicitations, sans bonne réponse ni champs actifs', () => {
    const carte = new ExerciseCard(exQcm(), 'Entiers', 'autre', handlers());
    carte.afficherVerdict({ juste: true, bonne: null, explication: 'Bien.', competences: [], lacunes: [], created: true });
    expect(carte.el.textContent).toContain('Juste !');
    expect(carte.el.textContent).not.toContain('Bonne réponse');
    carte.el.querySelectorAll('input').forEach((i) => expect((i as HTMLInputElement).disabled).toBe(true));
  });

  it('valider sans réponse : pas d’envoi, message demandant une réponse', async () => {
    const h = handlers();
    const carte = new ExerciseCard(exQcm(), 'Entiers', 'autre', h);
    carte.el.querySelector<HTMLButtonElement>('.ex-valider')!.click();
    await Promise.resolve();
    expect(h.valider).not.toHaveBeenCalled();
    expect(carte.el.textContent).toContain('Écrivez une réponse');
  });

  it('valider avec un choix envoie {choix}', async () => {
    const h = handlers();
    const carte = new ExerciseCard(exQcm(), 'Entiers', 'autre', h);
    (carte.el.querySelectorAll('input[type="radio"]')[2] as HTMLInputElement).checked = true;
    carte.el.querySelector<HTMLButtonElement>('.ex-valider')!.click();
    await vi.waitFor(() => expect(h.valider).toHaveBeenCalledWith({ choix: 2 }));
  });

  it('indice : affiché un par un, bouton désactivé à la fin', async () => {
    const h = handlers();
    const carte = new ExerciseCard(exQcm(), 'Entiers', 'autre', h);
    carte.el.querySelector<HTMLButtonElement>('.ex-indice')!.click();
    await vi.waitFor(() => expect(carte.el.textContent).toContain('Indice 1 : Regarde le nombre.'));
    expect(carte.indicesAffiches()).toBe(1);
    expect(carte.el.querySelector<HTMLButtonElement>('.ex-indice')!.disabled).toBe(true);
  });

  it('éditeur de code : la touche Tab insère quatre espaces au curseur, sans quitter la zone', () => {
    const ex: PublicExercise = { ...exQcm(), id: 'python.test.code', type: 'code', choix: null, code: 'def f(n):\n    pass', fonction: 'f', tests: [] };
    const carte = new ExerciseCard(ex, 'Fonctions', 'autre', handlers());
    const zone = carte.editeurCode()!;
    zone.value = 'x';
    zone.selectionStart = zone.selectionEnd = 1;
    const e = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true });
    zone.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(zone.value).toBe('x    ');
  });

  it('inserer : remplace la sélection', () => {
    const zone = document.createElement('textarea');
    zone.value = 'abcdef';
    zone.selectionStart = 2;
    zone.selectionEnd = 4;
    inserer(zone, '--');
    expect(zone.value).toBe('ab--ef');
  });
});

// ---------- déroulement ----------
function offert(ex: PublicExercise): OfferedExercise {
  return { exercise: ex, motif: 'autre', skill: { id: '1', name: 'Entiers' }, p: 0.6 };
}

function flux(over: Partial<FlowApi> = {}, grader?: Partial<CodeGrader>) {
  const ajouts: HTMLElement[] = [];
  const tuteur = vi.fn<(texte: string, c: TutorExerciseContext) => void>();
  const systeme = vi.fn<(t: string) => void>();
  const tableau = vi.fn();
  const api: FlowApi = {
    next: vi.fn(async () => offert(exQcm())),
    hint: vi.fn(async (_id: string, rang: number) => ({ texte: 'x', rang, total: 1 })),
    submit: vi.fn(async (): Promise<Verdict> => ({ juste: true, bonne: null, explication: 'ok', competences: [{ id: '1', name: 'Entiers' }], lacunes: [], created: true })),
    ...over,
  };
  const f = new ExerciseFlow({
    api,
    grader: { executer: vi.fn(async () => ({ reussies: 0, total: 0 })), precharger: vi.fn(), ...grader } as Pick<CodeGrader, 'executer' | 'precharger'>,
    ajouter: (el) => ajouts.push(el),
    tuteur,
    systeme,
    tableau,
    nouvelIdSoumission: () => 'sub-1',
  });
  return { f, api, ajouts, tuteur, systeme, tableau };
}

describe('ExerciseFlow', () => {
  it('proposer : carte dans le fil, tableau 3D, contexte « offered » sans réponse', async () => {
    const { f, ajouts, tableau } = flux();
    const ctx = await f.proposer();
    expect(ajouts).toHaveLength(1);
    expect(ajouts[0].textContent).toContain('Quel est le type de 3 ?');
    expect(tableau).toHaveBeenCalledWith(expect.objectContaining({ title: 'Exercice' }));
    expect(ctx).toEqual({ kind: 'offered', type: 'qcm', enonce: 'Quel est le type de 3 ?', code: null, choix: ['int', 'str', 'float'], competences: ['Entiers'] });
    expect(JSON.stringify(ctx)).not.toMatch(/bonne|reponses|explication/);
  });

  it('aucun exercice disponible : contexte « none » et jamais d’exercice inventé', async () => {
    const { f, ajouts } = flux({ next: vi.fn(async () => null) });
    expect(await f.proposer()).toEqual({ kind: 'none' });
    expect(ajouts).toHaveLength(0);
  });

  it('panne au moment de proposer : message discret, contexte « none »', async () => {
    const { f, systeme } = flux({ next: vi.fn(async () => { throw new Error('réseau'); }) });
    expect(await f.proposer()).toEqual({ kind: 'none' });
    expect(systeme).toHaveBeenCalled();
  });

  it('suivant : propose puis demande à la tutrice de présenter, sans bulle de l’étudiant', async () => {
    const { f, tuteur } = flux();
    await f.suivant();
    expect(tuteur).toHaveBeenCalledWith('Présente cet exercice.', expect.objectContaining({ kind: 'offered' }));
  });

  it('une soumission envoie le verdict à la tutrice, avec la compétence et les lacunes', async () => {
    const { f, api, tuteur, ajouts } = flux({
      submit: vi.fn(async (): Promise<Verdict> => ({ juste: false, bonne: 'int', explication: 'Règle.', competences: [{ id: '1', name: 'Entiers' }], lacunes: [{ kc: '1', name: 'Entiers', p: 0.3 }], created: true })),
    });
    await f.proposer();
    const carte = ajouts[0];
    (carte.querySelectorAll('input[type="radio"]')[1] as HTMLInputElement).checked = true;
    carte.querySelector<HTMLButtonElement>('.ex-valider')!.click();
    await vi.waitFor(() => expect(tuteur).toHaveBeenCalled());
    expect(api.submit).toHaveBeenCalledWith('python.test.qcm', 'sub-1', { choix: 1 });
    expect(tuteur.mock.calls[0][1]).toEqual({
      kind: 'verdict', juste: false, competences: ['Entiers'], explication: 'Règle.', lacunes: ['Entiers (30 %)'],
    });
    expect(carte.textContent).toContain('Pas tout à fait');
  });

  it('panne KT à la soumission : la carte reste active et le même identifiant est réutilisé', async () => {
    let fois = 0;
    const submit = vi.fn(async (_id: string, _sid: string, _r: unknown): Promise<Verdict> => {
      fois += 1;
      if (fois === 1) throw new ExerciseApiError(503, 'KT_UNAVAILABLE', 'service KT indisponible');
      return { juste: true, bonne: null, explication: '', competences: [], lacunes: [], created: true };
    });
    const { f, tuteur, ajouts } = flux({ submit });
    await f.proposer();
    const carte = ajouts[0];
    (carte.querySelectorAll('input[type="radio"]')[0] as HTMLInputElement).checked = true;
    carte.querySelector<HTMLButtonElement>('.ex-valider')!.click();
    await vi.waitFor(() => expect(carte.textContent).toContain('moteur de suivi est indisponible'));
    carte.querySelector<HTMLButtonElement>('.ex-valider')!.click();
    await vi.waitFor(() => expect(tuteur).toHaveBeenCalled());
    expect(submit.mock.calls.map((c) => c[1])).toEqual(['sub-1', 'sub-1']);
  });

  it('exercice de code : le code est noté par le worker puis envoyé avec le compte de réussites', async () => {
    const code: PublicExercise = { ...exQcm(), id: 'python.test.code', type: 'code', choix: null, code: 'def double(n):\n    pass', fonction: 'double', tests: [{ entrees: [2], attendu_sha256: 'h' }, { entrees: [0], attendu_sha256: 'h2' }] };
    const executer = vi.fn(async () => ({ reussies: 2, total: 2 }));
    const precharger = vi.fn();
    const { f, api, ajouts } = flux({ next: vi.fn(async () => offert(code)) }, { executer, precharger });
    await f.proposer();
    expect(precharger).toHaveBeenCalled();
    ajouts[0].querySelector<HTMLButtonElement>('.ex-valider')!.click();
    await vi.waitFor(() => expect(api.submit).toHaveBeenCalled());
    expect(executer).toHaveBeenCalled();
    expect(api.submit).toHaveBeenCalledWith('python.test.code', 'sub-1', { reussies: 2, total: 2 });
  });

  it('blocTableau : titre court, énoncé borné, code limité à six lignes', () => {
    const ex: PublicExercise = { ...exQcm(), enonce: 'x'.repeat(200), type: 'code', code: Array.from({ length: 9 }, (_, i) => `l${i}`).join('\n') };
    const bloc = blocTableau(ex);
    expect(bloc.title).toBe('Exercice');
    expect(bloc.points[0].length).toBeLessThanOrEqual(60);
    expect(bloc.code).toHaveLength(6);
  });
});
