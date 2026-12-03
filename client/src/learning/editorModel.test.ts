// EX.2 — modèle du formulaire d'exercice.
import { describe, it, expect } from 'vitest';
import { emptyEditor, firstSuccessText, fromExercise, toPayload } from './editorModel.js';

const C = ['c1'];
describe('toPayload', () => {
  it('champs communs obligatoires', () => {
    expect(toPayload({ ...emptyEditor(), competencyIds: C })).toMatchObject({ ok: false });
    expect(toPayload({ ...emptyEditor(), statement: 'S', explanation: 'E' })).toEqual({ ok: false, error: 'Choisissez une ou deux compétences.' });
  });
  it('QCM : choix vides refusés ; indices un par ligne', () => {
    const s = { ...emptyEditor(), statement: 'S', explanation: 'E', competencyIds: C, choices: ['a', ' '] };
    expect(toPayload(s).ok).toBe(false);
    const ok = toPayload({ ...s, choices: ['a', 'b'], correctIndex: 1, hintsText: 'un\n\n deux ' });
    expect(ok).toEqual({ ok: true, payload: { type: 'qcm', difficulty: 1, statement: 'S', explanation: 'E', competency_ids: C, hints: ['un', 'deux'], code: null, choices: ['a', 'b'], correct_index: 1 } });
  });
  it('sortie : sorties vides ignorées, multilignes conservées', () => {
    const r = toPayload({ ...emptyEditor(), type: 'sortie', statement: 'S', explanation: 'E', competencyIds: C, code: 'print(1)\nprint(2)', accepted: ['1\n2', ''] });
    expect(r).toMatchObject({ ok: true, payload: { accepted: ['1\n2'] } });
  });
  it('code : tests JSON invalides signalés', () => {
    expect(toPayload({ ...emptyEditor(), type: 'code', statement: 'S', explanation: 'E', competencyIds: C, testsJson: '[{' })).toMatchObject({ ok: false });
  });
  it('aller-retour avec un exercice existant', () => {
    const s = fromExercise({ id: 'x', subject_id: 's', status: 'draft', origin: 'teacher', version: 1, author: null, type: 'completer', difficulty: 2, statement: 'S', code: 'x = ___', accepted: ['5'], hints: ['h'], explanation: 'E', competency_ids: C });
    expect(toPayload(s)).toMatchObject({ ok: true, payload: { type: 'completer', code: 'x = ___', accepted: ['5'], hints: ['h'] } });
  });
});

describe('firstSuccessText', () => {
  it('pourcentage et effectifs', () => {
    expect(firstSuccessText(0, 0)).toBe('Aucune réponse');
    expect(firstSuccessText(2, 3)).toBe('67 % (2/3)');
  });
});
