import { describe, it, expect } from 'vitest';
import { chooseSummary, findLevel, subjectsPreview } from './text.js';
import type { LevelOption } from './api.js';

const opt = (year: number, semester: 'S1' | 'S2', subjects: string[]): LevelOption => ({ id: `${year}${semester}`, code: '', name: `${year} ${semester}`, year, semester, subjects: subjects.map((n) => ({ id: n, name: n })) });

describe('choix du niveau : libellés', () => {
  it('retrouve le niveau par année et semestre', () => {
    const o = [opt(1, 'S1', []), opt(2, 'S2', ['Réseaux'])];
    expect(findLevel(o, 2, 'S2')?.id).toBe('2S2');
    expect(findLevel(o, 3, 'S1')).toBeNull();
  });
  it('aperçu des matières, y compris niveau vide', () => {
    expect(subjectsPreview(opt(2, 'S2', ['Réseaux', 'Java']))).toBe('Matières : Réseaux, Java.');
    expect(subjectsPreview(opt(3, 'S1', []))).toMatch(/Aucune matière/);
  });
  it('résumé : ajouts, retraits avec historique conservé, inscriptions de l’administration', () => {
    expect(chooseSummary({ level: { id: 'x', name: '2ème année ING — Semestre 2' }, added: ['C'], removed: ['A'], kept: ['B'] })).toEqual([
      'Niveau enregistré : 2ème année ING — Semestre 2.', 'Inscrit à : C.', 'Retiré de : A (votre historique est conservé).', 'Inscriptions de l’administration conservées : B.',
    ]);
    expect(chooseSummary({ level: { id: 'x', name: 'N' }, added: [], removed: [], kept: [] })).toContain('Aucun changement d’inscription.');
  });
});
