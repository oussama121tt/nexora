// CAT.2 — choix de l'exercice suivant : priorité, ordre de l'arbre, cible 0,7, pas de répétition.
import { describe, it, expect } from 'vitest';
import { choisirExercice } from './choose.js';
import { loadBank, type Bank, type BankExercise } from './bank.js';

function ex(id: string, competences: string[]): BankExercise {
  return {
    id, part: 'p', competences, type: 'qcm', difficulte: 1, enonce: 'e', code: null,
    choix: ['a', 'b'], bonne: 0, reponses: null, fonction: null, tests: null, indices: [], explication: '', auteur: '',
  };
}

/** Parcours : A, B, C, D dans l'ordre de l'arbre ; D n'a pas d'exercice. */
function banque(exercices: BankExercise[]): Bank {
  const order = ['A', 'B', 'C', 'D'];
  return { cours: 'Python_programming', order, exercises: exercices, byId: new Map(exercices.map((e) => [e.id, e])), dir: '' };
}

const aucune = async () => null;

describe('choisirExercice', () => {
  const bank = banque([ex('a1', ['A']), ex('a2', ['A']), ex('b1', ['B']), ex('c1', ['C'])]);

  it('une lacune passe avant les non évaluées, dans l’ordre de l’arbre', async () => {
    const c = await choisirExercice({ bank, lacunes: new Set(['C']), nonEvaluees: new Set(['A', 'B']), precedent: null, predire: aucune });
    expect(c?.skill).toBe('C');
    expect(c?.motif).toBe('lacune');
  });

  it('plusieurs lacunes : la première dans l’ordre de l’arbre', async () => {
    const c = await choisirExercice({ bank, lacunes: new Set(['C', 'B']), nonEvaluees: new Set(), precedent: null, predire: aucune });
    expect(c?.skill).toBe('B');
  });

  it('sans lacune : les non évaluées, dans l’ordre de l’arbre', async () => {
    const c = await choisirExercice({ bank, lacunes: new Set(), nonEvaluees: new Set(['C', 'B']), precedent: null, predire: aucune });
    expect(c?.skill).toBe('B');
    expect(c?.motif).toBe('non-evaluee');
  });

  it('une lacune sans exercice (D) n’est jamais choisie : on retombe sur les autres compétences', async () => {
    const c = await choisirExercice({ bank, lacunes: new Set(['D']), nonEvaluees: new Set(), precedent: null, predire: aucune });
    expect(c?.skill).toBe('A');
    expect(c?.motif).toBe('autre');
  });

  it('aucune compétence n’a d’exercice : pas de choix (null)', async () => {
    const vide = banque([]);
    expect(await choisirExercice({ bank: vide, lacunes: new Set(['A']), nonEvaluees: new Set(), precedent: null, predire: aucune })).toBeNull();
  });

  it('l’exercice dont la prédiction est la plus proche de 0,7 est retenu', async () => {
    const predictions: Record<string, number> = { a1: 0.95, a2: 0.68 };
    const c = await choisirExercice({
      bank, lacunes: new Set(['A']), nonEvaluees: new Set(), precedent: null,
      predire: async (e) => predictions[e.id] ?? null,
    });
    expect(c?.exercise.id).toBe('a2');
    expect(c?.p).toBe(0.68);
  });

  it('jamais deux fois le même exercice d’affilée (sauf s’il est le seul)', async () => {
    const c = await choisirExercice({ bank, lacunes: new Set(['A']), nonEvaluees: new Set(), precedent: 'a1', predire: aucune });
    expect(c?.exercise.id).toBe('a2');
    const seul = banque([ex('c1', ['C'])]);
    const d = await choisirExercice({ bank: seul, lacunes: new Set(['C']), nonEvaluees: new Set(), precedent: 'c1', predire: aucune });
    expect(d?.exercise.id).toBe('c1');
  });

  it('sans prédiction (moteur KT indisponible) : le premier exercice de la compétence', async () => {
    const c = await choisirExercice({ bank, lacunes: new Set(['A']), nonEvaluees: new Set(), precedent: null, predire: aucune });
    expect(c?.exercise.id).toBe('a1');
    expect(c?.p).toBeNull();
  });

  it('une question à deux compétences : la prédiction de l’exercice est utilisée pour sa première compétence', async () => {
    const double = banque([ex('ab1', ['A', 'B'])]);
    const c = await choisirExercice({ bank: double, lacunes: new Set(['B']), nonEvaluees: new Set(), precedent: null, predire: async () => 0.5 });
    expect(c?.skill).toBe('B'); // compétence de la lacune prioritaire ; l'exercice porte aussi A
    expect(c?.exercise.id).toBe('ab1');
  });
});

describe('loadBank sur le contenu réel', () => {
  it('charge les exercices validés, et seulement des compétences du parcours', () => {
    const bank = loadBank();
    expect(bank.exercises.length).toBeGreaterThanOrEqual(9);
    const inOrder = new Set(bank.order);
    for (const e of bank.exercises) {
      expect(e.competences.some((c) => inOrder.has(c))).toBe(true);
      expect(e.explication.length).toBeGreaterThan(0);
    }
  });
});
