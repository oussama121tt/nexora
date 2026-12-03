// AGENTS — règles de l'agent de suivi (sans base).
import { describe, it, expect } from 'vitest';
import { repeatedFailures, resultDrop, type Answer } from './suivi.js';

const seq = (s: string): Answer[] => [...s].map((c, i) => ({ correct: c === 'V', at: new Date(2026, 10, 1 + i), statement: `q${i}` }));

describe('règles de suivi', () => {
  it('R1 : déclenchée seulement par 3 échecs consécutifs en fin de séquence', () => {
    expect(repeatedFailures(seq('FF'))).toBeNull();
    expect(repeatedFailures(seq('FFF'))?.length).toBe(3);
    expect(repeatedFailures(seq('VFFF'))?.length).toBe(3);
    expect(repeatedFailures(seq('FFFV'))).toBeNull();
    expect(repeatedFailures(seq('FVFF'))).toBeNull();
  });
  it('R2 : au moins 10 réponses, baisse d’au moins 40 points', () => {
    expect(resultDrop(seq('VVVVVFFFF'))).toBeNull(); // 9 réponses : pas assez de données
    expect(resultDrop(seq('VVVVVVFFFF'))).toEqual({ before: 1, after: 0.2 });
    expect(resultDrop(seq('VVVVVVVVFF'))).toEqual({ before: 1, after: 0.6 }); // exactement 40 points
    expect(resultDrop(seq('VVVVVVVVVF'))).toBeNull(); // 20 points
    expect(resultDrop(seq('FFFFFVVVVV'))).toBeNull(); // hausse
  });
});
