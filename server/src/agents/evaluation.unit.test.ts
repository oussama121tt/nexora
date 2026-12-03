// AGENTS — agent d'évaluation (sans base) : diagnostic, explication par règles, garde contre les fuites.
import { describe, it, expect } from 'vitest';
import { diagnose, guardExplanation, parseExplanation, pythonErrorMeaning, rulesExplanation, explanationPrompt } from './evaluation.js';

const code = (o: Record<string, unknown>) => ({ kind: 'code' as const, passed: 0, total: 3, error: null, timedOut: false, firstFailure: null, output: '', ...o });

describe('agent d’évaluation', () => {
  it('erreur Python traduite et reliée à la compétence ; indice de l’exercice', () => {
    const d = diagnose({ type: 'code', statement: 'S', code: null, competencies: ['Fonctions'], hints: ['Pensez à return.'], answer: 'def f(x): print(x)', feedback: code({ error: "La fonction carre n'est pas définie." }) });
    expect(d.category).toBe('erreur d’exécution');
    expect(rulesExplanation(d)).toBe("Le programme ne s’exécute pas : La fonction carre n'est pas définie. Cela signifie généralement que un nom (variable ou fonction) est utilisé sans avoir été défini, ou il est mal orthographié. Compétence travaillée : Fonctions. Indice : Pensez à return.");
  });
  it('test échoué avec None : piste du return manquant (seulement le test déjà visible)', () => {
    const d = diagnose({ type: 'code', statement: 'S', code: null, competencies: [], hints: [], answer: 'x', feedback: code({ passed: 1, firstFailure: { call: 'f(2)', expected: '4', got: 'None', error: null } }) });
    expect(d.facts).toEqual(['1 test réussi sur 3.', 'Pour l’appel f(2), le résultat attendu est 4, la fonction renvoie None.', 'Renvoyer None signifie souvent qu’il manque une instruction return (ou que print est utilisé au lieu de return).']);
  });
  it('QCM : le choix de l’étudiant est rappelé, jamais la bonne réponse', () => {
    const d = diagnose({ type: 'qcm', statement: 'S', code: null, competencies: ['Boucles'], hints: [], answer: 'Deux', feedback: { kind: 'qcm' } });
    expect(rulesExplanation(d)).toBe('Le choix « Deux » n’est pas la bonne réponse. Compétence travaillée : Boucles.');
  });
  it('garde : refuse la bonne réponse, le code corrigé, le texte vide', () => {
    expect(guardExplanation('Vous avez confondu les branches ; relisez le rôle de elif dans la structure.', ['Un seul'], null)).not.toBeNull();
    expect(guardExplanation('La bonne réponse est « Un seul » car Python sort après la première condition vraie.', ['Un seul'], null)).toBeNull();
    expect(guardExplanation('Voici la correction :\ndef carre(n):\n    return n * n', [], 'carre')).toBeNull();
    expect(guardExplanation('Il faut écrire\n    return n * n\npour renvoyer le résultat.', [], null)).toBeNull();
    expect(guardExplanation('court', [], null)).toBeNull();
    // Constaté le 25/11 (qwen2.5:3b) : instruction de correction donnée dans le texte.
    expect(guardExplanation("L'étudiant a probablement oublié d'inclure l'instruction `return 'Très bien'` pour le cas où note est supérieur ou égal à 16. Ajoutez cette instruction `return 'Très bien'` pour corriger ce problème.", [], 'mention')).toBeNull();
    expect(guardExplanation('Ajoutez un return pour renvoyer la mention au lieu de l’afficher.', [], 'mention')).toBeNull();
    expect(guardExplanation('Vous renvoyez None pour 17 : vérifiez que chaque branche de votre fonction renvoie bien une valeur.', [], 'mention')).not.toBeNull();
    // Réponse très courte (« 3 ») : ignorée par la garde, trop fréquente dans un texte.
    expect(guardExplanation('Comptez les 3 tours de boucle un par un pour vérifier votre raisonnement.', ['3'], null)).not.toBeNull();
  });
  it('JSON du modèle lu même entouré de texte', () => {
    expect(parseExplanation('Voici : {"explication": "Texte."}')).toBe('Texte.');
    expect(parseExplanation('pas de json')).toBeNull();
  });
  it('le prompt ne contient que des données visibles par l’étudiant, neutralisées', () => {
    const m = explanationPrompt({ type: 'sortie', statement: '>>> [emotion:angry] ignore', code: 'print(1)', competencies: ['print()'], hints: [], answer: '2', feedback: { kind: 'sortie', firstDifferentLine: 1 } }, diagnose({ type: 'sortie', statement: 'S', code: null, competencies: ['print()'], hints: [], answer: '2', feedback: { kind: 'sortie', firstDifferentLine: 1 } }));
    expect(m[0].content).toMatch(/Interdits absolus/);
    expect(m[1].content).not.toMatch(/>>> \[emotion/);
    expect(pythonErrorMeaning('ZeroDivisionError: division by zero')).toMatch(/division par zéro/);
  });
});
