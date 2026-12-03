import { describe, it, expect } from 'vitest';
import { jobText, newBadgesText, rankText, rewardText, testLine } from './text.js';
import { bannerText, readChallengeParam } from './tutorContext.js';
import type { ChallengeAttemptResult, GenerationJob } from './api.js';

const base = { created: true, attemptNo: 1, countedForKt: true, explanation: null, kt: { status: 'updated' as const, competencies: [] }, referenceSolution: null };
const code = (passed: number, total: number, extra: Partial<{ error: string | null; timedOut: boolean }> = {}) =>
  ({ kind: 'code' as const, passed, total, error: null, timedOut: false, firstFailure: null, output: '', ...extra });

describe('textes des défis', () => {
  it('verdict : tests réussis, délai, erreur', () => {
    expect(rewardText({ ...base, correct: false, feedback: code(2, 5), reward: null } as ChallengeAttemptResult)).toBe('Pas encore : 2 tests réussis sur 5.');
    expect(rewardText({ ...base, correct: false, feedback: code(1, 5), reward: null } as ChallengeAttemptResult)).toBe('Pas encore : 1 test réussi sur 5.');
    expect(rewardText({ ...base, correct: false, feedback: code(0, 5, { timedOut: true }), reward: null } as ChallengeAttemptResult)).toMatch(/délai/);
    expect(rewardText({ ...base, correct: false, feedback: code(0, 5, { error: 'La fonction saison n\'est pas définie.' }), reward: null } as ChallengeAttemptResult)).toBe('Pas encore : votre programme ne s’exécute pas — La fonction saison n\'est pas définie.');
  });
  it('points : gagnés une fois, rappel ensuite', () => {
    expect(rewardText({ ...base, correct: true, feedback: code(5, 5), reward: { awarded: true, xp: 100, totalXp: 150, newBadges: [] } } as ChallengeAttemptResult)).toBe('Défi réussi ! +100 XP (total : 150 XP).');
    expect(rewardText({ ...base, correct: true, feedback: code(5, 5), reward: { awarded: false, xp: 100, totalXp: 150, newBadges: [] } } as ChallengeAttemptResult)).toMatch(/qu’une fois par défi/);
  });
  it('badges', () => {
    expect(newBadgesText(null)).toBeNull();
    expect(newBadgesText({ awarded: true, xp: 1, totalXp: 1, newBadges: [{ code: 'a', label: 'Premier défi' }] })).toBe('Nouveau badge : « Premier défi ».');
    expect(newBadgesText({ awarded: true, xp: 1, totalXp: 1, newBadges: [{ code: 'a', label: 'A' }, { code: 'b', label: 'B' }] })).toBe('Nouveaux badges : « A », « B ».');
  });
  it('avancement de la génération', () => {
    const j: GenerationJob = { id: 'j', subjectId: 's', competencyId: 'c', competencyName: 'Boucles', level: 2, levelLabel: 'intermédiaire', count: 2, status: 'done', processed: 2, accepted: ['x'], rejected: [{ reasons: ['r'] }], error: null, model: 'qwen2.5:7b', createdAt: '', finishedAt: '' };
    expect(jobText(j)).toBe('Boucles, niveau intermédiaire : terminé — 1 proposition vérifiée, 1 refusée par la vérification automatique.');
    expect(jobText({ ...j, status: 'running', processed: 0 })).toMatch(/proposition 1 sur 2 en cours avec qwen2.5:7b/);
  });
  it('tests lisibles et rangs', () => {
    expect(testLine('f', { inputs: [[1, 2], 'a'], output: null })).toBe('f([1,2], "a") → null');
    expect([rankText(1), rankText(2)]).toEqual(['1er', '2e']);
  });
});

describe('page de la tutrice ouverte depuis un défi', () => {
  it('n’accepte qu’un identifiant de forme UUID', () => {
    expect(readChallengeParam('?defi=0F8FAD5B-D9CB-469F-A165-70867728950E')).toBe('0f8fad5b-d9cb-469f-a165-70867728950e');
    expect(readChallengeParam('?defi=../../api')).toBeNull();
    expect(readChallengeParam('')).toBeNull();
  });
  it('bandeau : avant et après la réussite', () => {
    expect(bannerText('Somme', false)).toMatch(/sans donner la solution/);
    expect(bannerText('Somme', true)).toMatch(/commenter votre solution/);
  });
});
