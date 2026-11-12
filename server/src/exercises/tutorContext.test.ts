// CAT.2 — contexte d'exercice pour la tutrice : aucune réponse attendue, verdict présenté comme établi.
import { describe, it, expect } from 'vitest';
import { tutorContextBlock, tutorExerciseContextSchema } from './tutorContext.js';

describe('tutorContextBlock', () => {
  it('aucun contexte : rien n’est ajouté au prompt', () => {
    expect(tutorContextBlock(undefined)).toBeNull();
  });

  it('exercice proposé : énoncé et propositions, sans bonne réponse ni consigne de la dire', () => {
    const bloc = tutorContextBlock({
      kind: 'offered', type: 'qcm', enonce: 'Quel est le type de 3 ?', code: null,
      choix: ['int', 'str'], competences: ['Entiers'],
    })!;
    expect(bloc).toContain('Quel est le type de 3 ?');
    expect(bloc).toContain('a) int');
    expect(bloc).toContain('Ne donne pas la réponse');
  });

  it('aucun exercice : le dire simplement, sans en inventer', () => {
    expect(tutorContextBlock({ kind: 'none' })).toContain('aucun exercice');
  });

  it('verdict : présenté comme établi par le système, jamais à contredire', () => {
    const bloc = tutorContextBlock({ kind: 'verdict', juste: false, competences: ['Entiers'], explication: 'Une règle.', lacunes: ['Entiers (40 %), 2 réponses'] })!;
    expect(bloc).toContain('FAUX');
    expect(bloc).toContain('Tu ne contredis jamais ce résultat');
    expect(bloc).toContain('Lacunes à jour : Entiers (40 %), 2 réponses.');
  });

  it('le schéma refuse un contexte inconnu ou trop long', () => {
    expect(tutorExerciseContextSchema.safeParse({ kind: 'autre' }).success).toBe(false);
    expect(tutorExerciseContextSchema.safeParse({ kind: 'none', extra: 1 }).success).toBe(true);
    expect(tutorExerciseContextSchema.safeParse({ kind: 'verdict', juste: true, competences: [], explication: 'x'.repeat(601), lacunes: [] }).success).toBe(false);
  });
});
