// DASH.1 — textes du tableau de bord.
import { describe, it, expect } from 'vitest';
import { competencyLine, deadlineText, subjectProgress, weakestFirst } from './dashboardText.js';

describe('DASH.1 — tableau de bord', () => {
  const now = new Date('2026-11-16T10:00:00Z');
  it('échéances', () => {
    expect(deadlineText({ state: 'open', opensAt: null, closesAt: null }, now)).toBe('Sans date limite');
    expect(deadlineText({ state: 'open', opensAt: null, closesAt: '2026-11-16T20:00:00Z' }, now)).toMatch(/^À rendre aujourd’hui/);
    expect(deadlineText({ state: 'open', opensAt: null, closesAt: '2026-11-19T12:00:00Z' }, now)).toMatch(/\(3 jours\)$/);
    expect(deadlineText({ state: 'upcoming', opensAt: '2026-11-20T08:00:00Z', closesAt: null }, now)).toMatch(/^Ouvre le/);
  });
  it('progression d’une matière', () => {
    expect(subjectProgress({ name: 'P', level: null, ktTracked: true, exercises: 9, solved: 2, answered: 5, correct: 3 })).toBe('2/9 exercices réussis · 3 bonnes réponses sur 5');
    expect(subjectProgress({ name: 'P', level: null, ktTracked: false, exercises: 1, solved: 0, answered: 0, correct: 0 })).toBe('0/1 exercice réussi · aucune réponse pour le moment');
    // SYNC.4 : matière inscrite sans exercice publié.
    expect(subjectProgress({ name: 'BD', level: null, ktTracked: false, exercises: 0, solved: 0, answered: 0, correct: 0 })).toBe('pas encore d’exercice');
  });
  it('maîtrise simpleKT ou réussite observée, jamais confondues', () => {
    expect(competencyLine({ name: 'a', kt: true, mastery: 0.42, answered: 1, correct: 1 })).toEqual({ value: '42 %', label: 'maîtrise estimée par simpleKT' });
    expect(competencyLine({ name: 'a', kt: true, mastery: null, answered: 0, correct: 0 }).label).toBe('pas encore évaluée');
    expect(competencyLine({ name: 'a', kt: false, mastery: null, answered: 4, correct: 3 })).toEqual({ value: '3/4', label: 'réussite observée (pas une maîtrise prédite)' });
  });
  it('compétences les plus fragiles d’abord, seulement celles estimées', () => {
    const r = weakestFirst([
      { name: 'x', kt: true, mastery: 0.8, answered: 1, correct: 1 },
      { name: 'y', kt: false, mastery: null, answered: 2, correct: 0 },
      { name: 'z', kt: true, mastery: 0.3, answered: 1, correct: 0 },
      { name: 'w', kt: true, mastery: null, answered: 0, correct: 0 },
    ]);
    expect(r.map((c) => c.name)).toEqual(['z', 'x']);
  });
});
