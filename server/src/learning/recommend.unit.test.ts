// REC.1 — recommandation explicable.
import { describe, it, expect } from 'vitest';
import { competencyNeed, recommend, targetDifficulty } from './recommend.js';

const comps = [
  { id: 'a', name: 'Boucles', kt: true, mastery: 0.2, answered: 3, correct: 1 },
  { id: 'b', name: 'Chaînes', kt: true, mastery: 0.9, answered: 5, correct: 5 },
  { id: 'c', name: 'Tableaux', kt: false, mastery: null, answered: 4, correct: 1 },
  { id: 'd', name: 'Nouveau', kt: false, mastery: null, answered: 0, correct: 0 },
];
const ex = (id: string, competencyIds: string[], difficulty = 1, status: 'todo' | 'success' | 'retry' = 'todo', attempts = 0) =>
  ({ id, statement: `Exercice ${id}`, difficulty, competencyIds, status, attempts });

describe('REC.1 — recommandation', () => {
  it('besoin : maîtrise simpleKT, sinon réussite observée, sinon inconnu', () => {
    expect(competencyNeed(comps[0]).need).toBeCloseTo(0.8);
    expect(competencyNeed(comps[2])).toMatchObject({ need: 0.75, level: 0.25 });
    expect(competencyNeed(comps[3])).toMatchObject({ need: 0.5, level: null });
    expect([targetDifficulty(null), targetDifficulty(0.3), targetDifficulty(0.5), targetDifficulty(0.9)]).toEqual([1, 1, 2, 3]);
  });
  it('priorité aux compétences faibles, difficulté adaptée ; exercices réussis exclus', () => {
    const r = recommend([ex('1', ['b'], 3), ex('2', ['a'], 1), ex('3', ['a'], 3), ex('4', ['a'], 1, 'success')], comps, 5);
    // « 3 » vise la bonne compétence mais est trop difficile (adéquation 0) : il passe après « 1 ».
    expect(r.map((x) => x.exerciseId)).toEqual(['2', '1', '3']);
    expect(r[0]).toMatchObject({ competency: 'Boucles', score: 0.9 });
    expect(r[0].reason).toBe('Maîtrise estimée par simpleKT de « Boucles » : 20 % ; difficulté 1 adaptée à ce niveau.');
    expect(r[2].reason).toContain('difficulté 3 (visée : 1)');
  });
  it('déjà tenté : mentionné, sans bonus de nouveauté ; limite respectée', () => {
    const r = recommend([ex('1', ['c'], 1, 'retry', 2), ex('2', ['d'])], comps, 1);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ exerciseId: '1', score: 0.75 });
    expect(r[0].reason).toContain('déjà tenté sans succès');
  });
});

describe('AGENTS — agent de personnalisation', () => {
  const c = (id: string, name: string, order: number, mastery: number | null, answered = 3) =>
    ({ id, name, kt: mastery !== null, mastery, answered, correct: 0, order, subjectId: 'py' });
  it('prérequis : compétence plus tôt dans le parcours fragile → recommandation placée après les autres, raison donnée', () => {
    const comps = [c('a', 'Variables', 1, 0.2), c('b', 'Boucles', 2, 0.1)];
    const r = recommend([ex('1', ['a']), ex('2', ['b'])], comps, 2);
    expect(r[0].exerciseId).toBe('1'); // la compétence de base passe d'abord
    expect(r[1].reason).toMatch(/prérequis fragile plus tôt dans le parcours : « Variables »/);
  });
  it('cas constaté le 26/11 : « Itérateurs » (besoin fort, prérequis fragile) passe après « print() » (sans prérequis fragile)', () => {
    const comps = [c('p', 'print()', 1, 0.42), c('e', 'Entiers', 4, 0.3), c('i', 'Itérateurs', 40, 0.27)];
    const r = recommend([ex('it', ['i']), ex('pr', ['p'], 1, 'retry', 1), ex('en', ['e'], 1, 'success', 1)], comps, 3);
    expect(r.map((x) => x.exerciseId)).toEqual(['pr', 'it']);
  });
  it('pas de répétition : exercice tenté 3 fois sans succès écarté ; une compétence par ligne d’abord', () => {
    const comps = [c('a', 'Boucles', 1, 0.1), c('b', 'Chaînes', 2, 0.6)];
    const r = recommend([ex('1', ['a'], 1, 'retry', 3), ex('2', ['a']), ex('3', ['a']), ex('4', ['b'], 2)], comps, 2);
    expect(r.map((x) => x.exerciseId)).toEqual(['2', '4']);
  });
});
