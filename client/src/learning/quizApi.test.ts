// EX.3 — utilitaires des quiz.
import { describe, it, expect } from 'vitest';
import { isoToLocal, localToIso, scoreText } from './quizApi.js';

describe('scoreText', () => {
  it('entiers sans décimale, sinon une décimale à la française', () => {
    expect(scoreText(7, 10)).toBe('7 / 10');
    expect(scoreText(2.5, 5)).toBe('2,5 / 5');
  });
});
describe('dates', () => {
  it('aller-retour datetime-local ↔ ISO', () => {
    expect(localToIso('')).toBeNull();
    const iso = localToIso('2026-12-01T09:30')!;
    expect(isoToLocal(iso)).toBe('2026-12-01T09:30');
  });
});

import { tutorHelpText } from './quizApi.js';
describe('AGENTS — règle de la tutrice pendant un quiz', () => {
  it('annoncée à l’étudiant', () => {
    expect(tutorHelpText('explications')).toMatch(/ne répond pas aux questions du quiz/);
    expect(tutorHelpText('aucune')).toMatch(/ne répond pas aux questions sur cette matière/);
    expect(tutorHelpText('libre')).toBeNull();
    expect(tutorHelpText(undefined)).toBeNull();
  });
});
