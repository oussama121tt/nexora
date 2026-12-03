// EX.2 — modèle du formulaire d'exercice (fonctions pures, testées) : champs du formulaire ↔ corps d'API.
import type { ExerciseType } from './api.js';
import type { AuthoringPayload, TeacherExercise } from './teacherApi.js';

export interface EditorState {
  type: ExerciseType;
  difficulty: 1 | 2 | 3;
  statement: string;
  code: string;
  choices: string[];
  correctIndex: number;
  /** Réponses acceptées : une par bloc ; pour « sortie », un bloc peut contenir plusieurs lignes. */
  accepted: string[];
  functionName: string;
  /** Tests du type « code », au format JSON : [{"inputs":[…],"output":…}] */
  testsJson: string;
  hintsText: string;
  explanation: string;
  competencyIds: string[];
}

export const emptyEditor = (): EditorState => ({
  type: 'qcm', difficulty: 1, statement: '', code: '', choices: ['', ''], correctIndex: 0, accepted: [''],
  functionName: '', testsJson: '[\n  {"inputs": [1], "output": 2},\n  {"inputs": [3], "output": 6}\n]', hintsText: '', explanation: '', competencyIds: [],
});

/** Lignes non vides (indices : un par ligne). */
const lines = (s: string) => s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

/** Construit le corps d'API ; renvoie les erreurs détectables sans serveur (le serveur revalide tout). */
export function toPayload(s: EditorState): { ok: true; payload: AuthoringPayload } | { ok: false; error: string } {
  if (!s.statement.trim()) return { ok: false, error: 'L’énoncé est obligatoire.' };
  if (!s.explanation.trim()) return { ok: false, error: 'L’explication est obligatoire : elle enseigne la notion après la réponse.' };
  if (s.competencyIds.length < 1 || s.competencyIds.length > 2) return { ok: false, error: 'Choisissez une ou deux compétences.' };
  const base = {
    type: s.type, difficulty: s.difficulty, statement: s.statement.trim(), hints: lines(s.hintsText),
    explanation: s.explanation.trim(), competency_ids: s.competencyIds,
  };
  switch (s.type) {
    case 'qcm': {
      const choices = s.choices.map((c) => c.trim());
      if (choices.some((c) => !c)) return { ok: false, error: 'Remplissez chaque choix ou supprimez-le.' };
      return { ok: true, payload: { ...base, code: s.code.trim() ? s.code : null, choices, correct_index: s.correctIndex } };
    }
    case 'sortie':
    case 'completer': {
      const accepted = s.accepted.filter((a) => a.trim() !== '');
      return { ok: true, payload: { ...base, code: s.code, accepted } };
    }
    case 'code': {
      let tests: unknown;
      try {
        tests = JSON.parse(s.testsJson);
      } catch {
        return { ok: false, error: 'Tests : JSON invalide. Format : [{"inputs": [1], "output": 2}, …]' };
      }
      if (!Array.isArray(tests)) return { ok: false, error: 'Tests : une liste est attendue.' };
      return { ok: true, payload: { ...base, code: s.code, function_name: s.functionName.trim(), tests: tests as AuthoringPayload['tests'] } };
    }
  }
}

/** Remplit le formulaire depuis un exercice existant. */
export function fromExercise(x: TeacherExercise): EditorState {
  return {
    type: x.type,
    difficulty: x.difficulty,
    statement: x.statement,
    code: x.code ?? '',
    choices: x.choices?.length ? [...x.choices] : ['', ''],
    correctIndex: x.correct_index ?? 0,
    accepted: x.accepted?.length ? [...x.accepted] : [''],
    functionName: x.function_name ?? '',
    testsJson: x.tests ? JSON.stringify(x.tests, null, 2) : emptyEditor().testsJson,
    hintsText: (x.hints ?? []).join('\n'),
    explanation: x.explanation,
    competencyIds: [...x.competency_ids],
  };
}

/** Taux de réussite à la première réponse, en texte. */
export function firstSuccessText(firstCorrect: number, firstAnswers: number): string {
  if (firstAnswers === 0) return 'Aucune réponse';
  return `${Math.round((firstCorrect / firstAnswers) * 100)} % (${firstCorrect}/${firstAnswers})`;
}
