// EX.1 — correction déterministe par type.
import { describe, it, expect } from 'vitest';
import { assignChoiceIds, choiceIdsOf, choiceOrder, firstDifferentLine, grade, gradeCodeResult, normalizeOutput, pyRepr, qcmView, solutionFor, studentAnswerSchema } from './grading.js';
import type { CodeRunResult } from './codeRunner.js';

describe('normalizeOutput', () => {
  it('fins de ligne Windows, espaces et lignes vides finales ignorés', () => {
    expect(normalizeOutput('3\r\n1  \n\n')).toBe('3\n1');
  });
  it('les espaces de début de ligne et les lignes vides intérieures comptent', () => {
    expect(normalizeOutput(' 3\n\n1')).toBe(' 3\n\n1');
  });
});

describe('choiceOrder', () => {
  it('permutation complète, stable pour une même graine', () => {
    const a = choiceOrder(4, 'eleve-1:exo-1');
    expect([...a].sort()).toEqual([0, 1, 2, 3]);
    expect(choiceOrder(4, 'eleve-1:exo-1')).toEqual(a);
  });
  it('la bonne réponse (indice 0 d’origine) n’est pas toujours affichée en premier', () => {
    const firsts = new Set(Array.from({ length: 40 }, (_, i) => choiceOrder(4, `eleve-${i}:exo`)[0]));
    expect(firsts.size).toBeGreaterThan(1);
  });
});

describe('grade : qcm (VERIF.1, identifiants stables)', () => {
  const ctx = { choices: ['3', '4', '3.5', '2'], choice_ids: ['a1', 'b2', 'c3', 'd4'] };
  const answer = { correct_index: 0, correct_id: 'a1' };
  it('juste par identifiant, quelle que soit la position affichée ; libellé enregistré', () => {
    expect(grade('qcm', answer, { choice_id: 'a1' }, ctx)).toMatchObject({ ok: true, correct: true, score: 1, stored: { choice_id: 'a1', label: '3' } });
    expect(grade('qcm', answer, { choice_id: 'c3' }, ctx)).toMatchObject({ ok: true, correct: false, score: 0 });
  });
  it('identifiant inconnu (exercice modifié depuis l’affichage) : refus « stale », pas de correction au hasard', () => {
    expect(grade('qcm', answer, { choice_id: 'zz' }, ctx)).toEqual({ ok: false, reason: 'stale' });
  });
  it('position affichée (ancienne forme) ou texte : mauvaise forme', () => {
    expect(grade('qcm', answer, { choice: 0 }, ctx)).toMatchObject({ ok: false, reason: 'wrong_shape' });
    expect(grade('qcm', answer, { text: '3' }, ctx)).toMatchObject({ ok: false, reason: 'wrong_shape' });
  });
  it('solution : identifiant et libellé', () => {
    expect(solutionFor('qcm', answer, ctx)).toEqual({ choice_id: 'a1', label: '3' });
  });
  it('anciens contenus sans identifiants : identifiants dérivés, identiques à la migration', () => {
    const ids = choiceIdsOf({ choices: ['x', 'y'] }, 'e1');
    expect(ids).toHaveLength(2);
    expect(ids[0]).toMatch(/^[0-9a-f]{12}$/);
    expect(choiceIdsOf({ choices: ['x', 'y'] }, 'e1')).toEqual(ids);
    expect(grade('qcm', { correct_index: 1 }, { choice_id: ids[1] }, { choices: ['x', 'y'], exerciseId: 'e1' })).toMatchObject({ ok: true, correct: true });
  });
  it('modification : un choix inchangé garde son identifiant, un nouveau en reçoit un autre', () => {
    const next = assignChoiceIds(['4', '3', '5'], ctx);
    expect(next[0]).toBe('b2');
    expect(next[1]).toBe('a1');
    expect(['a1', 'b2', 'c3', 'd4']).not.toContain(next[2]);
  });
  it('vue étudiant : { id, label } mélangés, stable pour un étudiant', () => {
    const v = qcmView(ctx, 'u1:e1');
    expect(v.map((c) => c.label).sort()).toEqual(['2', '3', '3.5', '4']);
    expect(qcmView(ctx, 'u1:e1')).toEqual(v);
    expect(v.every((c) => ctx.choice_ids[ctx.choices.indexOf(c.label)] === c.id)).toBe(true);
  });
});

