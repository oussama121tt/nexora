// EX.2 — validation d'un exercice rédigé par un enseignant.
import { describe, it, expect } from 'vitest';
import { authoringSchema, buildExercise, competencyCodeFromName, toAuthoring } from './authoring.js';

const C = ['5f8d6c1e-2b3a-4c5d-8e9f-0a1b2c3d4e5f'];
const base = { difficulty: 1 as const, statement: 'Énoncé', explanation: 'Explication', hints: [], competency_ids: C };
const parse = (x: object) => authoringSchema.parse(x);

describe('buildExercise', () => {
  it('QCM valide', () => {
    const r = buildExercise(parse({ ...base, type: 'qcm', choices: ['a', 'b'], correct_index: 1 }));
    expect(r).toMatchObject({ ok: true, value: { content: { choices: ['a', 'b'] }, answer: { correct_index: 1 } } });
  });
  it('QCM : choix en double, bonne réponse absente', () => {
    const r = buildExercise(parse({ ...base, type: 'qcm', choices: ['a', 'a'], correct_index: 3 }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors).toEqual(['QCM : choix en double', 'QCM : indiquez la bonne réponse']);
  });
  it('compléter : exactement un trou', () => {
    expect(buildExercise(parse({ ...base, type: 'completer', code: 'x = 1', accepted: ['1'] })).ok).toBe(false);
    expect(buildExercise(parse({ ...base, type: 'completer', code: '___ = ___', accepted: ['1'] })).ok).toBe(false);
    expect(buildExercise(parse({ ...base, type: 'completer', code: 'x = ___', accepted: [' 1 '] }))).toMatchObject({ ok: true, value: { answer: { accepted: ['1'] } } });
  });
  it('sortie : programme et sortie obligatoires ; fins de ligne Windows normalisées', () => {
    expect(buildExercise(parse({ ...base, type: 'sortie', code: '', accepted: ['1'] })).ok).toBe(false);
    expect(buildExercise(parse({ ...base, type: 'sortie', code: 'print(1)\r\nprint(2)', accepted: ['1\r\n2'] })))
      .toMatchObject({ ok: true, value: { content: { code: 'print(1)\nprint(2)' }, answer: { accepted: ['1\n2'] } } });
  });
  it('programmer : fonction définie dans le code de départ, au moins 2 tests', () => {
    const ok = buildExercise(parse({ ...base, type: 'code', code: 'def double(n):\n    pass', function_name: 'double', tests: [{ inputs: [1], output: 2 }, { inputs: [3], output: 6 }] }));
    expect(ok.ok).toBe(true);
    const bad = buildExercise(parse({ ...base, type: 'code', code: 'pass', function_name: 'Double', tests: [] }));
    expect(bad.ok).toBe(false);
  });
  it('compétences : 1 ou 2, sans doublon ; champ inconnu refusé', () => {
    expect(() => parse({ ...base, type: 'qcm', competency_ids: [] })).toThrow();
    expect(() => parse({ ...base, type: 'qcm', status: 'published' })).toThrow();
  });
  it('toAuthoring est l’inverse de buildExercise', () => {
    const r = buildExercise(parse({ ...base, type: 'qcm', choices: ['a', 'b', 'c'], correct_index: 2 }));
    if (!r.ok) throw new Error('attendu valide');
    expect(toAuthoring({ type: 'qcm', content: r.value.content, answer: r.value.answer })).toEqual({ code: null, choices: ['a', 'b', 'c'], correct_index: 2 });
  });
});

describe('competencyCodeFromName', () => {
  it('slug sans accents', () => {
    expect(competencyCodeFromName('Requêtes SQL : jointures')).toBe('requetes-sql-jointures');
    expect(competencyCodeFromName('***')).toBe('competence');
  });
});
