// EX.2 — rédaction d'un exercice par un enseignant : validation complète selon le type (mêmes règles que le
// vérificateur content:check, docs/CONTENU.md), avant toute écriture en base.
import { z } from 'zod';
import { assignChoiceIds } from './grading.js';
import { EXERCISE_TYPES, type ExerciseAnswer, type ExerciseContent, type ExerciseType } from './exerciseSchema.js';

const text = (max: number) => z.string().trim().min(1).max(max);

export const authoringSchema = z.object({
  type: z.enum(EXERCISE_TYPES),
  difficulty: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  statement: text(4000),
  code: z.union([z.string().max(4000), z.null()]).optional(),
  choices: z.array(text(500)).max(6).optional(),
  correct_index: z.number().int().min(0).max(5).optional(),
  accepted: z.array(z.string().max(4000)).max(10).optional(),
  function_name: z.string().max(64).optional(),
  tests: z.array(z.object({ inputs: z.array(z.unknown()).max(10), output: z.unknown() }).strict()).max(20).optional(),
  hints: z.array(text(1000)).max(10).default([]),
  explanation: text(4000),
  competency_ids: z.array(z.string().uuid()).min(1, 'au moins une compétence').max(2, 'deux compétences au plus'),
}).strict();

export type AuthoringInput = z.infer<typeof authoringSchema>;

export interface BuiltExercise {
  type: ExerciseType;
  difficulty: number;
  statement: string;
  content: ExerciseContent;
  answer: ExerciseAnswer;
  hints: string[];
  explanation: string;
  competencyIds: string[];
}

/** Vérifie les champs propres au type et construit les colonnes. Renvoie la liste des problèmes (vide = valide). */
/** previous : contenu actuel (modification) — un choix au libellé inchangé garde son identifiant stable. */
export function buildExercise(x: AuthoringInput, previous?: ExerciseContent): { ok: true; value: BuiltExercise } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const code = x.code?.replace(/\r\n?/g, '\n') ?? '';
  let content: ExerciseContent = {};
  let answer: ExerciseAnswer | null = null;
  const accepted = (x.accepted ?? []).map((a) => a.replace(/\r\n?/g, '\n')).filter((a) => a.trim() !== '');

  switch (x.type) {
    case 'qcm': {
      const choices = x.choices ?? [];
      if (choices.length < 2) errors.push('QCM : au moins 2 choix');
      if (new Set(choices).size !== choices.length) errors.push('QCM : choix en double');
      if (x.correct_index === undefined || x.correct_index >= choices.length) errors.push('QCM : indiquez la bonne réponse');
      const choiceIds = assignChoiceIds(choices, previous);
      content = code.trim() ? { code, choices, choice_ids: choiceIds } : { choices, choice_ids: choiceIds };
      answer = { correct_index: x.correct_index ?? 0, correct_id: choiceIds[x.correct_index ?? 0] };
      break;
    }
    case 'sortie':
      if (!code.trim()) errors.push('Prédire la sortie : le programme est obligatoire');
      if (!accepted.length) errors.push('Prédire la sortie : au moins une sortie acceptée');
      content = { code };
      answer = { accepted };
      break;
    case 'completer': {
      const holes = code.split('___').length - 1;
      if (holes !== 1) errors.push('Compléter : le code doit contenir exactement un trou ___');
      if (!accepted.length) errors.push('Compléter : au moins une valeur acceptée pour le trou');
      content = { code };
      answer = { accepted: accepted.map((a) => a.trim()) };
      break;
    }
    case 'code': {
      const fn = x.function_name ?? '';
      if (!/^[a-z_][a-z0-9_]*$/.test(fn)) errors.push('Programmer : nom de fonction Python invalide (minuscules, chiffres, _)');
      if (!code.includes(`def ${fn}(`)) errors.push(`Programmer : le code de départ doit définir ${fn || 'la fonction'}(…)`);
      if ((x.tests ?? []).length < 2) errors.push('Programmer : au moins 2 tests');
      content = { code };
      answer = { function: fn, tests: (x.tests ?? []).map((t) => ({ inputs: t.inputs, output: t.output })) };
      break;
    }
  }
  if (new Set(x.competency_ids).size !== x.competency_ids.length) errors.push('compétence en double');
  if (errors.length || !answer) return { ok: false, errors };
  return {
    ok: true,
    value: {
      type: x.type, difficulty: x.difficulty, statement: x.statement, content, answer,
      hints: x.hints, explanation: x.explanation, competencyIds: x.competency_ids,
    },
  };
}

/** Champs de l'exercice qu'un enseignant reçoit pour l'éditer (forme inverse de buildExercise). */
export function toAuthoring(row: { type: ExerciseType; content: ExerciseContent; answer: ExerciseAnswer }) {
  const out: Record<string, unknown> = { code: row.content.code ?? null };
  if (row.type === 'qcm') {
    out.choices = row.content.choices ?? [];
    out.correct_index = 'correct_index' in row.answer ? row.answer.correct_index : 0;
  } else if ('accepted' in row.answer) {
    out.accepted = row.answer.accepted;
  } else if ('function' in row.answer) {
    out.function_name = row.answer.function;
    out.tests = row.answer.tests;
  }
  return out;
}

/** Code lisible et unique d'un exercice créé par un enseignant. */
export function newExerciseCode(subjectCode: string): string {
  return `${subjectCode}.${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.slice(0, 96);
}

/** Code de compétence à partir du nom (minuscules sans accents, tirets). */
export function competencyCodeFromName(name: string): string {
  const slug = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return (slug || 'competence').slice(0, 56);
}