describe('grade : sortie', () => {
  const answer = { accepted: ['3\n1'] };
  it('juste malgré \\r\\n et espaces de fin', () => {
    expect(grade('sortie', answer, { text: '3 \r\n1\n' })).toMatchObject({ ok: true, correct: true });
  });
  it('faux, avec la première ligne différente', () => {
    expect(grade('sortie', answer, { text: '3\n2' })).toMatchObject({ ok: true, correct: false, feedback: { kind: 'sortie', firstDifferentLine: 2 } });
    expect(firstDifferentLine('3', '3\n1')).toBe(2);
  });
  it('plusieurs sorties acceptées', () => {
    expect(grade('sortie', { accepted: ['a', 'b'] }, { text: 'b' })).toMatchObject({ correct: true });
  });
  it('réponse vide : pas une tentative', () => {
    expect(grade('sortie', answer, { text: '  \n ' })).toEqual({ ok: false, reason: 'empty' });
  });
});

describe('grade : compléter', () => {
  const answer = { accepted: ['5'] };
  it('espaces autour ignorés', () => {
    expect(grade('completer', answer, { text: ' 5 ' })).toMatchObject({ correct: true });
  });
  it('autre valeur : faux (pas d’interprétation)', () => {
    expect(grade('completer', answer, { text: '5.0' })).toMatchObject({ correct: false });
  });
  it('vide : pas une tentative', () => {
    expect(grade('completer', answer, { text: '' })).toMatchObject({ ok: false, reason: 'empty' });
  });
});

describe('grade : code', () => {
  it('non corrigé automatiquement dans la livraison 1', () => {
    expect(grade('code', { function: 'f', tests: [] }, { text: 'def f(): pass' })).toEqual({ ok: false, reason: 'unsupported_type' });
  });
});

describe('studentAnswerSchema', () => {
  it('refuse une réponse trop longue ou des champs inconnus', () => {
    expect(studentAnswerSchema.safeParse({ text: 'x'.repeat(10_001) }).success).toBe(false);
    expect(studentAnswerSchema.safeParse({ text: 'a', correct: true }).success).toBe(false);
    expect(studentAnswerSchema.safeParse({ choice: 1 }).success).toBe(true);
  });
});

describe('EX.4 — gradeCodeResult', () => {
  const answer = { function: 'double', tests: [{ inputs: [2], output: 4 }, { inputs: ['a'], output: 'aa' }] };
  const run = (oks: Array<{ ok: boolean; got?: string; error?: string }>, extra: Partial<CodeRunResult> = {}): CodeRunResult =>
    ({ defined: true, error: null, tests: oks, output: '', timedOut: false, ...extra });

  it('juste seulement si tous les tests passent ; score = part réussie', () => {
    const ok = gradeCodeResult(answer, { text: 'def double(x): return x*2' }, run([{ ok: true }, { ok: true }]));
    expect(ok).toMatchObject({ ok: true, correct: true, score: 1, feedback: { kind: 'code', passed: 2, total: 2, firstFailure: null } });
    const half = gradeCodeResult(answer, { text: 'x' }, run([{ ok: true }, { ok: false, got: "'a'" }]));
    expect(half).toMatchObject({ ok: true, correct: false, score: 0.5, feedback: { passed: 1, firstFailure: { call: "double('a')", expected: "'aa'", got: "'a'" } } });
  });
  it('erreur globale ou délai : faux, avec le message', () => {
    const r = gradeCodeResult(answer, { text: 'x' }, run([], { defined: false, error: 'SyntaxError: x', timedOut: false }));
    expect(r).toMatchObject({ ok: true, correct: false, score: 0, feedback: { error: 'SyntaxError: x' } });
  });
  it('réponse vide ou de mauvaise forme : pas une tentative', () => {
    expect(gradeCodeResult(answer, { text: '  ' }, run([]))).toEqual({ ok: false, reason: 'empty' });
    expect(gradeCodeResult(answer, { choice: 0 }, run([]))).toEqual({ ok: false, reason: 'wrong_shape' });
  });
  it('pyRepr à la façon de Python', () => {
    expect(pyRepr([1, 'a', null, true, { k: false }])).toBe("[1, 'a', None, True, {'k': False}]");
  });
});

describe('EX.4 — option de permissions selon Node', () => {
  it('stable, expérimentale, absente', async () => {
    const { permissionFlag } = await import('./codeRunner.js');
    expect(permissionFlag('22.23.4')).toBe('--permission');
    expect(permissionFlag('24.1.0')).toBe('--permission');
    expect(permissionFlag('20.11.0')).toBe('--experimental-permission');
    expect(permissionFlag('18.19.0')).toBeNull();
  });
});
