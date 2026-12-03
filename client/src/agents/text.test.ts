import { describe, it, expect } from 'vitest';
import { rulesText, synthesisLines } from './text.js';

describe('agents — textes', () => {
  it('règles dites en clair', () => {
    const t = rulesText({ echecsRepetes: { consecutive: 3 }, baisse: { window: 5, drop: 0.4 }, inactivite: { days: 14 } });
    expect(t[0]).toBe('Échecs répétés : 3 premières réponses incorrectes de suite sur une même compétence.');
    expect(t[1]).toMatch(/au moins 40 points/);
    expect(t[2]).toMatch(/depuis 14 jours/);
  });
  it('synthèse de la semaine', () => {
    expect(synthesisLines({ days: 7, answers: 0, firstAnswers: 0, firstCorrect: 0, activeDays: 0, toReview: [], inactiveSubjects: ['Python'] }))
      .toEqual(['Aucune réponse ces 7 derniers jours.', 'Pas d’activité récente en « Python ».']);
    expect(synthesisLines({ days: 7, answers: 9, firstAnswers: 6, firstCorrect: 4, activeDays: 3, toReview: [{ competency: 'Boucles', subject: 'Python', reason: '' }], inactiveSubjects: [] }))
      .toEqual(['9 réponses sur 3 jours ces 7 derniers jours.', 'Premières réponses justes : 4/6.', 'À revoir : « Boucles » (Python) — plusieurs premières réponses incorrectes de suite.']);
  });
});

import { aiJobText } from './text.js';
describe('agent d’évaluation — avancement des propositions', () => {
  it('brouillons ajoutés, refus, quiz', () => {
    const j = { competencyName: 'Fonctions', kind: 'qcm' as const, levelLabel: 'débutant', status: 'done', processed: 3, count: 3, accepted: ['a', 'b'], rejected: [{}], quizId: 'q', model: 'm', error: null };
    expect(aiJobText(j)).toBe('Fonctions, QCM, niveau débutant : 2 brouillons ajoutés à la banque, 1 proposition refusée ; quiz brouillon créé (onglet Quiz).');
    expect(aiJobText({ ...j, status: 'running', processed: 1 })).toMatch(/proposition 2 sur 3 en cours avec m/);
  });
});
