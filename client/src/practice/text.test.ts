import { describe, it, expect } from 'vitest';
import { correctionLines, kindHint, scoreLine, statusText, testMeta, tutorUrl } from './text.js';
import type { PracticeQuestion, PracticeTest } from './api.js';

const q = (p: Partial<PracticeQuestion>): PracticeQuestion => ({ id: 'q', position: 1, type: 'qcm', statement: 's', choices: null, code: null, sourceRef: 'p. 2', ...p });

describe('entraînement : libellés', () => {
  it('état d’un test', () => {
    expect(statusText({ status: 'generating', score: null, questions: null, count: 5, error: null })).toBe('En préparation…');
    expect(statusText({ status: 'submitted', score: 3, questions: 4, count: 5, error: null })).toBe('Corrigé : 3/4');
    expect(statusText({ status: 'failed', score: null, questions: null, count: 5, error: 'aucune question n’a passé les contrôles' })).toMatch(/^Échec : aucune/);
  });
  it('méta : questions écartées et reprise des erreurs annoncées', () => {
    const t = { questionType: 'qcm', kind: 'qcm', difficulty: 2, focus: 2, generation: { model: 'qwen2.5:7b', accepted: 4, asked: 5, rejected: 1, competencies: [], python: false } } as unknown as PracticeTest;
    expect(testMeta(t)).toBe('QCM · Moyen · 4 question(s) sur 5 demandées (les autres n’ont pas passé les contrôles) · reprend 2 passage(s) raté(s) au test précédent · généré par qwen2.5:7b');
  });
  it('type d’exercices selon le cours', () => {
    expect(kindHint('exercices', true)).toMatch(/Python/);
    expect(kindHint('exercices', false)).toMatch(/désactivée/);
  });
  it('correction : réponse donnée, bonne réponse si faux ; code : tests et premier échec', () => {
    expect(correctionLines(q({ given: 'B', correct: false, expected: 'A' }))).toEqual(['Votre réponse : B', 'Bonne réponse : A']);
    expect(correctionLines(q({ given: 'A', correct: true, expected: 'A' }))).toEqual(['Votre réponse : A']);
    expect(correctionLines(q({ type: 'code', given: 'def f(): pass', correct: false, feedback: { kind: 'code', passed: 1, total: 3, error: null, timedOut: false, firstFailure: { call: 'f(2)', expected: '4', got: 'None', error: null } } }))).toEqual(['Tests réussis : 1/3.', 'Premier test échoué : f(2) → attendu 4, obtenu None.']);
  });
  it('score et lien tutrice', () => {
    expect(scoreLine(4, 4)).toBe('4/4 — Tout juste !');
    expect(scoreLine(1, 4)).toBe('1/4 — À retravailler.');
    expect(tutorUrl('abc')).toBe('/?entrainement=abc');
  });
});
