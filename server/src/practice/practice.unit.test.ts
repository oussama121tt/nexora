// ENTRAÎNEMENT — règles des agents (sans base ni LLM) : contrôles des questions, choix des passages, langage,
// proposition du test suivant.
import { describe, it, expect } from 'vitest';
import { checkQuestion, normalizeKeys, quoted } from './generate.js';
import { looksPython, pickPassages, usable, type SourcePassage } from './understand.js';
import { nextTestSuggestion } from './grade.js';

const passage = 'La troisième forme normale (3FN) élimine les dépendances transitives : aucun attribut non clé ne dépend d’un autre attribut non clé.';
const p = (id: string, n = 200): SourcePassage => ({ chunkId: id, ordinal: Number(id), ref: `p. ${id}`, heading: null, content: 'x'.repeat(n), ocr: false });

describe('ENTRAÎNEMENT — contrôles d’une question générée', () => {
  it('citation : doit venir du passage (accents et ponctuation ignorés)', () => {
    expect(quoted('elimine les dependances transitives', passage)).toBe(true);
    expect(quoted('une phrase inventée par le modèle', passage)).toBe(false);
    expect(quoted('3FN', passage)).toBe(false); // trop court pour justifier quoi que ce soit
  });

  it('QCM accepté : 4 choix distincts, une bonne réponse, citation du passage', () => {
    const r = checkQuestion('qcm', { enonce: 'Que permet la 3FN ?', choix: ['Éliminer les dépendances transitives', 'Trier', 'Indexer', 'Joindre'], bonne: 0, explication: 'Le passage le dit : la 3FN élimine les dépendances transitives.', citation: 'élimine les dépendances transitives' }, passage);
    expect(r.ok).toBe(true);
  });

  it('QCM refusé : choix en double, « toutes les réponses », citation inventée', () => {
    const r = checkQuestion('qcm', { enonce: 'Que permet la 3FN ?', choix: ['Trier', 'trier', 'Toutes les réponses ci-dessus', 'Joindre'], bonne: 0, explication: 'Une explication assez longue pour le schéma.', citation: 'une citation qui n’existe pas' }, passage);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reasons.join(' ; ')).toMatch(/deux choix identiques.*toutes.*citation/);
  });

  it('texte à trous : phrase du passage avec UN trou, réponse du passage, pas répétée dans la phrase', () => {
    const ok = checkQuestion('completer', { phrase: 'La troisième forme normale (3FN) élimine les dépendances ___ : aucun attribut non clé ne dépend d’un autre attribut non clé.', reponses: ['transitives'], explication: 'Le passage le dit explicitement.' }, passage);
    expect(ok.ok).toBe(true);
    // Variantes de trou (« ____ », « [...] ») ramenées à « ___ » ; champ « texte » accepté à la place de « phrase ».
    expect(checkQuestion('completer', { phrase: 'La 3FN élimine les dépendances ____.', reponses: ['transitives'], explication: 'Le passage le dit explicitement.' }, passage).ok).toBe(true);
    const absent = checkQuestion('completer', { phrase: 'La 4FN traite les dépendances ___.', reponses: ['multivaluées'], explication: 'Réponse hors du passage, à refuser.' }, passage);
    expect(absent.ok).toBe(false);
    const noBlank = checkQuestion('completer', { phrase: 'La 3FN élimine les dépendances transitives.', reponses: ['transitives'], explication: 'Pas de trou, à refuser.' }, passage);
    expect(noBlank.ok).toBe(false);
    const leaked = checkQuestion('completer', { phrase: 'Les dépendances transitives : la 3FN élimine les dépendances ___.', reponses: ['transitives'], explication: 'La réponse reste écrite, à refuser.' }, passage);
    expect(leaked.ok).toBe(false);
    if (!leaked.ok) expect(leaked.reasons.join(' ')).toMatch(/reste écrite/);
  });
  it('noms de champs du modèle ramenés aux nôtres (énoncé, question, texte, réponse)', () => {
    expect(normalizeKeys({ question: 'Quoi ?', 'réponse': 'x' })).toMatchObject({ enonce: 'Quoi ?', reponses: ['x'] });
    expect(normalizeKeys({ enonce: '', 'énoncé': 'Vraie question ?' })).toMatchObject({ enonce: 'Vraie question ?' });
    expect(normalizeKeys({ texte: 'La ___ est bleue.' })).toMatchObject({ phrase: 'La ___ est bleue.' });
  });
});

describe('ENTRAÎNEMENT — agent de compréhension', () => {
  it('passages utilisables : assez de texte', () => {
    expect(usable({ content: 'court' })).toBe(false);
    expect(usable({ content: 'x'.repeat(200) })).toBe(true);
  });
  it('Python : extension .py, ou au moins deux passages avec du code Python', () => {
    expect(looksPython('etudiant/u/tp.py', [])).toBe(true);
    expect(looksPython('cours.pdf', [{ content: 'def f(x):\n    return x' }, { content: 'for i in range(3):\n    print(i)' }])).toBe(true);
    expect(looksPython('cours.pdf', [{ content: 'SELECT * FROM t;' }, { content: 'Une relation est en 3FN' }])).toBe(false);
  });
  it('choix des passages : d’abord ceux des questions ratées, puis répartis sur le document, sans hasard', () => {
    const ps = ['1', '2', '3', '4', '5', '6'].map((i) => p(i));
    expect(pickPassages(ps, 3).map((x) => x.chunkId)).toEqual(['1', '3', '5']);
    expect(pickPassages(ps, 3, ['6', '4']).map((x) => x.chunkId).slice(0, 2)).toEqual(['6', '4']);
    expect(pickPassages(ps.slice(0, 2), 4)).toHaveLength(4); // document court : passages repris
    expect(pickPassages([], 3)).toEqual([]);
  });
});

describe('ENTRAÎNEMENT — agent de personnalisation', () => {
  it('niveau suivant selon le score ; passages ratés repris', () => {
    expect(nextTestSuggestion(5, 5, 1, [])).toMatchObject({ difficulty: 2 });
    expect(nextTestSuggestion(1, 5, 2, ['a', 'b', 'c', 'd'])).toMatchObject({ difficulty: 1, focus: 4 });
    expect(nextTestSuggestion(3, 5, 2, ['a', 'b'])).toMatchObject({ difficulty: 2, focus: 2 });
    expect(nextTestSuggestion(5, 5, 3, [])).toMatchObject({ difficulty: 3 });
  });
});

describe('ENTRAÎNEMENT — tolérance de forme (27/11, qwen2.5:7b)', () => {
  it('citation presque recopiée (coupure, mot de liaison) acceptée ; phrase inventée refusée', () => {
    expect(quoted('La 3FN élimine toutes les dépendances transitives', passage)).toBe(true);
    expect(quoted('aucun attribut non clé ne dépend d un autre attribut', passage)).toBe(true);
    expect(quoted('La normalisation améliore les performances des requêtes SQL', passage)).toBe(false);
  });
  it('QCM : « bonne » écrit en texte, 3 choix acceptés ; bonne réponse hors des choix refusée', () => {
    const base = { enonce: 'Que permet la 3FN ?', explication: 'Le passage le dit : élimination des dépendances transitives.', citation: 'élimine les dépendances transitives' };
    expect(checkQuestion('qcm', { ...base, choix: ['Éliminer les dépendances transitives', 'Trier', 'Indexer'], bonne: '0' }, passage).ok).toBe(true);
    expect(checkQuestion('qcm', { ...base, choix: ['Éliminer les dépendances transitives', 'Trier', 'Indexer'], bonne: 3 }, passage).ok).toBe(false);
  });
});
