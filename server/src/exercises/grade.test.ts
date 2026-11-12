// CAT.2 — correction serveur : qcm, sortie, completer, code (comptes) et empreintes.
import { describe, it, expect } from 'vitest';
import { gradeCode, gradeCompletion, gradeQcm, gradeSortie, normaliserReponse, normaliserSortie, canonique, empreinte } from './grade.js';
import type { BankExercise } from './bank.js';

function ex(over: Partial<BankExercise>): BankExercise {
  return {
    id: 'python.test.001', part: 'test', competences: ['1'], type: 'qcm', difficulte: 1,
    enonce: 'e', code: null, choix: ['a', 'b', 'c'], bonne: 1, reponses: null, fonction: null, tests: null,
    indices: [], explication: 'x', auteur: 'a', ...over,
  };
}

describe('qcm', () => {
  it('juste si l’index est la bonne réponse, faux sinon', () => {
    const e = ex({ bonne: 1 });
    expect(gradeQcm(e, 1)).toBe(true);
    expect(gradeQcm(e, 0)).toBe(false);
    expect(gradeQcm(e, 2.5)).toBe(false);
  });
});

describe('normalisation', () => {
  it('réponse à compléter : espaces réduits aux bords et entre les mots, casse respectée', () => {
    expect(normaliserReponse('  x   =  5 ')).toBe('x = 5');
    expect(normaliserReponse('"Oui"')).not.toBe(normaliserReponse('"oui"'));
  });
  it('sortie : espaces de fin de ligne et lignes vides de fin ignorés', () => {
    expect(normaliserSortie('a  \nb\n\n')).toBe('a\nb');
    expect(normaliserSortie('a\r\nb')).toBe('a\nb');
  });
});

describe('sortie et completer', () => {
  const e = ex({ type: 'sortie', reponses: ['3', '3.0 accepté'] });
  it('sortie : une des réponses acceptées, aux espaces près', () => {
    expect(gradeSortie(e, ' 3\n')).toBe(true);
    expect(gradeSortie(e, '4')).toBe(false);
  });
  it('completer : une réponse acceptée, casse respectée', () => {
    const c = ex({ type: 'completer', reponses: ['"Oui"'] });
    expect(gradeCompletion(c, '"Oui"')).toBe(true);
    expect(gradeCompletion(c, '  "Oui" ')).toBe(true);
    expect(gradeCompletion(c, '"oui"')).toBe(false);
    expect(gradeCompletion(c, '')).toBe(false);
  });
});

describe('code', () => {
  const e = ex({ type: 'code', tests: [{ entrees: [2], sortie: 4 }, { entrees: [0], sortie: 0 }] });
  it('juste seulement si toutes les épreuves sont réussies et que le compte correspond', () => {
    expect(gradeCode(e, 2, 2)).toBe(true);
    expect(gradeCode(e, 1, 2)).toBe(false);
    expect(gradeCode(e, 2, 1)).toBe(false); // compte incohérent : refusé
    expect(gradeCode(e, 0, 0)).toBe(false);
  });
});

describe('empreintes des résultats attendus', () => {
  it('forme canonique stable : clés triées, sans espaces', () => {
    expect(canonique({ b: 1, a: [1, 'x'] })).toBe('{"a":[1,"x"],"b":1}');
    expect(canonique('P')).toBe('"P"');
    expect(canonique(4)).toBe('4');
  });
  it('l’empreinte dépend de l’exercice (salage) et ne contient pas la valeur', () => {
    const h1 = empreinte('python.a.001', canonique('P'));
    const h2 = empreinte('python.a.002', canonique('P'));
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
    expect(h1).not.toBe(h2);
    expect(h1).not.toContain('P');
  });
});
