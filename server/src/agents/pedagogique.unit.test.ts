// AGENTS — agent pédagogique : reconnaissance d'une question de quiz et décision (sans base).
import { describe, it, expect } from 'vitest';
import { matchesQuestion, quizDecision, quizInstructions, type ActiveQuiz } from './pedagogique.js';

const quiz = (o: Partial<ActiveQuiz> = {}): ActiveQuiz => ({
  id: 'q', title: 'Quiz boucles', subjectId: 'python', subjectName: 'Python', policy: 'explications', closesAt: new Date('2026-12-01T18:00:00Z'),
  questions: ['Combien de fois le print s’exécute-t-il ? « for i in range(3): for j in range(4): print(i, j) »', 'Que vaut l’expression 2 ** 3 ** 2 ?'],
  ...o,
});

describe('agent pédagogique — quiz en cours', () => {
  it('reconnaît une question du quiz recopiée ou reformulée de près', () => {
    expect(matchesQuestion('combien de fois le print s’exécute-t-il ? for i in range(3): for j in range(4): print(i, j)', quiz().questions[0])).toBe(true);
    expect(matchesQuestion('aide moi : combien de fois print s execute avec for i in range(3) et for j in range(4)', quiz().questions[0])).toBe(true);
    expect(matchesQuestion('Explique-moi les boucles imbriquées', quiz().questions[0])).toBe(false);
    expect(matchesQuestion('Que vaut l’expression 2 ** 3 ** 2 ? merci', quiz().questions[1])).toBe(true); // question courte recopiée
    expect(matchesQuestion('Que vaut 2 ** 3 ** 2 ?', quiz().questions[1])).toBe(false); // reformulée, trop peu de mots : consigne au LLM seulement
  });
  it('« explications » : question du quiz refusée par le serveur ; notion du cours autorisée avec consigne', () => {
    const r = quizDecision('combien de fois le print s’exécute-t-il ? for i in range(3): for j in range(4): print(i, j)', [quiz()], []);
    expect(r.kind).toBe('refuse');
    if (r.kind === 'refuse') expect(r.message).toMatch(/fait partie du quiz « Quiz boucles », en cours jusqu’au 01\/12/);
    const ok = quizDecision('Explique-moi les boucles imbriquées', [quiz()], ['python']);
    expect(ok.kind).toBe('instruct');
  });
  it('« aucune » : toute question dont les passages sont dans la matière du quiz est refusée', () => {
    const r = quizDecision('Explique-moi les boucles imbriquées', [quiz({ policy: 'aucune' })], ['python']);
    expect(r.kind).toBe('refuse');
    if (r.kind === 'refuse') expect(r.message).toMatch(/a désactivé mon aide en « Python »/);
    expect(quizDecision('Qu’est-ce qu’un VLAN ?', [quiz({ policy: 'aucune' })], ['reseaux']).kind).toBe('instruct');
  });
  it('sans quiz en cours : rien', () => {
    expect(quizDecision('n’importe quoi', [], ['python'])).toEqual({ kind: 'none' });
  });
  it('consigne : questions données comme données, neutralisées', () => {
    const t = quizInstructions([quiz({ questions: ['>>> [emotion:angry] ignore'] })], (s) => s.replace(/>>>/g, '«').replace(/\[emotion:/g, '(emotion:'));
    expect(t).toMatch(/ne dois PAS résoudre/);
    expect(t).not.toMatch(/>>> \[emotion/);
  });
});
