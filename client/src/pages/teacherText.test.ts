// PH2.3 — colonne « Lacunes principales » du tableau de bord professeur.
import { describe, it, expect } from 'vitest';
import { gapsText } from './teacherText.js';
import type { TeacherStudentRow } from '../auth/accountApi.js';

const row = (over: Partial<TeacherStudentRow>): TeacherStudentRow => ({
  id: 'a', name: 'Élève', answers: 6, gaps: [], lastActivity: null, subjects: ['Programmation Python'], kt: true, ...over,
});

describe('gapsText', () => {
  it('matière sans suivi KT : pas de lacune inventée', () => {
    expect(gapsText(row({ kt: false, gaps: null }))).toBe('Pas de suivi KT pour cette matière');
  });
  it('inscrit sans activité', () => {
    expect(gapsText(row({ id: null, answers: 0, gaps: null }))).toBe('Aucune activité');
  });
  it('service KT arrêté', () => {
    expect(gapsText(row({ gaps: null }))).toBe('indisponible (service KT arrêté)');
  });
  it('lacunes en pourcentage', () => {
    expect(gapsText(row({ gaps: [{ name: 'Récursivité', p: 0.3 }] }))).toContain('Récursivité');
  });
  it('comportement d’avant la phase 2 conservé (champs kt et subjects absents)', () => {
    expect(gapsText({ id: 'a', name: 'x', answers: 2, gaps: [], lastActivity: null })).toBe('Pas encore assez de réponses');
    expect(gapsText({ id: 'a', name: 'x', answers: 9, gaps: [], lastActivity: null })).toBe('aucune');
  });
});

import { suggestSubjectCode } from './adminSubjects.js';
describe('suggestSubjectCode', () => {
  it('nom → code conforme (minuscules, sans accents, tirets)', () => {
    expect(suggestSubjectCode('Algorithmique et structures de données')).toBe('algorithmique-et-structures-de-donnees');
    expect(suggestSubjectCode("  Environnement de l'entreprise ")).toBe('environnement-de-l-entreprise');
    expect(suggestSubjectCode('Technologies web 1.0 (HTML, CSS)')).toMatch(/^[a-z0-9][a-z0-9-]{0,63}$/);
  });
});
