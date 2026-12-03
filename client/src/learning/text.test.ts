// EX.1 — textes de l'espace Exercices.
import { describe, it, expect } from 'vitest';
import { codeFailureLines, competencyIndicator, feedbackText, insertIndent, masteryLines, splitBlank } from './text.js';
import type { AttemptResult } from './api.js';

const result = (over: Partial<AttemptResult>): AttemptResult => ({
  created: true, correct: false, attemptNo: 1, countedForKt: true, feedback: { kind: 'completer' }, explanation: null,
  kt: { status: 'updated', competencies: [] }, ...over,
});

describe('competencyIndicator', () => {
  const base = { id: 'c', name: 'Récursivité', group: null, answered: 0, correct: 0 };
  it('compétence reliée au KT : maîtrise estimée, jamais un taux', () => {
    expect(competencyIndicator({ ...base, kt: true, mastery: 0.583 }, 'ok')).toBe('Maîtrise estimée : 58 %');
    expect(competencyIndicator({ ...base, kt: true, mastery: null }, 'ok')).toBe('Maîtrise : pas encore évaluée');
    expect(competencyIndicator({ ...base, kt: true, mastery: null }, 'unavailable')).toBe('Maîtrise indisponible pour le moment');
  });
  it('compétence sans KT : taux de réussite, jamais appelé maîtrise', () => {
    const t = competencyIndicator({ ...base, kt: false, mastery: null, answered: 3, correct: 2 }, 'ok');
    expect(t).toBe('Réussite : 2 / 3 premières réponses');
    expect(t).not.toContain('aîtrise');
  });
});

describe('feedbackText', () => {
  it('juste / faux / ligne de sortie différente, sans dévoiler la solution', () => {
    expect(feedbackText(result({ correct: true }))).toBe('Bonne réponse.');
    expect(feedbackText(result({}))).toBe('Réponse incorrecte.');
    expect(feedbackText(result({ feedback: { kind: 'sortie', firstDifferentLine: 2 } }))).toContain('ligne 2');
  });
});

describe('masteryLines', () => {
  it('avant → après, ou première évaluation', () => {
    const r = result({ kt: { status: 'updated', competencies: [{ id: 'a', name: 'Entiers', before: 0.4, after: 0.55 }, { id: 'b', name: 'print()', before: null, after: 0.6 }] } });
    expect(masteryLines(r)).toEqual(['Entiers : maîtrise estimée 40 % → 55 %', 'print() : maîtrise estimée 60 % (première évaluation)']);
  });
  it('réponse non comptée, KT indisponible, matière sans KT : messages explicites', () => {
    expect(masteryLines(result({ kt: { status: 'not_counted', competencies: [] } }))[0]).toContain('première réponse');
    expect(masteryLines(result({ kt: { status: 'unavailable', competencies: [] } }))[0]).toContain('indisponible');
    expect(masteryLines(result({ kt: { status: 'not_tracked', competencies: [] } }))[0]).toContain('statistiques de réussite');
  });
});

describe('splitBlank', () => {
  it('sépare le code autour du trou', () => {
    expect(splitBlank('x = ___\nprint(x)')).toEqual(['x = ', '\nprint(x)']);
    expect(splitBlank('sans trou')).toEqual(['sans trou', '']);
  });
});

describe('EX.4 — exercices de programmation', () => {
  const base = { created: true, attemptNo: 1, countedForKt: true, explanation: null, kt: { status: 'not_tracked' as const, competencies: [] } };
  const fb = (o: Partial<{ passed: number; total: number; error: string | null; timedOut: boolean; firstFailure: { call: string; expected: string; got: string | null; error: string | null } | null }>) =>
    ({ kind: 'code' as const, passed: 0, total: 3, error: null, timedOut: false, firstFailure: null, output: '', ...o });
  it('verdicts', () => {
    expect(feedbackText({ ...base, correct: true, feedback: fb({ passed: 3 }) })).toBe('Bonne réponse : les 3 tests passent.');
    expect(feedbackText({ ...base, correct: false, feedback: fb({ passed: 1 }) })).toBe('Réponse incorrecte : 1 test réussi sur 3.');
    expect(feedbackText({ ...base, correct: false, feedback: fb({ timedOut: true }) })).toMatch(/boucle infinie/);
    expect(feedbackText({ ...base, correct: false, feedback: fb({ error: 'SyntaxError: x' }) })).toMatch(/SyntaxError/);
  });
  it('premier test échoué', () => {
    expect(codeFailureLines(fb({ firstFailure: { call: 'carre(3)', expected: '9', got: '6', error: null } }))).toEqual(['Test : carre(3)', 'Attendu : 9', 'Obtenu : 6']);
    expect(codeFailureLines(fb({ error: 'x', firstFailure: null }))).toEqual([]);
  });
  it('tabulation', () => {
    expect(insertIndent('ab', 1, 1)).toEqual({ value: 'a    b', cursor: 5 });
  });
});
